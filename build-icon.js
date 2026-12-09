const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const pngToIco = require('png-to-ico').default || require('png-to-ico');

(async () => {
  const svg = fs.readFileSync(path.join(__dirname, 'assets', 'logo.svg'));
  const sizes = [16, 24, 32, 48, 64, 128, 256];
  const bufs = [];
  for (const s of sizes) bufs.push(await sharp(svg, { density: 384 }).resize(s, s).png().toBuffer());
  await sharp(svg, { density: 384 }).resize(512, 512).png().toFile(path.join(__dirname, 'assets', 'logo.png'));
  fs.writeFileSync(path.join(__dirname, 'assets', 'icon.ico'), await pngToIco(bufs));
  console.log('icon ok');
})();
