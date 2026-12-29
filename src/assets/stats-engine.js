/* MW4 Hub - player stats: match records, imports, joining duplicates, the metric dictionary, five-minute checks and
   sharing rules. No page code in here, so it can be tested on its own (tools/test-stats.js).
   Rule that holds everywhere: a number nobody gave us is missing, never zero. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.MW4Stats = make(); })(typeof self !== 'undefined' ? self : this, function () {
	'use strict';
	var MAX = 4000, MIN = 60000, KEEP_WINDOW = 25 * MIN;
	function copy(o) { return JSON.parse(JSON.stringify(o)); }
	function has(v) { return v !== undefined && v !== null; }

	// ---------- fields of one match ----------
	// key, name, short name, largest believable value. t: a time in seconds.
	var FIELDS = [
		['kills', 'Kills', 'K', 300], ['deaths', 'Deaths', 'D', 300], ['assists', 'Assists', 'A', 300], ['elims', 'Eliminations', 'Elims', 400], ['score', 'Score', 'Score', 200000],
		['damage', 'Damage dealt', 'Damage', 200000], ['taken', 'Damage taken', 'Taken', 200000], ['hs', 'Headshots', 'HS', 300], ['shots', 'Shots fired', 'Shots', 20000], ['hits', 'Shots hit', 'Hits', 20000], ['streak', 'Longest kill streak', 'Streak', 300],
		['hill', 'Hill time', 'Hill', 1800, 't'], ['objk', 'Objective kills', 'Obj kills', 300], ['defends', 'Defends', 'Defends', 300], ['caps', 'Captures', 'Captures', 300], ['plants', 'Plants', 'Plants', 50], ['defuses', 'Defuses', 'Defuses', 50],
		['fb', 'Opening duels won', 'First kills', 50], ['fd', 'Opening duels lost', 'First deaths', 50], ['speed', 'Average speed', 'Speed', 2000], ['moving', 'Time moving', 'Moving', 100], ['skill', 'Activision skill value', 'Skill', 5000],
	].map(function (x) { return { k: x[0], name: x[1], short: x[2], max: x[3], time: x[4] === 't' }; });
	var F = {}; FIELDS.forEach(function (f) { F[f.k] = f; });
	var RANK = { act: 5, live: 5, csv: 3, json: 3, shot: 2, hand: 1 };
	var SOURCES = { act: 'Activision download', live: 'Test provider', csv: 'CSV file', json: 'JSON file', shot: 'Screenshot', hand: 'Typed in' };
	var MODE = [[/hard\s*point|^hp$/i, 'hp'], [/search|s\s*(&|n|and)\s*d$|^snd$/i, 'snd'], [/hijack|^hj$/i, 'hj']];
	var MODE_NAMES = { hp: 'Hardpoint', snd: 'Search & Destroy', hj: 'Hijack' };
	function modeKey(s) { s = String(s || '').trim(); for (var i = 0; i < MODE.length; i++) if (MODE[i][0].test(s)) return MODE[i][1]; return s.slice(0, 40); }
	function modeName(k) { return MODE_NAMES[k] || k || 'Unknown mode'; }
	function norm(s) { return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, ''); }

	// "1,234" -> 1234, "1:23" -> 83 for times, "12.5%" -> 12.5. Anything unreadable is missing (undefined), never 0.
	function num(v, f) {
		if (!has(v)) return undefined;
		if (typeof v !== 'number') {
			v = String(v).trim(); if (v === '' || /^(no data|n\/?a|null|-+|\?)$/i.test(v)) return undefined;
			var m = f && f.time && /^(\d{1,2}):([0-5]\d)$/.exec(v); if (m) return +m[1] * 60 + +m[2];
			v = v.replace(/%$/, ''); if (/^\d{1,3}(,\d{3})+(\.\d+)?$/.test(v)) v = v.replace(/,/g, '');
			if (!/^\d+(\.\d+)?$/.test(v)) return undefined; v = +v;
		}
		return isFinite(v) && v >= 0 && (!f || v <= f.max) ? v : undefined;
	}
	function result(v) { v = norm(v); return /^(w|win|won|victory)$/.test(v) ? 'w' : /^(l|loss|lose|lost|defeat)$/.test(v) ? 'l' : /^(d|t|draw|tie|tied)$/.test(v) ? 'd' : ''; }
	// Dates with a zone are read as given. Without one they are the player's own clock, or UTC where the source says so.
	function when(v, utc) {
		if (typeof v === 'number') return isFinite(v) && v > 1e12 && v < 1e13 ? v : NaN;
		v = String(v || '').trim(); var m = /^(\d{4})-(\d\d)-(\d\d)(?:[ T](\d\d):(\d\d)(?::(\d\d)(?:\.\d+)?)?)?(Z|[+-]\d\d:?\d\d)?$/.exec(v); if (!m) return NaN;
		var p = m.slice(1, 7).map(function (x) { return +(x || 0); }); if (p[1] < 1 || p[1] > 12 || p[2] < 1 || p[2] > 31 || p[3] > 23 || p[4] > 59) return NaN;
		if (m[7] && m[7] !== 'Z') return Date.parse(v.replace(' ', 'T'));
		return utc || m[7] ? Date.UTC(p[0], p[1] - 1, p[2], p[3], p[4], p[5]) : new Date(p[0], p[1] - 1, p[2], p[3], p[4], p[5]).getTime();
	}
	var seq = 0;
	function newId() { return Date.now().toString(36) + (seq++ % 1296).toString(36) + Math.random().toString(36).slice(2, 7); }
	function str(v, n) { return String(v == null ? '' : v).replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, n); }

	// One tidy record from anything: unknown fields dropped, numbers checked, the source kept for every field.
	function match(x, maps) {
		x = x || {}; var t = when(x.t); if (!isFinite(t)) return null;
		var src = SOURCES[x.src] ? x.src : 'hand', m = str(x.m, 40), hit = (maps || []).filter(function (y) { return norm(y.slug) === norm(m) || norm(y.name) === norm(m); })[0];
		if (hit) m = hit.slug; if (!m) return null;
		var o = { id: str(x.id, 24).replace(/[^a-z0-9]/gi, '') || newId(), src: src, t: t, m: m, k: modeKey(x.k), f: {}, fs: {} };
		if (!o.k) return null;
		var e = when(x.e); if (isFinite(e) && e > t && e - t < 90 * MIN) o.e = e;
		if (x.ap) o.ap = 1; if (x.ext) o.ext = str(x.ext, 64); if (x.sid) o.sid = str(x.sid, 24); if (x.sh) o.sh = str(x.sh, 64); if (x.sn) o.sn = str(x.sn, 12);
		var r = result(x.r); ['us', 'them'].forEach(function (k) { var v = num(x[k], { max: 999 }); if (has(v)) o[k] = v; });
		if (!has(o.us) || !has(o.them)) { delete o.us; delete o.them; }
		if (!r && has(o.us)) r = o.us > o.them ? 'w' : o.us < o.them ? 'l' : 'd';
		if (r) o.r = r; if (x.pl) o.pl = str(x.pl, 40); if (/^(ar|flex|entry|sub)$/.test(x.role)) o.role = x.role; if (x.n) o.n = str(x.n, 160);
		o.fin = x.fin === 'provisional' ? 'provisional' : 'final';
		FIELDS.forEach(function (f) { var v = num((x.f || {})[f.k], f); if (has(v)) { o.f[f.k] = v; o.fs[f.k] = SOURCES[(x.fs || {})[f.k]] ? x.fs[f.k] : src; } });
		return o;
	}
	function tidy(list, maps) { var seen = {}; return (Array.isArray(list) ? list : []).map(function (x) { return match(x, maps); }).filter(function (x) { if (!x || seen[x.id]) return false; seen[x.id] = 1; return true; }).sort(newest).slice(0, MAX); }
	function newest(a, b) { return b.t - a.t; }
	function mins(x) { return x.e ? (x.e - x.t) / MIN : undefined; }

	// ---------- reading files ----------
	var CSV = ['start', 'map', 'mode', 'playlist', 'role', 'result', 'us', 'them', 'minutes'].concat(FIELDS.map(function (f) { return f.k; })).concat(['note']);
	function csvRows(text) {
		var out = [], row = [], cell = '', q = false; text = String(text).replace(/^\ufeff/, '');
		for (var i = 0; i < text.length; i++) { var c = text[i];
			if (q) { if (c === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
			else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && text[i + 1] === '\n') i++; row.push(cell); out.push(row); row = []; cell = ''; } else cell += c; }
		if (cell !== '' || row.length) { row.push(cell); out.push(row); }
		return out.filter(function (r) { return r.some(function (c) { return c.trim() !== ''; }); });
	}
	function plain(o, src, maps) {
		var start = has(o.start) ? o.start : o.t, x = { src: src, t: start, m: o.map || o.m, k: o.mode || o.k, pl: o.playlist || o.pl, role: o.role, r: o.result || o.r, us: o.us, them: o.them, n: o.note || o.n, ext: o.matchId, f: o.f || {} };
		var len = num(o.minutes, { max: 90 }), t = when(start); if (len && isFinite(t)) x.e = t + len * MIN;
		if (!o.f) FIELDS.forEach(function (f) { x.f[f.k] = o[f.k]; });
		return match(x, maps);
	}
	function parseCSV(text, maps) {
		var rows = csvRows(text), bad = []; if (rows.length < 2) return { matches: [], bad: ['The file has no matches in it.'] };
		var head = rows[0].map(function (h) { return h.trim().toLowerCase(); }); if (head.indexOf('start') < 0 || head.indexOf('map') < 0 || head.indexOf('mode') < 0) return { matches: [], bad: ['The first line must name the columns, with at least start, map and mode.'] };
		var list = []; rows.slice(1).forEach(function (r, i) {
			var o = {}; head.forEach(function (h, j) { o[h] = r[j]; }); var x = plain(o, 'csv', maps);
			if (!x) return bad.push('Line ' + (i + 2) + ': needs a start time like 2026-12-29 20:15, a map and a mode.');
			FIELDS.forEach(function (f) { if (String(o[f.k] || '').trim() && !has(x.f[f.k])) bad.push('Line ' + (i + 2) + ': could not read ' + f.name.toLowerCase() + ' "' + str(o[f.k], 20) + '", so it was left out.'); });
			list.push(x);
		});
		return { matches: list, bad: bad };
	}
	function parseJSON(text, maps) {
		var o; try { o = JSON.parse(text); } catch (e) { return { matches: [], bad: ['That is not a readable JSON file.'] }; }
		var rows = Array.isArray(o) ? o : o && o.matches, bad = [], list = []; if (!Array.isArray(rows)) return { matches: [], bad: ['The file needs a list called "matches".'] };
		rows.forEach(function (r, i) { var x = r && r.f && r.src ? match(r, maps) : plain(r || {}, 'json', maps); if (x) list.push(x); else bad.push('Match ' + (i + 1) + ': needs a start time, a map and a mode.'); });
		return { matches: list, bad: bad };
	}
	function toCSV(list) {
		var p = function (n) { return ('0' + n).slice(-2); }, cell = function (v) { v = has(v) ? String(v) : ''; if (/^[=+\-@\t]/.test(v)) v = "'" + v; return /[",\n]/.test(v) ? '"' + v.replace(/"/g, '""') + '"' : v; };
		return [CSV.join(',')].concat(list.map(function (x) { var d = new Date(x.t), o = { start: d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes()) + ':' + p(d.getSeconds()), map: x.m, mode: modeName(x.k), playlist: x.pl, role: x.role, result: { w: 'win', l: 'loss', d: 'draw' }[x.r], us: x.us, them: x.them, minutes: x.e ? +mins(x).toFixed(2) : '', note: x.n }; return CSV.map(function (k) { return cell(has(o[k]) ? o[k] : x.f[k]); }).join(','); })).join('\n') + '\n';
	}

	// Activision's own data download (support.activision.com/privacy): one HTML file with a table per game. Only the
	// Modern Warfare 4 multiplayer match table is read; the account tables are never looked at. Cells are plain text.
	var ACT = { kills: 'Kills', deaths: 'Deaths', assists: 'Assists', score: 'Score', damage: 'Damage Done', taken: 'Damage Taken', hs: 'Headshots', shots: 'Shots', hits: 'Hits', streak: 'Longest Streak', speed: 'Average Speed During Match', moving: 'Percentage Of Time Moving', skill: 'Skill' };
	// The file gives two maps the wrong name. Worked out by the skill_report project (MIT) by elimination against the map list.
	var ACT_MAPS = { Multiplayer: 'Cachette', Campaign: 'Canyon' };
	function text(s) { return s.replace(/<[^>]*>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;/g, "'").replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim(); }
	function cells(tr) { var out = [], re = /<t[hd]\b[^>]*>([\s\S]*?)(?=<\/t[hd]>|<t[hd]\b|$)/gi, m; while ((m = re.exec(tr))) out.push(text(m[1])); return out; }
	function parseActivision(html, maps) {
		html = String(html); var re = /<h([12])\b[^>]*>([\s\S]*?)<\/h\1>|<table\b[^>]*>([\s\S]*?)<\/table>/gi, h1 = '', h2 = '', m, table = null, other = [], out = { matches: [], bad: [], skipped: 0, dmz: 0 };
		while ((m = re.exec(html))) {
			if (m[1] === '1') { h1 = text(m[2]); h2 = ''; } else if (m[1] === '2') h2 = text(m[2]);
			else if (/match data/i.test(h2)) { if (/modern warfare\W*4/i.test(h1 + ' ' + h2) && /multiplayer/i.test(h2) && !table) table = m[3]; else if (h1 && other.indexOf(h1) < 0) other.push(h1); }
		}
		if (!table) { out.bad.push(other.length ? 'This download has no Modern Warfare 4 multiplayer matches in it. It does have ' + other.slice(0, 3).join(', ') + ', which this site does not use.' : 'This does not look like the Activision data download. Pick the file whose name ends in ACTIVISION_ACCOUNT.html.'); return out; }
		var rows = table.split(/<tr\b[^>]*>/i).slice(1), head = cells(rows[0] || ''), at = function (r, n) { var i = head.indexOf(n); return i < 0 ? '' : r[i]; };
		var need = ['Match ID', 'Match Start Timestamp', 'Map', 'Game Type', 'Match Outcome', 'Kills', 'Deaths'].filter(function (n) { return head.indexOf(n) < 0; });
		if (need.length) { out.bad.push('Activision has changed this file: it no longer has ' + need.join(', ') + '.'); return out; }
		var by = {}, order = [];
		rows.slice(1).forEach(function (tr) {
			var r = cells(tr); if (!r.length) return; if (/^dmz$/i.test(at(r, 'Game Type'))) { out.dmz++; return; }
			// Some rows in real files have cells missing, which slides every number one column over. Those are left out, not guessed.
			var res = result(at(r, 'Match Outcome')), t = when(at(r, 'Match Start Timestamp'), true); if (r.length !== head.length || !isFinite(t) || !res) { out.skipped++; return; }
			var f = {}; Object.keys(ACT).forEach(function (k) { f[k] = at(r, ACT[k]); });
			var mp = at(r, 'Map'), x = match({ src: 'act', ext: 'act:' + at(r, 'Match ID'), t: t, e: when(at(r, 'Match End Timestamp'), true), m: ACT_MAPS[mp] || mp, k: at(r, 'Game Type'), pl: modeName(modeKey(at(r, 'Game Type'))) !== at(r, 'Game Type').replace(' and ', ' & ') ? at(r, 'Game Type') : '', sn: at(r, 'Current Season'), r: res, f: f }, maps);
			if (!x || !/^act:\d+$/.test(x.ext)) { out.skipped++; return; }
			// The same match can be listed twice; the row stamped at the match start is the match itself.
			var own = at(r, 'UTC Timestamp') === at(r, 'Match Start Timestamp'); if (!by[x.ext]) { by[x.ext] = { x: x, own: own }; order.push(x.ext); } else if (own && !by[x.ext].own) by[x.ext] = { x: x, own: own };
		});
		out.matches = order.map(function (k) { return by[k].x; });
		return out;
	}

	// ---------- one match, once ----------
	function merge(m, x) {
		var o = copy(m), up = RANK[x.src] >= RANK[m.src], before = JSON.stringify(m);
		Object.keys(x.f).forEach(function (k) { if (!has(o.f[k]) || RANK[x.fs[k]] >= RANK[o.fs[k]]) { o.f[k] = x.f[k]; o.fs[k] = x.fs[k]; } });
		['us', 'them', 'r', 'pl', 'sn', 'role', 'e'].forEach(function (k) { if (has(x[k]) && (!has(o[k]) || up)) o[k] = x[k]; });
		if (up) { o.t = x.t; o.src = x.src; o.fin = x.fin; if (x.ap) o.ap = 1; else delete o.ap; if (o.e && o.e <= o.t) delete o.e; }
		if (x.ext && !o.ext) o.ext = x.ext; if (x.sh && !o.sh) o.sh = x.sh; if (x.n && !o.n) o.n = x.n;
		return { m: o, changed: JSON.stringify(o) !== before };
	}
	function conflict(a, b) { if (a.r && b.r && a.r !== b.r) return true; if (has(a.us) && has(b.us) && (a.us !== b.us || a.them !== b.them)) return true; return ['kills', 'deaths'].some(function (k) { return has(a.f[k]) && has(b.f[k]) && a.f[k] !== b.f[k]; }); }
	function agrees(a, b) { return has(a.f.kills) && has(a.f.deaths) && a.f.kills === b.f.kills && a.f.deaths === b.f.deaths; }
	function near(a, b) { var w = a.ap || b.ap ? KEEP_WINDOW : 3 * MIN; return Math.abs(a.t - b.t) <= w || (b.e && !b.ap && a.ap && a.t >= b.t - w && a.t <= b.e + w); }
	// Adds matches to the list without ever counting one twice. Anything that might be a match already here, but is not
	// certain, comes back in `review` for the player to settle.
	function reconcile(list, incoming, force) {
		var out = list.slice(), res = { added: 0, updated: 0, same: 0, review: [], ids: [] }, taken = {};
		incoming.forEach(function (x) {
			var i, hit = -1;
			if (x.ext) for (i = 0; i < out.length; i++) if (out[i].ext === x.ext) { hit = i; break; }
			if (hit < 0) for (i = 0; i < out.length; i++) if (out[i].id === x.id) { hit = i; break; }
			if (hit < 0 && !force) {
				var c = []; out.forEach(function (m, j) { if (!taken[m.id] && !(m.ext && x.ext) && ((x.sh && m.sh === x.sh) || (m.m === x.m && m.k === x.k && near(x, m)))) c.push(j); });
				var sure = c.filter(function (j) { return !conflict(out[j], x) && agrees(out[j], x); });
				if (x.ext && sure.length === 1) hit = sure[0]; // a late official result for a match already typed in
				else if (c.length) { res.review.push({ x: x, ids: c.map(function (j) { return out[j].id; }), shot: c.some(function (j) { return x.sh && out[j].sh === x.sh; }) }); return; }
			}
			if (hit >= 0) { var g = merge(out[hit], x); out[hit] = g.m; taken[g.m.id] = 1; res[g.changed ? 'updated' : 'same']++; res.ids.push(g.m.id); }
			else { out.push(x); taken[x.id] = 1; res.added++; res.ids.push(x.id); }
		});
		out.sort(newest); if (out.length > MAX) { res.dropped = out.length - MAX; out = out.slice(0, MAX); }
		res.list = out; return res;
	}

	// ---------- metrics ----------
	function sum(list, k) { return list.reduce(function (n, x) { return n + x.f[k]; }, 0); }
	function ready(list, keys) { return list.filter(function (x) { return keys.every(function (k) { return k === 'mins' ? x.e : k === 'r' ? x.r : k === 'rounds' ? x.k === 'snd' && has(x.us) : has(x.f[k]); }); }); }
	function total(k) { return function (l) { return sum(l, k); }; }
	function per(k) { return function (l) { return sum(l, k) / l.length; }; }
	function perMin(k) { return function (l) { return sum(l, k) / l.reduce(function (n, x) { return n + mins(x); }, 0); }; }
	function over(a, b, x) { return function (l) { var d = sum(l, b); return d ? sum(l, a) / d * (x || 1) : NaN; }; }
	function rounds(l) { return l.reduce(function (n, x) { return n + x.us + x.them; }, 0); }
	function runs(l) { var best = 0, now = 0, cur = 0, live = true; l.slice().sort(newest).forEach(function (x) { if (x.r === 'w') { now++; best = Math.max(best, now); if (live) cur++; } else { now = 0; live = false; } }); return { best: best, cur: cur }; }
	var ONLY = 'Matches without it are left out and the count shows how many were used.';
	// key, group, name, formula, needs, unit, calc. unit: n whole, d1/d2 decimals, pct, time (seconds).
	var METRICS = [
		['record', 'Match totals', 'Matches with a result', 'Wins, losses and draws', ['r'], 'n', function (l) { return l.length; }],
		['winRate', 'Match totals', 'Win rate', 'Wins \u00f7 (wins + losses). Draws are left out.', ['r'], 'pct', function (l) { var w = l.filter(function (x) { return x.r === 'w'; }).length, n = l.filter(function (x) { return x.r !== 'd'; }).length; return n ? w / n * 100 : NaN; }],
		['streakNow', 'Match totals', 'Win streak now', 'Wins in a row up to the newest match', ['r'], 'n', function (l) { return runs(l).cur; }],
		['streakBest', 'Match totals', 'Best win streak', 'Most wins in a row', ['r'], 'n', function (l) { return runs(l).best; }],
		['kills', 'Match totals', 'Kills', 'Sum of kills', ['kills'], 'n', total('kills')],
		['deaths', 'Match totals', 'Deaths', 'Sum of deaths', ['deaths'], 'n', total('deaths')],
		['assists', 'Match totals', 'Assists', 'Sum of assists', ['assists'], 'n', total('assists')],
		['kd', 'Match totals', 'K/D', 'Total kills \u00f7 total deaths over the same matches, never an average of match K/Ds', ['kills', 'deaths'], 'd2', over('kills', 'deaths')],
		['epd', 'Match totals', 'Eliminations per death', 'Total eliminations \u00f7 total deaths. Eliminations include shared kills, so they are kept apart from kills.', ['elims', 'deaths'], 'd2', over('elims', 'deaths')],
		['kpg', 'Match totals', 'Kills per match', 'Total kills \u00f7 matches', ['kills'], 'd1', per('kills')],
		['spm', 'Match totals', 'Score per minute', 'Total score \u00f7 minutes of those matches', ['score', 'mins'], 'n', perMin('score')],
		['dpm', 'Match totals', 'Damage per minute', 'Total damage \u00f7 minutes of those matches', ['damage', 'mins'], 'n', perMin('damage')],
		['kpm', 'Match totals', 'Kills per minute', 'Total kills \u00f7 minutes of those matches', ['kills', 'mins'], 'd2', perMin('kills')],
		['dmgRatio', 'Match totals', 'Damage dealt \u00f7 taken', 'Total damage dealt \u00f7 total damage taken', ['damage', 'taken'], 'd2', over('damage', 'taken')],
		['acc', 'Match totals', 'Accuracy', 'Total hits \u00f7 total shots', ['hits', 'shots'], 'pct', over('hits', 'shots', 100)],
		['hsPct', 'Match totals', 'Headshot kills', 'Total headshots \u00f7 total kills', ['hs', 'kills'], 'pct', over('hs', 'kills', 100)],
		['streak', 'Match totals', 'Longest kill streak', 'Highest single-match streak', ['streak'], 'n', function (l) { return Math.max.apply(null, l.map(function (x) { return x.f.streak; })); }],
		['moving', 'Match totals', 'Time moving', 'Average across matches of Activision\u2019s own figure', ['moving'], 'pct', per('moving')],
		['skill', 'Match totals', 'Activision skill value', 'The value on the newest match. Activision uses it for matchmaking and does not explain the scale.', ['skill'], 'n', function (l) { return l.slice().sort(newest)[0].f.skill; }],
		['hill', 'Objective results', 'Hill time', 'Sum of hill time', ['hill'], 'time', total('hill')],
		['hillAvg', 'Objective results', 'Hill time per match', 'Total hill time \u00f7 matches', ['hill'], 'time', per('hill')],
		['objk', 'Objective results', 'Objective kills', 'Sum of objective kills', ['objk'], 'n', total('objk')],
		['defends', 'Objective results', 'Defends', 'Sum of defends', ['defends'], 'n', total('defends')],
		['caps', 'Objective results', 'Captures', 'Sum of captures', ['caps'], 'n', total('caps')],
		['plants', 'Objective results', 'Plants', 'Sum of plants', ['plants'], 'n', total('plants')],
		['defuses', 'Objective results', 'Defuses', 'Sum of defuses', ['defuses'], 'n', total('defuses')],
		['opening', 'Rounds', 'Opening duel win rate', 'Opening duels won \u00f7 (won + lost). An opening duel is the first kill of a round, counted by you or read from the scoreboard.', ['fb', 'fd'], 'pct', function (l) { var a = sum(l, 'fb'), b = sum(l, 'fd'); return a + b ? a / (a + b) * 100 : NaN; }],
		['fd', 'Rounds', 'First deaths', 'Sum of opening duels lost', ['fd'], 'n', total('fd')],
		['kpr', 'Rounds', 'Kills per round', 'S&D kills \u00f7 rounds played (both scores added)', ['kills', 'rounds'], 'd2', function (l) { return rounds(l) ? sum(l, 'kills') / rounds(l) : NaN; }],
		['dpr', 'Rounds', 'Deaths per round', 'S&D deaths \u00f7 rounds played', ['deaths', 'rounds'], 'd2', function (l) { return rounds(l) ? sum(l, 'deaths') / rounds(l) : NaN; }],
	].map(function (x) { return { k: x[0], group: x[1], name: x[2], formula: x[3], needs: x[4], unit: x[5], calc: x[6], missing: ONLY }; });
	// Metrics that need more than any source gives today. Listed with their definition so nobody mistakes them for zero.
	var WAITING = [
		['Hardpoint timeline', 'Points by hill, opening holds, breaks and rotation outcomes', 'Needs the score at each hill change.'],
		['Round and event logs', 'Trades and untraded deaths', 'Needs a kill feed with times. A trade will be: a teammate kills your killer within 5 seconds of your death. Each enemy death can trade only the latest untraded death it follows, so overlapping fights are not counted twice.'],
		['Round and event logs', 'Multi-kills, survival time and clutches', 'Needs a kill feed with times and who was alive.'],
		['Positions and timestamps', 'Arrival before the hill opens, respawn to objective, routes and role play', 'Needs reviewed game footage with times.'],
	].map(function (x) { return { group: x[0], name: x[1], why: x[2] }; });
	var M = {}; METRICS.forEach(function (m) { M[m.k] = m; });
	// { v, n, of, txt }: the value, how many matches it used, out of how many. v is null when it cannot be worked out.
	function metric(list, k) {
		var d = M[k], l = ready(list, d.needs), o = { k: k, v: null, n: l.length, of: list.length, txt: 'Unavailable' }; if (!l.length) return o;
		if (k === 'kd' && sum(l, 'deaths') === 0) { if (sum(l, 'kills') > 0) { o.v = Infinity; o.txt = 'Deathless'; o.sub = sum(l, 'kills') + (sum(l, 'kills') === 1 ? ' kill' : ' kills'); } return o; }
		var v = d.calc(l); if (!isFinite(v)) return o; o.v = v; o.txt = show(v, d.unit); return o;
	}
	function show(v, unit) { return unit === 'd2' ? v.toFixed(2) : unit === 'd1' ? v.toFixed(1) : unit === 'pct' ? Math.round(v) + '%' : unit === 'time' ? Math.floor(Math.round(v) / 60) + ':' + ('0' + Math.round(v) % 60).slice(-2) : Math.round(v).toLocaleString('en-US'); }
	function wl(list) { var o = { w: 0, l: 0, d: 0 }; list.forEach(function (x) { if (x.r) o[x.r]++; }); return o; }
	function filter(list, q) {
		q = q || {}; var out = list.filter(function (x) { return (!q.m || x.m === q.m) && (!q.k || x.k === q.k) && (!q.role || x.role === q.role) && (!q.sn || x.sn === q.sn) && (!q.pl || (x.pl || '') === q.pl) && (!q.src || x.src === q.src) && (!q.from || x.t >= q.from) && (!q.to || x.t < q.to); }).sort(newest);
		return q.last ? out.slice(0, +q.last) : out;
	}
	function groups(list, by) { var g = {}, o = []; list.forEach(function (x) { var id = by === 'mk' ? x.m + '|' + x.k : x[by]; if (!id) return; if (!g[id]) { g[id] = { id: id, m: x.m, k: x.k, list: [] }; o.push(g[id]); } g[id].list.push(x); }); return o; }

	// Things worth saying, each with the matches behind it. Only like against like, and only with enough matches.
	function findings(list, name) {
		var out = [], S = list.slice().sort(newest); name = name || function (m) { return m; };
		groups(S, 'k').filter(function (g) { return ready(g.list, ['kills', 'deaths']).length >= 10; }).forEach(function (g) {
			var l = ready(g.list, ['kills', 'deaths']), a = l.slice(0, 5), b = l.slice(5, 10), x = metric(a, 'kd'), y = metric(b, 'kd'); if (x.v === null || y.v === null || !isFinite(x.v) || !isFinite(y.v) || Math.abs(x.v - y.v) < 0.15) return;
			out.push({ w: Math.abs(x.v - y.v) * 3, text: 'Your ' + modeName(g.k) + ' K/D went ' + (x.v > y.v ? 'up' : 'down') + ' from ' + y.txt + ' to ' + x.txt + '.', why: 'Your last 5 ' + modeName(g.k) + ' matches against the 5 before them.', ids: a.concat(b).map(id) });
		});
		groups(S, 'mk').forEach(function (g) {
			var r = wl(g.list), n = r.w + r.l; if (n < 4) return; var p = r.w / n;
			if (p <= 0.4) out.push({ w: (0.5 - p) * Math.min(n, 10) / 2, text: 'You have won ' + r.w + ' of ' + n + ' on ' + name(g.m) + ' ' + modeName(g.k) + '.', why: 'Your weakest maps are the quickest wins in practice.', ids: g.list.filter(function (x) { return x.r === 'l'; }).map(id), cta: 'Review the ' + r.l + (r.l === 1 ? ' loss' : ' losses'), map: g.m, mode: g.k });
		});
		var hp = ready(S, ['hill', 'r']).filter(function (x) { return x.k === 'hp'; }).slice(0, 25), w = hp.filter(function (x) { return x.r === 'w'; }), l = hp.filter(function (x) { return x.r === 'l'; });
		if (w.length >= 3 && l.length >= 3) { var hw = metric(w, 'hillAvg'), hl = metric(l, 'hillAvg'); if (Math.abs(hw.v - hl.v) >= 12) out.push({ w: Math.abs(hw.v - hl.v) / 25, text: 'You average ' + hw.txt + ' on the hill in wins and ' + hl.txt + ' in losses.', why: w.length + ' Hardpoint wins against ' + l.length + ' losses. It shows they go together, not that one causes the other.', ids: hp.map(id) }); }
		return out.sort(function (a, b) { return b.w - a.w; });
	}
	function id(x) { return x.id; }

	// ---------- sessions ----------
	var IDLE = 90 * MIN;
	function inSession(x, s, now) { return x.sid ? x.sid === s.id : x.t >= s.s - (x.ap ? 0 : 5 * MIN) && x.t <= (s.e || now) + MIN; }

	// ---------- checking a provider every five minutes ----------
	// A provider is { id, name, minSeconds, fetch({ since }) -> { matches, asOf } }. It throws { code: 'rate', retry },
	// { code: 'revoked' } or anything else for an outage. No provider is connected today (data/stats-providers.json).
	// Every tab runs one of these over the same store. The turn is claimed in the store under a lock before asking, so
	// however many tabs are open, one check goes out.
	function poller(o) {
		var EVERY = (o.every || 300) * 1000, OVERLAP = 30 * MIN, NOW = o.now, get = function () { return o.store.get() || { on: false, next: null, checked: null, asOf: null, status: 'idle', fails: 0, tried: 0 }; };
		function put(p) { var s = get(); Object.keys(p).forEach(function (k) { s[k] = p[k]; }); o.store.set(s); if (o.changed) o.changed(s); return s; }
		function wait() { return Math.max(EVERY, (o.provider.minSeconds || 0) * 1000); }
		function ask(manual, last) {
			return o.lock(function () {
				var s = get(), t = NOW(); if (!s.on && !last) return 'off';
				if (s.block && t < s.block) return 'blocked'; if (t - s.tried < (manual || last ? Math.max(60, o.provider.minSeconds || 0) * 1000 : 0)) return 'soon'; if (!manual && !last && (s.next === null || t < s.next)) return 'early';
				if (!last && s.active && t - s.active > (o.idle || IDLE)) { put({ on: false, next: null, status: 'idle-stop' }); return 'idle'; }
				put({ tried: t, next: s.on ? t + wait() : null, status: 'checking' });
				return Promise.resolve().then(function () { return o.provider.fetch({ since: s.asOf ? s.asOf - OVERLAP : null }); }).then(function (r) {
					var had = get(), fresh = r.asOf && (!had.asOf || r.asOf > had.asOf); o.take(r.matches || []);
					put({ checked: NOW(), asOf: fresh ? r.asOf : had.asOf, active: fresh ? NOW() : had.active, status: 'ok', fails: 0, block: null }); return 'ok';
				}, function (e) {
					var had = get(), n = (had.fails || 0) + 1, q = NOW(), code = e && e.code;
					if (code === 'revoked') { put({ on: false, next: null, status: 'revoked', fails: n }); return 'revoked'; }
					var hold = code === 'rate' ? Math.max(wait(), (e.retry || 0) * 1000) : Math.min(wait() * Math.pow(2, n - 1), 30 * MIN);
					put({ next: had.on ? q + hold : null, block: code === 'rate' ? q + (e.retry || 300) * 1000 : null, status: code === 'rate' ? 'rate' : 'down', fails: n }); return code || 'down';
				});
			});
		}
		return {
			state: get,
			start: function () { put({ on: true, next: NOW(), active: NOW(), status: 'idle', fails: 0 }); return ask(false); },
			tick: function () { var s = get(); return s.on && s.next !== null && NOW() >= s.next ? ask(false) : Promise.resolve('early'); },
			refresh: function () { put({ active: NOW() }); return ask(true); },
			seen: function () { if (get().on) put({ active: NOW() }); },
			end: function (last) { put({ on: false, next: null, status: 'idle' }); return last ? ask(true, true) : Promise.resolve('off'); },
		};
	}

	// ---------- sharing ----------
	// people: [{ fp, name, ok, g: { summary, log, session } }], kept by the player whose stats they are. Checked again on
	// every request and every update. A team name or a link is never enough.
	var SCOPES = ['summary', 'log', 'session'], GRANTS = SCOPES.concat(['review']); // review: game reviews, served by the review page
	function allowed(people, fp, scope) { var p = (people || []).filter(function (x) { return x.fp === fp; })[0]; return !!(p && p.ok === true && p.g && p.g[scope] === true && GRANTS.indexOf(scope) >= 0); }
	// What leaves the device for one scope: no notes, no screenshot marks, no session ids, no matchmaking skill value.
	function outgoing(x) { var o = { id: x.id, src: x.src, t: x.t, m: x.m, k: x.k, f: copy(x.f), fs: copy(x.fs), fin: x.fin }; ['e', 'r', 'us', 'them', 'pl', 'role', 'ext', 'ap', 'sn'].forEach(function (k) { if (has(x[k])) o[k] = x[k]; }); delete o.f.skill; delete o.fs.skill; return o; }
	function payload(list, scope, ses, now) {
		if (scope === 'log') return list.slice().sort(newest).slice(0, 200).map(outgoing);
		if (scope === 'session') return ses ? { s: ses.s, e: ses.e || null, list: list.filter(function (x) { return inSession(x, ses, now); }).slice(0, 60).map(outgoing) } : null;
		var S = list.slice().sort(newest).slice(0, 25), pick = ['winRate', 'kd', 'kpg', 'spm', 'dpm', 'hillAvg', 'acc'], o = { n: S.length, rec: wl(S), v: {}, modes: {} };
		pick.forEach(function (k) { var x = metric(S, k); o.v[k] = { txt: x.txt, n: x.n, sub: x.sub || '' }; });
		groups(S, 'k').forEach(function (g) { var x = metric(g.list, 'kd'); o.modes[g.k] = { rec: wl(g.list), kd: x.txt, n: g.list.length }; });
		return o;
	}
	// The same match seen by several teammates, counted once. rows: [{ who, list }].
	function together(rows) {
		var g = []; rows.forEach(function (r) { r.list.forEach(function (x) {
			var hit = g.filter(function (y) { var a = y.x; if (y.who[r.who]) return false; if (a.ext && x.ext) return a.ext === x.ext && a.r === x.r; return a.m === x.m && a.k === x.k && a.r && a.r === x.r && (!has(a.us) || !has(x.us) || (a.us === x.us && a.them === x.them)) && near(a, x); })[0];
			if (!hit) { hit = { x: x, who: {} }; g.push(hit); } hit.who[r.who] = x; if (x.ext && !hit.x.ext) hit.x = x;
		}); });
		return g.filter(function (y) { return Object.keys(y.who).length > 1; }).sort(function (a, b) { return b.x.t - a.x.t; });
	}

	// ---------- reading a scoreboard picture ----------
	// words: [{ t, c, x0, y0, x1, y1 }] from the text reader, c = 0 to 100 how sure it is. Works from the column titles, so
	// it needs them in the picture. Nothing here is saved: the player checks every number first.
	var HEAD = [[/^kills?$/i, 'kills'], [/^(elims?|eliminations?)$/i, 'elims'], [/^deaths?$/i, 'deaths'], [/^assists?$/i, 'assists'], [/^score$/i, 'score'], [/^(time|hill)$/i, 'hill'], [/^def(ends?|enses?)?$/i, 'defends'], [/^cap(s|tures?)?$/i, 'caps'], [/^plants?$/i, 'plants'], [/^defuses?$/i, 'defuses'], [/^(damage|dmg)$/i, 'damage'], [/^(k\W?d|ratio|ping|e\W?d)$/i, 'skip']];
	function alike(a, b) { a = norm(a); b = norm(b); if (!a || !b) return 0; var p = [], i, j; for (i = 0; i <= a.length; i++) { p[i] = [i]; for (j = 1; j <= b.length; j++) p[i][j] = i ? Math.min(p[i - 1][j] + 1, p[i][j - 1] + 1, p[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)) : j; } return 1 - p[a.length][b.length] / Math.max(a.length, b.length); }
	function board(words, me, maps) {
		var W = words.filter(function (w) { return w.t && w.t.trim(); }).map(function (w) { return { t: w.t.trim(), c: w.c, x: (w.x0 + w.x1) / 2, y: (w.y0 + w.y1) / 2, h: w.y1 - w.y0, x0: w.x0 }; }).sort(function (a, b) { return a.y - b.y; }), lines = [];
		W.forEach(function (w) { var l = lines[lines.length - 1]; if (l && Math.abs(l.y - w.y) < Math.max(l.h, w.h) * 0.6) { l.w.push(w); l.y = (l.y * (l.w.length - 1) + w.y) / l.w.length; l.h = Math.max(l.h, w.h); } else lines.push({ y: w.y, h: w.h, w: [w] }); });
		lines.forEach(function (l) { l.w.sort(function (a, b) { return a.x - b.x; }); });
		var all = W.map(function (w) { return w.t; }).join(' '), out = { rows: [], cols: [], me: -1, r: /\b(victory|win)\b/i.test(all) ? 'w' : /\b(defeat|loss)\b/i.test(all) ? 'l' : '', m: '', k: '' };
		(maps || []).forEach(function (m) { if (new RegExp('\\b' + m.name.replace(/[^a-z0-9]+/gi, '\\W*') + '\\b', 'i').test(all)) out.m = m.slug; }); [['hp', /hard\s*point/i], ['snd', /search/i], ['hj', /hijack/i]].forEach(function (x) { if (x[1].test(all)) out.k = x[0]; });
		var cols = null; lines.forEach(function (l) {
			var h = l.w.map(function (w) { var d = HEAD.filter(function (x) { return x[0].test(w.t); })[0]; return d ? { k: d[1], x: w.x, c: w.c } : null; }).filter(Boolean);
			if (h.length >= 2 && (!cols || h.length >= cols.length - 1)) { cols = h; if (h.length > out.cols.length) out.cols = h.map(function (x) { return x.k; }); return; }
			if (!cols) return; var gap = 1e9; cols.forEach(function (c, i) { if (i) gap = Math.min(gap, c.x - cols[i - 1].x); });
			var r = { name: '', f: {}, c: {}, miss: [] }, name = []; l.w.forEach(function (w) {
				var t = w.t.replace(/[Oo]/g, function (o) { return /\d/.test(w.t) || w.t.length === 1 ? '0' : o; }), c = cols.slice().sort(function (a, b) { return Math.abs(a.x - w.x) - Math.abs(b.x - w.x); })[0];
				if (/^[\d,]+$|^\d{1,2}:\d\d$/.test(t) && Math.abs(c.x - w.x) < gap * 0.5) { var v = num(t, F[c.k]); if (c.k !== 'skip' && has(v)) { r.f[c.k] = v; r.c[c.k] = t === w.t ? Math.min(w.c, c.c) : 40; } } else if (w.x < cols[0].x - gap * 0.4) name.push(w.t);
			});
			if (Object.keys(r.f).length >= 2) { cols.forEach(function (c) { if (c.k !== 'skip' && !has(r.f[c.k])) r.miss.push({ k: c.k, x: c.x - gap * 0.42, y: l.y - l.h * 1.1, w: gap * 0.84, h: l.h * 2.2 }); }); r.name = name.join(' ').replace(/^\d+\s+/, ''); out.rows.push(r); }
		});
		var nm = String(me || '').split('#')[0], best = 0.65; if (nm) out.rows.forEach(function (r, i) { var a = Math.max(alike(r.name, nm), alike(r.name.replace(/^\[[^\]]*\]\s*/, ''), nm)); if (a > best) { best = a; out.me = i; } });
		return out;
	}

	// PlayerName#1234567. Kept exactly as typed, suffix included.
	function activisionId(s) {
		s = String(s || '').trim(); var m = /^(.{2,32}?)#(\d{4,10})$/.exec(s); if (!s) return { ok: false, why: 'Type your Activision ID.' };
		if (!m) return { ok: false, why: s.indexOf('#') < 0 ? 'Add the # and the numbers after your name, like PlayerName#1234567. In game: Account & Network settings.' : 'After the # there should be only numbers, like PlayerName#1234567.' };
		return { ok: true, id: s, name: m[1], tag: m[2] };
	}

	return { FIELDS: FIELDS, F: F, SOURCES: SOURCES, METRICS: METRICS, M: M, WAITING: WAITING, CSV: CSV, SCOPES: SCOPES, MAX: MAX, IDLE: IDLE, has: has, num: num, when: when, norm: norm, newId: newId, match: match, tidy: tidy, mins: mins, modeKey: modeKey, modeName: modeName, parseCSV: parseCSV, parseJSON: parseJSON, parseActivision: parseActivision, toCSV: toCSV, reconcile: reconcile, merge: merge, metric: metric, show: show, wl: wl, filter: filter, groups: groups, findings: findings, inSession: inSession, poller: poller, allowed: allowed, payload: payload, together: together, board: board, activisionId: activisionId };
});
