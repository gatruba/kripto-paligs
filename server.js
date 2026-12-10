// Kripto Palīgs background server (plain Node.js, no Electron needed).
// Serves the app to this PC (http://localhost:5177) and to the phone on the home network.
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');

const PORT = +process.env.KP_PORT || 5177;
const ROOT = __dirname;
const DIR = process.env.KP_DIR || path.join(process.env.APPDATA || os.homedir(), 'Kripto Palīgs');
// KP_RECORD: save every answer to a folder (used by the online snapshot on GitHub)
const REC = process.env.KP_RECORD || '';
const kpKey = (u) => {
  let a = 0x811c9dc5, b = 0x9e3779b9;
  for (let i = 0; i < u.length; i++) { const c = u.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
};
try { fs.mkdirSync(DIR, { recursive: true }); } catch {}

const ALLOWED_HOSTS = new Set([
  'api.coingecko.com', 'api.binance.com', 'data-api.binance.vision', 'api.kraken.com', 'api.frankfurter.app',
  'api.nasdaq.com', 'query1.finance.yahoo.com', 'cointelegraph.com', 'decrypt.co', 'www.coindesk.com',
  'news.google.com', 'translate.googleapis.com',
  'delvingbitcoin.org', 'ethresear.ch', 'eprint.iacr.org', 'hackaday.com', 'hnrss.org', 'forum.zcashcommunity.com', 'api.dexscreener.com',
]);
const SETTING_KEYS = new Set(['kp_pins', 'kp_cur', 'kp_period', 'kp_order', 'kp_volp', 'kp_stocks', 'kp_news_seen', 'kp_newslang']);
const DATA_KEYS = new Set(['kp_cache_v1', 'kp_hist_v1', 'kp_vol_v1', 'kp_fx_v1', 'kp_stk_v1', 'kp_news_v1']);

/* ---------- settings (stars etc.) - written right away, safely ---------- */
const settingsFile = path.join(DIR, 'settings.json');
let settings = null;
function loadSettings() {
  if (settings) return settings;
  try { settings = JSON.parse(fs.readFileSync(settingsFile, 'utf8')); } catch { settings = {}; }
  return settings;
}
function saveSetting(key, value) {
  loadSettings()[key] = value;
  try { fs.writeFileSync(settingsFile + '.tmp', JSON.stringify(settings, null, 1)); fs.renameSync(settingsFile + '.tmp', settingsFile); } catch (e) { console.warn('settings write', e.message); }
}

/* ---------- saved price data ---------- */
const dataFile = path.join(DIR, 'data.json');
let data = null, dataTimer = null;
function loadData() {
  if (data) return data;
  try { data = JSON.parse(fs.readFileSync(dataFile, 'utf8')); } catch { data = {}; }
  return data;
}
function saveData(key, value) {
  loadData()[key] = value;
  clearTimeout(dataTimer);
  dataTimer = setTimeout(() => {
    fs.writeFile(dataFile + '.tmp', JSON.stringify(data), (err) => { if (!err) fs.rename(dataFile + '.tmp', dataFile, () => {}); });
  }, 2000);
}

/* ---------- fetch from free price/news sources (short cache) ---------- */
const cache = new Map();
async function fetchText(url) {
  let host;
  try { host = new URL(url).host; } catch { return { ok: false, status: 0, text: 'bad url' }; }
  if (!ALLOWED_HOSTS.has(host)) return { ok: false, status: 0, text: 'host not allowed' };
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 30000) return hit.res;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json, text/xml, */*', 'user-agent': 'KriptoPaligs/1.0' } });
    const res = { ok: r.ok, status: r.status, text: await r.text() };
    if (r.ok) { cache.set(url, { at: Date.now(), res }); if (REC && !/[?&](startTime|endTime)=/.test(url)) fs.writeFile(path.join(REC, kpKey(url) + '.txt'), res.text, () => {}); if (cache.size > 500) cache.delete(cache.keys().next().value); }
    return res;
  } catch (err) {
    return { ok: false, status: 0, text: String((err && err.message) || err) };
  } finally { clearTimeout(timer); }
}

function lanAddress() {
  const all = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) all.push(a.address);
  return all.find((a) => a.startsWith('192.168.')) || all.find((a) => a.startsWith('10.')) || all.find((a) => /^172\.(1[6-9]|2\d|3[01])\./.test(a)) || all[0] || 'localhost';
}

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.json': 'application/manifest+json' };
const FILES = new Set(['index.html', 'app.js', 'styles.css', 'detail.js', 'detail.css', 'news.js', 'news.css', 'research.js', 'jev.js', 'jev.css', 'assets/logo.png', 'assets/logo.svg', 'assets/icon.ico', 'manifest.json']);

async function readBody(req, max) {
  let body = '';
  for await (const chunk of req) { body += chunk; if (body.length > max) throw new Error('too big'); }
  return JSON.parse(body);
}

const jev = require('./jev-server.js')({ DIR, loadData, loadSettings, fetchText });

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://x');
  const send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
  try {
    if (u.pathname === '/api/fetch') {
      const r = await fetchText(u.searchParams.get('url') || '');
      return send(r.ok ? 200 : 502, 'application/json', JSON.stringify(r));
    }
    if (u.pathname === '/api/data' && req.method === 'GET') return send(200, 'application/json', JSON.stringify(loadData()));
    if (u.pathname === '/api/data' && req.method === 'POST') {
      const { key, value } = await readBody(req, 20e6);
      if (!DATA_KEYS.has(key)) return send(400, 'text/plain', 'bad key');
      saveData(key, value);
      return send(200, 'application/json', '{"ok":true}');
    }
    if (u.pathname === '/api/settings' && req.method === 'GET') return send(200, 'application/json', JSON.stringify(loadSettings()));
    if (u.pathname === '/api/settings' && req.method === 'POST') {
      const { key, value } = await readBody(req, 100000);
      if (!SETTING_KEYS.has(key)) return send(400, 'text/plain', 'bad key');
      saveSetting(key, value);
      return send(200, 'application/json', '{"ok":true}');
    }
    if (await jev(u, req, send, readBody)) return;
    if (u.pathname === '/api/phone') {
      const url = `http://${lanAddress()}:${PORT}`;
      let qr = null;
      try { qr = await require('qrcode').toDataURL(url, { margin: 1, width: 240, color: { dark: '#0a0e16', light: '#ffffff' } }); } catch {}
      return send(200, 'application/json', JSON.stringify({ url, qr, running: true }));
    }
    const rel = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname.slice(1));
    if (!FILES.has(rel) || !fs.existsSync(path.join(ROOT, rel))) return send(404, 'text/plain', 'not found');
    return send(200, TYPES[path.extname(rel)] || 'application/octet-stream', fs.readFileSync(path.join(ROOT, rel)));
  } catch (err) {
    return send(500, 'text/plain', 'error');
  }
});
server.on('error', (e) => { console.warn('server', e.message); if (e.code === 'EADDRINUSE') process.exit(0); }); // already running
server.listen(PORT, '0.0.0.0', () => console.log('Kripto Palīgs: http://localhost:' + PORT + '  telefonam: http://' + lanAddress() + ':' + PORT));
process.on('uncaughtException', (e) => console.warn('error', e && e.message));
process.on('unhandledRejection', (e) => console.warn('error', e && e.message));
