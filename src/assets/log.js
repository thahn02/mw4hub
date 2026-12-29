/* MW4 Hub - Match Log. Matches are kept in this browser (localStorage) and travel only inside a link the user shares. */
(function () {
	'use strict';
	var box = document.querySelector('[data-log]'), dataEl = document.getElementById('mw4-log-data');
	if (!box || !dataEl) return;
	var D;
	try { D = JSON.parse(dataEl.textContent); } catch (e) { return; }
	var KEY = 'mw4hub:log', MAX = 500, LINK_MAX = 100, MIN_GAMES = 3;
	var MAP = {};
	D.maps.forEach(function (m) { MAP[m.slug] = m; });

	function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
	function today() { var d = new Date(); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
	function clean(list) {
		var ids = {};
		return (Array.isArray(list) ? list : []).map(function (x) {
			x = x || {};
			var m = MAP[x.m], us = parseInt(x.u, 10), them = parseInt(x.t, 10);
			if (!m || m.modes.indexOf(x.k) < 0 || !(us >= 0 && us <= 999) || !(them >= 0 && them <= 999) || us === them || !/^\d{4}-\d{2}-\d{2}$/.test(x.d || '')) return null;
			var id = String(x.id || '').replace(/[^a-z0-9]/gi, '').slice(0, 16);
			if (!id || ids[id]) return null;
			ids[id] = 1;
			return { id: id, d: x.d, m: x.m, k: x.k, u: us, t: them, n: String(x.n || '').slice(0, 120) };
		}).filter(Boolean).sort(function (a, b) { return a.d < b.d ? 1 : (a.d > b.d ? -1 : 0); }).slice(0, MAX);
	}
	var saveFailed = false;
	function read() { try { return clean(JSON.parse(localStorage.getItem(KEY) || '[]')); } catch (e) { return []; } }
	function save() { try { localStorage.setItem(KEY, JSON.stringify(log)); saveFailed = false; } catch (e) { saveFailed = true; } }
	function b64e(str) { var by = new TextEncoder().encode(str), bin = ''; for (var i = 0; i < by.length; i++) bin += String.fromCharCode(by[i]); return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }
	function b64d(s) { var bin = atob(s.replace(/-/g, '+').replace(/_/g, '/')), by = new Uint8Array(bin.length); for (var i = 0; i < bin.length; i++) by[i] = bin.charCodeAt(i); return new TextDecoder().decode(by); }

	var log = read(), incoming = [], undo = null, msg = '', err = '';
	var q = new URLSearchParams(location.search);
	var form = { m: MAP[q.get('map')] ? q.get('map') : (log[0] ? log[0].m : D.maps[0].slug), k: q.get('mode') || (log[0] ? log[0].k : ''), u: '', t: '', d: today(), n: '' };
	function readLink() {
		var h = /^#l=([A-Za-z0-9_-]+)$/.exec(location.hash);
		if (!h) return;
		try {
			var have = {};
			log.forEach(function (x) { have[x.id] = 1; });
			incoming = clean(JSON.parse(b64d(h[1]))).filter(function (x) { return !have[x.id]; });
			if (!incoming.length) msg = 'You already have every match in that link.';
		} catch (e) { msg = 'That link could not be read.'; }
		history.replaceState(null, '', location.pathname + location.search);
	}
	readLink();

	function groups() {
		var g = {};
		log.forEach(function (x) {
			var id = x.m + ':' + x.k, r = g[id] || (g[id] = { m: x.m, k: x.k, w: 0, l: 0 });
			if (x.u > x.t) r.w++; else r.l++;
		});
		return Object.keys(g).map(function (id) { var r = g[id]; r.n = r.w + r.l; r.p = r.w / r.n; return r; }).sort(function (a, b) { return a.p - b.p || b.n - a.n; });
	}
	function pct(r) { return Math.round(r.p * 100) + '%'; }
	function games(n) { return n + (n === 1 ? ' match' : ' matches'); }
	function render() {
		var m = MAP[form.m];
		if (m.modes.indexOf(form.k) < 0) form.k = m.modes[0];
		var gs = groups(), weak = gs.filter(function (r) { return r.n >= MIN_GAMES && r.p < 0.5; })[0], w = log.filter(function (x) { return x.u > x.t; }).length;
		var h = '';
		if (incoming.length) h += '<div class="lo-stale"><p><b>This link has ' + games(incoming.length) + ' you do not have.</b> Adding them keeps everything already in your log.</p><button type="button" class="btn btn-sm btn-primary" data-lg-merge>Add ' + games(incoming.length) + '</button></div>';
		h += '<div class="lg-grid"><form class="card card-pad lg-form" data-lg-form novalidate><h3>Add a match</h3>' +
			'<label>Map<select name="m">' + D.maps.map(function (x) { return '<option value="' + esc(x.slug) + '"' + (x.slug === form.m ? ' selected' : '') + '>' + esc(x.name) + '</option>'; }).join('') + '</select></label>' +
			'<label>Mode<select name="k">' + m.modes.map(function (k) { return '<option value="' + k + '"' + (k === form.k ? ' selected' : '') + '>' + esc(D.modes[k]) + '</option>'; }).join('') + '</select></label>' +
			'<div class="lg-score"><label>Us<input name="u" type="number" inputmode="numeric" min="0" max="999" value="' + esc(form.u) + '"></label><label>Them<input name="t" type="number" inputmode="numeric" min="0" max="999" value="' + esc(form.t) + '"></label></div>' +
			'<label>Date<input name="d" type="date" value="' + esc(form.d) + '"></label><label>Note (optional)<input name="n" type="text" maxlength="120" value="' + esc(form.n) + '" placeholder="What decided it"></label>' +
			'<p class="lg-err" role="alert">' + esc(err) + '</p><button class="btn btn-primary" type="submit">Save match</button></form>';
		h += '<div class="lg-main"><section class="card card-pad"><div class="lg-top"><div><span class="eyebrow">Record</span><h3>' + (log.length ? w + ' won, ' + (log.length - w) + ' lost' : 'No matches yet') + '</h3></div>' +
			(log.length ? '<button type="button" class="btn btn-sm" data-lg-share>Copy link to share</button>' : '') + '</div>' +
			(weak ? '<p class="lg-weak">Practice <b>' + esc(MAP[weak.m].name + ' ' + D.modes[weak.k]) + '</b> next. You have won ' + weak.w + ' of ' + weak.n + '. <a href="../maps/' + esc(weak.m) + '/?mode=' + weak.k + '">Open the map</a></p>'
				: '<p class="muted">' + (log.length ? 'Once you have ' + MIN_GAMES + ' matches on a map and mode, your weakest one shows up here.' : 'Save your first match and your record by map and mode builds up here.') + '</p>') +
			(gs.length ? '<ul class="lg-bars">' + gs.map(function (r) { return '<li><span>' + esc(MAP[r.m].name) + ' <em>' + esc(D.modes[r.k]) + '</em></span><i aria-hidden="true"><b style="width:' + pct(r) + '"></b></i><span class="lg-num">' + r.w + '-' + r.l + ' <em>' + pct(r) + '</em></span></li>'; }).join('') + '</ul>' : '') +
			'<p class="lg-msg" role="status">' + esc(saveFailed ? 'This browser is blocking storage, so matches will be lost when you close the page.' : msg) + (undo ? ' <button type="button" class="lg-link" data-lg-undo>Undo</button>' : '') + '</p></section>' +
			(log.length ? '<section class="card card-pad"><h3>Matches</h3><ul class="lg-list">' + log.map(function (x) {
				var won = x.u > x.t, name = MAP[x.m].name + ' ' + D.modes[x.k] + ' ' + x.u + '-' + x.t;
				return '<li><span class="lg-res ' + (won ? 'is-w' : 'is-l') + '">' + (won ? 'Win' : 'Loss') + '</span><div><b>' + esc(MAP[x.m].name) + '</b> <span class="muted">' + esc(D.modes[x.k]) + '</span>' + (x.n ? '<p>' + esc(x.n) + '</p>' : '') + '</div><span class="lg-pts">' + x.u + '-' + x.t + '</span><time datetime="' + esc(x.d) + '">' + esc(x.d) + '</time><button type="button" class="lg-link" data-lg-del="' + esc(x.id) + '" aria-label="Delete ' + esc(name) + '">Delete</button></li>';
			}).join('') + '</ul></section>' : '') +
			'<p class="muted lg-hint">Matches are saved on this device only. To combine logs, copy the link and have a teammate open it.' + (log.length > LINK_MAX ? ' The link carries your newest ' + LINK_MAX + '.' : '') + '</p></div></div>';
		box.innerHTML = h;
	}
	box.addEventListener('input', function (e) { if (e.target.name && e.target.name in form) form[e.target.name] = e.target.value; });
	box.addEventListener('change', function (e) { if (e.target.name === 'm') { form.m = e.target.value; render(); box.querySelector('[name=m]').focus(); } });
	box.addEventListener('submit', function (e) {
		e.preventDefault();
		var us = form.u === '' ? NaN : +form.u, them = form.t === '' ? NaN : +form.t, ok = function (n) { return n >= 0 && n <= 999 && Math.floor(n) === n; };
		err = !ok(us) || !ok(them) ? 'Enter both scores as whole numbers.' : us === them ? 'The scores are level. Enter the final score.' : !/^\d{4}-\d{2}-\d{2}$/.test(form.d) ? 'Pick a date.' : '';
		if (err) { render(); box.querySelector('[name=u]').focus(); return; }
		log = clean([{ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6), d: form.d, m: form.m, k: form.k, u: us, t: them, n: form.n.trim() }].concat(log));
		save(); undo = null; msg = 'Match saved.'; form.u = form.t = form.n = '';
		render(); box.querySelector('[name=u]').focus();
	});
	box.addEventListener('click', function (e) {
		var b = e.target.closest('button');
		if (!b) return;
		if (b.hasAttribute('data-lg-del')) {
			undo = log.filter(function (x) { return x.id === b.getAttribute('data-lg-del'); })[0];
			log = log.filter(function (x) { return x !== undo; }); save(); msg = 'Match deleted.'; render();
			box.querySelector('[data-lg-undo]').focus();
		} else if (b.hasAttribute('data-lg-undo')) { log = clean([undo].concat(log)); undo = null; save(); msg = 'Match restored.'; render(); }
		else if (b.hasAttribute('data-lg-merge')) { var n = incoming.length; log = clean(incoming.concat(log)); incoming = []; undo = null; save(); msg = games(n) + ' added.'; render(); }
		else if (b.hasAttribute('data-lg-share')) {
			var u = location.origin + location.pathname + '#l=' + b64e(JSON.stringify(log.slice(0, LINK_MAX)));
			var done = function () { msg = 'Link copied.'; render(); }, fail = function () { window.prompt('Copy this link', u); };
			if (navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(u).then(done, fail); else fail();
		}
	});
	window.addEventListener('hashchange', function () { readLink(); render(); });
	render();
})();
