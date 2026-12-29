/* MW4 Hub - sharing stats with teammates, device to device. There is no account system and no server holding stats, so the
   player's own device is the gatekeeper: it answers each request itself, after checking who is asking (a signature from a
   key that never leaves that person's browser, tied to this very connection) and what this player ticked for them, read
   fresh every time. A team code only lets people find each other. Shared stats are held in memory by the viewer and dropped
   when access ends. */
(function () {
	'use strict';
	var S = window.MW4Stats, HOLD = 15 * 60000;
	function hex(b) { return Array.prototype.map.call(new Uint8Array(b), function (x) { return ('0' + x.toString(16)).slice(-2); }).join(''); }
	function b64(b) { return btoa(String.fromCharCode.apply(null, new Uint8Array(b))); }
	function un64(s) { return Uint8Array.from(atob(String(s).slice(0, 400)), function (c) { return c.charCodeAt(0); }); }
	function rnd(n) { var a = new Uint8Array(n); crypto.getRandomValues(a); return hex(a); }
	var ALG = { name: 'ECDSA', namedCurve: 'P-256' }, SIG = { name: 'ECDSA', hash: 'SHA-256' };
	function print(raw) { return crypto.subtle.digest('SHA-256', raw).then(function (d) { return hex(d).slice(0, 32); }); }
	// The key pair lives in this browser's database and is marked non-extractable: no script can read the private half.
	function identity() {
		return new Promise(function (ok, no) { var r = indexedDB.open('mw4hub', 1); r.onupgradeneeded = function () { r.result.createObjectStore('keys'); }; r.onsuccess = function () { ok(r.result); }; r.onerror = function () { no(r.error); }; }).then(function (db) {
			function tx(mode, f) { return new Promise(function (ok, no) { var t = db.transaction('keys', mode), q = f(t.objectStore('keys')); t.oncomplete = function () { ok(q.result); }; t.onerror = function () { no(t.error); }; }); }
			return tx('readonly', function (s) { return s.get('me'); }).then(function (k) { return k || crypto.subtle.generateKey(ALG, false, ['sign', 'verify']).then(function (n) { return tx('readwrite', function (s) { return s.put(n, 'me'); }).then(function () { return n; }); }); });
		}).then(function (k) { return crypto.subtle.exportKey('raw', k.publicKey).then(function (raw) { return print(raw).then(function (fp) { return { key: k.privateKey, pub: b64(raw), fp: fp }; }); }); });
	}
	// Both ends of the encrypted link, so a signature cannot be carried over to another connection by the relay.
	function binding(x) { var pc = x.peerConnection, g = function (d) { var m = /a=fingerprint:(\S+ \S+)/i.exec(d && d.sdp || ''); return m ? m[1].toUpperCase() : ''; }, a = g(pc.localDescription), b = g(pc.remoteDescription); if (!a || !b) throw new Error('no link'); return [a, b].sort().join('|'); }

	window.MW4Share = function (o) {
		// o: key (storage), assets, data(scope), changed()
		var CH = o.chan || 'u', RM = CH === 'u' ? 'r' : 'w', SC = o.scopes || S.SCOPES; // each page type talks on its own channel, with the same people and ticks
		var me = null, peer = null, host = null, room = null, guests = [], near = {}, mates = {}, dials = {}, served = [], dead = false, up = false, state = 'off', timer = null, roomWait = 0;
		function blank() { return { code: '', tag: '', name: '', people: [] }; }
		function read() { try { var s = JSON.parse(localStorage.getItem(o.key)) || blank(); s.people = Array.isArray(s.people) ? s.people : []; return s; } catch (e) { return blank(); } }
		function write(f) { var s = read(); f(s); try { localStorage.setItem(o.key, JSON.stringify(s)); } catch (e) { /* full: nothing is granted that was not saved */ } access(); o.changed(); }
		function opts() { return window.MW4_PEER || {}; }
		function lib(cb) { if (window.Peer) return cb(); var s = document.createElement('script'); s.src = o.assets + 'vendor/peerjs.min.js'; s.onload = cb; s.onerror = function () { state = 'offline'; o.changed(); }; document.head.appendChild(s); }
		function person(fp) { return read().people.filter(function (p) { return p.fp === fp; })[0]; }
		function sign(role, x, a, b, d, l) { return new TextEncoder().encode(['mw4hub-stats-1', role, binding(x), a, b, d, l].join('|')); }
		function check(pub, fp, sig, text) { var raw = un64(pub); return print(raw).then(function (f) { if (f !== fp) return false; return crypto.subtle.importKey('raw', raw, ALG, false, ['verify']).then(function (k) { return crypto.subtle.verify(SIG, k, un64(sig), text); }); }).catch(function () { return false; }); }

		// ---------- answering: someone wants my stats ----------
		function answer(x) {
			var c = { x: x, who: null, has: {}, asked: {} }, mine = rnd(16), hi = null, stale = setTimeout(function () { if (!c.who) x.close(); }, 15000);
			if (served.length > 16) return x.close(); served.push(c);
			var gone = function () { clearTimeout(stale); served = served.filter(function (y) { return y !== c; }); }; x.on('close', gone); x.on('error', gone);
			x.on('data', function (d) {
				if (!d || typeof d !== 'object') return;
				if (d.t === 'hi' && !hi && /^[0-9a-f]{32}$/.test(d.fp) && /^[0-9a-f]{32}$/.test(d.n)) { hi = d; Promise.resolve().then(function () { return crypto.subtle.sign(SIG, me.key, sign('answer', x, d.n, mine, d.fp, me.fp)); }).then(function (s) { x.send({ t: 'hi', pub: me.pub, n: mine, sig: b64(s) }); }).catch(function () { x.close(); }); }
				else if (d.t === 'auth' && hi && !c.who) check(hi.pub, hi.fp, d.sig, sign('ask', x, hi.n, mine, hi.fp, me.fp)).then(function (yes) { if (!yes) return x.close(); clearTimeout(stale); c.who = hi.fp; SC.forEach(function (s) { give(c, s); }); });
				else if (d.t === 'get' && c.who && SC.indexOf(d.scope) >= 0) give(c, d.scope, d.arg && typeof d.arg === 'object' ? d.arg : undefined);
			});
		}
		// Every answer, and every update, goes through here, and here the player's choices are read again from storage.
		function give(c, scope, arg) {
			if (!c.who || !c.x.open) return;
			if (!S.allowed(read().people, c.who, scope)) { if (!arg) c.has[scope] = false; c.x.send({ t: 'no', scope: scope, arg: arg }); return; }
			if (!arg) c.has[scope] = true;
			// The answer may take a moment to fetch, so permission is read once more right before it leaves.
			Promise.resolve(o.data(scope, arg, c.who)).then(function (d) { if (!c.x.open) return; if (!S.allowed(read().people, c.who, scope) || d === null && arg) return c.x.send({ t: 'no', scope: scope, arg: arg }); c.x.send({ t: 'data', scope: scope, arg: arg, d: d, at: Date.now() }); }).catch(function () { /* nothing is sent */ });
		}
		function access() { served.forEach(function (c) { SC.forEach(function (s) { if (!c.who) return; var ok = S.allowed(read().people, c.who, s); if (ok !== !!c.has[s]) give(c, s); }); }); }
		function news() { served.forEach(function (c) { SC.forEach(function (s) { if (c.has[s]) give(c, s); }); }); }

		// ---------- asking: I want a teammate's stats ----------
		function dial(fp) {
			var t = dials[fp]; if (t && (t.x || Date.now() < t.wait)) return; t = dials[fp] = { x: null, wait: 0 };
			var x = peer.connect('mw4hub-' + CH + '-' + fp, { reliable: true }), n = rnd(16), ok = false; if (!x) return; t.x = x;
			var fail = function () { if (dials[fp] !== t) return; t.x = null; t.wait = Date.now() + 12000; clearTimeout(slow); var m = mates[fp]; if (m && m.up) { m.up = false; m.gone = Date.now(); o.changed(); } try { x.close(); } catch (e) { /* already closed */ } }, slow = setTimeout(function () { if (!ok) fail(); }, 12000);
			t.fail = fail; x.on('close', fail); x.on('error', fail);
			x.on('open', function () { x.send({ t: 'hi', fp: me.fp, pub: me.pub, n: n }); });
			x.on('data', function (d) {
				if (!d || typeof d !== 'object') return;
				if (d.t === 'hi' && !ok) check(d.pub, fp, d.sig, sign('answer', x, n, String(d.n), me.fp, fp)).then(function (yes) { if (!yes) return fail(); ok = true; clearTimeout(slow); mates[fp] = mates[fp] || { d: {} }; mates[fp].up = true; mates[fp].gone = 0; return crypto.subtle.sign(SIG, me.key, sign('ask', x, n, String(d.n), me.fp, fp)).then(function (s) { x.send({ t: 'auth', sig: b64(s) }); o.changed(); }); }).catch(fail);
				else if (ok && d.t === 'data' && SC.indexOf(d.scope) >= 0) { mates[fp].at = Date.now(); if (d.arg) { if (o.got) o.got(fp, d.scope, d.arg, d.d); } else { mates[fp].d[d.scope] = d.d; o.changed(); } }
				else if (ok && d.t === 'no') { if (d.arg) { if (o.got) o.got(fp, d.scope, d.arg, null); } else { delete mates[fp].d[d.scope]; o.changed(); } }
			});
		}

		// ---------- the room: finding each other ----------
		function list() { var s = read(), a = guests.filter(function (g) { return g.id; }).map(function (g) { return g.id; }); a.push({ fp: me.fp, name: s.name }); return a.slice(0, 16); }
		function who(a) { near = {}; (Array.isArray(a) ? a : []).slice(0, 16).forEach(function (p) { if (p && /^[0-9a-f]{32}$/.test(p.fp) && p.fp !== me.fp) near[p.fp] = { name: String(p.name || '').slice(0, 24) }; }); o.changed(); mind(); }
		function shout() { var a = list(); guests.forEach(function (g) { if (g.x.open) g.x.send({ t: 'who', list: a }); }); who(a); }
		function open(code) {
			var h = host = new window.Peer('mw4hub-' + RM + '-' + code, opts()); h.on('open', function () { state = 'on'; shout(); });
			h.on('connection', function (x) { if (guests.length > 15) return x.close(); var g = { x: x, id: null }; guests.push(g); var bye = function () { guests = guests.filter(function (y) { return y !== g; }); shout(); }; x.on('close', bye); x.on('error', bye); x.on('data', function (d) { if (d && d.t === 'me' && /^[0-9a-f]{32}$/.test(d.fp)) { g.id = { fp: d.fp, name: String(d.name || '').slice(0, 24) }; shout(); } }); });
			h.on('error', function () { if (host === h) { host = null; guests = []; roomWait = Date.now() + 1500; } h.destroy(); });
		}
		function enter(code) {
			var x = room = peer.connect('mw4hub-' + RM + '-' + code, { reliable: true }), t = setTimeout(function () { if (!x.open) lost(); }, 10000); if (!x) { room = null; return; }
			var lost = function () { clearTimeout(t); if (room === x) { room = null; roomWait = Date.now() + 1000 + Math.random() * 3000; } }; x.lost = lost; x.on('close', lost); x.on('error', lost);
			x.on('open', function () { clearTimeout(t); state = 'on'; x.send({ t: 'me', fp: me.fp, name: read().name }); o.changed(); }); x.on('data', function (d) { if (d && d.t === 'who') who(d.list); });
		}
		function mind() {
			if (dead || !up) return; var s = read();
			if (s.code && !host && !room && Date.now() > roomWait) enter(s.code);
			var all = {}; Object.keys(near).forEach(function (k) { all[k] = 1; }); s.people.forEach(function (p) { if (!p.off) all[p.fp] = 1; }); s.people.forEach(function (p) { if (p.off) delete all[p.fp]; }); Object.keys(all).forEach(dial);
			Object.keys(mates).forEach(function (k) { if (!mates[k].up && mates[k].gone && Date.now() - mates[k].gone > HOLD) { delete mates[k]; o.changed(); } });
		}
		function connect() {
			if (dead) return; var p = peer = new window.Peer('mw4hub-' + CH + '-' + me.fp, opts());
			p.on('open', function () { up = true; state = read().code ? 'finding' : 'on'; o.changed(); mind(); });
			p.on('connection', function (x) { x.on('open', function () { answer(x); }); });
			p.on('disconnected', function () { if (dead || p.destroyed) return; state = 'offline'; o.changed(); setTimeout(function () { if (!dead && !p.destroyed && p.disconnected) p.reconnect(); }, 3000); });
			p.on('error', function (e) {
				if (e.type === 'peer-unavailable') { var m = new RegExp('mw4hub-([' + RM + CH + '])-(\\S+)').exec(e.message || ''); if (m && m[1] === CH && dials[m[2]] && dials[m[2]].fail) dials[m[2]].fail(); else if (m && m[1] === RM && room) { room.lost(); if (read().code === m[2] && !host) open(m[2]); } return; }
				if (e.type === 'webrtc') return; up = false; state = 'offline'; o.changed(); setTimeout(function () { if (!dead && peer === p) { p.destroy(); connect(); } }, 4000);
			});
		}
		function begin() {
			if (timer || dead) return; if (!window.crypto || !crypto.subtle || !window.indexedDB || !window.RTCPeerConnection) { state = 'cannot'; return o.changed(); } state = 'starting'; timer = setInterval(mind, 2500);
			var go = function () { return identity().then(function (id) { me = id; o.changed(); lib(connect); }).catch(function () { state = 'cannot'; o.changed(); }); };
			// One tab per browser does the talking, so two open tabs do not fight over the same address.
			if (navigator.locks) { state = 'other-tab'; navigator.locks.request('mw4hub-share' + (CH === 'u' ? '' : CH) + (window.MW4_LOCK || ''), function () { if (dead) return; state = 'starting'; o.changed(); go(); return new Promise(function () { /* held while this tab is open */ }); }); } else go();
		}
		function stopRoom() { if (host) { host.destroy(); host = null; } if (room) { var x = room; room = null; x.close(); } guests = []; near = {}; }
		window.addEventListener('storage', function (e) { if (e.key === o.key) { access(); o.changed(); } });
		window.addEventListener('pagehide', function () { [host, peer].forEach(function (p) { if (p) p.destroy(); }); });
		if (read().code || read().people.some(function (p) { return !p.off; })) begin();
		return {
			ask: function (fp, scope, arg) { var t = dials[fp]; if (!t || !t.x || !t.x.open || !mates[fp] || !mates[fp].up) return false; t.x.send({ t: 'get', scope: scope, arg: arg }); return true; },
			read: read, begin: begin, news: news, state: function () { return state; }, me: function () { return me; }, near: function () { return near; }, mates: function () { return mates; }, person: person,
			join: function (code, tag, name) { stopRoom(); write(function (s) { s.code = code; s.tag = tag; s.name = name; }); begin(); roomWait = 0; mind(); },
			leave: function () { stopRoom(); write(function (s) { s.code = ''; s.tag = ''; }); },
			approve: function (fp) { var n = (near[fp] || {}).name || 'Teammate'; write(function (s) { s.people = s.people.filter(function (p) { return p.fp !== fp; }).concat([{ fp: fp, name: n, ok: true, g: { summary: false, log: false, session: false, review: false } }]).slice(-24); }); if (dials[fp]) dials[fp].wait = 0; mind(); },
			grant: function (fp, scope, on) { write(function (s) { s.people.forEach(function (p) { if (p.fp === fp && p.ok) p.g[scope] = !!on; }); }); },
			// Removing someone ends both directions at once: they are cut off, and what they shared is dropped here.
			remove: function (fp) { write(function (s) { s.people.forEach(function (p) { if (p.fp === fp) { p.ok = false; p.off = true; p.g = {}; } }); }); served.filter(function (c) { return c.who === fp; }).forEach(function (c) { setTimeout(function () { c.x.close(); }, 200); }); delete mates[fp]; if (dials[fp] && dials[fp].x) dials[fp].x.close(); delete dials[fp]; o.changed(); },
			stopAll: function () { write(function (s) { s.people.forEach(function (p) { p.g = {}; }); }); },
		};
	};
})();
