/* MW4 Hub - the Match page: map board and squad editor. Player names are kept in this browser (localStorage) and travel only inside a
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
	function squadLink(s) { var u = new URL(location.href); u.search = ''; u.hash = 's=' + b64e(JSON.stringify(cleanSquad(s))); return u.toString(); }
	function sharedSquad() {
		var m = /^#s=([A-Za-z0-9_-]+)$/.exec(location.hash);
		if (!m) return null;
		try { var s = cleanSquad(JSON.parse(b64d(m[1]))); return named(s).length ? s : null; } catch (e) { return null; }
	}
	// ---------- the squad editor: a window on the Match page ----------
	var bd = document.querySelector('[data-board]'), dlg = document.querySelector('[data-squad-dialog]'), sq = document.querySelector('[data-squad]'), renderBoard = function () {};
	if (dlg && sq) {
		var squad = readSquad(), incoming = null;
		var fillRows = function () { if (!squad.players.length) squad.players = D.roles.map(function (r) { return { n: '', r: r.key }; }); };
		var changed = function () { saveSquad(squad); renderBoard(); var b = sq.querySelector('[data-sq-share]'); if (b) b.disabled = !named(squad).length; };
		var renderSquad = function () {
			var h = '';
			if (incoming) h += '<div class="sq-incoming"><p><b>This link carries a squad:</b> ' + esc(named(incoming).map(function (p) { return p.n + ' (' + ROLE[p.r].name + ')'; }).join(', ')) + '. You already have one saved on this device.</p><button type="button" class="btn btn-sm btn-primary" data-sq-use>Use the squad from the link</button></div>';
			h += '<div class="sq-rows">' + squad.players.map(function (p, i) {
				return '<div class="sq-row" style="--role:' + esc(ROLE[p.r].color) + '"><span class="sq-dot"></span><input type="text" maxlength="24" data-sq-n="' + i + '" value="' + esc(p.n) + '" placeholder="Player ' + (i + 1) + '" aria-label="Player ' + (i + 1) + ' name">' +
					'<select data-sq-r="' + i + '" aria-label="Player ' + (i + 1) + ' role">' + D.roles.map(function (r) { return '<option value="' + esc(r.key) + '"' + (r.key === p.r ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('') + '</select>' +
					'<button type="button" class="btn btn-sm btn-ghost" data-sq-del="' + i + '" aria-label="Remove player ' + (i + 1) + '" title="Remove">\u2715</button></div>';
			}).join('') + '</div><label class="sq-team"><span>Team name (optional)</span><input type="text" maxlength="40" data-sq-name value="' + esc(squad.name) + '"></label>' +
				'<div class="sq-actions"><button type="button" class="btn btn-primary" data-sq-share' + (named(squad).length ? '' : ' disabled') + '>Copy squad link</button>' + (squad.players.length < MAX_PLAYERS ? '<button type="button" class="btn" data-sq-add>Add a player</button>' : '') + '</div>' +
				'<p class="muted sq-hint">Names are saved on this device only. Send the squad link so your players see the same line-up.</p>';
			sq.innerHTML = h;
		};
		var openSquad = function () { squad = readSquad(); fillRows(); renderSquad(); if (!dlg.open) dlg.showModal(); };
		var fromLink = function () {
			var s = sharedSquad();
			if (s) {
				history.replaceState(null, '', location.pathname + location.search);
				if (!named(readSquad()).length) { squad = s; saveSquad(s); renderBoard(); toast('Squad saved to this device'); } else { incoming = s; openSquad(); }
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
		dlg.addEventListener('click', function (e) {
			var b = e.target.closest('button');
			if (e.target === dlg) { dlg.close(); return; }
			if (!b) return;
			if (b.hasAttribute('data-dlg-close')) dlg.close();
			else if (b.hasAttribute('data-sq-add')) { squad.players.push({ n: '', r: D.roles[squad.players.length % D.roles.length].key }); changed(); renderSquad(); var ins = sq.querySelectorAll('[data-sq-n]'); ins[ins.length - 1].focus(); }
			else if (b.hasAttribute('data-sq-del')) { squad.players.splice(+b.getAttribute('data-sq-del'), 1); changed(); renderSquad(); }
			else if (b.hasAttribute('data-sq-share')) copy(squadLink(squad), 'Squad link copied');
			else if (b.hasAttribute('data-sq-use')) { squad = incoming; incoming = null; changed(); renderSquad(); toast('Squad saved to this device'); }
		});
		dlg.addEventListener('close', function () { incoming = null; });
		document.addEventListener('click', function (e) { if (e.target.closest('[data-open-squad]')) openSquad(); });
		window.addEventListener('hashchange', fromLink);
	}

	// ---------- the map board: the Match page ----------
	if (bd) {
		var root = './';
		var q = new URLSearchParams(location.search), savedM = ls(MATCH_KEY, {}) || {}, lastU = ls('mw4hub:last', {}) || {};
		var findMap = function (slug) { return D.maps.filter(function (m) { return m.slug === slug; })[0]; };
		// Whatever was open most recently, on the board or in the planner.
		var recent = (lastU.t || 0) > (savedM.t || 0) ? { map: lastU.slug, mode: lastU.mode } : savedM;
		var st = { map: findMap(q.get('map')) || findMap(recent.map) || findMap('lotus') || D.maps[0], mode: q.get('mode') || recent.mode || 'hp', step: 0, open: '', block: false, side: 'enemy', at: {}, cover: {} };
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
			var col = function (it) { return it.t === 'enemy' ? '#ff5a5a' : (ROLE[it.r] ? ROLE[it.r].color : '#ffc857'); }, out = '';
			items.forEach(function (it) {
				if (!it || (it.st && step && it.st !== step.key)) return;
				if ((it.t === 'route' || it.t === 'enemy') && Array.isArray(it.p) && it.p.length > 1) out += '<polyline points="' + it.p.map(function (p) { return (+p[0] * 1000).toFixed(0) + ',' + (+p[1] * 1000).toFixed(0); }).join(' ') + '" stroke="' + col(it) + '"' + (it.t === 'enemy' ? ' stroke-dasharray="9 7"' : '') + '/>';
				else if (isFinite(it.x) && isFinite(it.y)) out += '<circle cx="' + (it.x * 1000).toFixed(0) + '" cy="' + (it.y * 1000).toFixed(0) + '" r="9" fill="' + col(it) + '" stroke="#0e131a"/>';
			});
			return out ? '<svg viewBox="0 0 1000 1000" aria-hidden="true">' + out + '</svg>' : '';
		};
		// Where teams spawn. On a hill: measured zones for the team holding it (blue) and the team breaking it (red). Otherwise the starting spawns.
		var LAYERS = 'mw4hub:layers', spawnsOn = function () { return (ls(LAYERS, {}) || {}).spawns !== false; };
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
		var blocking = function () { return st.block && st.mode === 'hp' && !!st.map.block; };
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
		var roleView = function () { return !st.block && st.mode === 'hp' && !!st.map.block && !!st.open; };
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
				'<p class="bk-hint">Your players start on our suggested spots. Drag them, or tap a spawn to cover it. A covered spawn is unlikely, not impossible: pros still used one 0.2% of the time.</p>' +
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
			var usual = zs.filter(function (z) { return z.kind === 'usual'; }), left = usual.filter(function (z) { return !z.shut; }).length, cap = function (t) { return t.charAt(0).toUpperCase() + t.slice(1); };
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
		renderBoard = function () {
			var m = st.map;
			if (m.modes.indexOf(st.mode) < 0) st.mode = m.modes[0];
			var mode = st.mode, steps = stepsFor(m, mode), squad = readSquad(), has = named(squad).length > 0, rules = D.rules[mode] || {};
			if (st.step >= steps.length) st.step = 0;
			var step = steps[st.step], plan = ls('mw4hub:' + m.slug + ':' + mode, []);
			plan = Array.isArray(plan) ? plan : [];
			// The map's name is the map picker.
			var h = '<div class="bd-main' + (blocking() ? ' is-block' : roleView() ? ' is-block is-role' : '') + '"><div class="bd-top"><h2 class="mappick"><select data-bd-map aria-label="Map">' + D.maps.map(function (x) { return '<option value="' + esc(x.slug) + '"' + (x === m ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></h2>' +
				'<div class="seg bd-modes" role="tablist" aria-label="Mode">' + m.modes.map(function (k) { return '<button type="button" role="tab" data-bd-mode="' + k + '" class="' + (k === mode ? 'is-on' : '') + '" aria-selected="' + (k === mode) + '">' + esc(D.modes[k]) + '</button>'; }).join('') + '</div>' +
				'<div class="bd-tools"><button type="button" class="btn bd-spbtn" data-bd-spawns aria-pressed="' + (spawnsOn() && !blocking() && !roleView()) + '">Spawns</button><button type="button" class="btn" data-open-squad>Squad</button></div></div>';
			h += '<div class="bd-stage"><div class="bd-plane" style="' + plane(m.area) + '"><img src="' + root + esc(m.img) + '" alt="' + esc(m.name + ' map, ' + D.modes[mode]) + '" width="900" height="900" decoding="async">' + (blocking() ? '' : roleView() ? roleMap(m, step) : spawnsOn() ? spawnHtml(m, mode, step) : '') + (blocking() ? '<div data-bk-map></div>' : planSvg(plan, step)) +
				(mode === 'snd' && m.bomb ? '<span class="bd-dot" style="' + at(m.bomb) + '" title="Bomb spawn"></span>' : '') +
				(mode === 'hj' ? m.comms.map(function (c, i) { return '<span class="bd-cs" style="' + at(c) + ';--c:' + (i ? '#ff6b4a' : '#4fc3f7') + '" title="Comm Station">CS</span>'; }).join('') : '') +
				steps.map(function (s, i) { return '<button type="button" class="bd-mk' + (i === st.step ? ' is-on' : '') + '" data-bd-step="' + i + '" style="' + at(s) + '" aria-label="' + esc(s.title) + '"><b>' + esc(s.short) + '</b>' + (mode === 'hp' ? '<span>' + esc(s.name) + '</span>' : '') + '</button>'; }).join('') +
				'</div></div>';
			h += '<div class="bd-steps" style="--n:' + steps.length + '" role="group" aria-label="Steps">' + steps.map(function (s, i) { return '<button type="button" data-bd-step="' + i + '" class="' + (i === st.step ? 'is-on' : '') + '" aria-pressed="' + (i === st.step) + '"><b>' + esc(s.tag) + '</b>' + (s.name ? '<span>' + esc(s.name) + '</span>' : '') + '</button>'; }).join('') + '</div></div>';
			h += '<aside class="bd-side"><div class="bd-now' + (mode === 'hp' && m.block ? ' has-block' : '') + '"><h3>' + esc(step.title) + '</h3><p>' + esc(step.sub) + '</p>' + (blocking() ? '<p class="bd-key"><span class="is-b">Open</span><span class="is-shut">Covered, unlikely</span></p>' : roleView() ? '<p class="bd-key"><span style="--sp:' + esc(ROLE[st.open].color) + '">' + esc(ROLE[st.open].name) + '</span><span class="is-b">Enemy spawn</span></p>' : mode === 'hp' && spawnsOn() && m.zones ? '<p class="bd-key">Spawns: <span class="is-a">Holding</span><span class="is-b">Breaking</span></p>' : '') + (mode === 'hj' && spawnsOn() ? '<p class="bd-key"><span class="bd-plain">Starting spawns shown. <a href="https://spawnread.com/maps/' + esc(m.slug) + '/" target="_blank" rel="noopener nofollow">Respawns on Spawn Read</a></span></p>' : '') + (mode === 'hp' && m.block ? '<button type="button" class="btn bd-blockbtn' + (st.block ? ' btn-primary' : '') + '" data-bd-block aria-pressed="' + st.block + '">' + (st.block ? 'Done' : 'Block spawns') + '</button>' : '') + '</div>' + (blocking() ? blockPanel(m, step) : '<div class="bd-roles">' + D.roles.map(function (r) {
				var ps = playersFor(squad, r.key), jobs = (rules.jobs || []).filter(function (j) { return j.who.indexOf(r.key) >= 0; }), pre = r.presets && r.presets[mode], b = r.cls && r.cls.builds[0], on = st.open === r.key;
				var cls = pre ? 'Class ' + pre.pick.n + ', ' + pre.pick.weapon : (b ? b.weapon : '');
				var link = function (id, text) { return '<a href="' + root + 'ranked-loadouts/#' + esc(id) + '">' + esc(text.replace(/ \u00b7 /g, ', ')) + '</a>'; };
				return '<div class="bd-role' + (on ? ' is-open' : '') + '" style="--role:' + esc(r.color) + '"><button type="button" data-bd-role="' + esc(r.key) + '" aria-expanded="' + on + '"><span class="bd-who"><i></i><b>' + (ps.length ? esc(ps.map(function (p) { return p.n; }).join(' & ')) : esc(r.name)) + '</b>' + (ps.length ? '<em>' + esc(r.name) + '</em>' : '') + '</span>' +
					'<span class="bd-job">' + esc(jobs[0] ? jobs[0].job : r.tag) + '</span><span class="bd-cls">' + esc(cls) + '</span></button>' +
					(on ? '<div class="bd-det">' + (roleView() ? roleSpots(m, step, r) + '<h4>Your job</h4>' : '') + '<ul>' + (jobs.length ? jobs.map(function (j) { return '<li><b>' + esc(j.job) + '.</b> ' + esc(j.what) + '</li>'; }).join('') : '<li>' + esc((r.jobs[mode] || [])[0] || r.summary) + '</li>') + '</ul><p>' +
						(pre ? link(pre.pick.id, 'Class ' + pre.pick.n + ', ' + pre.pick.label) + link(pre.alt.id, 'Or class ' + pre.alt.n + ', ' + pre.alt.label) : '') + (b ? link(b.id, (pre ? 'CMG: ' : '') + b.weapon + ', ' + b.label) : '') +
						'<a href="' + root + 'roles/#role-' + esc(r.key) + '">How to play ' + esc(r.name) + '</a></p></div>' : '') + '</div>';
			}).join('') + '</div><div class="bd-acts">' + (mode === 'hp' ? '<a class="btn btn-primary" href="' + root + 'live/?map=' + esc(m.slug) + '">Go live</a>' : '') + '<a class="btn' + (mode === 'hp' ? '' : ' btn-primary') + '" href="' + root + 'log/?map=' + esc(m.slug) + '&amp;mode=' + mode + '">Log result</a><a class="btn" href="' + esc(planUrl(false)) + '">' + (plan.length ? 'Edit plan' : 'Draw a plan') + '</a>' + (mode === 'hp' ? '' : '<a class="btn" href="' + esc(planUrl(true)) + '">Full screen</a>') + '</div>') + '</aside>';
			var list = function (xs) { return '<ul>' + xs.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>'; }, coach = (D.coaching[mode] || []).slice(0, 4);
			var team = ls('mw4hub:' + m.slug + ':team', null), custom = team && Array.isArray(team.callouts) ? team.callouts.length : 0;
			h += '<details class="bd-more"' + (st.more ? ' open' : '') + '><summary>Team rules, map notes, spawns and callouts</summary><div><section><h3>Team rules</h3>' + (coach.length ? list(coach) : '<p class="muted">Hijack is new. See the <a href="' + root + 'roles/#mode-hj">role guide</a> for the early read.</p>') + '</section>' +
				'<section><h3>' + esc(D.modes[mode]) + ' on ' + esc(m.name) + '</h3>' + (rules.rules ? '<p class="muted">' + esc(rules.rules) + '</p>' : '') + (m.tips.length ? list(m.tips.slice(0, 3)) : '') + '</section>' +
				(mode === 'hp' && m.zones ? '<section><h3>Spawns</h3><p class="muted">The percentages are how often each team came back there while this hill was live: ' + m.zones.respawns + ' respawns in ' + m.zones.matches + ' pro match' + (m.zones.matches === 1 ? '' : 'es') + '. Dashed circles are from fewer than ten, so treat those as a rough guide. Spawns move when players push up, so they are a starting point, not a promise.</p><a class="lo-src" href="' + esc(m.zones.src.url) + '" target="_blank" rel="noopener nofollow">' + esc(m.zones.src.label) + '</a></section>' : '') +
				'<section><h3>Callouts</h3><p class="muted">' + (m.names.length ? esc(m.names.join(', ')) : 'The area names are on the map itself.') + '</p>' +
				(custom ? '<p class="muted">Your team has ' + custom + ' callouts of its own on this map. They show in full screen.</p>' : '') + (m.src ? '<a class="lo-src" href="' + esc(m.src.url) + '" target="_blank" rel="noopener nofollow">' + esc(m.src.label) + '</a>' : '') + '</section></div></details>';
			Array.prototype.forEach.call(document.querySelectorAll('[data-rail-map]'), function (a) { var cur = a.getAttribute('data-rail-map') === m.slug; a.classList.toggle('is-active', cur); if (cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
			var f = document.activeElement, sel = null;
			if (f && bd.contains(f)) ['data-bd-step', 'data-bd-mode', 'data-bd-map', 'data-bd-role', 'data-bd-spawns', 'data-bd-block', 'data-bk-side', 'data-open-squad'].forEach(function (k) { if (f.hasAttribute(k)) sel = (f.classList.contains('bd-mk') ? '.bd-mk' : (k === 'data-bd-step' ? '.bd-steps ' : '')) + '[' + k + (f.getAttribute(k) ? '="' + f.getAttribute(k) + '"' : '') + ']'; });
			bd.innerHTML = h;
			if (blocking()) drawBlock(); else settle(roleView() ? '.rs-pin, .rs-mate' : '');
			if (sel) { var again = bd.querySelector(sel); if (again) again.focus({ preventScroll: true }); }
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
			try { history.replaceState(null, '', '?map=' + encodeURIComponent(st.map.slug) + '&mode=' + st.mode); } catch (e) { /* ignore */ }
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
			if (b && b.hasAttribute('data-rs-all')) { st.block = true; renderBoard(); return; }
			if (b && b.hasAttribute('data-bd-block')) { st.block = !st.block; renderBoard(); return; }
			if (b && b.hasAttribute('data-bk-side')) { st.side = b.getAttribute('data-bk-side'); renderBoard(); return; }
			if (b && b.hasAttribute('data-bk-reset')) { delete st.at[cid]; delete st.cover[cid]; drawBlock(); return; }
			if (!b) { if (e.target.closest('.bd-stage')) location.href = planUrl(true); return; } // tapping the map itself opens it full screen
			if (b.hasAttribute('data-bd-spawns')) { var lp = ls(LAYERS, {}) || {}; lp.spawns = blocking() || roleView() ? true : !spawnsOn(); st.block = false; if (st.mode === 'hp') st.open = ''; lsSet(LAYERS, lp); // from a role or the block tool it goes back to the spawns view
				 renderBoard(); return; }
			if (b.hasAttribute('data-bd-role')) { var rk = b.getAttribute('data-bd-role'); st.open = st.open === rk ? '' : rk; renderBoard(); return; }
			if (b.hasAttribute('data-bd-step')) st.step = +b.getAttribute('data-bd-step');
			else if (b.hasAttribute('data-bd-mode')) { st.mode = b.getAttribute('data-bd-mode'); st.step = 0; } else return;
			renderBoard(); keep();
		});
		bd.addEventListener('change', function (e) { if (!e.target.hasAttribute('data-bd-map')) return; st.map = findMap(e.target.value) || st.map; st.step = 0; renderBoard(); keep(); });
		bd.addEventListener('toggle', function (e) { if (e.target.classList.contains('bd-more')) st.more = e.target.open; }, true);
		// The side menu's maps switch the board in place.
		document.addEventListener('click', function (e) {
			var a = e.target.closest('[data-rail-map]');
			if (!a || e.ctrlKey || e.metaKey || e.shiftKey) return;
			e.preventDefault(); st.map = findMap(a.getAttribute('data-rail-map')) || st.map; st.step = 0; renderBoard(); keep();
		});
		renderBoard();
		if (q.get('map')) keep();
	}
	if (dlg && sq) fromLink();
})();
