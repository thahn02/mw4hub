/* MW4 Hub - the live match screen. The clock, sides and alerts are live-engine.js; this draws them, keeps the match on the
   device, and passes the caller's match to teammates' devices. It never touches the game: only taps and a timer. */
(function () {
	'use strict';
	var L = window.MW4Live, root = document.querySelector('[data-live]'), dataEl = document.getElementById('mw4-live-data');
	if (!root || !dataEl || !L) return;
	var D = JSON.parse(dataEl.textContent), KEY = 'mw4hub:live', PREF = 'mw4hub:live:prefs', BOOKS = 'mw4hub:playbooks', ASSETS = root.getAttribute('data-assets');
	var ROLE = {}; D.roles.forEach(function (r) { ROLE[r.key] = r; });
	function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
	function ls(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
	function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
	function rid() { var a = new Uint8Array(8); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
	function $(s) { return root.querySelector(s); }
	function mapBy(slug) { return slug === 'demo' ? D.demo : D.maps.filter(function (m) { return m.slug === slug; })[0]; }
	function seg(attr, list, on) { return '<div class="seg" role="group">' + list.map(function (x) { return '<button type="button" ' + attr + '="' + esc(x[0]) + '" aria-pressed="' + (x[0] === on) + '" class="' + (x[0] === on ? 'is-on' : '') + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>'; }

	// ---------- what is chosen before a match ----------
	var q = new URLSearchParams(location.search), last = ls('mw4hub:match', {}) || {}, pref = ls(PREF, {}) || {};
	var set = { map: (mapBy(q.get('map') || '') || mapBy(pref.map || '') || mapBy(last.map || '') || D.maps[0]).slug, rules: pref.rules || 'cdl', role: ROLE[pref.role] ? pref.role : 'ar', side: null, book: pref.book || '', sound: pref.sound || 'vibrate', mates: !!pref.mates, len: pref.len || 60, delay: pref.delay || 15, duties: pref.duties || { ar: 'ar', flex: 'flex', entry: 'entry', sub: 'sub' } };
	if (set.map === 'demo') set.map = D.maps[0].slug;
	var S = null, mem = {}, books = [], team = null, off = 0, msg = '', panel = false, popT = 0, shownRev = '';
	function savePref() { lsSet(PREF, { map: set.map, rules: set.rules, role: set.role, book: set.book, sound: set.sound, mates: set.mates, len: set.len, delay: set.delay, duties: set.duties }); }
	function myBooks(slug) { return (ls(BOOKS, []) || []).filter(function (b) { return b && b.map === slug && b.pub; }).map(function (b) { return L.cleanBook({ id: b.id, name: b.name, entries: b.pub.entries, rev: b.pub.rev }, b.map); }); }
	function now() { return Date.now() + off; }
	function rules() { var r = D.rules.filter(function (x) { return x.id === (S ? S.rules : set.rules); })[0] || D.rules[0], o = {}; Object.keys(r).forEach(function (k) { o[k] = r[k]; }); if (r.custom) o.hill = set.len; return o; }
	function M() { return mapBy(S ? S.map : set.map); }
	function ctx() { var m = M(); return { rules: rules(), hills: m.hills.length, books: books.concat(m.book ? [m.book] : []), names: m.hills.map(function (h) { return h.name; }), sides: m.sides }; }
	function duty() { return set.duties[set.role] || set.role; }
	function save() { if (S && !S.demo) lsSet(KEY, { S: S, mem: mem, set: { len: set.len, duties: set.duties }, book: books[0] || null, team: team ? { code: team.code, host: team.host } : null, off: off }); }
	function forget() { try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ } }

	// ---------- setup ----------
	var squad = ls('mw4hub:squad', {}) || {};
	function names(k) { return (Array.isArray(squad.players) ? squad.players : []).filter(function (p) { return p && p.r === k && String(p.n || '').trim(); }).map(function (p) { return String(p.n).slice(0, 24); }).join(' & '); }
	function setup() {
		document.documentElement.classList.remove('lv-on');
		var m = mapBy(set.map), mine = myBooks(m.slug), r = rules(), bad = L.check([], 0, set.duties), side = function (s) { return '<button type="button" class="ls-side is-' + s + (set.side === s ? ' is-on' : '') + '" data-ls-side="' + s + '" aria-pressed="' + (set.side === s) + '"><b>' + esc(m.sides[s].name) + '</b><span>' + (s === 'a' ? 'Blue' : 'Orange') + ' on the map</span></button>'; };
		if (set.book && !mine.some(function (b) { return b.id === set.book; })) set.book = '';
		root.innerHTML = (msg ? '<p class="lo-old" role="status">' + esc(msg) + '</p>' : '') + '<div class="ls"><div class="ls-main">' +
			'<div class="ls-row"><h2 class="mappick"><select data-ls-map aria-label="Map">' + D.maps.map(function (x) { return '<option value="' + x.slug + '"' + (x === m ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></h2><select data-ls-rules aria-label="Ruleset">' + D.rules.map(function (x) { return '<option value="' + x.id + '"' + (x.id === set.rules ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></div>' +
			(r.custom ? '<label class="ls-num">Seconds per hill <input type="number" data-ls-len min="20" max="180" value="' + set.len + '"></label>' : '') +
			'<h3>Your role</h3><div class="ls-roles">' + D.roles.map(function (x) { var n = names(x.key); return '<button type="button" data-ls-role="' + x.key + '" style="--role:' + x.color + '" class="' + (x.key === set.role ? 'is-on' : '') + '" aria-pressed="' + (x.key === set.role) + '"><i></i>' + esc(x.name) + (n ? '<span>' + esc(n) + '</span>' : '') + '</button>'; }).join('') + '</div>' +
			'<h3>Where is your team spawning?</h3>' +
			'<div class="ls-map"><div class="ls-plane"><img src="' + esc(m.img) + '" alt="' + esc(m.name) + ' with both starting spawns marked" width="900" height="900">' + ['a', 'b'].map(function (s) { return '<button type="button" class="ls-zone is-' + s + (set.side === s ? ' is-on' : '') + '" data-ls-side="' + s + '" style="left:' + m.sides[s].at[0] * 100 + '%;top:' + m.sides[s].at[1] * 100 + '%" aria-label="' + esc(m.sides[s].name) + ' spawn"></button>'; }).join('') + m.hills.map(function (h, i) { return '<span class="ls-hill" style="left:' + h.x * 100 + '%;top:' + h.y * 100 + '%">' + (i + 1) + '</span>'; }).join('') + '</div></div>' +
			'<div class="ls-sides">' + side('a') + side('b') + '</div>' +
			'<div class="ls-go"><button type="button" class="btn btn-primary ls-start" data-ls-start' + (set.side ? '' : ' disabled') + '>' + (set.side ? 'Tap when P1 opens' : 'Pick your spawn first') + '</button>' +
			'<details><summary>Start another way</summary><div class="ls-alt"><div><button type="button" class="btn" data-ls-count' + (set.side ? '' : ' disabled') + '>Count down from kickoff</button><label>Seconds until P1 opens <input type="number" data-ls-delay min="1" max="90" value="' + set.delay + '"></label></div>' +
			'<div><button type="button" class="btn" data-ls-late' + (set.side ? '' : ' disabled') + '>Join late</button><label>Hill <select data-ls-hill>' + m.hills.map(function (h, i) { return '<option value="' + (i + 1) + '">P' + (i + 1) + '</option>'; }).join('') + '</select></label><label>Seconds left <input type="number" data-ls-left min="1" max="' + r.hill + '" value="' + Math.min(30, r.hill) + '"></label></div></div></details></div>' +
			'</div><div class="ls-aside">' +
			'<label class="ls-field">Plan<select data-ls-book><option value="">Suggested plan</option>' + mine.map(function (b) { return '<option value="' + b.id + '"' + (b.id === set.book ? ' selected' : '') + '>' + esc(b.name) + '</option>'; }).join('') + '</select></label>' +
			'<label class="ls-field">Alerts<select data-ls-sound>' + [['silent', 'Silent, on screen only'], ['vibrate', 'Vibrate (Android)'], ['tone', 'Tone'], ['voice', 'Voice']].map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === set.sound ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label>' +
			'<details class="pl-fold"' + (bad.length ? ' open' : '') + '><summary>Who covers what</summary><p class="muted">Swap jobs without changing anyone\u2019s role.</p>' + D.roles.map(function (x) { return '<label class="ls-field">' + esc(x.name) + '<select data-ls-duty="' + x.key + '">' + D.roles.map(function (y) { return '<option value="' + y.key + '"' + (set.duties[x.key] === y.key ? ' selected' : '') + '>' + esc(y.duty) + '</option>'; }).join('') + '</select></label>'; }).join('') + bad.map(function (b) { return '<p class="ls-warn">' + esc(b) + '</p>'; }).join('') + '</details>' +
			'<details class="pl-fold"' + (q.get('join') ? ' open' : '') + '><summary>Play as a team</summary><p class="muted">One caller starts the match and flips. Everyone else sees their own role on their own phone.</p><button type="button" class="btn" data-ls-host>I\u2019m the caller: start a team</button><div class="ls-join"><input type="text" data-ls-code maxlength="6" autocapitalize="characters" autocomplete="off" placeholder="Code" aria-label="Team code" value="' + esc((q.get('join') || '').replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase()) + '"><button type="button" class="btn" data-ls-join>Join</button></div><p class="muted">Phones connect to each other through PeerJS, a free public relay. No accounts and no player names are sent.</p></details>' +
			'<p class="muted ls-note"><b>' + esc(r.name) + ':</b> ' + r.hill + '-second hills' + (r.score ? ', first to ' + r.score : '') + '. ' + esc(r.checked) + '</p><p class="muted ls-note">For practice, and matches where the rules allow outside help. It never connects to the game. <a href="?demo=1">Try the demo</a></p></div></div>' + teamBar();
		var a = m.area, box = $('.ls-map'), pl = $('.ls-plane'); fitPlane(box, pl, a);
	}
	function teamBar() { return team && team.host ? '<div class="ls-team" role="status"><b>Team code ' + esc(team.code) + '</b><span>' + esc(teamText()) + '</span><button type="button" class="btn btn-sm" data-ls-link>Copy join link</button><button type="button" class="btn btn-sm btn-ghost" data-ls-leave>Close team</button></div>' : team ? '<div class="ls-team" role="status"><b>Team ' + esc(team.code) + '</b><span>' + esc(teamText()) + '</span><button type="button" class="btn btn-sm btn-ghost" data-ls-leave>Leave</button></div>' : ''; }
	function teamText() { return !team ? '' : team.host ? (team.up ? (team.conns.length ? team.conns.length + (team.conns.length === 1 ? ' teammate' : ' teammates') + ' connected' : 'Waiting for teammates') : 'Connecting') : (team.up ? (S ? 'Synced with the caller' : 'Connected. Waiting for the caller to start') : 'Offline. Trying to reach the caller'); }
	// Fit part of the square map picture to a box.
	function fitPlane(box, plane, a) {
		var W = box.clientWidth, H = box.clientHeight, k = Math.min(W / (a[2] - a[0]), H / (a[3] - a[1]));
		plane.style.width = plane.style.height = k + 'px'; plane.style.left = W / 2 - (a[0] + a[2]) / 2 * k + 'px'; plane.style.top = H / 2 - (a[1] + a[3]) / 2 * k + 'px';
		return k;
	}
	root.addEventListener('change', function (e) {
		var t = e.target, v = t.value;
		if (t.hasAttribute('data-ls-map')) { set.map = v; set.side = null; } else if (t.hasAttribute('data-ls-rules')) set.rules = v; else if (t.hasAttribute('data-ls-book')) set.book = v; else if (t.hasAttribute('data-ls-sound')) { set.sound = v; savePref(); ping(); return; }
		else if (t.hasAttribute('data-ls-len')) set.len = Math.max(20, Math.min(180, +v || 60)); else if (t.hasAttribute('data-ls-delay')) { set.delay = Math.max(1, Math.min(90, +v || 15)); savePref(); return; }
		else if (t.hasAttribute('data-ls-duty')) set.duties[t.getAttribute('data-ls-duty')] = v; else return;
		savePref(); setup();
		if (t.hasAttribute('data-ls-duty')) $('[data-ls-duty="' + t.getAttribute('data-ls-duty') + '"]').closest('details').open = true;
	});

	// ---------- the match ----------
	function begin(f) {
		var s = L.create({ id: rid(), map: set.map, rules: set.rules, side: set.side });
		books = myBooks(set.map).filter(function (b) { return b.id === set.book; });
		S = f(s); mem = {}; msg = ''; savePref(); unlock(); live(); push(true);
	}
	function change(s) { if (!s || s === S) return; S = s; push(false); tick(); }
	function push(full) { save(); if (team && team.host) team.send(full); }
	function canCall() { return !team || team.host; }

	function live() {
		document.documentElement.classList.add('lv-on'); panel = false; shownRev = '';
		root.innerHTML = '<div class="lv" data-lv><header class="lv-top"><div class="lv-hill"><span data-lv-hill></span><em data-lv-name></em></div><div class="lv-time" data-lv-left role="timer" aria-label="Seconds left"></div><div class="lv-next"><em>Next</em><span data-lv-next></span></div><div class="lv-side" data-lv-side></div></header>' +
			'<div class="lv-map" data-lv-map><div class="lv-plane" data-lv-plane></div><p class="lv-src" data-lv-src></p></div>' +
			'<div class="lv-act"><p class="lv-role" data-lv-role></p><p class="lv-say" data-lv-say></p><p class="lv-sub" data-lv-sub></p><div class="lv-pop" data-lv-pop role="alert"></div></div>' +
			'<div class="lv-ctl"><div class="lv-orders" data-lv-orders>' + [['hold', 'Hold'], ['break', 'Break'], ['regroup', 'Regroup']].map(function (x) { return '<button type="button" data-lv-order="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div><button type="button" class="lv-undo" data-lv-undo hidden>Undo flip</button><button type="button" class="lv-flip" data-lv-flip><b>Flip</b><span data-lv-flipto></span></button><button type="button" class="lv-sync" data-lv-sync>Sync</button></div>' +
			'<div class="lv-panel" data-lv-panel hidden></div><p class="lv-net" data-lv-net hidden></p></div>';
		wake(); tick();
	}
	function txt(sel, v) { var e = $(sel); if (e && e.textContent !== v) e.textContent = v; }
	function mmss(ms) { var s = Math.max(0, Math.floor(ms / 1000)); return Math.floor(s / 60) + ':' + ('0' + s % 60).slice(-2); }
	function tick() {
		if (!S || !$('[data-lv]')) return;
		if (S.ended) return ended();
		var o = ctx(), n = now(), a = L.assign(S, n, duty(), o), m = M();
		if (!a) return;
		var t = a.t, side = m.sides[S.side], other = m.sides[S.side === 'a' ? 'b' : 'a'];
		txt('[data-lv-hill]', t.pre ? 'P1 in' : 'P' + t.hill); txt('[data-lv-name]', m.hills[t.hill - 1].name); txt('[data-lv-left]', String(t.left)); txt('[data-lv-next]', t.pre ? 'P1' : 'P' + t.next);
		txt('[data-lv-side]', side.name); $('[data-lv-side]').className = 'lv-side is-' + S.side; $('.lv-time').classList.toggle('is-low', !t.pre && t.left <= 10);
		$('[data-lv]').classList.toggle('is-paused', S.paused !== null); $('[data-lv]').setAttribute('data-phase', a.phase);
		txt('[data-lv-role]', (S.paused !== null ? 'Paused \u00b7 ' : '') + ROLE[set.role].name + (duty() !== set.role ? ' \u00b7 ' + ROLE[duty()].duty : '') + ' \u00b7 ' + { open: 'opening', hold: 'holding', rotate: 'rotating', 'break': 'breaking', regroup: 'regrouping' }[a.phase]);
		$('[data-lv-role]').style.color = ROLE[set.role].color; txt('[data-lv-say]', a.say.replace(/ \u00b7 /g, '\u00a0\u00b7 ')); txt('[data-lv-sub]', a.sub);
		txt('[data-lv-flipto]', 'to ' + other.name);
		var mine = canCall(); $('[data-lv]').classList.toggle('is-follow', !mine);
		Array.prototype.forEach.call(root.querySelectorAll('[data-lv-order]'), function (b) { var on = b.getAttribute('data-lv-order') === a.order; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); });
		$('[data-lv-undo]').hidden = !(mine && S.undo !== null && n - S.flipAt < 6000);
		var net = $('[data-lv-net]'), nt = team && !team.up ? (team.host ? 'Offline. Teammates keep their last plan.' : 'Offline. Running on the last plan.') : ''; net.hidden = !nt; txt('[data-lv-net]', nt);
		var el = $('[data-lv-clock]'); if (el) el.textContent = t.pre ? '0:00' : mmss(t.elapsed);
		var sig = [S.side, a.phase, t.hill, duty(), set.mates, innerWidth, innerHeight, a.entry.say].join('|');
		if (sig !== shownRev) { shownRev = sig; draw(a, m); }
		var al = L.alerts(mem, S, n, duty(), o);
		if (al) { pop(al); save(); }
	}
	// The map shows the hill, the one place to go, and which way to look, framed tightly. Routes only when a team drew one.
	function draw(a, m) {
		var e = a.entry, t = a.t, rot = a.phase === 'rotate', goal = rot ? t.next : t.hill, h = m.hills, role = ROLE[set.role], pts = [[h[goal - 1].x, h[goal - 1].y]], k = function (v) { return (v * 1000).toFixed(0); };
		if (rot) pts.push([h[t.hill - 1].x, h[t.hill - 1].y]);
		if (e.at) pts.push(e.at); (e.path || []).forEach(function (p) { pts.push(p); });
		var box = $('[data-lv-map]'), W = box.clientWidth, H = box.clientHeight, x0 = 1, y0 = 1, x1 = 0, y1 = 0;
		pts.forEach(function (p) { x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]); });
		x0 -= 0.1; x1 += 0.1; y0 -= 0.1; y1 += 0.1;
		var cx = (x0 + x1) / 2, cy = (y0 + y1) / 2, z = Math.min(W / Math.max(0.42, x1 - x0), H / Math.max(0.3, y1 - y0)), pl = $('[data-lv-plane]');
		pl.style.width = pl.style.height = z + 'px'; pl.style.left = W / 2 - cx * z + 'px'; pl.style.top = H / 2 - cy * z + 'px';
		var u = 1000 / z * (W > 600 && H > 600 ? 1.7 : 1), svg = ''; // bigger marks on a monitor
		if (e.path) svg += '<polyline class="lv-path" points="' + e.path.map(function (p) { return k(p[0]) + ',' + k(p[1]); }).join(' ') + '" style="stroke:' + role.color + ';stroke-width:' + 6 * u + '"/>';
		if (set.mates) L.DUTIES.forEach(function (d) { var x = d !== duty() && L.assign(S, now(), d, ctx()); if (x && x.entry.path) svg += '<polyline class="lv-path is-mate" points="' + x.entry.path.map(function (p) { return k(p[0]) + ',' + k(p[1]); }).join(' ') + '" style="stroke:' + ROLE[d].color + ';stroke-width:' + 3 * u + '"/>'; });
		if (e.at) {
			var X = e.at[0] * 1000, Y = e.at[1] * 1000, R = 26 * u;
			if (e.face) { var dx = e.face[0] * 1000 - X, dy = e.face[1] * 1000 - Y, len = Math.hypot(dx, dy) || 1, g = Math.atan2(dy, dx) * 180 / Math.PI; if (len > 5) svg += '<g transform="translate(' + X.toFixed(1) + ',' + Y.toFixed(1) + ') rotate(' + g.toFixed(1) + ') scale(' + u.toFixed(4) + ')"><path d="M24 -8 L52 -8 L52 -18 L78 0 L52 18 L52 8 L24 8 Z" fill="' + role.color + '" stroke="#0e131a" stroke-width="2"/></g>'; }
			svg += '<circle cx="' + X.toFixed(1) + '" cy="' + Y.toFixed(1) + '" r="' + R.toFixed(1) + '" fill="' + role.color + '" fill-opacity=".25" stroke="' + role.color + '" stroke-width="' + 4 * u + '"/><circle cx="' + X.toFixed(1) + '" cy="' + Y.toFixed(1) + '" r="' + 6 * u + '" fill="' + role.color + '"/>';
		}
		var mark = function (n, cls) { return '<span class="lv-mk ' + cls + '" style="left:' + h[n - 1].x * 100 + '%;top:' + h[n - 1].y * 100 + '%">P' + n + '</span>'; };
		pl.innerHTML = (m.img ? '<img src="' + esc(m.img) + '" alt="">' : '<div class="lv-grid"></div>') + '<svg viewBox="0 0 1000 1000" aria-hidden="true">' + svg + '</svg>' + (rot ? mark(t.hill, 'is-old') : '') + mark(goal, 'is-goal') +
			(set.mates ? L.DUTIES.filter(function (d) { return d !== duty(); }).map(function (d) { var x = L.assign(S, now(), d, ctx()); return x && x.entry.at ? '<span class="lv-mate" style="--role:' + ROLE[d].color + ';left:' + x.entry.at[0] * 100 + '%;top:' + x.entry.at[1] * 100 + '%">' + esc(ROLE[d].short) + '</span>' : ''; }).join('') : '');
		txt('[data-lv-src]', m.slug === 'demo' ? 'Demo. Not a real map' : (a.src === 'suggested' ? 'Suggested spot' : a.src === 'timing' ? 'Timing only, no plan here' : 'Team plan') + (e.from && rot ? ' \u00b7 from ' + e.from : '') + (e.alt ? ' \u00b7 backup ' + e.alt : ''));
	}
	function pop(al) {
		var p = $('[data-lv-pop]'); if (!p) return;
		p.innerHTML = '<b>' + esc(al.say.replace(/ \u00b7 /g, '\u00a0\u00b7 ')) + '</b><span>' + esc(al.sub) + '</span>'; p.className = 'lv-pop is-on is-' + al.kind;
		clearTimeout(popT); popT = setTimeout(function () { p.className = 'lv-pop'; p.innerHTML = ''; }, 2800);
		root.setAttribute('data-alerts', (+root.getAttribute('data-alerts') || 0) + 1); ping(al.say);
	}
	// ---------- sound, vibration, screen on ----------
	var ac = null, lock = null;
	function unlock() { try { ac = ac || new (window.AudioContext || window.webkitAudioContext)(); if (ac.state === 'suspended') ac.resume(); } catch (e) { ac = null; } }
	function ping(say) {
		if (set.sound === 'vibrate' && navigator.vibrate) navigator.vibrate([120, 60, 120]);
		else if (set.sound === 'tone') { unlock(); if (ac) [0, 0.16].forEach(function (d, i) { var o = ac.createOscillator(), g = ac.createGain(); o.frequency.value = i ? 990 : 740; g.gain.setValueAtTime(0.0001, ac.currentTime + d); g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + d + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + d + 0.14); o.connect(g); g.connect(ac.destination); o.start(ac.currentTime + d); o.stop(ac.currentTime + d + 0.15); }); }
		else if (set.sound === 'voice' && window.speechSynthesis) { speechSynthesis.cancel(); var w = new SpeechSynthesisUtterance((say || 'Voice alerts on').replace(/\u00b7/g, ',').replace(/\bP(\d)/g, 'P $1').toLowerCase()); w.rate = 1.15; speechSynthesis.speak(w); }
	}
	function wake() { if (navigator.wakeLock && !lock && document.visibilityState === 'visible') navigator.wakeLock.request('screen').then(function (l) { lock = l; l.addEventListener('release', function () { lock = null; }); }).catch(function () { /* not allowed */ }); }

	// ---------- sync panel ----------
	function drawPanel() {
		var p = $('[data-lv-panel]'), r = rules(), mine = canCall(); p.hidden = !panel; if (!panel) return;
		p.innerHTML = '<div class="lp-h"><b>' + (mine ? 'Sync the clock' : 'Your screen') + '</b><button type="button" class="btn btn-sm" data-lp-close>Close</button></div>' + (mine ? '<div class="lp-adj"><button type="button" class="btn" data-lp-adj="-1">\u22121 s</button><button type="button" class="btn btn-primary" data-lp-new>New hill now</button><button type="button" class="btn" data-lp-adj="1">+1 s</button></div>' +
			'<div class="lp-hills" role="group" aria-label="Set the hill">' + M().hills.map(function (h, i) { return '<button type="button" class="btn" data-lp-hill="' + (i + 1) + '">P' + (i + 1) + '</button>'; }).join('') + '</div><div class="lp-row"><button type="button" class="btn" data-lp-pause>' + (S.paused === null ? 'Pause' : 'Resume') + '</button><button type="button" class="btn" data-lp-end>End match</button></div>' : '<p class="muted">The caller runs the clock, the side and the calls.</p>' + (team && !team.up ? '<button type="button" class="btn" data-lp-solo>Run it on this phone instead</button>' : '')) +
			'<p class="lp-clock">Elapsed <b data-lv-clock></b> <span>Match clock not synced' + (r.id === 'cdl' ? ': it stops while a team holds the hill' : '') + '</span></p>' +
			'<label class="ls-field">My role<select data-lp-role>' + D.roles.map(function (x) { return '<option value="' + x.key + '"' + (x.key === set.role ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label><label class="ls-field">Alerts<select data-lp-sound>' + [['silent', 'Silent'], ['vibrate', 'Vibrate (Android)'], ['tone', 'Tone'], ['voice', 'Voice']].map(function (x) { return '<option value="' + x[0] + '"' + (x[0] === set.sound ? ' selected' : '') + '>' + x[1] + '</option>'; }).join('') + '</select></label>' +
			'<label class="lp-check"><input type="checkbox" data-lp-mates' + (set.mates ? ' checked' : '') + '> Show teammates</label>' + (team && team.host ? '<p class="muted">Team code <b>' + esc(team.code) + '</b>. ' + esc(teamText()) + '</p>' : '');
		tick();
	}
	function ended() {
		if ($('[data-lv-done]')) return;
		var t = L.times(S, now(), rules(), M().hills.length); shownRev = '';
		root.querySelector('[data-lv]').innerHTML = '<div class="lv-done" data-lv-done><h2>Match ended</h2><p>' + esc(M().name) + (t ? ', ' + mmss(t.elapsed) + ' on the clock' : '') + '</p>' + (S.map === 'demo' ? '' : '<a class="btn" href="../log/?map=' + esc(S.map) + '&amp;mode=hp">Log the result</a>' + '<a class="btn btn-primary" href="../stats/?add=1&amp;map=' + esc(S.map) + '&amp;mode=hp">Add my stats</a>') + '<button type="button" class="btn" data-lv-again>New match</button></div>';
	}
	root.addEventListener('click', function (e) {
		var b = e.target.closest('button'), n = now(), o; if (!b) return;
		var has = function (a) { return b.hasAttribute(a); }, get = function (a) { return b.getAttribute(a); };
		if (has('data-ls-side')) { set.side = get('data-ls-side'); setup(); }
		else if (has('data-ls-role')) { set.role = get('data-ls-role'); savePref(); setup(); }
		else if (has('data-ls-start')) begin(function (s) { return L.startNow(s, n); });
		else if (has('data-ls-count')) begin(function (s) { return L.startIn(s, n, set.delay); });
		else if (has('data-ls-late')) { var hl = +$('[data-ls-hill]').value, lf = +$('[data-ls-left]').value || 30; begin(function (s) { return L.place(s, n, rules(), M().hills.length, hl, lf); }); }
		else if (has('data-ls-host')) { host(code()); setup(); } else if (has('data-ls-join')) { var c = $('[data-ls-code]').value.replace(/[^a-z0-9]/gi, '').toUpperCase(); if (c.length > 3) { join(c); setup(); } }
		else if (has('data-ls-link')) { var u = location.origin + location.pathname + '?join=' + team.code; if (navigator.clipboard) navigator.clipboard.writeText(u); b.textContent = 'Copied'; }
		else if (has('data-ls-leave')) { leave(); setup(); }
		else if (has('data-lv-again')) { S = null; mem = {}; books = []; forget(); set.side = null; if (q.get('demo') || q.get('test')) { location.href = location.pathname; return; } setup(); if (team && team.host) team.send(true); }
		else if (!S) return;
		else if (has('data-lv-sync')) { panel = !panel; drawPanel(); } else if (has('data-lp-close')) { panel = false; drawPanel(); }
		else if (has('data-lp-solo')) { leave(); drawPanel(); tick(); }
		else if (!canCall()) return;
		else if (has('data-lv-flip')) change(L.flip(S, n)); else if (has('data-lv-undo')) change(L.undoFlip(S, n));
		else { o = ctx(); if (has('data-lv-order')) change(L.order(S, n, o.rules, o.hills, get('data-lv-order')));
			else if (has('data-lp-adj')) change(L.nudge(S, +get('data-lp-adj'))); else if (has('data-lp-new')) { change(L.newHill(S, n, o.rules, o.hills)); panel = false; drawPanel(); }
			else if (has('data-lp-hill')) { var t = L.times(S, n, o.rules, o.hills); change(L.place(S, n, o.rules, o.hills, +get('data-lp-hill'), t.pre ? o.rules.hill : t.ms / 1000)); }
			else if (has('data-lp-pause')) { change(S.paused === null ? L.pause(S, n) : L.resume(S, n)); drawPanel(); } else if (has('data-lp-end')) { change(L.end(S)); if (S.map !== 'demo') lsSet('mw4hub:match', { map: S.map, mode: 'hp', t: Date.now() }); } }
	});
	root.addEventListener('change', function (e) {
		var t = e.target;
		if (t.hasAttribute('data-lp-role')) { set.role = t.value; shownRev = ''; } else if (t.hasAttribute('data-lp-sound')) { set.sound = t.value; unlock(); ping(); } else if (t.hasAttribute('data-lp-mates')) { set.mates = t.checked; shownRev = ''; } else return;
		savePref(); tick();
	});
	document.addEventListener('keydown', function (e) {
		if (!S || S.ended || /INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
		if (e.key === 'f' || e.key === 'F') { if (canCall() && !e.repeat) change(L.flip(S, now())); } else if (e.key === 's' || e.key === 'S') { panel = !panel; drawPanel(); } else if (e.key === 'Escape' && panel) { panel = false; drawPanel(); }
	});

	// ---------- the shared match ----------
	// The caller's device is the only one that changes the match. Others copy its state, in order, and keep running alone if the
	// link drops. Clocks are compared on joining, so a phone whose clock is off still shows the same second.
	function code() { var A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', a = new Uint8Array(5); crypto.getRandomValues(a); return Array.prototype.map.call(a, function (x) { return A[x % A.length]; }).join(''); }
	function lib(cb) { if (window.Peer) return cb(); var s = document.createElement('script'); s.src = ASSETS + 'vendor/peerjs.min.js'; s.onload = cb; s.onerror = function () { setTimeout(function () { s.remove(); if (team) lib(cb); }, 4000); }; document.head.appendChild(s); }
	function opts() { return window.MW4_PEER || {}; }
	function changed() { if (S && $('[data-lv]')) tick(); else { var t = $('.ls-team span'); if (t) t.textContent = teamText(); else setup(); } }
	function leave() { if (team) { team.dead = true; clearTimeout(team.t); clearInterval(team.beat); if (team.peer) team.peer.destroy(); } team = null; save(); }
	function host(c) {
		if (team) leave();
		var T = team = { code: c, host: true, up: false, conns: [], send: function (full) { T.conns.forEach(function (x) { if (x.open) x.send(T.state(full)); }); } };
		T.state = function (full) { var o = { t: 's', S: S, now: Date.now() }; if (full) { o.full = 1; o.book = books[0] || null; o.len = set.len; o.duties = set.duties; } return o; };
		var up = function () {
			if (T.dead) return;
			var p = T.peer = new window.Peer('mw4hub-' + c, opts());
			p.on('open', function () { T.up = true; changed(); });
			p.on('connection', function (x) {
				x.on('open', function () { T.conns.push(x); x.send(T.state(true)); changed(); });
				x.on('data', function (d) { if (d && d.t === 'ping') x.send({ t: 'pong', c: d.c, now: Date.now() }); });
				var gone = function () { T.conns = T.conns.filter(function (y) { return y !== x; }); changed(); }; x.on('close', gone); x.on('error', gone);
			});
			var again = function () { if (T.dead || T.wait) return; T.wait = true; T.up = false; changed(); T.t = setTimeout(function () { T.wait = false; p.destroy(); up(); }, 3000); };
			p.on('disconnected', function () { if (!T.dead && !p.destroyed) { T.up = false; changed(); setTimeout(function () { if (!T.dead && !p.destroyed && p.disconnected) p.reconnect(); }, 2000); } });
			p.on('error', function (er) { if (er.type !== 'peer-unavailable') again(); });
		};
		lib(up); save();
	}
	function join(c) {
		if (team) leave();
		var T = team = { code: c, host: false, up: false, conns: [], send: function () { /* followers never send a match */ } }, best = 1e9;
		var up = function () {
			if (T.dead) return;
			var p = T.peer = new window.Peer(opts()), seen = Date.now();
			var again = function () { if (T.dead || T.wait) return; T.wait = true; T.up = false; clearInterval(T.beat); changed(); T.t = setTimeout(function () { T.wait = false; p.destroy(); up(); }, 2500); };
			p.on('error', again); p.on('disconnected', function () { if (!T.up) again(); });
			p.on('open', function () {
				var x = p.connect('mw4hub-' + c, { reliable: true }); if (!x) return again();
				T.t = setTimeout(function () { if (!T.up) again(); }, 9000);
				x.on('open', function () { T.up = true; seen = Date.now(); best = 1e9; var beat = function () { if (Date.now() - seen > 9000) return again(); if (x.open) x.send({ t: 'ping', c: Date.now() }); }; beat(); T.beat = setInterval(beat, 2500); changed(); });
				x.on('close', again); x.on('error', again);
				x.on('data', function (d) {
					seen = Date.now(); if (!d || typeof d !== 'object') return;
					if (d.t === 'pong' && isFinite(d.c) && isFinite(d.now)) { var rtt = Date.now() - d.c; if (rtt >= 0 && rtt <= best) { best = rtt; off = d.now + rtt / 2 - Date.now(); save(); } }
					else if (d.t === 's') {
						if (best === 1e9 && isFinite(d.now)) off = d.now - Date.now();
						if (d.full) { if (d.book) books = [L.cleanBook(d.book)]; else books = []; if (d.len >= 20 && d.len <= 180) set.len = +d.len; if (d.duties) D.roles.forEach(function (r) { if (L.DUTIES.indexOf(d.duties[r.key]) >= 0) set.duties[r.key] = d.duties[r.key]; }); shownRev = ''; }
						var s = d.S ? L.cleanSession(d.S) : null;
						if (s && !mapBy(s.map)) return;
						if (!s) { if (S) { S = null; forget(); setup(); } return; }
						if (!L.newer(S, s)) { if (d.full) tick(); return; }
						var fresh = !S || S.id !== s.id; S = s; if (books[0] && books[0].map !== S.map) books = []; save();
						if (fresh || !$('[data-lv]')) live(); else tick();
					}
				});
			});
		};
		lib(up); save();
	}

	// ---------- start ----------
	window.addEventListener('resize', function () { shownRev = ''; if (S && $('[data-lv]')) tick(); else if (!S && $('.ls-map')) fitPlane($('.ls-map'), $('.ls-plane'), mapBy(set.map).area); });
	document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible' && S) { wake(); tick(); } });
	window.addEventListener('online', function () { changed(); });
	// A second window on the same computer (a second monitor) follows this one.
	window.addEventListener('storage', function (e) { if (e.key !== KEY || q.get('demo')) return; var v = ls(KEY, null), s = v && L.cleanSession(v.S); if (s && mapBy(s.map) && L.newer(S, s)) { var fresh = !S || S.id !== s.id; S = s; books = v.book ? [L.cleanBook(v.book)] : []; off = +v.off || 0; if (fresh || !$('[data-lv]')) live(); else tick(); } });
	setInterval(tick, 200);
	var test = q.get('test') && ls('mw4hub:playbook-test', null);
	if (q.get('demo')) { S = L.create({ id: 'demo', map: 'demo', rules: 'cdl', side: 'a' }); S.demo = 1; S = L.place(S, Date.now(), rules(), D.demo.hills.length, 2, 24); live(); }
	else if (test && mapBy(test.map)) { books = [L.cleanBook(test, test.map)]; set.role = ROLE[test.role] ? test.role : set.role; set.duties = { ar: 'ar', flex: 'flex', entry: 'entry', sub: 'sub' }; S = L.create({ id: 'test', map: test.map, rules: 'cdl', side: test.side }); S.demo = 1; S = L.place(S, Date.now(), rules(), mapBy(test.map).hills.length, +test.hill || 1, 34); live(); }
	else {
		var kept = ls(KEY, null), ks = kept && L.cleanSession(kept.S);
		if (ks && !ks.ended && mapBy(ks.map) && Date.now() - (ks.start || 0) < 3 * 3600000) {
			S = ks; mem = kept.mem || {}; books = kept.book ? [L.cleanBook(kept.book)] : []; off = +kept.off || 0; if (kept.set) { set.len = +kept.set.len || 60; if (kept.set.duties) set.duties = kept.set.duties; } live();
		} else setup();
		if (kept && kept.team && /^[A-Z0-9]{4,6}$/.test(kept.team.code) && S) { if (kept.team.host) host(kept.team.code); else join(kept.team.code); tick(); }
		else if (!S && q.get('join')) { join(q.get('join').replace(/[^a-z0-9]/gi, '').slice(0, 6).toUpperCase()); setup(); }
	}
})();
