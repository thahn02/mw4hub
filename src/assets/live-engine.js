/* MW4 Hub - the live match engine: hill clock, spawn side, assignments and alerts. No page code in here, so it can be
   tested on its own (tools/test-live.js). Every time is worked out from one start stamp and the pauses, never by counting
   ticks, so sleep, tab switching and refreshes cannot make it drift. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.MW4Live = make(); })(typeof self !== 'undefined' ? self : this, function () {
	'use strict';
	var DUTIES = ['ar', 'flex', 'entry', 'sub'], PHASES = ['open', 'hold', 'rotate', 'break'];
	// When each job leaves if the plan gives no time of its own: seconds left on the hill. Main AR first, the hill player last.
	var LEAVE = { ar: 25, flex: 20, entry: 15, sub: 5 };
	function copy(o) { return JSON.parse(JSON.stringify(o)); }
	function next(S, patch) { var o = copy(S); Object.keys(patch).forEach(function (k) { o[k] = patch[k]; }); o.rev = (S.rev || 0) + 1; return o; }

	// ---------- the session ----------
	function create(o) {
		return { v: 1, id: o.id, map: o.map, rules: o.rules, side: o.side === 'b' ? 'b' : 'a', first: o.side === 'b' ? 'b' : 'a', start: null, paused: null, off: 0, order: null, orderAt: null, flips: 0, flipAt: 0, undo: null, quiet: 0, ended: false, rev: 1 };
	}
	function elapsed(S, now) { return S.start === null ? null : (S.paused !== null ? S.paused : now) - S.start - S.off; }
	function times(S, now, R, n) {
		var e = elapsed(S, now), len = R.hill * 1000;
		if (e === null) return null;
		if (e < 0) return { pre: true, elapsed: e, abs: -1, hill: 1, cycle: 1, left: Math.ceil(-e / 1000), ms: -e, next: 1 };
		var abs = Math.floor(e / len), ms = len - (e - abs * len);
		return { pre: false, elapsed: e, abs: abs, hill: abs % n + 1, cycle: Math.floor(abs / n) + 1, left: Math.ceil(ms / 1000), ms: ms, next: (abs + 1) % n + 1 };
	}
	function startNow(S, now) { return next(S, { start: now, off: 0, paused: null }); }
	function startIn(S, now, sec) { return next(S, { start: now + sec * 1000, off: 0, paused: null }); }
	// Put the clock on a hill with so many seconds left, staying in the cycle it is in.
	function place(S, now, R, n, hill, left) {
		var t = times(S, now, R, n), cyc = t && !t.pre ? t.cycle : 1, ref = S.paused !== null ? S.paused : now;
		left = Math.max(0.001, Math.min(R.hill, left));
		return next(S, { start: ref - (((cyc - 1) * n + hill) * R.hill - left) * 1000, off: 0 });
	}
	// + adds a second to what is left on the hill.
	function nudge(S, sec) { return next(S, { start: S.start + sec * 1000 }); }
	// "A new hill opened this moment": the nearest boundary becomes now.
	function newHill(S, now, R, n) {
		var t = times(S, now, R, n), ref = S.paused !== null ? S.paused : now, k = t.pre ? 0 : Math.max(0, Math.round(t.elapsed / (R.hill * 1000)));
		return next(S, { start: ref - k * R.hill * 1000, off: 0 });
	}
	function pause(S, now) { return S.paused !== null || S.start === null ? S : next(S, { paused: now }); }
	function resume(S, now) { return S.paused === null ? S : next(S, { off: S.off + (now - S.paused), paused: null }); }
	// Two presses within the guard count as one, so a double tap cannot flip back.
	var GUARD = 700;
	function flip(S, now) { return now - S.flipAt < GUARD ? S : next(S, { side: S.side === 'a' ? 'b' : 'a', flips: S.flips + 1, flipAt: now, undo: S.side, order: null }); }
	function undoFlip(S, now) { return S.undo === null ? S : next(S, { side: S.undo, undo: null, quiet: S.flips + 1, flips: S.flips + 1, flipAt: now - GUARD }); }
	// Hold, Break or Regroup from the caller lasts for the hill it was called on. The same one again clears it.
	function order(S, now, R, n, what) { var t = times(S, now, R, n), on = orderNow(S, t); return next(S, { order: on === what ? null : what, orderAt: t ? t.abs : null }); }
	function orderNow(S, t) { return S.order && t && S.orderAt === t.abs ? S.order : null; }
	function end(S) { return next(S, { ended: true }); }

	// ---------- assignments ----------
	// A playbook is a flat list of entries keyed "<hill>.<side>.<duty>.<phase>". rotate is leaving that hill for the next one.
	function key(hill, side, duty, phase) { return hill + '.' + side + '.' + duty + '.' + phase; }
	function find(books, hill, side, duty, phase) {
		for (var i = 0; i < books.length; i++) { var e = books[i] && books[i].entries && books[i].entries[key(hill, side, duty, phase)]; if (e) { var o = copy(e); o.src = books[i].kind || 'team'; return o; } }
		return null;
	}
	function general(duty, phase, t, names) {
		var P = 'P' + t.hill, N = 'P' + t.next;
		if (phase === 'open') return { say: 'BREAK P1', sub: { ar: 'Cover the way in', flex: 'Come from a second angle', entry: 'First in', sub: 'Trade the entry, then the hill' }[duty], src: 'timing' };
		if (phase === 'rotate') return { say: (duty === 'entry' ? 'CLEAR ' : 'ROTATE \u00b7 ') + N, sub: names && names[t.next - 1] || '', src: 'timing' };
		if (phase === 'break') return { say: 'BREAK ' + P, sub: { ar: 'Cover the way in', flex: 'Come from a second angle', entry: 'First in', sub: 'Trade the entry, then the hill' }[duty], src: 'timing' };
		return { say: { ar: 'PROTECT THE BACK', flex: 'WATCH THE OPEN LANE', entry: 'PRESSURE THE MAIN LANE', sub: 'HOLD ' + P }[duty], sub: { ar: 'Stop them spawning behind you', flex: 'Help the nearest teammate', entry: 'Do not push too far', sub: 'One in the hill is enough' }[duty], src: 'timing' };
	}
	function leaveAt(e, duty) { // seconds left on the hill when this job goes
		if (e && isFinite(e.leave) && e.leave !== null) return +e.leave;
		if (e && isFinite(e.travel) && e.travel !== null) return +e.travel + (+e.setup || 0);
		return LEAVE[duty];
	}
	// What one duty should do right now. o: { rules, hills, books, names, sides }
	function assign(S, now, duty, o) {
		var t = times(S, now, o.rules, o.hills);
		if (!t) return null;
		var ord = orderNow(S, t), rot = t.pre ? null : find(o.books, t.hill, S.side, duty, 'rotate'), leave = Math.min(o.rules.hill, leaveAt(rot, duty)), phase, e;
		if (ord === 'regroup') { phase = 'regroup'; e = { say: 'REGROUP', sub: 'Meet on the ' + (o.sides ? o.sides[S.side].name : 'spawn') + ' side, then go together', at: o.sides && o.sides[S.side].at, src: 'team' }; }
		else {
			phase = t.pre ? 'open' : ord === 'break' ? 'break' : ord === 'hold' ? 'hold' : t.ms <= leave * 1000 ? 'rotate' : 'hold';
			e = phase === 'rotate' ? rot : find(o.books, t.hill, S.side, duty, phase);
			if (!e) e = general(duty, phase, t, o.names);
		}
		var more = phase === 'hold' && !ord ? t.left - leave : null, line = e.say, sub = e.sub || '';
		if (more !== null && more <= 15 && more > 0) { line += ' \u00b7 ' + more + 's MORE'; sub = (rot && rot.hint) || 'Leave at ' + leave + 's' + (rot && rot.to ? ' for ' + rot.to : ' for P' + t.next); }
		return { t: t, phase: phase, order: ord, say: line, sub: sub, entry: e, src: e.src, leave: leave, goIn: more, side: S.side };
	}

	// ---------- alerts: one per intended action ----------
	// mem is kept by the page (and saved, so a refresh does not repeat an alert).
	function alerts(mem, S, now, duty, o) {
		var a = assign(S, now, duty, o), out = null;
		if (!a || S.ended) return null;
		if (mem.id !== S.id || mem.duty !== duty) { mem.id = S.id; mem.duty = duty; mem.done = {}; mem.flips = S.flips; mem.order = a.order; }
		var k = 'h' + a.t.abs, leaving = a.phase === 'rotate';
		if (S.flips !== mem.flips) { // a new side: whatever was pending is worked out again, and the new action goes out now
			mem.flips = S.flips;
			if (S.quiet !== S.flips) { out = { kind: 'flip', say: a.say, sub: a.sub }; if (leaving) mem.done[k] = 1; }
		} else if (a.order !== mem.order && a.order) out = { kind: 'order', say: a.say, sub: a.sub };
		mem.order = a.order;
		if (!out && leaving && !mem.done[k] && S.paused === null) { mem.done[k] = 1; out = { kind: 'rotate', say: a.say, sub: a.sub }; }
		return out;
	}

	// ---------- playbook checks ----------
	function check(books, hills, duties) {
		var bad = [], seen = {}, name = { ar: 'Main AR', flex: 'Flex', entry: 'Entry SMG', sub: 'Second SMG' };
		if (duties) DUTIES.forEach(function (d) { if (!Object.keys(duties).some(function (r) { return duties[r] === d; })) bad.push('Nobody has the ' + name[d] + ' job.'); });
		for (var h = 1; h <= hills; h++) ['a', 'b'].forEach(function (s) {
			var who = {}, gone = [], pts = {};
			DUTIES.forEach(function (d) {
				['hold', 'rotate', 'break'].forEach(function (p) { if (!find(books, h, s, d, p)) (who[p] = who[p] || []).push(name[d]); });
				var r = find(books, h, s, d, 'rotate'); gone.push(leaveAt(r, d));
				if (r && r.at) { var c = r.at[0].toFixed(2) + ',' + r.at[1].toFixed(2); (pts[c] = pts[c] || []).push(name[d]); }
				if (r && r.leave !== null && isFinite(r.leave) && isFinite(r.travel) && r.travel !== null && +r.leave < +r.travel) bad.push('P' + h + ', side ' + s.toUpperCase() + ': the ' + name[d] + ' leaves with ' + r.leave + 's left but the route takes ' + r.travel + 's.');
				if (r && r.after && r.after === d) bad.push('P' + h + ', side ' + s.toUpperCase() + ': the ' + name[d] + ' is waiting on themselves.');
				if (r && r.after && r.after !== d) { var q = find(books, h, s, r.after, 'rotate'); if (q && q.after === d && !seen[h + s + d]) { seen[h + s + r.after] = 1; bad.push('P' + h + ', side ' + s.toUpperCase() + ': the ' + name[d] + ' and ' + name[r.after] + ' are each waiting for the other.'); } else if (leaveAt(r, d) > leaveAt(q, r.after)) bad.push('P' + h + ', side ' + s.toUpperCase() + ': the ' + name[d] + ' should follow the ' + name[r.after] + ' but leaves first.'); }
			});
			Object.keys(who).forEach(function (p) { bad.push('P' + h + ', side ' + s.toUpperCase() + ': no ' + p + ' plan for ' + who[p].join(', ') + '. Timing only.'); });
			if (Math.min.apply(null, gone) > 10) bad.push('P' + h + ', side ' + s.toUpperCase() + ': everyone is off the hill with ' + Math.min.apply(null, gone) + 's left.');
			Object.keys(pts).forEach(function (c) { if (pts[c].length > 1) bad.push('P' + h + ', side ' + s.toUpperCase() + ': ' + pts[c].join(' and ') + ' rotate to the same spot.'); });
		});
		return bad;
	}

	// ---------- reading saved or received data safely ----------
	function num(v, lo, hi) { v = +v; return isFinite(v) && v >= lo && v <= hi ? v : null; }
	function str(v, n) { return typeof v === 'string' ? v.slice(0, n) : ''; }
	function pt(p) { var x = Array.isArray(p) ? num(p[0], 0, 1) : null, y = Array.isArray(p) ? num(p[1], 0, 1) : null; return x === null || y === null ? null : [x, y]; }
	function cleanBook(b, map) {
		b = b && typeof b === 'object' ? b : {};
		var out = { v: 1, id: str(b.id, 24).replace(/[^a-z0-9]/gi, ''), map: str(map || b.map, 24).replace(/[^a-z0-9-]/g, ''), name: str(b.name, 40) || 'Team plan', kind: 'team', rev: num(b.rev, 0, 1e6) || 1, entries: {} };
		Object.keys(b.entries || {}).slice(0, 600).forEach(function (k) {
			if (!/^\d{1,2}\.[ab]\.(ar|flex|entry|sub)\.(open|hold|rotate|break)$/.test(k)) return;
			var e = b.entries[k] || {}, o = { say: str(e.say, 48), sub: str(e.sub, 80) };
			if (!o.say) return;
			['to', 'from', 'alt', 'hint'].forEach(function (f) { if (str(e[f], 60)) o[f] = str(e[f], 60); });
			['at', 'face'].forEach(function (f) { var p = pt(e[f]); if (p) o[f] = p; });
			if (Array.isArray(e.path)) { var ps = e.path.slice(0, 24).map(pt).filter(Boolean); if (ps.length > 1) o.path = ps; }
			['travel', 'setup', 'leave'].forEach(function (f) { if (e[f] === null || e[f] === undefined || e[f] === '') return; var v = num(e[f], 0, 60); if (v !== null) o[f] = v; });
			if (DUTIES.indexOf(e.after) >= 0) o.after = e.after;
			out.entries[k] = o;
		});
		return out;
	}
	function cleanSession(s) {
		s = s && typeof s === 'object' ? s : {};
		var n = function (v) { return v === null || v === undefined ? null : num(v, -1e15, 1e15); };
		if (!str(s.id, 24) || !str(s.map, 24)) return null;
		return { v: 1, id: str(s.id, 24).replace(/[^a-z0-9]/gi, ''), map: str(s.map, 24).replace(/[^a-z0-9-]/g, ''), rules: str(s.rules, 24).replace(/[^a-z0-9-]/g, ''), side: s.side === 'b' ? 'b' : 'a', first: s.first === 'b' ? 'b' : 'a', start: n(s.start), paused: n(s.paused), off: n(s.off) || 0, order: ['hold', 'break', 'regroup'].indexOf(s.order) >= 0 ? s.order : null, orderAt: n(s.orderAt), flips: n(s.flips) || 0, flipAt: n(s.flipAt) || 0, undo: s.undo === 'a' || s.undo === 'b' ? s.undo : null, quiet: n(s.quiet) || 0, ended: !!s.ended, rev: n(s.rev) || 1 };
	}
	// A state from the caller counts once and in order. A different match always replaces the old one.
	function newer(mine, theirs) { return !!theirs && (!mine || mine.id !== theirs.id || theirs.rev > mine.rev); }

	return { DUTIES: DUTIES, PHASES: PHASES, LEAVE: LEAVE, create: create, times: times, startNow: startNow, startIn: startIn, place: place, nudge: nudge, newHill: newHill, pause: pause, resume: resume, flip: flip, undoFlip: undoFlip, order: order, orderNow: orderNow, end: end, key: key, find: find, leaveAt: leaveAt, assign: assign, alerts: alerts, check: check, cleanBook: cleanBook, cleanSession: cleanSession, newer: newer };
});
