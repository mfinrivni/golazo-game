'use strict';
// A small program of its own that turns drawings (SVG) into JPEG pictures. share.js starts it when a picture is wanted and stops it soon after:
// then all of its memory is free again, and while it draws, the game itself never waits.
// Skia (@napi-rs/canvas) draws a picture in a few hundredths of a second. If it can't run on this computer, resvg draws the same, about ten times slower.
// A job: { id, svg, sizes: [[width, quality], …] } → { id, bufs: [JPEG, …] }. The first message is { ready: 'Skia' or 'resvg' }, or { fatal }.
const fs = require('fs'), path = require('path'), DIR = path.join(__dirname, 'fonts');
const FONTS = fs.readdirSync(DIR).filter(f => /^(barlow|fira)-[a-z-]*\d+\.ttf$/.test(f) && !/latin|cyrillic/.test(f)).sort().map(f => path.join(DIR, f));   // one file for each font and weight, with all its letters (the old ones were in pieces)

function skia() {
  const { createCanvas, loadImage, GlobalFonts, clearAllCache } = require('@napi-rs/canvas');
  // Skia doesn't look at the weight of a text, so every weight is a family of its own here: "Barlow" 600 → "barlow-600"
  const have = {}; for (const f of FONTS) { const n = path.basename(f, '.ttf'), [, fam, w] = /^(.+)-(\d+)$/.exec(n); if (!GlobalFonts.registerFromPath(f, n)) throw new Error('font ' + n); (have[fam] ||= []).push(+w); }
  const FAM = { Barlow: 'barlow', 'Barlow Condensed': 'barlow-condensed', 'Fira Sans Extra Condensed': 'fira' };
  const own = svg => svg.replace(/font-family="([^"]+)" font-weight="(\d+)"/g, (_, f, w) => { const k = FAM[f] || 'barlow'; return `font-family="${k}-${have[k].reduce((a, b) => (Math.abs(b - w) < Math.abs(a - w) ? b : a))}"`; });
  const page = createCanvas(1, 1), small = createCanvas(1, 1);
  const put = (c, im, w, h) => { if (c.width !== w || c.height !== h) { c.width = w; c.height = h; } const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(im, 0, 0, w, h); return c; };
  return async (svg, sizes) => {
    let im = await loadImage(Buffer.from(own(svg))); const W = im.width, H = im.height; put(page, im, W, H); im = null;
    const out = sizes.map(([w, q]) => (w && w !== W ? put(small, page, w, Math.round(H * w / W)) : page).encodeSync('jpeg', q));
    clearAllCache?.(); return out;
  };
}

async function resvg() {
  try { require('v8').setFlagsFromString('--liftoff-only'); } catch {}   // half the memory; a picture takes a little longer
  const { Resvg, initWasm } = require('@resvg/resvg-wasm'), jpeg = require('jpeg-js'), fontBuffers = FONTS.map(f => new Uint8Array(fs.readFileSync(f)));
  await initWasm(fs.readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
  return (svg, sizes) => sizes.map(([w, q]) => {
    const r = new Resvg(svg, { ...(w ? { fitTo: { mode: 'width', value: w } } : {}), font: { fontBuffers, loadSystemFonts: false, defaultFontFamily: 'Barlow' } }), img = r.render(), data = img.pixels, width = img.width, height = img.height;
    img.free(); r.free(); return jpeg.encode({ data, width, height }, q).data;
  });
}

for (const e of ['disconnect', 'error']) process.on(e, () => process.exit(0));   // the game has stopped, or doesn't need pictures now
(async () => {
  let make, name = 'Skia';
  try {
    if (process.env.DRAW === 'resvg') throw new Error('not wanted');
    make = skia(); await make('<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"><rect width="40" height="40" fill="#1d5c36"/><text x="4" y="34" font-family="Barlow" font-weight="600" font-size="30" fill="#fff">8</text></svg>', [[40, 80]]);
  } catch (e) { console.warn(`Pictures: the fast tool can't run here (${String(e.message).split('\n')[0].slice(0, 160)}), using the slower one`); name = 'resvg'; make = await resvg(); }
  process.on('message', async ({ id, svg, sizes }) => {
    try { const bufs = await make(svg, sizes); process.send({ id, bufs }, () => global.gc?.()); } catch (e) { process.send({ id, error: e.message }); }
  });
  process.send({ ready: name });
})().catch(e => process.send({ fatal: e.message }, () => process.exit(1)));
