#!/usr/bin/env node
/* Serves ./dist (optionally under a sub-path) and smoke-tests every page in a headless browser. */
'use strict';
const http = require('http'), fs = require('fs'), path = require('path');
const { chromium } = require('playwright');
const DIST = path.join(__dirname, '..', process.env.OUT || 'dist');
const PREFIX = process.env.PREFIX || '';
const SHOTS = process.env.SHOTS || '';
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.webp': 'image/webp', '.jpg': 'image/jpeg', '.png': 'image/png', '.json': 'application/json' };
const server = http.createServer((req, res) => {
	let p = decodeURIComponent(req.url.split('?')[0]);
	if (PREFIX && !p.startsWith(PREFIX)) { res.writeHead(404); return res.end('outside prefix'); }
	p = p.slice(PREFIX.length) || '/';
	let f = path.join(DIST, p);
	if (fs.existsSync(f) && fs.statSync(f).isDirectory()) f = path.join(f, 'index.html');
	if (!fs.existsSync(f)) { res.writeHead(404, { 'content-type': 'text/html' }); return res.end(fs.readFileSync(path.join(DIST, '404.html'))); }
	res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
	res.end(fs.readFileSync(f));
});
(async () => {
	await new Promise((r) => server.listen(0, r));
	const base = 'http://127.0.0.1:' + server.address().port + PREFIX + '/';
	const allMaps = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'maps.json'), 'utf8'));
	const maps = allMaps.filter((m) => m.modes && m.modes.length);
	const browser = await chromium.launch({ executablePath: process.env.CHROME || undefined });
	// Weapon pictures are loaded by link from callofduty.com. The checks never call out to it: a stand-in picture
	// is served instead, and one context refuses the request to prove the page copes without the pictures.
	const GUN_HOST = /^https:\/\/(imgs|www)\.callofduty\.com\/content\//;
	let standIn = null;
	{
		const sp = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
		await sp.setContent('<body style="margin:0;background:#000"><div style="position:absolute;left:15%;top:22%;width:70%;height:20%;background:linear-gradient(90deg,#777,#bbb);border-radius:14px"></div><div style="position:absolute;left:44%;top:40%;width:7%;height:16%;background:#999"></div></body>');
		standIn = await sp.screenshot({ type: 'png' });
		await sp.close();
	}
	const newContext = browser.newContext.bind(browser);
	browser.newContext = async (o) => { const c = await newContext(Object.assign({ serviceWorkers: 'block' }, o)); await c.route(GUN_HOST, (r) => r.fulfill({ status: 200, contentType: 'image/png', body: standIn })); return c; };
	const problems = [];
	const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
	const page = await ctx.newPage();
	let where = '';
	page.on('console', (m) => { if (m.type() === 'error' && !/does-not-exist/.test(where)) problems.push(where + ': console: ' + m.text()); });
	page.on('pageerror', (e) => problems.push(where + ': error: ' + e.message));
	page.on('requestfailed', (r) => problems.push(where + ': failed: ' + r.url()));
	page.on('response', (r) => { if (r.status() >= 400 && !/does-not-exist/.test(r.url())) problems.push(where + ': ' + r.status() + ' ' + r.url()); });
	const shot = async (name, full) => { if (SHOTS) await page.screenshot({ path: path.join(SHOTS, name + '.png'), fullPage: !!full }); };
	const go = async (p) => { where = p || '/'; await page.goto(base + p, { waitUntil: 'networkidle' }); };
	const expect = (ok, msg) => { if (!ok) problems.push(where + ': ' + msg); };

	await go('');
	// A first visit: the start page names every map and mode, and every tool, with a link straight to each.
	expect(await page.locator('.hm-map').count() === maps.length && await page.locator('.hm-map p a').count() === maps.reduce((n, m) => n + m.modes.length, 0) && await page.locator('[data-resume]:visible').count() === 0, 'home: every map with its modes, and no "last time" line on a first visit');
	expect(await page.locator('.hm-find a').count() >= 8 && await page.locator('.main-nav a:visible').count() === 5, 'home: links to every tool, and five menu items');
	const starts = await page.$$eval('.hm a[href]', (as) => as.map((a) => a.href));
	for (const u of [...new Set(starts)]) { await page.goto(u, { waitUntil: 'load' }); where = u; const w = new URL(u), k = w.searchParams.get('mode'), t = w.searchParams.get('show'); if (/\/plan\/$/.test(w.pathname)) expect((!k || await page.locator('[data-bd-mode=' + k + '].is-on').count() === 1) && (!t || await page.locator('[data-bd-tool=' + t + '].is-on').count() === 1), 'home: the link opens what it says'); }
	await page.evaluate(() => localStorage.clear()); await go('plan/');
	expect(await page.locator('.bd-stage').evaluate((e) => e.querySelector('img').naturalWidth === 900), 'plan: the board uses the small map picture');
	expect(await page.locator('.ws-tools > *').count() === 6 && await page.locator('.bd-role').count() === 4 && await page.locator('.bd-det').count() === 0, 'plan: six named tools and four short player cards');
	expect(await page.locator('.ws-tools span').evaluateAll((e) => e.every((x) => x.textContent.trim() && x.offsetHeight > 0)), 'plan: every tool says what it does');
	expect(await page.evaluate(() => { const r = document.querySelector('.bd-steps').getBoundingClientRect(); return r.bottom <= innerHeight; }), 'plan: map and hills fit a laptop screen');
	expect((await ctx.request.get(base + 'manifest.webmanifest')).status() === 200 && (await ctx.request.get(base + 'sw.js')).status() === 200 && (await ctx.request.get(base + 'images/icons/icon-192.png')).status() === 200, 'install files are published');
	expect(await page.locator('.mappick select').evaluate((e) => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(e).font; return e.clientWidth - 48 >= Math.floor(c.measureText(e.selectedOptions[0].text).width); }), 'home: the map name is not cut off');
	await shot('home', true);
	// Every internal link on every top page resolves.
	const seen = new Set();
	for (const p of ['', 'plan/', 'team/', 'updates/', 'log/', 'ranked-loadouts/', 'warzone/', 'roles/', 'my-plans/', 'credits/']) {
		await go(p);
		for (const href of await page.$$eval('a[href]', (as) => as.map((a) => a.href))) if (href.startsWith(base)) seen.add(href.split('#')[0]);
		await shot(p.replace(/\//g, '') || 'index', true);
	}
	for (const w of [660, 900, 1009, 1240, 1440]) { await page.setViewportSize({ width: w, height: 900 }); await go(''); expect(await page.$$eval('.hm-map p', (e) => e.every((x) => x.scrollWidth <= x.clientWidth)), 'home: mode buttons fit their card at ' + w); }
	// Addresses from before the redesign still land somewhere useful.
	for (const [from, to] of [['match/', 'plan/'], ['maps/', ''], ['bomb-sites/', 'plan/'], ['live/', 'plan/'], ['playbook/', 'plan/'], ['stats/', 'log/'], ['review/', ''], ['squad/', 'team/']]) { await page.goto('about:blank'); await page.goto(base + from, { waitUntil: 'load' }); await page.waitForURL((u) => to ? String(u).startsWith(base + to) : String(u) === base, { timeout: 4000 }).catch(() => problems.push('old address ' + from + ' goes to ' + page.url())); }
	await go('updates/'); expect(await page.locator('.chg .chg-list > li').count() > 0, 'what-changed list');
	for (const u of ['warzone/', 'ranked-loadouts/', 'roles/', 'log/']) { await go(u); expect(await page.locator('.main-nav a.is-active').count() === 1, 'one menu item lit'); }
	await go('ranked-loadouts/#rules'); expect(await page.locator('[data-panel=rules]').isVisible(), 'a link opens the Rules tab'); await page.goto('about:blank');
	for (const href of seen) { const r = await ctx.request.get(href); if (r.status() !== 200) problems.push('broken link ' + href); }

	await go('ranked-loadouts/');
	// Ranked Preseason: the fixed classes open first; every role has a pick in both sets; links mark one class.
	const PS = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'data', 'presets.json'), 'utf8'));
	if (PS.active) {
		expect(await page.locator('[data-ps-set=respawn] .ps-class:visible').count() === PS.classes.filter((c) => c.respawn).length && await page.locator('[data-ps-set=respawn] .ps-role:visible').count() === 4, 'preseason: respawn classes and four role picks');
		await page.click('[data-ps-mode=snd]');
		expect(await page.locator('[data-ps-set=snd] .ps-class:visible').count() === PS.classes.length && await page.locator('[data-ps-set=respawn] .ps-class:visible').count() === 0, 'preseason: S&D classes');
		expect((await page.$$eval('.ps-pick, .ps-alt', (as) => as.filter((x) => !document.getElementById(x.getAttribute('href').slice(1))).length)) === 0, 'preseason: every pick points at a class');
		await shot('preseason', true);
		await page.goto('about:blank'); await go('ranked-loadouts/#p-snd-9');
		expect(await page.locator('#p-snd-9.is-on').isVisible(), 'preseason: a link opens and marks one class');
		await page.click('[data-seg] [data-tab=loadouts]');
	}
	// Loadout screen: a list on the left, the picked loadout on the right as slot tiles.
	// The Loadouts tab carries the number of current classes. When every class has aged out (no source has shown it in use
	// inside the cut-off) the page says so instead of drawing an empty class screen, and the class checks below are skipped.
	const views = await page.locator('.ld-view').count(), hasClasses = views > 0;
	if (!hasClasses) expect(views === 0 && await page.locator('.lo-none').isVisible() && await page.locator('.ld').count() === 0, 'no current classes: the page says so and shows no class screen');
	else {
		expect(views > 0 && await page.locator('.ld-view:visible').count() === 1, 'loadout screen shows one loadout at a time');
		expect(await page.locator('[data-ld-list=gun] .ld-item').count() + await page.locator('[data-ld-list=role] .ld-item').count() === views, 'every list entry has a loadout view');
		expect(await page.locator('.ld-view:visible .ld-att').count() === 5 && await page.locator('.ld-view:visible .ld-stack .ld-slot').count() === 7 && await page.locator('.ld-view:visible .ld-perk').count() === 3 && await page.locator('.ld-view:visible .ld-pi').count() === 3,
			'a loadout shows five attachments, the seven slots (primary, secondary, melee, tactical, lethal, field upgrade, perks) and three perk write-ups');
		await page.waitForFunction(() => { const i = document.querySelector('.ld-view:not([hidden]) .ld-primary .gun-pic img'); return i && i.complete && i.naturalWidth > 0; });
		expect(await page.locator('.ld-view:visible .ld-stack .gun-pic:visible').count() === 3 && await page.locator('.ld-view:visible .ld-hero .gun-pic:visible').count() === 1, 'primary, secondary and melee are pictured, plus the large weapon picture');
		expect(await page.$$eval('.gun-pic img', (is) => is.every((i) => /^https:\/\/imgs\.callofduty\.com\//.test(i.src) && i.alt && i.referrerPolicy === 'no-referrer')), 'weapon pictures come from the official source and are labelled');
		expect(await page.locator('.ld-view:visible .ld-primary .ld-pips i.on').count() === 5 && await page.locator('.ld-view:visible .ld-secondary .ld-pips i.on').count() === 0, 'attachment pips: five on the primary, none on the sidearm');
		expect(await page.locator('.ld-view .cls-legal').count() === views && await page.locator('.ld-view .chip-ok').count() === views * 2, 'every loadout shows Ranked and CMG legal');
		expect(await page.locator('.lo-old').count() === 0, 'loadouts carry no old note on a fresh build');
		const second = page.locator('[data-ld-list=gun] .ld-item').nth(1);
		const secondId = await second.getAttribute('data-ld-open');
		await second.click();
		expect(await page.locator('.ld-view:visible').getAttribute('data-ld-view') === secondId && page.url().endsWith('#' + secondId), 'picking a loadout opens it and puts it in the address');
		const tiles = await page.$$eval('.ld-view:not([hidden]) .ld-slot, .ld-view:not([hidden]) .ld-att', (ts) => ts.filter((t) => t.scrollWidth > t.clientWidth + 1 || !(t.querySelector('.ld-n, .ld-perk b') || {}).textContent).length);
		expect(tiles === 0, 'no slot is empty or overflowing');
		await shot('loadouts-gun', true);
		await page.click('[data-ld-group=role]');
		expect(await page.locator('[data-ld-list=role]').isVisible() && !(await page.locator('[data-ld-list=gun]').isVisible()) && await page.locator('[data-ld-list=role] .ld-group').count() === 4, 'by role lists four roles');
		expect((await page.locator('.ld-view:visible').getAttribute('data-ld-view')).startsWith('r-') && await page.locator('.ld-view:visible .role-badge').count() === 1, 'by role opens a role class');
		expect(await page.locator('.ld-view:visible .lo-copy').getAttribute('data-copy').then((t) => /Perk 1: /.test(t) && /Tactical: /.test(t)), 'copy text carries the whole class');
		await page.locator('[data-ld-list=role] .ld-item').first().focus();
		await page.keyboard.press('ArrowDown');
		expect(await page.locator('.ld-view:visible').getAttribute('data-ld-view') === await page.locator('[data-ld-list=role] .ld-item').nth(1).getAttribute('data-ld-open'), 'arrow keys move through the list');
		await shot('loadouts-role', true);
		await page.click('[data-ld-group=gun]');
		expect(await page.locator('.ld-view:visible').getAttribute('data-ld-view') === secondId, 'switching back to by gun returns to the loadout that was open');
		await page.click('.ld-view:visible .ld-runby [data-ld-open]');
		expect((await page.locator('.ld-view:visible').getAttribute('data-ld-view')).startsWith('r-'), 'Run by chip opens that role class');
		const deep = await page.locator('[data-ld-list=role] .ld-item').last().getAttribute('data-ld-open');
		await page.goto(base + 'ranked-loadouts/#' + deep, { waitUntil: 'networkidle' });
		expect(await page.locator('.ld-view:visible').getAttribute('data-ld-view') === deep && await page.locator('.ld-item.is-on:visible').count() === 1, 'a link to one loadout opens it');
	}
	await page.click('[data-seg] [data-tab=rules]');
	expect(await page.locator('[data-panel=rules] .rl-row').count() > 20 && await page.locator('.rl-card').count() === 2 && !(await page.locator('.ld').isVisible()), 'rules panel: gun check and both rule sets');
	await page.click('[data-seg] [data-tab=loadouts]');
	expect(await page.locator('.ld-view:visible').count() === (hasClasses ? 1 : 0), 'back to the loadout screen');
	// Detailed callouts: on-map switch (All, Main, Off), rename from the map, and older team lists get the new names.
	if (maps.some((m) => m.slug === 'lotus')) {
		const cc = await browser.newContext({ viewport: { width: 1360, height: 900 } });
		const cp = await cc.newPage();
		cp.on('pageerror', (e) => problems.push('callouts: error: ' + e.message));
		const exc = (ok, what) => { if (!ok) problems.push('callouts: ' + what); };
		const openMap = async () => { await cp.goto(base + 'maps/lotus/', { waitUntil: 'networkidle' }); await cp.waitForSelector('.mw4-planner.is-ready'); };
		const n = (sel) => cp.locator(sel).count();
		await openMap();
		const all = await n('.pl-svg .co'), det = await n('.pl-svg .co-detail');
		exc(det >= 15 && all > det, 'detailed callouts are drawn with the main ones (' + det + ' of ' + all + ')');
		const flip = (k) => cp.locator('.pl-show .pl-toggle:has([data-layer=' + k + '])').click();
		await cp.click('[data-show]'); await flip('detail');
		exc(await n('.pl-svg .co-detail') === 0 && await n('.pl-svg .co') === all - det, 'detailed callouts switch off on their own');
		await flip('callouts'); exc(await n('.pl-svg .co') === 0, 'callouts off hides every callout');
		await openMap(); exc(await n('.pl-svg .co') === 0, 'the callout choice is remembered');
		await cp.click('[data-show]'); await flip('detail');
		exc(await n('.pl-svg .co') === all && await cp.locator('.pl-show [data-layer=callouts]').isChecked(), 'detailed callouts bring them all back');
		await cp.click('.pl-show [data-co-edit]');
		exc(await cp.locator('.pl-cobar [data-co-edit]').isVisible() && !(await cp.locator('.pl-show').isVisible()), 'Edit callout names starts editing and closes the list');
		const box = await cp.locator('.pl-svg .co-detail').first().boundingBox();
		await cp.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
		await cp.fill('.pl-pop-co input', 'Renamed Spot');
		await cp.keyboard.press('Enter');
		exc((await cp.locator('.pl-svg').innerHTML()).includes('RENAMED SPOT'), 'a callout can be renamed from the map');
		await cp.click('.pl-cobar [data-co-edit]');
		if (SHOTS) await cp.screenshot({ path: path.join(SHOTS, 'callouts.png') });
		await openMap();
		exc((await cp.locator('.pl-svg').innerHTML()).includes('RENAMED SPOT') && await n('.pl-svg .co') === all, 'the new name is kept after reload');
		await cp.evaluate(() => localStorage.setItem('mw4hub:lotus:team', JSON.stringify({ callouts: [{ id: 'c1', s: 'Only One', x: 0.5, y: 0.5, k: 'team' }], spawns: {} })));
		await openMap();
		exc(await n('.pl-svg .co') === det + 1, 'a team list saved before gets the detailed callouts added');
		await cp.click('[data-show]'); await cp.click('.pl-show [data-co-edit]'); await cp.click('.pl-cobar [data-co-edit]');
		await openMap();
		exc(await n('.pl-svg .co') === det + 1, 'and they are not added twice');
		await cc.close();
	}
	for (const w of [390, 820, 1009, 1200, 1366]) {
		const wc = await browser.newContext({ viewport: { width: w, height: 800 } }), wp = await wc.newPage();
		for (const m of maps) {
			await wp.goto(base + 'plan/?map=' + m.slug + '&mode=' + m.modes[0], { waitUntil: 'networkidle' });
			const bad = await wp.locator('.mappick select').evaluate((e) => { const c = document.createElement('canvas').getContext('2d'); c.font = getComputedStyle(e).font; return e.clientWidth - 48 < Math.floor(c.measureText(e.selectedOptions[0].text).width) || document.documentElement.scrollWidth > innerWidth; });
			if (bad) problems.push('map name cut off or page too wide: ' + m.slug + ' at ' + w);
		}
		await wc.close();
	}
	// Squad: names live on the device, each named player gets a card, and the squad travels by link.
	{
		const sc = await browser.newContext({ viewport: { width: 1360, height: 900 } });
		const sp = await sc.newPage();
		sp.on('pageerror', (e) => problems.push('squad: error: ' + e.message));
		const mapName = () => sp.locator('.mappick select').evaluate((e) => e.selectedOptions[0].text);
		await sp.goto(base + 'squad/', { waitUntil: 'networkidle' }); await sp.waitForSelector('[data-sq-n]');
		expect(sp.url() === base + 'team/' && await sp.locator('[data-sq-n]').count() === 4, 'the old Squad address opens My team');
		await sp.goto(base + 'plan/', { waitUntil: 'networkidle' }); await sp.click('[data-open-squad]');
		const names = ['Alpha', 'Bravo', 'Charlie', 'Delta'];
		for (let i = 0; i < 4; i++) await sp.fill('[data-sq-n="' + i + '"]', names[i]);
		expect((await sp.locator('.bd-role').allInnerTexts()).filter((t, i) => t.includes(names[i])).length === 4, 'squad: names show on the cards as you type');
		await sp.selectOption('[data-sq-r="0"]', 'entry');
		expect((await sp.locator('.bd-role:has([data-bd-role=entry])').innerText()).includes('Alpha'), 'squad: changing a role moves the player');
		await sp.click('[data-dlg-close]'); expect(await sp.locator('dialog[open]').count() === 0, 'squad: the window closes');
		await sp.reload({ waitUntil: 'networkidle' }); await sp.click('[data-open-squad]');
		expect(await sp.inputValue('[data-sq-n="2"]') === 'Charlie', 'squad: saved on the device');
		const link = await sp.evaluate(() => { const s = JSON.parse(localStorage.getItem('mw4hub:squad')); const b = new TextEncoder().encode(JSON.stringify(s)); let bin = ''; b.forEach((x) => { bin += String.fromCharCode(x); }); return location.pathname.replace('plan/', '') + 'squad/#s=' + btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''); });
		await sp.goto(base + 'team/', { waitUntil: 'networkidle' }); expect(await sp.inputValue('[data-sq-n="3"]') === 'Delta', 'My team shows the saved names'); await sp.fill('[data-sq-n="3"]', 'Delta2'); await sp.reload({ waitUntil: 'networkidle' }); expect(await sp.inputValue('[data-sq-n="3"]') === 'Delta2', 'My team saves a changed name'); await sp.fill('[data-sq-n="3"]', 'Delta');
		if (SHOTS) await sp.screenshot({ path: path.join(SHOTS, 'squad.png'), fullPage: true });
		// Match Night picks up the squad and the map that was open last.
		await sp.goto(base + 'maps/' + maps[1].slug + '/', { waitUntil: 'networkidle' });
		await sp.goto(base, { waitUntil: 'networkidle' }); expect((await sp.locator('[data-resume]').innerText()).includes(maps[1].name), 'home offers the map used last');
		await sp.goto(base + 'plan/', { waitUntil: 'networkidle' });
		expect((await mapName()) === maps[1].name, 'match night opens on the map used last');
		expect(await sp.locator('.bd-role').count() === 4 && (await sp.locator('.bd-side').innerText()).includes('Bravo'), 'match night shows the squad against the roles');
		expect((await sp.locator('.bd-cls').allInnerTexts()).every((t) => t.trim()), 'match night names each role\u2019s class');
		await sp.goto(base + 'plan/?map=rooftops&mode=hp', { waitUntil: 'networkidle' });
		await sp.click('[data-bd-tool=block]');
		expect(await sp.locator('.bk-dot').count() === 4 && /Expect them /.test(await sp.locator('[data-bk-out]').innerText()) && await sp.locator('.bk-out li').count() === 3 && await sp.locator('.bd-zones .is-shut').count() > 0, 'block tool: four players, a covered spawn and the next three');
		{
			const before = await sp.locator('[data-bk-out]').innerText(), dot = await sp.locator('[data-bk-dot=ar]').boundingBox(), top = await sp.locator('.bd-zones .is-top').boundingBox();
			await sp.mouse.move(dot.x + 17, dot.y + 17); await sp.mouse.down(); await sp.mouse.move(top.x + top.width / 2, top.y + top.height / 2, { steps: 5 }); await sp.mouse.up();
			const after = await sp.locator('[data-bk-out]').innerText();
			expect(before !== after && sp.url().startsWith(base + 'plan/?map=rooftops'), 'block tool: dragging a player onto the likely spawn changes the answer');
			await sp.click('[data-bk-reset]'); expect(await sp.locator('[data-bk-out]').innerText() === before, 'block tool: reset');
			await sp.click('[data-bk-all]'); const all = await sp.locator('[data-bk-out]').innerText();
			expect(/Every usual spawn is covered/.test(all) && await sp.locator('.bk-out li').count() === 3 && !/% of their/.test(all), 'block tool: with every usual spawn covered it still says where next');
			await sp.click('[data-bk-reset]'); await sp.locator('.bk-out li button').first().click(); expect(await sp.locator('[data-bk-out]').innerText() !== before, 'block tool: tapping a spawn covers it'); await sp.click('[data-bk-reset]');
			await sp.focus('[data-bk-dot=ar]'); for (let i = 0; i < 12; i++) await sp.keyboard.press('ArrowRight');
			expect(await sp.locator('[data-bk-out]').innerText() !== before, 'block tool: arrow keys move a player');
			await sp.click('[data-bk-side=own]'); expect(await sp.locator('[data-bk-side=own].is-on').count() === 1, 'block tool: who holds the hill');
		}
		for (const m of maps.filter((x) => x.modes.includes('hp'))) {
			await sp.goto(base + 'plan/?map=' + m.slug + '&mode=hp', { waitUntil: 'load' }); await sp.click('[data-bd-tool=block]');
			for (const h of m.hp.hills) { await sp.click('.bd-steps [data-bd-step="' + (h.n - 1) + '"]'); for (const s of ['enemy', 'own']) { await sp.click('[data-bk-side=' + s + ']'); await sp.click('[data-bk-all]'); const t = await sp.locator('[data-bk-out]').innerText(); expect(!/undefined|NaN|locked/.test(t) && await sp.locator('.bk-out li').count() === 3 && await sp.locator('.bk-dot').count() === 4, 'block tool on ' + m.slug + ' P' + h.n + ' ' + s); } }
		}
		await sp.click('[data-bd-tool=jobs]'); expect(await sp.locator('.bk-dot').count() === 0 && await sp.locator('.bd-role').count() === 4, 'Jobs goes back from the block tool');
		await sp.click('[data-bd-role=flex]'); expect(await sp.locator('.bd-det').count() === 1 && await sp.locator('.bd-det a').count() >= 2, 'tapping a player shows the job, class links and guide');
		await sp.click('[data-bd-tool=spawns]'); expect(await sp.locator('.bd-det').count() === 0 && await sp.locator('.rs-pin').count() === 0 && await sp.locator('.sp-list li').count() > 0 && await sp.locator('.bd-sp').count() > 0, 'Spawns: circles on the map and the same places in a list');
		// Every tool, on every map, mode and hill: something in the panel, nothing undefined, pins inside the picture.
		for (const m of maps) for (const k of m.modes) {
			await sp.goto(base + 'plan/?map=' + m.slug + '&mode=' + k, { waitUntil: 'load' });
			const ts = await sp.$$eval('[data-bd-tool]', (b) => b.map((x) => x.getAttribute('data-bd-tool')));
			expect(ts.join() === (k === 'hp' ? 'jobs,spawns,block,rotate,notes' : k === 'snd' ? 'jobs,sites,notes' : 'jobs,notes') && await sp.locator('.ws-tools a').count() === 1, 'tools on ' + m.slug + ' ' + k + ': ' + ts.join());
			for (const t of ts) {
				await sp.click('[data-bd-tool=' + t + ']');
				expect(sp.url().includes('show=' + t) === (t !== 'jobs'), 'the open tool is in the address');
				const nb = await sp.locator('.bd-steps button').count();
				for (let i = 0; i < Math.max(1, nb); i++) for (const side of t === 'rotate' ? ['a', 'b'] : ['']) {
					if (nb) await sp.locator('.bd-steps button').nth(i).click(); if (side) await sp.click('[data-ro-side=' + side + ']');
					const q = await sp.evaluate(() => { const f = document.querySelector('.bd-stage').getBoundingClientRect(); return { t: document.querySelector('.bd-side').innerText, out: [...document.querySelectorAll('.rs-pin,.bd-call,.bd-sp')].filter((e) => { const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2; return x < f.left || x > f.right || y < f.top || y > f.bottom; }).length, pins: document.querySelectorAll('.rs-pin').length, li: document.querySelectorAll('.ro-list li').length, calls: document.querySelectorAll('.bd-call').length }; });
					expect(q.t.length > 60 && !/undefined|NaN|null/.test(q.t) && !q.out && (t !== 'rotate' || q.pins === 4 && q.li === 4) && (t !== 'notes' || q.calls > 3), t + ' on ' + m.slug + ' ' + k + ' step ' + (i + 1) + side + ': ' + JSON.stringify({ out: q.out, pins: q.pins, li: q.li, calls: q.calls }));
				}
			}
		}
		await sp.goto(base + 'plan/?mode=snd&show=sites', { waitUntil: 'networkidle' }); await sp.click('[data-photos]');
		expect(await sp.locator('dialog.ph img').count() === 2, 'bomb sites: A and B photos open together');
		await sp.keyboard.press('Escape'); await sp.waitForTimeout(200); expect(await sp.locator('dialog.ph[open]').count() === 0, 'bomb sites: photos close');
		for (const m of maps.filter((x) => x.modes.includes('hp'))) {
			await sp.goto(base + 'plan/?map=' + m.slug + '&mode=hp', { waitUntil: 'load' });
			for (const r of ['ar', 'flex', 'entry', 'sub']) {
				if (await sp.locator('[data-bd-role=' + r + '][aria-expanded=false]').count()) await sp.click('[data-bd-role=' + r + ']');
				for (const h of m.hp.hills) for (const s of ['enemy', 'own']) {
					await sp.click('.bd-steps [data-bd-step="' + (h.n - 1) + '"]'); await sp.click('.rs [data-bk-side=' + s + ']');
					const q = await sp.evaluate(() => { const f = document.querySelector('.bd-stage').getBoundingClientRect(); return { li: document.querySelectorAll('.rs li').length, pins: [...document.querySelectorAll('.rs-pin')].filter((e) => { const b = e.getBoundingClientRect(), x = b.left + b.width / 2, y = b.top + b.height / 2; return x > f.left && x < f.right && y > f.top && y < f.bottom; }).length, t: document.querySelector('.rs').innerText }; });
					expect(q.li > 0 && q.li === q.pins && !/undefined|NaN/.test(q.t), 'role spots on ' + m.slug + ' P' + h.n + ' ' + r + ' ' + s + ': ' + JSON.stringify({ li: q.li, pins: q.pins }));
				}
			}
			await sp.click('[data-rs-all]'); expect(await sp.locator('.bk-dot').count() === 4, 'role spots: move all four opens the block tool');
		}
		await sp.goto(base + 'plan/?map=lotus&mode=hp', { waitUntil: 'networkidle' });
		await sp.selectOption('[data-bd-map]', maps[maps.length - 1].slug); expect((await mapName()) === maps[maps.length - 1].name && await sp.locator('.bd-role').count() === 4 && sp.url().startsWith(base + 'plan/?map='), 'the map picker switches the map in place');
		const other = maps.find((m) => m.slug === 'lotus') || maps[0];
		await sp.goto(base + 'match/?map=' + other.slug + '&mode=hp', { waitUntil: 'networkidle' }); await sp.waitForSelector('.bd-steps');
		expect(sp.url().startsWith(base + 'plan/?map=' + other.slug), 'the old Match Night address keeps its map');
		await sp.locator('.bd-steps button').nth(2).click();
		expect(await sp.locator('.bd-mk.is-on').innerText().then((t) => /^3/.test(t)) && /^Hill 3/.test(await sp.locator('.bd-now h3').innerText()), 'match night: picking a hill moves the marker and the title');
		await sp.locator('.bd-mk').nth(4).click();
		expect(/^Hill 5/.test(await sp.locator('.bd-now h3').innerText()), 'match night: markers on the map pick the hill too');
		for (const k of other.modes) { await sp.click('[data-bd-mode="' + k + '"]'); expect(sp.url().includes('mode=' + k) && (k !== 'hj' || await sp.locator('.bd-side a[href*="spawnread.com"]').count() === 1) && await sp.locator('.bd-mk').count() === (k === 'hp' ? other.hp.hills.length : k === 'snd' ? 2 : other.hj.spots.length), 'match night: ' + k + ' markers'); }
		// Every marker of every map sits inside the frame.
		for (const m of maps) for (const k of m.modes) {
			await sp.goto(base + 'plan/?map=' + m.slug + '&mode=' + k + (k === 'hp' ? '&show=spawns' : ''), { waitUntil: 'load' });
			const out = await sp.evaluate(() => { const f = document.querySelector('.bd-stage').getBoundingClientRect(); return [...document.querySelectorAll('.bd-mk,.bd-cs,.bd-dot')].filter((e) => { const r = e.getBoundingClientRect(); return r.left < f.left || r.right > f.right || r.top < f.top || r.bottom > f.bottom; }).length; });
			const sp0 = await sp.evaluate(() => { const f = document.querySelector('.bd-stage').getBoundingClientRect(), mk = [...document.querySelectorAll('.bd-mk')].map((e) => e.getBoundingClientRect()), L = [...document.querySelectorAll('.bd-sp')].map((e) => e.getBoundingClientRect()); return { n: L.length, out: L.filter((r) => r.left < f.left - 1 || r.right > f.right + 1 || r.top < f.top - 1 || r.bottom > f.bottom + 1).length, hit: L.filter((r) => mk.some((t) => r.left < t.right && r.right > t.left && r.top < t.bottom && r.bottom > t.top)).length }; });
			expect(sp0.n > 0 && !sp0.out && !sp0.hit, 'spawn labels on ' + m.slug + ' ' + k + ': ' + JSON.stringify(sp0));
			expect(out === 0, 'match night: ' + out + ' markers outside the frame on ' + m.slug + ' ' + k);
		}
		await sp.evaluate((s) => localStorage.setItem('mw4hub:' + s + ':hp', JSON.stringify([{ t: 'route', r: 'ar', p: [[0.4, 0.4], [0.5, 0.5]] }])), other.slug);
		await sp.goto(base + 'plan/?map=' + other.slug + '&mode=hp', { waitUntil: 'networkidle' });
		expect(await sp.locator('.bd-plane polyline').count() === 1 && (await sp.locator('[data-bd-draw]').innerText()).includes('Your plan'), 'match night draws the saved plan');
		if (SHOTS) await sp.screenshot({ path: path.join(SHOTS, 'match.png'), fullPage: true });
		await sp.goto(base + 'plan/', { waitUntil: 'networkidle' });
		expect((await mapName()) === other.name, 'plan opens on the map used last');
		// A second device opens the squad link.
		const sc2 = await browser.newContext();
		const sp2 = await sc2.newPage();
		await sp2.goto(base.replace(/\/$/, '') + link.replace(PREFIX, ''), { waitUntil: 'networkidle' }); await sp2.waitForSelector('[data-sq-n]');
		expect(await sp2.inputValue('[data-sq-n="3"]') === 'Delta', 'squad link carries the line-up to another device');
		await sc2.close(); await sc.close();
	}
	// Installed copy: pages already seen still open with no connection.
	{
		const oc = await newContext({ viewport: { width: 390, height: 844 } });
		await oc.route(GUN_HOST, (r) => r.abort());
		const op = await oc.newPage();
		await op.goto(base, { waitUntil: 'networkidle' });
		await op.evaluate(() => navigator.serviceWorker.ready);
		await op.reload({ waitUntil: 'networkidle' });
		await op.goto(base + 'log/', { waitUntil: 'networkidle' });
		await oc.setOffline(true);
		const ok = await op.goto(base, { waitUntil: 'load' }).then((r) => !!r && r.ok()).catch(() => false);
		expect(ok && await op.locator('.hm-map').count() === maps.length, 'offline: the home page opens from the saved copy');
		const ok2 = await op.goto(base + 'log/', { waitUntil: 'load' }).then((r) => !!r && r.ok()).catch(() => false);
		expect(ok2 && await op.locator('.lg-form').count() === 1, 'offline: the log opens from the saved copy');
		await oc.close();
	}
	// If the weapon pictures cannot be loaded, the slots still show the names.
	{
		const bare = await newContext({ viewport: { width: 1280, height: 800 } });
		await bare.route(GUN_HOST, (r) => r.abort());
		const bp = await bare.newPage();
		await bp.goto(base + 'ranked-loadouts/', { waitUntil: 'networkidle' });
		if (PS.active) await bp.click('[data-seg] [data-tab=loadouts]');
		await bp.waitForFunction(() => document.querySelectorAll('.ld-view:not([hidden]) .gun-pic.is-missing').length === 4).catch(() => {});
		if (hasClasses) expect(await bp.locator('.ld-view:visible .gun-pic:visible').count() === 0 && (await bp.locator('.ld-view:visible .ld-primary .ld-n').innerText()).trim().length > 0, 'loadouts still read without the weapon pictures');
		await bare.close();
	}
	// Refreshes are done by hand: old loadouts stay up, with a note that says so.
	{
		const late = await browser.newContext();
		const lp = await late.newPage();
		await lp.clock.install({ time: new Date(Date.now() + 40 * 86400000) });
		await lp.goto(base + 'ranked-loadouts/', { waitUntil: 'networkidle' });
		if (PS.active) await lp.click('[data-seg] [data-tab=loadouts]');
		expect(/Last checked \d+ days ago/.test(await lp.locator('.lo-old').innerText()) && (!hasClasses || await lp.locator('.ld-view:visible').count() === 1), 'old loadouts stay up with a note');
		await lp.goto(base + 'warzone/', { waitUntil: 'networkidle' });
		expect(await lp.locator('.lo-old').count() === 1 && await lp.locator('.ld-view:visible').count() === 1, 'old Warzone builds stay up with a note');
		await lp.goto(base, { waitUntil: 'networkidle' });
		expect(!/daily refresh/i.test(await lp.locator('main').innerText()), 'home does not warn about a daily refresh');
		await late.close();
	}

	await go('warzone/');
	const wzViews = await page.locator('[data-panel=meta] .ld-view').count();
	expect(wzViews > 0 && await page.locator('.lo-old').count() === 0, 'warzone builds listed and current');
	expect(await page.locator('[data-ld-list=tier] .ld-item').count() === wzViews && await page.locator('[data-ld-list=range] .ld-item').count() === wzViews, 'warzone: every weapon is in both lists');
	expect(await page.locator('.ld-view:visible').count() === 1 && await page.locator('.ld-view:visible .ld-att').count() > 0 && await page.locator('.ld-view:visible .lo-copy:visible').count() === 1, 'warzone: one weapon shown with its attachments and a copy button');
	{
		const third = page.locator('[data-ld-list=tier] .ld-item').nth(2), id = await third.getAttribute('data-ld-open');
		await third.click();
		expect(await page.locator('.ld-view:visible').getAttribute('data-ld-view') === id, 'warzone: picking a weapon opens it');
		await page.click('[data-ld-group=range]');
		expect(await page.locator('[data-ld-list=range]').isVisible() && await page.locator('.ld-view:visible').getAttribute('data-ld-view') === id && await page.locator('[data-ld-list=range] .ld-item.is-on').getAttribute('data-ld-open') === id, 'warzone: switching to by range keeps the same weapon open');
		const multi = page.locator('.ld-view:has(.lo-tabs)').first();
		if (await multi.count()) {
			await page.click('[data-ld-list=range] .ld-item[data-ld-open="' + await multi.getAttribute('data-ld-view') + '"]');
			const before = await page.locator('.ld-view:visible .lo-build:visible .lo-copy').getAttribute('data-copy');
			await page.locator('.ld-view:visible .lo-tabs button').nth(1).click();
			expect(await page.locator('.ld-view:visible .lo-build:visible').count() === 1 && await page.locator('.ld-view:visible .lo-build:visible .lo-copy').getAttribute('data-copy') !== before, 'warzone: build tabs switch the build');
		}
		await shot('warzone', true);
	}
	await go('roles/');
	expect(await page.locator('.role-deep').count() === 4, 'role guide: four roles');
	expect(await page.locator('.rg-mode').count() === 3, 'role guide: three modes');
	expect(await page.locator('.rg-sources ol li').count() >= 15, 'role guide: sources listed');
	const refTargets = await page.$$eval('.rg a[href^="#"]', (as) => as.map((x) => x.getAttribute('href').slice(1)).filter((id) => !document.getElementById(id)));
	expect(refTargets.length === 0, 'role guide: in-page links resolve ' + refTargets.join());
	expect(await page.locator('.role-deep:visible').count() === 1 && await page.locator('.rg-mode:visible').count() === 1, 'role guide: one role and one mode at a time');
	await page.locator('[data-open=role-sub]').click();
	expect(await page.locator('#role-sub').isVisible() && !(await page.locator('#role-ar').isVisible()), 'role guide: tabs switch the role');
	await page.goto('about:blank'); await go('roles/#role-flex'); expect(await page.locator('#role-flex').isVisible(), 'role guide: a link opens its role');
	await page.goto('about:blank'); await go('roles/#src-3'); expect(await page.locator('#src-3').isVisible(), 'role guide: a source link opens the list');
	await shot('roles-guide', true);

	await go('warzone/');
	await page.click('[data-seg] [data-tab=maps]');
	expect(await page.locator('.wz-map').first().isVisible(), 'warzone maps panel');
	await shot('warzone-maps', true);

	const NAMES = { hp: 'Hardpoint', snd: 'Search & Destroy', hj: 'Hijack' };
	for (const m of maps) {
		await go('maps/' + m.slug + '/');
		expect(await page.locator('.mw4-planner.is-ready').count() === 1, 'planner ready');
		expect(await page.locator('[data-tab=roles], [data-pane=roles]').count() === 0, 'planner has no roles tab');
		expect(await page.locator('.pl-tabs [data-tab]').count() === 2, 'planner tabs are Intel and Plan');
		expect(await page.locator('.pl-tabs .is-on').innerText() === 'Draw' && await page.locator('[data-tool-link]:visible').count() === { hp: 6, snd: 4, hj: 3 }[m.modes[0]], 'drawing opens first, with the tool list above the map');
		expect(await page.locator('.pl-title select').evaluate((e) => e.selectedOptions[0].text) === m.name, 'planner title');
		expect(await page.evaluate(() => { const i = document.getElementById('pl-img'); return !!i && i.naturalWidth > 0; }), 'map image loaded');
		const btns = await page.$$eval('.pl-modes [data-mode]', (bs) => bs.map((b) => b.getAttribute('data-mode')));
		expect(btns.join() === m.modes.join(), 'mode buttons ' + btns.join() + ' vs ' + m.modes.join());
		for (const mode of m.modes) {
			await page.click('.pl-modes [data-mode=' + mode + ']');
			const nSteps = mode === 'hp' ? m.hp.hills.length : 2;
			expect(await page.locator('.pl-steps [data-step]').count() === nSteps + 1, mode + ' step bar has All + ' + nSteps + ' steps on ' + m.slug);
			expect(await page.locator('.pl-svg .co').count() > 0, mode + ' callouts drawn on ' + m.slug);
			expect((await page.locator('.pl-badge span').textContent()).toLowerCase() === NAMES[mode].toLowerCase(), 'badge for ' + mode);
			expect(await page.locator('.mk-hill').count() === (mode === 'hp' ? m.hp.hills.length : 0), mode + ' hill markers');
			expect(await page.locator('.mk-site').count() === (mode === 'snd' ? 2 : 0), mode + ' site markers');
			expect(await page.locator('.mk-spawn').count() === (mode === 'hj' && m.hj ? m.hj.spawns.length : 0), mode + ' spawn markers');
			expect(await page.locator('.mk-comm').count() === (mode === 'hj' && m.hj ? (m.hj.commStations || []).length : 0), mode + ' comm station markers');
		}
	}
	for (const m of allMaps.filter((x) => !(x.modes && x.modes.length))) {
		const r = await ctx.request.get(base + 'maps/' + m.slug + '/');
		if (r.status() !== 404) problems.push('removed map still published: ' + m.slug);
	}
	// Planner layers, steps, team callouts and the briefing view (own browser context so nothing leaks into My Plans).
	{
		const c3 = await browser.newContext({ viewport: { width: 1360, height: 860 } });
		const p3 = await c3.newPage();
		p3.on('pageerror', (e) => problems.push('planner script error: ' + e.message));
		const hpMap = maps.find((x) => x.modes.indexOf('hp') >= 0);
		const open = async (q) => { await p3.goto(base + 'maps/' + hpMap.slug + '/' + (q || ''), { waitUntil: 'networkidle' }); await p3.waitForSelector('.mw4-planner.is-ready'); };
		const ex3 = (ok, msg) => { if (!ok) problems.push('planner: ' + msg); };
		await open();
		ex3(await p3.locator('.pl-svg .is-ghost').count() === 0, 'no starter before a step is picked');
		await p3.click('.pl-steps [data-step="1"]');
		ex3(await p3.locator('.pl-svg .is-ghost').count() === 4, 'starter shows four players on P1');
		ex3(await p3.locator('.pl-svg .mk-sp[data-sp]').count() === 2 && /HOLD \d+%/.test(await p3.locator('.pl-svg').innerHTML()), 'measured hold and break spawn zones on P1');
		ex3(await p3.locator('.pl-svg .mk-hill.is-dim').count() === hpMap.hp.hills.length - 2, 'other hills dimmed');
		await p3.click('[data-show]');
		for (const k of ['starter', 'spawns', 'callouts']) await p3.locator('.pl-toggle:has([data-layer=' + k + '])').click();
		ex3(await p3.locator('.pl-svg .is-ghost, .pl-svg .mk-sp, .pl-svg .co').count() === 0, 'starter, spawns and callouts switch off');
		await open();
		await p3.click('.pl-steps [data-step="1"]');
		ex3(await p3.locator('.pl-svg .is-ghost, .pl-svg .mk-sp, .pl-svg .co').count() === 0, 'layer switches are remembered');
		await p3.click('[data-show]');
		for (const k of ['starter', 'spawns', 'callouts']) await p3.locator('.pl-toggle:has([data-layer=' + k + '])').click();
		await p3.click('[data-show-close]');
		const nCo = await p3.locator('.pl-svg .co').count();
		await p3.click('.pl-tabs [data-tab=plan]');
		await p3.click('[data-copy-starter]');
		ex3(await p3.locator('.pl-svg .is-ghost').count() === 0 && await p3.locator('.pl-svg .it-icon[data-idx]').count() === 4, 'starter copied into the plan');
		await p3.click('.pl-steps [data-step="2"]');
		ex3(await p3.locator('.pl-svg .it-icon[data-idx]').count() === 0, 'P1 plan is hidden on P2');
		await p3.click('.pl-steps [data-step=""]');
		ex3(await p3.locator('.pl-svg .it-icon[data-idx]').count() === 4, 'All shows every step');
		await p3.click('[data-fold=callouts] summary'); await p3.click('[data-edit-layers]');
		const b3 = await p3.locator('#pl-stage').boundingBox();
		await p3.mouse.click(b3.x + b3.width * 0.5, b3.y + b3.height * 0.93);
		await p3.fill('.pl-pop-co input', 'Test Callout');
		await p3.keyboard.press('Enter');
		ex3(await p3.locator('.pl-svg .co').count() === nCo + 1, 'custom callout added');
		await p3.click('[data-edit-layers]');
		await open();
		ex3(await p3.locator('.pl-svg .co').count() === nCo + 1 && await p3.locator('.pl-svg .co-team').count() === 1, 'custom callout kept after reload');
		await p3.click('.pl-hud [data-brief]');
		ex3(await p3.locator('.mw4-planner.is-brief').count() === 1 && await p3.locator('.pl-brief').isVisible() && !(await p3.locator('.pl-panel').isVisible()), 'briefing view opens');
		await p3.click('[data-brief-next]');
		ex3((await p3.locator('.pl-brief-step .pl-num').innerText()) === 'P1' && await p3.locator('.pl-svg .it-icon').count() === 4, 'briefing steps to P1');
		ex3(/view=brief/.test(p3.url()), 'briefing view is in the address');
		await p3.click('[data-brief-exit]');
		ex3(await p3.locator('.mw4-planner.is-brief').count() === 0 && await p3.locator('.pl-panel').isVisible(), 'briefing view closes');
		// Toggling any layer must not move the planner: scroll the panel so the switches sit lower down, then flip each one.
		await p3.setViewportSize({ width: 1180, height: 620 });
		await open();
		const frame = () => p3.evaluate(() => { const r = (id) => { const b = document.getElementById(id).getBoundingClientRect(); return [Math.round(b.x), Math.round(b.y), Math.round(b.width), Math.round(b.height)]; }; return JSON.stringify([r('mw4-planner'), r('pl-stage'), r('pl-panel'), document.getElementById('mw4-planner').scrollTop, scrollY]); });
		const frame0 = await frame();
		await p3.click('[data-show]');
		for (const k of await p3.$$eval('[data-layer]', (els) => els.map((e) => e.getAttribute('data-layer')))) {
			const lab = p3.locator('.pl-toggle:has([data-layer=' + k + '])');
			await lab.scrollIntoViewIfNeeded();
			for (let n = 0; n < 2; n++) { await lab.click(); await p3.waitForTimeout(120); ex3(await frame() === frame0, 'toggling "' + k + '" moved the planner'); }
		}
		await p3.keyboard.press('Tab'); await p3.keyboard.press('Tab');
		ex3(await frame() === frame0, 'keyboard focus moved the planner');
		await p3.setViewportSize({ width: 1360, height: 860 });
		// A team link replaces the callouts on the device that opens it.
		const pack = Buffer.from(JSON.stringify({ v: 1, m: hpMap.slug, cv: 2, c: [['Link Callout', 0.5, 0.5, 0]], sp: { 1: { own: [0.2, 0.2] } } })).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
		await open('#t=' + pack);
		ex3(await p3.locator('.pl-svg .co').count() === 1 && !/#t=/.test(p3.url()), 'team link loads its callouts');
		await open('?view=brief');
		ex3(await p3.locator('.mw4-planner.is-brief').count() === 1, 'briefing link opens straight into the briefing view');
		if (SHOTS) await p3.screenshot({ path: path.join(SHOTS, 'planner-brief.png') });
		await c3.close();
	}
	// Draw a route on the first map, check it persists and shows on My Plans.
	const m0 = maps[0];
	await go('maps/' + m0.slug + '/');
	await page.click('.pl-tabs [data-tab=plan]');
	await page.click('.pl-tools [data-tool=route]');
	const box = await page.locator('#pl-stage').boundingBox();
	await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.3);
	await page.mouse.down();
	for (let i = 1; i <= 12; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.03), box.y + box.height * (0.3 + i * 0.02));
	await page.mouse.up();
	await page.waitForTimeout(500);
	expect(await page.locator('.it-route').count() >= 1, 'route drawn');
	expect(await page.locator('[data-save]').count() === 0 && await page.locator('text=Sign in to save').count() === 0, 'no sign-in button');
	await shot('planner-plan');
	await go('maps/lotus/?mode=hj'); await shot('planner-hijack');
	await go('my-plans/');
	expect(await page.locator('.plan-row').count() === 1, 'plan listed on My Plans');
	const share = await page.locator('[data-copy]').first().getAttribute('data-copy');
	await shot('my-plans-with-plan');
	const ctx2 = await browser.newContext();
	const p2 = await ctx2.newPage();
	await p2.goto(share, { waitUntil: 'networkidle' });
	if (await p2.locator('.it-route').count() < 1) problems.push('share link did not load the plan');
	await ctx2.close();
	await go('this-page-does-not-exist/deeper/');
	expect(await page.locator('.notfound').count() === 1, '404 page');
	if (PREFIX || true) { const href = await page.locator('.notfound a').getAttribute('href'); const r = await ctx.request.get(new URL(href, base).href); if (r.status() !== 200) problems.push('404 home link broken: ' + href); }
	// Mobile layout
	const mob = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
	const mp = await mob.newPage();
	await mp.goto(base, { waitUntil: 'networkidle' });
	if (await mp.locator('.tabbar a:visible').count() !== 5) problems.push('phone: bottom bar has five links');
	for (const w of [320, 390]) {
		await mp.setViewportSize({ width: w, height: 844 });
		for (const m of maps) for (const k of m.modes) {
			await mp.goto(base + 'plan/?map=' + m.slug + '&mode=' + k, { waitUntil: 'networkidle' });
			const q = await mp.evaluate(() => ({ low: document.querySelector('.bd-role').getBoundingClientRect().bottom > document.querySelector('.tabbar').getBoundingClientRect().top, wide: document.documentElement.scrollWidth > innerWidth, cut: [...document.querySelectorAll('.ws-tools b, .bd-modes button')].some((e) => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline') }));
			if (q.low || q.wide || q.cut) problems.push('phone ' + w + ': map, hills, sign and first player on one screen: ' + m.slug + ' ' + k + ' ' + JSON.stringify(q));
		}
		for (const u of ['', 'team/', 'plan/?map=lotus&mode=hp&show=rotate', 'plan/?map=lotus&mode=hp&show=spawns', 'plan/?map=lotus&mode=hp&show=notes', 'maps/lotus/']) { await mp.goto(base + u, { waitUntil: 'networkidle' }); if (await mp.evaluate(() => document.documentElement.scrollWidth > innerWidth)) problems.push('phone ' + w + ': too wide: ' + u); }
	}
	for (const m of maps.filter((x) => x.modes.includes('hp'))) {
		await mp.goto(base + 'plan/?map=' + m.slug + '&mode=hp', { waitUntil: 'networkidle' }); await mp.locator('[data-bd-tool=block]').tap();
		for (let i = 0; i < m.hp.hills.length; i++) { await mp.locator('.bd-steps [data-bd-step="' + i + '"]').tap(); if (await mp.evaluate(() => document.documentElement.scrollWidth > 391)) problems.push('phone: block tool is too wide on ' + m.slug + ' P' + (i + 1)); }
	}
	await mp.goto(base + 'plan/', { waitUntil: 'networkidle' });
	await mp.locator('[data-bd-role=flex]').tap();
	if (await mp.locator('.bd-det:visible').count() !== 1) problems.push('phone: tapping a player opens the details');
	await mp.locator('[data-bd-role=ar]').tap();
	if (await mp.locator('.bd-det:visible').count() !== 1 || await mp.locator('[data-bd-role=ar][aria-expanded=true]').count() !== 1) problems.push('phone: one player open at a time');
	if (SHOTS) await mp.screenshot({ path: path.join(SHOTS, 'mobile-home.png') });
	await mp.goto(base + 'maps/' + m0.slug + '/', { waitUntil: 'networkidle' });
	if (SHOTS) await mp.screenshot({ path: path.join(SHOTS, 'mobile-planner.png') });
	await mp.goto(base + 'maps/lotus/', { waitUntil: 'networkidle' });
	await mp.waitForSelector('.mw4-planner.is-ready');
	const lab = () => mp.$$eval('.pl-svg .co:not([display])', (gs) => { const b = gs.map((g) => g.getBoundingClientRect()); let hit = 0; b.forEach((a, i) => b.slice(i + 1).forEach((c) => { if (a.left < c.right - 1 && c.left < a.right - 1 && a.top < c.bottom - 1 && c.top < a.bottom - 1) hit++; })); return { n: b.length, hit, det: gs.filter((g) => g.classList.contains('co-detail')).length }; });
	const l0 = await lab();
	if (l0.hit || !l0.n || l0.det) problems.push('phone map labels zoomed out: ' + JSON.stringify(l0));
	if (SHOTS) await mp.screenshot({ path: path.join(SHOTS, 'mobile-lotus.png') });
	for (let i = 0; i < 3; i++) { await mp.evaluate(() => document.querySelector('[data-zoom=in]').click()); await mp.waitForTimeout(450); }
	if (await mp.locator('[data-zoom=in]').isVisible() || !(await mp.locator('[data-zoom=fit]').isVisible())) problems.push('phone planner: only the reset button shows once zoomed in');
	const l1 = await lab();
	if (l1.hit || !l1.det) problems.push('phone map labels zoomed in: ' + JSON.stringify(l1));
	// Match log: add, bad input, delete and undo, reload, weakest map, share link.
	{
		await mp.goto(base + 'log/?map=munition&mode=hj', { waitUntil: 'networkidle' });
		const lx = (ok, what) => { if (!ok) problems.push('match log: ' + what); };
		lx(await mp.inputValue('[name=m]') === 'munition' && await mp.inputValue('[name=k]') === 'hj', 'opens on the map from Match Night');
		const add = async (u, t) => { await mp.fill('[name=u]', String(u)); await mp.fill('[name=t]', String(t)); await mp.click('[data-lg-form] [type=submit]'); };
		await add(200, 200); lx(/level/.test(await mp.locator('.lg-err').innerText()) && await mp.locator('.lg-list li').count() === 0, 'a level score is refused');
		await add(120, 300); await add(210, 300); await add(300, 90);
		lx(await mp.locator('.lg-list li').count() === 3 && /1 of 3/.test(await mp.locator('.lg-weak').innerText()), 'three matches saved and the weak map named');
		await mp.locator('[data-lg-del]').first().click(); lx(await mp.locator('.lg-list li').count() === 2, 'delete');
		await mp.click('[data-lg-undo]'); lx(await mp.locator('.lg-list li').count() === 3, 'undo');
		await mp.reload({ waitUntil: 'networkidle' }); lx(await mp.locator('.lg-list li').count() === 3, 'kept after reload');
		if (await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) problems.push('match log is wider than a phone');
		if (SHOTS) await mp.screenshot({ path: path.join(SHOTS, 'mobile-log.png'), fullPage: true });
		const hash = await mp.evaluate(() => '#l=' + btoa(localStorage.getItem('mw4hub:log')).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''));
		const c2 = await browser.newContext(), p2 = await c2.newPage();
		await p2.goto(base + 'log/' + hash, { waitUntil: 'networkidle' }); await p2.click('[data-lg-merge]');
		lx(await p2.locator('.lg-list li').count() === 3, 'a shared link adds the matches');
		if (SHOTS) await p2.screenshot({ path: path.join(SHOTS, 'log.png'), fullPage: true });
		await c2.close();
	}
	await mp.goto(base + 'ranked-loadouts/', { waitUntil: 'networkidle' });
	if (PS.active) { if (await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) problems.push('preseason classes are wider than a phone'); if (SHOTS) await mp.screenshot({ path: path.join(SHOTS, 'mobile-preseason.png'), fullPage: true }); await mp.click('[data-seg] [data-tab=loadouts]'); }
	if (await mp.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1)) problems.push('loadout screen is wider than a phone');
	if (hasClasses) { await mp.locator('[data-ld-list=gun] .ld-item').last().scrollIntoViewIfNeeded();
	await mp.locator('[data-ld-list=gun] .ld-item').last().tap();
	if (await mp.locator('.ld-view:visible').getAttribute('data-ld-view') !== await mp.locator('[data-ld-list=gun] .ld-item').last().getAttribute('data-ld-open')) problems.push('loadout list does not work on a phone'); }
	if (await mp.$$eval('.ld-view:not([hidden]) .ld-slot, .ld-view:not([hidden]) .ld-att', (ts) => ts.filter((t) => t.scrollWidth > t.clientWidth + 1).length)) problems.push('a slot overflows on a phone');
	if (SHOTS) await mp.screenshot({ path: path.join(SHOTS, 'mobile-loadouts.png'), fullPage: true });
	await browser.close(); server.close();
	console.log('Checked ' + (13 + maps.length) + ' pages and ' + seen.size + ' internal links at ' + (PREFIX || '/'));
	console.log(problems.length ? 'PROBLEMS (' + problems.length + '):\n  ' + [...new Set(problems)].join('\n  ') : 'All checks passed.');
	process.exit(problems.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
