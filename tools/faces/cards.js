// The pictures of the card fronts (public/art/card-KIND.webp behind the player, card-KIND-f.webp in front of him):  node tools/faces/cards.js   (needs playwright + sharp)
const { chromium } = require('playwright'), sharp = require('sharp'), path = require('path');
(async () => { const b = await chromium.launch(), p = await b.newPage(); await p.goto('file://' + path.join(__dirname, 'cards.html')); await p.waitForFunction(() => window.READY); let n = 0;
  for (const k of ['rookie', 'common', 'rare', 'elite', 'legend']) { const r = await p.evaluate(k => card(k), k); for (const [i, u] of r.entries()) { const o = await sharp(Buffer.from(u.split(',')[1], 'base64')).webp({ quality: 82, alphaQuality: 90, effort: 6 }).toFile(path.join(__dirname, '../../public/art', `card-${k}${i ? '-f' : ''}.webp`)); n += o.size; } }
  console.log(Math.round(n / 1024), 'KB'); await b.close(); process.exit(); })();
