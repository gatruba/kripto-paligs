'use strict';
/* Kripto Palīgs online version (no PC needed).
   Prices come straight from free sources that allow it (CoinGecko, Binance, translate, FX).
   Stocks, news and Kraken come from a snapshot that GitHub refreshes every hour (snap/).
   Everything is cached on the phone so it also opens without internet. */
(function () {
  window.IS_WEB = true;
  window.KP_HOSTED = true;
  const DIRECT = new Set(['api.coingecko.com', 'api.binance.com', 'data-api.binance.vision', 'translate.googleapis.com', 'api.frankfurter.dev', 'api.dexscreener.com']);
  const kpKey = (u) => {
    let a = 0x811c9dc5, b = 0x9e3779b9;
    for (let i = 0; i < u.length; i++) { const c = u.charCodeAt(i); a = Math.imul(a ^ c, 0x01000193); b = Math.imul(b ^ c, 0x5bd1e995); }
    return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
  };
  const err = (status) => { const e = new Error('HTTP ' + status); e.status = status; return e; };
  async function fromSnap(url) {
    try { const r = await fetch('snap/c/' + kpKey(url) + '.txt'); if (r.ok) return await r.text(); } catch {}
    return null;
  }
  async function getText(url) {
    url = url.replace('https://api.frankfurter.app/', 'https://api.frankfurter.dev/v1/');
    let host = '';
    try { host = new URL(url).host; } catch { throw err(0); }
    if (DIRECT.has(host)) {
      try {
        const r = await fetch(url);
        if (r.ok) return await r.text();
        const s = await fromSnap(url);
        if (s != null) return s;
        throw err(r.status);
      } catch (e) {
        if (e.status) throw e;
        const s = await fromSnap(url);
        if (s != null) return s;
        throw err(0);
      }
    }
    const s = await fromSnap(url);
    if (s == null) throw err(navigator.onLine ? 404 : 0);
    return s;
  }
  window.net = { getText, async getJSON(url) { return JSON.parse(await getText(url)); } };

  const ls = {
    get(k) { try { const v = localStorage.getItem(k); return v == null ? null : JSON.parse(v); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };
  async function getJ(p) {
    try { const r = await fetch(p, { cache: 'no-cache' }); if (r.ok) return await r.json(); } catch {}
    return null;
  }
  function load(src) {
    return new Promise((res) => { const s = document.createElement('script'); s.src = src; s.onload = s.onerror = res; document.body.appendChild(s); });
  }

  (async () => {
    if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
    const [snap, defs] = await Promise.all([getJ('snap/data.json'), getJ('snap/settings.json')]);
    const snapAt = (snap && snap._at) || 0;
    const local = ls.get('kpd_keys') || [];
    const data = Object.assign({}, snap || {});
    for (const k of local) {
      const x = ls.get('kpd_' + k);
      if (x && (x.at > snapAt || !(k in data))) data[k] = x.v;
    }
    window.settings = {
      all() {
        const o = Object.assign({}, defs || {});
        for (const k of ls.get('kps_keys') || []) { const v = ls.get('kps_' + k); if (v !== null) o[k] = v; }
        return o;
      },
      data() { return data; },
      set(k, v) { const keys = new Set(ls.get('kps_keys') || []); keys.add(k); ls.set('kps_keys', [...keys]); ls.set('kps_' + k, v); return true; },
      setData(k, v) {
        data[k] = v;
        const keys = new Set(ls.get('kpd_keys') || []); keys.add(k); ls.set('kpd_keys', [...keys]);
        ls.set('kpd_' + k, { at: Date.now(), v });
      },
    };
    // one-time: add newly added coins to pins the phone already has
    if (!ls.get('kp_mig_ecx')) { const p = ls.get('kps_kp_pins'); if (Array.isArray(p) && !p.includes('ecash-ecx')) { p.push('ecash-ecx'); ls.set('kps_kp_pins', p); } ls.set('kp_mig_ecx', 1); }
    const jb = document.getElementById('jevBtn');
    if (jb) jb.style.display = 'none';
    for (const s of ['app.js', 'detail.js', 'research.js', 'news.js']) await load(s);
  })();
})();
