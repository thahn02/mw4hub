/*
 * The suggested playbook for the live match screen, one per map: every hill, spawn side, role and phase. Called by build.js.
 * Spots come from role-spots.js, leaned to the side the team is spawning on. They are suggestions worked out from pro spawn
 * data, not verified plans: no routes are drawn, because we have no checked wall or door data to draw them on, and the
 * leave times are the engine's defaults. A team adds its own routes and times in the playbook editor.
 */
'use strict';
const roleSpots = require('./role-spots.js');
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y), r3 = (v) => +v.toFixed(3), P = (p) => [r3(p.x), r3(p.y)];
module.exports = function livePlans(o) { // roleSpots options plus spawns: [{x, y}, {x, y}], names: [hill names]
	const near = (p, not) => { const c = o.places.filter((q) => q.s.length > 1 && !q.of && q.s !== not && o.skip.indexOf(q.s) < 0).sort((a, b) => dist(a, p) - dist(b, p))[0]; return c.s; };
	const sa = near(o.spawns[0]), sides = { a: { name: sa, at: P(o.spawns[0]) }, b: { name: near(o.spawns[1], sa), at: P(o.spawns[1]) } }, entries = {};
	const n = o.hills.length, up = (s) => s.toUpperCase();
	['a', 'b'].forEach((s, si) => {
		const plan = roleSpots(Object.assign({}, o, { side: { us: o.spawns[si], them: o.spawns[1 - si] } }));
		const put = (h, duty, phase, e) => { Object.keys(e).forEach((k) => { if (e[k] === undefined || e[k] === '') delete e[k]; }); entries[h + '.' + s + '.' + duty + '.' + phase] = e; };
		for (let i = 0; i < n; i++) {
			const h = i + 1, nx = (i + 1) % n + 1, H = plan[h].enemy, B = plan[h].own, N = plan[nx].enemy, hill = o.hills[i], to = o.hills[nx - 1];
			const alt = (l) => (l[1] ? l[1].s : ''), ex = H.from.s ? 'They should come from ' + H.from.s.replace(/^near /, 'near ') : 'Watch the far side';
			put(h, 'ar', 'hold', { say: 'HOLD ' + up(H.ar[0].s), sub: 'Stop them spawning behind you', at: P(H.ar[0]), face: P(hill), alt: alt(H.ar) });
			put(h, 'flex', 'hold', { say: 'WATCH ' + up(H.flex[0].s), sub: 'Help the nearest teammate', at: P(H.flex[0]), face: P(H.from), alt: alt(H.flex) });
			put(h, 'entry', 'hold', { say: 'PRESSURE ' + up(H.entry[0].s), sub: ex, at: P(H.entry[0]), face: P(H.from), alt: alt(H.entry) });
			put(h, 'sub', 'hold', { say: 'HOLD P' + h, sub: 'Stay in the hill. One is enough', at: P(hill), face: P(H.from) });
			put(h, 'ar', 'rotate', { say: 'ROTATE NOW \u00b7 ' + up(N.ar[0].s), sub: 'Be set before P' + nx + ' opens', to: N.ar[0].s, from: H.ar[0].s, at: P(N.ar[0]), face: P(to), alt: alt(N.ar) });
			put(h, 'flex', 'rotate', { say: 'ROTATE \u00b7 ' + up(N.flex[0].s), sub: 'Cover the Main AR, then follow', to: N.flex[0].s, from: H.flex[0].s, at: P(N.flex[0]), face: P(N.from), alt: alt(N.flex), after: 'ar' });
			put(h, 'entry', 'rotate', { say: 'CLEAR P' + nx + ' \u00b7 ' + up(N.entry[0].s), sub: 'Check the corners, wait for your trade', to: N.entry[0].s, from: H.entry[0].s, at: P(N.entry[0]), face: P(to), alt: alt(N.entry) });
			put(h, 'sub', 'rotate', { say: 'GO TO P' + nx, sub: 'Get in as it opens', to: 'P' + nx, from: 'P' + h, at: P(to), face: P(N.from) });
			const br = { ar: { say: 'COVER FROM ' + up(B.ar[0].s), sub: 'Hold the lane into P' + h, at: P(B.ar[0]), face: P(hill), alt: alt(B.ar) }, flex: { say: 'PINCH FROM ' + up(B.flex[0].s), sub: 'Go when the Entry goes', at: P(B.flex[0]), face: P(hill), alt: alt(B.flex) }, entry: { say: 'FIRST IN \u00b7 ' + up(B.entry[0].s), sub: 'Clear the first corner, call it', at: P(B.entry[0]), face: P(hill), alt: alt(B.entry) }, sub: { say: 'TRADE THE ENTRY', sub: 'Then get on P' + h, at: P(hill), face: P(B.from) } };
			Object.keys(br).forEach((d) => { put(h, d, 'break', Object.assign({}, br[d])); if (h === 1) put(1, d, 'open', Object.assign({}, br[d])); });
		}
	});
	return { sides, book: { id: 'suggested', kind: 'suggested', name: 'Suggested plan', entries } };
};
