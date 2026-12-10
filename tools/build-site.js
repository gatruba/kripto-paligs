// Puts the online version together in _site (served by GitHub Pages).
const path = require('path');
const fs = require('fs');
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, '_site');
const WORK = path.join(ROOT, '.work');
fs.rmSync(OUT, { recursive: true, force: true });
fs.mkdirSync(path.join(OUT, 'assets'), { recursive: true });
fs.mkdirSync(path.join(OUT, 'snap', 'c'), { recursive: true });

for (const f of ['app.js', 'detail.js', 'research.js', 'news.js', 'styles.css', 'detail.css', 'news.css', 'jev.css']) fs.copyFileSync(path.join(ROOT, f), path.join(OUT, f));
for (const f of fs.readdirSync(path.join(ROOT, 'assets'))) fs.copyFileSync(path.join(ROOT, 'assets', f), path.join(OUT, 'assets', f));
for (const f of ['hosted.js', 'sw.js', 'manifest.json']) fs.copyFileSync(path.join(ROOT, 'web', f), path.join(OUT, f));

let html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
html = html.replace(/<script src="[^"]+"><\/script>\s*/g, '').replace('</body>', '<script src="hosted.js"></script>\n</body>');
html = html.replace(/<meta http-equiv="Content-Security-Policy" content="[^"]*">/,
  `<meta http-equiv="Content-Security-Policy" content="default-src 'self'; img-src 'self' https: data:; style-src 'self' 'unsafe-inline'; script-src 'self'; connect-src 'self' https://api.coingecko.com https://api.binance.com https://data-api.binance.vision https://translate.googleapis.com https://api.frankfurter.dev https://api.dexscreener.com">`);
if (!html.includes('rel="manifest"')) html = html.replace('</head>', '<link rel="manifest" href="manifest.json">\n<meta name="theme-color" content="#0a0e16">\n</head>');
fs.writeFileSync(path.join(OUT, 'index.html'), html);

fs.copyFileSync(path.join(ROOT, 'web', 'settings.json'), path.join(OUT, 'snap', 'settings.json'));
const dataFile = path.join(WORK, 'dir', 'data.json');
fs.writeFileSync(path.join(OUT, 'snap', 'data.json'), fs.existsSync(dataFile) ? fs.readFileSync(dataFile) : '{}');
const REC = path.join(WORK, 'rec');
let n = 0;
if (fs.existsSync(REC)) for (const f of fs.readdirSync(REC)) { fs.copyFileSync(path.join(REC, f), path.join(OUT, 'snap', 'c', f)); n++; }
fs.writeFileSync(path.join(OUT, '.nojekyll'), '');
console.log('site ready,', n, 'saved answers');
