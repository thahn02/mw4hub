/* MW4 Hub - the playbook editor for the live match screen. A team plan is a set of changes on top of the suggested plan.
   Edits go to a draft; only a published plan is offered on the live screen. Plans stay on the device and travel by link or file. */
(function () {
	'use strict';
	var L = window.MW4Live, root = document.querySelector('[data-playbook]'), dataEl = document.getElementById('mw4-live-data');
	if (!root || !dataEl || !L) return;
	var D = JSON.parse(dataEl.textContent), KEY = 'mw4hub:playbooks', ROLE = {}; D.roles.forEach(function (r) { ROLE[r.key] = r; });
	var PH = [['hold', 'Holding'], ['rotate', 'Rotating'], ['break', 'Breaking'], ['open', 'Opening']];
	function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
	function ls(k, d) { try { var v = JSON.parse(localStorage.getItem(k) || 'null'); return v == null ? d : v; } catch (e) { return d; } }
	function rid() { return Math.random().toString(36).slice(2, 10) + Date.now().toString(36); }
	function b64e(s) { var by = new TextEncoder().encode(s), b = ''; for (var i = 0; i < by.length; i++) b += String.fromCharCode(by[i]); return btoa(b).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
	function b64d(s) { var b = atob(s.replace(/-/g, '+').replace(/_/g, '/')), by = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) by[i] = b.charCodeAt(i); return new TextDecoder().decode(by); }
	function tidy(b) { var d = L.cleanBook({ id: b.id, map: b.map, name: b.name, entries: b.entries }); if (!d.id || !D.maps.some(function (m) { return m.slug === d.map; })) return null; var p = b.pub ? L.cleanBook({ entries: b.pub.entries, rev: b.pub.rev }) : null; return { id: d.id, map: d.map, name: d.name, entries: d.entries, pub: p ? { entries: p.entries, rev: p.rev, at: String(b.pub.at || '').slice(0, 10) } : null }; }
	var all = (ls(KEY, []) || []).map(tidy).filter(Boolean), q = new URLSearchParams(location.search), last = ls('mw4hub:match', {}) || {};
	var st = { map: (D.maps.filter(function (m) { return m.slug === (q.get('map') || last.map); })[0] || D.maps[0]).slug, id: '', hill: 1, side: 'a', role: 'ar', phase: 'rotate', tool: 'at', msg: '' }, failed = false;
	function save() { try { localStorage.setItem(KEY, JSON.stringify(all)); failed = false; } catch (e) { failed = true; } }
	function M() { return D.maps.filter(function (m) { return m.slug === st.map; })[0]; }
	function B() { return all.filter(function (b) { return b.id === st.id && b.map === st.map; })[0] || null; }
	function k() { return L.key(st.phase === 'open' ? 1 : st.hill, st.side, st.role, st.phase); }
	function base() { return M().book.entries[k()] || { say: '' }; }
	function cur() { var b = B(); return (b && b.entries[k()]) || base(); }
	function mine() { var b = B(); return !!(b && b.entries[k()]); }
	function pickBook() { var b = B(); if (!b) { b = all.filter(function (x) { return x.map === st.map; })[0]; st.id = b ? b.id : ''; } }
	function make() { var b = { id: rid(), map: st.map, name: 'Team plan' + (all.filter(function (x) { return x.map === st.map; }).length ? ' ' + (all.filter(function (x) { return x.map === st.map; }).length + 1) : ''), entries: {}, pub: null }; all.push(b); st.id = b.id; return b; }
	// The first change to a step copies the suggestion into the team's draft.
	function edit(patch) {
		var b = B() || make(), e = JSON.parse(JSON.stringify(cur()));
		Object.keys(patch).forEach(function (f) { if (patch[f] === null || patch[f] === '') delete e[f]; else e[f] = patch[f]; });
		if (!e.say) e.say = base().say || 'HOLD P' + st.hill;
		b.entries[k()] = e; b.entries = L.cleanBook(b).entries; save();
	}
	function drawn() { // a route for this role on this hill, drawn earlier in the map planner
		var it = ls('mw4hub:' + st.map + ':hp', []); if (st.phase !== 'rotate' || !Array.isArray(it)) return null;
		var r = it.filter(function (x) { return x && x.t === 'route' && x.r === st.role && x.st === String(st.hill) && Array.isArray(x.p) && x.p.length > 1; })[0]; if (!r) return null;
		var step = Math.max(1, Math.ceil(r.p.length / 20)); return r.p.filter(function (p, i) { return i % step === 0 || i === r.p.length - 1; });
	}
	function seg(a, list, on) { return '<div class="seg" role="group">' + list.map(function (x) { return '<button type="button" data-pb-' + a + '="' + x[0] + '" aria-pressed="' + (String(x[0]) === String(on)) + '" class="' + (String(x[0]) === String(on) ? 'is-on' : '') + '">' + esc(x[1]) + '</button>'; }).join('') + '</div>'; }
	function field(f, label, v, max, ph) { return '<label class="ls-field">' + label + '<input type="text" data-pb-f="' + f + '" maxlength="' + max + '" value="' + esc(v || '') + '" placeholder="' + esc(ph || '') + '"></label>'; }
	function numf(f, label, v, ph) { return '<label class="ls-field">' + label + '<input type="number" inputmode="numeric" data-pb-f="' + f + '" min="0" max="60" value="' + (v === undefined || v === null ? '' : v) + '" placeholder="' + ph + '"></label>'; }
	function map() {
		var e = cur(), m = M(), c = ROLE[st.role].color, K = function (v) { return (v * 1000).toFixed(0); }, s = '', nx = st.hill % m.hills.length + 1, goal = st.phase === 'rotate' ? nx : st.phase === 'open' ? 1 : st.hill;
		if (e.path) s += '<polyline points="' + e.path.map(function (p) { return K(p[0]) + ',' + K(p[1]); }).join(' ') + '" fill="none" stroke="' + c + '" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' + e.path.map(function (p) { return '<circle cx="' + K(p[0]) + '" cy="' + K(p[1]) + '" r="8" fill="' + c + '"/>'; }).join('');
		if (e.at) { if (e.face) s += '<line x1="' + K(e.at[0]) + '" y1="' + K(e.at[1]) + '" x2="' + K(e.face[0]) + '" y2="' + K(e.face[1]) + '" stroke="' + c + '" stroke-width="4" stroke-dasharray="4 12" stroke-linecap="round"/><circle cx="' + K(e.face[0]) + '" cy="' + K(e.face[1]) + '" r="12" fill="none" stroke="' + c + '" stroke-width="4"/>'; s += '<circle cx="' + K(e.at[0]) + '" cy="' + K(e.at[1]) + '" r="26" fill="' + c + '" fill-opacity=".3" stroke="' + c + '" stroke-width="5"/>'; }
		return '<img src="' + esc(m.img) + '" alt="' + esc(m.name) + '" draggable="false"><svg viewBox="0 0 1000 1000" aria-hidden="true">' + s + '</svg>' + m.places.map(function (p) { return '<span class="pb-place" style="left:' + p[1] * 100 + '%;top:' + p[2] * 100 + '%">' + esc(p[0]) + '</span>'; }).join('') + m.hills.map(function (h, i) { return '<span class="ls-hill' + (i + 1 === goal ? ' is-goal' : '') + '" style="left:' + h.x * 100 + '%;top:' + h.y * 100 + '%">' + (i + 1) + '</span>'; }).join('');
	}
	function coverage() {
		var m = M(), b = B(), head = ['a', 'b'].map(function (s) { return D.roles.map(function (r) { return '<th scope="col"><span style="color:' + r.color + '">' + esc(r.short) + '</span></th>'; }).join(''); }).join('');
		return '<table class="pb-cov"><caption class="sr">Plan coverage by hill, side and role</caption><thead><tr><th></th>' + ['a', 'b'].map(function (s) { return '<th colspan="4" scope="colgroup">' + esc(m.sides[s].name) + '</th>'; }).join('') + '</tr><tr><th scope="col">Hill</th>' + head + '</tr></thead><tbody>' + m.hills.map(function (h, i) {
			return '<tr><th scope="row">P' + (i + 1) + '</th>' + ['a', 'b'].map(function (s) { return D.roles.map(function (r) { var n = 0, g = 0; ['hold', 'rotate', 'break'].forEach(function (p) { var x = L.key(i + 1, s, r.key, p); if (b && b.entries[x]) n++; else if (m.book.entries[x]) g++; }); return '<td><button type="button" class="' + (n ? 'is-team' : g ? 'is-sug' : 'is-none') + '" data-pb-go="' + (i + 1) + '.' + s + '.' + r.key + '" aria-label="P' + (i + 1) + ', ' + esc(m.sides[s].name) + ', ' + esc(r.name) + ': ' + (n ? n + ' of 3 by your team' : g ? 'suggested' : 'timing only') + '">' + (n ? n + '/3' : g ? 'S' : 'T') + '</button></td>'; }).join(''); }).join('') + '</tr>';
		}).join('') + '</tbody></table>';
	}
	function render(keep) {
		pickBook();
		var m = M(), b = B(), e = cur(), y = scrollY, list = all.filter(function (x) { return x.map === st.map; }), warn = L.check(b ? [b, m.book] : [m.book], m.hills.length), dr = drawn(), dirty = b && (!b.pub || JSON.stringify(b.pub.entries) !== JSON.stringify(b.entries)), nx = st.hill % m.hills.length + 1;
		root.innerHTML = (st.msg ? '<p class="lo-old" role="status">' + esc(st.msg) + '</p>' : '') + (failed ? '<p class="lo-old">This browser is blocking storage, so changes will be lost when you close the page.</p>' : '') +
			'<div class="pb-top"><h2 class="mappick"><select data-pb-map aria-label="Map">' + D.maps.map(function (x) { return '<option value="' + x.slug + '"' + (x === m ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></h2><select data-pb-book aria-label="Plan">' + (list.length ? '' : '<option value="">Suggested plan</option>') + list.map(function (x) { return '<option value="' + x.id + '"' + (x.id === st.id ? ' selected' : '') + '>' + esc(x.name) + (x.pub ? '' : ' (draft)') + '</option>'; }).join('') + '<option value="+">New plan</option></select>' +
			'<div class="pb-acts"><button type="button" class="btn" data-pb-test>Test this step</button><button type="button" class="btn btn-primary" data-pb-pub' + (dirty ? '' : ' disabled') + '>' + (b && b.pub && !dirty ? 'Published' : 'Publish') + '</button></div></div>' +
			'<div class="pb"><div class="pb-left">' + seg('hill', m.hills.map(function (h, i) { return [i + 1, 'P' + (i + 1)]; }), st.phase === 'open' ? 1 : st.hill) + '<div class="pb-row">' + seg('side', [['a', m.sides.a.name], ['b', m.sides.b.name]], st.side) + seg('phase', PH, st.phase) + '</div>' + seg('role', D.roles.map(function (r) { return [r.key, r.name]; }), st.role) +
			'<div class="pb-map" data-pb-stage><div class="pb-plane" data-pb-plane>' + map() + '</div></div>' +
			'<div class="pb-row pb-tools">' + seg('tool', [['at', 'Spot'], ['face', 'Look at'], ['path', 'Route']], st.tool) + '<button type="button" class="btn btn-sm" data-pb-back' + (e.path ? '' : ' disabled') + '>Undo point</button><button type="button" class="btn btn-sm" data-pb-clear' + (e.path ? '' : ' disabled') + '>Clear route</button>' + (dr ? '<button type="button" class="btn btn-sm" data-pb-draw>Use my planner route</button>' : '') + '</div>' +
			'<p class="muted pb-hint">' + { at: 'Tap where this player should be.', face: 'Tap what they should look at.', path: 'Tap the route point by point, starting where they stand. The site cannot see walls or doors, so walk it in a private match and time it.' }[st.tool] + '</p></div>' +
			'<div class="pb-right"><p class="pb-src ' + (mine() ? 'is-team' : '') + '">' + (mine() ? 'Your team\u2019s step' : base().say ? 'Suggested. Change anything to make it yours' : 'Nothing here yet, so the live screen shows timing only') + '</p>' +
			field('say', 'Action line', e.say, 48, 'ROTATE NOW \u00b7 GENS') + field('sub', 'Second line', e.sub, 80, 'Watch the back door') +
			(st.phase === 'rotate' ? '<div class="pb-2">' + field('from', 'Leaves from', e.from, 60, 'Back Alley') + field('to', 'Going to', e.to, 60, 'Gens') + '</div>' : '') + field('alt', 'Backup spot', e.alt, 60, 'If the first is taken') +
			(st.phase === 'rotate' ? '<div class="pb-3">' + numf('travel', 'Travel, s', e.travel, '14') + numf('setup', 'Setup, s', e.setup, '6') + numf('leave', 'Leave at, s left', e.leave, 'auto') + '</div><p class="pb-leave">Leaves with <b>' + L.leaveAt(e, st.role) + 's</b> left on P' + st.hill + (isFinite(e.leave) ? ', set by you' : isFinite(e.travel) ? ', from travel plus setup' : ', the usual time for this role') + '.</p><label class="ls-field">Goes after<select data-pb-f="after"><option value="">Nobody</option>' + D.roles.filter(function (r) { return r.key !== st.role; }).map(function (r) { return '<option value="' + r.key + '"' + (e.after === r.key ? ' selected' : '') + '>' + esc(r.name) + '</option>'; }).join('') + '</select></label>' : '') +
			(mine() ? '<button type="button" class="btn btn-sm btn-ghost" data-pb-reset>Back to the suggestion</button>' : '') + '</div></div>' +
			'<section class="pb-more"><div><h3>Checks</h3>' + (warn.length ? '<ul class="pb-warn">' + warn.slice(0, 12).map(function (w) { return '<li>' + esc(w.replace(/side ([AB])/g, function (x, s) { return m.sides[s.toLowerCase()].name + ' side'; })) + '</li>'; }).join('') + '</ul>' + (warn.length > 12 ? '<p class="muted">And ' + (warn.length - 12) + ' more.</p>' : '') : '<p class="muted">Nothing missing, nobody clashing, and someone always stays on the hill late.</p>') + '</div>' +
			'<div><h3>Coverage</h3><div class="pb-scroll">' + coverage() + '</div><p class="muted">Numbers are steps your team wrote. S is suggested, T is timing only. No plan here has been verified by a pro team.</p></div>' +
			(b ? '<div><h3>This plan</h3>' + '<label class="ls-field">Name<input type="text" maxlength="40" data-pb-name value="' + esc(b.name) + '"></label><div class="pb-row"><button type="button" class="btn btn-sm" data-pb-link>Copy link</button><button type="button" class="btn btn-sm" data-pb-file>Save as file</button><label class="btn btn-sm">Open file<input type="file" accept=".json,application/json" data-pb-open hidden></label><button type="button" class="btn btn-sm btn-ghost" data-pb-del>Delete plan</button></div><p class="muted">' + (b.pub ? 'Published version ' + b.pub.rev + (b.pub.at ? ', ' + b.pub.at : '') + '. ' : 'Not published, so it is not on the live screen yet. ') + 'Plans are kept in this browser.</p></div>' : '<div><h3>Your own plan</h3><p class="muted">Change any step to start one, or open one from a teammate.</p><label class="btn btn-sm">Open file<input type="file" accept=".json,application/json" data-pb-open hidden></label></div>') + '</section>';
		fit(); if (keep) scrollTo(0, y); st.msg = '';
	}
	function fit() { var s = root.querySelector('[data-pb-stage]'), p = root.querySelector('[data-pb-plane]'), a = M().area, W = s.clientWidth, H = s.clientHeight, z = Math.min(W / (a[2] - a[0]), H / (a[3] - a[1])); p.style.width = p.style.height = z + 'px'; p.style.left = W / 2 - (a[0] + a[2]) / 2 * z + 'px'; p.style.top = H / 2 - (a[1] + a[3]) / 2 * z + 'px'; }
	function add(o) { var b = tidy({ id: rid(), map: o.map, name: o.name, entries: o.entries }); if (!b || !Object.keys(b.entries).length) { st.msg = 'That plan could not be read.'; return; } b.pub = { entries: b.entries, rev: 1, at: new Date().toISOString().slice(0, 10) }; b = JSON.parse(JSON.stringify(b)); all.push(b); st.map = b.map; st.id = b.id; save(); st.msg = '\u201c' + b.name + '\u201d added. It is ready on the live screen.'; }
	function pack(b) { return { v: 1, map: b.map, name: b.name, entries: (b.pub || b).entries }; }
	root.addEventListener('click', function (ev) {
		var b = ev.target.closest('button'), P = B(), e = cur();
		if (!b) {
			if (!ev.target.closest('[data-pb-stage]')) return;
			var r = root.querySelector('[data-pb-plane]').getBoundingClientRect(), p = [(ev.clientX - r.left) / r.width, (ev.clientY - r.top) / r.height].map(function (v) { return +Math.max(0, Math.min(1, v)).toFixed(3); });
			if (st.tool === 'path') { var path = (e.path || []).concat([p]); if (path.length > 24) return; if (path.length === 1) path = [p, p]; else if (path.length === 3 && path[0][0] === path[1][0] && path[0][1] === path[1][1]) path = [path[0], p]; edit({ path: path, at: path[path.length - 1] }); }
			else { var o = {}; o[st.tool] = p; edit(o); }
			return render(true);
		}
		var has = function (a) { return b.hasAttribute('data-pb-' + a); }, get = function (a) { return b.getAttribute('data-pb-' + a); };
		if (has('hill')) { st.hill = +get('hill'); if (st.phase === 'open' && st.hill !== 1) st.phase = 'hold'; } else if (has('side')) st.side = get('side'); else if (has('role')) st.role = get('role'); else if (has('phase')) { st.phase = get('phase'); if (st.phase === 'open') st.hill = 1; } else if (has('tool')) st.tool = get('tool');
		else if (has('go')) { var g = get('go').split('.'); st.hill = +g[0]; st.side = g[1]; st.role = g[2]; if (st.phase === 'open') st.phase = 'hold'; render(); root.scrollIntoView({ block: 'start' }); return; }
		else if (has('back')) { var q2 = e.path.slice(0, -1); edit({ path: q2.length > 1 ? q2 : null, at: q2[q2.length - 1] || null }); } else if (has('clear')) edit({ path: null });
		else if (has('draw')) { var d = drawn(); edit({ path: d, at: d[d.length - 1] }); } else if (has('reset')) { delete P.entries[k()]; save(); }
		else if (has('pub') && P) { P.pub = { entries: JSON.parse(JSON.stringify(P.entries)), rev: (P.pub ? P.pub.rev : 0) + 1, at: new Date().toISOString().slice(0, 10) }; save(); st.msg = 'Published. Pick \u201c' + P.name + '\u201d under Plan on the live screen.'; }
		else if (has('test')) { try { localStorage.setItem('mw4hub:playbook-test', JSON.stringify({ map: st.map, name: 'Test', entries: P ? P.entries : {}, hill: st.phase === 'open' ? 1 : st.hill, side: st.side, role: st.role })); } catch (x) { return; } location.href = '../live/?test=1'; return; }
		else if (has('link')) { var u = location.origin + location.pathname + '#b=' + b64e(JSON.stringify(pack(P))); if (navigator.clipboard) navigator.clipboard.writeText(u); st.msg = 'Link copied. Your teammates open it once and the plan is on their phone.'; }
		else if (has('file')) { var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([JSON.stringify(pack(P), null, 1)], { type: 'application/json' })); a.download = 'mw4hub-' + P.map + '-plan.json'; a.click(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 1000); return; }
		else if (has('del')) { if (!window.confirm('Delete \u201c' + P.name + '\u201d from this device? This cannot be undone.')) return; all = all.filter(function (x) { return x !== P; }); st.id = ''; save(); } else return;
		render(true);
	});
	root.addEventListener('change', function (ev) {
		var t = ev.target, v = t.value;
		if (t.hasAttribute('data-pb-map')) { st.map = v; st.id = ''; st.hill = 1; } else if (t.hasAttribute('data-pb-book')) { if (v === '+') { make(); save(); } else st.id = v; }
		else if (t.hasAttribute('data-pb-name')) { B().name = v.trim().slice(0, 40) || 'Team plan'; save(); }
		else if (t.hasAttribute('data-pb-f')) { var f = t.getAttribute('data-pb-f'), o = {}; o[f] = t.type === 'number' ? (v === '' ? null : Math.max(0, Math.min(60, +v))) : v.trim(); if (f === 'say') o.say = o.say.toUpperCase(); edit(o); }
		else if (t.hasAttribute('data-pb-open')) { var fl = t.files[0]; if (fl && fl.size < 1e6) fl.text().then(function (x) { try { add(JSON.parse(x)); } catch (e) { st.msg = 'That file is not a plan.'; } render(); }); return; } else return;
		render(true);
	});
	window.addEventListener('resize', fit);
	function fromLink() { var h = /^#b=([A-Za-z0-9_-]+)$/.exec(location.hash); if (!h) return; try { add(JSON.parse(b64d(h[1]))); } catch (e) { st.msg = 'That link could not be read.'; } history.replaceState(null, '', location.pathname); }
	fromLink(); window.addEventListener('hashchange', function () { fromLink(); render(); });
	render();
})();
