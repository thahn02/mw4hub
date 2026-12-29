/* MW4 Hub - Squad and Match Night. Player names are kept in this browser (localStorage) and travel only inside a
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
	function plans() {
		var out = [];
		D.maps.forEach(function (m) {
			m.modes.forEach(function (mode) {
				var items = ls('mw4hub:' + m.slug + ':' + mode, []);
				if (Array.isArray(items) && items.length) out.push({ map: m, mode: mode, items: items });
			});
		});
		return out;
	}
	function mapUrl(slug, mode, brief) { return '../maps/' + slug + '/?mode=' + mode + (brief ? '&view=brief' : ''); }
	function classHtml(r) {
		var ps = r.presets, out = '';
		if (ps) out = '<div class="sq-class"><span class="sq-k">Preseason class</span><div class="sq-guns">' + [['hp', 'Hardpoint and Hijack'], ['snd', 'S&D']].map(function (m) {
			var p = ps[m[0]];
			return p ? '<a class="chip chip-brass" href="../ranked-loadouts/#' + esc(p.pick.id) + '">' + esc(m[1]) + ': class ' + p.pick.n + ', ' + esc(p.pick.label) + '</a>' : '';
		}).join('') + '</div></div>';
		if (!r.cls || (ps && !r.cls.builds.length)) return out;
		return out + '<div class="sq-class"><span class="sq-k">' + (ps ? 'CMG and custom class' : 'Class') + '</span><div class="sq-guns">' +
			(r.cls.builds.length ? r.cls.builds.map(function (b) { return '<a class="chip chip-brass" href="../ranked-loadouts/#' + esc(b.id) + '">' + esc(b.weapon) + ' · ' + esc(b.label) + '</a>'; }).join('') : '<span class="muted">' + esc(r.cls.guns.join(' or ')) + '</span>') +
			'</div><p class="sq-kit">' + r.cls.kit.map(function (k) { return '<span><i>' + esc(k[0]) + '</i> ' + esc(k[1]) + '</span>'; }).join('') + '</p></div>';
	}
	function badge(r) { return '<span class="role-badge" style="--role:' + esc(r.color) + '">' + esc(r.short) + '</span>'; }

	// ---------- squad page ----------
	var sq = document.querySelector('[data-squad]');
	if (sq) {
		var squad = readSquad(), incoming = sharedSquad(), openMode = {};
		if (incoming && !named(squad).length) { squad = incoming; saveSquad(squad); incoming = null; history.replaceState(null, '', location.pathname); }
		if (!squad.players.length) squad.players = D.roles.map(function (r) { return { n: '', r: r.key }; });

		var renderSquad = function (keepFocus) {
			var all = plans();
			var h = '';
			if (incoming) {
				h += '<div class="lo-stale sq-incoming"><p><b>This link carries a squad:</b> ' + esc(named(incoming).map(function (p) { return p.n + ' (' + ROLE[p.r].name + ')'; }).join(', ')) + '. You already have one saved on this device.</p><button type="button" class="btn btn-sm" data-sq-use>Use the squad from the link</button></div>';
			}
			h += '<div class="card card-pad sq-edit"><div class="sq-edit-head"><div><span class="eyebrow">Your squad</span><h3>Who plays what</h3></div><label class="sq-team"><span class="sq-k">Team name</span><input type="text" maxlength="40" data-sq-name value="' + esc(squad.name) + '" placeholder="Optional"></label></div>' +
				'<div class="sq-rows">' + squad.players.map(function (p, i) {
					return '<div class="sq-row" style="--role:' + esc(ROLE[p.r].color) + '"><span class="sq-dot"></span><input type="text" maxlength="24" data-sq-n="' + i + '" value="' + esc(p.n) + '" placeholder="Player ' + (i + 1) + '" aria-label="Player ' + (i + 1) + ' name">' +
						'<select data-sq-r="' + i + '" aria-label="Player ' + (i + 1) + ' role">' + D.roles.map(function (r) { return '<option value="' + esc(r.key) + '"' + (r.key === p.r ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('') + '</select>' +
						'<button type="button" class="btn btn-sm btn-ghost" data-sq-del="' + i + '" aria-label="Remove player ' + (i + 1) + '">Remove</button></div>';
				}).join('') + '</div>' +
				'<div class="sq-actions">' + (squad.players.length < MAX_PLAYERS ? '<button type="button" class="btn btn-sm" data-sq-add>Add a player</button>' : '') +
				'<button type="button" class="btn btn-sm btn-primary" data-sq-share' + (named(squad).length ? '' : ' disabled') + '>Copy squad link</button><a class="btn btn-sm" href="../match/">Open Match Night</a></div>' +
				'<p class="muted sq-hint">Names are saved on this device only. Send the squad link to your players so they see the same line-up; nothing is posted to the site.</p></div>';
			var cards = named(squad);
			h += '<div class="grid sq-cards">' + (cards.length ? cards.map(function (p, i) {
				var r = ROLE[p.r], mode = openMode[i] || 'hp';
				var mine = all.map(function (pl) { return { pl: pl, n: pl.items.filter(function (it) { return it && it.r === p.r; }).length }; }).filter(function (x) { return x.n; });
				return '<article class="card sq-card" id="player-' + (i + 1) + '" style="--role:' + esc(r.color) + '"><div class="role-top">' + badge(r) + '<div><h3>' + esc(p.n) + '</h3><span class="muted">' + esc(r.name) + ' · ' + esc(r.tag) + '</span></div></div>' +
					'<p class="sq-sum">' + esc(r.summary) + '</p>' + classHtml(r) +
					'<div class="sq-jobs"><div class="lo-tabs" role="tablist">' + Object.keys(D.modes).map(function (m) { return '<button type="button" role="tab" data-sq-mode="' + m + '" data-sq-card="' + i + '" class="' + (m === mode ? 'is-on' : '') + '" aria-selected="' + (m === mode) + '">' + esc(D.modes[m]) + '</button>'; }).join('') + '</div>' +
					'<ul>' + ((r.jobs[mode] || []).map(function (j) { return '<li>' + esc(j) + '</li>'; }).join('') || '<li class="muted">Nothing written for this mode yet.</li>') + '</ul></div>' +
					'<div class="sq-plans"><span class="sq-k">Plans with a route for ' + esc(r.name) + '</span>' + (mine.length ? '<ul>' + mine.map(function (x) { return '<li><a href="' + esc(mapUrl(x.pl.map.slug, x.pl.mode, true)) + '">' + esc(x.pl.map.name) + ' · ' + esc(D.modes[x.pl.mode]) + '</a><span class="muted">' + x.n + (x.n === 1 ? ' item' : ' items') + '</span></li>'; }).join('') + '</ul>' : '<p class="muted">None on this device yet. Draw one in the <a href="../maps/">map planner</a> using the ' + esc(r.name) + ' colour.</p>') + '</div>' +
					'<a class="lo-src" href="../roles/#role-' + esc(r.key) + '">How to play ' + esc(r.name) + '</a></article>';
			}).join('') : '<p class="muted sq-none">Type a name above and that player gets a card here with their class, their job in each mode and the plans drawn for their role.</p>') + '</div>';
			var active = document.activeElement, sel = keepFocus && active && active.getAttribute && (active.getAttribute('data-sq-n') !== null ? '[data-sq-n="' + active.getAttribute('data-sq-n') + '"]' : null);
			var pos = sel ? active.selectionStart : null;
			sq.innerHTML = h;
			if (sel) { var el = sq.querySelector(sel); if (el) { el.focus(); try { el.setSelectionRange(pos, pos); } catch (e) { /* ignore */ } } }
		};
		var typing = 0;
		sq.addEventListener('input', function (e) {
			var t = e.target;
			if (t.hasAttribute('data-sq-name')) squad.name = t.value;
			else if (t.hasAttribute('data-sq-n')) squad.players[+t.getAttribute('data-sq-n')].n = t.value;
			else return;
			saveSquad(squad);
			clearTimeout(typing); typing = setTimeout(function () { renderSquad(true); }, 450);
		});
		sq.addEventListener('change', function (e) {
			var t = e.target;
			if (!t.hasAttribute('data-sq-r')) return;
			squad.players[+t.getAttribute('data-sq-r')].r = t.value;
			saveSquad(squad); renderSquad();
		});
		sq.addEventListener('click', function (e) {
			var b = e.target.closest('button');
			if (!b) return;
			if (b.hasAttribute('data-sq-add')) { squad.players.push({ n: '', r: D.roles[squad.players.length % D.roles.length].key }); saveSquad(squad); renderSquad(); var ins = sq.querySelectorAll('[data-sq-n]'); ins[ins.length - 1].focus(); }
			else if (b.hasAttribute('data-sq-del')) { squad.players.splice(+b.getAttribute('data-sq-del'), 1); saveSquad(squad); renderSquad(); }
			else if (b.hasAttribute('data-sq-share')) copy(squadLink(squad), 'Squad link copied');
			else if (b.hasAttribute('data-sq-use')) { squad = incoming; incoming = null; saveSquad(squad); history.replaceState(null, '', location.pathname); renderSquad(); toast('Squad saved to this device'); }
			else if (b.hasAttribute('data-sq-mode')) { openMode[+b.getAttribute('data-sq-card')] = b.getAttribute('data-sq-mode'); renderSquad(); }
		});
		renderSquad();
	}

	// ---------- the map board: home page and match night ----------
	var bd = document.querySelector('[data-board]');
	if (bd) {
		var full = bd.getAttribute('data-board') === 'match', root = full ? '../' : './';
		var q = new URLSearchParams(location.search), savedM = ls(MATCH_KEY, {}) || {}, lastU = ls('mw4hub:last', {}) || {};
		var findMap = function (slug) { return D.maps.filter(function (m) { return m.slug === slug; })[0]; };
		// Whatever was open most recently, on the board or in the planner.
		var recent = (lastU.t || 0) > (savedM.t || 0) ? { map: lastU.slug, mode: lastU.mode } : savedM;
		var st = { map: findMap(q.get('map')) || findMap(recent.map) || findMap('lotus') || D.maps[0], mode: q.get('mode') || recent.mode || 'hp', step: 0 };
		var ASPECT = 1.28;
		var planUrl = function (brief) { return root + 'maps/' + st.map.slug + '/?mode=' + st.mode + (brief ? '&view=brief' : ''); };
		var stepsFor = function (m, mode) {
			if (mode === 'hp') return m.hills.map(function (x, i) { var nx = m.hills[(i + 1) % m.hills.length]; var nm = function (y) { return y.call || y.name.replace(/ \(.*\)$/, ''); }; return { key: String(x.n), tag: 'P' + x.n, short: x.n, x: x.x, y: x.y, name: nm(x), title: 'Hill ' + x.n + ', ' + nm(x), sub: (x.name !== nm(x) ? x.name + '. ' : '') + 'Then ' + nm(nx) + '.' }; });
			if (mode === 'snd') return m.sites.map(function (x) { return { key: x.id, tag: x.id + ' site', short: x.id, x: x.x, y: x.y, name: '', title: x.id + ' site', sub: 'Teams swap sides every round.' }; });
			return m.spots.map(function (x, i) { return { key: String(x.n), tag: m.spots.length > 1 ? 'Spike ' + x.n : 'Spike', short: m.spots.length > 1 ? x.n : 'DS', x: x.x, y: x.y, name: x.name, title: (m.spots.length > 1 ? 'Spike spot ' + x.n + ', ' : 'Data Spike, ') + x.name, sub: m.spots.length > 1 ? 'Moves to ' + m.spots[(i + 1) % m.spots.length].name + ' after a plant.' : 'Always comes back here.' }; });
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
		var renderBoard = function () {
			var m = st.map;
			if (m.modes.indexOf(st.mode) < 0) st.mode = m.modes[0];
			var mode = st.mode, steps = stepsFor(m, mode), squad = readSquad(), has = named(squad).length > 0, rules = D.rules[mode] || {};
			if (st.step >= steps.length) st.step = 0;
			var step = steps[st.step], plan = ls('mw4hub:' + m.slug + ':' + mode, []);
			plan = Array.isArray(plan) ? plan : [];
			var h = '<div class="bd-main"><div class="bd-top"><h2>' + esc(m.name) + '</h2><div class="seg bd-modes" role="tablist" aria-label="Mode">' + m.modes.map(function (k) { return '<button type="button" role="tab" data-bd-mode="' + k + '" class="' + (k === mode ? 'is-on' : '') + '" aria-selected="' + (k === mode) + '">' + esc(D.modes[k]) + '</button>'; }).join('') + '</div>' +
				'<label class="bd-pick"><span class="sr">Change map</span><select data-bd-map>' + D.maps.map(function (x) { return '<option value="' + esc(x.slug) + '"' + (x === m ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label></div>';
			h += '<div class="bd-stage"><div class="bd-plane" style="' + plane(m.area) + '"><img src="' + root + esc(m.img) + '" alt="' + esc(m.name + ' map, ' + D.modes[mode]) + '" width="900" height="900" decoding="async">' + planSvg(plan, step) +
				(mode === 'snd' && m.bomb ? '<span class="bd-dot" style="' + at(m.bomb) + '" title="Bomb spawn"></span>' : '') +
				(mode === 'hj' ? m.comms.map(function (c, i) { return '<span class="bd-cs" style="' + at(c) + ';--c:' + (i ? '#ff6b4a' : '#4fc3f7') + '" title="Comm Station">CS</span>'; }).join('') : '') +
				steps.map(function (s, i) { return '<button type="button" class="bd-mk' + (i === st.step ? ' is-on' : '') + '" data-bd-step="' + i + '" style="' + at(s) + '" aria-label="' + esc(s.title) + '"><b>' + esc(s.short) + '</b>' + (mode === 'hp' ? '<span>' + esc(s.name) + '</span>' : '') + '</button>'; }).join('') +
				'</div></div>';
			h += '<div class="bd-steps" style="--n:' + steps.length + '" role="group" aria-label="Steps">' + steps.map(function (s, i) { return '<button type="button" data-bd-step="' + i + '" class="' + (i === st.step ? 'is-on' : '') + '" aria-pressed="' + (i === st.step) + '"><b>' + esc(s.tag) + '</b>' + (s.name ? '<span>' + esc(s.name) + '</span>' : '') + '</button>'; }).join('') + '</div></div>';
			h += '<aside class="bd-side"><div class="bd-now"><h3>' + esc(step.title) + '</h3><p>' + esc(step.sub) + '</p></div><div class="bd-roles">' + D.roles.map(function (r) {
				var ps = playersFor(squad, r.key), jobs = (rules.jobs || []).filter(function (j) { return j.who.indexOf(r.key) >= 0; }), pre = r.presets && r.presets[mode], b = r.cls && r.cls.builds[0];
				return '<div class="bd-role" style="--role:' + esc(r.color) + '"><div class="bd-role-top"><b><i></i>' + (ps.length ? esc(ps.map(function (p) { return p.n; }).join(' & ')) : esc(r.name)) + '</b>' + (ps.length ? '<span>' + esc(r.name) + '</span>' : '') + '</div><p>' + (jobs[0] ? '<em>' + esc(jobs[0].job) + '.</em> ' : '') + esc((jobs[0] && jobs[0].what) || (r.jobs[mode] || [])[0] || r.summary) + '</p>' +
					(pre ? '<a class="mt-class" href="' + root + 'ranked-loadouts/#' + esc(pre.pick.id) + '">Class ' + pre.pick.n + ', ' + esc(pre.pick.label.replace(/ \u00b7 /g, ', ')) + '</a>' : b ? '<a class="mt-class" href="' + root + 'ranked-loadouts/#' + esc(b.id) + '">' + esc(b.weapon + ', ' + b.label) + '</a>' : '') + '</div>';
			}).join('') + '</div><div class="bd-acts">' + (full ? '<a class="btn btn-primary" href="' + root + 'log/?map=' + esc(m.slug) + '&amp;mode=' + mode + '">Log result</a>' : '<a class="btn btn-primary" href="' + root + 'match/?map=' + esc(m.slug) + '&amp;mode=' + mode + '">Start Match Night</a>') +
				'<a class="btn" href="' + esc(planUrl(false)) + '">' + (plan.length ? 'Edit your plan' : 'Draw a plan') + '</a><a class="btn bd-full" href="' + esc(planUrl(true)) + '">Full-screen map</a></div>' + (full ? '<p class="bd-note"><a href="' + root + 'squad/">' + (has ? 'Change your squad' : 'Add your players\u2019 names') + '</a></p>' : '') + '</aside>';
			if (full) {
				var list = function (xs) { return '<ul>' + xs.map(function (c) { return '<li>' + esc(c) + '</li>'; }).join('') + '</ul>'; }, coach = (D.coaching[mode] || []).slice(0, 4);
				var team = ls('mw4hub:' + m.slug + ':team', null), custom = team && Array.isArray(team.callouts) ? team.callouts.length : 0;
				h += '<div class="bd-more"><section class="card card-pad"><h3>Team rules</h3>' + (coach.length ? list(coach) : '<p class="muted">Hijack is new. See the <a href="../roles/#mode-hj">role guide</a> for the early read.</p>') + '</section>' +
					'<section class="card card-pad"><h3>' + esc(D.modes[mode]) + ' on ' + esc(m.name) + '</h3>' + (rules.rules ? '<p class="muted">' + esc(rules.rules) + '</p>' : '') + (m.tips.length ? list(m.tips.slice(0, 3)) : '') + '</section>' +
					'<section class="card card-pad"><h3>Callouts</h3>' + (m.names.length ? '<p class="mt-names">' + m.names.map(function (n) { return '<span class="chip">' + esc(n) + '</span>'; }).join('') + '</p>' : '<p class="muted">The area names are on the map itself.</p>') +
					(custom ? '<p class="muted">Your team has ' + custom + ' callouts of its own on this map. They show in full screen.</p>' : '') + (m.src ? '<a class="lo-src" href="' + esc(m.src.url) + '" target="_blank" rel="noopener nofollow">' + esc(m.src.label) + '</a>' : '') + '</section></div>';
			}
			var f = document.activeElement, sel = null;
			if (f && bd.contains(f)) ['data-bd-step', 'data-bd-mode', 'data-bd-map'].forEach(function (k) { if (f.hasAttribute(k)) sel = (f.classList.contains('bd-mk') ? '.bd-mk' : (k === 'data-bd-step' ? '.bd-steps ' : '')) + '[' + k + (f.getAttribute(k) ? '="' + f.getAttribute(k) + '"' : '') + ']'; });
			bd.innerHTML = h;
			if (sel) { var again = bd.querySelector(sel); if (again) again.focus({ preventScroll: true }); }
		};
		var keep = function () {
			lsSet(MATCH_KEY, { map: st.map.slug, mode: st.mode, t: Date.now() });
			if (full) { try { history.replaceState(null, '', '?map=' + encodeURIComponent(st.map.slug) + '&mode=' + st.mode); } catch (e) { /* ignore */ } }
		};
		bd.addEventListener('click', function (e) {
			var b = e.target.closest('button');
			if (!b) { if (e.target.closest('.bd-stage')) location.href = planUrl(true); return; } // tapping the map itself opens it full screen
			if (b.hasAttribute('data-bd-step')) st.step = +b.getAttribute('data-bd-step');
			else if (b.hasAttribute('data-bd-mode')) { st.mode = b.getAttribute('data-bd-mode'); st.step = 0; } else return;
			renderBoard(); keep();
		});
		bd.addEventListener('change', function (e) { if (!e.target.hasAttribute('data-bd-map')) return; st.map = findMap(e.target.value) || st.map; st.step = 0; renderBoard(); keep(); });
		renderBoard();
		if (full) keep();
	}
})();
