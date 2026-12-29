/* MW4 Hub - the start page: links from before the redesign, and a way back to the map that was open last. */
(function () {
	'use strict';
	var q = new URLSearchParams(location.search), el = document.getElementById('mw4-start');
	if (/^#s=/.test(location.hash) || location.hash === '#squad') { location.replace('team/' + location.hash); return; }
	if (q.get('map')) { location.replace('plan/' + location.search); return; }
	if (!el) return;
	var maps = JSON.parse(el.textContent), get = function (k) { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch (e) { return {}; } }, a = get('mw4hub:match'), b = get('mw4hub:last'), r = (b.t || 0) > (a.t || 0) ? { map: b.slug, mode: b.mode } : a, box = document.querySelector('[data-resume]');
	if (!box || !maps[r.map] || maps[r.map][1].indexOf(r.mode) < 0) return;
	box.innerHTML = 'Last time you had <a href="plan/?map=' + encodeURIComponent(r.map) + '&amp;mode=' + r.mode + '">' + maps[r.map][0].replace(/</g, '&lt;') + ' ' + { hp: 'Hardpoint', snd: 'S&amp;D', hj: 'Hijack' }[r.mode] + '</a> open.'; box.hidden = false;
})();
