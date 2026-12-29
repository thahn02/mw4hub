/* A made-up 4v4 match on the made-up demo map, with the true answer known at every instant. Used by the tests and by
   /review/?demo=1. Nothing here is real play: the names, routes, kills and times are invented. */
'use strict';
const D = 90000;
// [t, x, y] waypoints per life; straight lines between them. face: a number (fixed), 'travel', or [x, y] to look at.
const P = {
	u1: { name: 'Anchor', face: [0.5, 0.5], lives: [[[0, 0.12, 0.70], [20000, 0.25, 0.72], [42000, 0.40, 0.62]], [[45000, 0.10, 0.80], [60000, 0.30, 0.86], [75000, 0.50, 0.86], [90000, 0.78, 0.74]]] },
	u2: { name: 'Flex', face: 0, lives: [[[0, 0.14, 0.66], [50000, 0.60, 0.45], [90000, 0.35, 0.45]]] }, // faces north the whole match, even while moving west
	u3: { name: 'Entry', face: 'travel', floor: [[30000, 50000, 1]], lives: [[[0, 0.10, 0.74], [20000, 0.40, 0.70], [40000, 0.62, 0.60], [50000, 0.62, 0.60], [90000, 0.70, 0.45]]] },
	u4: { name: 'Hill', face: 'travel', lives: [[[0, 0.16, 0.72], [40000, 0.38, 0.60], [70000, 0.42, 0.64]], [[74000, 0.12, 0.72], [90000, 0.30, 0.80]]] },
	t1: { name: 'Rival', face: 'travel', blind: [[50000, 60000]], lives: [[[0, 0.88, 0.25], [25000, 0.70, 0.30], [55000, 0.50, 0.45], [90000, 0.46, 0.58]]] },
	t2: { name: 'Harbor', face: 'travel', lives: [[[0, 0.86, 0.30], [20000, 0.66, 0.50]], [[24000, 0.90, 0.20], [60000, 0.72, 0.42], [90000, 0.60, 0.55]]] },
	t3: { name: 'Mango', face: 'travel', lives: [[[0, 0.90, 0.28], [30000, 0.75, 0.50], [60000, 0.55, 0.62], [90000, 0.45, 0.66]]] },
	t4: { name: 'Ghostly', face: 'travel', lives: [[[0, 0.84, 0.22], [30000, 0.62, 0.60], [50000, 0.62, 0.60], [90000, 0.70, 0.50]]] }, // stands under u3 from 0:30 to 0:50
};
const KILLS = [{ t: 20000, a: 'u3', b: 't2' }, { t: 42000, a: 't3', b: 'u1' }, { t: 70000, a: 't1', b: 'u4' }];
const IDS = Object.keys(P);
function truth(pid, t) {
	const p = P[pid]; for (const L of p.lives) {
		const s = L[0][0], e = L[L.length - 1][0], last = L === p.lives[p.lives.length - 1]; if (t < s || (last ? t > e : t >= e)) continue;
		let i = 0; while (i < L.length - 2 && t >= L[i + 1][0]) i++; const a = L[i], b = L[i + 1], f = (t - a[0]) / (b[0] - a[0]), x = a[1] + (b[1] - a[1]) * f, y = a[2] + (b[2] - a[2]) * f;
		let face = null; if (typeof p.face === 'number') face = p.face; else if (Array.isArray(p.face)) face = ang(p.face[0] - x, p.face[1] - y); else { let j = i; while (j > 0 && L[j][1] === L[j + 1][1] && L[j][2] === L[j + 1][2]) j--; face = ang(L[j + 1][1] - L[j][1], L[j + 1][2] - L[j][2]); }
		if ((p.blind || []).some((r) => t >= r[0] && t < r[1])) face = null;
		const fl = (p.floor || []).find((r) => t >= r[0] && t < r[1]);
		return { alive: true, x, y, floor: fl ? fl[2] : 0, face };
	}
	return { alive: false };
}
function ang(dx, dy) { return ((Math.atan2(dx, -dy) * 180 / Math.PI) + 360) % 360; }
function names() { return { us: IDS.filter((k) => k[0] === 'u').map((k) => P[k].name), them: IDS.filter((k) => k[0] === 't').map((k) => P[k].name) }; }
// The match as a track file: exact readings four times a second, kills, and respawns with their place.
function rows(opt) {
	opt = opt || {}; const out = [];
	IDS.forEach((id) => { if (opt.only && opt.only.indexOf(id) < 0) return; for (let t = 0; t <= D; t += 250) { const s = truth(id, t); if (s.alive) out.push({ row: 'sample', t_ms: t, player: id[0] === 'u' ? 'us' + id[1] : 'them' + id[1], x: +s.x.toFixed(4), y: +s.y.toFixed(4), floor: s.floor, facing_deg: s.face === null ? '' : Math.round(s.face) }); } });
	const nm = (id) => (id[0] === 'u' ? 'us' + id[1] : 'them' + id[1]);
	KILLS.forEach((k) => out.push({ row: 'kill', t_ms: k.t, player: nm(k.a), target: nm(k.b) }));
	IDS.forEach((id) => P[id].lives.slice(1).forEach((L) => out.push({ row: 'respawn', t_ms: L[0][0], player: nm(id), x: L[0][1], y: L[0][2] })));
	[[0, 1], [60000, 2]].forEach((h) => out.push({ row: 'hill', t_ms: h[0], value: h[1], note: 'P' + h[1] + ' opens' }));
	[[20000, 'us', 18, 4], [60000, 'us', 61, 37], [90000, 'us', 92, 70]].forEach((s) => out.push({ row: 'score', t_ms: s[0], value: s[2], note: s[2] + '-' + s[3] }));
	out.push({ row: 'round', t_ms: 60000, value: 2, note: 'Sides switch' });
	return out;
}
// The same match as eight recordings would have read it: each in its own time, starting at its own moment, with small
// reading errors, and every recording's kill feed showing every kill.
function recordings(opt) {
	opt = opt || {}; let seed = 7; const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647 - 0.5; };
	return IDS.filter((id) => !opt.only || opt.only.indexOf(id) >= 0).map((id, i) => {
		const off = (opt.offsets || [3000, 5200, 0, 8100, 1500, 12000, 700, 4400])[i], rate = (opt.rates || [])[i] || 1, pos = [], feed = [];
		for (let v = 0; v <= D * rate + off; v += 250) { const m = (v - off) / rate, s = m >= 0 && m <= D ? truth(id, m) : { alive: false }; if (s.alive) pos.push([v, s.x + rnd() * 0.006, s.y + rnd() * 0.006, s.face === null ? null : s.face + rnd() * 6, 0.9, s.floor]); }
		KILLS.forEach((k) => feed.push([Math.round(k.t * rate + off + rnd() * 160), k.a, k.b]));
		return { id: 's' + id, kind: 'pov', pid: id, name: P[id].name + '.mp4', size: 1000 + i, fp: 'fx' + id, dur: D * rate + off + 2000, done: D * rate + off + 2000, state: 'done', err: '', sync: { anchors: i === 0 ? [{ v: off, m: 0 }] : [], cuts: [] }, skip: [], raw: { pos, feed } };
	});
}
module.exports = { D, P, IDS, KILLS, truth, names, rows, recordings, ang };
