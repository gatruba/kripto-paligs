'use strict';
/* ---------------- news dashboard: top-100 crypto + top-100 stocks (free sources) ---------------- */
const GN = 'https://news.google.com/rss/search';
const TR = 'https://translate.googleapis.com/translate_a/single';
const CRYPTO_FEEDS = [
  ['https://cointelegraph.com/rss', 'Cointelegraph'],
  ['https://decrypt.co/feed', 'Decrypt'],
  ['https://www.coindesk.com/arc/outboundfeeds/rss/', 'CoinDesk'],
];
// what counts as "important" (things you must not miss)
const IMPORTANT = [
  ['Vadības maiņa', /\b(CEO|CFO|COO|chief executive|chairman|founder)\b.*\b(resign|resigns|resigned|steps? down|stepping down|stepped down|ousted|fired|leaves?|leaving|left|departs?|departure|exit|retire|retires|replaced|returns?|reinstated|back as)\b|\b(resign|resigns|steps? down|ousted|fired|departs?|retires?|returns?|reinstated)\b.*\b(CEO|CFO|chief executive|chairman|founder)\b|\bnew CEO\b|\bnames? .{0,40}\bCEO\b|\bappoints?\b.*\b(CEO|CFO)\b/i],
  ['Uzlauzums / zādzība', /\b(hack|hacked|hacker|exploit|exploited|breach|stolen|drained|heist|phishing attack)\b/i],
  ['Bankrots', /\b(bankrupt|bankruptcy|chapter 11|insolven\w*|liquidat\w+|collapse[sd]?|default(s|ed)?)\b/i],
  ['Tiesa / regulators', /\b(SEC|DOJ|FTC|CFTC|lawsuit|sues|sued|charged|charges|indict\w*|fraud|probe|investigation|subpoena|antitrust|fined|penalty|ban|banned|sanction\w*|settle[sd]?|settlement|arrest\w*)\b/i],
  ['Pārņemšana / apvienošana', /\b(acquire[sd]?|acquisition|merger|merge|buyout|takeover|to buy .{0,30}\bfor \$|deal to buy|bid for)\b/i],
  ['Atlaišanas', /\b(layoffs?|job cuts|cuts? \d[\d,]* jobs|cutting jobs|restructuring)\b/i],
  ['Izņemšana no biržas', /\b(delist\w*|trading halt\w*|halted|suspend\w*)\b/i],
  ['ETF', /\bETFs?\b.*\b(approv\w*|reject\w*|launch\w*|filing|files)\b|\b(approv\w*|reject\w*)\b.*\bETFs?\b/i],
  ['Akciju sadale', /\bstock split\b/i],
  ['Rezultāti / prognoze', /\b(earnings|quarterly results|revenue|guidance|profit warning|forecast cut|beats? estimates|misses? estimates)\b/i],
  ['Likumi / regulējums', /\b(regulat\w+|legislation|law|laws|bills? (passes|passed|signed)|senate|congress|parliament|MiCA|executive order|crypto tax\w*|tax (law|bill|rules?)|ban on|legaliz\w+)\b/i],
  ['Procentu likmes / inflācija', /\b(Fed|Federal Reserve|FOMC|ECB|central bank|interest rates?|rate (cut|hike)s?|inflation|CPI|recession|jobs report|unemployment|Powell|Lagarde|treasury yields?|bond yields?)\b/i],
  ['Karš / konflikts', /\b(war|wars|invasion|invade[sd]?|missiles?|airstrikes?|military|troops|ceasefire|conflict|NATO|nuclear|terror\w*|drone attacks?)\b/i],
  ['Nafta / enerģija', /\b(oil|crude|OPEC\+?|Brent|WTI|natural gas|energy (prices?|crisis)|fuel prices?|electricity prices?)\b/i],
  ['Pandēmija / katastrofa', /\b(pandemic|covid|coronavirus|outbreak|virus|lockdowns?|earthquake|hurricane|typhoon|tsunami|floods?|flooding|wildfires?|disaster|blackout|heatwave|drought)\b/i],
  ['Tarifi / sankcijas', /\b(tariffs?|trade war|export (bans?|controls?)|sanctions?|embargo)\b/i],
  ['Liela cenas kustība', /\b(plunge[sd]?|plummet\w*|crash(es|ed)?|soar(s|ed)?|skyrocket\w*|record high|all-time high|tumble[sd]?|surge[sd]?|\d{2,}% (drop|fall|jump|gain))\b/i],
];
// technology that will change crypto (quantum, cryptography, zero-knowledge, protocol upgrades, AI agents)
const TECH_RE = /\b(quantum|post-quantum|qubits?|zero-knowledge|zk-?(snarks?|starks?|proofs?|rollups?)|cryptograph\w*|BIP-?\d+|EIP-?\d+|hard fork|soft fork|protocol upgrade|layer[- ]?2|rollups?|AI agents?|privacy tech\w*)\b/i;
const TECH_Q = [
  '("quantum computing" OR "quantum computer") (bitcoin OR crypto OR encryption OR cryptography) when:7d',
  '("post-quantum" OR "quantum-resistant" OR "quantum-safe") when:7d',
  '(quantum computer breakthrough OR qubits) when:7d',
  '("zero-knowledge" OR "zk proof" OR zkSNARK OR "ZK rollup") when:7d',
  '(Zcash OR Monero OR "privacy coin" OR "private transactions") technology when:7d',
  '(bitcoin OR ethereum) (upgrade OR BIP OR EIP OR "hard fork" OR "soft fork") when:7d',
  '(cryptography research OR cryptographers OR "new cryptography") when:7d',
  '("AI agent" OR "AI agents") (crypto OR blockchain OR wallet OR stablecoin) when:7d',
];
// where builders and researchers post first (all of it counts as tech; Hacker News only on-topic)
const TECH_FEEDS = [
  ['https://delvingbitcoin.org/latest.rss', 'Delving Bitcoin (Bitcoin izstrādātāji)'],
  ['https://ethresear.ch/latest.rss', 'Ethereum Research'],
  ['https://eprint.iacr.org/rss/rss.xml', 'IACR ePrint (kriptogrāfijas pētījumi)'],
  ['https://forum.zcashcommunity.com/latest.rss', 'Zcash forums'],
  ['https://hackaday.com/blog/feed/', 'Hackaday'],
  ['https://hnrss.org/frontpage', 'Hacker News', /\b(bitcoin|crypto\w*|blockchain|ethereum|quantum|cryptograph\w*|zero-knowledge|privacy|encrypt\w*|mesh|LoRa|Meshtastic|decentrali\w+|peer-to-peer|p2p|satoshi)\b/i],
];
const WORLD = new Set(['Likumi / regulējums', 'Procentu likmes / inflācija', 'Karš / konflikts', 'Nafta / enerģija', 'Pandēmija / katastrofa', 'Tarifi / sankcijas']);
const MUST_KNOW = new Set(['Karš / konflikts', 'Pandēmija / katastrofa', 'Likumi / regulējums', 'Procentu likmes / inflācija', 'Tarifi / sankcijas', 'Vadības maiņa', 'Uzlauzums / zādzība', 'Bankrots', 'Tiesa / regulators', 'Pārņemšana / apvienošana', 'Izņemšana no biržas', 'Atlaišanas']);
const SYM_STOP = new Set(['ONE', 'SUN', 'ARE', 'FOR', 'THE', 'NEW', 'NOW', 'ALL', 'TOP', 'CAN', 'WAS', 'HAS', 'BIG', 'KEY', 'MAY', 'GAS', 'AND', 'NOT', 'OUT', 'WIN', 'USD', 'CEO', 'ETF', 'SEC', 'AI', 'IT', 'ON', 'IN', 'AT', 'BY', 'OR', 'GO', 'UP', 'TON', 'FUN', 'POL', 'FET', 'S', 'GT', 'LEO', 'APE', 'JUP', 'OM', 'HT', 'MOVE', 'BEAM', 'GRT', 'IP', 'MA', 'V', 'T', 'C', 'F', 'GE', 'MS', 'GS', 'PM', 'BA', 'BX', 'COST', 'NOW', 'LOW', 'HD', 'ARM', 'CAT', 'DE', 'ET', 'KO', 'UNP', 'PG', 'MO', 'SO', 'RY', 'TD', 'SHOP', 'UBER', 'NU', 'SPOT', 'APP', 'ANET']);

state.news = LS.get('kp_news_v1', null) || { items: [], at: 0 };
state.newsTab = 'imp';
state.newsQuery = '';
state.newsLang = LS.get('kp_newslang', 'lv');
state.newsOpen = false;
let newsBusy = false;
const newsSeen = () => +LS.get('kp_news_seen', 0) || 0;

const getText = (url) => window.net.getText(url);
const normTitle = (t) => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 90);

function classify(title) {
  const cats = IMPORTANT.filter(([, re]) => re.test(title)).map(([n]) => n);
  return { cats, imp: cats.some((c) => MUST_KNOW.has(c)) };
}

// which coins / stocks a headline is about
function assetIndex() {
  const out = [];
  for (const c of state.coins) out.push({ id: c.id, name: c.name, sym: c.symbol.toUpperCase(), kind: 'crypto' });
  for (const s of state.stocks) out.push({ id: s.id, name: s.name.replace(/,? (Inc\.?|Corporation|Corp\.?|Company|Co\.|Ltd\.?|Limited|plc|PLC|N\.V\.|S\.A\.|SE|AG|Holdings?|Group|Incorporated)\b.*$/i, '').trim(), sym: s.symbol.toUpperCase(), kind: 'stock' });
  return out;
}
function tagAssets(title, idx) {
  const ids = [];
  const low = ' ' + title.toLowerCase() + ' ';
  for (const a of idx) {
    const n = a.name.toLowerCase();
    const byName = n.length >= 3 && new RegExp('[^a-z0-9]' + n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '(\'s)?[^a-z0-9]').test(low);
    const bySym = a.sym.length >= 2 && !SYM_STOP.has(a.sym) && new RegExp('(^|[^A-Za-z0-9$])\\$?' + a.sym.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '([^A-Za-z0-9]|$)').test(title);
    if (byName || bySym) ids.push(a.id);
  }
  return ids;
}

function parseRss(xml, source) {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  return [...doc.querySelectorAll('item')].map((it) => {
    const g = (sel) => it.querySelector(sel)?.textContent?.trim() || '';
    let title = g('title');
    let src = source || g('source') || '';
    if (!source && / - [^-]+$/.test(title)) { src = title.replace(/^.* - /, ''); title = title.replace(/ - [^-]+$/, ''); }
    const media = it.getElementsByTagName('media:content')[0] || it.getElementsByTagName('media:thumbnail')[0] || it.querySelector('enclosure');
    return { title, link: g('link'), src, t: Date.parse(g('pubDate')) || Date.now(), img: media ? media.getAttribute('url') || '' : '' };
  }).filter((x) => x.title && x.link);
}

async function newsCrypto() {
  const out = [];
  await Promise.all(CRYPTO_FEEDS.map(async ([url, name]) => {
    try { for (const x of parseRss(await getText(url), name)) out.push({ ...x, kind: 'crypto' }); } catch (e) { console.warn('news feed', name, e); }
  }));
  return out;
}
async function newsGoogle(q, kind) {
  try {
    const xml = await getText(`${GN}?q=${encodeURIComponent(q)}&hl=en-US&gl=US&ceid=US:en`);
    return parseRss(xml).map((x) => ({ ...x, kind }));
  } catch (e) { console.warn('news google', q, e); return []; }
}
async function newsYahoo(q, kind, forId) {
  const j = await getJSON(`https://query1.finance.yahoo.com/v1/finance/search?q=${encodeURIComponent(q)}&quotesCount=0&newsCount=8`);
  return (j.news || []).map((n) => ({
    title: n.title, link: n.link, src: n.publisher || 'Yahoo', t: (n.providerPublishTime || 0) * 1000, kind,
    img: n.thumbnail?.resolutions?.find((r) => r.width <= 200)?.url || '', forId, tickers: n.relatedTickers || [],
  }));
}

async function translateMissing(items) {
  if (state.newsLang !== 'lv') return;
  const todo = items.filter((x) => !x.lv).slice(0, 300);
  let i = 0;
  while (i < todo.length) {
    const batch = [];
    let len = 0;
    while (i < todo.length && len + todo[i].title.length < 1500 && batch.length < 25) { batch.push(todo[i]); len += todo[i].title.length + 1; i++; }
    if (!batch.length) { i++; continue; }
    try {
      const j = await getJSON(`${TR}?client=gtx&sl=auto&tl=lv&dt=t&q=${encodeURIComponent(batch.map((b) => b.title.replace(/\n/g, ' ')).join('\n'))}`);
      const lines = (j[0] || []).map((s) => s[0]).join('').split('\n').map((s) => s.trim());
      if (lines.length === batch.length) batch.forEach((b, k) => { b.lv = lines[k]; });
      else if (batch.length === 1) batch[0].lv = lines.join(' ');
    } catch (e) { console.warn('translate', e); break; }
    if (state.newsOpen) scheduleNewsRender();
  }
}

async function loadNews(force) {
  if (newsBusy || isOffline()) return;
  if (!force && Date.now() - state.news.at < 15 * 60000) return;
  newsBusy = true;
  renderNews();
  try {
    if (!state.stocks.length) { try { applyStocks(await fetchStocks()); saveCache(); } catch (e) { console.warn('stocks for news', e); } }
    const idx = assetIndex();
    const raw = [];
    const jobs = [
      async () => raw.push(...(await newsCrypto())),
      async () => raw.push(...(await newsGoogle('cryptocurrency when:2d', 'crypto'))),
      async () => raw.push(...(await newsGoogle('stock market when:1d', 'stock'))),
      async () => raw.push(...(await newsGoogle('(CEO OR founder) (resigns OR "steps down" OR ousted OR fired OR returns OR reinstated) when:3d', 'stock'))),
      async () => raw.push(...(await newsGoogle('crypto (hack OR exploit OR SEC OR lawsuit OR bankruptcy) when:3d', 'crypto'))),
      // world events and laws that move markets
      ...[
        '(war OR invasion OR missile OR ceasefire OR military) markets when:2d',
        '("oil prices" OR OPEC OR crude OR "energy crisis") when:2d',
        '("Federal Reserve" OR "interest rates" OR inflation OR ECB OR recession) when:2d',
        '(pandemic OR outbreak OR earthquake OR hurricane OR disaster OR heatwave) markets when:3d',
        '(crypto regulation OR "crypto bill" OR "crypto law" OR MiCA OR "stablecoin bill" OR "SEC crypto") when:3d',
        '(tariffs OR sanctions OR "trade war" OR "export controls") markets when:2d',
        '(stock market OR Wall Street) new law OR regulation when:3d',
      ].map((q) => async () => raw.push(...(await newsGoogle(q, 'world')))),
      ...TECH_FEEDS.map(([url, name, only]) => async () => raw.push(...parseRss(await getText(url), name).filter((x) => !only || only.test(x.title)).slice(0, 30).map((x) => ({ ...x, kind: 'tech' })))),
      ...TECH_Q.map((q) => async () => raw.push(...(await newsGoogle(q, 'tech')))),
    ];
    // every stock in the top 100 + every pinned coin
    for (const s of state.stocks.slice(0, 100)) jobs.push(async () => raw.push(...(await newsYahoo(s.symbol, 'stock', s.id))));
    for (const id of state.pins) {
      const c = state.coins.find((x) => x.id === id);
      if (c) jobs.push(async () => raw.push(...(await newsYahoo(c.symbol.toUpperCase() + '-USD', 'crypto', c.id))));
      const it = findItem(id);
      if (it) jobs.push(async () => raw.push(...(await newsGoogle(`"${it.name.replace(/,? (Inc\.?|Corporation|Corp\.?)$/i, '')}" when:3d`, isStock(it) ? 'stock' : 'crypto')).map((x) => ({ ...x, forId: it.id }))));
    }
    let k = 0;
    const worker = async () => { while (k < jobs.length && !isOffline()) { const f = jobs[k++]; try { await f(); } catch (e) { console.warn('news job', e); } } };
    await Promise.all([worker(), worker(), worker(), worker(), worker()]);

    const old = new Map(state.news.items.map((x) => [normTitle(x.title), x]));
    const cutoff = Date.now() - 14 * DAY;
    for (const x of raw) {
      if (!x.title || !(x.t > cutoff)) continue;
      const key = normTitle(x.title);
      const ids = new Set(tagAssets(x.title, idx));
      if (x.forId) ids.add(x.forId);
      for (const tk of x.tickers || []) { const s = state.stocks.find((q) => q.symbol === tk); if (s) ids.add(s.id); }
      const prev = old.get(key);
      if (prev) { prev.ids = [...new Set([...(prev.ids || []), ...ids])]; if (!prev.img && x.img) prev.img = x.img; if (x.kind === 'tech') prev.tech = true; continue; }
      const { cats, imp } = classify(x.title);
      const kinds = new Set([...ids].map((id) => (id.startsWith('stk-') ? 'stock' : 'crypto')));
      old.set(key, { id: key, title: x.title, link: x.link, src: x.src, t: Math.min(x.t, Date.now()), img: x.img || '', ids: [...ids], cats, imp, tech: x.kind === 'tech' || TECH_RE.test(x.title), kind: kinds.size === 1 ? [...kinds][0] : x.kind });
    }
    const fresh = [...old.values()].filter((x) => x.t > cutoff).sort((a, b) => b.t - a.t);
    const techItems = fresh.filter((x) => x.tech).slice(0, 300);
    const items = [...new Set([...fresh.filter((x) => !x.tech).slice(0, 800), ...techItems])].sort((a, b) => b.t - a.t);
    state.news = { items, at: Date.now() };
    LS.set('kp_news_v1', state.news);
    renderNews();
    await translateMissing(items);
    LS.set('kp_news_v1', state.news);
  } finally {
    newsBusy = false;
    renderNews();
    updateNewsBadge();
  }
}

/* ---------------- view ---------------- */
const NEWS_TABS = [['imp', '⚠ Svarīgās'], ['pins', '★ Manas'], ['world', '🌍 Pasaule un likumi'], ['tech', '🔬 Tehnoloģijas'], ['all', 'Visas'], ['crypto', 'Kripto'], ['stock', 'Akcijas'], ['research', '📊 Pētījums']];
function newsFiltered() {
  const q = state.newsQuery.trim().toLowerCase();
  return state.news.items.filter((x) => {
    if (state.newsTab === 'imp' && !x.imp) return false;
    if (state.newsTab === 'world' && !(x.kind === 'world' || (x.cats || []).some((c) => WORLD.has(c)))) return false;
    if (state.newsTab === 'pins' && !(x.ids || []).some((id) => state.pins.has(id))) return false;
    if (state.newsTab === 'tech' && !x.tech) return false;
    if ((state.newsTab === 'crypto' || state.newsTab === 'stock') && x.kind !== state.newsTab) return false;
    if (q) {
      const names = (x.ids || []).map((id) => { const a = findItem(id); return a ? a.name + ' ' + a.symbol : ''; }).join(' ');
      if (!(x.title + ' ' + (x.lv || '') + ' ' + x.src + ' ' + names).toLowerCase().includes(q)) return false;
    }
    return true;
  });
}
function dayLabel(t) {
  const d = new Date(t), now = new Date();
  const y = new Date(now); y.setDate(now.getDate() - 1);
  if (d.toDateString() === now.toDateString()) return 'Šodien';
  if (d.toDateString() === y.toDateString()) return 'Vakar';
  return d.toLocaleDateString('lv-LV', { weekday: 'long', day: 'numeric', month: 'long' });
}
function agoShort(t) {
  const m = Math.max(0, Math.round((Date.now() - t) / 60000));
  if (m < 60) return m + ' min';
  if (m < 48 * 60) return Math.round(m / 60) + ' h';
  return Math.round(m / 1440) + ' d';
}
let newsRenderQueued = false;
function scheduleNewsRender() { if (newsRenderQueued) return; newsRenderQueued = true; setTimeout(() => { newsRenderQueued = false; renderNews(); }, 400); }

function renderNews() {
  const el = $('news');
  if (!state.newsOpen) return;
  const keep = el.scrollTop;
  const list = newsFiltered();
  const seen = newsSeen();
  const counts = Object.fromEntries(NEWS_TABS.map(([k]) => [k, 0]));
  for (const x of state.news.items) {
    counts.all++;
    if (x.imp) counts.imp++;
    if (x.kind === 'world' || (x.cats || []).some((c) => WORLD.has(c))) counts.world++;
    if ((x.ids || []).some((id) => state.pins.has(id))) counts.pins++;
    if (x.tech) counts.tech++;
    if (counts[x.kind] != null && x.kind !== 'tech') counts[x.kind]++;
  }
  let html = '', lastDay = '';
  for (const x of list.slice(0, 400)) {
    const day = dayLabel(x.t);
    if (day !== lastDay) { html += `<div class="n-day">${esc(day)}</div>`; lastDay = day; }
    const chips = (x.ids || []).slice(0, 6).map((id) => {
      const a = findItem(id);
      if (!a) return '';
      const { pct } = changeOf(a, '1d');
      return `<button class="n-chip${state.pins.has(id) ? ' pinned' : ''}" data-asset="${esc(id)}"><img src="${esc(a.image)}" alt="" loading="lazy">${esc(a.symbol.toUpperCase())}${pct != null && isFinite(pct) ? ` <span class="chg ${pct >= 0 ? 'up' : 'down'}">${fmtPct(pct)}</span>` : ''}</button>`;
    }).join('');
    const title = state.newsLang === 'lv' && x.lv ? x.lv : x.title;
    const cats = (x.cats || []).map((c) => `<span class="n-cat${MUST_KNOW.has(c) ? ' must' : ''}">${esc(c)}</span>`).join('');
    html += `<article class="n-item${x.imp ? ' imp' : ''}${x.t > seen && seen ? ' new' : ''}">
      ${x.img ? `<img class="n-img" src="${esc(x.img)}" alt="" loading="lazy">` : ''}
      <div class="n-body">
        <div class="n-meta"><span class="n-time" title="${esc(new Date(x.t).toLocaleString('lv-LV'))}">${new Date(x.t).toLocaleTimeString('lv-LV', { hour: '2-digit', minute: '2-digit' })} · pirms ${agoShort(x.t)}</span><span class="n-src">${esc(x.src)}</span>${x.t > seen && seen ? '<span class="n-new">JAUNS</span>' : ''}${cats}</div>
        <a class="n-title" href="${esc(x.link)}" target="_blank" rel="noopener" title="${esc(x.title)}">${esc(title)}</a>
        ${chips ? `<div class="n-chips">${chips}</div>` : ''}
      </div>
    </article>`;
  }
  if (state.newsTab === 'research') html = researchHtml();
  else if (!html) html = `<div class="empty">${newsBusy ? 'Ielādē ziņas…' : state.news.items.length ? 'Šajā sadaļā nav ziņu.' : 'Vēl nav ielādētu ziņu.'}</div>`;
  el.innerHTML = `
    <div class="n-wrap">
      <div class="d-top n-top">
        <button class="back" data-nback>← Atpakaļ</button>
        <div class="n-head-title">📰 Ziņas <span class="muted">top 100 kripto + top 100 akcijas</span></div>
        <button class="n-lang" data-nlang title="Valoda">${state.newsLang === 'lv' ? 'LV → EN' : 'EN → LV'}</button>
        <button class="refresh n-refresh${newsBusy ? ' spin' : ''}" data-nrefresh title="Atjaunot ziņas"><svg viewBox="0 0 24 24" width="16" height="16"><path fill="currentColor" d="M17.65 6.35A7.96 7.96 0 0 0 12 4a8 8 0 1 0 7.75 10h-2.08A6 6 0 1 1 12 6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z"/></svg><span>${newsBusy ? 'Ielādē…' : 'Atjaunot'}</span></button>
      </div>
      <div class="n-tools">
        <div class="n-tabs">${NEWS_TABS.map(([k, l]) => `<button data-ntab="${k}" class="${state.newsTab === k ? 'active' : ''}">${l}${k === 'research' ? '' : ` <small>${counts[k]}</small>`}</button>`).join('')}</div>
        <input id="newsSearch"${state.newsTab === 'research' ? ' class="hidden"' : ''} type="search" placeholder="Meklēt ziņās (piem. Nvidia, BTC)…" value="${esc(state.newsQuery)}">
      </div>
      <div class="n-info muted${state.newsTab === 'research' ? ' hidden' : ''}">${state.news.at ? 'Atjaunots ' + fmtTime(state.news.at) + '. ' : ''}Ziņas no CoinDesk, Cointelegraph, Decrypt, Yahoo Finance un Google News par pēdējām 14 dienām. „Svarīgās” ir kari, katastrofas un pandēmijas, likumi, procentu likmes, tarifi, vadības maiņa, uzlauzumi, bankroti, tiesas, pārņemšanas un atlaišanas.${state.newsTab === 'tech' ? ' „Tehnoloģijas” ir kvantu datori un kvantu droša kriptogrāfija, zero-knowledge, privātums, Bitcoin/Ethereum jauninājumi un AI aģenti — idejas, kas mainīs kripto.' : ''}</div>
      <div class="n-list">${html}</div>
    </div>`;
  el.scrollTop = keep;
  const s = $('newsSearch');
  if (s && newsSearchFocus) { s.focus(); s.setSelectionRange(s.value.length, s.value.length); }
}
let newsSearchFocus = false;

function updateNewsBadge() {
  const seen = newsSeen();
  const n = state.news.items.filter((x) => x.imp && x.t > seen).length;
  const b = $('newsBadge');
  b.textContent = n > 99 ? '99+' : n;
  b.classList.toggle('hidden', !n || !seen);
}

let newsSavedScroll = 0;
function openNews() {
  if (state.newsOpen) return;
  state.newsOpen = true;
  history.pushState({ news: 1 }, '');
  newsSavedScroll = window.scrollY;
  Object.assign(document.body.style, { position: 'fixed', top: -newsSavedScroll + 'px', left: '0', right: '0' });
  document.body.classList.add('news-open');
  $('news').classList.remove('hidden');
  $('news').scrollTop = 0;
  state.newsPrevSeen = newsSeen();
  renderNews();
  loadNews(false);
  // mark as seen (the "JAUNS" marks stay until you close the news)
  LS.set('kp_news_seen', Date.now());
  setTimeout(updateNewsBadge, 0);
}
function closeNews() {
  state.newsOpen = false;
  $('news').classList.add('hidden');
  document.body.classList.remove('news-open');
  Object.assign(document.body.style, { position: '', top: '', left: '', right: '' });
  window.scrollTo(0, newsSavedScroll);
  updateNewsBadge();
}
window.addEventListener('popstate', () => { if (state.newsOpen && !state.detailId && !(history.state && history.state.news)) closeNews(); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && state.newsOpen && !state.detailId) history.back(); });

$('newsBtn').addEventListener('click', openNews);
$('news').addEventListener('click', (e) => {
  if (e.target.closest('[data-nback]')) { history.back(); return; }
  if (e.target.closest('[data-nrefresh]')) { loadNews(true); return; }
  if (e.target.closest('[data-nlang]')) {
    state.newsLang = state.newsLang === 'lv' ? 'en' : 'lv';
    LS.set('kp_newslang', state.newsLang);
    renderNews();
    if (state.newsLang === 'lv') translateMissing(state.news.items).then(() => LS.set('kp_news_v1', state.news));
    return;
  }
  const t = e.target.closest('[data-ntab]');
  if (t) { state.newsTab = t.dataset.ntab; renderNews(); $('news').scrollTop = 0; if (state.newsTab === 'research') loadResearch(); return; }
  const ra = e.target.closest('[data-rasset]');
  if (ra) { state.resAsset = ra.dataset.rasset; renderNews(); loadResearch(); return; }
  const a = e.target.closest('[data-asset]');
  if (a) { openDetail(a.dataset.asset); }
});
$('news').addEventListener('input', (e) => {
  if (e.target.id !== 'newsSearch') return;
  state.newsQuery = e.target.value;
  newsSearchFocus = true;
  renderNews();
});
$('news').addEventListener('focusout', (e) => { if (e.target.id === 'newsSearch') newsSearchFocus = false; });

// check for news in the background: a little after start, then every 30 minutes
updateNewsBadge();
setTimeout(() => loadNews(false), 20000);
setInterval(() => loadNews(false), 30 * 60000);
