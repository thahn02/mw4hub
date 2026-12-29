/*
 * Where each role should stand on each Hardpoint hill. Called by build.js.
 *
 * Every named callout on the map is tried for the Main AR, Flex and Entry together. A setup scores well when the enemy's
 * spawns end up far from the hill (same spawn model as the block tool: respawns seen x how often a spawn is used with a
 * player that close), when each player is in range for their job, when the Flex is near the next hill, and when a source
 * names the spot as strong. It knows nothing about walls or height, so these are suggestions, and the site says so.
 */
'use strict';
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
// side: { us, them } leans the answer to a team spawning by `us`: enemy spawns near `them` count most, and nobody is sent past the hill.
module.exports = function roleSpots(o) { // { hills, zones, range, rate, places, skip, power, side }
	const lean = (p) => (o.side ? dist(p, o.side.us) / (dist(p, o.side.us) + dist(p, o.side.them)) : 1); // 0 beside our spawn, 1 beside theirs
	const R = o.range, rate = o.rate, line = [[0, 0], [R[0] * 0.6, rate[0]], [(R[0] + R[1]) / 2, rate[1]], [(R[1] + R[2]) / 2, rate[2]], [R[2] * 1.25, rate[3]]];
	const use = (d) => { for (let i = 1; i < line.length; i++) if (d < line[i][0]) return line[i - 1][1] + (line[i][1] - line[i - 1][1]) * (d - line[i - 1][0]) / (line[i][0] - line[i - 1][0]); return rate[3]; };
	const places = [];
	o.places.forEach((p) => { if (p.s.length > 1 && o.skip.indexOf(p.s) < 0 && !places.some((q) => q.s === p.s && dist(p, q) < 0.05)) places.push(p); });
	const nameAt = (z) => { const n = places.slice().sort((a, b) => dist(a, z) - dist(b, z))[0], d = dist(n, z); return d < 0.17 ? (d < 0.09 ? '' : 'near ') + n.s : ''; };
	const outside = (v, a, b) => (v < a ? a - v : v > b ? v - b : 0);
	const out = {};
	o.hills.forEach((h, hi) => {
		const next = o.hills[(hi + 1) % o.hills.length], power = (o.power || {})[h.n] || [];
		out[h.n] = {};
		[['enemy', 4, 3], ['own', 3, 4]].forEach(([side, col, oth]) => {
			const zs = (o.zones[h.n] || []).map((z) => ({ x: z[0], y: z[1], n: z[col], w: (z[col] + 0.3 * z[5] + 0.1 * z[oth]) * (o.side ? (lean({ x: z[0], y: z[1] }) > 0.5 ? 1 : 0.12) : 1) })), total = zs.reduce((s, z) => s + z.n, 0) || 1, hold = side === 'enemy';
			const spots = places.filter((p) => dist(p, h) > 0.05 && dist(p, h) < 0.4 && p.of !== h.n);
			const odds = (team) => { const v = zs.map((z) => z.w * use(Math.min(...team.map((p) => dist(p, z))))), s = v.reduce((a, b) => a + b, 0) || 1; return v.map((x) => x / s); };
			const bonus = (r, p) => (power.some((q) => q.s === p.s && q.roles.indexOf(r) >= 0) ? 0.09 : 0);
			const own = {
				ar: (p) => -2 * outside(dist(p, h), 0.1, 0.28) + bonus('ar', p) - (o.side ? 0.9 * Math.max(0, lean(p) - lean(h)) : 0),
				flex: (p) => -2 * outside(dist(p, h), 0.08, 0.3) - (hold ? 0.3 : 0.08) * dist(p, next) + bonus('flex', p) - (o.side ? 0.5 * Math.max(0, lean(p) - lean(h) - 0.1) : 0),
				entry: (p) => -2 * outside(dist(p, h), 0.07, 0.18) + bonus('entry', p) - (o.side && !hold ? 0.9 * Math.max(0, lean(p) - lean(h)) : 0),
			};
			const score = (a, f, e) => {
				const P = odds([a, f, e, h]);
				let v = own.ar(a) + own.flex(f) + own.entry(e);
				zs.forEach((z, i) => { v += P[i] * (Math.min(0.5, dist(z, h)) + 0.18 * ((z.x - h.x) * (e.x - h.x) + (z.y - h.y) * (e.y - h.y)) / ((dist(z, h) * dist(e, h)) || 1)); });
				[[a, f], [a, e], [f, e]].forEach(([p, q]) => { v -= Math.max(0, 0.12 - dist(p, q)) * 3; });
				return v;
			};
			const keep = (r, n) => spots.filter((p) => own[r](p) > -0.25).sort((p, q) => own[r](q) - own[r](p)).slice(0, n);
			const A = keep('ar', 40), F = keep('flex', 40), E = keep('entry', 24);
			let best = null;
			A.forEach((a) => F.forEach((f) => { if (a !== f) E.forEach((e) => { if (e === a || e === f) return; const v = score(a, f, e); if (!best || v > best.v) best = { v, ar: a, flex: f, entry: e }; }); }));
			const P = odds([best.ar, best.flex, best.entry, h]), crew = [best.ar, best.flex, best.entry, h];
			// Where they most likely come from: the best spawn nobody is standing on, or the best of all if every one is covered.
			const open = zs.map((z, i) => i).filter((i) => crew.every((p) => dist(p, zs[i]) >= R[0])), top = zs[(open.length ? open : zs.map((z, i) => i)).sort((a, b) => P[b] - P[a])[0]];
			const pctOf = (v, all) => (all >= 10 ? ', ' + Math.round(v / all * 100) + '% of ' : ', one of ');
			const near = (list, p) => { const seen = {}; let n = 0; list.forEach((z) => { if (dist(z, p) < R[0]) { n += z.n; const t = nameAt(z), b = t.replace('near ', ''); if (t && !seen[b]) seen[b] = t; } }); return { n, names: Object.values(seen).slice(0, 2).join(' and ') || 'a spawn' }; };
			const ours = (o.zones[h.n] || []).map((z) => ({ x: z[0], y: z[1], n: z[oth] })), oursAll = ours.reduce((s, z) => s + z.n, 0);
			const cap = (t) => t.charAt(0).toUpperCase() + t.slice(1);
			const why = (r, p) => {
				const q = power.find((x) => x.s === p.s && x.roles.indexOf(r) >= 0), t = q ? [q.note] : [];
				const c = near(zs.filter((z) => z.n / total >= 0.05), p), g = near(ours.filter((z) => z.n / (oursAll || 1) >= 0.1), p);
				if (c.n) t.push('Covers ' + c.names + pctOf(c.n, total) + 'their spawns.');
				else if (g.n && r !== 'entry') t.push('Guards ' + g.names + pctOf(g.n, oursAll) + 'your team\u2019s spawns.');
				if (r === 'flex' && hold && dist(p, next) < dist(h, next) * 0.95) t.push('On the way to hill ' + next.n + '. Leave with about 20 seconds left.');
				if (r === 'entry') {
					const c = ((top.x - h.x) * (p.x - h.x) + (top.y - h.y) * (p.y - h.y)) / ((dist(top, h) * dist(p, h)) || 1), n = nameAt(top);
					if (c > 0.5) t.push('Between the hill and ' + (n || 'their likeliest spawn') + (n ? ', where they should come from.' : '.')); 
				}
				if (!t.length) t.push(r === 'ar' ? 'Off the hill, keeping them away from this side.' : r === 'flex' ? 'Second angle on the hill, away from the Main AR.' : 'Closes the nearest way into the hill.');
				return t.slice(0, 2).join(' ');
			};
			const list = (r, pool, sc) => {
				const got = [best[r]];
				pool.map((p) => [sc(p), p]).sort((a, b) => b[0] - a[0]).forEach(([v, p]) => { if (got.length < 3 && v > best.v - 0.09 && got.every((g) => dist(g, p) > 0.07 && g.s !== p.s) && ['ar', 'flex', 'entry'].every((k) => k === r || best[k] !== p)) got.push(p); });
				// A spot a source calls strong is always offered, even when the spawn math prefers another.
				power.filter((q) => q.roles.indexOf(r) >= 0 && !got.some((g) => g.s === q.s)).forEach((q) => { const p = places.find((x) => x.s === q.s && dist(x, h) < 0.4); if (p && !['ar', 'flex', 'entry'].some((k) => k !== r && best[k] === p)) { if (got.length > 2) got.pop(); got.push(p); } });
				return got.map((p) => ({ s: p.s, x: p.x, y: p.y, why: why(r, p), pw: power.some((q) => q.s === p.s && q.roles.indexOf(r) >= 0) ? 1 : 0 }));
			};
			const back = { x: best.entry.x + (best.entry.x - h.x) * 0.35, y: best.entry.y + (best.entry.y - h.y) * 0.35 };
			out[h.n][side] = {
				ar: list('ar', A, (p) => score(p, best.flex, best.entry)), flex: list('flex', F, (p) => score(best.ar, p, best.entry)), entry: list('entry', E, (p) => score(best.ar, best.flex, p)),
				sub: hold ? [{ s: 'On the hill', x: h.x, y: h.y, why: 'One player inside is enough. A second body there is wasted.' }] : [{ s: 'Behind the Entry', x: back.x, y: back.y, why: 'One step behind, to trade. Then you are first onto the hill.' }],
			};
			out[h.n][side].from = { s: nameAt(top), x: top.x, y: top.y, r: (o.zones[h.n].find((z) => z[0] === top.x && z[1] === top.y) || [])[2] }; // where the enemy most likely comes from with everyone in place
		});
	});
	return out;
};
