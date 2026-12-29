/* MW4 Hub - reading a recording's minimap. Plain arithmetic on pixel arrays, with no page code, so it runs the same in a
   browser and in the tests (tools/test-review.js).

   How a position is found: the minimap is a small window onto the map with the player in the middle. The window is shrunk
   to the scale of the site's own top-down map picture, reduced to its outlines, and slid over the map's outlines until the
   walls line up. Where its centre lands is where the player stands. Every wall in view acts as a landmark.
   If the minimap turns with the player, the turn that makes the walls line up is the way the player faces.
   If it stays north-up, the facing is read from the shape of the arrow in the middle instead, when there is one.

   Not yet checked against real Modern Warfare 4 footage: see docs/game-review.md. */
(function (root, make) { if (typeof module === 'object' && module.exports) module.exports = make(); else root.MW4Vision = make(); })(typeof self !== 'undefined' ? self : this, function () {
	'use strict';
	function gray(rgba, n) { var g = new Float32Array(n); for (var i = 0, j = 0; i < n; i++, j += 4) g[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2]; return g; }
	// Resize by averaging the source pixels each new pixel covers (shrinking) or blending the nearest four (enlarging).
	function scale(g, w, h, W, H) {
		var o = new Float32Array(W * H), sx = w / W, sy = h / H, x, y;
		if (sx <= 1 && sy <= 1) { for (y = 0; y < H; y++) for (x = 0; x < W; x++) o[y * W + x] = at(g, w, h, (x + 0.5) * sx - 0.5, (y + 0.5) * sy - 0.5); return o; }
		for (y = 0; y < H; y++) { var y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(h, Math.ceil((y + 1) * sy))); for (x = 0; x < W; x++) { var x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(w, Math.ceil((x + 1) * sx))), s = 0; for (var yy = y0; yy < y1; yy++) for (var xx = x0; xx < x1; xx++) s += g[yy * w + xx]; o[y * W + x] = s / ((y1 - y0) * (x1 - x0)); } }
		return o;
	}
	function at(g, w, h, x, y) { x = x < 0 ? 0 : x > w - 1 ? w - 1 : x; y = y < 0 ? 0 : y > h - 1 ? h - 1 : y; var x0 = x | 0, y0 = y | 0, x1 = x0 + 1 < w ? x0 + 1 : x0, y1 = y0 + 1 < h ? y0 + 1 : y0, fx = x - x0, fy = y - y0; return (g[y0 * w + x0] * (1 - fx) + g[y0 * w + x1] * fx) * (1 - fy) + (g[y1 * w + x0] * (1 - fx) + g[y1 * w + x1] * fx) * fy; }
	function sobel(g, w, h) { var e = new Float32Array(w * h); for (var y = 1; y < h - 1; y++) for (var x = 1; x < w - 1; x++) { var i = y * w + x, gx = g[i - w + 1] + 2 * g[i + 1] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - 1] - g[i + w - 1], gy = g[i + w - 1] + 2 * g[i + w] + g[i + w + 1] - g[i - w - 1] - 2 * g[i - w] - g[i - w + 1]; e[i] = Math.sqrt(gx * gx + gy * gy); } return e; }
	// The map picture as outlines, at two sizes: a small one to find the player anywhere, a larger one to place them well.
	function maps(g, w, h) { var one = function (n) { return { w: n, h: n, e: sobel(scale(g, w, h, n, n), n, n) }; }; return { c: one(128), f: one(256) }; }
	// Turn a square picture. ang is how far the player faces clockwise from north; the result is that view put north-up.
	function rotate(g, n, ang) { if (!ang) return g; var o = new Float32Array(n * n), r = ang * Math.PI / 180, cs = Math.cos(r), sn = Math.sin(r), c = (n - 1) / 2; for (var y = 0; y < n; y++) for (var x = 0; x < n; x++) { var wx = x - c, wy = y - c; o[y * n + x] = at(g, n, n, c + cs * wx + sn * wy, c - sn * wx + cs * wy); } return o; }
	// The minimap's outlines inside a ring: the corners are left out (they change as it turns) and so is the middle (the arrow).
	function patch(g, n, ang) {
		var e = sobel(rotate(g, n, ang), n, n), c = (n - 1) / 2, R = n / 2 - 2, r0 = Math.max(2, n * 0.14), dx = [], dy = [], v = [], s2 = 0;
		for (var y = 1; y < n - 1; y++) for (var x = 1; x < n - 1; x++) { var d = Math.hypot(x - c, y - c); if (d > R || d < r0) continue; dx.push(x); dy.push(y); v.push(e[y * n + x]); s2 += e[y * n + x] * e[y * n + x]; }
		var mean = 0, i; for (i = 0; i < v.length; i++) mean += v[i]; mean /= v.length || 1; s2 = 0; for (i = 0; i < v.length; i++) { v[i] -= mean; s2 += v[i] * v[i]; }
		return { n: n, dx: dx, dy: dy, v: v, s2: s2 };
	}
	// How well the minimap's outlines match the map's with its top-left corner at (tx, ty): 0 no match, 1 identical.
	// Both sides have their average taken off first, so plain texture or noise scores near 0 instead of looking like a match.
	function score(tp, p, tx, ty) { var s = 0, m1 = 0, m2 = 0, e = tp.e, w = tp.w, n = p.v.length; for (var i = 0; i < n; i++) { var m = e[(ty + p.dy[i]) * w + tx + p.dx[i]]; s += p.v[i] * m; m1 += m; m2 += m * m; } var vm = m2 - m1 * m1 / n; return vm > 1e-6 && p.s2 > 1e-6 ? s / Math.sqrt(vm * p.s2) : 0; }
	function sweep(tp, p, x0, x1, y0, y1, step, best) {
		// The player can stand at the very edge of the map, so the window may hang half off it.
		var lo = -Math.floor(p.n / 2), hx = tp.w - Math.ceil(p.n / 2), hy = tp.h - Math.ceil(p.n / 2); x0 = Math.max(lo, x0); y0 = Math.max(lo, y0); x1 = Math.min(hx, x1); y1 = Math.min(hy, y1);
		for (var ty = y0; ty <= y1; ty += step) for (var tx = x0; tx <= x1; tx += step) { var s = edge(tp, p, tx, ty); if (s > best.s) { best.s = s; best.tx = tx; best.ty = ty; best.p = p; } }
		return best;
	}
	function edge(tp, p, tx, ty) { if (tx >= 0 && ty >= 0 && tx + p.n <= tp.w && ty + p.n <= tp.h) return score(tp, p, tx, ty); var s = 0, m1 = 0, m2 = 0, e = tp.e, w = tp.w, h = tp.h, n = p.v.length; for (var i = 0; i < n; i++) { var x = tx + p.dx[i], y = ty + p.dy[i], m = x < 0 || y < 0 || x >= w || y >= h ? 0 : e[y * w + x]; s += p.v[i] * m; m1 += m; m2 += m * m; } var vm = m2 - m1 * m1 / n; return vm > 1e-6 && p.s2 > 1e-6 ? s / Math.sqrt(vm * p.s2) : 0; }
	/* Where the player is. mini: { g, w, h } grey pixels of the minimap, cropped square.
	   o.span: how much of the map's width the minimap shows (0.2 = a fifth). o.rot: the minimap turns with the player.
	   o.prior: { x, y, ang } from the frame before, which makes it a short local search. Without it the whole map is searched.
	   Returns { x, y, ang, score }. ang is the facing when o.rot, otherwise null. */
	function locate(M, mini, o) {
		var nf = Math.max(12, Math.round(o.span * M.f.w)), gf = scale(mini.g, mini.w, mini.h, nf, nf), best = { s: -1 }, a, pa;
		if (o.prior) {
			var px = Math.round(o.prior.x * M.f.w - nf / 2), py = Math.round(o.prior.y * M.f.h - nf / 2), win = o.win || 10;
			// o.spin: the player whipped round between frames, so every direction is tried at the place they were
			if (o.rot && o.spin) { for (a = 0; a < 360; a += 8) sweep(M.f, withAng(patch(gf, nf, a), a), px - win, px + win, py - win, py + win, 2, best); pa = best.p.ang; var b4 = { s: -1 }; for (a = -6; a <= 6; a += 1) sweep(M.f, withAng(patch(gf, nf, pa + a), pa + a), best.tx - 2, best.tx + 2, best.ty - 2, best.ty + 2, 1, b4); best = b4; }
			else if (o.rot) { for (a = -12; a <= 12; a += 4) sweep(M.f, withAng(patch(gf, nf, o.prior.ang + a), o.prior.ang + a), px - win, px + win, py - win, py + win, 2, best); pa = best.p.ang; var b2 = { s: -1 }; for (a = -3; a <= 3; a += 1) sweep(M.f, withAng(patch(gf, nf, pa + a), pa + a), best.tx - 2, best.tx + 2, best.ty - 2, best.ty + 2, 1, b2); best = b2; }
			else { sweep(M.f, withAng(patch(gf, nf, 0), 0), px - win, px + win, py - win, py + win, 1, best); }
		} else {
			var nc = Math.max(8, Math.round(o.span * M.c.w)), gc = scale(mini.g, mini.w, mini.h, nc, nc), c = { s: -1 };
			if (o.rot) for (a = 0; a < 360; a += 8) sweep(M.c, withAng(patch(gc, nc, a), a), -nc, M.c.w, -nc, M.c.h, 2, c); else sweep(M.c, withAng(patch(gc, nc, 0), 0), -nc, M.c.w, -nc, M.c.h, 1, c);
			if (c.s < 0) return { x: null, y: null, ang: null, score: 0 };
			var fx = Math.round((c.tx + nc / 2) / M.c.w * M.f.w - nf / 2), fy = Math.round((c.ty + nc / 2) / M.c.h * M.f.h - nf / 2), ca = c.p.ang;
			if (o.rot) { for (a = -8; a <= 8; a += 2) sweep(M.f, withAng(patch(gf, nf, ca + a), ca + a), fx - 4, fx + 4, fy - 4, fy + 4, 2, best); pa = best.p.ang; var b3 = { s: -1 }; for (a = -1; a <= 1; a += 1) sweep(M.f, withAng(patch(gf, nf, pa + a), pa + a), best.tx - 2, best.tx + 2, best.ty - 2, best.ty + 2, 1, b3); best = b3; }
			else sweep(M.f, withAng(patch(gf, nf, 0), 0), fx - 4, fx + 4, fy - 4, fy + 4, 1, best);
		}
		if (best.s < 0) return { x: null, y: null, ang: null, score: 0 };
		return { x: (best.tx + nf / 2) / M.f.w, y: (best.ty + nf / 2) / M.f.h, ang: o.rot ? ((best.p.ang % 360) + 360) % 360 : null, score: best.s };
	}
	function withAng(p, a) { p.ang = a; return p; }
	// The facing from the arrow drawn in the middle of a north-up minimap: the bright shape's point is the corner farthest
	// from its centre of weight. Returns degrees clockwise from north, or null when no clear pointed shape is there.
	function arrow(mini) {
		var k = Math.max(9, Math.round(Math.min(mini.w, mini.h) * 0.2)) | 1, x0 = Math.round((mini.w - k) / 2), y0 = Math.round((mini.h - k) / 2), mx = 0, mean = 0, x, y, v, c = (k - 1) / 2;
		for (y = 0; y < k; y++) for (x = 0; x < k; x++) { v = mini.g[(y0 + y) * mini.w + x0 + x]; mean += v; if (v > mx) mx = v; } mean /= k * k; if (mx - mean < 40) return null;
		// Only the bright shape sitting on the exact centre counts. Walls and other icons nearby are separate shapes;
		// if one runs into the arrow, or the shape reaches the edge of the patch, the answer is "not known".
		var thr = mean + (mx - mean) * 0.6, on = new Uint8Array(k * k), stack = [], pts = [], cx = 0, cy = 0, edge = false;
		for (y = 0; y < k; y++) for (x = 0; x < k; x++) if (mini.g[(y0 + y) * mini.w + x0 + x] >= thr) { on[y * k + x] = 1; if (Math.hypot(x - c, y - c) <= 2.5) stack.push([x, y]); }
		stack.forEach(function (p) { on[p[1] * k + p[0]] = 2; });
		while (stack.length) { var p = stack.pop(); pts.push(p); cx += p[0]; cy += p[1]; if (p[0] === 0 || p[1] === 0 || p[0] === k - 1 || p[1] === k - 1) edge = true; for (var dy = -1; dy <= 1; dy++) for (var dx = -1; dx <= 1; dx++) { var nx = p[0] + dx, ny = p[1] + dy; if (nx >= 0 && ny >= 0 && nx < k && ny < k && on[ny * k + nx] === 1) { on[ny * k + nx] = 2; stack.push([nx, ny]); } } }
		if (edge || pts.length < 6 || pts.length > k * k * 0.5) return null; cx /= pts.length; cy /= pts.length;
		pts.sort(function (a, b) { return Math.hypot(b[0] - cx, b[1] - cy) - Math.hypot(a[0] - cx, a[1] - cy); }); var far = Math.hypot(pts[0][0] - cx, pts[0][1] - cy), tx = 0, ty = 0, n = 0;
		pts.forEach(function (q) { if (Math.hypot(q[0] - pts[0][0], q[1] - pts[0][1]) <= 1.6) { tx += q[0]; ty += q[1]; n++; } }); tx /= n; ty /= n;
		if (far / Math.sqrt(pts.length / Math.PI) < 1.25) return null; // too round to have a point
		return ((Math.atan2(tx - cx, -(ty - cy)) * 180 / Math.PI) + 360) % 360;
	}
	// How different two small crops are, 0 to 255. Used to notice that the kill feed changed.
	function differ(a, b) { if (!a || !b || a.length !== b.length) return 255; var s = 0; for (var i = 0; i < a.length; i++) s += Math.abs(a[i] - b[i]); return s / a.length; }
	return { gray: gray, scale: scale, sobel: sobel, maps: maps, rotate: rotate, locate: locate, arrow: arrow, differ: differ };
});
