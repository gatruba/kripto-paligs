// hourly (hidden): fetch fresh data on this PC and upload it to the online version
const { execFileSync } = require('child_process');
const path = require('path');
const run = (f) => execFileSync(process.execPath, [path.join(__dirname, f)], { stdio: 'inherit', windowsHide: true, timeout: 40 * 60000 });
try { run('snapshot.js'); } catch (e) { console.warn('snapshot', e.message); }
run('build-site.js');
run('publish.js');
