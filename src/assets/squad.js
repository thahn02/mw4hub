/* MW4 Hub - the map plan page (one screen per map, every tool listed beside it) and the player names editor. Player names are kept in this browser (localStorage) and travel only inside a
   squad link the user chooses to share; they are never part of the published site. */
(function () {
	'use strict';
	var dataEl = document.getElementById('mw4-team-data');
	if (!dataEl) return;
	var D;
	try { D = JSON.parse(dataEl.textContent); } catch (e) { return; }
	var SQUAD_KEY = 'mw4hub:squad', MATCH_KEY = 'mw4hub:match', MAX_PLAYERS = 8;
	var ROLE = {};
	D.roles.forEach(function (r) { ROLE[r.key] = r; });

	function esc(s) {
		return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; });
	}
	function b64e(str) {
		var bytes = new TextEncoder().encode(str), bin = '';
		for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
		return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
	}
	function b64d(s) {
		var bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')), bytes = new Uint8Array(bin.length);
		for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
		return new TextDecoder().decode(bytes);
	}
	function ls(key, fallback) { try { var v = JSON.parse(localStorage.getItem(key) || 'null'); return v == null ? fallback : v; } catch (e) { return fallback; } }
	function lsSet(key, v) { try { localStorage.setItem(key, JSON.stringify(v)); } catch (e) { /* private mode */ } }
	function toast(msg) {
		var t = document.querySelector('.hub-toast');
		if (!t) { t = document.createElement('div'); t.className = 'pl-toast hub-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
		t.textContent = msg; t.classList.add('is-on');
		clearTimeout(t._t); t._t = setTimeout(function () { t.classList.remove('is-on'); }, 2200);
	}
	function copy(text, msg) {
		var done = function () { toast(msg); };
		if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text).then(done, done);
		var ta = document.createElement('textarea');
		ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
		document.body.appendChild(ta); ta.select();
		try { document.execCommand('copy'); } catch (e) { /* ignore */ }
		ta.remove(); done();
	}

	// ---------- squad store ----------
	function cleanSquad(s) {
		s = s && typeof s === 'object' ? s : {};
		var ps = Array.isArray(s.players) ? s.players : [];
		return {
			name: String(s.name || '').slice(0, 40),
			players: ps.slice(0, MAX_PLAYERS).map(function (p) { p = p || {}; return { n: String(p.n || '').slice(0, 24), r: ROLE[p.r] ? p.r : D.roles[0].key }; })
		};
	}
	function readSquad() { return cleanSquad(ls(SQUAD_KEY, null)); }
	function saveSquad(s) { lsSet(SQUAD_KEY, cleanSquad(s)); }
	function named(s) { return s.players.filter(function (p) { return p.n.trim(); }); }
	function playersFor(s, roleKey) { return named(s).filter(function (p) { return p.r === roleKey; }); }
	function squadLink(s) { var u = new URL('../team/', location.href); u.search = ''; u.hash = 's=' + b64e(JSON.stringify(cleanSquad(s))); return u.toString(); }
	function sharedSquad() {
		var m = /^#s=([A-Za-z0-9_-]+)$/.exec(location.hash);
		if (!m) return null;
		try { var s = cleanSquad(JSON.parse(b64d(m[1]))); return named(s).length ? s : null; } catch (e) { return null; }
	}
	// ---------- the names editor: a window on the plan page, in the page itself on My team ----------
	var bd = document.querySelector('[data-board]'), dlg = document.querySelector('[data-squad-dialog]'), sq = document.querySelector('[data-squad]'), renderBoard = function () {};
	if (sq) {
		var squad = readSquad(), incoming = null;
		var fillRows = function () { if (!squad.players.length) squad.players = D.roles.map(function (r) { return { n: '', r: r.key }; }); };
		var changed = function () { saveSquad(squad); renderBoard(); var b = sq.querySelector('[data-sq-share]'); if (b) b.disabled = !named(squad).length; };
		var renderSquad = function () {
			var h = '';
			if (incoming) h += '<div class="sq-incoming"><p><b>This link carries a line-up:</b> ' + esc(named(incoming).map(function (p) { return p.n + ' (' + ROLE[p.r].name + ')'; }).join(', ')) + '. You already have one saved on this device.</p><button type="button" class="btn btn-sm btn-primary" data-sq-use>Use the line-up from the link</button></div>';
			h += '<div class="sq-rows">' + squad.players.map(function (p, i) {
				return '<div class="sq-row" style="--role:' + esc(ROLE[p.r].color) + '"><span class="sq-dot"></span><input type="text" maxlength="24" data-sq-n="' + i + '" value="' + esc(p.n) + '" placeholder="Player ' + (i + 1) + '" aria-label="Player ' + (i + 1) + ' name">' +
					'<select data-sq-r="' + i + '" aria-label="Player ' + (i + 1) + ' role">' + D.roles.map(function (r) { return '<option value="' + esc(r.key) + '"' + (r.key === p.r ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('') + '</select>' +
					'<button type="button" class="btn btn-sm btn-ghost" data-sq-del="' + i + '" aria-label="Remove player ' + (i + 1) + '" title="Remove">\u2715</button></div>';
			}).join('') + '</div><label class="sq-team"><span>Team name (optional)</span><input type="text" maxlength="40" data-sq-name value="' + esc(squad.name) + '"></label>' +
				'<div class="sq-actions"><button type="button" class="btn btn-primary" data-sq-share' + (named(squad).length ? '' : ' disabled') + '>Copy link for your team</button>' + (squad.players.length < MAX_PLAYERS ? '<button type="button" class="btn" data-sq-add>Add a player</button>' : '') + '</div>' +
				'<p class="muted sq-hint">Names are saved on this device only. Send the link and your players see the same line-up.</p>';
			sq.innerHTML = h;
		};
		var openSquad = function () { squad = readSquad(); fillRows(); renderSquad(); if (dlg && !dlg.open) dlg.showModal(); };
		var fromLink = function () {
			var s = sharedSquad();
			if (s) {
				history.replaceState(null, '', location.pathname + location.search);
				if (!named(readSquad()).length) { squad = s; saveSquad(s); renderBoard(); if (!dlg) openSquad(); toast('Players saved to this device'); } else { incoming = s; openSquad(); }
			} else if (location.hash === '#squad') { history.replaceState(null, '', location.pathname + location.search); openSquad(); }
		};
		sq.addEventListener('input', function (e) {
			var t = e.target;
			if (t.hasAttribute('data-sq-name')) squad.name = t.value;
			else if (t.hasAttribute('data-sq-n')) squad.players[+t.getAttribute('data-sq-n')].n = t.value;
			else return;
			changed();
		});
		sq.addEventListener('change', function (e) {
			var t = e.target;
			if (!t.hasAttribute('data-sq-r')) return;
			squad.players[+t.getAttribute('data-sq-r')].r = t.value;
			t.closest('.sq-row').style.setProperty('--role', ROLE[t.value].color);
			changed();
		});
		(dlg || sq).addEventListener('click', function (e) {
			var b = e.target.closest('button');
			if (dlg && e.target === dlg) { dlg.close(); return; }
			if (!b) return;
			if (b.hasAttribute('data-dlg-close')) dlg.close();
			else if (b.hasAttribute('data-sq-add')) { squad.players.push({ n: '', r: D.roles[squad.players.length % D.roles.length].key }); changed(); renderSquad(); var ins = sq.querySelectorAll('[data-sq-n]'); ins[ins.length - 1].focus(); }
			else if (b.hasAttribute('data-sq-del')) { squad.players.splice(+b.getAttribute('data-sq-del'), 1); changed(); renderSquad(); }
			else if (b.hasAttribute('data-sq-share')) copy(squadLink(squad), 'Link copied');
			else if (b.hasAttribute('data-sq-use')) { squad = incoming; incoming = null; changed(); renderSquad(); toast('Players saved to this device'); }
		});
		if (dlg) dlg.addEventListener('close', function () { incoming = null; }); else openSquad();
		document.addEventListener('click', function (e) { if (e.target.closest('[data-open-squad]')) openSquad(); });
		window.addEventListener('hashchange', fromLink);
	}

	// ---------- the map plan page ----------
	if (bd) {
		var root = '../';
		var q = new URLSearchParams(location.search), savedM = ls(MATCH_KEY, {}) || {}, lastU = ls('mw4hub:last', {}) || {};
		var findMap = function (slug) { return D.maps.filter(function (m) { return m.slug === slug; })[0]; };
		// Whatever was open most recently, on the board or in the planner.
		var recent = (lastU.t || 0) > (savedM.t || 0) ? { map: lastU.slug, mode: lastU.mode } : savedM;
		var st = { map: findMap(q.get('map')) || findMap(recent.map) || findMap('lotus') || D.maps[0], mode: q.get('mode') || recent.mode || 'hp', step: 0, open: '', tool: q.get('show') || 'jobs', side: 'enemy', at: {}, cover: {}, from: 'a' };
		// The tools for the mode that is open. One that does not apply falls back to Jobs.
		var tools = function () { return D.tools.filter(function (t) { return t.modes.indexOf(st.mode) >= 0 && ((t.k !== 'spawns' || st.map.zones) && (t.k !== 'block' && t.k !== 'rotate' || st.map.block)); }); };
		var isTool = function (k) { return st.tool === k; };
		// A link to a tool can arrive with no map, or with one that lacks the mode: open a map that has it.
		if (q.get('mode') && st.map.modes.indexOf(q.get('mode')) < 0 && !findMap(q.get('map'))) st.map = D.maps.filter(function (m) { return m.modes.indexOf(q.get('mode')) >= 0; })[0] || st.map;
		if (!q.get('mode') && st.map.modes.indexOf(st.mode) < 0) st.mode = st.map.modes[0];
		var ASPECT = 1.28;
		var planUrl = function (brief) { return root + 'maps/' + st.map.slug + '/?mode=' + st.mode + (brief ? '&view=brief' : ''); };
		var stepsFor = function (m, mode) {
			if (mode === 'hp') return m.hills.map(function (x, i) { var nx = m.hills[(i + 1) % m.hills.length]; var nm = function (y) { return y.call || y.name.replace(/ \(.*\)$/, ''); }; return { key: String(x.n), tag: 'P' + x.n, short: x.n, x: x.x, y: x.y, name: nm(x), title: 'Hill ' + x.n + ', ' + nm(x), sub: (x.name !== nm(x) ? x.name + '. ' : '') + 'Then ' + nm(nx) + '.' }; });
			if (mode === 'snd') return m.sites.map(function (x) { return { key: x.id, tag: x.id + ' site', short: x.id, x: x.x, y: x.y, name: '', title: x.id + ' site', sub: 'Teams swap sides every round.' }; });
			return m.spots.map(function (x, i) { return { key: String(x.n), tag: m.spots.length > 1 ? 'Spike ' + x.n : 'Spike', short: m.spots.length > 1 ? x.n : 'DS', x: x.x, y: x.y, name: x.name, title: (m.spots.length > 1 ? 'Spike ' + x.n + ', ' : 'Spike, ') + x.name, sub: m.spots.length > 1 ? 'Then ' + m.spots[(i + 1) % m.spots.length].name + '.' : 'Always comes back here.' }; });
		};
		// Where the square picture sits so that the playable part fills the frame.
		var plane = function (a) {
			var cw = a[2] - a[0], ch = a[3] - a[1], s = Math.min(1 / cw, 1 / (ASPECT * ch));
			var fit = function (c, view) { var v = view / 2 - s * c; return s >= view ? Math.min(0, Math.max(view - s, v)) : (view - s) / 2; };
			return 'width:' + (s * 100).toFixed(2) + '%;left:' + (fit((a[0] + a[2]) / 2, 1) * 100).toFixed(2) + '%;top:' + (fit((a[1] + a[3]) / 2, 1 / ASPECT) * ASPECT * 100).toFixed(2) + '%';
		};
		var at = function (p) { return 'left:' + (p.x * 100).toFixed(2) + '%;top:' + (p.y * 100).toFixed(2) + '%'; };
		// The routes, strong points and enemy paths of the plan saved on this device.
		var planSvg = function (items, step) {
			var col = function (it) { return it.t === 'enemy' ? '#ff5a5a' : (ROLE[it.r] ? ROLE[it.r].color : '#ffd23f'); }, out = '';
			items.forEach(function (it) {
				if (!it || (it.st && step && it.st !== step.key)) return;
				if ((it.t === 'route' || it.t === 'enemy') && Array.isArray(it.p) && it.p.length > 1) out += '<polyline points="' + it.p.map(function (p) { return (+p[0] * 1000).toFixed(0) + ',' + (+p[1] * 1000).toFixed(0); }).join(' ') + '" stroke="' + col(it) + '"' + (it.t === 'enemy' ? ' stroke-dasharray="9 7"' : '') + '/>';
				else if (isFinite(it.x) && isFinite(it.y)) out += '<circle cx="' + (it.x * 1000).toFixed(0) + '" cy="' + (it.y * 1000).toFixed(0) + '" r="9" fill="' + col(it) + '" stroke="#1a1d1e"/>';
			});
			return out ? '<svg viewBox="0 0 1000 1000" aria-hidden="true">' + out + '</svg>' : '';
		};
		// Where teams spawn. On a hill: measured zones for the team holding it (blue) and the team breaking it (red). Otherwise the starting spawns.
		var spawnHtml = function (m, mode, step) {
			var a = m.area, lab = function (x, y, cls, text) { return '<span class="bd-sp ' + cls + '" style="' + at({ x: Math.max(a[0] + 0.035, Math.min(a[2] - 0.035, x)), y: Math.max(a[1] + 0.03, Math.min(a[3] - 0.03, y)) }) + '">' + text + '</span>'; };
			if (mode !== 'hp') {
				var atk = mode === 'snd' && m.bomb && m.spawns.length === 2 ? (Math.hypot(m.spawns[0].x - m.bomb.x, m.spawns[0].y - m.bomb.y) <= Math.hypot(m.spawns[1].x - m.bomb.x, m.spawns[1].y - m.bomb.y) ? 0 : 1) : -1;
				return m.spawns.map(function (s, i) { return lab(s.x, s.y, i ? 'is-b' : 'is-a', atk < 0 ? 'Start' : (i === atk ? 'Attack' : 'Defend')); }).join('');
			}
			var z = m.zones && m.zones.hills[step.key], svg = '', tags = '';
			if (!z) return '';
			['own', 'enemy'].forEach(function (k) {
				var other = z[k === 'own' ? 'enemy' : 'own'];
				(z[k] ? z[k].z : []).forEach(function (q) {
					var twin = other && other.z.filter(function (t) { return t[0] === q[0] && t[1] === q[1]; })[0];
					if (twin && k === 'enemy') return;
					svg += '<circle class="' + (twin ? 'is-ab' : k === 'own' ? 'is-a' : 'is-b') + (z[k].n < 10 ? ' is-few' : '') + '" cx="' + (q[0] * 1000).toFixed(0) + '" cy="' + (q[1] * 1000).toFixed(0) + '" r="' + (q[2] * 1000).toFixed(0) + '"/>';
					tags += twin ? lab(q[0], q[1], 'is-ab', '<i class="is-a">' + q[3] + '%</i> <i class="is-b">' + twin[3] + '%</i>') : lab(q[0], q[1], k === 'own' ? 'is-a' : 'is-b', q[3] + '%');
				});
			});
			return '<svg class="bd-zones" viewBox="0 0 1000 1000" aria-hidden="true">' + svg + '</svg>' + tags;
		};
		// ---------- blocking spawns: cover enemy spawns with your players (or by tapping them) and see where they go next ----------
		// A player close to a zone makes it very unlikely, never impossible (used 0.2% of the time in pro games), so nothing
		// is ever called blocked and there is always a next spawn.
		var blocking = function () { return isTool('block') && st.mode === 'hp' && !!st.map.block; };
		var gap = function (p, z) { return Math.hypot(p.x - z.x, p.y - z.y); };
		var hillId = function (m, step) { return m.slug + step.key + st.side; };
		// Every spawn we know of for this hill. usual: seen for this team on this hill. rare: seen here, but for the other team
		// or with the hill empty. backup: only seen while another hill was live, or a starting spawn.
		var blockZones = function (m, step) {
			var col = st.side === 'enemy' ? 4 : 3, oth = col === 4 ? 3 : 4, sum = 0, out = [];
			(m.block.all[step.key] || []).forEach(function (z) { sum += z[col]; });
			(m.block.all[step.key] || []).forEach(function (z) {
				var usual = z[col] > 1 || (z[col] && z[col] / sum >= 0.07);
				out.push({ x: z[0], y: z[1], r: z[2], n: z[col], kind: usual ? 'usual' : 'rare', w: z[col] + 0.3 * z[5] + 0.1 * z[oth], seen: z[3] + z[4] + z[5] });
			});
			var more = [];
			Object.keys(m.block.all).forEach(function (k) { if (k !== step.key) m.block.all[k].forEach(function (z) { more.push({ x: z[0], y: z[1], r: z[2], n: z[3] + z[4] + z[5] }); }); });
			m.spawns.forEach(function (p) { more.push({ x: p.x, y: p.y, r: 0.05, n: 3 }); });
			more.sort(function (a, b) { return b.n - a.n; }).forEach(function (z) {
				if (z.n < 3 || out.some(function (o) { return gap(o, z) < 0.075; })) return;
				out.push({ x: z.x, y: z.y, r: z.r, n: 0, kind: 'backup', w: Math.min(0.25, 0.02 * z.n) });
			});
			out.forEach(function (z, i) { z.i = i; });
			out.sum = sum;
			return out;
		};
		var place = function (m, p) {
			var best = null, d = 0.17;
			m.block.places.forEach(function (c) { var g = Math.hypot(c[1] - p.x, c[2] - p.y); if (g < d) { d = g; best = c[0]; } });
			if (best) return (d < 0.09 ? 'at ' : 'near ') + best;
			var a = m.area, fx = (p.x - a[0]) / (a[2] - a[0]), fy = (p.y - a[1]) / (a[3] - a[1]), v = fy < 0.36 ? 'top' : fy > 0.64 ? 'bottom' : '', s = fx < 0.36 ? 'left' : fx > 0.64 ? 'right' : '';
			return 'at the ' + ((v + ' ' + s).trim() || 'middle') + ' of the map';
		};
		// The players start on the suggested spot for each role (worked out in tools/role-spots.js).
		var spots = function (m, step) {
			var id = hillId(m, step), sug = m.block.spots[step.key][st.side], a = m.area;
			if (st.at[id]) return st.at[id];
			var fit = function (p, dy) { return { x: Math.max(a[0] + 0.03, Math.min(a[2] - 0.03, p.x)), y: Math.max(a[1] + 0.03, Math.min(a[3] - 0.03, p.y - dy)) }; };
			return (st.at[id] = { ar: fit(sug.ar[0], 0), flex: fit(sug.flex[0], 0), entry: fit(sug.entry[0], 0), sub: fit(sug.sub[0], st.side === 'enemy' ? 0.055 : 0) });
		};
		// ---------- one role's spots: tap a player card on a Hardpoint map ----------
		var roleView = function () { return isTool('jobs') && st.mode === 'hp' && !!st.map.block && !!st.open; };
		var sideTabs = function () { return '<div class="seg" role="tablist" aria-label="Who has the hill">' + [['enemy', 'We hold it'], ['own', 'They hold it']].map(function (x) { return '<button type="button" role="tab" data-bk-side="' + x[0] + '" class="' + (st.side === x[0] ? 'is-on' : '') + '" aria-selected="' + (st.side === x[0]) + '">' + x[1] + '</button>'; }).join('') + '</div>'; };
		var roleMap = function (m, step) {
			var sug = m.block.spots[step.key][st.side], k = function (v) { return (v * 1000).toFixed(0); }, mine = sug[st.open], f = sug.from;
			return '<svg class="bd-zones" viewBox="0 0 1000 1000" aria-hidden="true"><circle class="is-b" cx="' + k(f.x) + '" cy="' + k(f.y) + '" r="' + k(Math.max(f.r || 0, 0.05)) + '"/><circle class="bk-ring is-me" cx="' + k(mine[0].x) + '" cy="' + k(mine[0].y) + '" r="' + k(m.block.range[0]) + '" style="--sp:' + esc(ROLE[st.open].color) + '"/></svg>' +
				D.roles.filter(function (r) { return r.key !== st.open && !(r.key === 'sub' && st.side === 'enemy'); }).map(function (r) { return '<span class="rs-mate" style="--role:' + esc(r.color) + ';' + at(sug[r.key][0]) + '">' + esc(r.short) + '</span>'; }).join('') +
				mine.map(function (p, i) { return '<span class="rs-pin' + (i ? ' is-alt' : '') + '" style="--role:' + esc(ROLE[st.open].color) + ';' + at(st.open === 'sub' && st.side === 'enemy' ? { x: p.x, y: p.y - 0.06 } : p) + '">' + (mine.length > 1 ? i + 1 : esc(ROLE[st.open].short)) + '</span>'; }).join('') +
				'<span class="bd-sp is-b" style="' + at({ x: Math.max(m.area[0] + 0.09, Math.min(m.area[2] - 0.09, f.x)), y: Math.max(m.area[1] + 0.03, Math.min(m.area[3] - 0.03, f.y)) }) + '">Enemy</span>';
		};
		var roleSpots = function (m, step, r) {
			var sug = m.block.spots[step.key][st.side], list = sug[r.key], named = list.some(function (p) { return p.pw; });
			return '<div class="rs">' + sideTabs() + '<h4>Where to play on hill ' + esc(step.key) + '</h4><ol>' + list.map(function (p, i) {
				return '<li><b style="--role:' + esc(r.color) + '">' + (list.length > 1 ? i + 1 : esc(r.short)) + '</b><p><strong>' + esc(p.s) + '</strong>' + (p.pw ? ' <em>Power position</em>' : '') + '<br>' + esc(p.why) + '</p></li>';
			}).join('') + '</ol>' + (sug.from.s ? '<p class="rs-from">With all four in place, expect the enemy ' + (/^near /.test(sug.from.s) ? '' : 'at ') + esc(sug.from.s) + '.</p>' : '') +
				'<button type="button" class="btn btn-sm" data-rs-all>Move all four on the map</button>' +
				'<p class="bk-src">Suggested from pro spawn data and callout positions. It cannot see walls or height, so check the sightlines in game.' + (named ? ' Power positions: <a href="' + esc(m.block.power.url) + '" target="_blank" rel="noopener nofollow">' + esc(m.block.power.label) + '</a>.' : '') + '</p></div>';
		};
		var readBlock = function (m, step) {
			var at4 = spots(m, step), R = m.block.range, rate = m.block.rate, zs = blockZones(m, step), cov = st.cover[hillId(m, step)] || {};
			// Chance of use against distance, as a line through the measured bands.
			var line = [[0, 0], [R[0] * 0.6, rate[0]], [(R[0] + R[1]) / 2, rate[1]], [(R[1] + R[2]) / 2, rate[2]], [R[2] * 1.25, rate[3]]];
			var use = function (d) { for (var i = 1; i < line.length; i++) if (d < line[i][0]) return line[i - 1][1] + (line[i][1] - line[i - 1][1]) * (d - line[i - 1][0]) / (line[i][0] - line[i - 1][0]); return rate[3]; };
			zs.forEach(function (z) {
				z.d = Math.min.apply(null, D.roles.map(function (r) { return gap(at4[r.key], z); }));
				z.tapped = !!cov[z.i];
				z.shut = z.tapped || z.d < R[0];
				z.score = z.w * use(z.d);
			});
			// Uncovered spawns first. If every one is covered, the one your players are farthest from.
			zs.rank = zs.slice().sort(function (a, b) { return (a.shut - b.shut) || (a.shut ? (a.tapped - b.tapped) || b.d - a.d : b.score - a.score); });
			return zs;
		};
		var blockPanel = function (m, step) {
			var tips = (m.block.tips[step.key] || []).concat(m.block.tips.all || [], m.block.general);
			return '<div class="bk">' + sideTabs() +
				'<div class="bk-out" data-bk-out aria-live="polite"></div><div class="bk-acts"><button type="button" class="btn btn-sm" data-bk-all>Cover all usual spawns</button><button type="button" class="btn btn-sm btn-ghost" data-bk-reset>Reset</button></div>' +
				'<p class="bk-hint">Your players start on our suggested spots. You can also tap a spawn to cover it. A covered spawn is unlikely, not impossible: pros still used one 0.2% of the time.</p>' +
				'<div class="bk-tips"><h4>What coaches and casters say</h4><ul>' + tips.map(function (t) { return '<li>' + esc(t) + '</li>'; }).join('') + '</ul></div>' +
				'<p class="bk-src">The order is our estimate from pro matches, not a guarantee. <a href="' + esc(m.zones.src.url) + '" target="_blank" rel="noopener nofollow">' + esc(m.zones.src.label) + '</a></p></div>';
		};
		var drawBlock = function (keepDots) {
			var m = st.map, step = stepsFor(m, 'hp')[st.step], at4 = spots(m, step), zs = readBlock(m, step), top = zs.rank.slice(0, 3), box = bd.querySelector('[data-bk-map]'), squad = readSquad();
			if (!keepDots) box.innerHTML = '<svg class="bd-zones" viewBox="0 0 1000 1000" aria-hidden="true"></svg><div data-bk-tags></div>' + D.roles.map(function (r) {
				var n = playersFor(squad, r.key).map(function (p) { return p.n; }).join(' & ');
				return '<button type="button" class="bk-dot" data-bk-dot="' + esc(r.key) + '" style="--role:' + esc(r.color) + '" aria-label="' + esc((n ? n + ', ' : '') + r.name + '. Drag, or use the arrow keys.') + '">' + esc(r.short) + '</button>';
			}).join('');
			D.roles.forEach(function (r) { var e = box.querySelector('[data-bk-dot="' + r.key + '"]'), p = at4[r.key]; e.style.left = (p.x * 100).toFixed(2) + '%'; e.style.top = (p.y * 100).toFixed(2) + '%'; });
			var k = function (v) { return (v * 1000).toFixed(0); };
			// Backups only appear once they are in the next three, or once tapped.
			var shown = zs.filter(function (z) { return z.kind !== 'backup' || z.tapped || top.indexOf(z) >= 0; });
			box.querySelector('svg').innerHTML = D.roles.map(function (r) { var p = at4[r.key]; return '<circle class="bk-ring" cx="' + k(p.x) + '" cy="' + k(p.y) + '" r="' + k(m.block.range[0]) + '" style="--sp:' + esc(r.color) + '"/>'; }).join('') +
				shown.map(function (z) { var i = top.indexOf(z); return '<circle data-bk-zone="' + z.i + '" class="' + (z.shut ? 'is-shut' : 'is-b') + (i === 0 ? ' is-top' : i < 0 ? ' is-low' : '') + '" cx="' + k(z.x) + '" cy="' + k(z.y) + '" r="' + k(Math.max(z.r, 0.04)) + '"/>'; }).join('');
			box.querySelector('[data-bk-tags]').innerHTML = top.map(function (z, i) { return '<span class="bd-sp ' + (z.shut ? 'is-shut' : 'is-b') + '" style="' + at({ x: Math.max(m.area[0] + 0.05, Math.min(m.area[2] - 0.05, z.x)), y: Math.max(m.area[1] + 0.03, Math.min(m.area[3] - 0.03, z.y)) }) + '">' + ['1st', '2nd', '3rd'][i] + '</span>'; }).join('');
			settle('.bk-dot');
			var usual = zs.filter(function (z) { return z.kind === 'usual'; }), left = usual.filter(function (z) { return !z.shut; }).length;
			var why = function (z) { return z.shut ? 'covered, last resort' : z.kind === 'usual' ? Math.round(z.n / zs.sum * 100) + '% of their spawns here' : z.kind === 'rare' ? 'rare on this hill' : 'backup, used on other hills'; };
			var row = function (z, i) { return '<li><button type="button" data-bk-zone="' + z.i + '" aria-pressed="' + z.tapped + '"><b>' + (i + 1) + '</b><span>' + esc(cap(place(m, z).replace(/^at /, ''))) + '</span><em>' + why(z) + '</em></button></li>'; };
			bd.querySelector('[data-bk-out]').innerHTML = '<p>' + (left ? 'Expect them here, in this order:' : '<b>Every usual spawn is covered.</b> They go here next:') + '</p><ol>' + top.map(row).join('') + '</ol>' +
				(zs.sum < 10 ? '<p class="muted">Only ' + zs.sum + ' respawns on record for this one, so a rough guide.</p>' : '');
		};
		var moveDot = function (key, x, y) {
			var m = st.map, a = m.area, p = spots(m, stepsFor(m, 'hp')[st.step])[key];
			p.x = Math.max(a[0] + 0.02, Math.min(a[2] - 0.02, x)); p.y = Math.max(a[1] + 0.02, Math.min(a[3] - 0.02, y));
			drawBlock(true);
		};
		bd.addEventListener('pointerdown', function (e) {
			var d = blocking() && e.target.closest('[data-bk-dot]');
			if (!d) return;
			d.setPointerCapture(e.pointerId);
			var box = bd.querySelector('.bd-plane').getBoundingClientRect(), r = d.getBoundingClientRect(), ox = e.clientX - (r.left + r.width / 2), oy = e.clientY - (r.top + r.height / 2);
			var move = function (ev) { moveDot(d.getAttribute('data-bk-dot'), (ev.clientX - ox - box.left) / box.width, (ev.clientY - oy - box.top) / box.height); };
			var up = function () { d.removeEventListener('pointermove', move); d.removeEventListener('pointerup', up); d.removeEventListener('pointercancel', up); };
			d.addEventListener('pointermove', move); d.addEventListener('pointerup', up); d.addEventListener('pointercancel', up);
		});
		bd.addEventListener('keydown', function (e) {
			var d = blocking() && e.target.closest('[data-bk-dot]'), v = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[e.key];
			if (!d || !v) return;
			e.preventDefault();
			var key = d.getAttribute('data-bk-dot'), p = spots(st.map, stepsFor(st.map, 'hp')[st.step])[key];
			moveDot(key, p.x + v[0] * 0.02, p.y + v[1] * 0.02);
		});
		// ---------- Spawns: the same numbers as the circles, as a list ----------
		var cap = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); };
		// Two circles by the same callout are one line in the list, added together.
		var byPlace = function (m, zs) { var out = []; zs.forEach(function (q) { var t = cap(place(m, { x: q[0], y: q[1] }).replace(/^at /, '')), o = out.filter(function (x) { return x.t === t; })[0]; if (o) { o.n++; o.v += q[3]; } else out.push({ t: t, n: 1, v: q[3] }); }); return out.sort(function (a, b) { return b.v - a.v; }); };
		var spawnPanel = function (m, step) {
			var z = m.zones.hills[step.key] || {}, part = function (k, cls, head) {
				var d = z[k];
				return '<h4 class="' + cls + '">' + head + '</h4>' + (d ? '<ol class="sp-list">' + byPlace(m, d.z).map(function (q) { return '<li class="' + cls + '"><span>' + esc(q.t + (q.n > 1 ? ', ' + q.n + ' spots' : '')) + '</span><b>' + q.v + '%</b></li>'; }).join('') + '</ol>' + (d.n < 10 ? '<p class="muted">Only ' + d.n + ' respawns on record, so a rough guide.</p>' : '') : '<p class="muted">Too few respawns on record to say.</p>');
			};
			return part('own', 'is-a', 'If you hold the hill, you come back here') + part('enemy', 'is-b', 'If you are breaking it, you come back here') +
				'<p class="muted">How often teams came back there while this hill was live: ' + m.zones.respawns + ' respawns in ' + m.zones.matches + ' pro match' + (m.zones.matches === 1 ? '' : 'es') + '. White circles are used by both teams. Spawns move when players push up. <a href="' + esc(m.zones.src.url) + '" target="_blank" rel="noopener nofollow">' + esc(m.zones.src.label) + '</a></p>';
		};
		// ---------- Rotate: where each role goes for the next hill, and when. No route is drawn: we have no checked wall data. ----------
		var rotateMap = function (m, step) {
			var ro = m.block.rotate, e = ro.hills[step.key][st.from], s0 = ro.sides[st.from];
			return '<span class="bd-sp ' + (st.from === 'a' ? 'is-a' : 'is-o') + '" style="' + at({ x: Math.max(m.area[0] + 0.09, Math.min(m.area[2] - 0.09, s0.at[0])), y: Math.max(m.area[1] + 0.03, Math.min(m.area[3] - 0.03, s0.at[1])) }) + '">You spawn</span>' +
				D.roles.map(function (r) { var p = e[r.key].at; return '<span class="rs-pin" style="--role:' + esc(r.color) + ';' + at({ x: p[0], y: p[1] - (r.key === 'sub' ? 0.06 : 0) }) + '">' + esc(r.short) + '</span>'; }).join('');
		};
		var rotatePanel = function (m, step, squad) {
			var ro = m.block.rotate, e = ro.hills[step.key][st.from], order = D.roles.slice().sort(function (a, b) { return ro.leave[b.key] - ro.leave[a.key]; });
			return '<h4>Where is your team spawning?</h4><div class="seg ro-sides" role="group" aria-label="Your spawn side">' + ['a', 'b'].map(function (k) { return '<button type="button" data-ro-side="' + k + '" class="' + (st.from === k ? 'is-on' : '') + '" aria-pressed="' + (st.from === k) + '">' + esc(ro.sides[k].name) + '</button>'; }).join('') + '</div>' +
				'<ol class="ro-list">' + order.map(function (r) { var x = e[r.key], ps = playersFor(squad, r.key); return '<li style="--role:' + esc(r.color) + '"><time>' + ro.leave[r.key] + 's<small>left</small></time><p><b>' + esc(ps.length ? ps.map(function (p) { return p.n; }).join(' & ') : r.name) + '</b> to <strong>' + esc(x.to) + '</strong><br><span class="muted">' + esc(x.why) + (x.alt ? ' Backup: ' + esc(x.alt) + '.' : '') + '</span></p></li>'; }).join('') + '</ol>' +
				'<p class="muted">Suggested from pro spawn data. The leave times are a starting point and it cannot see walls, so try it in a private match. Want it your way? <a href="' + esc(planUrl(false)) + '">Draw it</a>.</p>';
		};
		var list = function (xs) { return '<ul class="nt">' + xs.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>'; };
		var notesPanel = function (m, mode, rules) {
			var coach = (D.coaching[mode] || []).slice(0, 4);
			return (m.tips.length ? '<h4>On ' + esc(m.name) + '</h4>' + list(m.tips.slice(0, 4)) : '') + (rules.rules ? '<h4>How ' + esc(D.modes[mode]) + ' works</h4><p class="muted">' + esc(rules.rules) + '</p>' : '') + (coach.length ? '<h4>Team rules</h4>' + list(coach) : '') +
				(m.names.length ? '<h4>Every callout</h4><p class="muted">' + esc(m.names.join(', ')) + '</p>' : '') + '<p class="muted">Call something by another name? Change it on the <a href="' + esc(planUrl(false)) + '">Draw</a> page.' + (m.src ? ' <a href="' + esc(m.src.url) + '" target="_blank" rel="noopener nofollow">' + esc(m.src.label) + '</a>' : '') + '</p>';
		};
		var sitesPanel = function (m) {
			return '<p>Attackers plant at A or B. Defenders spawn closer to the sites. Teams swap sides every round.</p>' + (m.photos.length ? '<button type="button" class="btn btn-primary" data-photos="' + esc(JSON.stringify(m.photos)) + '" data-title="' + esc(m.name) + '">See photos of A and B</button><p class="muted">Official pictures from callofduty.com.</p>' : '<p class="muted">No photos of these sites yet.</p>');
		};
		var jobsPanel = function (m, mode, step, squad, rules) {
			return '<div class="bd-roles">' + D.roles.map(function (r) {
				var ps = playersFor(squad, r.key), jobs = (rules.jobs || []).filter(function (j) { return j.who.indexOf(r.key) >= 0; }), pre = r.presets && r.presets[mode], b = r.cls && r.cls.builds[0], on = st.open === r.key;
				var cls = pre ? 'Class ' + pre.pick.n + ', ' + pre.pick.weapon : (b ? b.weapon : '');
				var link = function (id, text) { return '<a href="' + root + 'ranked-loadouts/#' + esc(id) + '">' + esc(text.replace(/ \u00b7 /g, ', ')) + '</a>'; };
				return '<div class="bd-role' + (on ? ' is-open' : '') + '" style="--role:' + esc(r.color) + '"><button type="button" data-bd-role="' + esc(r.key) + '" aria-expanded="' + on + '"><span class="bd-who"><i></i><b>' + (ps.length ? esc(ps.map(function (p) { return p.n; }).join(' & ')) : esc(r.name)) + '</b>' + (ps.length ? '<em>' + esc(r.name) + '</em>' : '') + '</span>' +
					'<span class="bd-job">' + esc(jobs[0] ? jobs[0].job : r.tag) + '</span><span class="bd-cls">' + esc(cls) + '</span></button>' +
					(on ? '<div class="bd-det">' + (roleView() ? roleSpots(m, step, r) + '<h4>The job</h4>' : '') + '<ul>' + (jobs.length ? jobs.map(function (j) { return '<li><b>' + esc(j.job) + '.</b> ' + esc(j.what) + '</li>'; }).join('') : '<li>' + esc((r.jobs[mode] || [])[0] || r.summary) + '</li>') + '</ul><p>' +
						(pre ? link(pre.pick.id, 'Class ' + pre.pick.n + ', ' + pre.pick.label) + link(pre.alt.id, 'Or class ' + pre.alt.n + ', ' + pre.alt.label) : '') + (b ? link(b.id, (pre ? 'CMG: ' : '') + b.weapon + ', ' + b.label) : '') +
						'<a href="' + root + 'roles/#role-' + esc(r.key) + '">How to play ' + esc(r.name) + '</a></p></div>' : '') + '</div>';
			}).join('') + '</div>' + (mode === 'hj' ? '<p class="muted"><a href="https://spawnread.com/maps/' + esc(m.slug) + '/" target="_blank" rel="noopener nofollow">Hijack respawns on Spawn Read</a></p>' : '') + '<button type="button" class="btn btn-sm" data-open-squad>' + (named(squad).length ? 'Change player names' : 'Add your players\u2019 names') + '</button>';
		};
		// One line on what the open tool shows and what to do with it.
		var HELP = {
			jobs: function (m, mode) { return mode === 'hp' && m.block ? 'Tap a player to see where to stand.' : 'Tap a player to see the full job.'; }, spawns: function () { return 'Blue is where the team on the hill comes back. Red is the team breaking it.'; },
			block: function () { return 'Drag your four players and watch where the enemy goes next.'; }, rotate: function () { return 'The pins are where each player should be when the next hill opens.'; }, sites: function () { return 'A and B on the map, with photos.'; }, notes: function () { return 'The names on the map are what players call each spot.'; },
		};
		renderBoard = function () {
			var m = st.map;
			if (m.modes.indexOf(st.mode) < 0) st.mode = m.modes[0];
			if (!tools().some(function (t) { return t.k === st.tool && t.k !== 'draw'; })) st.tool = 'jobs';
			var mode = st.mode, steps = stepsFor(m, mode), squad = readSquad(), rules = D.rules[mode] || {}, tool = st.tool;
			if (st.step >= steps.length) st.step = 0;
			var step = steps[st.step], next = steps[(st.step + 1) % steps.length], plan = ls('mw4hub:' + m.slug + ':' + mode, []);
			plan = Array.isArray(plan) ? plan : [];
			// The map's name is the map picker.
			var h = '<div class="ws-head"><h2 class="mappick"><select data-bd-map aria-label="Map">' + D.maps.map(function (x) { return '<option value="' + esc(x.slug) + '"' + (x === m ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></h2>' +
				'<div class="seg bd-modes" role="tablist" aria-label="Mode">' + m.modes.map(function (k) { return '<button type="button" role="tab" data-bd-mode="' + k + '" class="' + (k === mode ? 'is-on' : '') + '" aria-selected="' + (k === mode) + '">' + esc(D.modes[k]) + '</button>'; }).join('') + '</div><button type="button" class="btn btn-sm ws-share" data-bd-share>Copy link</button></div>';
			h += '<nav class="ws-tools" aria-label="Map tools" style="--n:' + tools().length + '">' + tools().map(function (t) {
				var inner = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + t.icon + '</svg><b>' + esc(t.k === 'draw' && plan.length ? 'Your plan' : t.name) + '</b><span>' + esc(t.k === 'draw' && plan.length ? 'Edit it, or send it to your team' : t.text) + '</span>';
				return t.k === 'draw' ? '<a href="' + esc(planUrl(false)) + '" data-bd-draw>' + inner + '</a>' : '<button type="button" data-bd-tool="' + t.k + '" class="' + (t.k === tool ? 'is-on' : '') + '" aria-pressed="' + (t.k === tool) + '">' + inner + '</button>';
			}).join('') + '</nav>';
			h += '<div class="bd-main tool-' + tool + (blocking() ? ' is-block' : roleView() ? ' is-block is-role' : '') + '"><div class="bd-stage"><div class="bd-plane" style="' + plane(m.area) + '"><img src="' + root + esc(m.img) + '" alt="' + esc(m.name + ' map, ' + D.modes[mode]) + '" width="900" height="900" decoding="async">' +
				(blocking() ? '<div data-bk-map></div>' : roleView() ? roleMap(m, step) : tool === 'rotate' ? rotateMap(m, step) : tool === 'spawns' || mode !== 'hp' && tool !== 'notes' ? spawnHtml(m, mode, step) : '') + (tool === 'jobs' && !roleView() ? planSvg(plan, step) : '') +
				(tool === 'notes' ? m.calls.map(function (c) { return '<span class="bd-call' + (c[3] ? ' is-small' : '') + '" style="' + at({ x: c[1], y: c[2] }) + '">' + esc(c[0]) + '</span>'; }).join('') : '') +
				(mode === 'snd' && m.bomb ? '<span class="bd-dot" style="' + at(m.bomb) + '" title="Bomb spawn"></span>' : '') +
				(mode === 'hj' ? m.comms.map(function (c, i) { return '<span class="bd-cs" style="' + at(c) + ';--c:' + (i ? '#ff6b4a' : '#4fc3f7') + '" title="Comm Station">CS</span>'; }).join('') : '') +
				steps.map(function (s, i) { return '<button type="button" class="bd-mk' + (i === st.step ? ' is-on' : '') + (tool === 'rotate' && s === next ? ' is-next' : '') + '" data-bd-step="' + i + '" style="' + at(s) + '" aria-label="' + esc(s.title) + '"><b>' + esc(s.short) + '</b>' + (mode === 'hp' ? '<span>' + esc(s.name) + '</span>' : '') + '</button>'; }).join('') +
				'</div></div>' + (steps.length > 1 ? '<div class="bd-steps" style="--n:' + steps.length + '" role="group" aria-label="' + (mode === 'hp' ? 'Hills in order' : mode === 'snd' ? 'Bomb sites' : 'Spike spots in order') + '">' + steps.map(function (s, i) { return '<button type="button" data-bd-step="' + i + '" class="' + (i === st.step ? 'is-on' : '') + '" aria-pressed="' + (i === st.step) + '"><b>' + esc(s.tag) + '</b>' + (s.name ? '<span>' + esc(s.name) + '</span>' : '') + '</button>'; }).join('') + '</div>' : '') + '</div>';
			// The sign: where you are and what comes next.
			h += '<aside class="bd-side"><div class="sign bd-now"><h3>' + esc(step.title) + '</h3>' + (steps.length > 1 && mode !== 'snd' ? '<p>' + (tool === 'rotate' ? 'Going to' : 'Then') + ' <b>' + esc(next.tag + (next.name ? ' ' + next.name : '')) + '</b></p>' : '<p>' + esc(step.sub) + '</p>') + '</div><p class="ws-help">' + esc(HELP[tool](m, mode)) + '</p>' +
				(tool === 'block' ? blockPanel(m, step) : tool === 'spawns' ? spawnPanel(m, step) : tool === 'rotate' ? rotatePanel(m, step, squad) : tool === 'notes' ? notesPanel(m, mode, rules) : tool === 'sites' ? sitesPanel(m) : jobsPanel(m, mode, step, squad, rules)) + '</aside>';
			var f = document.activeElement, sel = null;
			if (f && bd.contains(f)) ['data-bd-step', 'data-bd-mode', 'data-bd-map', 'data-bd-role', 'data-bd-tool', 'data-bk-side', 'data-ro-side', 'data-open-squad'].forEach(function (k) { if (f.hasAttribute(k)) sel = (f.classList.contains('bd-mk') ? '.bd-mk' : (k === 'data-bd-step' ? '.bd-steps ' : '')) + '[' + k + (f.getAttribute(k) ? '="' + f.getAttribute(k) + '"' : '') + ']'; });
			bd.innerHTML = h;
			if (blocking()) drawBlock(); else settle(roleView() || tool === 'rotate' ? '.rs-pin, .rs-mate' : ''); if (tool === 'notes') thin();
			if (sel) { var again = bd.querySelector(sel); if (again) again.focus({ preventScroll: true }); }
		};
		// Callouts that would sit on top of each other: the main names stay, the smaller ones give way.
		var thin = function () {
			var taken = Array.prototype.map.call(bd.querySelectorAll('.bd-mk, .bd-cs'), function (e) { return e.getBoundingClientRect(); }), f = bd.querySelector('.bd-stage').getBoundingClientRect();
			Array.prototype.slice.call(bd.querySelectorAll('.bd-call')).sort(function (a, b) { return a.classList.contains('is-small') - b.classList.contains('is-small'); }).forEach(function (e) { var r = e.getBoundingClientRect(); if (r.left < f.left || r.right > f.right || r.top < f.top || r.bottom > f.bottom || taken.some(function (t) { return r.left < t.right + 2 && r.right > t.left - 2 && r.top < t.bottom + 2 && r.bottom > t.top - 2; })) e.remove(); else taken.push(r); });
		};
		// Spawn labels step up or down to stay clear of the hill markers and each other.
		var settle = function (also) {
			var f = bd.querySelector('.bd-stage').getBoundingClientRect(), taken = Array.prototype.map.call(bd.querySelectorAll((blocking() || roleView() ? '.bd-mk.is-on' : '.bd-mk, .bd-cs, .bd-dot') + (also ? ', ' + also : '')), function (e) { return e.getBoundingClientRect(); });
			Array.prototype.forEach.call(bd.querySelectorAll('.bd-sp'), function (e) {
				var r = e.getBoundingClientRect(), best = 0;
				var free = function (d) { return r.top + d >= f.top && r.bottom + d <= f.bottom && !taken.some(function (t) { return r.left < t.right + 1 && r.right > t.left - 1 && r.top + d < t.bottom + 1 && r.bottom + d > t.top - 1; }); };
				for (var d = 0; d <= 60; d += 4) { if (free(d)) { best = d; break; } if (free(-d)) { best = -d; break; } }
				if (best) e.style.marginTop = best + 'px';
				taken.push({ left: r.left, right: r.right, top: r.top + best, bottom: r.bottom + best });
			});
		};
		var keep = function () {
			lsSet(MATCH_KEY, { map: st.map.slug, mode: st.mode, t: Date.now() });
			try { history.replaceState(null, '', '?map=' + encodeURIComponent(st.map.slug) + '&mode=' + st.mode + (st.tool === 'jobs' ? '' : '&show=' + st.tool)); } catch (e) { /* ignore */ }
		};
		bd.addEventListener('click', function (e) {
			var b = e.target.closest('button');
			if (blocking()) {
				var zn = e.target.closest('[data-bk-zone]'), cid = hillId(st.map, stepsFor(st.map, 'hp')[st.step]), cv = st.cover[cid] || (st.cover[cid] = {});
				if (zn) { var zi = zn.getAttribute('data-bk-zone'); if (cv[zi]) delete cv[zi]; else cv[zi] = 1; drawBlock(true); return; }
				if (b && b.hasAttribute('data-bk-all')) { blockZones(st.map, stepsFor(st.map, 'hp')[st.step]).forEach(function (z) { if (z.kind === 'usual') cv[z.i] = 1; }); drawBlock(true); return; }
				if (!b && !e.target.closest('summary, a')) return;
				if (b && b.hasAttribute('data-bk-dot')) return;
			}
			if (b && b.hasAttribute('data-rs-all')) { st.tool = 'block'; renderBoard(); keep(); return; }
			if (b && b.hasAttribute('data-bd-tool')) { st.tool = b.getAttribute('data-bd-tool'); renderBoard(); keep(); return; }
			if (b && b.hasAttribute('data-ro-side')) { st.from = b.getAttribute('data-ro-side'); renderBoard(); return; }
			if (b && b.hasAttribute('data-bd-share')) { copy(location.href, 'Link copied'); return; }
			if (b && b.hasAttribute('data-photos')) return;
			if (b && b.hasAttribute('data-bk-side')) { st.side = b.getAttribute('data-bk-side'); renderBoard(); return; }
			if (b && b.hasAttribute('data-bk-reset')) { delete st.at[cid]; delete st.cover[cid]; drawBlock(); return; }
			if (!b) return;
			if (b.hasAttribute('data-bd-role')) { var rk = b.getAttribute('data-bd-role'); st.open = st.open === rk ? '' : rk; renderBoard(); return; }
			if (b.hasAttribute('data-bd-step')) st.step = +b.getAttribute('data-bd-step');
			else if (b.hasAttribute('data-bd-mode')) { st.mode = b.getAttribute('data-bd-mode'); st.step = 0; } else return;
			renderBoard(); keep();
		});
		bd.addEventListener('change', function (e) { if (!e.target.hasAttribute('data-bd-map')) return; st.map = findMap(e.target.value) || st.map; st.step = 0; renderBoard(); keep(); });
		renderBoard();
		if (q.get('map') || q.get('show')) keep();
	}
	if (sq) fromLink();
})();
