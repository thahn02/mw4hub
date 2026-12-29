/* Tests for the game review engine and the minimap reader: node tools/test-review.js. Every match here is made up
   (tools/review-fixture.js), so these prove the logic, not accuracy on real footage. */
'use strict';
const E = require('../src/assets/review-engine.js'), V = require('../src/assets/review-vision.js'), FX = require('./review-fixture.js'), bad = []; let n = 0;
const ok = (v, m) => { n++; if (!v) bad.push(m); }, eq = (a, b, m) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(m + ': got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b)); };
const fresh = () => E.create({ id: 'fx', map: 'demo', mode: 'hp', names: FX.names() }), who = (S, id) => S.filter((p) => p.id === id)[0], rows = (o) => { const R = fresh(); const r = E.importJSON(R, JSON.stringify({ rows: FX.rows(o) }), 'fixture'); if (r.bad.length) bad.push('fixture import: ' + r.bad[0]); return R; };
const stats = { };

// ---------- the 42.000 / 45.000 test ----------
{
	const P = E.prep(rows()), at = (t) => who(E.stateAt(P, t), 'u1'), pts = (s) => s.route.reduce((k, g) => k + g.pts.length, 0);
	const a = at(41999); ok(a.st === 'alive' && a.life === 1 && pts(a) > 100 && a.known, 'route is there at 41.999');
	const b = at(42000); eq([b.st, b.route.length, b.known, b.face, !!b.mark], ['dead', 0, false, null, true], 'at 42.000 the route and arrow are gone and the death is marked');
	ok(Math.hypot(b.mark.x - 0.40, b.mark.y - 0.62) < 0.01, 'the mark is where they died'); ok(!at(43600).mark && at(43400).mark, 'the mark is brief'); eq(at(44999).st, 'dead', 'still dead at 44.999');
	const c = at(45000); eq([c.st, c.life, c.route.length, c.route[0] && c.route[0].pts, c.x, c.y], ['alive', 2, 1, [[0.1, 0.8]], 0.1, 0.8], 'at 45.000 a new route starts as one point at the respawn');
	const d = at(52000); ok(d.route.every((g) => g.pts.every((p) => Math.hypot(p[0] - 0.40, p[1] - 0.62) > 0.15)), 'the death is never joined to the respawn');
	const seq = [41999, 42000, 45000, 41999, 10, 45000, 42000, 89000, 41999].map((t) => JSON.stringify(at(t))); eq([seq[0] === seq[3], seq[3] === seq[8], seq[1] === seq[6], seq[2] === seq[5]], [true, true, true, true], 'seeking back and forth gives the same picture every time');
	ok(JSON.stringify(a) === seq[0], 'earlier lives are kept for rewind');
	FX.IDS.filter((id) => ['u1', 't2', 'u4'].indexOf(id) < 0).forEach((id) => { const x = who(E.stateAt(P, 41999), id), y = who(E.stateAt(P, 42000), id), z = who(E.stateAt(P, 45000), id); ok(x.route.length === 1 && y.route.length === 1 && z.route.length === 1 && pts(y) >= pts(x) && pts(z) > pts(y) && z.life === 1, id + ' keeps one unbroken route through another player\u2019s death'); });
	// playing to T and jumping to T are the same thing
	let run = ''; for (let t = 0; t <= 61000; t += 33) run = JSON.stringify(E.stateAt(P, t)); eq(run === JSON.stringify(E.stateAt(P, 60984)), true, 'play and seek agree');
	FX.IDS.forEach((id) => { [5000, 30000, 61000, 88000].forEach((t) => { const s = who(E.stateAt(P, t), id); if (s.known) { const g = s.route[s.route.length - 1], l = g.pts[g.pts.length - 1]; ok(Math.abs(l[0] - s.x) < 1e-3 && Math.abs(l[1] - s.y) < 1e-3, 'the route ends at the player, never ahead: ' + id + ' ' + t); } }); });
	// facing is its own thing
	const u2a = who(E.stateAt(P, 69000), 'u2'), u2b = who(E.stateAt(P, 71000), 'u2'); ok(u2b.x < u2a.x && u2b.face === 0 && u2a.face === 0, 'moving west while aiming north still points north');
	const blind = who(E.stateAt(P, 55000), 't1'); eq([blind.known, blind.face], [true, null], 'unknown facing: position yes, arrow no');
	const up = who(E.stateAt(P, 45000), 'u3'), down = who(E.stateAt(P, 45000), 't4'); eq([up.floor, down.floor, Math.hypot(up.x - down.x, up.y - down.y) < 0.01], [1, 0, true], 'stacked floors stay apart');
	eq(who(E.stateAt(P, 61000), 'u1').team + who(E.stateAt(P, 61000), 't1').team, 'usthem', 'teams keep their identity after sides switch');
	const st = E.status(P); eq([st.complete, st.why], [true, []], 'full evidence is complete'); eq(E.coverage(P, 'u1').gap, 0, 'time spent dead is not a gap');
	const v = E.validate(P, truthSet(250), null); ok(v.posMax < 0.002 && v.coverage === 1 && v.eventsFound === 3 && v.timeMax === 0, 'an exact track validates exactly'); stats.exact = v;
}
function truthSet(step) { const s = []; FX.IDS.forEach((id) => { for (let t = 0; t <= FX.D; t += step) { const x = FX.truth(id, t); if (x.alive) s.push({ pid: id, t, x: x.x, y: x.y, face: x.face }); } }); return { samples: s, events: FX.KILLS.map((k) => ({ type: 'kill', a: k.a, b: k.b, t: k.t })) }; }

// ---------- eight recordings ----------
function fromRecordings(o) { const R = fresh(); R.sources = FX.recordings(o); E.build(R); return R; }
{
	const R = fromRecordings(), P = E.prep(R), kills = P.events.filter((e) => e.type === 'kill'); eq([kills.length, kills.every((k) => k.src.length === 8)], [3, true], '24 kill-feed readings are 3 kills');
	ok(R.sources.every((s) => E.synced(s).ok) && R.sources.slice(1).every((s) => s.sync.anchors.length === 3), 'every recording finds the match clock from shared kills');
	const v = E.validate(P, truthSet(500)); stats.eight = v; ok(v.posMean < 0.01 && v.posP95 < 0.02 && v.coverage > 0.97 && v.eventsFound === 3 && v.timeMax <= 300 && v.angMean < 6, 'eight recordings rebuild the match: ' + JSON.stringify(v));
	ok(E.prep(R).conflicts.length === 0, 'no disagreements');
	ok(E.status(P).why.some((w) => /respawn/.test(w)) && !E.status(P).complete, 'respawn times read from video are estimates, and the review says so');
	const off = fromRecordings({ offsets: [3000, 61000, 0, 8100, 1500, 12000, 700, 4400], rates: [1, 1.0015] }), s1 = E.synced(off.sources[1]); ok(!s1.drift && E.validate(E.prep(off), truthSet(500)).posP95 < 0.02, 'a recording that starts a minute off and runs slightly fast still lines up: ' + JSON.stringify(s1));
	ok(E.synced(fromRecordings({ rates: [1, 1.02] }).sources[1]).drift, 'real drift is flagged');
	const part = fromRecordings({ only: ['u1', 'u2', 'u3', 't1', 't3'] }), PP = E.prep(part), sp = E.status(PP); ok(!sp.complete && ['Hill', 'Harbor', 'Ghostly'].every((nm) => sp.why.some((w) => w.indexOf(nm + ': nothing recorded') === 0)) && E.stateAt(PP, 30000).filter((p) => p.known).length === 5, 'a partial import plays, shows its gaps and is never called complete');
	// reprocessing one recording keeps fixes and notes
	E.edit(R, { type: 'set', pid: 'u2', s: [30000, 0.9, 0.9, 0, 45, 'c', '', 0, 1, 0] }); R.comments = E.notes([{ id: 'c1', by: { name: 'Coach' }, at: 1, ed: 1, t: 30000, text: 'Why here?' }]); R.sources[1].raw.pos.forEach((p) => { p[1] += 0.001; }); E.build(R);
	const s = who(E.stateAt(E.prep(R), 30000), 'u2'); eq([s.x, s.y, s.face, R.comments.length, R.edits.length], [0.9, 0.9, 45, 1, 1], 'a fix and a note survive re-reading the recording');
	eq(E.undo(R).type, 'set', 'undo'); ok(Math.abs(who(E.stateAt(E.prep(R), 30000), 'u2').x - FX.truth('u2', 30000).x) < 0.02, 'and the recording\u2019s own reading is back');
}

// ---------- gaps, jumps, floors, walls, cuts ----------
{
	const mk = (samples, extra) => { const R = E.create({ id: 'g', map: 'demo', mode: 'hp' }); R.tracks.u1 = samples.map((s) => E.sample([s[0], s[1], s[2], s[3] || 0, 0, 'o', s[4] || 'a', 0, 1, 0])); Object.assign(R.meta, extra || {}); return R; }, route = (R, t) => who(E.stateAt(E.prep(R), t), 'u1').route.map((g) => g.k + g.pts.length).join(' ');
	eq(route(mk([[0, 0.1, 0.1], [250, 0.11, 0.1], [1500, 0.2, 0.1], [1750, 0.21, 0.1]]), 1750), 'o2 e2 o2', 'a short believable hole is bridged, and drawn as estimated');
	eq(route(mk([[0, 0.1, 0.1], [250, 0.11, 0.1], [2000, 0.2, 0.1], [2250, 0.21, 0.1]]), 2250), 'o2 o2', 'a hole over 1.5 s breaks the line');
	eq(route(mk([[0, 0.1, 0.1], [250, 0.11, 0.1], [1250, 0.5, 0.1], [1500, 0.51, 0.1]]), 1500), 'o2 o2', 'too far to have run breaks the line');
	eq(route(mk([[0, 0.1, 0.1], [250, 0.4, 0.1]]), 250), 'o1 o1', 'a sudden jump is a misread, not a route');
	eq(route(mk([[0, 0.1, 0.1], [250, 0.11, 0.1, 1], [500, 0.12, 0.1, 1], [1500, 0.13, 0.1, 0]]), 1500), 'o3 o1', 'a floor change seen as it happens joins; one nobody saw breaks');
	eq(route(mk([[0, 0.1, 0.1], [250, 0.12, 0.1], [500, 0.14, 0.1]], { walls: [[0.13, 0, 0.13, 1]] }), 500), 'o2 o1', 'a line is never drawn through a wall');
	const cut = mk([[0, 0.1, 0.1], [250, 0.11, 0.1], [500, 0.12, 0.1]]); cut.sources = [{ id: 'a', kind: 'pov', pid: 'u1', name: 'a', state: 'done', sync: { anchors: [{ v: 0, m: 0 }, { v: 400, m: 400 }], cuts: [400] }, skip: [] }]; eq(route(cut, 500), 'o2 o1', 'a cut in the recording breaks the line');
	const half = who(E.stateAt(E.prep(mk([[0, 0.1, 0.1], [1500, 0.2, 0.1]])), 750), 'u1'); eq([half.est, half.x], [true, 0.15], 'between readings the position is estimated and marked so');
	const lost = who(E.stateAt(E.prep(mk([[0, 0.1, 0.1], [5000, 0.2, 0.1]])), 2500), 'u1'); eq([lost.known, lost.x], [false, 0.1], 'in a long hole the player is last-seen, not guessed');
}

// ---------- time ----------
{
	const src = { sync: { anchors: [{ v: 1000, m: 0 }, { v: 11000, m: 10000 }, { v: 30000, m: 50000 }], cuts: [20000] }, skip: [[5000, 6000]], dur: 60000 };
	eq([E.toMatch(src, 3000), E.toMatch(src, 5500), E.toMatch(src, 31000), E.toVideo(src, 2000), E.toVideo(src, 51000), E.toVideo(src, 4500)], [2000, null, 51000, 3000, 31000, null], 'cuts start a new stretch, skipped parts map to nothing');
	eq(E.toMatch({ sync: { anchors: [], cuts: [] }, skip: [] }, 100), null, 'no anchor, no time');
	// the same pair fighting twice must not pull the clock off
	const ref = [{ k: 'a>b', t: 10000 }, { k: 'c>d', t: 20000 }, { k: 'a>b', t: 30000 }, { k: 'e>f', t: 40000 }], got = [{ k: 'c>d', v: 25000 }, { k: 'a>b', v: 35000 }, { k: 'e>f', v: 45000 }]; eq(E.syncByKills(ref, got).map((a) => a.m - a.v), [-5000, -5000, -5000], 'a kill missing from one recording does not shift the rest');
	const M = E.mergeEvents([{ id: '1', t: 1000, type: 'score', a: '', b: '', text: '10-8', src: ['a'], clock: '4:10' }, { id: '2', t: 9000, type: 'score', a: '', b: '', text: '10-8', src: ['a'], clock: '4:10' }].map(E.event)); eq(M.events.length, 2, 'two moments showing the same on-screen clock stay two moments');
	const C = E.mergeEvents([{ id: '1', t: 1000, type: 'kill', a: 'u1', b: 't1', src: ['a'] }, { id: '2', t: 1400, type: 'kill', a: 'u2', b: 't1', src: ['b'] }, { id: '3', t: 9000, type: 'kill', a: 'u1', b: 't1', src: ['a'] }].map(E.event)); eq([C.events.length, C.conflicts.length, C.events[0].flag], [3, 1, 'conflict'], 'two killers for one death is flagged, not picked; a later kill of the same player is its own kill');
}

// ---------- who is who ----------
{
	const R = fresh(); eq(E.readFeed(R, '[OPT]Mango  \u2620  Anchor\nGhostly x Fl3x\nStranger1 > Stranger2\nhi').kills, [['t3', 'u1'], ['t4', 'u2']], 'names decide the team, whatever colour the recording shows');
	eq(E.readFeed(R, 'Stranger1 > Stranger2\nNobody > Someone').strange, 2, 'strangers are counted');
	const T = E.create({ id: 't', map: 'demo', mode: 'hp', names: { us: ['Shadow', 'Shadov'], them: [] } }); eq(E.who(T, 'Shadou'), { id: null, unsure: true }, 'two names too alike are not guessed');
	const late = rows(); late.tracks.t4 = late.tracks.t4.filter((s) => s[0] >= 30000); ok(E.coverage(E.prep(late), 't4').gap >= 29000, 'a missing half minute is a gap'); late.players.filter((p) => p.id === 't4')[0].joined = 30000; eq(E.coverage(E.prep(late), 't4').gap, 0, 'unless the player joined late');
}

// ---------- what others saw ----------
{
	const R = rows({ only: ['u1', 'u2', 'u3', 'u4', 't1', 't3', 't4'] }), see = (dx) => { for (let t = 0; t < 20000; t += 500) { const s = FX.truth('t2', t); R.tracks.t2 = (R.tracks.t2 || []).concat([E.sample([t, s.x + dx, s.y, 0, null, 'o', 'x' + dx, 0, 0.6, 1])]); } };
	see(0); let P = E.prep(R), c = E.coverage(P, 't2'); ok(c.seen > 18000 && c.own === 0 && who(E.stateAt(P, 10000), 't2').known && who(E.stateAt(P, 10000), 't2').face === null, 'a player with no recording can still be placed from sightings, without a facing');
	see(0.2); P = E.prep(R); ok(P.conflicts.length >= 30 && !E.status(P).complete, 'two recordings that disagree raise a conflict');
	E.edit(R, { type: 'cut', pid: 't2', t0: 0, t1: 20000 }); eq(E.prep(R).conflicts.length, 0, 'removing the bad stretch settles it');
	const O = rows(); O.tracks.u2.push(E.sample([10000, 0.9, 0.9, 0, null, 'o', 'other', 0, 0.9, 1])); const PO = E.prep(O); ok(Math.abs(who(E.stateAt(PO, 10000), 'u2').x - FX.truth('u2', 10000).x) < 0.001 && PO.conflicts.length === 1, 'a player\u2019s own view wins, and the disagreement is kept on record');
	E.edit(O, { type: 'ident', pid: 'u2', to: 'u4', t0: 0, t1: 5000 }); ok(E.prep(O).tracks.u2[0][0] > 5000, 'a stretch can be given to the right player');
}

// ---------- notes, files, junk ----------
{
	const a = E.notes([{ id: 'n1', by: { name: 'Coach' }, at: 1, ed: 5, t: 134600, pid: 'u1', text: 'Who was covering the back stairs when we left for P3? @Bo', draw: [[0.1, 0.1], [0.2, 0.3]], pin: [0.5, 0.5] }]), b = [{ id: 'n2', parent: 'n1', by: { name: 'Bo' }, at: 2, ed: 6, t: 134600, text: 'Me, I left early' }, { id: 'n1', by: { name: 'Coach' }, at: 1, ed: 9, t: 134600, text: 'edited', done: true }];
	const m = E.mergeNotes(a, b); eq([m.list.length, m.list[0].text, m.list[0].done, m.changed, E.mergeNotes(m.list, a).changed], [2, 'edited', true, true, false], 'notes merge by newest edit'); eq(E.mergeNotes(m.list, [{ id: 'n2', ed: 99, gone: true }]).list.filter((c) => c.id === 'n2')[0].gone, true, 'a deleted note stays deleted'); eq(E.mentions(a[0].text, ['Bo', 'Bob']), ['Bo'], 'mentions');
	eq(E.clean({ id: 'x', meta: { map: 'demo', mode: 'hp' }, players: [{ id: 'u1', team: 'us', n: 1, name: '<b>x</b>'.repeat(20) }], tracks: { u1: [[0, 0.5, 0.5], ['bad'], [1, 9, 9]], zz: [[0, 0, 0]] }, events: [{ type: 'kill', t: 5, a: 'u1', b: 'nope' }, { type: 'boom', t: 1 }], comments: [{ id: 'a', text: 'x'.repeat(900), draw: [[2, 2], [0.1, 0.1]] }], hack: 1 }).tracks, { u1: [[0, 0.5, 0.5, 0, null, 'o', '', 0, 1, 0]] }, 'a file is cleaned on the way in'); eq(E.clean({ id: 'x' }), null, 'junk is refused');
	const R = fresh(), r = E.importCSV(R, 'row,t_ms,player,x,y,floor,facing_deg,target\nsample,0,Anchor,0.1,0.2,0,90,\nsample,250,us1,0.11,0.2,,,\nsample,500,Nobody,0.1,0.1,,,\nsample,750,us1,7,0.1,,,\nkill,900,Mango,,,,,Anchor\nwarp,1,us1,,,,,\n', 'x.csv'); eq([r.samples, r.events, r.bad.length, R.tracks.u1[1][4]], [2, 1, 3, null], 'CSV: good lines in, bad lines named, an empty facing is unknown');
	eq(E.importCSV(fresh(), 'a,b\n1,2', 'x').bad.length, 1, 'wrong columns says so');
}

// ---------- reading a minimap (drawn pictures, not game footage) ----------
{
	let seed = 11; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; }, W = 512, world = new Float32Array(W * W).fill(40);
	for (let i = 0; i < 70; i++) { const x = rnd() * W | 0, y = rnd() * W | 0, w = 12 + rnd() * 70 | 0, h = 12 + rnd() * 70 | 0, v = 70 + rnd() * 150; for (let yy = y; yy < Math.min(W, y + h); yy++) for (let xx = x; xx < Math.min(W, x + w); xx++) world[yy * W + xx] = v; }
	const M = V.maps(world, W, W), N = 150;
	const mini = (cx, cy, span, h, o) => { o = o || {}; const g = new Float32Array(N * N), r = h * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r), k = span * W / N, c = (N - 1) / 2; for (let v = 0; v < N; v++) for (let u = 0; u < N; u++) { const sx = (u - c) * k, sy = (v - c) * k, wx = cx * W + cs * sx - sn * sy, wy = cy * W + sn * sx + cs * sy, xi = Math.round(wx), yi = Math.round(wy); g[v * N + u] = (xi < 0 || yi < 0 || xi >= W || yi >= W ? 20 : world[yi * W + xi]) + (rnd() - 0.5) * 14; }
		for (let d = 0; d < 5; d++) { const ux = 20 + rnd() * 110 | 0, uy = 20 + rnd() * 110 | 0; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) if (a * a + b * b <= 9) g[(uy + a) * N + ux + b] = 250; } // teammates' dots
		if (o.arrow !== undefined && o.arrow !== null) { const ar = o.arrow * Math.PI / 180, fx = Math.sin(ar), fy = -Math.cos(ar); for (let v = -12; v <= 12; v++) for (let u = -12; u <= 12; u++) { const along = u * fx + v * fy, across = -u * fy + v * fx; if (along > -5 && along < 10 && Math.abs(across) < (10 - along) * 0.4) g[(Math.round(c) + v) * N + Math.round(c) + u] = 255; } }
		return { g, w: N, h: N }; };
	const turn = (a, b) => Math.abs(((b - a + 540) % 360) - 180); let pe = [], ae = [], sc = [];
	[[0.3, 0.4], [0.62, 0.55], [0.8, 0.25], [0.45, 0.78], [0.2, 0.7], [0.5, 0.5]].forEach((p, i) => { const h = [0, 47, 133, 201, 290, 355][i], r = V.locate(M, mini(p[0], p[1], 0.24, 0, { arrow: h }), { span: 0.24, rot: false }), a = V.arrow(mini(p[0], p[1], 0.24, 0, { arrow: h })); pe.push(Math.hypot(r.x - p[0], r.y - p[1])); sc.push(r.score); ae.push(a === null ? 999 : turn(a, h)); });
	ok(Math.max(...pe) < 0.012 && Math.min(...sc) > 0.5, 'a north-up minimap is found anywhere on the map: ' + pe.map((v) => v.toFixed(4)) + ' scores ' + sc.map((v) => v.toFixed(2))); ok(Math.max(...ae) < 12, 'the arrow gives the facing: ' + ae.map((v) => v.toFixed(1))); stats.fixedPos = Math.max(...pe); stats.arrow = Math.max(...ae);
	eq(V.arrow(mini(0.5, 0.5, 0.24, 0)), null, 'no arrow, no facing');
	pe = []; ae = []; [[0.3, 0.4, 30], [0.62, 0.55, 90], [0.75, 0.3, 200], [0.45, 0.7, 317], [0.5, 0.5, 5]].forEach((p) => { const r = V.locate(M, mini(p[0], p[1], 0.24, p[2]), { span: 0.24, rot: true }); pe.push(Math.hypot(r.x - p[0], r.y - p[1])); ae.push(turn(r.ang, p[2])); });
	ok(Math.max(...pe) < 0.015 && Math.max(...ae) <= 3, 'a turning minimap gives position and facing: ' + pe.map((v) => v.toFixed(4)) + ' / ' + ae); stats.rotPos = Math.max(...pe); stats.rotAng = Math.max(...ae);
	// following a player: a strafing run, body turning while moving
	let prior = null, worst = 0, worstA = 0; for (let i = 0; i <= 40; i++) { const x = 0.3 + i * 0.008, y = 0.45 + Math.sin(i / 6) * 0.05, h = (20 + i * 7) % 360, r = V.locate(M, mini(x, y, 0.24, h), { span: 0.24, rot: true, prior }); worst = Math.max(worst, Math.hypot(r.x - x, r.y - y)); worstA = Math.max(worstA, turn(r.ang, h)); prior = { x: r.x, y: r.y, ang: r.ang }; }
	ok(worst < 0.015 && worstA <= 4, 'frame to frame it keeps hold through a turn: ' + worst.toFixed(4) + ' / ' + worstA);
	const flick = V.locate(M, mini(0.5, 0.52, 0.24, 215), { span: 0.24, rot: true, prior: { x: 0.5, y: 0.5, ang: 30 }, spin: true }); ok(Math.hypot(flick.x - 0.5, flick.y - 0.52) < 0.015 && turn(flick.ang, 215) <= 3, 'a half turn between two frames is picked up again');
	const right = V.locate(M, mini(0.5, 0.5, 0.24, 0), { span: 0.24 }).score, wrong = V.locate(M, mini(0.5, 0.5, 0.24, 0), { span: 0.34 }).score; ok(right > wrong + 0.15, 'the wrong zoom scores clearly worse, which is how alignment is set: ' + right.toFixed(2) + ' v ' + wrong.toFixed(2));
	const blank = { g: new Float32Array(N * N).map(() => 90 + (rnd() - 0.5) * 14), w: N, h: N }; ok(V.locate(M, blank, { span: 0.24 }).score < 0.3, 'a screen with no minimap is not mistaken for one: ' + V.locate(M, blank, { span: 0.24 }).score.toFixed(2));
	const edge = V.locate(M, mini(0.03, 0.5, 0.24, 0), { span: 0.24 }); ok(Math.hypot(edge.x - 0.03, edge.y - 0.5) < 0.015, 'a player at the edge of the map is still found');
}
if (process.argv[2] === 'stats') console.log(JSON.stringify(stats, null, 1));
console.log(bad.length ? 'REVIEW PROBLEMS (' + bad.length + ' of ' + n + '):\n  ' + bad.join('\n  ') : 'Game review engine: all ' + n + ' tests passed.'); process.exit(bad.length ? 1 : 0);
