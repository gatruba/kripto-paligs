'use strict';
/* ---------------- single coin preview (uses state/helpers from app.js) ---------------- */
const CHART_RANGES = { '1': '1 diena', '7': '1 nedēļa', '30': '1 mēnesis', '365': '1 gads', '1825': '5 gadi', '3650': '10 gadi', 'max': 'Max' };
state.detailId = null;
state.chartDays = '7';
const chartCache = {};

function openDetail(id) {
  if (!findItem(id)) return;
  if (!state.detailId) history.pushState({ detail: id }, '');
  else history.replaceState({ detail: id }, '');
  state.detailId = id;
  if (!document.body.classList.contains('detail-open') && !state.newsOpen) {
    savedScroll = window.scrollY;
    Object.assign(document.body.style, { position: 'fixed', top: -savedScroll + 'px', left: '0', right: '0' });
  }
  $('detail').classList.remove('hidden');
  document.body.classList.add('detail-open');
  renderDetail();
  $('detail').scrollTop = 0;
}
function closeDetail() {
  state.detailId = null;
  $('detail').classList.add('hidden');
  document.body.classList.remove('detail-open');
  if (!state.newsOpen) {
    Object.assign(document.body.style, { position: '', top: '', left: '', right: '' });
    window.scrollTo(0, savedScroll);
  }
}
let savedScroll = 0;
let touching = false, renderPending = false;
$('detail').addEventListener('touchstart', () => { touching = true; }, { passive: true });
$('detail').addEventListener('touchend', () => { touching = false; if (renderPending) { renderPending = false; setTimeout(renderDetail, 300); } }, { passive: true });
window.addEventListener('popstate', () => { if (state.detailId) closeDetail(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.detailId) history.back(); });


// price points in USD: stocks from Yahoo; crypto from Binance / Kraken (fast, long history), CoinGecko last
const YH_RANGE = { '1': 'range=1d&interval=5m', '7': 'range=5d&interval=30m', '30': 'range=1mo&interval=60m', '365': 'range=1y&interval=1d', '1825': 'range=5y&interval=1wk', '3650': 'range=10y&interval=1wk', 'max': 'range=max&interval=1mo' };
async function chartPoints(c, days) {
  if (isStock(c)) {
    const S = yhSeries(await getJSON(`${YH}/${encodeURIComponent(c.ysym)}?${YH_RANGE[days]}`));
    return S ? S.pts.map((p) => [p[0], p[1]]) : [];
  }
  const long = days === '1825' || days === '3650' || days === 'max';
  const since = days === 'max' ? 0 : Date.now() - +days * DAY;
  const binance = async () => {
    const s = bnSymbol(c, await getBinancePrices(5 * 60000));
    if (!s) return null;
    const iv = { '1': '15m', '7': '1h', '30': '4h', '365': '1d' }[days] || '1w';
    const k = await getJSON(`${BN}/klines?symbol=${s}&interval=${iv}&limit=1000${days === 'max' ? '' : '&startTime=' + Math.floor(since)}`);
    return k.map((x) => [x[0], +x[4]]);
  };
  const kraken = async () => {
    const sym = c.symbol.toUpperCase();
    const pair = (KR_NAMES[sym] || sym) + 'USD';
    if (!/^[A-Z0-9]+$/.test(pair)) return null;
    const r = await krakenGet(`${KR}/OHLC?pair=${pair}&interval=${{ '1': 15, '7': 60, '30': 240, '365': 1440 }[days] || 10080}`);
    if (r.error && r.error.length) return null;
    const arr = Object.values(r.result || {}).find(Array.isArray);
    if (!arr || !arr.length || !c.current_price || Math.abs(arr[arr.length - 1][4] / c.current_price - 1) > 0.15) return null;
    return arr.map((x) => [x[0] * 1000, +x[4]]).filter((p) => p[0] >= since);
  };
  const gecko = async (d) => {
    const j = await getJSON(`${CG}/coins/${encodeURIComponent(c.id)}/market_chart?vs_currency=usd&days=${d}`);
    return (j.prices || []).filter((p) => p[1] != null);
  };
  const ok = (p) => p && p.length > 1;
  const tryIt = async (f) => { try { const p = await f(); return ok(p) ? p : null; } catch (e) { console.warn('chart', e); return null; } };
  if (!long) return (await tryIt(binance)) || (await tryIt(kraken)) || (await gecko(days));
  // long ranges: take whichever source goes further back
  let best = await tryIt(kraken);
  if (!best || days === 'max' || best[0][0] > since + 60 * DAY) {
    const b = await tryIt(binance);
    if (b && (!best || b[0][0] < best[0][0])) best = b;
  }
  return best || (await gecko(365)); // CoinGecko free gives only the last year
}
async function loadChart(c, cur, days) {
  const key = `${c.id}|${cur}|${days}`;
  chartCache[key] = { busy: true, at: Date.now() };
  try {
    let pts = await chartPoints(c, days);
    if (cur === 'eur') { const r = priceOf(c, 'eur') / c.current_price || usdEur(); pts = pts.map((p) => [p[0], p[1] * r]); }
    chartCache[key] = pts.length > 1 ? { at: Date.now(), data: pts } : { at: Date.now(), err: 'Šim periodam nav datu.' };
  } catch (e) {
    chartCache[key] = { at: Date.now(), err: e.status === 429 ? 'Cenu serveris uz brīdi aizņemts — pamēģini pēc minūtes.' : 'Neizdevās ielādēt grafiku.' };
  }
  if (state.detailId === c.id) renderDetail();
}

function chartSvg(points, cur) {
  const W = 1000, H = 320, P = 6;
  const ys = points.map((p) => p[1]);
  const min = Math.min(...ys), max = Math.max(...ys);
  const t0 = points[0][0], t1 = points[points.length - 1][0];
  const x = (t) => ((t - t0) / (t1 - t0 || 1)) * W;
  const y = (v) => P + (1 - (v - min) / (max - min || 1)) * (H - 2 * P);
  const up = ys[ys.length - 1] >= ys[0];
  const col = up ? '#22c55e' : '#f97316';
  const line = points.map((p, i) => (i ? 'L' : 'M') + x(p[0]).toFixed(1) + ' ' + y(p[1]).toFixed(1)).join(' ');
  const base = y(ys[0]).toFixed(1);
  return `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" class="chart-svg">
    <defs><linearGradient id="cgrad" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${col}" stop-opacity=".35"/><stop offset="1" stop-color="${col}" stop-opacity="0"/></linearGradient></defs>
    <line x1="0" x2="${W}" y1="${base}" y2="${base}" stroke="#475569" stroke-dasharray="6 6" stroke-width="1" vector-effect="non-scaling-stroke"/>
    <path d="${line} L ${W} ${H} L 0 ${H} Z" fill="url(#cgrad)"/>
    <path d="${line}" fill="none" stroke="${col}" stroke-width="2.5" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
  </svg>
  <div class="chart-lbl top">${fmtPrice(max, cur)}</div>
  <div class="chart-lbl bottom">${fmtPrice(min, cur)}</div>
  <div class="chart-cursor hidden"><div class="chart-dot" style="background:${col}"></div></div>
  <div class="chart-tip hidden"></div>`;
}

function renderDetail() {
  const c = findItem(state.detailId);
  if (!c) { closeDetail(); return; }
  if (touching) { renderPending = true; return; } // don't redraw under the finger
  const keepScroll = $('detail').scrollTop;
  const cur = state.cur;
  const src = srcOf(c, cur) || {};
  const price = priceOf(c, cur);
  const d1 = src.price_change_percentage_24h_in_currency;
  const pinned = state.pins.has(c.id);
  const ch = chartCache[`${c.id}|${cur}|${state.chartDays}`];
  const stale = !ch || (!ch.busy && Date.now() - ch.at > (ch.err ? 60000 : 5 * 60000));
  if (stale && !isOffline()) loadChart(c, cur, state.chartDays);

  let chartHtml, rangeInfo = '';
  if (ch && ch.data && ch.data.length > 1) {
    chartHtml = chartSvg(ch.data, cur);
    const a = ch.data[0][1], b = ch.data[ch.data.length - 1][1];
    const pct = (b / a - 1) * 100;
    const t0 = ch.data[0][0];
    const short = state.chartDays !== 'max' && t0 > Date.now() - +state.chartDays * DAY + 60 * DAY;
    const lbl = state.chartDays === 'max' || short ? 'kopš ' + new Date(t0).toLocaleDateString('lv-LV') : CHART_RANGES[state.chartDays];
    rangeInfo = `<span class="chg ${pct >= 0 ? 'up' : 'down'}">${fmtPct(pct)}</span> <span class="muted">${pct >= 0 ? 'peļņa' : 'zaudējumi'} (${lbl})</span>`;
  } else if (ch && ch.err) {
    chartHtml = `<div class="chart-msg">${esc(ch.err)} <button class="retry" data-retry>Mēģināt vēlreiz</button></div>`;
  } else {
    chartHtml = '<div class="chart-msg"><div class="bar"><div class="loading"></div></div>Ielādē grafiku…</div>';
  }

  const chips = Object.keys(PERIODS).map((pc) => {
    const { pct, note } = changeOf(c, pc);
    const has = pct != null && isFinite(pct);
    return `<div class="chip"><div class="chip-l">${PERIODS[pc].label}</div><div class="chg ${!has ? 'na' : pct >= 0 ? 'up' : 'down'}">${has ? fmtPct(pct) : '—'}</div>${note && has ? `<div class="chip-n">${esc(note)}</div>` : ''}</div>`;
  }).join('');

  const sym = esc(c.symbol.toUpperCase());
  const num = (v) => (v == null ? '—' : Number(v).toLocaleString('lv-LV', { maximumFractionDigits: 0 }));
  const date = (s) => (s ? new Date(s).toLocaleDateString('lv-LV') : '');
  const rank = (state.stocksOn || isStock(c) ? state.posMap?.get(c.id) : null) ?? c.market_cap_rank ?? '—';
  const stats = isStock(c) ? [
    ['Vieta sarakstā', '#' + rank],
    ['Tirgus vērtība', fmtBig(src.market_cap, cur)],
    ['Apgrozījums (pēdējā diena)', fmtBig(volOf(c, cur, '1d'), cur)],
    ['Apgrozījums 1 nedēļa', fmtBig(volOf(c, cur, '1w'), cur)],
    ['Apgrozījums 1 gads', fmtBig(volOf(c, cur, '1y'), cur)],
    ['Biržas simbols', sym],
    ['Cena atjaunota', c.last_updated ? fmtTime(Date.parse(c.last_updated)) : '—'],
  ].map(([k, v]) => `<div class="stat"><div class="stat-k">${k}</div><div class="stat-v">${v}</div></div>`).join('') : [
    ['Vieta top sarakstā', '#' + (c.market_cap_rank ?? '—')],
    ['Tirgus vērtība', fmtBig(src.market_cap, cur)],
    ['Apgrozījums 24h', fmtBig(src.total_volume, cur)],
    ['24h augstākā cena', fmtPrice(src.high_24h, cur)],
    ['24h zemākā cena', fmtPrice(src.low_24h, cur)],
    ['Visu laiku augstākā', `${fmtPrice(src.ath, cur)}<small>${date(src.ath_date)} · tagad ${fmtPct(src.ath_change_percentage)} no tās</small>`],
    ['Visu laiku zemākā', `${fmtPrice(src.atl, cur)}<small>${date(src.atl_date)}</small>`],
    ['Apgrozībā', num(c.circulating_supply) + ' ' + sym],
    ['Maksimālais daudzums', c.max_supply ? num(c.max_supply) + ' ' + sym : 'nav ierobežots'],
    ['Cena atjaunota', c.last_updated ? fmtTime(Date.parse(c.last_updated)) : '—'],
  ].map(([k, v]) => `<div class="stat"><div class="stat-k">${k}</div><div class="stat-v">${v}</div></div>`).join('');

  $('detail').innerHTML = `
    <div class="d-wrap">
      <div class="d-top"><button class="back" data-back>← Atpakaļ</button><span class="d-top-name">${esc(c.name)}</span></div>
      <div class="d-head">
        <img src="${esc(c.image)}" alt="">
        <div class="d-name"><div class="d-title">${esc(c.name)} <span class="d-sym">${esc(c.symbol)}</span></div><div class="d-rank">#${rank} ${isStock(c) ? 'akcija' : 'top sarakstā'}</div></div>
        <button class="pin big${pinned ? ' on' : ''}" data-dpin title="${pinned ? 'Atspraust' : 'Piespraust augšā'}">${pinned ? '★' : '☆'}</button>
      </div>
      <div class="d-price">${fmtPrice(price, cur)} <span class="chg ${d1 >= 0 ? 'up' : 'down'}">${fmtPct(d1)}</span><span class="muted"> 24h</span></div>
      <div class="d-card">
        <div class="d-card-head">
          <div class="ranges">${Object.entries(CHART_RANGES).map(([d, l]) => `<button data-range="${d}" class="${d === state.chartDays ? 'active' : ''}">${l}</button>`).join('')}</div>
          <div class="range-info">${rangeInfo}</div>
        </div>
        <div class="chart" id="chart">${chartHtml}</div>
      </div>
      <div class="d-sub">Peļņa / zaudējumi pa periodiem</div>
      <div class="chips">${chips}</div>
      <div class="d-sub">Informācija</div>
      <div class="stats">${stats}</div>
    </div>`;
  $('detail').scrollTop = keepScroll;
  attachChartHover(ch && ch.data, cur);
}

function attachChartHover(points, cur) {
  const el = $('chart');
  if (!el || !points || points.length < 2) return;
  const cursor = el.querySelector('.chart-cursor'), tipEl = el.querySelector('.chart-tip'), dot = el.querySelector('.chart-dot');
  const ys = points.map((p) => p[1]);
  const min = Math.min(...ys), max = Math.max(...ys);
  const move = (clientX) => {
    const r = el.getBoundingClientRect();
    const f = Math.min(1, Math.max(0, (clientX - r.left) / r.width));
    const p = points[Math.round(f * (points.length - 1))];
    const yf = 6 / 320 + (1 - (p[1] - min) / (max - min || 1)) * (1 - 12 / 320);
    cursor.style.left = f * 100 + '%';
    dot.style.top = yf * 100 + '%';
    const d = new Date(p[0]);
    const tm = d.toLocaleTimeString('lv-LV', { hour: '2-digit', minute: '2-digit' });
    tipEl.innerHTML = `<b>${fmtPrice(p[1], cur)}</b><br>${state.chartDays === '1' ? tm : d.toLocaleDateString('lv-LV') + (state.chartDays === '7' || state.chartDays === '30' ? ' ' + tm : '')}`;
    tipEl.style.left = Math.min(Math.max(f * r.width, 60), r.width - 60) + 'px';
    cursor.classList.remove('hidden'); tipEl.classList.remove('hidden');
  };
  const hide = () => { cursor.classList.add('hidden'); tipEl.classList.add('hidden'); };
  el.addEventListener('mousemove', (e) => move(e.clientX));
  el.addEventListener('mouseleave', hide);
  el.addEventListener('touchstart', (e) => move(e.touches[0].clientX), { passive: true });
  el.addEventListener('touchmove', (e) => move(e.touches[0].clientX), { passive: true });
  el.addEventListener('touchend', hide);
}

$('detail').addEventListener('click', (e) => {
  if (e.target.closest('[data-back]')) { history.back(); return; }
  const r = e.target.closest('[data-range]');
  if (r) { state.chartDays = r.dataset.range; renderDetail(); return; }
  if (e.target.closest('[data-retry]')) { delete chartCache[`${state.detailId}|${state.cur}|${state.chartDays}`]; renderDetail(); return; }
  if (e.target.closest('[data-dpin]')) {
    const id = state.detailId;
    state.pins.has(id) ? state.pins.delete(id) : state.pins.add(id);
    LS.set('kp_pins', [...state.pins]);
    render();
  }
});
