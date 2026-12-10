// Runs on GitHub every hour: opens the app in a hidden Chrome, lets it load everything
// (stocks, news, translations, charts) through server.js, and saves every answer to .work/rec.
// build-site.js then puts those answers next to the online version so the phone can read them.
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const WORK = path.join(ROOT, '.work');
const DIR = path.join(WORK, 'dir');
const REC = path.join(WORK, 'rec');
fs.mkdirSync(DIR, { recursive: true });
fs.mkdirSync(REC, { recursive: true });
fs.copyFileSync(path.join(ROOT, 'web', 'settings.json'), path.join(DIR, 'settings.json'));

// forget saved answers older than 4 days
for (const f of fs.readdirSync(REC)) { try { if (Date.now() - fs.statSync(path.join(REC, f)).mtimeMs > 4 * 864e5) fs.unlinkSync(path.join(REC, f)); } catch {} }

process.env.KP_DIR = DIR;
process.env.KP_RECORD = REC;
process.env.KP_PORT = '5199';
require(path.join(ROOT, 'server.js'));

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const log = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

(async () => {
  const puppeteer = require('puppeteer-core');
  const browser = await puppeteer.launch({ executablePath: process.env.CHROME || (process.platform === 'win32' ? 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe' : '/usr/bin/google-chrome'), headless: true, args: ['--no-sandbox', '--user-data-dir=' + path.join(WORK, 'browser')] });
  const page = await browser.newPage();
  page.on('pageerror', (e) => log('page error', e.message));
  await page.goto('http://localhost:5199/', { waitUntil: 'load' });
  const until = async (fn, ms, label) => {
    const end = Date.now() + ms;
    while (Date.now() < end) { if (await page.evaluate(fn).catch(() => false)) { log('ok', label); return true; } await sleep(3000); }
    log('timeout', label); return false;
  };
  const started = Date.now();
  await until(() => state.coins.length > 0 && state.stocks.length > 0, 180000, 'prices + stocks');
  await sleep(5000);
  await until(() => !stkRunning, 600000, 'stock history');
  await page.evaluate(() => loadNews(true));
  await sleep(3000);
  await until(() => !newsBusy, 900000, 'news');
  log('prefetch charts');
  await page.evaluate(async () => {
    const jobs = [];
    for (const s of state.stocks) for (const r of Object.values(YH_RANGE)) jobs.push(() => getJSON(`${YH}/${encodeURIComponent(s.ysym)}?${r}`));
    for (const sym of ['^GSPC', '^IXIC']) for (const [r, i] of [['730d', '1h'], ['10y', '1d'], ['max', '1mo']]) jobs.push(() => yhCandles(sym, r, i));
    const coins = [...new Set([...state.pins].filter((id) => !id.startsWith('stk-')).concat(state.coins.slice(0, 30).map((c) => c.id)))];
    for (const id of coins) { const c = state.coins.find((x) => x.id === id); if (c) for (const d of ['1825', '3650', 'max']) jobs.push(() => chartPoints(c, d)); }
    jobs.push(() => loadStockIntra());
    let k = 0;
    const w = async () => { while (k < jobs.length) { const f = jobs[k++]; try { await f(); } catch {} } };
    await Promise.all([w(), w(), w(), w()]);
  });
  // let crypto volumes keep loading for a while (they continue next hour)
  const left = (+process.env.KP_VOLMIN || 3) * 60000 - (Date.now() - started);
  if (left > 0) { log('volumes for', Math.round(left / 60000), 'min'); await sleep(left); }
  await sleep(6000); // saved data is written with a small delay
  await browser.close();
  const data = JSON.parse(fs.readFileSync(path.join(DIR, 'data.json'), 'utf8'));
  data._at = Date.now();
  fs.writeFileSync(path.join(DIR, 'data.json'), JSON.stringify(data));
  log('done', fs.readdirSync(REC).length, 'saved answers');
  process.exit(0);
})().catch((e) => { console.error(e); process.exit(1); });
