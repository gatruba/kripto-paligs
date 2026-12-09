// JEV (TypeSafe AI) signals + VIRTUAL (paper) trading. No real money is ever moved here.
const path = require('path');
const fs = require('fs');

const JEV_URL = 'https://api.typesafe.ai/v1/systemone';
const START_EUR = 10000;
const FEE = 0.001; // 0.1% like a normal exchange

module.exports = function setupJev({ DIR, loadData, loadSettings, fetchText }) {
  const keyFile = path.join(DIR, 'jev-key.json');
  const paperFile = path.join(DIR, 'paper.json');
  const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
  const writeJson = (f, v) => { fs.writeFileSync(f + '.tmp', JSON.stringify(v, null, 1)); fs.renameSync(f + '.tmp', f); };
  const getKey = () => readJson(keyFile, {}).key || process.env.TYPESAFE_API_KEY || '';

  const fresh = () => ({ start: START_EUR, cash: START_EUR, pos: {}, trades: [], signals: {}, auto: false, every: 30, risk: 0.1, lastRun: 0, lastError: '' });
  let paper = Object.assign(fresh(), readJson(paperFile, {}));
  const savePaper = () => { try { writeJson(paperFile, paper); } catch (e) { console.warn('paper save', e.message); } };

  /* ---------- prices ---------- */
  function coins() {
    const c = loadData().kp_cache_v1 || {};
    return { list: c.coins || [], eur: c.eur || {} };
  }
  function usdEur() {
    const { list, eur } = coins();
    const b = list.find((x) => x.id === 'bitcoin');
    return b && eur.bitcoin && b.current_price ? eur.bitcoin.current_price / b.current_price : 0.92;
  }
  async function getJ(url) {
    const r = await fetchText(url);
    if (!r.ok) { const e = new Error('HTTP ' + r.status); e.status = r.status; throw e; }
    return JSON.parse(r.text);
  }
  // live price in EUR + recent history from Binance (free); falls back to the saved CoinGecko price
  async function market(coin) {
    const sym = coin.symbol.toUpperCase() + 'USDT';
    let hourly = [], daily = [], usd = coin.current_price;
    try {
      const [h, d] = await Promise.all([
        getJ(`https://api.binance.com/api/v3/klines?symbol=${sym}&interval=1h&limit=48`),
        getJ(`https://api.binance.com/api/v3/klines?symbol=${sym}&interval=1d&limit=30`),
      ]);
      const last = +h[h.length - 1][4];
      if (coin.current_price && Math.abs(last / coin.current_price - 1) < 0.08) { // same coin check
        hourly = h.map((k) => +(+k[4]).toPrecision(6));
        daily = d.map((k) => +(+k[4]).toPrecision(6));
        usd = last;
      }
    } catch {}
    return { usd, eur: usd * usdEur(), hourly, daily };
  }

  /* ---------- ask JEV ---------- */
  async function askJev(coin) {
    const key = getKey();
    if (!key) throw new Error('Nav JEV atslēgas');
    const m = await market(coin);
    const news = ((loadData().kp_news_v1 || {}).items || []).filter((x) => (x.ids || []).includes(coin.id)).slice(0, 8).map((x) => x.title);
    const held = paper.pos[coin.id];
    const state = {
      asset: coin.name, symbol: coin.symbol.toUpperCase(), price_usd: m.usd,
      market_cap_rank: coin.market_cap_rank,
      change_pct: {
        '1h': coin.price_change_percentage_1h_in_currency, '24h': coin.price_change_percentage_24h_in_currency,
        '7d': coin.price_change_percentage_7d_in_currency, '30d': coin.price_change_percentage_30d_in_currency,
      },
      volume_24h_usd: coin.total_volume,
      hourly_closes_last_48h_usd: m.hourly,
      daily_closes_last_30d_usd: m.daily,
      recent_headlines: news,
      we_hold_position: !!held,
      our_avg_entry_usd: held ? held.avgUsd : null,
    };
    const body = {
      model: 'jev-latest',
      state,
      questions: {
        action: {
          type: 'choice',
          instructions: 'You manage a small crypto spot account (no leverage, no shorting). Based on this data, what should be done with this asset over the next 24 hours?',
          criteria: { buy: 'Clear upside edge: open or add to a long position', hold: 'No clear edge, or keep the current position', sell: 'Downside risk dominates: close the position' },
        },
        up24: { type: 'noul', instructions: 'Will the price be higher 24 hours from now than it is now?' },
      },
    };
    const res = await fetch(JEV_URL, { method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' }, body: JSON.stringify(body) });
    const text = await res.text();
    if (!res.ok) {
      const msg = res.status === 401 ? 'JEV atslēga nav derīga' : res.status === 429 ? 'JEV limits — pamēģini vēlāk' : 'JEV kļūda ' + res.status;
      const e = new Error(msg); e.detail = text.slice(0, 300); throw e;
    }
    const j = JSON.parse(text);
    const a = (j.answers || {}).action || {};
    const u = (j.answers || {}).up24 || {};
    const sig = {
      at: Date.now(), action: a.choice || 'hold', confidence: a.confidence ?? null, probs: a.probabilities || {},
      up24: u.noul ?? u.probability ?? null, priceEur: m.eur, priceUsd: m.usd, model: j.model, tokens: j.usage,
    };
    paper.signals[coin.id] = sig;
    return { sig, m };
  }

  /* ---------- virtual trades ---------- */
  function trade(coin, side, eurAmount, priceEur, priceUsd, why) {
    const p = paper.pos[coin.id];
    if (side === 'buy') {
      const eur = Math.min(eurAmount, paper.cash);
      if (eur < 1) return null;
      const qty = (eur * (1 - FEE)) / priceEur;
      paper.cash -= eur;
      const np = p || { qty: 0, costEur: 0, avgUsd: 0, name: coin.name, symbol: coin.symbol, image: coin.image };
      np.avgUsd = (np.avgUsd * np.qty + priceUsd * qty) / (np.qty + qty);
      np.qty += qty; np.costEur += eur;
      paper.pos[coin.id] = np;
      return record({ side, id: coin.id, symbol: coin.symbol, qty, priceEur, eur, why });
    }
    if (!p || p.qty <= 0) return null;
    const share = Math.min(1, eurAmount / (p.qty * priceEur) || 1);
    const qty = p.qty * share;
    const eur = qty * priceEur * (1 - FEE);
    const pl = eur - p.costEur * share;
    paper.cash += eur;
    p.qty -= qty; p.costEur -= p.costEur * share;
    if (p.qty * priceEur < 0.5) delete paper.pos[coin.id];
    return record({ side, id: coin.id, symbol: coin.symbol, qty, priceEur, eur, pl, why });
  }
  function record(t) {
    t.at = Date.now();
    paper.trades.unshift(t);
    paper.trades = paper.trades.slice(0, 300);
    return t;
  }
  function decide(coin, sig) {
    const conf = sig.confidence ?? 0, up = sig.up24 ?? 0.5;
    if (sig.action === 'buy' && conf >= 0.6 && up >= 0.6) {
      const total = valueEur();
      const cap = total * 0.25; // never more than 25% in one coin
      const have = (paper.pos[coin.id]?.qty || 0) * sig.priceEur;
      const amount = Math.min(paper.cash * paper.risk, cap - have);
      if (amount >= 5) return trade(coin, 'buy', amount, sig.priceEur, sig.priceUsd, `JEV: pirkt (${Math.round(conf * 100)}%, ↑24h ${Math.round(up * 100)}%)`);
    }
    if (paper.pos[coin.id] && ((sig.action === 'sell' && conf >= 0.55) || up <= 0.35)) {
      return trade(coin, 'sell', Infinity, sig.priceEur, sig.priceUsd, `JEV: pārdot (${Math.round(conf * 100)}%, ↑24h ${Math.round(up * 100)}%)`);
    }
    return null;
  }
  function valueEur() {
    const { list } = coins();
    let v = paper.cash;
    const r = usdEur();
    for (const [id, p] of Object.entries(paper.pos)) {
      const c = list.find((x) => x.id === id);
      const last = paper.signals[id]?.priceEur;
      v += p.qty * (c ? c.current_price * r : last || 0);
    }
    return v;
  }

  /* ---------- automatic virtual trading (pinned coins) ---------- */
  let running = false;
  async function autoRun(force) {
    if (running || !getKey() || (!paper.auto && !force)) return;
    running = true;
    try {
      const pins = new Set((loadSettings().kp_pins || []).filter((id) => !id.startsWith('stk-')));
      for (const id of Object.keys(paper.pos)) pins.add(id); // always watch what we hold
      const { list } = coins();
      for (const id of [...pins].slice(0, 20)) {
        const c = list.find((x) => x.id === id);
        if (!c) continue;
        try { const { sig } = await askJev(c); decide(c, sig); paper.lastError = ''; }
        catch (e) { paper.lastError = e.message; if (/atslēga/.test(e.message)) break; }
        await new Promise((r) => setTimeout(r, 400));
      }
      paper.lastRun = Date.now();
      savePaper();
    } finally { running = false; }
  }
  setInterval(() => { if (paper.auto && Date.now() - paper.lastRun >= paper.every * 60000) autoRun(); }, 60000);

  function status() {
    const { list } = coins();
    const r = usdEur();
    const positions = Object.entries(paper.pos).map(([id, p]) => {
      const c = list.find((x) => x.id === id);
      const priceEur = c ? c.current_price * r : paper.signals[id]?.priceEur || 0;
      return { id, name: p.name, symbol: p.symbol, image: p.image, qty: p.qty, costEur: p.costEur, priceEur, valueEur: p.qty * priceEur };
    });
    return {
      hasKey: !!getKey(), auto: paper.auto, every: paper.every, risk: paper.risk, start: paper.start, cash: paper.cash,
      value: valueEur(), positions, trades: paper.trades.slice(0, 100), signals: paper.signals, lastRun: paper.lastRun,
      lastError: paper.lastError, running,
    };
  }

  /* ---------- HTTP ---------- */
  return async function handle(u, req, send, readBody) {
    if (!u.pathname.startsWith('/api/jev')) return false;
    const json = (o, code = 200) => send(code, 'application/json', JSON.stringify(o));
    if (u.pathname === '/api/jev/status') return json(status()), true;
    if (req.method !== 'POST') return json({ error: 'POST' }, 405), true;
    const b = await readBody(req, 100000);
    if (u.pathname === '/api/jev/config') {
      if (typeof b.key === 'string') { const k = b.key.trim(); if (k) writeJson(keyFile, { key: k }); else try { fs.unlinkSync(keyFile); } catch {} }
      if (typeof b.auto === 'boolean') paper.auto = b.auto;
      if ([15, 30, 60, 240].includes(b.every)) paper.every = b.every;
      if ([0.05, 0.1, 0.2].includes(b.risk)) paper.risk = b.risk;
      if (b.reset) { const keep = { auto: paper.auto, every: paper.every, risk: paper.risk }; paper = Object.assign(fresh(), keep); }
      savePaper();
      if (b.auto === true) autoRun(true);
      return json(status()), true;
    }
    if (u.pathname === '/api/jev/run') { autoRun(true); return json({ ok: true }), true; }
    const coin = coins().list.find((x) => x.id === b.id);
    if (!coin) return json({ error: 'Monēta nav atrasta' }, 404), true;
    if (u.pathname === '/api/jev/signal') {
      try { const { sig } = await askJev(coin); savePaper(); return json({ ok: true, sig }), true; }
      catch (e) { return json({ ok: false, error: e.message }, 200), true; }
    }
    if (u.pathname === '/api/jev/trade') {
      const m = await market(coin);
      const t = trade(coin, b.side === 'sell' ? 'sell' : 'buy', b.side === 'sell' ? (b.eur || Infinity) : +b.eur || 0, m.eur, m.usd, 'Pats (virtuāli)');
      savePaper();
      return json({ ok: !!t, trade: t, status: status() }), true;
    }
    return json({ error: 'not found' }, 404), true;
  };
};
