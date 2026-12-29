#!/usr/bin/env node
/* Tests the live match engine on its own: node tools/test-live.js */
'use strict';
const L = require('../src/assets/live-engine.js'), demo = require('../data/live-demo.json');
let n = 0; const bad = [];
const ok = (v, what) => { n++; if (!v) bad.push(what); };
const eq = (a, b, what) => ok(JSON.stringify(a) === JSON.stringify(b), what + ': got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b));
const T0 = 1800000000000, R = { hill: 60 };
const book = L.cleanBook(demo.book, 'demo'), o = { rules: R, hills: 5, books: [book], names: ['One', 'Two', 'Three', 'Four', 'Five'], sides: demo.sides };
const at = (S, left, hill, cyc) => S.start + S.off + (((cyc || 1) - 1) * 5 + hill) * 60000 - left * 1000; // the moment with `left` on a hill
const fresh = (side) => L.startNow(L.create({ id: 'm1', map: 'demo', rules: 'demo', side: side || 'a' }), T0);

// The fictional P2 to P3 plan: four devices, four instructions with 20 seconds left.
let S = fresh(), now = at(S, 20, 2);
eq(L.times(S, now, R, 5).left, 20, 'P2 shows 20');
const say = (st, t, d) => { const a = L.assign(st, t, d, o); return [a.say, a.sub]; };
eq(say(S, now, 'ar'), ['ROTATE NOW \u00b7 BACK GARAGE', 'Outer lane \u2192 watch rear stairs'], 'anchor at 20');
eq(say(S, now, 'sub'), ['HOLD P2 \u00b7 15s MORE', 'Leave at 5s via short door'], 'hill at 20');
eq(say(S, now, 'entry'), ['CLEAR P3 \u00b7 FRONT DOOR', 'Stop at first corner for trade'], 'entry at 20');
eq(say(S, now, 'flex'), ['COVER OUTER CROSS', 'Take mid after anchor crosses'], 'flex at 20');
eq(L.assign(S, at(S, 21, 2), 'ar', o).phase, 'hold', 'anchor is still holding at 21 (14 travel + 6 setup)');

// Flip at 17: same clock, new route for everyone, new action straight away.
now = at(S, 17, 2);
let F = L.flip(S, now);
eq([F.side, F.start, F.off, F.first, L.times(F, now, R, 5).left, L.times(F, now, R, 5).hill, L.times(F, now, R, 5).cycle], ['b', S.start, 0, 'a', 17, 2, 1], 'flip keeps the hill, timer, cycle and first spawn');
eq(say(F, now, 'ar'), ['ROTATE NOW \u00b7 REAR STAIRS', 'Service alley \u2192 watch back garage'], 'anchor after the flip');
eq(L.assign(F, now, 'ar', o).entry.path, book.entries['2.b.ar.rotate'].path, 'the route is the new one, not a mirror');
eq(say(F, now, 'sub'), ['HOLD P2 \u00b7 10s MORE', 'Leave at 7s via front door'], 'hill after the flip');
eq(say(F, now, 'entry')[0], 'CLEAR P3 \u00b7 SHORT DOOR', 'entry after the flip');
eq(say(F, now, 'flex')[0], 'COVER SERVICE ALLEY', 'flex after the flip');
eq(L.flip(F, now + 200), F, 'a double tap is one flip');
eq(L.flip(F, now + 900).side, 'a', 'a later press flips again');
const U = L.undoFlip(F, now + 300);
eq([U.side, U.undo, U.start], ['a', null, S.start], 'undo goes back and leaves the clock');
eq(L.undoFlip(U, now + 400), U, 'undo works once');

// A whole match through a second rotation, for every role on both sides: one alert per departure, never two.
const run = (S0, duty, from, to, events) => { let st = S0; const mem = {}, got = []; for (let t = from; t <= to; t += 250) { (events || []).filter((e) => e.t > t - 250 && e.t <= t).forEach((e) => { st = e.f(st, t); }); const a = L.alerts(mem, st, t, duty, o); if (a) got.push({ t, abs: L.times(st, t, R, 5).abs, left: L.times(st, t, R, 5).left, kind: a.kind, say: a.say }); } return { got, st }; };
['a', 'b'].forEach((side) => L.DUTIES.forEach((d) => {
	const s = fresh(side), r = run(s, d, T0, T0 + 11 * 60000 - 1);
	eq(r.got.map((g) => g.abs), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10], 'one departure alert per hill for ' + d + ' on side ' + side);
	ok(r.got.every((g) => g.kind === 'rotate'), 'only departures for ' + d);
}));
eq([0, 4, 5, 9, 10].map((a) => { const t = L.times(S, T0 + a * 60000, R, 5); return [t.hill, t.cycle, t.next, t.left]; }), [[1, 1, 2, 60], [5, 1, 1, 60], [1, 2, 2, 60], [5, 2, 1, 60], [1, 3, 2, 60]], 'the last hill leads back to P1 and the cycle counts up');
eq([4, 5, 6].map((c) => L.times(S, T0 + c * 60000, R, c).hill), [1, 1, 1], 'any number of hills works');

// Flips and alerts.
let r = run(S, 'ar', at(S, 24, 2), at(S, 1, 2), [{ t: at(S, 17, 2), f: (s, t) => L.flip(s, t) }]);
eq(r.got.map((g) => [g.kind, g.left, g.say]), [['rotate', 20, 'ROTATE NOW \u00b7 BACK GARAGE'], ['flip', 17, 'ROTATE NOW \u00b7 REAR STAIRS']], 'flip after leaving: the new action once, no repeat');
r = run(S, 'ar', at(S, 40, 2), at(S, 1, 2), [{ t: at(S, 30, 2), f: (s, t) => L.flip(s, t) }]);
eq(r.got.map((g) => [g.kind, g.left, g.say]).slice(1), [['rotate', 21, 'ROTATE NOW \u00b7 REAR STAIRS']], 'flip before leaving: the old alert is dropped and the new time (15 + 6) is used');
r = run(S, 'sub', at(S, 10, 2), at(S, 1, 2), [{ t: at(S, 6, 2), f: (s, t) => L.flip(s, t) }]);
eq(r.got.map((g) => [g.kind, g.left]), [['flip', 6]], 'if the new departure time has passed, the new action goes out at once');
r = run(S, 'ar', at(S, 24, 2), at(S, 1, 2), [{ t: at(S, 17, 2), f: (s, t) => L.flip(s, t) }, { t: at(S, 15, 2), f: (s, t) => L.undoFlip(s, t) }]);
eq(r.got.map((g) => g.kind), ['rotate', 'flip'], 'undo is quiet');
r = run(S, 'ar', at(S, 5, 2), at(S, 50, 3), [{ t: at(S, 0, 2), f: (s, t) => L.flip(s, t) }]);
eq([r.got.map((g) => g.kind), L.times(r.st, at(S, 50, 3), R, 5).hill, L.times(r.st, at(S, 50, 3), R, 5).left], [['rotate', 'flip'], 3, 50], 'a flip on the hill boundary');

// Clock corrections.
now = at(S, 30, 2);
eq([1, -1].map((d) => { const x = L.nudge(S, d), t = L.times(x, now, R, 5); return [t.left, t.hill, t.cycle, x.side]; }), [[31, 2, 1, 'a'], [29, 2, 1, 'a']], 'sync by a second');
r = run(S, 'ar', at(S, 22, 2), at(S, 1, 2), [{ t: at(S, 19, 2), f: (s) => L.nudge(s, 3) }, { t: at(S, 12, 2), f: (s) => L.nudge(s, -2) }]);
eq(r.got.length, 1, 'sync back over the departure time does not alert twice');
eq([at(S, 4, 2), at(S, 57, 3)].map((x) => { const t = L.times(L.newHill(S, x, R, 5), x, R, 5); return [t.hill, t.left]; }), [[3, 60], [3, 60]], 'new hill now, a little early or late');
const second = at(S, 33, 2, 2), P = L.place(L.flip(S, second), second, R, 5, 4, 33), pt = L.times(P, second, R, 5);
eq([pt.hill, pt.left, pt.cycle, P.side], [4, 33, 2, 'b'], 'picking a hill by hand keeps the cycle and side');
const late = L.place(L.create({ id: 'x', map: 'demo', rules: 'demo', side: 'b' }), T0, R, 5, 3, 41), lt = L.times(late, T0, R, 5);
eq([lt.hill, lt.left, lt.cycle, late.side], [3, 41, 1, 'b'], 'late join');
const cd = L.startIn(L.create({ id: 'x', map: 'demo', rules: 'demo' }), T0, 15);
eq([L.times(cd, T0, R, 5).pre, L.times(cd, T0, R, 5).left, L.assign(cd, T0, 'entry', o).phase, L.times(cd, T0 + 15000, R, 5).hill], [true, 15, 'open', 1], 'kickoff countdown runs into P1');

// Pause, sleep, refresh.
let p = L.pause(S, at(S, 30, 2)); eq(L.times(p, at(S, 30, 2) + 90000, R, 5).left, 30, 'paused time does not run');
eq(L.times(L.nudge(p, 1), T0 + 9e6, R, 5).left, 31, 'sync works while paused');
p = L.resume(p, at(S, 30, 2) + 90000); eq([L.times(p, at(S, 30, 2) + 95000, R, 5).left, L.times(p, at(S, 30, 2) + 95000, R, 5).hill], [25, 2], 'resume carries on');
const slept = L.cleanSession(JSON.parse(JSON.stringify(S))); eq(slept, S, 'a saved match loads back the same');
eq([L.times(slept, T0 + 7.5 * 60000, R, 5).hill, L.times(slept, T0 + 7.5 * 60000, R, 5).left], [3, 30], 'after sleeping for minutes the clock is still right');
{ const mem = {}; L.alerts(mem, S, at(S, 40, 2), 'ar', o); eq((L.alerts(mem, S, at(S, 12, 4), 'ar', o) || {}).kind, 'rotate', 'waking up late gives the current action once'); eq(L.alerts(mem, S, at(S, 11, 4), 'ar', o), null, 'and not again'); const saved = JSON.parse(JSON.stringify(mem)); eq(L.alerts(saved, S, at(S, 10, 4), 'ar', o), null, 'a refresh does not repeat it'); }

// Orders.
now = at(S, 18, 2);
const B = L.order(S, now, R, 5, 'break'); eq([L.assign(B, now, 'entry', o).phase, L.assign(B, at(S, 55, 3), 'entry', o).phase, L.orderNow(L.order(B, now, R, 5, 'break'), L.times(B, now, R, 5))], ['break', 'hold', null], 'an order lasts for its hill, and pressing it again clears it');
eq(L.assign(L.order(S, now, R, 5, 'hold'), now, 'ar', o).phase, 'hold', 'Hold keeps everyone in place');
eq(L.assign(L.order(S, now, R, 5, 'regroup'), now, 'ar', o).sub.includes('Dock'), true, 'Regroup names the reported side');

// Missing plans fall back to timing and general duties, and say so.
eq([L.assign(S, at(S, 40, 4), 'ar', o).src, L.assign(S, at(S, 25, 4), 'ar', o).phase, L.assign(S, at(S, 26, 4), 'ar', o).phase], ['timing', 'rotate', 'hold'], 'timing-only fallback');

// Team updates count once and in order.
eq([L.newer(S, F), L.newer(F, S), L.newer(F, F), L.newer(null, S), L.newer(F, L.create({ id: 'other', map: 'demo' }))], [true, false, false, true, true], 'updates in order');
eq([L.cleanSession({ id: 'a', map: '<b>', start: 'x', side: 'z', rev: '5' }).map, L.cleanSession({})], ['b', null], 'received data is cleaned');
eq(Object.keys(L.cleanBook({ entries: { 'x': { say: 'a' }, '1.a.ar.hold': { say: 'OK', at: [2, 0], travel: 'no' } } }, 'demo').entries['1.a.ar.hold']), ['say', 'sub'], 'a bad playbook is cleaned');

// Playbook checks.
const e = {}; for (let h = 1; h <= 2; h++) ['a', 'b'].forEach((s) => L.DUTIES.forEach((d) => ['hold', 'rotate', 'break'].forEach((ph) => { e[L.key(h, s, d, ph)] = { say: 'X' }; })));
eq(L.check([{ entries: e }], 2, { ar: 'ar', flex: 'flex', entry: 'entry', sub: 'sub' }), [], 'a full plan has no warnings');
const w = JSON.parse(JSON.stringify(e)); delete w['1.a.flex.hold']; ['ar', 'flex', 'entry', 'sub'].forEach((d) => { w['2.b.' + d + '.rotate'].leave = 20; }); w['1.b.ar.rotate'].after = 'flex'; w['1.b.flex.rotate'].after = 'ar'; w['2.a.ar.rotate'].at = [0.5, 0.5]; w['2.a.sub.rotate'].at = [0.5, 0.5];
const c = L.check([{ entries: w }], 2, { ar: 'ar', flex: 'ar', entry: 'entry', sub: 'sub' }).join('\n');
[/Nobody has the Flex job/, /P1, side A: no hold plan for Flex/, /P2, side B: everyone is off the hill with 20s left/, /waiting for the other/, /Main AR and Second SMG rotate to the same spot/].forEach((x) => ok(x.test(c), 'check finds ' + x));

console.log(bad.length ? 'FAILED (' + bad.length + ' of ' + n + '):\n  ' + bad.join('\n  ') : 'Live engine: all ' + n + ' tests passed.');
process.exit(bad.length ? 1 : 0);
