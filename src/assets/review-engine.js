/* MW4 Hub - game review: one match clock, lives and routes, joining what several recordings saw, corrections, notes.
   No page code in here, so it can be tested on its own (tools/test-review.js).

   Conventions, the same everywhere:
   - time: whole milliseconds since the match started. Never the on-screen clock, which pauses and repeats.
   - x, y: 0 to 1 from the top-left corner of the site's square map picture.
   - facing: degrees clockwise from the top of the map (0 = up, 90 = right). null = not known, and no arrow is drawn.
     It is stored on its own and never worked out from the direction of travel.
   - a sample is an array: [t, x, y, floor, facing, status, source, frame, confidence, sighting]
     status: 'o' observed, 'c' corrected by a person. Estimated stretches are not stored; they are drawn between samples.
     sighting: 1 when another player's recording saw this player, 0 for the player's own view or imported data. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.MW4Review = make(); })(typeof self !== 'undefined' ? self : this, function () {
	'use strict';
	var T = 0, X = 1, Y = 2, F = 3, A = 4, ST = 5, SRC = 6, FR = 7, C = 8, VIA = 9;
	// Tolerances. Tested in tools/test-review.js; change them there too.
	var TOL = {
		obs: 600,        // two readings this close are one unbroken observation
		interp: 1500,    // a longer hole than this is never bridged
		vmax: 0.12,      // fastest believable travel, in map widths per second
		hold: 600,       // how long a last known spot still counts as "here"
		mark: 1500,      // how long a death stays marked
		dedupe: 1500,    // the same kill seen in two recordings within this is one kill
		conflict: 0.06,  // two views of one player further apart than this disagree
		dead: 1500,      // nothing is believed about a player this soon after dying
		gapOk: 0.02,     // share of a player's alive time that may be missing in a "complete" review
	};
	function has(v) { return v !== undefined && v !== null; }
	function r4(v) { return Math.round(v * 1e4) / 1e4; }
	function copy(o) { return JSON.parse(JSON.stringify(o)); }
	var seq = 0; function newId() { return Date.now().toString(36) + (seq++ % 1296).toString(36) + Math.random().toString(36).slice(2, 6); }
	function norm(s) { return String(s || '').toLowerCase().replace(/\[[^\]]*\]/g, '').replace(/[^a-z0-9]/g, ''); }
	function str(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); }
	function fin(v, lo, hi) { v = +v; return isFinite(v) && v >= lo && v <= hi ? v : null; }
	function deg(v) { return ((v % 360) + 360) % 360; }
	function turn(a, b) { return ((b - a + 540) % 360) - 180; } // shortest way round from a to b
	function alike(a, b) { a = norm(a); b = norm(b); if (!a || !b) return 0; var p = [], i, j; for (i = 0; i <= a.length; i++) { p[i] = [i]; for (j = 1; j <= b.length; j++) p[i][j] = i ? Math.min(p[i - 1][j] + 1, p[i][j - 1] + 1, p[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) : j; } return 1 - p[a.length][b.length] / Math.max(a.length, b.length); }

	// ---------- a review ----------
	function create(o) {
		var R = { v: 1, id: o.id || newId(), rev: 1, made: o.made || Date.now(), step: 'match', shared: false, from: '', demo: !!o.demo,
			meta: { title: 'Modern Warfare 4', build: '', map: o.map, variant: '', mode: o.mode, playlist: '', date: o.date || '', us: null, them: null, side: '', dur: 0 },
			players: [], rounds: [], sources: [], tracks: {}, events: [], edits: [], comments: [] };
		['us', 'them'].forEach(function (tm) { for (var i = 1; i <= 4; i++) R.players.push({ id: tm[0] + i, team: tm, n: i, name: (o.names && o.names[tm] && o.names[tm][i - 1]) || '' }); });
		return R;
	}
	function label(p) { return p.name || (p.team === 'us' ? 'Teammate ' : 'Enemy ') + p.n; }
	function player(R, id) { for (var i = 0; i < R.players.length; i++) if (R.players[i].id === id) return R.players[i]; return null; }
	// Which roster player a name on screen is. Team comes from the roster, never from the colour a recording shows:
	// every recording paints its own side blue.
	function who(R, text) {
		var best = null, b = 0, second = 0; R.players.forEach(function (p) { if (!p.name) return; var a = alike(p.name, text); if (a > b) { second = b; b = a; best = p; } else if (a > second) second = a; });
		if (!best || b < 0.72) return { id: null }; if (b - second < 0.12) return { id: null, unsure: true }; return { id: best.id };
	}
	// Everything that arrives from a file or a teammate goes through here: unknown fields dropped, numbers checked.
	function clean(x) {
		if (!x || typeof x !== 'object' || !x.meta) return null; var R = create({ id: str(x.id, 24).replace(/[^a-z0-9]/gi, ''), map: str(x.meta.map, 40), mode: str(x.meta.mode, 12), made: fin(x.made, 0, 1e14) || Date.now() }), ids = {};
		R.rev = fin(x.rev, 0, 1e9) || 1; R.step = ['match', 'povs', 'verify', 'review'].indexOf(x.step) >= 0 ? x.step : 'match'; R.shared = x.shared === true; R.demo = x.demo === true; R.from = str(x.from, 40);
		['title', 'build', 'variant', 'playlist', 'date', 'side'].forEach(function (k) { R.meta[k] = str(x.meta[k], 60); }); ['us', 'them'].forEach(function (k) { R.meta[k] = fin(x.meta[k], 0, 999); }); R.meta.dur = fin(x.meta.dur, 0, 4e6) || 0;
		if (Array.isArray(x.meta.walls)) R.meta.walls = x.meta.walls.slice(0, 400).map(function (w) { return [0, 1, 2, 3].map(function (i) { return fin(w[i], 0, 1) || 0; }); });
		R.players = (Array.isArray(x.players) ? x.players : []).slice(0, 16).map(function (p) { return { id: str(p.id, 6).replace(/[^a-z0-9]/gi, ''), team: p.team === 'them' ? 'them' : 'us', n: fin(p.n, 1, 9) || 1, name: str(p.name, 24), joined: fin(p.joined, 0, 4e6) || undefined, left: fin(p.left, 0, 4e6) || undefined }; }).filter(function (p) { if (!p.id || ids[p.id]) return false; ids[p.id] = 1; return true; });
		R.rounds = (Array.isArray(x.rounds) ? x.rounds : []).slice(0, 40).map(function (r) { return { n: fin(r.n, 1, 40) || 1, t: fin(r.t, 0, 4e6) || 0, side: str(r.side, 24) }; });
		R.sources = (Array.isArray(x.sources) ? x.sources : []).slice(0, 24).map(function (s) { var o = { id: str(s.id, 24), kind: ['pov', 'overhead', 'data'].indexOf(s.kind) >= 0 ? s.kind : 'pov', pid: ids[s.pid] ? s.pid : '', name: str(s.name, 80), size: fin(s.size, 0, 1e12) || 0, fp: str(s.fp, 80), dur: fin(s.dur, 0, 4e6) || 0, done: fin(s.done, 0, 4e6) || 0, state: str(s.state, 12), err: str(s.err, 160), sync: { anchors: [], cuts: [] }, skip: [] };
			if (s.sync) { o.sync.anchors = (s.sync.anchors || []).slice(0, 200).map(function (a) { return { v: fin(a.v, -4e6, 4e6), m: fin(a.m, -4e6, 4e6), auto: a.auto ? 1 : 0, guess: a.guess ? 1 : 0 }; }).filter(function (a) { return a.v !== null && a.m !== null; }); o.sync.cuts = (s.sync.cuts || []).slice(0, 60).map(function (c) { return fin(c, 0, 4e6); }).filter(has); }
			o.skip = (s.skip || []).slice(0, 200).map(function (k) { return [fin(k[0], 0, 4e6), fin(k[1], 0, 4e6)]; }).filter(function (k) { return k[0] !== null && k[1] !== null; });
			if (s.setup && typeof s.setup === 'object') { o.setup = { rot: !!s.setup.rot, span: fin(s.setup.span, 0.03, 1) || 0.25, fps: fin(s.setup.fps, 1, 15) || 4 }; ['mini', 'feed'].forEach(function (k) { var b = s.setup[k]; if (Array.isArray(b) && b.length === 4 && b.every(function (n) { return fin(n, 0, 1) !== null; })) o.setup[k] = b.map(Number); }); }
			return o; }).filter(function (s) { return s.id; });
		Object.keys(x.tracks || {}).forEach(function (pid) { if (!ids[pid] || !Array.isArray(x.tracks[pid])) return; R.tracks[pid] = x.tracks[pid].slice(0, 60000).map(sample).filter(Boolean).sort(byT); });
		R.events = (Array.isArray(x.events) ? x.events : []).slice(0, 4000).map(event).filter(function (e) { return e && (!e.a || ids[e.a]) && (!e.b || ids[e.b]); });
		R.edits = (Array.isArray(x.edits) ? x.edits : []).slice(0, 4000).map(function (e) { var o = { id: str(e.id, 24), type: str(e.type, 6), pid: ids[e.pid] ? e.pid : '', by: str(e.by, 24), at: fin(e.at, 0, 1e14) || 0 }; if (['set', 'cut', 'ident', 'ev+', 'ev-', 'evt'].indexOf(o.type) < 0) return null; if (o.type === 'set') { o.s = sample(e.s); o.was = e.was ? sample(e.was) : null; if (!o.s) return null; } if (o.type === 'cut' || o.type === 'ident') { o.t0 = fin(e.t0, 0, 4e6); o.t1 = fin(e.t1, 0, 4e6); o.to = ids[e.to] ? e.to : ''; if (o.t0 === null || o.t1 === null) return null; } if (o.type === 'ev+') { o.ev = event(e.ev); if (!o.ev) return null; } if (o.type === 'ev-' || o.type === 'evt') { o.ev = str(e.ev, 24); o.t = fin(e.t, 0, 4e6); } return o; }).filter(Boolean);
		R.comments = notes(x.comments);
		return R.id && R.meta.map ? R : null;
	}
	function sample(s) {
		if (!Array.isArray(s)) return null; var t = fin(s[T], 0, 4e6), x = fin(s[X], -0.2, 1.2), y = fin(s[Y], -0.2, 1.2); if (t === null || x === null || y === null) return null;
		return [Math.round(t), r4(x), r4(y), fin(s[F], -5, 9) === null ? 0 : Math.round(+s[F]), has(s[A]) && fin(s[A], -720, 720) !== null ? Math.round(deg(+s[A])) : null, s[ST] === 'c' ? 'c' : 'o', str(s[SRC], 24), fin(s[FR], 0, 1e9) || 0, has(s[C]) && fin(s[C], 0, 1) !== null ? +(+s[C]).toFixed(2) : 1, s[VIA] ? 1 : 0];
	}
	var KINDS = ['kill', 'death', 'assist', 'respawn', 'hill', 'obj', 'score', 'round', 'result'];
	function event(e) {
		if (!e || KINDS.indexOf(e.type) < 0) return null; var t = fin(e.t, 0, 4e6); if (t === null) return null;
		var o = { id: str(e.id, 24) || newId(), t: Math.round(t), type: e.type, a: str(e.a, 6), b: str(e.b, 6), text: str(e.text, 80), kind: e.kind === 'inferred' ? 'inferred' : 'observed', src: (Array.isArray(e.src) ? e.src : []).slice(0, 12).map(function (s) { return str(s, 24); }) };
		['x', 'y'].forEach(function (k) { var v = fin(e[k], 0, 1); if (v !== null) o[k] = v; }); var n = fin(e.n, 0, 999); if (n !== null) o.n = n; if (e.us !== undefined && fin(e.us, 0, 999) !== null) { o.us = +e.us; o.them = fin(e.them, 0, 999) || 0; } if (e.clock) o.clock = str(e.clock, 8);
		return o;
	}
	function byT(a, b) { return a[T] - b[T]; }

	// ---------- one clock for every recording ----------
	// A recording's own time (v) becomes match time (m) through anchors: moments known in both. Between two cuts the
	// anchors are fitted with one straight line, which also absorbs a recording that runs slightly fast or slow.
	function fit(an) {
		if (!an.length) return null; if (an.length === 1) return { rate: 1, off: an[0].m - an[0].v, resid: 0, n: 1 };
		var n = an.length, sv = 0, sm = 0, svv = 0, svm = 0; an.forEach(function (a) { sv += a.v; sm += a.m; svv += a.v * a.v; svm += a.v * a.m; });
		var den = n * svv - sv * sv, rate = den ? (n * svm - sv * sm) / den : 1, lo = Infinity, hi = -Infinity; an.forEach(function (a) { lo = Math.min(lo, a.v); hi = Math.max(hi, a.v); });
		// Anchors read off a kill feed are each good to a few tenths of a second. A speed difference smaller than that
		// uncertainty is noise, and using it would bend the clock, so it is taken as none.
		if (!(rate > 0.2 && rate < 5) || Math.abs(rate - 1) < 400 / Math.max(1, hi - lo)) rate = 1; var off = (sm - rate * sv) / n, resid = 0; an.forEach(function (a) { resid = Math.max(resid, Math.abs(rate * a.v + off - a.m)); });
		return { rate: rate, off: off, resid: resid, n: n };
	}
	function segs(src) {
		var cuts = (src.sync && src.sync.cuts || []).slice().sort(function (a, b) { return a - b; }), edges = [-Infinity].concat(cuts, [Infinity]), out = [];
		for (var i = 0; i < edges.length - 1; i++) { var an = (src.sync && src.sync.anchors || []).filter(function (a) { return a.v >= edges[i] && a.v < edges[i + 1]; }), f = fit(an); out.push({ v0: edges[i], v1: edges[i + 1], fit: f }); }
		return out;
	}
	function skipped(src, v) { return (src.skip || []).some(function (k) { return v >= k[0] && v < k[1]; }); }
	function toMatch(src, v) { if (skipped(src, v)) return null; var s = segs(src); for (var i = 0; i < s.length; i++) if (v >= s[i].v0 && v < s[i].v1) return s[i].fit ? Math.round(s[i].fit.rate * v + s[i].fit.off) : null; return null; }
	function toVideo(src, m) { var s = segs(src); for (var i = 0; i < s.length; i++) { if (!s[i].fit) continue; var v = (m - s[i].fit.off) / s[i].fit.rate; if (v >= s[i].v0 && v < s[i].v1 && v >= 0 && (!src.dur || v <= src.dur) && !skipped(src, v)) return v; } return null; }
	// What the fit says about a recording: synced or not, and whether it drifts.
	function synced(src) { var s = segs(src), any = false, all = true, rate = 1, resid = 0, n = 0; s.forEach(function (g) { if (g.fit) { any = true; n += g.fit.n; resid = Math.max(resid, g.fit.resid); if (Math.abs(g.fit.rate - 1) > Math.abs(rate - 1)) rate = g.fit.rate; } else all = false; });
		return { ok: any, whole: any && all, n: n, rate: rate, resid: Math.round(resid), drift: Math.abs(rate - 1) > 0.002 || resid > 250, guess: (src.sync.anchors || []).every(function (a) { return a.guess; }) && any }; }
	// Line a recording up with one that is already on the match clock, using the kills both saw. Each "A killed B" is
	// paired with the same kill in order; pairs far from the common offset are dropped.
	function syncByKills(ref, got) {
		var pairs = [], used = {}; got.forEach(function (g) { for (var i = 0; i < ref.length; i++) if (!used[i] && ref[i].k === g.k) { pairs.push({ v: g.v, m: ref[i].t, i: i }); used[i] = 1; break; } });
		if (!pairs.length) return []; var best = [];
		// The true offset is the one most pairs agree on. A wrong pairing (the same two players fighting twice) stands alone.
		pairs.forEach(function (p) { var set = pairs.filter(function (q) { return Math.abs((q.m - q.v) - (p.m - p.v)) < 2000; }); if (set.length > best.length) best = set; });
		// Second pass: re-pair every kill against that offset, so a kill first matched to the wrong twin finds the right one.
		var off = best.reduce(function (n, p) { return n + p.m - p.v; }, 0) / best.length, out = [], taken = {};
		got.forEach(function (g) { var hit = -1, d = 2000; ref.forEach(function (r, i) { var e = Math.abs(r.t - (g.v + off)); if (!taken[i] && r.k === g.k && e < d) { d = e; hit = i; } }); if (hit >= 0) { taken[hit] = 1; out.push({ v: g.v, m: ref[hit].t, auto: 1 }); } });
		return out;
	}

	// Kill-feed text as a reader returned it, one line per kill: killer first, victim last, anything between ignored.
	// Lines whose names are not in the roster are counted, because a recording full of strangers is another match.
	function readFeed(R, text) {
		var out = { kills: [], strange: 0, lines: 0 }; String(text || '').split(/\n+/).forEach(function (line) {
			var tok = line.split(/\s+/).map(function (t) { return t.replace(/^\[[^\]]*\]/, ''); }).filter(function (t) { return t.replace(/[^a-z0-9]/gi, '').length >= 3; }); if (tok.length < 2) return;
			var ids = []; tok.forEach(function (t) { var w = who(R, t); if (w.id && ids.indexOf(w.id) < 0) ids.push(w.id); }); out.lines++;
			if (ids.length >= 2) out.kills.push([ids[0], ids[ids.length - 1]]); else out.strange++;
		});
		return out;
	}

	// ---------- events ----------
	// The same kill read from several recordings is one kill. Two different killers for one death is a conflict a
	// person has to settle; it is flagged, never silently picked. The on-screen clock is not looked at: it repeats.
	function mergeEvents(list) {
		var out = [], conflicts = []; list.slice().sort(function (a, b) { return a.t - b.t; }).forEach(function (e) {
			if (e.type !== 'kill') { var same = out.filter(function (o) { return o.type === e.type && o.a === e.a && o.n === e.n && o.text === e.text && Math.abs(o.t - e.t) <= TOL.dedupe && o.type !== 'score'; })[0]; if (same) { e.src.forEach(function (s) { if (same.src.indexOf(s) < 0) same.src.push(s); }); return; } out.push(copy(e)); return; }
			var twin = null, clash = null; for (var i = out.length - 1; i >= 0 && e.t - out[i].t <= TOL.dedupe; i--) { var o = out[i]; if (o.type !== 'kill' || o.b !== e.b) continue; if (o.a === e.a) { twin = o; break; } clash = o; }
			if (twin) { e.src.forEach(function (s) { if (twin.src.indexOf(s) < 0) twin.src.push(s); }); if (!has(twin.x) && has(e.x)) { twin.x = e.x; twin.y = e.y; } return; }
			var c = copy(e); if (clash) { c.flag = clash.flag = 'conflict'; conflicts.push({ k: 'kill', t: c.t, pid: c.b, ids: [clash.id, c.id] }); } out.push(c);
		});
		return { events: out, conflicts: conflicts };
	}

	// ---------- the track a player really has ----------
	function link(a, b, P) {
		var dt = b[T] - a[T]; if (dt <= 0) return null;
		if (a[F] !== b[F] && !(dt <= TOL.obs && a[SRC] === b[SRC])) return null; // a floor change nobody watched happen
		var cuts = P && P.cuts[a[SRC]]; if (cuts && a[SRC] === b[SRC]) for (var i = 0; i < cuts.length; i++) if (cuts[i] > a[T] && cuts[i] <= b[T]) return null;
		var d = Math.hypot(b[X] - a[X], b[Y] - a[Y]), v = d / (dt / 1000);
		if (P && P.walls && d > 0) for (var w = 0; w < P.walls.length; w++) if (crosses(a, b, P.walls[w])) return null;
		if (dt <= TOL.obs) return v <= TOL.vmax * 3 ? 'o' : null; // a jump that fast is a misread, not a run
		return dt <= TOL.interp && v <= TOL.vmax ? 'e' : null;
	}
	function crosses(a, b, w) { var d = function (px, py, qx, qy, rx, ry) { return (qx - px) * (ry - py) - (qy - py) * (rx - px); }, d1 = d(w[0], w[1], w[2], w[3], a[X], a[Y]), d2 = d(w[0], w[1], w[2], w[3], b[X], b[Y]), d3 = d(a[X], a[Y], b[X], b[Y], w[0], w[1]), d4 = d(a[X], a[Y], b[X], b[Y], w[2], w[3]); return d1 * d2 < 0 && d3 * d4 < 0; }
	// Several recordings can see one player. Their own view wins; where two views disagree it is recorded as a conflict.
	function reconcile(raw, pid, conflicts) {
		var out = [], i = 0, S = raw.slice().sort(byT);
		while (i < S.length) {
			var j = i, own = [], seen = []; while (j < S.length && S[j][T] - S[i][T] < 250) { (S[j][VIA] ? seen : own).push(S[j]); j++; }
			if (own.length) { own.forEach(function (s) { if (!out.length || out[out.length - 1][T] !== s[T]) out.push(s); }); seen.forEach(function (s) { var d = Math.hypot(s[X] - own[0][X], s[Y] - own[0][Y]); if (d > TOL.conflict || s[F] !== own[0][F]) conflicts.push({ k: 'pos', pid: pid, t: s[T], d: r4(d), src: [own[0][SRC], s[SRC]] }); }); }
			else { var best = seen[0]; seen.forEach(function (s) { if (s[C] > best[C]) best = s; if (s[SRC] !== seen[0][SRC] && (Math.hypot(s[X] - seen[0][X], s[Y] - seen[0][Y]) > TOL.conflict || s[F] !== seen[0][F])) conflicts.push({ k: 'pos', pid: pid, t: s[T], d: r4(Math.hypot(s[X] - seen[0][X], s[Y] - seen[0][Y])), src: [seen[0][SRC], s[SRC]] }); }); out.push(best); }
			i = j;
		}
		return out;
	}
	// Works a review out once: every later question (where was everyone at T?) reads from this and changes nothing.
	function prep(R) {
		var P = { R: R, tracks: {}, lives: {}, conflicts: [], cuts: {}, walls: R.meta.walls || null, events: [], dur: 0 }, raw = {}, extra = [], gone = {}, moved = {};
		R.sources.forEach(function (s) { P.cuts[s.id] = (s.sync.cuts || []).map(function (c) { var a = toMatch(s, Math.max(0, c - 1)), b = toMatch(s, c); return has(b) ? b : a; }).filter(has); });
		R.players.forEach(function (p) { raw[p.id] = (R.tracks[p.id] || []).slice(); });
		// Corrections, in the order they were made. The recordings' own readings are never changed, so a fix can be undone.
		var sets = {}; R.edits.forEach(function (e) {
			if (e.type === 'cut' && raw[e.pid]) raw[e.pid] = raw[e.pid].filter(function (s) { return s[T] < e.t0 || s[T] > e.t1; });
			else if (e.type === 'ident' && raw[e.pid] && raw[e.to]) { var mv = raw[e.pid].filter(function (s) { return s[T] >= e.t0 && s[T] <= e.t1; }); raw[e.pid] = raw[e.pid].filter(function (s) { return s[T] < e.t0 || s[T] > e.t1; }); raw[e.to] = raw[e.to].concat(mv); }
			else if (e.type === 'set' && raw[e.pid]) (sets[e.pid] = sets[e.pid] || []).push(e.s);
			else if (e.type === 'ev+') extra.push(e.ev); else if (e.type === 'ev-') gone[e.ev] = 1; else if (e.type === 'evt') moved[e.ev] = e.t;
		});
		R.players.forEach(function (p) {
			var t = reconcile(raw[p.id], p.id, P.conflicts); (sets[p.id] || []).forEach(function (s) { t = t.filter(function (o) { return Math.abs(o[T] - s[T]) > 60; }); t.push(s); }); t.sort(byT);
			// A person's fix settles any disagreement at that moment.
			P.conflicts = P.conflicts.filter(function (c) { return !(c.pid === p.id && c.k === 'pos' && (sets[p.id] || []).some(function (s) { return Math.abs(s[T] - c.t) <= 400; })); });
			P.tracks[p.id] = t;
		});
		var M = mergeEvents(R.events.filter(function (e) { return !gone[e.id]; }).map(function (e) { return has(moved[e.id]) ? Object.assign({}, e, { t: moved[e.id] }) : e; }).concat(extra.filter(function (e) { return !gone[e.id]; })));
		P.events = M.events; P.conflicts = P.conflicts.concat(M.conflicts);
		R.players.forEach(function (p) { P.lives[p.id] = lives(P, p.id); P.lives[p.id].forEach(function (l) { if (l.guess && l.n > 1) P.events.push({ id: 'r' + p.id + l.n, t: l.s, type: 'respawn', a: p.id, b: '', text: '', kind: 'inferred', src: [] }); }); });
		P.events.sort(function (a, b) { return a.t - b.t; });
		var end = R.meta.dur || 0; R.players.forEach(function (p) { var t = P.tracks[p.id]; if (t.length) end = Math.max(end, t[t.length - 1][T]); }); P.events.forEach(function (e) { end = Math.max(end, e.t); }); P.dur = end;
		return P;
	}
	// A life runs from a spawn to a death. Nothing joins one life to the next.
	function lives(P, pid) {
		var t = P.tracks[pid], D = P.events.filter(function (e) { return (e.type === 'kill' && e.b === pid) || (e.type === 'death' && e.a === pid); }), RS = P.events.filter(function (e) { return e.type === 'respawn' && e.a === pid && e.kind !== 'inferred'; }), out = [], pl = player(P.R, pid);
		var start = t.length ? t[0][T] : null, at = null, guess = false; if (pl && has(pl.joined)) start = start === null ? pl.joined : Math.max(start, pl.joined);
		D.forEach(function (d, i) {
			if (start === null || d.t < start) return; out.push({ n: out.length + 1, s: start, e: d.t, at: at, guess: guess, death: d });
			var next = D[i + 1], rs = RS.filter(function (r) { return r.t > d.t && (!next || r.t <= next.t); })[0];
			if (rs) { start = rs.t; at = has(rs.x) ? [rs.x, rs.y] : null; guess = false; }
			else { var sm = t.filter(function (s) { return s[T] >= d.t + TOL.dead && (!next || s[T] < next.t); })[0]; start = sm ? sm[T] : null; at = null; guess = true; }
		});
		if (start !== null) out.push({ n: out.length + 1, s: start, e: null, at: at, guess: guess, death: null });
		return out;
	}
	function lifeAt(P, pid, t) { var L = P.lives[pid]; for (var i = 0; i < L.length; i++) if (t >= L[i].s && (L[i].e === null || t < L[i].e)) return L[i]; return null; }
	function lower(t, time) { var lo = 0, hi = t.length; while (lo < hi) { var mid = (lo + hi) >> 1; if (t[mid][T] <= time) lo = mid + 1; else hi = mid; } return lo; } // first index with t > time

	// ---------- where everyone is at one instant ----------
	// Depends only on the prepared review and the time, so scrubbing to T and playing to T give the same picture.
	function stateAt(P, time) {
		return P.R.players.map(function (p) {
			var o = { id: p.id, team: p.team, n: p.n, name: label(p), st: 'out', known: false, x: null, y: null, floor: 0, face: null, est: false, route: [], mark: null, life: 0 }, t = P.tracks[p.id], L = lifeAt(P, p.id, time);
			if (!L) { // dead, not yet in, or gone: no route, no arrow. A death stays marked for a moment.
				var last = null; P.lives[p.id].forEach(function (l) { if (l.e !== null && l.e <= time) last = l; });
				if (last) { o.st = 'dead'; if (time - last.e <= TOL.mark) { var spot = deathSpot(P, p.id, last); if (spot) o.mark = spot; } }
				return o;
			}
			o.st = 'alive'; o.life = L.n; var i0 = lower(t, L.s - 1), i1 = lower(t, time), pts = [], seg = null, prev = null;
			var push = function (s, k) { if (!seg || seg.k !== k) { seg = { k: k, pts: prev && k ? [[prev[X], prev[Y]]] : [] }; o.route.push(seg); } seg.pts.push([s[X], s[Y]]); };
			if (L.at && (i0 >= i1 || t[i0][T] > L.s)) { prev = [L.s, L.at[0], L.at[1], t[i0] && i0 < i1 ? t[i0][F] : 0, null, 'o', '', 0, 1, 0]; seg = { k: 'o', pts: [[prev[X], prev[Y]]] }; o.route.push(seg); }
			for (var i = i0; i < i1; i++) { var s = t[i], k = prev ? link(prev, s, P) : 'o'; if (prev && !k) { seg = { k: 'o', pts: [[s[X], s[Y]]] }; o.route.push(seg); } else if (!prev) { seg = { k: 'o', pts: [[s[X], s[Y]]] }; o.route.push(seg); } else push(s, k); prev = s; }
			void pts; if (!prev) return o;
			var nx = t[i1] && (L.e === null || t[i1][T] <= L.e) ? t[i1] : null, k2 = nx ? link(prev, nx, P) : null;
			if (prev[T] === time) { o.known = true; o.x = prev[X]; o.y = prev[Y]; o.floor = prev[F]; o.face = prev[A]; }
			else if (k2) { var f = (time - prev[T]) / (nx[T] - prev[T]); o.known = true; o.est = k2 === 'e'; o.x = r4(prev[X] + (nx[X] - prev[X]) * f); o.y = r4(prev[Y] + (nx[Y] - prev[Y]) * f); o.floor = f < 0.5 ? prev[F] : nx[F]; o.face = has(prev[A]) && has(nx[A]) ? Math.round(deg(prev[A] + turn(prev[A], nx[A]) * f)) : null; push([0, o.x, o.y], k2); }
			else if (time - prev[T] <= TOL.hold) { o.known = true; o.x = prev[X]; o.y = prev[Y]; o.floor = prev[F]; o.face = prev[A]; }
			else { o.x = prev[X]; o.y = prev[Y]; o.floor = prev[F]; } // last seen here; drawn hollow, with no arrow
			o.route = o.route.filter(function (g) { return g.pts.length; });
			return o;
		});
	}
	function deathSpot(P, pid, L) { var d = L.death; if (d && has(d.x)) return { x: d.x, y: d.y }; var t = P.tracks[pid], i = lower(t, L.e) - 1; return i >= 0 && t[i][T] >= L.s && L.e - t[i][T] <= TOL.interp ? { x: t[i][X], y: t[i][Y] } : null; }

	// ---------- what each player's record is made of ----------
	function coverage(P, pid) {
		var t = P.tracks[pid], o = { own: 0, seen: 0, gap: 0, unresolved: 0, alive: 0, ranges: [] }, add = function (k, s, e) { if (e <= s) return; o[k] += e - s; var last = o.ranges[o.ranges.length - 1]; if (last && last.k === k && last.e === s) last.e = e; else o.ranges.push({ k: k, s: s, e: e }); };
		var L = P.lives[pid]; if (!L.length) { if (P.dur) add('gap', 0, P.dur); o.alive = P.dur; return o; }
		if (L[0].s > 0 && !has((player(P.R, pid) || {}).joined)) add('gap', 0, L[0].s);
		L.forEach(function (l) {
			var end = l.e === null ? P.dur : l.e, i0 = lower(t, l.s - 1), i1 = lower(t, end), at = l.s; o.alive += Math.max(0, end - l.s);
			for (var i = i0; i < i1; i++) { var s = t[i], nx = i + 1 < i1 ? t[i + 1] : null; if (s[T] > at) add('gap', at, s[T]); if (nx && link(s, nx, P)) { add(s[VIA] && nx[VIA] ? 'seen' : 'own', s[T], nx[T]); at = nx[T]; } else { var hold = Math.min(end, s[T] + TOL.hold); add(s[VIA] ? 'seen' : 'own', s[T], hold); at = hold; } }
			if (end > at) add('gap', at, end);
		});
		P.conflicts.filter(function (c) { return c.pid === pid; }).forEach(function () { o.unresolved += 250; });
		return o;
	}
	// A review is only called complete when the evidence is. Otherwise it is partial and says why.
	function status(P) {
		var why = [], R = P.R; if (!P.dur) why.push('No recordings or tracks yet.');
		R.players.forEach(function (p) { var c = coverage(P, p.id); if (!P.tracks[p.id].length) why.push(label(p) + ': nothing recorded.'); else if (c.gap > c.alive * TOL.gapOk + 1000) why.push(label(p) + ': ' + Math.round(c.gap / 1000) + ' s missing.'); });
		R.sources.forEach(function (s) { if (s.kind === 'data') return; var y = synced(s); if (!y.ok) why.push(s.name + ': not lined up with the match clock.'); else if (y.guess) why.push(s.name + ': match start was assumed, not marked.'); else if (y.drift) why.push(s.name + ': timing drifts, add an anchor.'); if (s.state !== 'done') why.push(s.name + ': not fully read.'); });
		if (P.conflicts.length) why.push(P.conflicts.length + (P.conflicts.length === 1 ? ' disagreement' : ' disagreements') + ' between recordings to settle.');
		var guess = 0; R.players.forEach(function (p) { P.lives[p.id].forEach(function (l) { if (l.guess && l.n > 1) guess++; }); }); if (guess) why.push(guess + (guess === 1 ? ' respawn time is' : ' respawn times are') + ' estimated.');
		return { complete: !why.length, why: why };
	}

	// ---------- turning what recordings read into tracks ----------
	// Each recording keeps its raw readings in its own time (src.raw: pos [[v, x, y, facing, conf, floor]], feed [[v, a, b]]).
	// build() puts them on the match clock again from scratch, so re-syncing or re-reading one recording never touches
	// corrections, notes or other recordings.
	function build(R) {
		var povs = R.sources.filter(function (s) { return s.kind !== 'data' && s.raw; }), ids = {}; povs.forEach(function (s) { ids[s.id] = 1; });
		var kills = function (s) { return (s.raw.feed || []).map(function (f) { return { k: f[1] + '>' + f[2], v: f[0], a: f[1], b: f[2] }; }); };
		// The match clock comes from the first recording someone marked the start in. Failing that, the first recording's
		// own start is assumed, and the review says so.
		var ref = povs.filter(function (s) { return s.sync.anchors.some(function (a) { return !a.auto; }); })[0] || povs[0];
		if (ref && !ref.sync.anchors.length) ref.sync.anchors = [{ v: 0, m: 0, auto: 1, guess: 1 }];
		if (ref) { var rk = kills(ref).map(function (k) { return { k: k.k, t: toMatch(ref, k.v) }; }).filter(function (k) { return has(k.t); });
			povs.forEach(function (s) { if (s === ref || s.sync.anchors.some(function (a) { return !a.auto; })) return; s.sync.anchors = syncByKills(rk, kills(s)); }); }
		Object.keys(R.tracks).forEach(function (pid) { R.tracks[pid] = R.tracks[pid].filter(function (s) { return !ids[s[SRC]]; }); });
		R.events = R.events.filter(function (e) { return !(e.auto && e.src.every(function (s) { return ids[s]; })); });
		povs.forEach(function (s) { kills(s).forEach(function (k) { var t = toMatch(s, k.v); if (has(t) && t >= 0) R.events.push({ id: newId(), t: t, type: 'kill', a: k.a, b: k.b, text: '', kind: 'observed', src: [s.id], auto: 1 }); }); });
		var merged = mergeEvents(R.events).events;
		povs.forEach(function (s) {
			if (s.kind !== 'pov' || !player(R, s.pid)) return; var deaths = merged.filter(function (e) { return e.type === 'kill' && e.b === s.pid; }).map(function (e) { return e.t; }), tr = R.tracks[s.pid] = R.tracks[s.pid] || [];
			(s.raw.pos || []).forEach(function (p) { var t = toMatch(s, p[0]); if (!has(t) || t < 0) return; if (deaths.some(function (d) { return t >= d && t < d + TOL.dead; })) return; tr.push([t, r4(p[1]), r4(p[2]), p[5] || 0, has(p[3]) ? Math.round(deg(p[3])) : null, 'o', s.id, Math.round(p[0]), has(p[4]) ? +(+p[4]).toFixed(2) : 1, 0]); });
			tr.sort(byT);
		});
		R.rev++; return R;
	}

	// ---------- files ----------
	var CSV = ['row', 't_ms', 'player', 'team', 'x', 'y', 'floor', 'facing_deg', 'state', 'confidence', 'seen_by', 'target', 'value', 'note'];
	function csvRows(text) { var out = [], row = [], cell = '', q = false; text = String(text).replace(/^\ufeff/, ''); for (var i = 0; i < text.length; i++) { var c = text[i]; if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; } else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; } else cell += c; } if (cell !== '' || row.length) { row.push(cell); out.push(row); } return out.filter(function (r) { return r.some(function (c) { return c.trim() !== ''; }); }); }
	// A track file: one line per reading or event. Players are named as in the roster, or us1..us4 and them1..them4.
	function importRows(R, rows, name) {
		var src = { id: newId(), kind: 'data', pid: '', name: str(name, 80), size: 0, fp: '', dur: 0, done: 0, state: 'done', err: '', sync: { anchors: [{ v: 0, m: 0 }], cuts: [] }, skip: [] }, bad = [], n = 0, ev = 0;
		var find = function (s) { s = String(s || '').trim(); var m = /^(us|them)\s*(\d)$/i.exec(s); if (m) return (m[1][0].toLowerCase()) + m[2]; if (player(R, s)) return s; var hit = R.players.filter(function (p) { return p.name && norm(p.name) === norm(s); }); return hit.length === 1 ? hit[0].id : null; };
		rows.forEach(function (o, i) {
			var kind = String(o.row || 'sample').trim().toLowerCase(), t = fin(o.t_ms, 0, 4e6), line = 'Line ' + (i + 2) + ': '; if (t === null) return bad.push(line + 'needs t_ms, the time in milliseconds since the match started.');
			if (kind === 'sample') {
				var pid = find(o.player); if (!pid || !player(R, pid)) return bad.push(line + 'player "' + str(o.player, 24) + '" is not in the roster.'); if (/^dead$/i.test(String(o.state || '').trim())) return;
				var by = String(o.seen_by || '').trim() ? find(o.seen_by) : null, f = String(o.facing_deg == null ? '' : o.facing_deg).trim(), s = sample([t, o.x, o.y, o.floor || 0, f === '' ? null : f, 'o', src.id, 0, String(o.confidence == null ? '' : o.confidence).trim() === '' ? 1 : o.confidence, by && by !== pid ? 1 : 0]);
				if (!s || fin(o.x, 0, 1) === null || fin(o.y, 0, 1) === null) return bad.push(line + 'x and y must be between 0 and 1.'); (R.tracks[pid] = R.tracks[pid] || []).push(s); n++;
			} else if (KINDS.indexOf(kind) >= 0) {
				var a = find(o.player), b = find(o.target); if ((kind === 'kill' && (!a || !b)) || ((kind === 'respawn' || kind === 'death') && !a)) return bad.push(line + 'a ' + kind + ' needs ' + (kind === 'kill' ? 'player and target' : 'a player') + ' from the roster.');
				var e = event({ t: t, type: kind, a: a || '', b: b || '', text: o.note, n: String(o.value == null ? '' : o.value).trim() === '' ? undefined : o.value, x: String(o.x == null ? '' : o.x).trim() === '' ? undefined : o.x, y: String(o.y == null ? '' : o.y).trim() === '' ? undefined : o.y, src: [src.id] }); if (e) { R.events.push(e); ev++; }
			} else bad.push(line + 'row type "' + str(kind, 16) + '" is not known.');
		});
		Object.keys(R.tracks).forEach(function (k) { R.tracks[k].sort(byT); }); if (n || ev) { R.sources.push(src); R.rev++; }
		return { samples: n, events: ev, bad: bad };
	}
	function importCSV(R, text, name) { var rows = csvRows(text); if (rows.length < 2) return { samples: 0, events: 0, bad: ['The file has no rows.'] }; var head = rows[0].map(function (h) { return h.trim().toLowerCase(); }); if (head.indexOf('t_ms') < 0 || head.indexOf('player') < 0) return { samples: 0, events: 0, bad: ['The first line must name the columns, with at least t_ms and player.'] }; return importRows(R, rows.slice(1).map(function (r) { var o = {}; head.forEach(function (h, j) { o[h] = r[j]; }); return o; }), name); }
	function importJSON(R, text, name) { var o; try { o = JSON.parse(text); } catch (e) { return { samples: 0, events: 0, bad: ['That is not a readable JSON file.'] }; } var rows = Array.isArray(o) ? o : o && o.rows; if (!Array.isArray(rows)) return { samples: 0, events: 0, bad: ['The file needs a list called "rows".'] }; return importRows(R, rows.filter(function (r) { return r && typeof r === 'object'; }), name); }

	// ---------- corrections ----------
	function edit(R, e) { e.id = newId(); e.at = Date.now(); R.edits.push(e); R.rev++; return R; }
	function undo(R) { var e = R.edits.pop(); if (e) R.rev++; return e || null; }

	// ---------- notes ----------
	function notes(list) {
		var seen = {}; return (Array.isArray(list) ? list : []).slice(0, 2000).map(function (c) {
			if (!c || typeof c !== 'object') return null; var o = { id: str(c.id, 24).replace(/[^a-z0-9]/gi, ''), parent: str(c.parent, 24).replace(/[^a-z0-9]/gi, ''), by: { fp: str(c.by && c.by.fp, 40), name: str(c.by && c.by.name, 24) }, at: fin(c.at, 0, 1e14) || 0, ed: fin(c.ed, 0, 1e14) || 0, t: fin(c.t, 0, 4e6) || 0, text: str(c.text, 600), done: c.done === true, gone: c.gone === true, floor: fin(c.floor, -5, 9) || 0 };
			if (!o.id || seen[o.id]) return null; seen[o.id] = 1; var t2 = fin(c.t2, 0, 4e6); if (t2 !== null && t2 > o.t) o.t2 = t2; if (c.pid) o.pid = str(c.pid, 6); var life = fin(c.life, 1, 99); if (life) o.life = life; var hill = fin(c.hill, 1, 9); if (hill) o.hill = hill;
			if (Array.isArray(c.pin) && fin(c.pin[0], 0, 1) !== null && fin(c.pin[1], 0, 1) !== null) o.pin = [r4(+c.pin[0]), r4(+c.pin[1])];
			if (Array.isArray(c.draw)) { o.draw = c.draw.slice(0, 200).map(function (p) { return Array.isArray(p) && fin(p[0], 0, 1) !== null && fin(p[1], 0, 1) !== null ? [r4(+p[0]), r4(+p[1])] : null; }).filter(Boolean); if (o.draw.length < 2) delete o.draw; }
			return o;
		}).filter(Boolean);
	}
	// Two copies of a discussion become one: every note once, the newer edit of each kept. Deleting is an edit too.
	function mergeNotes(mine, theirs) { var by = {}, out = []; mine.forEach(function (c) { by[c.id] = c; out.push(c); }); var changed = false; notes(theirs).forEach(function (c) { var m = by[c.id]; if (!m) { out.push(c); by[c.id] = c; changed = true; } else if (c.ed > m.ed) { out[out.indexOf(m)] = c; by[c.id] = c; changed = true; } }); return { list: out.sort(function (a, b) { return a.t - b.t || a.at - b.at; }), changed: changed }; }
	function noteMark(list) { var m = 0; list.forEach(function (c) { m = Math.max(m, c.ed); }); return list.length + ':' + m; }
	function mentions(text, names) { return names.filter(function (n) { return n && new RegExp('(^|\\s)@' + n.replace(/[^a-z0-9]/gi, '\\$&') + '(?![a-z0-9])', 'i').test(text); }); }

	// ---------- checking a reconstruction against frames someone marked by hand ----------
	// truth: { samples: [{ pid, t, x, y, face }], events: [{ type, a, b, t }] }. Errors are in map widths, degrees and
	// milliseconds. Nothing here can make a result look better than it is: a reading that is missing counts as missing.
	function validate(P, truth, tol) {
		tol = tol || { pos: 0.03, ang: 20, time: 300 }; var pe = [], ae = [], miss = 0, faceMiss = 0, faceN = 0;
		truth.samples.forEach(function (s) { var st = stateAt(P, s.t).filter(function (p) { return p.id === s.pid; })[0]; if (!st || !st.known) { miss++; return; } pe.push(Math.hypot(st.x - s.x, st.y - s.y)); if (has(s.face)) { faceN++; if (has(st.face)) ae.push(Math.abs(turn(st.face, s.face))); else faceMiss++; } });
		var te = [], found = 0, used = {}; truth.events.forEach(function (e) { var hit = null, d = tol.time * 4; P.events.forEach(function (o) { if (used[o.id] || o.type !== e.type || o.a !== (e.a || '') || o.b !== (e.b || '')) return; if (Math.abs(o.t - e.t) < d) { d = Math.abs(o.t - e.t); hit = o; } }); if (hit) { used[hit.id] = 1; te.push(hit.t - e.t); if (Math.abs(hit.t - e.t) <= tol.time) found++; } });
		var extra = P.events.filter(function (o) { return !used[o.id] && o.kind !== 'inferred' && truth.events.some(function (e) { return e.type === o.type; }); }).length, q = function (a, f) { if (!a.length) return null; var s = a.slice().sort(function (x, y) { return x - y; }); return s[Math.min(s.length - 1, Math.floor(f * s.length))]; }, mean = function (a) { return a.length ? a.reduce(function (n, v) { return n + v; }, 0) / a.length : null; };
		return { tol: tol, frames: truth.samples.length, located: pe.length, coverage: truth.samples.length ? pe.length / truth.samples.length : null, posMean: mean(pe), posP95: q(pe, 0.95), posMax: q(pe, 1), posWithin: pe.length ? pe.filter(function (v) { return v <= tol.pos; }).length / pe.length : null,
			faceFrames: faceN, faceRead: ae.length, angMean: mean(ae), angP95: q(ae, 0.95), angWithin: ae.length ? ae.filter(function (v) { return v <= tol.ang; }).length / ae.length : null,
			events: truth.events.length, eventsFound: found, eventsExtra: extra, timeMean: mean(te.map(Math.abs)), timeMax: te.length ? Math.max.apply(null, te.map(Math.abs)) : null, timeBias: mean(te), conflicts: P.conflicts.length, missing: miss, faceMissing: faceMiss };
	}

	return { I: { T: T, X: X, Y: Y, F: F, A: A, ST: ST, SRC: SRC, FR: FR, C: C, VIA: VIA }, TOL: TOL, CSV: CSV, KINDS: KINDS, has: has, newId: newId, norm: norm, alike: alike, deg: deg, turn: turn, create: create, clean: clean, label: label, player: player, who: who, readFeed: readFeed, sample: sample, event: event, fit: fit, segs: segs, toMatch: toMatch, toVideo: toVideo, synced: synced, syncByKills: syncByKills, mergeEvents: mergeEvents, prep: prep, lifeAt: lifeAt, stateAt: stateAt, coverage: coverage, status: status, build: build, importCSV: importCSV, importJSON: importJSON, edit: edit, undo: undo, notes: notes, mergeNotes: mergeNotes, noteMark: noteMark, mentions: mentions, validate: validate };
});
