// The portraits on the player cards: every player of players.json is photographed in 3D (the same man as in the 3D games) in his country's colours.
// Makes public/faces/ID.webp (400 px) and public/faces/s/ID.webp (160 px). Only needed when players are added:  node tools/faces/make.js [http://localhost:3111]
// Needs the game running (DEV_MODE) and playwright + sharp; the players and the game itself don't.
const { chromium } = require('playwright'), sharp = require('sharp'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '../..'), BASE = process.argv[2] || 'http://localhost:3111', OUT = process.env.OUT || path.join(ROOT, 'public/faces'), ONLY = process.env.ONLY?.split(','), ALL = process.env.ALL;
const src = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8'), a = src.indexOf('const star = (cx'), b = src.indexOf('const flagSVG = (nat');
const { FLAGS, SHIRT } = new Function(src.slice(a, b) + '; return { FLAGS, SHIRT };')();
const hash = s => { let x = 2166136261; for (const c of String(s)) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0; x ^= x >>> 15; x = Math.imul(x, 2246822519) >>> 0; return (x ^ (x >>> 13)) >>> 0; };
let kitOf;
function plan(p) {
  const h = hash(p.id), pick = (n, l) => l[(h >>> n) % l.length], kit = kitOf(p.id, p.nat, p.pos, SHIRT[p.nat]);
  const side = (h >>> 5) & 1 ? 1 : -1, big = p.cap >= 88 || p.legend;
  const pose = pick(3, big ? ['cross', 'cross', 'heart', 'up', 'fist', 'calm'] : ['calm', 'calm', 'calm', 'cross', 'cross', 'heart', 'fist']);
  const mood = pick(9, [[0, -1], [.9, 0], [1.3, .4], [.5, -.6], [0, 0], [1, -.4], [.3, 0]]);
  return { id: p.id, kit, o: { gk: p.pos === 'GK' ? 1 : 0, flag: FLAGS[p.nat] || null, pose, smile: mood[0], brows: mood[1], yaw: side * (.26 + (h % 97) / 97 * .22), turn: -side * (.1 + (h % 53) / 53 * .2), nod: .01 + (h % 31) / 31 * .05, tilt: ((h >>> 11) % 21 - 10) / 160, h: pose === 'up' ? .76 : pose === 'calm' ? .62 : .67, oy: pose === 'up' ? -.02 : pose === 'calm' ? -.04 : -.055 } };
}
(async () => {
  ({ kitOf } = await import('data:text/javascript,' + encodeURIComponent(fs.readFileSync(path.join(ROOT, 'public/looks.js'), 'utf8'))));
  const P = JSON.parse(fs.readFileSync(path.join(ROOT, 'players.json'), 'utf8')), list = P.map(plan);
  for (let i = 0; i < 24; i++) list.push({ id: 'x' + i, kit: { a: '#2b3238', b: '#ffd23f', p: 0 }, o: { pose: ['calm', 'cross', 'calm', 'heart'][i % 4], smile: [0, 1, .5][i % 3], brows: [0, 0, -.6, .3][i % 4], yaw: i % 2 ? .34 : -.34, turn: i % 2 ? -.2 : .2, h: i % 4 ? .66 : .62 } });   // people who are not in players.json
  fs.mkdirSync(path.join(OUT, 's'), { recursive: true }); const todo = list.filter(x => (ONLY ? ONLY.includes(x.id) : ALL || !fs.existsSync(path.join(OUT, x.id + '.webp'))));
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 800, height: 800 } }); p.on('pageerror', e => console.log('ERR', e.message));
  await p.route('**/face.html', r => r.fulfill({ contentType: 'text/html', body: fs.readFileSync(path.join(__dirname, 'face.html'), 'utf8') })); await p.goto(BASE + '/face.html'); await p.waitForFunction(() => window.READY, null, { timeout: 60000 }); await p.evaluate(() => boot(800));
  let n = 0, big = 0, small = 0; for (const x of todo) {
    const png = Buffer.from((await p.evaluate(x => shot(x.id, x.kit, x.o), x)).split(',')[1], 'base64');
    const L = await sharp(png).modulate({ saturation: 1.14 }).resize(400, 400, { kernel: 'lanczos3' }).webp({ quality: 80, alphaQuality: 80, effort: 6 }).toBuffer(), S = await sharp(png).modulate({ saturation: 1.16 }).resize(160, 160, { kernel: 'lanczos3' }).sharpen({ sigma: .6 }).webp({ quality: 78, alphaQuality: 75, effort: 6 }).toBuffer();
    fs.writeFileSync(path.join(OUT, x.id + '.webp'), L); fs.writeFileSync(path.join(OUT, 's', x.id + '.webp'), S); big += L.length; small += S.length; if (++n % 50 === 0) console.log(n, 'of', todo.length);
  }
  console.log(`${n} portraits, ${Math.round(big / 1024)} + ${Math.round(small / 1024)} KB, on average ${(big / 1024 / n).toFixed(1)} and ${(small / 1024 / n).toFixed(1)} KB`); await b.close(); process.exit();
})().catch(e => { console.log('CRASH', e.message); process.exit(1); });
