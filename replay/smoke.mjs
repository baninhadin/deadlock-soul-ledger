// Browser smoke test: opens every tab of a few matches and fails on a page error, "Something went wrong", NaN/undefined in the text, an empty tab or sideways scroll.
// Needs a running site and two things that are not project dependencies: puppeteer-core (npm i --no-save puppeteer-core) and chrome-headless-shell.
//   SHELL_PATH=<path to chrome-headless-shell.exe> node replay/smoke.mjs 139652825,152314605
// It exists because a front page that threw on every match once went live: the offline checks never load a page.
import puppeteer from 'puppeteer-core';
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shell = process.env.SHELL_PATH || process.env.SHELL_EXE;   // path to chrome-headless-shell, see the header
const browser = await puppeteer.launch({ executablePath: shell, headless: 'shell', args: ['--no-sandbox'] });
const ids = (process.argv[2] || '').split(',').filter(Boolean);
if (!shell || !ids.length) { console.log('usage: SHELL_PATH=<chrome-headless-shell.exe> node replay/smoke.mjs <matchId,matchId,...>'); process.exit(2); }
const problems = []; let pages = 0;
const page = await browser.newPage(); await page.setViewport({ width: 1280, height: 900 });
page.on('pageerror', e => problems.push('pageerror: ' + e.message));
page.on('console', m => { if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) problems.push('console: ' + m.text()); });
for (const id of ids) {
  await page.goto('http://127.0.0.1:8126/?match=' + id, { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('#nav button', { timeout: 60000 }); await sleep(1500);
  const count = await page.$$eval('#nav button', b => b.length);
  for (let i = 0; i < count; i++) {
    const label = await page.evaluate(i => { const b = document.querySelectorAll('#nav button')[i]; b.click(); return b.textContent; }, i);
    await sleep(1500); pages++;                      // lazy tabs fetch their code first
    const info = await page.evaluate(() => ({ text: document.getElementById('view').innerText, over: document.documentElement.scrollWidth - innerWidth }));
    if (/Something went wrong|undefined|NaN|\[object/.test(info.text)) problems.push(`${id} / ${label}: bad text "${(info.text.match(/Something went wrong[^\n]*|[^\n]*(undefined|NaN|\[object)[^\n]*/) || [''])[0].slice(0, 90)}"`);
    if (info.text.trim().length < 40) problems.push(`${id} / ${label}: nearly empty`);
    if (info.over > 2) problems.push(`${id} / ${label}: sideways scroll ${info.over}px`);
  }
}
console.log(`${pages} tab views over ${ids.length} matches`, problems.length ? '\nPROBLEMS:\n' + [...new Set(problems)].join('\n') : '| no problems');
await browser.close();
