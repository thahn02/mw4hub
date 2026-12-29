#!/usr/bin/env node
/*
 * Runs the live match and playbook pages in a real browser: a whole match through a second rotation, flips, undo, sync,
 * late join, sleep, refresh, a second window, layouts, the playbook editor, and a caller with two teammates.
 * The team part needs the `peer` package (npm i peer) for a relay on this machine; without it that part is skipped and says so.
 * Run: node build.js && node tools/check-live.js
 */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path'), { chromium } = require('playwright');
const DIST = path.join(__dirname, '..', 'dist'), SHOTS = process.env.SHOTS || '', TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp' };
const server = http.createServer((q, r) => { let f = path.join(DIST, decodeURIComponent(q.url.split('?')[0])); if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html'); if (!fs.existsSync(f)) { r.writeHead(404); return r.end(); } r.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' }); r.end(fs.readFileSync(f)); });
const bad = []; let n = 0, where = '';
const ok = (v, m) => { n++; if (!v) bad.push(where + ': ' + m); };
(async () => {
	await new Promise((r) => server.listen(0, r));
	const base = 'http://localhost:' + server.address().port + '/', br = await chromium.launch(), open = async (o, clock) => { const c = await br.newContext(Object.assign({ serviceWorkers: 'block', viewport: { width: 390, height: 844 }, hasTouch: true }, o)); const p = await c.newPage(); p.on('pageerror', (e) => /ViewTransition/.test(e.message) || bad.push(where + ': script error: ' + e.message)); p.on('dialog', (d) => d.accept()); if (clock) await p.clock.install({ time: new Date('2026-12-29T20:00:00Z') }); return p; };
	const st = (p) => p.evaluate(() => { const g = (s) => ((document.querySelector(s) || {}).textContent || '').replace(/\u00a0/g, ' '); return { hill: g('[data-lv-hill]'), left: +g('[data-lv-left]'), next: g('[data-lv-next]'), side: g('[data-lv-side]'), say: g('[data-lv-say]'), sub: g('[data-lv-sub]'), src: g('[data-lv-src]'), alerts: +document.querySelector('[data-live]').getAttribute('data-alerts') || 0, path: (document.querySelector('.lv-path') || { getAttribute() { return ''; } }).getAttribute('points') }; });
	const start = async (p, map, role, side) => { await p.goto(base + 'live/?map=' + map); await p.click('[data-ls-role=' + role + ']'); await p.click('.ls-side[data-ls-side=' + side + ']'); await p.click('[data-ls-start]'); };

	// Setup and a full match, each role on each side, on one phone.
	const p = await open({}, true);
	where = 'setup'; await p.goto(base + 'live/');
	ok(await p.locator('[data-ls-start]').isDisabled(), 'cannot start before the spawn is picked');
	await p.click('.ls-zone.is-b'); ok(await p.locator('.ls-side.is-b.is-on').count() === 1 && await p.locator('[data-ls-start]').innerText() === 'Tap when P1 opens', 'tapping the map picks the side, and the start cue shows');
	ok(await p.evaluate(() => document.querySelector('[data-ls-start]').getBoundingClientRect().bottom <= document.querySelector('.tabbar').getBoundingClientRect().top), 'everything to start a match is on one phone screen');
	if (SHOTS) await p.screenshot({ path: SHOTS + '/live-setup.png' });
	for (const role of ['ar', 'flex', 'entry', 'sub']) for (const side of ['a', 'b']) {
		where = 'match ' + role + ' ' + side; await p.evaluate(() => localStorage.removeItem('mw4hub:live')); await start(p, 'lotus', role, side); await p.clock.runFor(300);
		let s = await st(p); ok(s.hill === 'P1' && s.left === 60 && s.src.startsWith('Suggested'), 'starts on P1 at 60: ' + JSON.stringify(s));
		const seen = []; for (let h = 0; h < 13; h++) { await p.clock.runFor(30000); s = await st(p); seen.push(s.hill + s.next); await p.clock.runFor(30000); }
		ok(seen.join() === 'P1P2,P2P3,P3P4,P4P5,P5P6,P6P1,P1P2,P2P3,P3P4,P4P5,P5P6,P6P1,P1P2', 'goes round twice by itself: ' + seen.join());
		s = await st(p); ok(s.alerts === 13, 'one alert per rotation, got ' + s.alerts);
	}

	// The fictional plan on screen, with the flip at 17.
	where = 'demo'; await p.goto(base + 'live/?demo=1');
	const role = async (r) => { await p.click('[data-lv-sync]'); await p.selectOption('[data-lp-role]', r); await p.click('[data-lp-close]'); };
	await role('ar'); await p.clock.runFor(4100); let s = await st(p); // 24 -> 20
	ok(s.left === 20 && s.say === 'ROTATE NOW \u00b7 BACK GARAGE' && s.sub === 'Outer lane \u2192 watch rear stairs', 'anchor at 20: ' + JSON.stringify(s)); const route = s.path;
	const want = { sub: ['HOLD P2 \u00b7 15s MORE', 'Leave at 5s via short door'], entry: ['CLEAR P3 \u00b7 FRONT DOOR', 'Stop at first corner for trade'], flex: ['COVER OUTER CROSS', 'Take mid after anchor crosses'] };
	for (const r of Object.keys(want)) { await role(r); s = await st(p); ok(s.left === 20 && s.say === want[r][0] && s.sub === want[r][1], r + ' at 20: ' + s.say + ' / ' + s.sub); }
	await role('ar'); await p.clock.runFor(3000); let a0 = (await st(p)).alerts; await p.click('[data-lv-flip]'); s = await st(p);
	ok(s.left === 17 && s.hill === 'P2' && s.side === 'Tower' && s.say === 'ROTATE NOW \u00b7 REAR STAIRS' && s.path && s.path !== route && s.alerts === a0 + 1, 'flip at 17: new route at once, clock untouched: ' + JSON.stringify(s));
	if (SHOTS) await p.screenshot({ path: SHOTS + '/live-flip.png' });
	await p.click('[data-lv-flip]'); ok((await st(p)).side === 'Tower', 'a double tap is one flip');
	await p.clock.runFor(1000); await p.click('[data-lv-undo]'); s = await st(p); ok(s.side === 'Dock' && s.left === 16 && s.alerts === a0 + 1, 'undo is quiet and keeps the clock');
	await p.clock.runFor(16000); ok((await st(p)).hill === 'P3', 'carries on to P3');

	// Sync, refresh, sleep, second window, late join, countdown, orders.
	where = 'sync'; await p.evaluate(() => localStorage.removeItem('mw4hub:live')); await start(p, 'rooftops', 'ar', 'a'); await p.clock.runFor(20000);
	await p.click('[data-lv-sync]'); await p.click('[data-lp-adj="1"]'); await p.click('[data-lp-adj="1"]'); ok((await st(p)).left === 42, '+1 twice'); await p.click('[data-lp-adj="-1"]'); ok((await st(p)).left === 41, '-1');
	await p.click('[data-lp-hill="4"]'); s = await st(p); ok(s.hill === 'P4' && s.left === 41 && s.side === 'Parking Lot', 'set the hill, keep the time and side');
	await p.click('[data-lp-pause]'); await p.clock.runFor(9000); ok((await st(p)).left === 41, 'paused'); await p.click('[data-lp-pause]'); await p.clock.runFor(1000); ok((await st(p)).left === 40, 'resumed');
	await p.clock.runFor(38000); await p.click('[data-lp-new]'); s = await st(p); ok(s.hill === 'P5' && s.left === 60 && !(await p.locator('[data-lv-panel]').isVisible()), 'New hill now, two taps from the match');
	where = 'refresh'; await p.clock.runFor(37000); a0 = (await st(p)).alerts; ok(a0 > 0, 'alerted'); await p.goto(base + 'live/'); await p.clock.runFor(300); s = await st(p); ok(s.hill === 'P5' && s.left <= 23 && s.left >= 21 && s.alerts === 0, 'a refresh restores the match and does not repeat the alert: ' + JSON.stringify(s));
	where = 'sleep'; await p.clock.fastForward(150000); await p.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); s = await st(p); ok(s.hill === 'P2' && s.left >= 51 && s.left <= 53, 'right after 2.5 minutes asleep: ' + JSON.stringify(s));
	where = 'orders'; await p.click('[data-lv-order=regroup]'); ok(/REGROUP/.test((await st(p)).say), 'Regroup'); await p.click('[data-lv-order=break]'); s = await st(p); ok(/^COVER FROM/.test(s.say), 'Break: ' + s.say); await p.clock.runFor(60000); ok(!/COVER FROM/.test((await st(p)).say), 'an order ends with its hill');
	where = 'end'; await p.click('[data-lv-sync]'); await p.click('[data-lp-end]'); ok(await p.locator('[data-lv-done] a').getAttribute('href') === '../log/?map=rooftops&mode=hp', 'ends and links to the log'); await p.click('[data-lv-again]'); ok(await p.locator('.ls').count() === 1, 'new match');
	where = 'late'; await p.click('.ls-side.is-a'); await p.click('.ls-go summary'); await p.selectOption('[data-ls-hill]', '3'); await p.fill('[data-ls-left]', '25'); await p.click('[data-ls-late]'); s = await st(p); ok(s.hill === 'P3' && s.left === 25, 'late join');
	where = 'countdown'; await p.evaluate(() => localStorage.removeItem('mw4hub:live')); await p.goto(base + 'live/'); await p.click('.ls-side.is-a'); await p.click('.ls-go summary'); await p.click('[data-ls-count]'); s = await st(p); ok(s.hill === 'P1 in' && s.left === 15, 'counts down'); await p.clock.runFor(15100); s = await st(p); ok(s.hill === 'P1' && s.left === 60, 'into P1');
	{ where = 'second window'; const p2 = await p.context().newPage(); await p2.goto(base + 'live/'); await p.click('[data-lv-flip]'); await p2.waitForFunction((x) => document.querySelector('[data-lv-side]').textContent === x, (await st(p)).side, { timeout: 4000 }).catch(() => ok(false, 'a second window follows the flip')); n++; await p2.close(); }

	// Layouts: nothing off screen, nothing scrolls, big targets, on every map.
	for (const [w, h, nm] of [[320, 568, 'small phone'], [390, 844, 'phone'], [390, 664, 'phone with browser bars'], [844, 390, 'phone sideways'], [667, 375, 'small phone sideways'], [1366, 768, 'laptop'], [1920, 1080, 'second monitor']]) {
		const q = await open({ viewport: { width: w, height: h } }, true);
		for (const m of ['lithium', 'lotus', 'munition', 'reactor-u92', 'rooftops', 'sentry']) {
			where = nm + ' ' + m; await q.evaluate(() => localStorage.clear()).catch(() => {}); await start(q, m, 'flex', 'b'); await q.clock.runFor(41000);
			const r = await q.evaluate(() => { const W = innerWidth, H = innerHeight, out = [], over = []; document.querySelectorAll('.lv-top *, .lv-say, .lv-sub, .lv-role, .lv-ctl button').forEach((e) => { if (e.hidden) return; const b = e.getBoundingClientRect(); if (b.left < -1 || b.right > W + 1 || b.top < -1 || b.bottom > H + 1) out.push((e.className || e.tagName + ':' + e.textContent) + ' ' + [b.left, b.top, b.right, b.bottom].map(Math.round)); }); const f = document.querySelector('[data-lv-flip]').getBoundingClientRect(), a = document.querySelector('.lv-act').getBoundingClientRect(), c = document.querySelector('.lv-ctl').getBoundingClientRect(), t = document.querySelector('.lv-top').getBoundingClientRect(), mp = document.querySelector('.lv-map').getBoundingClientRect(); if (a.bottom > c.top + 1 || t.bottom > a.top + 1) over.push('text'); scrollTo(0, 500); return { out, over, flip: [f.width, f.height], scroll: scrollY, map: mp.height, small: [...document.querySelectorAll('.lv-ctl button:not([hidden])')].filter((e) => e.offsetHeight < 40).length }; });
			ok(!r.out.length && !r.over.length && r.scroll === 0 && r.flip[0] >= 170 && r.flip[1] >= 60 && r.map > 110 && !r.small, JSON.stringify(r));
		}
		await q.click('[data-lv-flip]'); ok(await q.evaluate(() => { const u = document.querySelector('[data-lv-undo]').getBoundingClientRect(), o = document.querySelector('[data-lv-orders]').getBoundingClientRect(); return u.height > 0 && u.top <= o.top + 1 && u.bottom >= o.bottom - 1; }), 'Undo covers the three orders behind it');
		if (SHOTS) await q.screenshot({ path: SHOTS + '/live-' + w + '.png' }); await q.context().close();
	}
	where = 'contrast'; await p.goto(base + 'live/?demo=1');
	const low = await p.evaluate(() => { const lum = (c) => { const v = c.match(/[\d.]+/g).slice(0, 3).map((x) => { x /= 255; return x <= 0.03928 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4); }); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; }, bg = (e) => { while (e) { const c = getComputedStyle(e).backgroundColor; if (!/, 0\)|transparent/.test(c)) return c; e = e.parentElement; } return 'rgb(0,0,0)'; }; return ['.lv-time', '.lv-hill span', '.lv-next span', '.lv-top em', '.lv-side', '.lv-role', '.lv-say', '.lv-sub', '.lv-flip b', '.lv-sync', '.lv-orders button'].map((s) => { const e = document.querySelector(s), a = lum(getComputedStyle(e).color), b = lum(bg(e)); return [s, +((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(1)]; }).filter((x) => x[1] < 4.5); });
	ok(await p.evaluate(() => document.querySelector('.lv-act').contains(document.querySelector('.lv-pop'))), 'alerts never cover the map');
	ok(!low.length, 'low contrast: ' + JSON.stringify(low));

	// Playbook: change a step, check, publish, use it, share it.
	where = 'playbook'; await p.evaluate(() => localStorage.clear()); await p.goto(base + 'playbook/?map=lotus');
	ok(await p.locator('.pb-cov .is-sug').count() === 48 && await p.locator('.pb-cov .is-none').count() === 0, 'every hill, side and role has a suggestion');
	await p.click('[data-pb-tool=path]'); const mb = await p.locator('[data-pb-stage]').boundingBox(); for (const [x, y] of [[0.3, 0.4], [0.5, 0.5], [0.6, 0.7]]) await p.mouse.click(mb.x + mb.width * x, (await p.locator('[data-pb-stage]').boundingBox()).y + mb.height * y);
	await p.fill('[data-pb-f=say]', 'Rotate now \u00b7 my spot'); await p.press('[data-pb-f=say]', 'Tab'); await p.fill('[data-pb-f=travel]', '12'); await p.press('[data-pb-f=travel]', 'Tab'); await p.fill('[data-pb-f=setup]', '6'); await p.press('[data-pb-f=setup]', 'Tab');
	ok(/18s/.test(await p.locator('.pb-leave').innerText()) && await p.locator('.pb-cov .is-team').count() === 1, 'leave time is travel plus setup, and coverage counts the step');
	const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('mw4hub:playbooks'))[0]); ok(saved.entries['1.a.ar.rotate'].path.length === 3 && !saved.pub, 'route of three points saved as a draft: ' + JSON.stringify(saved.entries['1.a.ar.rotate']));
	await p.goto(base + 'live/?map=lotus'); ok(await p.locator('[data-ls-book] option').count() === 1, 'a draft is not offered on the live screen');
	await p.goto(base + 'playbook/?map=lotus'); await p.click('[data-pb-pub]'); if (SHOTS) await p.screenshot({ path: SHOTS + '/playbook.png', fullPage: true });
	await p.goto(base + 'live/?map=lotus'); await p.selectOption('[data-ls-book]', { index: 1 }); await p.click('[data-ls-role=ar]'); await p.click('.ls-side.is-a'); await p.click('[data-ls-start]'); await p.clock.runFor(41500); s = await st(p); ok(/^HOLD/.test(s.say) && s.left === 19, 'still holding at 19: ' + s.say); await p.clock.runFor(1000); s = await st(p); ok(s.say === 'ROTATE NOW \u00b7 MY SPOT' && s.src.startsWith('Team plan') && s.path, 'the team plan runs live: ' + JSON.stringify(s));
	await p.goto(base + 'playbook/?map=lotus'); await p.click('[data-pb-test]'); await p.waitForSelector('[data-lv]'); ok((await st(p)).left === 34, 'Test this step opens just before it'); 
	{ const link = await p.evaluate(() => { const b = JSON.parse(localStorage.getItem('mw4hub:playbooks'))[0]; return btoa(unescape(encodeURIComponent(JSON.stringify({ map: b.map, name: '<img src=x onerror=alert(1)>', entries: b.pub.entries })))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); }); const q = await open({}); await q.goto(base + 'playbook/#b=' + link); ok(await q.locator('.pb-cov .is-team').count() === 1 && await q.locator('[data-playbook] img[src=x]').count() === 0, 'a plan link opens on another device, safely'); await q.context().close(); }
	await p.goto(base + 'playbook/?map=lotus'); await p.click('[data-pb-reset]'); ok(await p.locator('.pb-cov .is-team').count() === 0, 'back to the suggestion');
	ok(!(await p.evaluate(() => document.documentElement.scrollWidth > innerWidth)), 'the playbook fits a phone');

	// A caller and two teammates.
	let PeerServer = null; try { PeerServer = require('peer').PeerServer; } catch (e) { console.log('Team test skipped: the peer package is not installed.'); }
	if (PeerServer) {
		where = 'team'; const port = 9391; let relay = PeerServer({ port, path: '/r', host: '127.0.0.1' });
		const cfg = { host: '127.0.0.1', port, path: '/r', secure: false, config: { iceServers: [] } }, phone = async (skew) => { const q = await open({}); await q.addInitScript((c) => { window.MW4_PEER = c.cfg; if (c.skew) { const D = Date.now; Date.now = () => D() + c.skew; } }, { cfg, skew }); return q; };
		const c = await phone(0), m1 = await phone(7300), m2 = await phone(-4100); // teammates with clocks that are off
		await c.goto(base + 'live/?map=munition'); await c.click('summary:has-text("Play as a team")'); await c.click('[data-ls-host]'); const code = (await c.locator('.ls-team b').innerText()).split(' ').pop(); await c.waitForFunction(() => /Waiting for teammates/.test(document.querySelector('.ls-team').textContent), null, { timeout: 15000 });
		await m1.goto(base + 'live/?join=' + code); await m2.goto(base + 'live/?join=' + code); await c.waitForFunction(() => /2 teammates/.test(document.querySelector('.ls-team').textContent), null, { timeout: 20000 });
		await m1.click('[data-ls-role=entry]'); await m2.click('[data-ls-role=sub]'); await c.click('[data-ls-role=ar]'); await c.click('.ls-side.is-a'); await c.click('[data-ls-start]');
		await m1.waitForSelector('[data-lv]', { timeout: 8000 }); await m2.waitForSelector('[data-lv]', { timeout: 8000 }); await c.waitForTimeout(3200);
		let all = await Promise.all([c, m1, m2].map(st)); ok(Math.max(...all.map((x) => x.left)) - Math.min(...all.map((x) => x.left)) <= 1, 'clocks agree though the phones do not: ' + all.map((x) => x.left)); ok(new Set(all.map((x) => x.say)).size === 3, 'each teammate sees their own role: ' + all.map((x) => x.say).join(' | '));
		ok(!(await m1.locator('[data-lv-flip]').isVisible()), 'only the caller has Flip');
		await c.click('[data-lv-flip]'); await m1.waitForFunction((x) => document.querySelector('[data-lv-side]').textContent === x, (await st(c)).side, { timeout: 3000 }); await c.waitForTimeout(300); all = await Promise.all([c, m1, m2].map(st)); ok(new Set(all.map((x) => x.side)).size === 1, 'a flip reaches everyone'); ok(all[1].alerts === 1 && all[2].alerts === 1, 'one alert each: ' + all.map((x) => x.alerts));
		await c.click('[data-lv-sync]'); await c.click('[data-lp-hill="3"]'); await m2.waitForFunction(() => document.querySelector('[data-lv-hill]').textContent === 'P3', null, { timeout: 3000 }); await c.click('[data-lp-close]');
		where = 'team reconnect'; await m1.reload(); await m1.waitForSelector('[data-lv]'); ok((await st(m1)).hill === 'P3', 'a reload comes straight back'); await c.click('[data-lv-order=break]'); await m1.waitForFunction(() => /FIRST IN/.test(document.querySelector('[data-lv-say]').textContent), null, { timeout: 15000 }).catch(() => ok(false, 'the reloaded phone gets new calls')); n++;
		await m2.close(); const m3 = await phone(0); await m3.goto(base + 'live/?join=' + code); await m3.waitForSelector('[data-lv]', { timeout: 15000 }); ok((await st(m3)).hill === 'P3', 'joining mid-match gets the current state');
		where = 'caller lost'; const before = await st(m3); await c.goto('about:blank'); await m3.waitForFunction(() => !document.querySelector('[data-lv-net]').hidden, null, { timeout: 20000 }).catch(() => ok(false, 'a lost link shows quietly')); n++; await m3.waitForTimeout(1200); const after = await st(m3); ok(after.left < before.left && after.say, 'and the phone keeps running on its own');
		await c.goto(base + 'live/'); await c.waitForSelector('[data-lv]'); await m3.waitForFunction(() => document.querySelector('[data-lv-net]').hidden, null, { timeout: 40000 }).catch(() => ok(false, 'teammates reconnect when the caller is back')); n++;
		await c.waitForTimeout(800); await c.click('[data-lv-flip]'); await m3.waitForFunction((x) => document.querySelector('[data-lv-side]').textContent === x, (await st(c)).side, { timeout: 6000 }).catch(() => ok(false, 'and get calls again')); n++;
	}
	await br.close(); server.close();
	console.log(bad.length ? 'LIVE PROBLEMS (' + bad.length + ' of ' + n + '):\n  ' + bad.join('\n  ') : 'Live match and playbook: all ' + n + ' checks passed.');
	process.exit(bad.length ? 1 : 0);
})().catch((e) => { console.error(where, e, bad); process.exit(2); });
