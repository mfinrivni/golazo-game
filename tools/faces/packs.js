// The pictures of the packs in the shop: the same 3D pack as in the opening, without its name (the page writes that in three languages).
// Makes public/art/pack-ID.webp:  node tools/faces/packs.js [http://localhost:3111]   (needs the game running, playwright and sharp)
const { chromium } = require('playwright'), sharp = require('sharp'), fs = require('fs'), path = require('path');
const ROOT = path.join(__dirname, '../..'), BASE = process.argv[2] || 'http://localhost:3111', src = fs.readFileSync(path.join(ROOT, 'public/index.html'), 'utf8');
const get = n => new Function('return ' + src.match(new RegExp(`const ${n} = (\\{.*?\\});`))[1])(), PACKC = get('PACKC'), PACKG = get('PACKG');
const FONT = fs.readFileSync(path.join(ROOT, 'fonts/barlow-condensed-latin-800.ttf')).toString('base64');
(async () => {
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage({ viewport: { width: 900, height: 1275 } }); p.on('pageerror', e => console.log('ERR', e.message));
  await p.route('**/packs.html', r => r.fulfill({ contentType: 'text/html', body: `<!doctype html><style>@font-face{font-family:'Barlow Condensed';font-weight:800;src:url(data:font/ttf;base64,${FONT})}</style><body style="margin:0"><div id="h" style="position:fixed;inset:0"></div><script type="module">
    import { startPack } from '/pack3d.js';
    window.shot = async (c, golo) => { await document.fonts.load('800 40px "Barlow Condensed"'); const g = await startPack(document.getElementById('h'), { manual: 1, colors: c, name: '', sub: '', golo: '/golo/' + golo + '.webp' }); for (const o of g.scene.children) if (!o.isLight && !o.target) o.visible = o === g.pack; g.pack.visible = true; g.pack.traverse(o => { if (o.isSprite || o.material?.isShaderMaterial) o.visible = false; }); g.scene.fog = null; g.pack.rotation.set(0, 0, 0); g.pack.position.set(0, 0, 0); g.pack.scale.setScalar(1);
      g.R.setClearColor(0, 0); g.cam.fov = 14; g.cam.aspect = 900 / 1275; const H = 1.02; g.cam.position.set(0, 0, H / 2 / Math.tan(7 * Math.PI / 180) + .06); g.cam.lookAt(0, 0, 0); g.cam.updateProjectionMatrix(); g.R.render(g.scene, g.cam); const u = g.R.domElement.toDataURL('image/png'); g.stop(); return u; }; window.READY = 1;</script>` }));
  await p.goto(BASE + '/packs.html'); await p.waitForFunction(() => window.READY, null, { timeout: 30000 });
  for (const [id, c] of Object.entries(PACKC)) { const png = Buffer.from((await p.evaluate(([c, g]) => shot(c, g), [c, PACKG[id]])).split(',')[1], 'base64'), out = await sharp(png).resize(360, 510, { kernel: 'lanczos3' }).webp({ quality: 82, alphaQuality: 85, effort: 6 }).toBuffer(); fs.writeFileSync(path.join(ROOT, 'public/art', `pack-${id}.webp`), out); console.log(id, Math.round(out.length / 1024) + ' KB'); }
  await b.close(); process.exit();
})().catch(e => { console.log('CRASH', e.message); process.exit(1); });
