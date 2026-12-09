const { app, BrowserWindow, ipcMain, shell } = require('electron');
const path = require('path');
const fs = require('fs');
const http = require('http');
const os = require('os');

app.setAppUserModelId('lv.kriptopaligs.app');
if (process.env.KP_SHOT) app.disableHardwareAcceleration();

const PHONE_PORT = 5177;
const ALLOWED_HOSTS = new Set([
  'api.coingecko.com',
  'api.binance.com',
  'data-api.binance.vision',
  'api.kraken.com',
  'api.frankfurter.app',
  'api.nasdaq.com',
  'query1.finance.yahoo.com',
  'cointelegraph.com',
  'decrypt.co',
  'www.coindesk.com',
  'news.google.com',
  'translate.googleapis.com',
]);

/* ---------- settings (stars, currency, periods) in a small file, shared with the phone ---------- */
const SETTING_KEYS = new Set(['kp_pins', 'kp_cur', 'kp_period', 'kp_order', 'kp_volp', 'kp_stocks', 'kp_news_seen', 'kp_newslang']);
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
let settings = null;
function loadSettings() {
  if (settings) return settings;
  try { settings = JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch (e) { console.warn('settings read', settingsFile(), e.message); settings = {}; }
  return settings;
}
function saveSetting(key, value) {
  loadSettings()[key] = value;
  try {
    const tmp = settingsFile() + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 1));
    fs.renameSync(tmp, settingsFile());
    return true;
  } catch (e) { console.warn('settings write', e.message); return false; }
}
ipcMain.on('settings-get', (e) => { e.returnValue = loadSettings(); });

/* ---------- saved price data (prices, history, volume) shared by PC and phone ---------- */
const DATA_KEYS = new Set(['kp_cache_v1', 'kp_hist_v1', 'kp_vol_v1', 'kp_fx_v1', 'kp_stk_v1', 'kp_news_v1']);
const dataFile = () => path.join(app.getPath('userData'), 'data.json');
let data = null;
let dataTimer = null;
function loadData() {
  if (data) return data;
  try { data = JSON.parse(fs.readFileSync(dataFile(), 'utf8')); } catch { data = {}; }
  return data;
}
function saveData(key, value) {
  loadData()[key] = value;
  clearTimeout(dataTimer);
  dataTimer = setTimeout(() => {
    fs.writeFile(dataFile() + '.tmp', JSON.stringify(data), (err) => {
      if (!err) fs.rename(dataFile() + '.tmp', dataFile(), () => {});
    });
  }, 2000);
}
ipcMain.on('data-get', (e) => { e.returnValue = loadData(); });
ipcMain.on('data-set', (_e, key, value) => { if (DATA_KEYS.has(key)) saveData(key, value); });
ipcMain.on('settings-set', (e, key, value) => { e.returnValue = saveSetting(key, value); });

/* ---------- price data fetch (short cache so PC + phone don't ask twice) ---------- */
const cache = new Map();
async function fetchJSON(url) {
  let host;
  try { host = new URL(url).host; } catch { return { ok: false, status: 0, text: 'bad url' }; }
  if (!ALLOWED_HOSTS.has(host)) return { ok: false, status: 0, text: 'host not allowed' };
  const hit = cache.get(url);
  if (hit && Date.now() - hit.at < 30000) return hit.res;
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20000);
  try {
    const r = await fetch(url, { signal: ctrl.signal, headers: { accept: 'application/json', 'user-agent': 'KriptoPaligs/1.0' } });
    const res = { ok: r.ok, status: r.status, text: await r.text() };
    if (r.ok) {
      cache.set(url, { at: Date.now(), res });
      if (cache.size > 500) cache.delete(cache.keys().next().value);
    }
    return res;
  } catch (err) {
    return { ok: false, status: 0, text: String((err && err.message) || err) };
  } finally {
    clearTimeout(timer);
  }
}
ipcMain.handle('fetch-json', (_e, url) => fetchJSON(url));

/* ---------- phone access: small web server on the home network ---------- */
function lanAddress() {
  const all = [];
  for (const list of Object.values(os.networkInterfaces())) {
    for (const a of list || []) if (a.family === 'IPv4' && !a.internal) all.push(a.address);
  }
  return all.find((a) => a.startsWith('192.168.')) || all.find((a) => a.startsWith('10.')) || all.find((a) => /^172\.(1[6-9]|2\d|3[01])\./.test(a)) || all[0] || 'localhost';
}
const STATIC = {
  '/': ['index.html', 'text/html; charset=utf-8'],
  '/index.html': ['index.html', 'text/html; charset=utf-8'],
  '/app.js': ['app.js', 'text/javascript; charset=utf-8'],
  '/styles.css': ['styles.css', 'text/css; charset=utf-8'],
  '/detail.js': ['detail.js', 'text/javascript; charset=utf-8'],
  '/detail.css': ['detail.css', 'text/css; charset=utf-8'],
  '/news.js': ['news.js', 'text/javascript; charset=utf-8'],
  '/research.js': ['research.js', 'text/javascript; charset=utf-8'],
  '/news.css': ['news.css', 'text/css; charset=utf-8'],
  '/assets/logo.png': ['assets/logo.png', 'image/png'],
  '/assets/logo.svg': ['assets/logo.svg', 'image/svg+xml'],
  '/manifest.json': ['manifest.json', 'application/manifest+json'],
};
let phoneServerOk = false;
function startPhoneServer() {
  const server = http.createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x');
    const send = (code, type, body) => { res.writeHead(code, { 'content-type': type, 'cache-control': 'no-store' }); res.end(body); };
    try {
      if (u.pathname === '/api/fetch') {
        const r = await fetchJSON(u.searchParams.get('url') || '');
        return send(r.ok ? 200 : 502, 'application/json', JSON.stringify(r));
      }
      if (u.pathname === '/api/data' && req.method === 'GET') return send(200, 'application/json', JSON.stringify(loadData()));
      if (u.pathname === '/api/data' && req.method === 'POST') {
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 20e6) return send(413, 'text/plain', 'too big'); }
        const { key, value } = JSON.parse(body);
        if (!DATA_KEYS.has(key)) return send(400, 'text/plain', 'bad key');
        saveData(key, value);
        return send(200, 'application/json', '{"ok":true}');
      }
      if (u.pathname === '/api/settings' && req.method === 'GET') return send(200, 'application/json', JSON.stringify(loadSettings()));
      if (u.pathname === '/api/settings' && req.method === 'POST') {
        let body = '';
        for await (const chunk of req) { body += chunk; if (body.length > 100000) return send(413, 'text/plain', 'too big'); }
        const { key, value } = JSON.parse(body);
        if (!SETTING_KEYS.has(key)) return send(400, 'text/plain', 'bad key');
        saveSetting(key, value);
        for (const w of BrowserWindow.getAllWindows()) w.webContents.send('settings-changed', key, value);
        return send(200, 'application/json', '{"ok":true}');
      }
      const f = STATIC[u.pathname];
      if (!f) return send(404, 'text/plain', 'not found');
      return send(200, f[1], fs.readFileSync(path.join(__dirname, f[0])));
    } catch (err) {
      return send(500, 'text/plain', 'error');
    }
  });
  server.on('error', (e) => console.warn('phone server', e.message));
  server.listen(PHONE_PORT, '0.0.0.0', () => { phoneServerOk = true; });
}
ipcMain.handle('phone-info', async () => {
  const url = `http://${lanAddress()}:${PHONE_PORT}`;
  let qr = null;
  try { qr = await require('qrcode').toDataURL(url, { margin: 1, width: 240, color: { dark: '#0a0e16', light: '#ffffff' } }); } catch {}
  return { url, qr, running: phoneServerOk };
});

/* ---------- window ---------- */
function createWindow() {
  const win = new BrowserWindow({
    width: 1320,
    height: 900,
    minWidth: 960,
    minHeight: 620,
    backgroundColor: '#0a0e16',
    title: 'Kripto Palīgs',
    icon: path.join(__dirname, 'assets', 'icon.ico'),
    autoHideMenuBar: true,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  win.removeMenu();
  win.once('ready-to-show', () => { if (process.env.KP_SHOT) { win.setSize(1600, 1000); return; } win.maximize(); win.show(); });
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://')) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.loadFile(path.join(__dirname, 'index.html'));

  // test hook: KP_SHOT=<file.png> [KP_JS=<script>] captures a screenshot and quits
  if (process.env.KP_SHOT) {
    win.webContents.on('console-message', (_e, _l, msg) => console.log('[page]', msg));
    setTimeout(async () => {
      if (process.env.KP_JS) await win.webContents.executeJavaScript(process.env.KP_JS).catch((e) => console.log('js err', e));
      setTimeout(async () => {
        const img = await win.webContents.capturePage();
        fs.writeFileSync(process.env.KP_SHOT, img.toPNG());
        app.quit();
      }, Number(process.env.KP_WAIT2 || 1000));
    }, Number(process.env.KP_WAIT || 9000));
  }
}

/* ---------- runs in the background while the PC is on, so the phone always works ---------- */
let tray = null;
let quitting = false;
function showWindow() {
  const w = BrowserWindow.getAllWindows()[0];
  if (!w) return createWindow();
  if (w.isMinimized()) w.restore();
  w.show(); w.focus();
}
function setupTray() {
  const { Tray, Menu } = require('electron');
  tray = new Tray(path.join(__dirname, 'assets', 'icon.ico'));
  tray.setToolTip('Kripto Palīgs (telefons strādā)');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: 'Atvērt Kripto Palīgs', click: showWindow },
    { type: 'separator' },
    { label: 'Iziet pavisam', click: () => { quitting = true; app.quit(); } },
  ]));
  tray.on('click', showWindow);
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', showWindow);
  app.whenReady().then(() => {
    startPhoneServer();
    if (!process.env.KP_SHOT) {
      // start with Windows, hidden (only the phone server + tray icon)
      try { app.setLoginItemSettings({ openAtLogin: true, path: process.execPath, args: [__dirname, '--hidden'] }); } catch {}
      setupTray();
    }
    if (!process.argv.includes('--hidden')) createWindow();
  });
}
app.on('before-quit', () => { quitting = true; });
// closing the window keeps the app (and the phone page) running in the background
app.on('window-all-closed', () => { if (quitting || process.env.KP_SHOT) app.quit(); });
