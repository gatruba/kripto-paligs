'use strict';
/* ---------------- JEV (TypeSafe AI) signals + virtual trading. Data and decisions live on the PC server. ---------------- */
state.jev = null;
state.jevOpen = false;
const jevApi = async (p, body) => {
  const r = await fetch('/api/jev/' + p, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {});
  return r.json();
};
const eur = (v) => fmtPrice(v, 'eur');

async function jevRefresh() {
  try { state.jev = await jevApi('status'); } catch { state.jev = null; }
  if (state.jevOpen) renderJev();
  if (state.detailId) injectJevCard();
}

function renderJev() {
  const el = $('jev');
  const s = state.jev;
  const keep = el.scrollTop;
  let body;
  if (!s) body = '<div class="empty">Nevar sasniegt datora serveri.</div>';
  else {
    const pl = s.value - s.start;
    const keyBox = s.hasKey
      ? `<div class="j-key ok">✅ JEV atslēga ir saglabāta datorā. <button class="j-link" data-jkeydel>Dzēst</button></div>`
      : `<div class="j-key">
          <b>Lai JEV strādātu, vajag tavu JEV atslēgu (API key).</b>
          <ol><li>Atver <a href="https://console.typesafe.ai/keys" target="_blank" rel="noopener">console.typesafe.ai/keys</a> un pieslēdzies vai reģistrējies.</li>
          <li>Spied “Create key” un nokopē atslēgu.</li>
          <li>Ielīmē to šeit un spied Saglabāt.</li></ol>
          <div class="j-row"><input id="jevKey" type="password" placeholder="Ielīmē JEV atslēgu…" autocomplete="off"><button class="retry" data-jkeysave>Saglabāt</button></div>
          <div class="muted">Atslēga glabājas tikai tavā datorā. JEV maksā ~0,04 $ par miljonu tokenu, tas ir, centi mēnesī.</div>
        </div>`;
    const pos = s.positions.map((p) => {
      const ppl = p.valueEur - p.costEur;
      return `<tr><td><button class="n-chip" data-asset="${esc(p.id)}"><img src="${esc(p.image || '')}" alt="">${esc(String(p.symbol).toUpperCase())}</button></td><td>${p.qty.toLocaleString('lv-LV', { maximumSignificantDigits: 6 })}</td><td>${eur(p.priceEur)}</td><td>${eur(p.valueEur)}</td><td class="${ppl >= 0 ? 'up' : 'down'}">${ppl >= 0 ? '+' : ''}${eur(ppl)} (${fmtPct((ppl / p.costEur) * 100)})</td><td><button class="j-btn sell" data-jsell="${esc(p.id)}">Pārdot</button></td></tr>`;
    }).join('');
    const sigs = Object.entries(s.signals).sort((a, b) => b[1].at - a[1].at).slice(0, 30).map(([id, g]) => {
      const c = findItem(id);
      return `<tr><td><button class="n-chip" data-asset="${esc(id)}">${c ? `<img src="${esc(c.image)}" alt="">` : ''}${esc(c ? c.symbol.toUpperCase() : id)}</button></td><td><span class="j-act ${g.action}">${{ buy: 'PIRKT', sell: 'PĀRDOT', hold: 'TURĒT' }[g.action] || g.action}</span></td><td>${g.confidence != null ? Math.round(g.confidence * 100) + '%' : '—'}</td><td>${g.up24 != null ? Math.round(g.up24 * 100) + '%' : '—'}</td><td>${eur(g.priceEur)}</td><td class="muted">${fmtTime(g.at)}</td></tr>`;
    }).join('');
    const trades = s.trades.slice(0, 50).map((t) => `<tr><td class="muted">${fmtTime(t.at)}</td><td><span class="j-act ${t.side}">${t.side === 'buy' ? 'NOPIRKTS' : 'PĀRDOTS'}</span></td><td>${esc(String(t.symbol).toUpperCase())}</td><td>${eur(t.eur)}</td><td>${eur(t.priceEur)}</td><td class="${t.pl == null ? '' : t.pl >= 0 ? 'up' : 'down'}">${t.pl == null ? '' : (t.pl >= 0 ? '+' : '') + eur(t.pl)}</td><td class="muted">${esc(t.why || '')}</td></tr>`).join('');
    body = `
      <div class="r-warn">Šī ir <b>virtuālā</b> treidošana ar izdomātiem 10 000 €, īsta nauda netiek kustināta. Tā var droši pārbaudīt, vai JEV signāli tiešām pelna. JEV nav garantija, un tas nav finanšu padoms.</div>
      ${keyBox}
      <div class="j-cards">
        <div class="stat"><div class="stat-k">Portfeļa vērtība</div><div class="stat-v j-big">${eur(s.value)}</div></div>
        <div class="stat"><div class="stat-k">Peļņa / zaudējumi</div><div class="stat-v j-big ${pl >= 0 ? 'up' : 'down'}">${pl >= 0 ? '+' : ''}${eur(pl)} <small>${fmtPct((pl / s.start) * 100)} no ${eur(s.start)}</small></div></div>
        <div class="stat"><div class="stat-k">Brīvā nauda</div><div class="stat-v j-big">${eur(s.cash)}</div></div>
      </div>
      <div class="d-card j-auto">
        <label class="j-switch"><input type="checkbox" data-jauto ${s.auto ? 'checked' : ''} ${s.hasKey ? '' : 'disabled'}><span></span> <b>Auto treidošana ar JEV</b></label>
        <div class="muted">JEV pats pārbauda tavas piespraustās kripto monētas un virtuāli pērk vai pārdod. Tas strādā datorā fonā arī tad, kad aplikācija ir aizvērta.</div>
        <div class="j-row">
          <span class="muted">Cik bieži:</span>${[15, 30, 60, 240].map((m) => `<button class="j-opt${s.every === m ? ' active' : ''}" data-jevery="${m}">${m < 60 ? m + ' min' : m / 60 + ' h'}</button>`).join('')}
          <span class="muted" style="margin-left:10px">Pirkuma lielums:</span>${[[0.05, '5%'], [0.1, '10%'], [0.2, '20%']].map(([r, l]) => `<button class="j-opt${s.risk === r ? ' active' : ''}" data-jrisk="${r}">${l}</button>`).join('')}
        </div>
        <div class="j-row">
          <button class="retry" data-jrun ${s.hasKey ? '' : 'disabled'}>${s.running ? 'JEV domā…' : 'Palaist tagad'}</button>
          <span class="muted">${s.lastRun ? 'Pēdējoreiz: ' + fmtTime(s.lastRun) : 'Vēl nav palaists'}</span>
          ${s.lastError ? `<span class="down">⚠ ${esc(s.lastError)}</span>` : ''}
          <button class="j-link" data-jreset style="margin-left:auto">Sākt no jauna (10 000 €)</button>
        </div>
        <div class="muted j-rules">Noteikumi: pērk tikai, ja JEV saka “pirkt” ar ≥60% pārliecību un ≥60% iespēju, ka pēc 24 h cena būs augstāka. Vienā monētā ne vairāk par 25% portfeļa. Pārdod, ja JEV saka “pārdot” vai iespēja kāpt ir ≤35%. Komisija ir 0,1% kā biržā.</div>
      </div>
      <div class="d-sub">Pozīcijas</div>
      ${pos ? `<div class="j-table"><table><tr><th>Monēta</th><th>Daudzums</th><th>Cena</th><th>Vērtība</th><th>Peļņa</th><th></th></tr>${pos}</table></div>` : '<div class="muted">Pagaidām nekas nav nopirkts.</div>'}
      <div class="d-sub">Pēdējie JEV signāli</div>
      ${sigs ? `<div class="j-table"><table><tr><th>Monēta</th><th>JEV saka</th><th>Pārliecība</th><th>↑ pēc 24 h</th><th>Cena</th><th>Laiks</th></tr>${sigs}</table></div>` : '<div class="muted">Vēl nav signālu. Atver monētu un spied “Jautāt JEV” vai ieslēdz auto treidošanu.</div>'}
      <div class="d-sub">Darījumi</div>
      ${trades ? `<div class="j-table"><table><tr><th>Laiks</th><th></th><th>Monēta</th><th>Summa</th><th>Cena</th><th>Peļņa</th><th>Kāpēc</th></tr>${trades}</table></div>` : '<div class="muted">Vēl nav darījumu.</div>'}`;
  }
  el.innerHTML = `<div class="n-wrap"><div class="d-top n-top"><button class="back" data-jback>← Atpakaļ</button><div class="n-head-title">🤖 JEV treidošana <span class="muted">virtuālā nauda</span></div></div>${body}</div>`;
  el.scrollTop = keep;
}

/* JEV box inside a coin's preview */
function injectJevCard() {
  const c = findItem(state.detailId);
  const wrap = document.querySelector('#detail .d-wrap');
  if (!c || !wrap || isStock(c)) return;
  let box = $('jevBox');
  if (!box) { box = document.createElement('div'); box.id = 'jevBox'; box.className = 'd-card j-detail'; wrap.querySelector('.d-card')?.after(box); }
  const s = state.jev;
  const g = s && s.signals[c.id];
  const p = s && s.positions.find((x) => x.id === c.id);
  const busy = state.jevAsking === c.id;
  box.innerHTML = `
    <div class="j-dhead"><b>🤖 JEV</b>
      ${g ? `<span class="j-act ${g.action}">${{ buy: 'PIRKT', sell: 'PĀRDOT', hold: 'TURĒT' }[g.action]}</span> <span class="muted">pārliecība ${g.confidence != null ? Math.round(g.confidence * 100) + '%' : '—'} · ↑ pēc 24 h ${g.up24 != null ? Math.round(g.up24 * 100) + '%' : '—'} · ${fmtTime(g.at)}</span>` : '<span class="muted">Vēl nav jautāts</span>'}
      <button class="retry" data-jask ${s && s.hasKey && !busy ? '' : 'disabled'}>${busy ? 'JEV domā…' : 'Jautāt JEV'}</button>
      <button class="j-link" data-jopen>Atvērt JEV treidošanu</button>
    </div>
    ${s && !s.hasKey ? '<div class="muted">Vispirms ieliec JEV atslēgu sadaļā “🤖 JEV”.</div>' : ''}
    ${state.jevErr ? `<div class="down">${esc(state.jevErr)}</div>` : ''}
    <div class="j-row">
      <span class="muted">Virtuāli:</span>
      ${[100, 500, 1000].map((v) => `<button class="j-btn buy" data-jbuy="${v}">Pirkt ${v} €</button>`).join('')}
      ${p ? `<button class="j-btn sell" data-jsell="${esc(c.id)}">Pārdot visu (${eur(p.valueEur)})</button>` : ''}
      <span class="muted">Brīvā nauda: ${s ? eur(s.cash) : '—'}</span>
    </div>`;
}
const _renderDetail = renderDetail;
renderDetail = function () { _renderDetail(); if (state.jev) injectJevCard(); };

async function jevAction(e) {
  const t = (sel) => e.target.closest(sel);
  if (t('[data-jback]')) { history.back(); return true; }
  if (t('[data-jopen]')) { openJev(); return true; }
  if (t('[data-jkeysave]')) { const k = $('jevKey').value.trim(); if (k) { state.jev = await jevApi('config', { key: k }); renderJev(); } return true; }
  if (t('[data-jkeydel]')) { if (confirm('Dzēst JEV atslēgu no datora?')) { state.jev = await jevApi('config', { key: '' }); renderJev(); } return true; }
  const auto = t('[data-jauto]');
  if (auto) { state.jev = await jevApi('config', { auto: auto.checked }); renderJev(); return true; }
  const ev = t('[data-jevery]'); if (ev) { state.jev = await jevApi('config', { every: +ev.dataset.jevery }); renderJev(); return true; }
  const rk = t('[data-jrisk]'); if (rk) { state.jev = await jevApi('config', { risk: +rk.dataset.jrisk }); renderJev(); return true; }
  if (t('[data-jrun]')) { await jevApi('run', {}); setTimeout(jevRefresh, 1500); return true; }
  if (t('[data-jreset]')) { if (confirm('Sākt virtuālo treidošanu no jauna ar 10 000 €? Visi virtuālie darījumi tiks notīrīti.')) { state.jev = await jevApi('config', { reset: true }); renderJev(); } return true; }
  if (t('[data-jask]')) {
    const id = state.detailId; state.jevAsking = id; state.jevErr = ''; injectJevCard();
    const r = await jevApi('signal', { id }).catch(() => ({ ok: false, error: 'Nevar sasniegt serveri' }));
    state.jevAsking = null; if (!r.ok) state.jevErr = r.error;
    await jevRefresh(); return true;
  }
  const b = t('[data-jbuy]'); if (b) { const r = await jevApi('trade', { id: state.detailId, side: 'buy', eur: +b.dataset.jbuy }); if (r.status) state.jev = r.status; injectJevCard(); return true; }
  const sl = t('[data-jsell]'); if (sl) { const r = await jevApi('trade', { id: sl.dataset.jsell, side: 'sell' }); if (r.status) state.jev = r.status; state.jevOpen ? renderJev() : injectJevCard(); return true; }
  const a = t('[data-asset]'); if (a && state.jevOpen) { openDetail(a.dataset.asset); return true; }
  return false;
}
$('detail').addEventListener('click', (e) => { if (e.target.closest('#jevBox')) jevAction(e); });
$('jev').addEventListener('click', jevAction);

let jevTimer = null, jevSavedScroll = 0;
function openJev() {
  if (state.jevOpen) return;
  if (state.detailId) { history.back(); setTimeout(openJev, 60); return; }
  state.jevOpen = true;
  history.pushState({ jev: 1 }, '');
  if (!state.newsOpen) { jevSavedScroll = window.scrollY; Object.assign(document.body.style, { position: 'fixed', top: -jevSavedScroll + 'px', left: '0', right: '0' }); }
  $('jev').classList.remove('hidden');
  renderJev();
  jevRefresh();
  jevTimer = setInterval(jevRefresh, 15000);
}
function closeJev() {
  state.jevOpen = false;
  clearInterval(jevTimer);
  $('jev').classList.add('hidden');
  if (!state.newsOpen) { Object.assign(document.body.style, { position: '', top: '', left: '', right: '' }); window.scrollTo(0, jevSavedScroll); }
}
window.addEventListener('popstate', () => { if (state.jevOpen && !state.detailId && !(history.state && history.state.jev)) closeJev(); });
$('jevBtn').addEventListener('click', openJev);
jevRefresh();
if (location.hash === '#jev') setTimeout(openJev, 300);
