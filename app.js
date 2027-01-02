'use strict';

/* phone / browser mode: same page served by the PC app, data goes through the PC */
if (!window.net) {
  window.IS_WEB = true;
  window.net = {
    async getJSON(url) {
      const r = await fetch('/api/fetch?url=' + encodeURIComponent(url));
      const j = await r.json();
      if (!j.ok) { const e = new Error('HTTP ' + j.status); e.status = j.status; throw e; }
      return JSON.parse(j.text);
    },
    async getText(url) {
      const r = await fetch('/api/fetch?url=' + encodeURIComponent(url));
      const j = await r.json();
      if (!j.ok) { const e = new Error('HTTP ' + j.status); e.status = j.status; throw e; }
      return j.text;
    },
  };
  window.settings = {
    all() { try { const x = new XMLHttpRequest(); x.open('GET', '/api/settings', false); x.send(); return JSON.parse(x.responseText); } catch { return {}; } },
    data() { try { const x = new XMLHttpRequest(); x.open('GET', '/api/data', false); x.send(); return JSON.parse(x.responseText); } catch { return {}; } },
    setData(key, value) { fetch('/api/data', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, value }) }).catch(() => {}); },
    phoneInfo: /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname) ? () => fetch('/api/phone').then((r) => r.json()) : undefined,
    set(key, value) { fetch('/api/settings', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ key, value }) }).catch(() => {}); return true; },
  };
}

// the PC itself (desktop app or browser on this computer) does background loading; the phone only reads
const IS_PC = !window.IS_WEB || !!window.KP_HOSTED || /^(localhost|127\.0\.0\.1|\[::1\])$/.test(location.hostname);
const CG = 'https://api.coingecko.com/api/v3';
const BN = 'https://api.binance.com/api/v3';
const KR = 'https://api.kraken.com/0/public';
const FX = 'https://api.frankfurter.app';
const DAY = 864e5;

const PERIODS = {
  '1m':  { label: '1 minūte' },
  '1h':  { label: '1 stunda',  key: 'price_change_percentage_1h_in_currency' },
  '1d':  { label: '1 diena',   key: 'price_change_percentage_24h_in_currency' },
  '2d':  { label: '2 dienas',  days: 2 },
  '3d':  { label: '3 dienas',  days: 3 },
  '1w':  { label: '1 nedēļa',  key: 'price_change_percentage_7d_in_currency' },
  '1mo': { label: '1 mēnesis', key: 'price_change_percentage_30d_in_currency' },
  '1y':  { label: '1 gads',    key: 'price_change_percentage_1y_in_currency' },
  '3y':  { label: '3 gadi',    days: 3 * 365.25 },
  '10y': { label: '10 gadi',   days: 10 * 365.25 },
};

// user choices go to settings.json (safe), big data caches stay in localStorage
const SETTING_KEYS = new Set(['kp_pins', 'kp_cur', 'kp_period', 'kp_order', 'kp_volp', 'kp_stocks', 'kp_news_seen', 'kp_newslang']);
const SETTINGS = (() => { try { return window.settings.all() || {}; } catch { return {}; } })();
// saved prices/history are shared through the PC app so the phone opens instantly
const DATA_KEYS = new Set(['kp_cache_v1', 'kp_hist_v1', 'kp_vol_v1', 'kp_fx_v1', 'kp_stk_v1', 'kp_news_v1']);
const DATA = (() => { try { return (window.settings.data && window.settings.data()) || {}; } catch { return {}; } })();
const dataTimers = {};
const LS = {
  get(k, d) {
    if (SETTING_KEYS.has(k) && k in SETTINGS) return SETTINGS[k];
    if (DATA_KEYS.has(k) && k in DATA) return DATA[k];
    try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; }
  },
  set(k, v) {
    if (SETTING_KEYS.has(k)) { SETTINGS[k] = v; try { window.settings.set(k, v); } catch {} }
    if (DATA_KEYS.has(k) && window.settings.setData) {
      DATA[k] = v;
      clearTimeout(dataTimers[k]);
      dataTimers[k] = setTimeout(() => { try { window.settings.setData(k, v); } catch {} }, 1500);
      return; // the PC keeps it; no need for a second copy here
    }
    try { localStorage.setItem(k, JSON.stringify(v)); } catch {}
  },
};
// move old choices from localStorage into the settings file once
for (const k of DATA_KEYS) if (!(k in DATA) && window.settings.setData) {
  try { const v = localStorage.getItem(k); if (v != null) LS.set(k, JSON.parse(v)); } catch {}
}
for (const k of SETTING_KEYS) if (!(k in SETTINGS)) { const v = LS.get(k, undefined); if (v !== undefined) LS.set(k, v); }

const state = {
  cur: LS.get('kp_cur', 'usd'),
  period: LS.get('kp_period', '1d'),
  order: LS.get('kp_order', 'market_cap_desc'),
  pins: new Set(LS.get('kp_pins', [])),
  query: '',
  coins: [],
  eur: {},
  updatedAt: null,
  loading: false,
  minute: {},
  samples: {},
  bnPrices: null,
  bnPricesAt: 0,
  hist: LS.get('kp_hist_v1', {}),
  histBusy: new Set(),
  fx: LS.get('kp_fx_v1', {}),
  volPeriod: LS.get('kp_volp', '1d'),
  vol: LS.get('kp_vol_v1', {}),
};
const VOL_LABEL = { '1d': '1 diena', '1w': '1 nedēļa', '1y': '1 gads' };
// which list to download: real top-100 by 24h volume, otherwise top-100 by market cap
const fetchOrder = () => (state.order === 'volume_desc' && state.volPeriod === '1d' ? 'volume_desc' : 'market_cap_desc');
if (!PERIODS[state.period]) state.period = '1d';

const $ = (id) => document.getElementById(id);
const getJSON = (url) => window.net.getJSON(url);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const todayKey = () => new Date().toISOString().slice(0, 10);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/* ---------------- formatting ---------------- */
function fmtPrice(v, cur) {
  if (v == null || !isFinite(v)) return '—';
  const a = Math.abs(v);
  const opts = { style: 'currency', currency: cur.toUpperCase() };
  if (a >= 1) Object.assign(opts, { minimumFractionDigits: 2, maximumFractionDigits: a >= 100 ? 2 : 4 });
  else Object.assign(opts, { minimumSignificantDigits: 2, maximumSignificantDigits: 4 });
  return new Intl.NumberFormat('lv-LV', opts).format(v);
}
function fmtBig(v, cur) {
  if (v == null || !isFinite(v)) return '—';
  const sym = cur === 'eur' ? '€' : '$';
  const units = [[1e12, ' trilj.'], [1e9, ' mljrd.'], [1e6, ' milj.'], [1e3, ' tūkst.']];
  for (const [n, u] of units) if (Math.abs(v) >= n) return (v / n).toLocaleString('lv-LV', { maximumFractionDigits: 2 }) + u + ' ' + sym;
  return v.toLocaleString('lv-LV') + ' ' + sym;
}
function fmtPct(p) {
  if (p == null || !isFinite(p)) return '—';
  const s = Math.abs(p) >= 1000 ? Math.round(p).toLocaleString('lv-LV') : p.toLocaleString('lv-LV', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return (p > 0 ? '+' : '') + s + '%';
}
function fmtTime(t) {
  const d = new Date(t);
  const time = d.toLocaleTimeString('lv-LV', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
  return d.toDateString() === new Date().toDateString() ? time : d.toLocaleDateString('lv-LV') + ' ' + time;
}
function fmtAgo(t) {
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return 'pirms ' + s + ' s';
  const m = Math.floor(s / 60);
  if (m < 60) return 'pirms ' + m + ' min';
  return 'pirms ' + Math.floor(m / 60) + ' h';
}

/* ---------------- current prices (CoinGecko) ---------------- */
function priceOf(c, cur) {
  if (cur === 'eur') return isStock(c) ? c.current_price * usdEur() : state.eur[c.id]?.current_price ?? null;
  return c.current_price;
}

const isOffline = () => !navigator.onLine;
const OFFLINE_MSG = 'Nav interneta — rādu pēdējās saglabātās cenas. Kad internets būs, spied Atjaunot.';
let retryTimer = null;
async function refresh() {
  if (state.loading) return;
  if (isOffline()) { showBanner(OFFLINE_MSG); setStatus('err'); render(); return; }
  if (window.IS_WEB) { const all = window.settings.all(); if (Array.isArray(all.kp_pins)) state.pins = new Set(all.kp_pins); }
  state.loading = true;
  setStatus('busy');
  $('refreshBtn').classList.add('spin');
  clearTimeout(retryTimer);
  try {
    const qs = '&sparkline=false&price_change_percentage=1h,24h,7d,30d,1y';
    const order = fetchOrder();
    const base = `${CG}/coins/markets?order=${order}&per_page=100&page=1${qs}`;
    const [usd, eur] = await Promise.all([getJSON(base + '&vs_currency=usd'), getJSON(base + '&vs_currency=eur')]);
    const have = new Set(usd.map((c) => c.id));
    const missing = [...state.pins].filter((id) => !have.has(id) && !id.startsWith('stk-') && id !== ECX_ID);
    if (missing.length) {
      const q = `${CG}/coins/markets?ids=${missing.map(encodeURIComponent).join(',')}${qs}`;
      const [mu, me] = await Promise.all([getJSON(q + '&vs_currency=usd'), getJSON(q + '&vs_currency=eur')]);
      mu.forEach((c) => (c._extra = true));
      usd.push(...mu);
      eur.push(...me);
    }
    try { const x = await fetchEcx(usd, eur); if (x) { usd.push(x.usd); eur.push(x.eur); } } catch (e) { console.warn('ecx', e); }
    state.coins = usd;
    state.eur = Object.fromEntries(eur.map((c) => [c.id, c]));
    state.updatedAt = Date.now();
    recordSamples();
    saveCache();
    hideBanner();
    setStatus('ok');
  } catch (e) {
    console.error(e);
    showBanner(e.status === 429
      ? 'Cenu serveris uz brīdi ierobežoja pieprasījumus. Rādu pēdējos datus, pamēģini Atjaunot pēc brīža.'
      : 'Neizdevās ielādēt jaunās cenas (pārbaudi internetu). Rādu pēdējos datus.');
    setStatus('err');
    if (isOffline()) showBanner(OFFLINE_MSG);

  } finally {
    state.loading = false;
    $('refreshBtn').classList.remove('spin');
    render();
  }
  await refreshStocks();
  periodSideLoad();
}

// eCash (ECX), Paul Sztorc's Bitcoin fork (Oct 2026): not priced on CoinGecko, so take the wrapped ECX price on Solana from DexScreener
const ECX_ID = 'ecash-ecx';
const ECX_TOKEN = '6ombVv3YMs9qpx1QkycD9XW8HKSfv7vGrCFX3cxCYMVY';
const ECX_IMG = 'https://coin-images.coingecko.com/coins/images/102178573/large/ecash-logo-amber_%285%29_3_%281%29.png';
async function fetchEcx(usd, eur) {
  const j = await getJSON('https://api.dexscreener.com/tokens/v1/solana/' + ECX_TOKEN);
  const p = (Array.isArray(j) ? j : []).sort((x, y) => (y.liquidity?.usd || 0) - (x.liquidity?.usd || 0))[0];
  const price = p ? +p.priceUsd : 0;
  if (!price) return null;
  const btc = usd.find((c) => c.id === 'bitcoin'), btcE = eur.find((c) => c.id === 'bitcoin');
  const fx = btc && btcE ? btcE.current_price / btc.current_price : 0.86;
  const supply = btc?.circulating_supply || 2e7; // every BTC holder got 1 ECX per BTC
  const row = {
    id: ECX_ID, symbol: 'ecx', name: 'eCash (ECX)', image: ECX_IMG, _extra: true,
    current_price: price, market_cap: price * supply, total_volume: p.volume?.h24 ?? null, circulating_supply: supply,
    price_change_percentage_24h_in_currency: p.priceChange?.h24 ?? null, price_change_percentage_1h_in_currency: p.priceChange?.h1 ?? null,
    last_updated: new Date().toISOString(),
  };
  return { usd: row, eur: { ...row, current_price: price * fx, market_cap: row.market_cap * fx, total_volume: row.total_volume == null ? null : row.total_volume * fx } };
}

function periodSideLoad() {
  const p = PERIODS[state.period];
  if (state.period === '1m') loadMinute();
  if (p.days) loadHist(state.period);
  if (state.period === '1m' || state.period === '1h') loadStockIntra();
}

/* ---------------- Binance helpers ---------------- */
async function getBinancePrices(maxAge = 60000) {
  if (state.bnPrices && Date.now() - state.bnPricesAt < maxAge) return state.bnPrices;
  try {
    const arr = await getJSON(`${BN}/ticker/price`);
    state.bnPrices = Object.fromEntries(arr.map((t) => [t.symbol, +t.price]));
    state.bnPricesAt = Date.now();
  } catch (e) { console.warn('binance prices', e); if (!state.bnPrices) state.bnPrices = {}; }
  return state.bnPrices;
}
function bnSymbol(c, map) {
  const s = c.symbol.toUpperCase() + 'USDT';
  const bp = map[s];
  if (!bp || !c.current_price) return null;
  return Math.abs(bp / c.current_price - 1) < 0.08 ? s : null; // same coin check
}

/* ---------------- 1 minute ---------------- */
function recordSamples() {
  const now = Date.now();
  for (const c of state.coins) {
    const arr = state.samples[c.id] || (state.samples[c.id] = []);
    arr.push({ t: now, usd: c.current_price, eur: priceOf(c, 'eur') });
    while (arr.length && now - arr[0].t > 15 * 60000) arr.shift();
  }
}
function localMinute(c) {
  const arr = state.samples[c.id];
  if (!arr || arr.length < 2) return null;
  const now = Date.now();
  let best = null;
  for (const s of arr) { const age = now - s.t; if (age >= 45000 && age <= 180000) best = s; }
  if (!best || !best.usd) return null;
  return (c.current_price / best.usd - 1) * 100;
}
let minuteBusy = false;
async function loadMinute() {
  if (minuteBusy || !state.coins.length || isOffline()) return;
  minuteBusy = true;
  try {
    const map = await getBinancePrices(30000);
    const bySym = {};
    for (const c of state.coins) { const s = bnSymbol(c, map); if (s) (bySym[s] ||= []).push(c.id); }
    const syms = Object.keys(bySym);
    const out = {};
    for (let i = 0; i < syms.length; i += 100) {
      const chunk = syms.slice(i, i + 100);
      const res = await getJSON(`${BN}/ticker?symbols=${encodeURIComponent(JSON.stringify(chunk))}&windowSize=1m&type=MINI`);
      for (const t of res) {
        const pct = (+t.lastPrice / +t.openPrice - 1) * 100;
        for (const id of bySym[t.symbol] || []) out[id] = pct;
      }
    }
    state.minute = out;
    state.minuteAt = Date.now();
  } catch (e) { console.warn('minute', e); }
  finally { minuteBusy = false; if (state.period === '1m') render(); }
}

/* ---------------- 3 / 10 years ---------------- */
let krakenChain = Promise.resolve();
function krakenGet(url) {
  const p = krakenChain.then(() => getJSON(url));
  krakenChain = p.catch(() => {}).then(() => sleep(1100));
  return p;
}
const KR_NAMES = { BTC: 'XBT', DOGE: 'XDG' };

async function histBinance(c, target, map, short) {
  const s = bnSymbol(c, map);
  if (!s) return null;
  const k = await getJSON(`${BN}/klines?symbol=${s}&interval=${short ? '1h' : '1d'}&startTime=${Math.floor(target)}&limit=1`);
  if (!k.length) return null;
  const t = k[0][0];
  return { usd: +k[0][1], t, launch: t > target + (short ? 2 * 3600e3 : 3 * DAY), src: 'Binance' };
}
async function histKraken(c, target, short) {
  const sym = c.symbol.toUpperCase();
  const pair = (KR_NAMES[sym] || sym) + 'USD';
  if (!/^[A-Z0-9]+$/.test(pair)) return null;
  const r = await krakenGet(`${KR}/OHLC?pair=${pair}&interval=${short ? 60 : 21600}`);
  if (r.error && r.error.length) {
    if (r.error.some((e) => /Unknown asset pair|Invalid/.test(e))) return null;
    throw new Error(r.error.join(','));
  }
  const arr = Object.values(r.result || {}).find(Array.isArray);
  if (!arr || !arr.length) return null;
  const last = +arr[arr.length - 1][4];
  if (!c.current_price || Math.abs(last / c.current_price - 1) > 0.15) return null; // different coin with same ticker
  let idx = -1;
  for (let i = 0; i < arr.length; i++) if (arr[i][0] * 1000 <= target) idx = i;
  if (idx < 0) return { usd: +arr[0][1], t: arr[0][0] * 1000, launch: true, src: 'Kraken' };
  const cd = arr[idx];
  const t0 = cd[0] * 1000;
  const len = short ? 3600e3 : 15 * DAY;
  const useClose = target - t0 > len / 2;
  return { usd: +(useClose ? cd[4] : cd[1]), t: useClose ? t0 + len : t0, launch: false, src: 'Kraken' };
}
async function usdToEur(t) {
  const d = new Date(t).toISOString().slice(0, 10);
  if (state.fx[d]) return state.fx[d];
  const r = await getJSON(`${FX}/${d}?from=USD&to=EUR`);
  const rate = r?.rates?.EUR;
  if (!rate) throw new Error('fx');
  state.fx[d] = rate;
  LS.set('kp_fx_v1', state.fx);
  return rate;
}
// short periods (2-3 days) are re-read every hour, long ones once a day
const hourKey = () => new Date().toISOString().slice(0, 13);
const histStamp = (pc) => (PERIODS[pc].days < 30 ? hourKey() : todayKey());
function histGet(id, pc) {
  const h = state.hist[id + '|' + pc];
  return h && h.day === histStamp(pc) ? h : null;
}
async function fetchHist(c, pc, map) {
  const days = PERIODS[pc].days;
  const short = days < 30;
  const target = Date.now() - days * DAY;
  let best = null;
  const consider = (r) => {
    if (!r || !(r.usd > 0)) return;
    if (!best || (best.launch && !r.launch) || (best.launch && r.launch && r.t < best.t)) best = r;
  };
  if (days >= 3650) {
    consider(await histKraken(c, target));
    if (!best || best.launch) consider(await histBinance(c, target, map));
  } else {
    consider(await histBinance(c, target, map, short));
    if (!best || best.launch) consider(await histKraken(c, target, short));
  }
  const rec = best ? { ...best, eur: best.usd * (await usdToEur(best.t)) } : { none: true };
  rec.day = histStamp(pc);
  state.hist[c.id + '|' + pc] = rec;
}
let histRun = 0;
let saveHistTimer = null;
async function loadHist(pc) {
  if (isOffline()) return;
  const run = ++histRun;
  const map = await getBinancePrices(5 * 60000);
  const ordered = [...state.coins].sort((a, b) => (state.pins.has(b.id) - state.pins.has(a.id)));
  const todo = ordered.filter((c) => !histGet(c.id, pc) && !state.histBusy.has(c.id + '|' + pc));
  if (!todo.length) return render();
  let i = 0;
  const worker = async () => {
    while (i < todo.length && run === histRun && !isOffline()) {
      const c = todo[i++];
      const key = c.id + '|' + pc;
      state.histBusy.add(key);
      try { await fetchHist(c, pc, map); }
      catch (e) { console.warn('hist', c.id, e); }
      finally { state.histBusy.delete(key); }
      scheduleRender();
      clearTimeout(saveHistTimer);
      saveHistTimer = setTimeout(() => LS.set('kp_hist_v1', pruneHist()), 1000);
    }
  };
  await Promise.all([worker(), worker(), worker(), worker()]);
  render();
}
function pruneHist() {
  const d = todayKey(), h = hourKey();
  for (const k of Object.keys(state.hist)) { const v = state.hist[k].day; if (v !== d && v !== h) delete state.hist[k]; }
  return state.hist;
}

/* ---------------- volume 1 week / 1 year (CoinGecko history) ---------------- */
let volRunning = false;
async function loadVolumes() {
  if (volRunning || isOffline()) return;
  if (!state.coins.length) { setTimeout(loadVolumes, 5000); return; }
  if (window.IS_WEB && !IS_PC) return webVolumes(); // phone: the PC does the loading
  volRunning = true;
  try {
    for (;;) {
      if (isOffline()) break;
      const now = Date.now();
      const failed = (x) => state.vol[x.id].y == null && now - state.vol[x.id].at > 5 * 60000;
      const c = state.coins.find((x) => !state.vol[x.id]) ||
        state.coins.find((x) => failed(x)) ||
        state.coins.find((x) => now - state.vol[x.id].at > 20 * 3600e3);
      if (!c) break;
      try {
        const j = await getJSON(`${CG}/coins/${encodeURIComponent(c.id)}/market_chart?vs_currency=usd&days=365&interval=daily`);
        let v = (j.total_volumes || []).filter((x) => x[1] != null);
        // last point is the live 24h value; drop it so we only sum whole days
        if (v.length > 1 && v[v.length - 1][0] - v[v.length - 2][0] < 23 * 3600e3) v = v.slice(0, -1);
        const sum = (n) => v.slice(-n).reduce((s, x) => s + x[1], 0);
        state.vol[c.id] = { at: Date.now(), w: v.length ? sum(7) : null, y: v.length ? sum(365) : null, days: v.length };
      } catch (e) {
        if (isOffline()) break;
        if (e.status === 429) { await sleep(60000); continue; }
        if (e.status === 0 || e.status >= 500) { await sleep(15000); } // network hiccup: wait and try again
        state.vol[c.id] = { at: Date.now(), w: null, y: null };
      }
      LS.set('kp_vol_v1', state.vol);
      if (state.order === 'volume_desc' && state.volPeriod !== '1d') scheduleRender();
      await sleep(7000);
    }
  } finally {
    volRunning = false;
  }
}
function volOf(c, cur, per = state.volPeriod) {
  if (isStock(c)) {
    const v = per === '1d' ? c.total_volume : (state.stk[c.symbol] || {})[per === '1w' ? 'w' : 'y'];
    return v == null ? null : v * (cur === 'eur' ? usdEur() : 1);
  }
  if (per === '1d') return (cur === 'eur' ? state.eur[c.id]?.total_volume : c.total_volume) ?? null;
  const r = state.vol[c.id];
  const v = r ? (per === '1w' ? r.w : r.y) : null;
  if (v == null) return null;
  if (cur === 'eur') {
    const e = state.eur[c.id];
    return e && c.current_price ? v * (e.current_price / c.current_price) : null;
  }
  return v;
}
function sortCoins(arr) {
  const key = state.order === 'volume_desc' ? (c) => volOf(c, 'usd') : (c) => c.market_cap;
  return [...arr].sort((a, b) => {
    const x = key(a), y = key(b);
    if (x == null && y == null) return 0;
    if (x == null) return 1;
    if (y == null) return -1;
    return y - x;
  });
}

/* ---------------- stocks (Nasdaq list + Yahoo history, both free) ---------------- */
const NQ = 'https://api.nasdaq.com/api';
const YH = 'https://query1.finance.yahoo.com/v8/finance/chart';
state.stocksOn = !!LS.get('kp_stocks', false);
state.stocks = [];
state.stk = LS.get('kp_stk_v1', {});
state.stkIntra = {};
const isStock = (c) => !!(c && c._stock);
const allItems = () => [...state.coins, ...state.stocks];
const findItem = (id) => allItems().find((c) => c.id === id);
function shownItems() {
  const st = state.stocksOn ? state.stocks : state.stocks.filter((s) => state.pins.has(s.id));
  return [...state.coins, ...st];
}
function usdEur() {
  const b = state.coins.find((c) => c.id === 'bitcoin') || state.coins[0];
  const e = b && state.eur[b.id];
  return b && e && b.current_price ? e.current_price / b.current_price : 0.92;
}
function srcOf(c, cur) {
  if (cur !== 'eur') return c;
  if (!isStock(c)) return state.eur[c.id] || {};
  const r = usdEur();
  return { ...c, current_price: c.current_price * r, market_cap: c.market_cap * r, total_volume: c.total_volume == null ? null : c.total_volume * r };
}
const cleanName = (n) => String(n).replace(/\s+(Common Stock|Ordinary Shares|American Depositary|Class [A-C]\b|Capital Stock|New York Registry|Depositary Shares|Registered Shares).*$/i, '').replace(/\s+/g, ' ').trim();
async function fetchStocks() {
  const j = await getJSON(`${NQ}/screener/stocks?tableonly=true&limit=140&offset=0&sortColumn=marketCap&sortOrder=desc`);
  const rows = j?.data?.table?.rows || j?.data?.rows || [];
  const seen = new Set(), out = [];
  const now = new Date().toISOString();
  for (const r of rows) {
    const mc = +String(r.marketCap).replace(/[^0-9.]/g, '');
    const price = +String(r.lastsale).replace(/[^0-9.]/g, '');
    const name = cleanName(r.name);
    if (!mc || !price || seen.has(name)) continue;
    seen.add(name);
    const sym = String(r.symbol).trim();
    const pct = parseFloat(String(r.pctchange));
    out.push({
      id: 'stk-' + sym.replace(/[^A-Za-z0-9]/g, '_'), _stock: true, symbol: sym, ysym: sym.replace(/\//g, '-'), name,
      image: `https://financialmodelingprep.com/image-stock/${encodeURIComponent(sym)}.png`,
      current_price: price, market_cap: mc, price_change_percentage_24h_in_currency: isFinite(pct) ? pct : null, last_updated: now,
    });
    if (out.length >= 100) break;
  }
  if (!out.length) throw new Error('no stocks');
  return out;
}
function applyStocks(list) {
  for (const s of list) {
    const h = state.stk[s.symbol];
    if (h) { s.total_volume = h.v1 ?? null; if (h.time) s.last_updated = new Date(h.time).toISOString(); }
  }
  state.stocks = list;
}
function saveCache() {
  LS.set('kp_cache_v1', { coins: state.coins, eur: state.eur, updatedAt: state.updatedAt, order: fetchOrder(), stocks: state.stocks });
}
async function refreshStocks() {
  const need = state.stocksOn || [...state.pins].some((id) => id.startsWith('stk-'));
  if (!need || isOffline()) return;
  try { applyStocks(await fetchStocks()); saveCache(); } catch (e) { console.warn('stocks', e); }
  render();
  loadStockHist();
  if (state.period === '1m' || state.period === '1h') loadStockIntra();
}
function yhSeries(j) {
  const r = j?.chart?.result?.[0];
  if (!r) return null;
  const q = r.indicators?.quote?.[0] || {};
  const pts = [];
  (r.timestamp || []).forEach((t, i) => { if (q.close?.[i] != null) pts.push([t * 1000, q.close[i], q.volume?.[i] || 0]); });
  return { meta: r.meta || {}, pts };
}
const lastAtOrBefore = (pts, t) => { let b = null; for (const p of pts) if (p[0] <= t) b = p; return b; };
async function fetchStockHist(s) {
  const y = encodeURIComponent(s.ysym);
  const [d, m] = await Promise.all([getJSON(`${YH}/${y}?range=1y&interval=1d`), getJSON(`${YH}/${y}?range=10y&interval=1mo`).catch(() => null)]);
  const D = yhSeries(d), M = yhSeries(m);
  if (!D || !D.pts.length) throw new Error('no data');
  const first = (D.meta.firstTradeDate || 0) * 1000;
  const now = Date.now(), refs = {};
  for (const [pc, days] of [['1w', 7], ['2d', 2], ['3d', 3], ['1mo', 30], ['1y', 365], ['3y', 3 * 365.25], ['10y', 10 * 365.25]]) {
    const pts = days <= 365 ? D.pts : (M ? M.pts : []);
    const target = now - days * DAY;
    let p = lastAtOrBefore(pts, target);
    const launch = first > target;
    if (!p && pts.length) p = pts[0];
    if (p) refs[pc] = { usd: p[1], t: launch ? first : p[0], launch };
  }
  const vols = D.pts.map((p) => p[1] * p[2]);
  const sum = (n) => vols.slice(-n).reduce((a, b) => a + b, 0);
  state.stk[s.symbol] = { day: todayKey(), refs, w: sum(5), y: sum(vols.length), v1: vols[vols.length - 1], time: (D.meta.regularMarketTime || 0) * 1000 };
  s.total_volume = state.stk[s.symbol].v1;
  if (D.meta.regularMarketTime) s.last_updated = new Date(D.meta.regularMarketTime * 1000).toISOString();
}
let stkRunning = false, stkSaveTimer = null;
async function loadStockHist() {
  if (stkRunning || isOffline() || !state.stocks.length) return;
  stkRunning = true;
  try {
    const todo = state.stocks.filter((s) => !state.stk[s.symbol] || state.stk[s.symbol].day !== todayKey());
    let i = 0;
    const worker = async () => {
      while (i < todo.length && !isOffline()) {
        const s = todo[i++];
        try { await fetchStockHist(s); } catch (e) { console.warn('stock hist', s.symbol, e); }
        scheduleRender();
        clearTimeout(stkSaveTimer);
        stkSaveTimer = setTimeout(() => { LS.set('kp_stk_v1', state.stk); saveCache(); }, 1000);
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  } finally { stkRunning = false; render(); }
}
let intraRunning = false;
async function loadStockIntra() {
  if (intraRunning || isOffline() || !state.stocks.length) return;
  intraRunning = true;
  try {
    const todo = state.stocks.filter((s) => !state.stkIntra[s.symbol] || Date.now() - state.stkIntra[s.symbol].at > 10 * 60000);
    let i = 0;
    const worker = async () => {
      while (i < todo.length && !isOffline()) {
        const s = todo[i++];
        try {
          const S = yhSeries(await getJSON(`${YH}/${encodeURIComponent(s.ysym)}?range=1d&interval=1m`));
          if (S && S.pts.length > 1) {
            const last = S.pts[S.pts.length - 1], prev = S.pts[S.pts.length - 2];
            const h = lastAtOrBefore(S.pts, last[0] - 3600e3) || S.pts[0];
            state.stkIntra[s.symbol] = { at: Date.now(), t: last[0], m: (last[1] / prev[1] - 1) * 100, h: (last[1] / h[1] - 1) * 100 };
          }
        } catch (e) { console.warn('stock intra', s.symbol, e); }
        scheduleRender();
      }
    };
    await Promise.all([worker(), worker(), worker(), worker()]);
  } finally { intraRunning = false; render(); }
}
function stockChange(c, pc) {
  if (pc === '1d') return { pct: c.price_change_percentage_24h_in_currency };
  if (pc === '1m' || pc === '1h') {
    const x = state.stkIntra[c.symbol];
    if (!x) return { pct: null, pending: true, note: 'ielādē…' };
    return { pct: pc === '1m' ? x.m : x.h, note: Date.now() - x.t > 15 * 60000 ? 'birža slēgta' : null };
  }
  const h = state.stk[c.symbol];
  if (!h) return { pct: null, pending: true, note: 'ielādē…' };
  const r = h.refs[pc];
  if (!r || !r.usd) return { pct: null, note: 'nav vēstures' };
  return { pct: (c.current_price / r.usd - 1) * 100, note: r.launch ? 'kopš ' + new Date(r.t).toLocaleDateString('lv-LV', { month: '2-digit', year: 'numeric' }) : null };
}
const volMissing = (c) => (isStock(c) ? !state.stk[c.symbol] : !state.vol[c.id] || state.vol[c.id].y == null);

/* ---------------- change per period ---------------- */
// returns { pct, note, pending }
function changeOf(c, pc = state.period) {
  const p = PERIODS[pc];
  const cur = state.cur;
  if (isStock(c)) return stockChange(c, pc);
  if (p.key) {
    const src = cur === 'eur' ? state.eur[c.id] : c;
    return { pct: src ? src[p.key] : null };
  }
  if (pc === '1m') {
    if (state.minute[c.id] != null) return { pct: state.minute[c.id] };
    const loc = localMinute(c);
    if (loc != null) return { pct: loc };
    return { pct: null, note: 'gaida 1 min', pending: true };
  }
  const h = histGet(c.id, pc);
  if (!h) return { pct: null, pending: true, note: 'ielādē…' };
  if (h.none) return { pct: null, note: 'nav vēstures' };
  const then = cur === 'eur' ? h.eur : h.usd;
  const now = priceOf(c, cur);
  if (!then || !now) return { pct: null };
  return { pct: (now / then - 1) * 100, note: h.launch ? 'kopš ' + new Date(h.t).toLocaleDateString('lv-LV', { month: '2-digit', year: 'numeric' }) : null };
}

/* ---------------- render ---------------- */
let renderQueued = false;
function scheduleRender() {
  if (renderQueued) return;
  renderQueued = true;
  setTimeout(() => { renderQueued = false; render(); }, 250);
}

function visibleCoins() {
  const q = state.query.trim().toLowerCase();
  return sortCoins(shownItems()).filter((c) => !q || c.name.toLowerCase().includes(q) || c.symbol.toLowerCase().includes(q));
}

function render() {
  const p = PERIODS[state.period];
  const cur = state.cur;
  document.querySelectorAll('#currency button').forEach((b) => b.classList.toggle('active', b.dataset.cur === cur));
  document.querySelectorAll('#periods button').forEach((b) => b.classList.toggle('active', b.dataset.p === state.period));
  const isVol = state.order === 'volume_desc';
  document.querySelectorAll('#sort [data-s]').forEach((b) => b.classList.toggle('active', b.dataset.s === state.order));
  document.querySelectorAll('#sort [data-v]').forEach((b) => b.classList.toggle('active', isVol && b.dataset.v === state.volPeriod));
  $('sort').classList.toggle('is-vol', isVol);
  $('volHead').textContent = isVol ? 'Apgrozījums ' + VOL_LABEL[state.volPeriod] : 'Apgrozījums 24h';
  $('chgHead').textContent = p.label;
  $('ovTitle').textContent = 'Peļņa / zaudējumi: ' + p.label;

  const list = visibleCoins();
  const pos = new Map(sortCoins(shownItems().filter((c) => !c._extra && (!isStock(c) || state.stocksOn))).map((c, i) => [c.id, i + 1]));
  state.posMap = pos;
  const usePos = isVol || state.stocksOn;
  $('stocksBtn').classList.toggle('active', state.stocksOn);
  const ch = new Map(list.map((c) => [c.id, changeOf(c)]));

  // scale bars by 90th percentile so one huge mover does not flatten the rest
  const abs = list.map((c) => Math.abs(ch.get(c.id).pct)).filter((v) => isFinite(v)).sort((a, b) => a - b);
  const scale = Math.max(abs.length ? abs[Math.floor(abs.length * 0.9)] || abs[abs.length - 1] : 1, 0.05);

  // overview
  const top = list.filter((c) => !c._extra);
  let up = 0, down = 0, sum = 0, n = 0;
  const cols = top.map((c) => {
    const { pct } = ch.get(c.id);
    if (pct == null || !isFinite(pct)) return `<div class="ov-col" data-id="${esc(c.id)}"></div>`;
    pct > 0 ? up++ : pct < 0 && down++;
    sum += pct; n++;
    const h = Math.min(1, Math.abs(pct) / scale) * 50;
    return `<div class="ov-col${state.pins.has(c.id) ? ' pinned' : ''}" data-id="${esc(c.id)}"><div class="b ${pct >= 0 ? 'up' : 'down'}" style="height:${Math.max(h, 0.8)}%"></div></div>`;
  });
  $('ovChart').innerHTML = cols.join('');
  $('ovStats').innerHTML = n
    ? `<span>Pieaug: <b class="up">${up}</b></span><span>Krīt: <b class="down">${down}</b></span><span>Vidēji: <b class="${sum >= 0 ? 'up' : 'down'}">${fmtPct(sum / n)}</b></span>`
    : '';
  let note = '';
  if (state.period === '1m') note = '1 minūtes izmaiņas no Binance tiešsaistē (atjaunojas, kad spied Atjaunot). Monētām, kuru nav Binance, aprēķina pēc cenas pirms ~1 min.';
  if (p.days) {
    const tc = top.filter((c) => !isStock(c));
    const done = tc.filter((c) => histGet(c.id, state.period)).length;
    note = (done < tc.length ? `Ielādē vēstures cenas: ${done} / ${tc.length}… ` : '') +
      (p.days >= 365 ? `Monētām, kas ir jaunākas par ${p.label}, rāda izmaiņas kopš to parādīšanās biržā (atzīmēts “kopš …”).` : '');
  }
  if (isVol && state.volPeriod !== '1d') {
    const done = top.filter((c) => !volMissing(c)).length;
    if (done < top.length) note = `Ielādē apgrozījuma vēsturi (${VOL_LABEL[state.volPeriod]}): ${done} / ${top.length}… pārējās monētas parādīsies sarakstā, kad būs ielādētas. ` + note;
  }
  $('ovNote').textContent = note;

  // table
  const row = (c) => {
    const { pct, note, pending } = ch.get(c.id);
    const price = priceOf(c, cur);
    const src = srcOf(c, cur);
    const has = pct != null && isFinite(pct);
    const cls = !has ? 'na' : pct >= 0 ? 'up' : 'down';
    const w = has ? Math.min(1, Math.abs(pct) / scale) * 50 : 0;
    const bar = has
      ? `<div class="fill ${pct >= 0 ? 'up' : 'down'}" style="width:${Math.max(w, 0.6)}%"></div>`
      : pending ? '<div class="loading"></div>' : '';
    const lu = c.last_updated ? Date.parse(c.last_updated) : null;
    const pinned = state.pins.has(c.id);
    return `<div class="row${pinned ? ' pinned' : ''}" id="row-${esc(c.id)}">
      <div class="c-pin"><button class="pin${pinned ? ' on' : ''}" data-pin="${esc(c.id)}" title="${pinned ? 'Atspraust' : 'Piespraust augšā'}">${pinned ? '★' : '☆'}</button></div>
      <div class="c-rank">${usePos ? (pos.get(c.id) ?? '—') : (c.market_cap_rank ?? '—')}</div>
      <div class="c-name coin"><img src="${esc(c.image)}" alt="" loading="lazy"><div style="min-width:0"><div class="nm">${esc(c.name)}</div><div class="sym">${esc(c.symbol)}${isStock(c) ? ' <span class="tag">akcija</span>' : ''}</div></div></div>
      <div class="c-price">${fmtPrice(price, cur)}<small class="m-big">${isVol ? 'apgr. ' + fmtBig(volOf(c, cur, state.volPeriod), cur) : 'vērt. ' + fmtBig(src.market_cap, cur)}</small></div>
      <div class="c-chg"><span class="chg ${cls}">${has ? fmtPct(pct) : '—'}${note ? `<small>${esc(note)}</small>` : ''}</span></div>
      <div class="c-bar"><div class="bar">${bar}</div></div>
      <div class="c-mcap${isVol ? '' : ' sorted'}">${fmtBig(src.market_cap, cur)}</div>
      <div class="c-vol${isVol ? ' sorted' : ''}">${isVol && state.volPeriod !== '1d' && volMissing(c) ? '<span class="chg na">ielādē…</span>' : fmtBig(volOf(c, cur, isVol ? state.volPeriod : '1d'), cur)}</div>
      <div class="c-time${lu && Date.now() - lu < 5 * 60000 ? ' fresh' : ''}" title="${lu ? esc(new Date(lu).toLocaleString('lv-LV')) : ''}">${lu ? fmtTime(lu) : '—'}</div>
    </div>`;
  };

  const pinnedList = list.filter((c) => state.pins.has(c.id));
  const rest = list.filter((c) => !state.pins.has(c.id) && !c._extra);
  let html = '';
  if (pinnedList.length) html += `<div class="section-title">★ Piespraustie (${pinnedList.length})</div>` + pinnedList.map(row).join('');
  if (rest.length) html += `<div class="section-title all">${state.stocksOn ? 'Kripto top 100 + akciju top 100, kopā pēc ' + (!isVol ? 'tirgus vērtības' : 'apgrozījuma: ' + VOL_LABEL[state.volPeriod]) : !isVol ? 'Top 100 pēc tirgus vērtības' : state.volPeriod === '1d' ? 'Top 100 pēc apgrozījuma (1 diena)' : 'Top 100 (pēc tirgus vērtības), sakārtoti pēc apgrozījuma: ' + VOL_LABEL[state.volPeriod]}</div>` + rest.map(row).join('');
  if (!html) html = `<div class="empty">${state.coins.length ? 'Nekas netika atrasts.' : 'Ielādē cenas…'}</div>`;
  $('list').innerHTML = html;
  updateClock();
  if (state.detailId) renderDetail();
}

function updateClock() {
  $('updatedTime').textContent = state.updatedAt ? `${fmtTime(state.updatedAt)} · ${fmtAgo(state.updatedAt)}` : 'ielādē…';
}
function setStatus(s) { $('statusDot').className = 'dot ' + s; }
function showBanner(t) { $('banner').textContent = t; $('banner').classList.remove('hidden'); }
function hideBanner() { $('banner').classList.add('hidden'); }

/* ---------------- events ---------------- */
$('currency').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.cur = b.dataset.cur; LS.set('kp_cur', state.cur); render();
});
$('periods').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  state.period = b.dataset.p; LS.set('kp_period', state.period);
  render(); periodSideLoad();
});
$('sort').addEventListener('click', (e) => {
  const b = e.target.closest('button'); if (!b) return;
  const before = fetchOrder();
  if (b.dataset.v) { state.volPeriod = b.dataset.v; state.order = 'volume_desc'; }
  else state.order = b.dataset.s;
  LS.set('kp_order', state.order); LS.set('kp_volp', state.volPeriod);
  render();
  if (fetchOrder() !== before) refresh();
  if (state.order === 'volume_desc' && state.volPeriod !== '1d') loadVolumes();
});
$('stocksBtn').addEventListener('click', () => {
  state.stocksOn = !state.stocksOn;
  LS.set('kp_stocks', state.stocksOn);
  render();
  if (state.stocksOn) refreshStocks();
});
$('search').addEventListener('input', (e) => { state.query = e.target.value; render(); });
$('refreshBtn').addEventListener('click', () => refresh());
document.addEventListener('keydown', (e) => { if (e.key === 'F5') { e.preventDefault(); refresh(); } });
$('list').addEventListener('click', (e) => {
  const b = e.target.closest('[data-pin]');
  if (!b) { const row = e.target.closest('.row'); if (row) openDetail(row.id.slice(4)); return; }
  const id = b.dataset.pin;
  state.pins.has(id) ? state.pins.delete(id) : state.pins.add(id);
  LS.set('kp_pins', [...state.pins]);
  render();
});
const tip = $('tooltip');
$('ovChart').addEventListener('mousemove', (e) => {
  const col = e.target.closest('.ov-col'); if (!col) { tip.classList.add('hidden'); return; }
  const c = findItem(col.dataset.id); if (!c) return;
  const { pct } = changeOf(c);
  tip.innerHTML = `<b>${esc(c.name)}</b> &nbsp;<span class="chg ${pct >= 0 ? 'up' : 'down'}">${fmtPct(pct)}</span> &nbsp;${fmtPrice(priceOf(c, state.cur), state.cur)}`;
  tip.style.left = Math.min(e.clientX + 14, innerWidth - 260) + 'px';
  tip.style.top = e.clientY + 14 + 'px';
  tip.classList.remove('hidden');
});
$('ovChart').addEventListener('mouseleave', () => tip.classList.add('hidden'));
$('ovChart').addEventListener('click', (e) => {
  const col = e.target.closest('.ov-col'); if (!col) return;
  const r = document.getElementById('row-' + col.dataset.id);
  if (r) { r.scrollIntoView({ behavior: 'smooth', block: 'center' }); r.animate([{ background: '#f59e0b33' }, { background: 'transparent' }], { duration: 1400 }); }
});

/* ---------------- start ---------------- */
const cached = LS.get('kp_cache_v1', null);
if (cached && cached.order === fetchOrder()) {
  state.coins = cached.coins; state.eur = cached.eur; state.updatedAt = cached.updatedAt;
}
if (cached && Array.isArray(cached.stocks)) state.stocks = cached.stocks;
render();
refresh();
// PC: keep turnover history filled in the background (free, slow pace); phone reads it from the PC
setTimeout(loadVolumes, 3000);
setInterval(loadVolumes, 15 * 60000);
// prices update when the app opens, when you press Atjaunot, and by itself once a day
setInterval(refresh, 24 * 3600e3);
setInterval(updateClock, 1000);

/* stars changed on the phone -> show them on the PC right away */
if (window.settings.onChange) window.settings.onChange((k, v) => {
  SETTINGS[k] = v;
  if (k === 'kp_pins') { state.pins = new Set(v); render(); }
});

/* phone button (PC only) */
if (window.settings.phoneInfo) {
  $('phoneBtn').classList.remove('hidden');
  $('phoneBtn').addEventListener('click', async () => {
    const info = await window.settings.phoneInfo();
    $('phoneUrl').textContent = info.url;
    $('phoneQr').src = info.qr || '';
    $('phoneWarn').classList.toggle('hidden', info.running);
    $('phoneModal').classList.remove('hidden');
  });
  $('phoneModal').addEventListener('click', (e) => { if (e.target.id === 'phoneModal' || e.target.closest('.close')) $('phoneModal').classList.add('hidden'); });
}
window.addEventListener('offline', () => { clearTimeout(retryTimer); showBanner(OFFLINE_MSG); setStatus('err'); });
window.addEventListener('online', () => { hideBanner(); });

/* phone: pick up turnover history that the PC has loaded */
let webVolTimer = null;
function webVolumes() {
  clearTimeout(webVolTimer);
  try {
    const d = window.settings.data();
    if (d && d.kp_vol_v1) { state.vol = d.kp_vol_v1; render(); }
  } catch {}
  const missing = state.coins.some((c) => !state.vol[c.id] || state.vol[c.id].y == null);
  if (missing && state.order === 'volume_desc' && state.volPeriod !== '1d') webVolTimer = setTimeout(webVolumes, 20000);
}
