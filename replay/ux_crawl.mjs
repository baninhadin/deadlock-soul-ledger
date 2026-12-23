// Interacts with every tab and every sub-tab control of a match page, and reports anything that jumps, overflows, errors or does not respond:
// layout shifts, controls that move when you choose another option, sideways scrolling, broken images, console errors, a tab bar that is not at the top.
//   SHELL_PATH=<chrome headless shell> node replay/ux_crawl.mjs <matchId> <width> <height> [night]
// Needs puppeteer-core (as smoke.mjs and audit_layout.mjs do) and the site running (SITE, default http://127.0.0.1:8126).
import puppeteer from 'puppeteer-core';
const [id, W, H, mode] = [process.argv[2], Number(process.argv[3]), Number(process.argv[4]), process.argv[5] || ''];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const browser = await puppeteer.launch({ executablePath: process.env.SHELL_PATH, headless: 'shell', args: ['--no-sandbox'] });
const page = await browser.newPage(); await page.setViewport({ width: W, height: H, deviceScaleFactor: 1, isMobile: W < 700, hasTouch: W < 700 });
const findings = [], errors = [];
const flag = (where, what) => findings.push(`${where}: ${what}`);
page.on('pageerror', e => errors.push('pageerror ' + e.message.slice(0, 120)));
page.on('console', m => { if (m.type() === 'error' && !/404|Failed to load resource/.test(m.text())) errors.push('console ' + m.text().slice(0, 120)); });
page.on('requestfailed', r => { if (!/favicon|manifest/.test(r.url())) errors.push('request failed ' + r.url().slice(-60)); });
page.on('response', r => { if (r.status() >= 400 && !/\/img\/|favicon|manifest|\/income|\/status/.test(r.url())) errors.push(`HTTP ${r.status()} ${r.url().slice(-60)}`); });
await page.evaluateOnNewDocument(() => { window.__cls = 0; try { new PerformanceObserver(l => { for (const e of l.getEntries()) if (!e.hadRecentInput) window.__cls += e.value; }).observe({ type: 'layout-shift', buffered: true }); } catch {} });
const SITE = process.env.SITE || 'http://127.0.0.1:8126';
await page.goto(`${SITE}/?match=${id}`, { waitUntil: 'domcontentloaded' });
await page.waitForSelector('#nav .nav-group', { timeout: 60000 }); await sleep(2500);
if (mode === 'night') { await page.click('#theme'); await sleep(400); }
const cls = () => page.evaluate(() => window.__cls);
const tabs = await page.$$eval('#nav .nav-row button', b => b.map(x => x.textContent));
console.log(`match ${id} ${W}x${H} ${mode || 'day'}: ${tabs.length} tabs`);
let seen = errors.length;
const newErrors = where => { while (seen < errors.length) flag(where, errors[seen++]); };
const state = () => page.evaluate(() => ({ y: Math.round(scrollY), sw: document.documentElement.scrollWidth, iw: innerWidth, navTop: Math.round(document.querySelector('#nav').getBoundingClientRect().top), broken: [...document.images].filter(i => i.complete && i.naturalWidth === 0 && i.offsetParent && !i.classList.contains('missing')).length, view: Math.round(document.querySelector('#view').getBoundingClientRect().top + scrollY) }));
for (const tab of tabs) {
  const where = `[${tab}]`;
  const c0 = await cls();
  await page.evaluate(n => [...document.querySelectorAll('#nav .nav-row button')].find(b => b.textContent === n).click(), tab); await sleep(1600);
  const c1 = await cls(), s = await state();
  if (c1 - c0 > 0.05) flag(where, `layout shift ${(c1 - c0).toFixed(3)} on opening`);
  if (s.sw > s.iw + 1) flag(where, `page scrolls sideways by ${s.sw - s.iw}px`);
  if (s.broken) flag(where, `${s.broken} broken images`);
  if (W > 700 && Math.abs(s.navTop) > 1) flag(where, `tab bar is ${s.navTop}px from the top after choosing the tab (should sit at 0)`);
  newErrors(where);
  // every control group in the tab
  const groups = await page.$$eval('#view .toolbar, #view .count-switch, #view .picker, #view .chips, #view .hero-filter', gs => gs.map((g, i) => ({ i, labels: [...g.querySelectorAll('button')].map(b => b.textContent.trim().slice(0, 24)) })));
  for (const g of groups) {
    for (const label of g.labels) {
      const before = await page.evaluate((gi, label) => { const gs = [...document.querySelectorAll('#view .toolbar, #view .count-switch, #view .picker, #view .chips, #view .hero-filter')]; const el = gs[gi]; if (!el) return null; const view = document.querySelector('#view').getBoundingClientRect().top + scrollY; return { top: Math.round(el.getBoundingClientRect().top + scrollY - view), h: document.documentElement.scrollHeight, y: Math.round(scrollY) }; }, g.i, label);
      if (!before) continue;
      const k0 = await cls();
      const clicked = await page.evaluate((gi, label) => { const gs = [...document.querySelectorAll('#view .toolbar, #view .count-switch, #view .picker, #view .chips, #view .hero-filter')]; const b = [...(gs[gi]?.querySelectorAll('button') || [])].find(b => b.textContent.trim().slice(0, 24) === label); if (!b || b.disabled) return false; b.click(); return true; }, g.i, label);
      if (!clicked) continue;
      await sleep(700);
      const after = await page.evaluate((gi) => { const gs = [...document.querySelectorAll('#view .toolbar, #view .count-switch, #view .picker, #view .chips, #view .hero-filter')]; const el = gs[gi]; if (!el) return null; const view = document.querySelector('#view').getBoundingClientRect().top + scrollY; return { top: Math.round(el.getBoundingClientRect().top + scrollY - view), y: Math.round(scrollY) }; }, g.i);
      const k1 = await cls();
      if (!after) { flag(where, `control group ${g.i} vanished after choosing "${label}"`); continue; }
      if (Math.abs(after.top - before.top) > 3) flag(where, `control bar moved ${after.top - before.top}px when choosing "${label}"`);
      if (Math.abs(after.y - before.y) > 40) flag(where, `page jumped ${after.y - before.y}px of scroll when choosing "${label}"`);
      if (k1 - k0 > 0.08) flag(where, `layout shift ${(k1 - k0).toFixed(3)} when choosing "${label}"`);
      newErrors(`${where} ${label}`);
    }
  }
  // selects and inputs
  const selects = await page.$$eval('#view select', s => s.map((x, i) => ({ i, options: [...x.options].map(o => o.value) })));
  for (const sel of selects) for (const v of sel.options.slice(0, 4)) { await page.evaluate((i, v) => { const x = document.querySelectorAll('#view select')[i]; x.value = v; x.dispatchEvent(new Event('change', { bubbles: true })); }, sel.i, v); await sleep(300); newErrors(`${where} select`); }
  // hover the first chart or map in the tab and look for the tooltip
  const target = await page.evaluate(() => { const svg = [...document.querySelectorAll('#view svg')].find(s => s.getBoundingClientRect().width > 200 && s.getBoundingClientRect().height > 150); if (!svg) return null; svg.scrollIntoView({ block: 'center' }); const r = svg.getBoundingClientRect(); return { x: r.x + r.width * .55, y: r.y + r.height * .5 }; });
  if (target && W > 700) { await page.mouse.move(target.x, target.y); await sleep(150); await page.mouse.move(target.x + 7, target.y + 5); await sleep(250); }
  newErrors(`${where} hover`);
}
console.log(findings.length ? findings.map(f => ' - ' + f).join('\n') : ' no findings');
console.log('final layout shift total', (await cls()).toFixed(3));
await browser.close();
