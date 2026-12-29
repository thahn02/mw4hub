/*
 * The suggested rotation for every Hardpoint hill, spawn side and role: where to go for the next hill, and when to leave.
 * Called by build.js. Spots come from role-spots.js, leaned to the side the team is spawning on. They are suggestions worked
 * out from pro spawn data, not verified plans: no routes are drawn, because we have no checked wall or door data to draw
 * them on, and the leave times are plain defaults.
 */
'use strict';
const roleSpots = require('./role-spots.js');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), r3 = (v) => +v.toFixed(3), P = (p) => [r3(p.x), r3(p.y)];
// Seconds left on the hill when each role should go. The Main AR first, the hill player last.
const LEAVE = { ar: 25, flex: 20, entry: 15, sub: 5 };
module.exports = function rotations(o) { // roleSpots options plus spawns: [{x, y}, {x, y}]
	const near = (p, not) => o.places.filter((q) => q.s.length > 1 && !q.of && q.s !== not && o.skip.indexOf(q.s) < 0).sort((a, b) => dist(a, p) - dist(b, p))[0].s;
	const sa = near(o.spawns[0]), sides = { a: { name: sa, at: P(o.spawns[0]) }, b: { name: near(o.spawns[1], sa), at: P(o.spawns[1]) } }, hills = {}, n = o.hills.length;
	for (let i = 0; i < n; i++) hills[i + 1] = {};
	['a', 'b'].forEach((s, si) => {
		const plan = roleSpots(Object.assign({}, o, { side: { us: o.spawns[si], them: o.spawns[1 - si] } }));
		for (let i = 0; i < n; i++) {
			const h = i + 1, nx = (i + 1) % n + 1, H = plan[h].enemy, N = plan[nx].enemy, to = o.hills[nx - 1], alt = (l) => (l[1] ? l[1].s : '');
			hills[h][s] = {
				ar: { to: N.ar[0].s, from: H.ar[0].s, at: P(N.ar[0]), alt: alt(N.ar), why: 'Be set before hill ' + nx + ' opens.' },
				flex: { to: N.flex[0].s, from: H.flex[0].s, at: P(N.flex[0]), alt: alt(N.flex), why: 'Cover the Main AR, then follow.' },
				entry: { to: N.entry[0].s, from: H.entry[0].s, at: P(N.entry[0]), alt: alt(N.entry), why: 'Check the corners and wait for your trade.' },
				sub: { to: 'Hill ' + nx, from: 'Hill ' + h, at: P(to), alt: '', why: 'Stay for the last points, then get in as it opens.' },
			};
		}
	});
	return { sides, hills, leave: LEAVE };
};
