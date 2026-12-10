// Uploads _site to the gh-pages branch (one commit, replaces the old one so the repo stays small).
const path = require('path');
const fs = require('fs');
const { execFileSync } = require('child_process');
const ROOT = path.join(__dirname, '..');
const SITE = path.join(ROOT, '_site');
const git = (...a) => execFileSync('git', a, { cwd: SITE, stdio: 'pipe', windowsHide: true }).toString();
fs.rmSync(path.join(SITE, '.git'), { recursive: true, force: true });
git('init', '-q', '-b', 'gh-pages');
git('add', '-A');
git('-c', 'user.name=gatruba', '-c', 'user.email=gatruba@users.noreply.github.com', 'commit', '-q', '-m', 'data ' + new Date().toISOString());
git('push', '-q', '-f', 'https://github.com/gatruba/kripto-paligs.git', 'gh-pages');
fs.rmSync(path.join(SITE, '.git'), { recursive: true, force: true });
console.log('published');
