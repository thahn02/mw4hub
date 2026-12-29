/* Tests for the player stats engine: node tools/test-stats.js. All data here is made up. */
'use strict';
const S = require('../src/assets/stats-engine.js'), bad = []; let n = 0;
const eq = (a, b, m) => { n++; if (JSON.stringify(a) !== JSON.stringify(b)) bad.push(m + ': got ' + JSON.stringify(a) + ', wanted ' + JSON.stringify(b)); };
const MAPS = [{ slug: 'lithium', name: 'Lithium' }, { slug: 'lotus', name: 'Lotus' }, { slug: 'reactor-u92', name: 'Reactor U92' }];
const T = Date.UTC(2026, 11, 29, 18, 0, 0), MIN = 60000, mk = (o) => S.match(Object.assign({ src: 'hand', t: T, m: 'Lithium', k: 'Hardpoint' }, o), MAPS);
(async () => {
	// Numbers.
	const a = mk({ f: { kills: 20, deaths: 10 } }), b = mk({ t: T + 30 * MIN, f: { kills: 5, deaths: 15 } });
	eq([S.metric([a, b], 'kills').v, S.metric([a, b], 'deaths').v, S.metric([a, b], 'kd').txt], [25, 25, '1.00'], '20-10 and 5-15 is 1.00, not an average of ratios');
	eq([S.metric([mk({ f: { kills: 9, deaths: 0 } })], 'kd').txt, S.metric([mk({ f: { kills: 9, deaths: 0 } })], 'kd').sub], ['Deathless', '9 kills'], 'no deaths');
	eq(S.metric([mk({ f: { kills: 0, deaths: 0 } })], 'kd').txt, 'Unavailable', '0 and 0 is undefined');
	const noD = mk({ f: { kills: 12 } }); eq([S.metric([noD], 'kd').txt, S.metric([noD], 'deaths').v, S.metric([a, noD], 'kd').txt, S.metric([a, noD], 'kd').n], ['Unavailable', null, '2.00', 1], 'a match with no deaths recorded is left out, not counted as zero');
	const el = mk({ f: { elims: 30, deaths: 10 } }); eq([S.metric([el], 'kd').txt, S.metric([el], 'epd').txt, S.metric([el], 'kills').v], ['Unavailable', '3.00', null], 'eliminations are not kills');
	const s1 = mk({ e: T + 10 * MIN, f: { score: 4000, damage: 3000 } }), s2 = mk({ e: T + 5 * MIN, f: { score: 500 } }), s3 = mk({ f: { score: 9999 } }); eq([S.metric([s1, s2, s3], 'spm').v, S.metric([s1, s2, s3], 'spm').n, S.metric([s1, s2], 'dpm').v], [300, 2, 300], 'per minute uses only matches with a length');
	eq(['w', 'w', 'l', 'd'].map((r, i) => mk({ r, t: T - i * 60 * MIN })).reduce((l, x) => l.concat(x), []).length && S.metric(['w', 'w', 'l', 'd'].map((r, i) => mk({ r, t: T - i * 60 * MIN })), 'winRate').txt, '67%', 'draws are left out of win rate');
	eq(S.metric(['w', 'w', 'l', 'w', 'w', 'w'].map((r, i) => mk({ r, t: T - i * 60 * MIN })), 'streakNow').v + '/' + S.metric(['w', 'w', 'l', 'w', 'w', 'w'].map((r, i) => mk({ r, t: T - i * 60 * MIN })), 'streakBest').v, '2/3', 'streaks');
	const sd = mk({ k: 'Search and Destroy', us: 6, them: 4, f: { kills: 8, deaths: 5, fb: 3, fd: 1 } }); eq([sd.k, S.metric([sd], 'kpr').txt, S.metric([sd], 'opening').txt, sd.r], ['snd', '0.80', '75%', 'w'], 'rounds');
	eq([S.metric([mk({ f: { hill: '1:23' } }), mk({ f: { hill: 37 } })], 'hill').txt, S.metric([], 'kd').txt], ['2:00', 'Unavailable'], 'hill time');
	eq([S.num(''), S.num('NO DATA'), S.num('-'), S.num('1,234'), S.num('12a'), S.num(-3), S.num('0')].map((x) => x === undefined ? 'missing' : x), ['missing', 'missing', 'missing', 1234, 'missing', 'missing', 0], 'missing is not zero, and zero is not missing');
	S.METRICS.forEach((m) => { n++; if (!m.formula || !m.needs.length || !m.unit || !m.missing) bad.push('metric ' + m.k + ' is not fully defined'); });

	// Files.
	const csv = S.parseCSV('start,map,mode,result,us,them,minutes,kills,deaths,hill,note\n2026-12-29 20:15,Lotus,Hardpoint,win,250,198,9.5,24,17,1:32,"Good, close"\n2026-12-29 20:30,Lotus,S&D,loss,3,6,,8,,,\nnonsense,Lotus,Hardpoint,,,,,,,,\n2026-12-29 21:00,Lotus,HP,win,,,,x7,3,,\n', MAPS);
	eq([csv.matches.length, csv.matches[0].f.hill, csv.matches[0].n, csv.matches[1].k, csv.matches[1].f.deaths === undefined, csv.bad.length], [3, 92, 'Good, close', 'snd', true, 2], 'CSV');
	const back = S.parseCSV(S.toCSV(csv.matches), MAPS).matches; eq(back.map((x) => [x.t, x.m, x.k, x.r, x.f]), csv.matches.map((x) => [x.t, x.m, x.k, x.r, x.f]), 'CSV comes back the same');
	eq(S.toCSV([mk({ n: '=HYPERLINK("x")' })]).indexOf(',=') < 0, true, 'a note cannot become a spreadsheet formula');
	const js = S.parseJSON(JSON.stringify({ matches: [{ start: '2026-12-29T20:15:00Z', map: 'reactor u92', mode: 'Hijack', kills: 4, deaths: 2 }, {}] }), MAPS); eq([js.matches[0].m, js.matches[0].k, js.bad.length, S.parseJSON('{', MAPS).bad.length], ['reactor-u92', 'hj', 1, 1], 'JSON');
	const H = ['UTC Timestamp', 'Account Type', 'Game Type', 'Match ID', 'Match Start Timestamp', 'Match End Timestamp', 'Map', 'Match Outcome', 'Skill', 'Score', 'Shots', 'Hits', 'Kills', 'Deaths', 'Damage Done', 'Percentage Of Time Moving'], row = (c) => '<tr>' + c.map((x) => '<td>' + x + '</td>').join('') + '</tr>';
	const file = (rows) => '<h1>Account</h1><h2>Login Data</h2><table><tr><th>Email</th></tr><tr><td>secret@example.com</td></tr></table><h1>Call of Duty: Modern Warfare 4</h1><h2>Multiplayer Match Data (reverse chronological)</h2><table><tr>' + H.map((h) => '<th>' + h + '</th>').join('') + '</tr>' + rows.map(row).join('') + '</table>';
	const g = (id, st, en, map, k, d, o) => [st, 'psn', 'Hardpoint', id, st, en, map, o || 'win', '86', '3000', '500', '100', k, d, '2500', '91.5%'];
	const R1 = g('123', '2026-12-29 18:00:00', '2026-12-29 18:09:00', 'Lithium', '20', '10');
	const act = S.parseActivision(file([R1, ['2026-12-29 18:05:00'].concat(g('123', '2026-12-29 18:00:00', '2026-12-29 18:09:00', 'Lithium', '3', '1').slice(1)), R1.slice(0, 5).concat(R1.slice(6)), g('124', '2026-12-29 17:00:00', '2026-12-29 17:08:00', 'Multiplayer', '7', '0', 'loss'), ['2026-12-29 16:00:00', 'psn', 'DMZ'].concat(R1.slice(3))]), MAPS);
	eq([act.matches.length, act.skipped, act.dmz, act.matches[0].f.kills, act.matches[0].t === T, act.matches[0].f.moving, act.matches[1].m, JSON.stringify(act).includes('secret')], [2, 1, 1, 20, true, 91.5, 'Cachette', false], 'Activision download: one row per match, shifted rows left out, account data untouched');
	eq([S.parseActivision('<p>hi</p>', MAPS).bad.length, /Black Ops 7/.test(S.parseActivision('<h1>Call of Duty: Black Ops 7</h1><h2>Multiplayer Match Data</h2><table></table>', MAPS).bad[0])], [1, true], 'wrong file or wrong game says so');

	// One match, once.
	let r = S.reconcile([], act.matches); eq([r.added, S.reconcile(r.list, act.matches).same, S.reconcile(r.list, act.matches).list.length], [2, 2, 2], 'importing the same file again adds nothing');
	const typed = mk({ ap: 1, t: T + 10 * MIN, r: 'w', us: 250, them: 190, n: 'mine', f: { kills: 20, deaths: 10, hill: 80 } }); r = S.reconcile([typed], act.matches);
	const one = r.list.find((x) => x.ext === 'act:123'); eq([r.list.length, r.updated, one.id === typed.id, one.f.hill, one.fs.hill, one.fs.kills, one.us, one.n, one.t === T, one.fin], [2, 1, true, 80, 'hand', 'act', 250, 'mine', true, 'final'], 'a late official result joins the typed match and keeps what only you knew');
	r = S.reconcile([mk({ ap: 1, t: T + 10 * MIN, r: 'w', f: { kills: 21, deaths: 10 } })], [act.matches[0]]); eq([r.list.length, r.review.length], [1, 1], 'a near miss asks');
	const shot = (o) => mk(Object.assign({ src: 'shot', ap: 1, sh: 'abc', f: { kills: 9, deaths: 8 } }, o)); r = S.reconcile([shot()], [shot({ t: T + 300 * MIN })]); eq([r.list.length, r.review.length, r.review[0].shot], [1, 1, true], 'the same screenshot later asks, and is not counted');
	r = S.reconcile([shot()], [shot({ sh: 'def', t: T + 5 * MIN })]); eq([r.list.length, r.review.length], [1, 1], 'a second picture of the same match asks'); eq(S.reconcile([shot()], [shot({ sh: 'def', t: T + 5 * MIN })], true).list.length, 2, 'and the player can say it is a new one');
	eq(S.reconcile([mk({ ext: 'p:1', src: 'live', fin: 'provisional', f: { kills: 5, deaths: 5 } })], [mk({ ext: 'p:2', src: 'live', f: { kills: 5, deaths: 5 } })]).list.length, 2, 'two official ids are two matches');
	r = S.reconcile([mk({ ext: 'p:1', src: 'live', fin: 'provisional', f: { kills: 5, deaths: 5, assists: 2 } })], [mk({ ext: 'p:1', src: 'live', f: { kills: 6, deaths: 5 } })]); eq([r.list.length, r.list[0].f, r.list[0].fin], [1, { kills: 6, deaths: 5, assists: 2 }, 'final'], 'a final result replaces a provisional one, and a missing field does not wipe a known one');

	// Five minutes, fake clock, two tabs, 12:00 to 12:15.
	let clock = T, mem = null, busy = null, calls = [], list = []; const store = { get: () => mem && JSON.parse(mem), set: (v) => { mem = JSON.stringify(v); } };
	const lock = (fn) => { const run = (busy || Promise.resolve()).then(fn); busy = run.catch(() => 0); return run; };
	const rec = (k, d, fin) => mk({ ext: 'p:1', src: 'live', fin, t: T - 20 * MIN, f: { kills: k, deaths: d } }); let script = () => ({ matches: [rec(20, 10, 'provisional')], asOf: T - 10 * MIN });
	const prov = { id: 'test', minSeconds: 60, fetch: (q) => { calls.push([(clock - T) / MIN, q.since === null ? null : (q.since - T) / MIN]); return script(); } };
	const tab = () => S.poller({ provider: prov, store, lock, now: () => clock, take: (m) => { list = S.reconcile(list, m).list; } }), t1 = tab(), t2 = tab();
	const run = async (to) => { while (clock < T + to * MIN) { clock += 10000; await Promise.all([t1.tick(), t2.tick()]); } };
	await t1.start(); eq([calls.length, t2.state().checked === T, t2.state().asOf === T - 10 * MIN], [1, true, true], '12:00 checks at once, and the other tab sees it');
	await run(5); eq([calls.length, store.get().checked === T + 5 * MIN, store.get().asOf === T - 10 * MIN, list.length], [2, true, true, 1], '12:05 with nothing new: checked moves, data time does not');
	script = () => ({ matches: [rec(22, 11, 'final')], asOf: T + 8 * MIN }); await run(10); eq([calls.length, list.length, list[0].f.kills, list[0].fin, store.get().asOf === T + 8 * MIN, calls[2][1]], [3, 1, 22, 'final', true, -40], '12:10 correction updates the one row, asking a little before the last data');
	await run(11); await t2.end(); await run(16); eq([calls.map((c) => c[0]), store.get().next], [[0, 5, 10], null], 'ended at 12:11: no check at 12:15');
	// Limits, outages, revoked access.
	mem = null; calls = []; clock = T; const kept = JSON.stringify(list); await t1.start(); eq(await t2.refresh(), 'soon', 'refresh now keeps to the limit'); clock += 61000; eq([await t1.refresh(), calls.length], ['ok', 2], 'and works after it');
	script = () => { throw { code: 'rate', retry: 900 }; }; clock += 61000; await t1.refresh(); eq([store.get().status, store.get().next - clock, await t1.refresh()], ['rate', 900000, 'blocked'], 'told to wait 15 minutes, waits 15 minutes');
	script = () => { throw new Error('down'); }; clock += 901000; await t1.tick(); const g1 = store.get().next - clock; clock = store.get().next; await t1.tick(); const g2 = store.get().next - clock; clock = store.get().next; await t1.tick(); eq([g1, g2 >= g1 && store.get().next - clock > g2, store.get().status, JSON.stringify(list) === kept, store.get().asOf === T + 8 * MIN], [600000, true, 'down', true, true], 'an outage backs off and wipes nothing');
	script = () => ({ matches: [], asOf: null }); clock = store.get().next; await t1.tick(); eq([store.get().status, store.get().asOf === T + 8 * MIN], ['ok', true], 'recovers; an empty answer does not move the data time');
	script = () => { throw { code: 'revoked' }; }; clock = store.get().next; await t1.tick(); const k = calls.length; clock += 3600000; await t1.tick(); eq([store.get().on, store.get().status, calls.length === k], [false, 'revoked', true], 'revoked access stops for good');
	mem = null; script = () => ({ matches: [], asOf: null }); await t1.start(); const c0 = calls.length; await (async () => { for (let i = 0; i < 40; i++) { clock += 300000; await t1.tick(); } })(); eq([calls.length - c0, store.get().status], [18, 'idle-stop'], 'stops by itself after 90 idle minutes');
	mem = null; await t1.start(); clock += 120000; const c1 = calls.length; eq([await t1.end(true), calls.length - c1, store.get().next], ['ok', 1, null], 'one last check at the end, and none after');

	// Sharing.
	const people = [{ fp: 'aa', ok: true, g: { summary: true, log: false, session: true } }, { fp: 'bb', ok: false, g: { summary: true, log: true, session: true } }];
	eq([S.allowed(people, 'aa', 'summary'), S.allowed(people, 'aa', 'log'), S.allowed(people, 'bb', 'summary'), S.allowed(people, 'cc', 'summary'), S.allowed(people, 'aa', 'everything'), S.allowed(null, 'aa', 'log')], [true, false, false, false, false, false], 'only what was ticked, only for who was approved');
	const out = JSON.stringify(S.payload([mk({ n: 'private note', sh: 'picturehash', sid: 'sessionname', f: { kills: 3, deaths: 2, skill: 88 } })], 'log')); eq([/private|picturehash|skill|sessionname/.test(out), /"kills":3/.test(out)], [false, true], 'notes, screenshots and skill stay home');
	const tm = S.together([{ who: 'me', list: [mk({ r: 'w', us: 250, them: 200, f: { kills: 20, deaths: 10 } }), mk({ r: 'l', t: T + 60 * MIN })] }, { who: 'bo', list: [mk({ ap: 1, r: 'w', us: 250, them: 200, t: T + 8 * MIN, f: { kills: 15, deaths: 15 } }), mk({ r: 'l', t: T + 300 * MIN })] }]); eq([tm.length, Object.keys(tm[0].who)], [1, ['me', 'bo']], 'a shared match counts once for the team');

	// Scoreboard reading.
	const W = (y, a) => a.map(([t, x, c]) => ({ t, c: c || 95, x0: x - 20, x1: x + 20, y0: y, y1: y + 20 }));
	const bd = S.board([].concat(W(0, [['HARDPOINT', 100], ['LITHIUM', 300], ['VICTORY', 500]]), W(60, [['SCORE', 400], ['KILLS', 500], ['DEATHS', 600], ['ASSISTS', 700], ['TIME', 800]]), W(100, [['Rival', 100], ['3,100', 400], ['19', 500], ['17', 600], ['4', 700], ['0:44', 800]]), W(140, [['[ABC]', 60], ['Pl4yerOne', 110], ['2,900', 400], ['24', 500, 61], ['1O', 600], ['6', 700], ['1:32', 800]])), 'PlayerOne#1234567', MAPS);
	eq([bd.m, bd.k, bd.r, bd.rows.length, bd.me, bd.rows[1].f, bd.rows[1].c.kills, bd.rows[1].c.deaths], ['lithium', 'hp', 'w', 2, 1, { score: 2900, kills: 24, deaths: 10, assists: 6, hill: 92 }, 61, 40], 'reads the row, finds the player, and is honest about shaky numbers');
	eq([S.activisionId('Player One#1234567').name, S.activisionId('PlayerOne').ok, S.activisionId('PlayerOne#12ab').ok, S.activisionId(' P\u0131ayer#1234567 ').id], ['Player One', false, false, 'P\u0131ayer#1234567'], 'Activision ID keeps its suffix and look-alike letters');
	// Findings.
	const f10 = Array.from({ length: 10 }, (_, i) => mk({ t: T - i * 60 * MIN, r: i < 5 ? 'w' : 'l', f: { kills: i < 5 ? 20 : 10, deaths: 10 } })), fd = S.findings(f10); eq([/up from 1.00 to 2.00/.test(fd[0].text), fd[0].ids.length, S.findings(f10.slice(0, 4)).length], [true, 10, 0], 'a finding needs enough matches');
	console.log(bad.length ? 'STATS PROBLEMS (' + bad.length + ' of ' + n + '):\n  ' + bad.join('\n  ') : 'Stats engine: all ' + n + ' tests passed.'); process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(e, bad); process.exit(2); });
