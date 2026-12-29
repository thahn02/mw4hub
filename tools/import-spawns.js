#!/usr/bin/env node
/*
 * Lines up the measured Hardpoint spawn zones (tools/compcod-spawns.json) with this site's minimaps and writes
 * data/spawn-zones.json. The source draws its maps turned and scaled differently, so each map gets a
 * rotate + scale + shift fit on the hills both have. Prints the error per map, including the error when each hill is
 * predicted from the others. Run: node tools/import-spawns.js
 */
'use strict';
const fs = require('fs'), path = require('path');
const raw = JSON.parse(fs.readFileSync(path.join(__dirname, 'compcod-spawns.json'), 'utf8'));
const maps = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'maps.json'), 'utf8'));
const r4 = (v) => Math.round(v * 10000) / 10000;
function fit(ps) { // least-squares similarity: [x, y, tx, ty] -> z' = a z + b (complex numbers)
	const n = ps.length, m = [0, 1, 2, 3].map((k) => ps.reduce((s, p) => s + p[k], 0) / n);
	let re = 0, im = 0, d = 0;
	ps.forEach((p) => { const x = p[0] - m[0], y = p[1] - m[1], u = p[2] - m[2], v = p[3] - m[3]; re += x * u + y * v; im += x * v - y * u; d += x * x + y * y; });
	const a = re / d, b = im / d;
	return { s: Math.hypot(a, b), at: (x, y) => [a * (x - m[0]) - b * (y - m[1]) + m[2], b * (x - m[0]) + a * (y - m[1]) + m[3]] };
}
const out = { source: raw.source, note: 'Made by tools/import-spawns.js. Each zone is [x, y, radius, own, enemy, open]: respawns seen while that player\u2019s team held the hill, the other team held it, or nobody did.', maps: {} };
let bad = 0;
for (const slug of Object.keys(raw.maps)) {
	const src = raw.maps[slug], hills = {};
	maps.find((m) => m.slug === slug).hp.hills.forEach((h) => { hills[h.n] = h; });
	const ps = Object.keys(src.hills).map((n) => [src.hills[n][0], src.hills[n][1], hills[n].x, hills[n].y]);
	const T = fit(ps), miss = (t, p) => { const q = t.at(p[0], p[1]); return Math.hypot(q[0] - p[2], q[1] - p[3]); };
	const err = Math.max(...ps.map((p) => miss(T, p))), loo = Math.max(...ps.map((p, i) => miss(fit(ps.filter((x, j) => j !== i)), p)));
	if (loo > 0.05) bad++;
	console.log(slug.padEnd(12) + ' worst hill ' + (err * 100).toFixed(1) + '%, predicted from the others ' + (loo * 100).toFixed(1) + '%');
	const o = out.maps[slug] = { respawns: src.respawns, matches: src.matches, scale: +T.s.toFixed(6), err: r4(err), hills: {} };
	for (const n of Object.keys(src.hills)) o.hills[n] = src.hills[n][2].split('|').map((z) => { const v = z.split(' ').slice(1).map(Number), q = T.at(v[0], v[1]); return [r4(q[0]), r4(q[1]), r4(v[2] * T.s), v[3], v[4], v[5]]; });
}
if (bad) { console.error('A map does not line up; nothing written.'); process.exit(1); }
fs.writeFileSync(path.join(__dirname, '..', 'data', 'spawn-zones.json'), JSON.stringify(out).replace(/("[a-z0-9-]+":\{"respawns")/g, '\n$1').replace(/("\d":\[\[)/g, '\n $1') + '\n');
