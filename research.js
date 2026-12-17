'use strict';
/* ---------------- research: when do prices usually go up? (real history, free data) ---------------- */
const RES_ASSETS = {
  BTC: { label: 'Bitcoin', kind: 'bn', sym: 'BTCUSDT' },
  ETH: { label: 'Ethereum', kind: 'bn', sym: 'ETHUSDT' },
  SPX: { label: 'S&P 500 (500 lielākās ASV akcijas)', kind: 'yh', sym: '^GSPC' },
  NDX: { label: 'Nasdaq (tehnoloģiju akcijas)', kind: 'yh', sym: '^IXIC' },
};
state.resAsset = 'BTC';
const resCache = {};
const RIGA_TZ = 'Europe/Riga';
const WD = ['Pirmdiena', 'Otrdiena', 'Trešdiena', 'Ceturtdiena', 'Piektdiena', 'Sestdiena', 'Svētdiena'];
const MN = ['Janvāris', 'Februāris', 'Marts', 'Aprīlis', 'Maijs', 'Jūnijs', 'Jūlijs', 'Augusts', 'Septembris', 'Oktobris', 'Novembris', 'Decembris'];
const rigaParts = (t) => {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: RIGA_TZ, hour: '2-digit', weekday: 'short', month: 'numeric', hourCycle: 'h23' }).formatToParts(new Date(t)).map((x) => [x.type, x.value]));
  return { hour: +p.hour, wd: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(p.weekday), month: +p.month - 1 };
};

// candles: [openTime, open, close]
async function bnCandles(sym, interval, total) {
  let out = [], end = Date.now();
  while (out.length < total) {
    const k = await getJSON(`${BN}/klines?symbol=${sym}&interval=${interval}&limit=1000&endTime=${end}`);
    if (!k.length) break;
    out = k.map((x) => [x[0], +x[1], +x[4]]).concat(out);
    end = k[0][0] - 1;
    if (k.length < 1000) break;
  }
  return out.slice(-total);
}
async function yhCandles(sym, range, interval) {
  const j = await getJSON(`${YH}/${encodeURIComponent(sym)}?range=${range}&interval=${interval}`);
  const r = j?.chart?.result?.[0];
  const q = r?.indicators?.quote?.[0] || {};
  return (r?.timestamp || []).map((t, i) => [t * 1000, q.open?.[i], q.close?.[i]]).filter((c) => c[1] > 0 && c[2] > 0);
}

function bucket(candles, keyOf, n, useCloseToClose) {
  const b = Array.from({ length: n }, () => ({ sum: 0, n: 0, up: 0 }));
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    const base = useCloseToClose ? (i ? candles[i - 1][2] : null) : c[1];
    if (!base) continue;
    const r = (c[2] / base - 1) * 100;
    if (!isFinite(r) || Math.abs(r) > 400) continue;
    const k = keyOf(c[0]);
    if (k < 0 || k >= n) continue;
    b[k].sum += r; b[k].n++; if (r > 0) b[k].up++;
  }
  return b.map((x) => ({ avg: x.n ? x.sum / x.n : null, up: x.n ? (x.up / x.n) * 100 : null, n: x.n }));
}

async function loadResearch() {
  const a = state.resAsset;
  const def = RES_ASSETS[a];
  if (resCache[a] && (resCache[a].busy || Date.now() - resCache[a].at < 6 * 3600e3)) return;
  if (isOffline()) return;
  resCache[a] = { busy: true, at: Date.now() };
  try {
    let hours = null, days, months, span = {};
    if (def.kind === 'bn') {
      const [h, d, m] = await Promise.all([bnCandles(def.sym, '1h', 6000), bnCandles(def.sym, '1d', 3000), bnCandles(def.sym, '1M', 400)]);
      hours = bucket(h, (t) => rigaParts(t).hour, 24);
      days = bucket(d, (t) => (new Date(t).getUTCDay() + 6) % 7, 7);
      months = bucket(m, (t) => new Date(t).getUTCMonth(), 12);
      span = { h: h.length && h[0][0], d: d.length && d[0][0], m: m.length && m[0][0] };
    } else {
      const [h, d, m] = await Promise.all([yhCandles(def.sym, '730d', '1h').catch(() => []), yhCandles(def.sym, '10y', '1d'), yhCandles(def.sym, 'max', '1mo')]);
      if (h.length) hours = bucket(h, (t) => rigaParts(t).hour, 24);
      days = bucket(d, (t) => (new Date(t).getUTCDay() + 6) % 7, 7, true);
      months = bucket(m, (t) => new Date(t + 5 * DAY).getUTCMonth(), 12, true);
      span = { h: h.length && h[0][0], d: d.length && d[0][0], m: m.length && m[0][0] };
    }
    resCache[a] = { at: Date.now(), hours, days, months, span };
  } catch (e) {
    console.warn('research', e);
    resCache[a] = { at: Date.now() - 6 * 3600e3 + 60000, err: true };
  }
  if (state.newsOpen && state.newsTab === 'research') renderNews();
}

function barsHtml(rows, labels, unit) {
  const valid = rows.filter((r) => r.avg != null);
  if (!valid.length) return '<div class="muted">Nav datu.</div>';
  const max = Math.max(...valid.map((r) => Math.abs(r.avg)), 0.001);
  const best = valid.reduce((a, b) => (b.avg > a.avg ? b : a));
  const worst = valid.reduce((a, b) => (b.avg < a.avg ? b : a));
  return `<div class="r-bars">${rows.map((r, i) => {
    if (r.avg == null) return `<div class="r-row"><div class="r-l">${labels[i]}</div><div class="r-track"></div><div class="r-v muted">—</div></div>`;
    const w = (Math.abs(r.avg) / max) * 50;
    const tag = r === best ? ' <span class="r-best">labākais</span>' : r === worst ? ' <span class="r-worst">sliktākais</span>' : '';
    return `<div class="r-row"><div class="r-l">${labels[i]}${tag}</div>
      <div class="r-track"><div class="r-mid"></div><div class="r-fill ${r.avg >= 0 ? 'up' : 'down'}" style="${r.avg >= 0 ? 'left:50%' : `right:50%`};width:${Math.max(w, 0.5)}%"></div></div>
      <div class="r-v"><b class="${r.avg >= 0 ? 'up' : 'down'}">${fmtPct(r.avg)}</b><small>${Math.round(r.up)}% reižu ↑ · ${r.n} ${unit}</small></div></div>`;
  }).join('')}</div>`;
}

const FACTORS = [
  ['🏦 Procentu likmes (Fed, ECB)', 'Kad centrālās bankas samazina likmes, nauda kļūst lētāka, un akcijas un kripto parasti aug. Kad likmes ceļ, bieži krīt. Fed lēmumu dienās (8× gadā, ap 21:00 pēc Latvijas laika) cenas lēkā visvairāk.'],
  ['📈 Inflācija (CPI)', 'ASV inflācijas datus publicē katru mēnesi ap 15:30 pēc Latvijas laika. Ja inflācija ir augstāka par gaidīto, tirgus parasti krīt, jo baidās no likmju celšanas.'],
  ['⚖️ Likumi un regulatori', 'Kripto ļoti spēcīgi reaģē uz likumiem: ETF atļaujas (BTC ETF 2024. g. janvārī), aizliegumi (Ķīna 2021. g.), SEC tiesas prāvas, ES MiCA likums. Labas ziņas var dot +10–20%, sliktas tikpat daudz uz leju.'],
  ['💥 Kari un krīzes', 'Pēkšņos šokos sākumā krīt gandrīz viss. COVID-19 (2020. g. 12. marts): Bitcoin −40% vienā dienā, S&P 500 −34% mēneša laikā. Krievijas iebrukums Ukrainā (2022. g. febr.): akcijas krita, nafta un zelts cēlās. Pēc šoka cenas bieži atkopjas, bet ne vienmēr ātri.'],
  ['🛢️ Nafta un enerģija', 'Strauja naftas cenas celšanās (piem., OPEC samazinājumi vai kari Tuvajos Austrumos) palielina inflāciju un parasti nāk par sliktu akcijām. Naftas uzņēmumiem par labu.'],
  ['🌦️ Gadalaiki un laikapstākļi', 'Tieši laikapstākļi uz akcijām un kripto ietekmē maz. Tie ietekmē enerģiju (aukstas ziemas paceļ gāzes cenas), lauksaimniecību un apdrošinātājus (viesuļvētras). Vasarā tirdzniecības apjomi ir mazāki, jo daudzi ir atvaļinājumā, tāpēc mēdz būt lēnāks tirgus.'],
  ['📅 Sezonalitāte (vēsturiski)', 'Akcijām septembris vēsturiski ir sliktākais mēnesis. Novembris–decembris un aprīlis bieži ir labi (“Santa rally”). Teiciens “Sell in May”: maijs–oktobris vidēji vājāks par novembri–aprīli. Kripto: oktobris un novembris bieži ir spēcīgi (“Uptober”).'],
  ['⛏️ Bitcoin halving', 'Ik pēc ~4 gadiem (2012, 2016, 2020, 2024, nākamais ap 2028) uz pusi samazinās jauno bitcoin daudzums. Vēsturiski 12–18 mēnešus pēc halving bija lielākie kāpumi, pēc tam liels kritums. Nav garantijas, ka atkārtosies.'],
  ['💵 ETF plūsmas un lielie investori', 'Kopš 2024. g. Bitcoin ETF ieplūdes/izplūdes stipri ietekmē cenu. Lieli pirkumi (piem., uzņēmumi, kas pērk BTC) ceļ cenu.'],
  ['🏢 Uzņēmumu rezultāti', 'Akcijām lielākie lēcieni ir rezultātu dienās (4× gadā). Svarīgi ir peļņa un nākotnes prognoze. Vadības maiņa (piem., CEO aiziešana) var dot ±5–20% vienā dienā.'],
  ['🕒 Diennakts laiks', 'ASV birža strādā 16:30–23:00 pēc Latvijas laika. Pirmā un pēdējā stunda ir visstraujākā. Kripto tirgojas 24/7, aktīvākais laiks ir, kad atvērtas ASV un Eiropas biržas. Naktīs un brīvdienās mazāk pircēju, cenas var lēkt straujāk.'],
];

function researchHtml() {
  const a = state.resAsset;
  const r = resCache[a];
  const def = RES_ASSETS[a];
  const since = (t) => (t ? 'kopš ' + new Date(t).toLocaleDateString('lv-LV', { month: 'long', year: 'numeric' }) : '');
  let body;
  if (!r || r.busy) body = '<div class="empty">Ielādē vēsturi un rēķina…</div>';
  else if (r.err) body = '<div class="empty">Neizdevās ielādēt vēsturi. Pamēģini vēlreiz pēc minūtes.</div>';
  else {
    const hourLabels = Array.from({ length: 24 }, (_, h) => String(h).padStart(2, '0') + ':00');
    body = `
      <div class="r-grid">
        <div class="d-card"><div class="r-h">Pa mēnešiem <span class="muted">vidējās izmaiņas mēnesī, ${since(r.span.m)}</span></div>${barsHtml(r.months, MN, 'g.')}</div>
        <div class="d-card"><div class="r-h">Pa nedēļas dienām <span class="muted">vidējās izmaiņas dienā, ${since(r.span.d)}</span></div>${barsHtml(r.days, WD, 'd.')}
          ${def.kind === 'yh' ? '<div class="muted r-note">Akciju birža sestdienās un svētdienās slēgta.</div>' : ''}</div>
        ${r.hours ? `<div class="d-card r-wide"><div class="r-h">Pa stundām (Latvijas laiks) <span class="muted">vidējās izmaiņas stundā, ${since(r.span.h)}</span></div>${barsHtml(r.hours, hourLabels, 'st.')}
          ${def.kind === 'yh' ? '<div class="muted r-note">Birža atvērta tikai ~16:30–23:00 pēc Latvijas laika.</div>' : ''}</div>` : ''}
      </div>`;
  }
  return `
    <div class="r-wrap">
      <div class="r-assets">${Object.entries(RES_ASSETS).map(([k, v]) => `<button data-rasset="${k}" class="${k === a ? 'active' : ''}">${esc(v.label)}</button>`).join('')}</div>
      <div class="r-warn">Tie ir vēsturiskie vidējie rādītāji no īstiem cenu datiem. Tie parāda, kas notika agrāk, bet negarantē nākotni. Tas nav finanšu padoms.</div>
      ${body}
      <div class="d-sub">Kas ietekmē kripto un akciju cenas</div>
      <div class="r-factors">${FACTORS.map(([t, d]) => `<div class="stat"><div class="r-ft">${t}</div><div class="r-fd">${d}</div></div>`).join('')}</div>
    </div>`;
}
