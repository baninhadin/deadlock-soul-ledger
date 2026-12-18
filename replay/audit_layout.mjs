// Layout audit: every tab at seven screen shapes. Needs a running site, puppeteer-core and SHELL_PATH, like smoke.mjs
import puppeteer from 'puppeteer-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const SIZES = [['phone', 390, 844], ['phone-wide', 844, 390], ['tablet', 768, 1024], ['vertical', 1080, 1920], ['vertical-scaled', 864, 1536], ['laptop', 1366, 768], ['desktop', 1920, 1080]];
const browser = await puppeteer.launch({ executablePath: process.env.SHELL_PATH, headless: 'shell', args: ['--no-sandbox'] });
const only = process.argv[2], found = new Map();
for (const [name, width, height] of SIZES.filter(s => !only || only.split(',').includes(s[0]))) {
  const page = await browser.newPage(); await page.setViewport({ width, height, hasTouch: width < 900 });
  await page.goto(`http://127.0.0.1:8126/?match=${process.env.MATCH_ID}`, { waitUntil: 'domcontentloaded' }); await page.waitForSelector('#nav button', { timeout: 60000 }); await sleep(1500);
  const count = await page.$$eval('#nav button', b => b.length);
  for (let i = 0; i < count; i++) {
    const tab = await page.evaluate(i => { window.scrollTo(0, 0); const b = document.querySelectorAll('#nav button')[i]; b.click(); return b.textContent; }, i);
    await sleep(1300);
    const issues = await page.evaluate(() => {
      const out = [], W = document.documentElement.clientWidth;
      const label = e => e.tagName.toLowerCase() + (e.className && typeof e.className === 'string' ? '.' + e.className.trim().split(/\s+/).join('.') : '') + (e.querySelector?.('h2') ? `[${e.querySelector('h2').textContent.slice(0, 24)}]` : '');
      if (document.documentElement.scrollWidth - W > 2) out.push(`page scrolls sideways ${document.documentElement.scrollWidth - W}px`);
      const scroller = e => { for (let p = e.parentElement; p; p = p.parentElement) { const o = getComputedStyle(p).overflowX; if (o === 'auto' || o === 'scroll' || o === 'hidden') return true; } return false; };
      for (const e of document.querySelectorAll('#view *, header *, #nav *, #heroes *, #score *')) {
        if (e.closest('svg') || !e.getClientRects().length) continue;
        const b = e.getBoundingClientRect(); if (!b.width) continue;
        if ((b.right > W + 2 || b.left < -2) && !scroller(e)) out.push(`sticks out: ${label(e)}`);
        const s = getComputedStyle(e);
        if (e.scrollWidth > e.clientWidth + 2 && s.overflowX === 'visible' && e.clientWidth && ['BUTTON', 'H2', 'H3', 'B', 'SPAN', 'TD', 'TH'].includes(e.tagName)) out.push(`text spills: ${label(e)} "${e.textContent.slice(0, 20)}"`);
        if (e.scrollWidth > e.clientWidth + 2 && s.textOverflow === 'ellipsis') out.push(`cut off: ${label(e)} "${e.textContent.slice(0, 20)}"`);
      }
      const panels = [...document.querySelectorAll('#view .panel, #view .board, #view .flag, #view .toolbar')];
      for (let i = 0; i < panels.length; i++) for (let j = i + 1; j < panels.length; j++) {
        const a = panels[i], c = panels[j]; if (a.contains(c) || c.contains(a) || a.closest('.stage') || c.closest('.stage')) continue;
        const x = a.getBoundingClientRect(), y = c.getBoundingClientRect();
        if (Math.min(x.right, y.right) - Math.max(x.left, y.left) > 4 && Math.min(x.bottom, y.bottom) - Math.max(x.top, y.top) > 4) out.push(`overlap: ${label(a)} with ${label(c)}`);
      }
      // map tabs: after scrolling into the stats, is the map still on screen, and how much of the screen is left for the stats?
      const stage = document.querySelector('#view .story .stage');
      if (stage) {
        { const box = document.querySelector('#view .story').getBoundingClientRect(), start = box.top + scrollY; window.scrollTo(0, Math.max(start, Math.min(start + innerHeight * .7, start + box.height - innerHeight))); }
        const m = stage.querySelector('.board svg').getBoundingClientRect(), nav = document.getElementById('nav').getBoundingClientRect(), st = stage.getBoundingClientRect(), side = document.querySelector('#view .story .side').getBoundingClientRect();
        const seen = Math.max(0, Math.min(innerHeight, m.bottom) - Math.max(0, m.top)) / m.height;
        const stacked = side.left < st.right - 4;
        const room = stacked ? innerHeight - st.bottom : innerHeight - Math.max(0, nav.bottom);
        if (seen < .9) out.push(`map only ${Math.round(seen * 100)}% visible while reading stats`);
        if (room < innerHeight * .25) out.push(`only ${Math.round(room)}px left for stats beside/under the map`);
        // a story no taller than its map has nothing to scroll the map along with, so it slides under the tab bar like any other content
        const slack = document.querySelector('#view .story').getBoundingClientRect().height - st.height;
        if (slack > 40 && nav.bottom > 0 && st.top < nav.bottom - 3 && st.top >= -1) out.push(`tab bar covers the top of the map area by ${Math.round(nav.bottom - st.top)}px`);
      }
      return [...new Set(out)];
    });
    for (const issue of issues) { const key = `${tab}: ${issue}`; found.set(key, [...(found.get(key) || []), name]); }
  }
  await page.close();
}
for (const [issue, sizes] of found) console.log(`${issue}  <- ${sizes.join(', ')}`);
console.log(found.size, 'different problems'); await browser.close();
