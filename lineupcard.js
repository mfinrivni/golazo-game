'use strict';
// A line-up picture (1080 × 1350): the starting 11 on a pitch in their formation, shirts in the club's colours,
// numbers and names, the bench underneath. Drawn with the same SVG → JPEG worker as the share cards.
const share = require('./share');
const W = 1080, H = 1350, PX = 56, PY = 230, PW = W - 2 * PX, PH = 840;
const T = {
  en: { lu: 'Line-up', bench: 'Bench', form: 'formation', vs: 'vs' },
  ru: { lu: 'Состав', bench: 'Запас', form: 'схема', vs: 'против' },
  uz: { lu: 'Tarkib', bench: 'Zaxira', form: 'sxema', vs: '–' },
};
const lum = h => { const n = parseInt(String(h || '#888').slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; };
function shirt(x, y, k, no, id) {   // a shirt 84 wide, centred on x, top at y
  const a = k?.a || '#2f7de1', b = k?.b || '#f4f7f2', p = k?.p || 0, s = 1.4, path = 'M18 4 6 12l5 13 6-3v30h26V22l6 3 5-13-12-8c-2 5-6 8-12 8s-10-3-12-8z';
  const stripes = p === 1 ? `<clipPath id="c${id}"><path d="${path}"/></clipPath><g clip-path="url(#c${id})">${[17, 27, 37].map(sx => `<rect x="${sx}" y="0" width="5" height="60" fill="${b}"/>`).join('')}</g>`
    : p === 3 ? `<clipPath id="c${id}"><path d="${path}"/></clipPath><g clip-path="url(#c${id})"><rect x="0" y="22" width="60" height="9" fill="${b}"/></g>` : '';
  const numFill = Math.abs(lum(a) - lum(b)) > 0.35 ? b : lum(a) > 0.55 ? '#0b1446' : '#f4f7f2';
  return `<g transform="translate(${x - 42},${y}) scale(${s})"><path d="${path}" fill="${a}"/>${stripes}<path d="${path}" fill="none" stroke="${lum(a) > 0.8 ? '#13306b' : b}" stroke-width="2.4" stroke-linejoin="round"/>`
    + (no != null ? share.text(String(no), 30, 41, { size: 19, anchor: 'middle', fill: numFill }) : '') + '</g>';
}
function pill(name, cx, y, max) {
  const size = 27, w = Math.min(max, share.tw(name, size, 'Barlow', 600) + 28);
  return `<rect x="${cx - w / 2}" y="${y}" width="${w}" height="40" rx="10" fill="#040c28" fill-opacity=".85"/>` + share.text(name, cx, y + 29, { size, f: 'Barlow', w: 600, anchor: 'middle', max: max - 24, min: 0.7 });
}
function wrap(s, size, max) {   // the bench as lines that fit
  const out = []; let line = '';
  for (const w of s.split(' ')) { const t = line ? line + ' ' + w : w; if (share.tw(t, size, 'Barlow', 400) > max && line) { out.push(line); line = w; } else line = t; }
  if (line) out.push(line); return out;
}
// o: { team, opp, comp, formation, rows: [[{n, no}]] (keeper first), bench: [names], kit, lang, brand }
function svg(o) {
  const L = T[o.lang] || T.en, rows = o.rows.filter(r => r.length);
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}"><rect width="${W}" height="${H}" fill="#071033"/>`;
  s += share.text(`${L.lu} · ${o.comp}`, PX, 92, { size: 34, f: 'Barlow', w: 600, fill: '#36d7ff', max: 700 });
  const tWidth = Math.min(share.tw(o.team.toUpperCase(), 76), 640);
  s += share.text(o.team.toUpperCase(), PX, 170, { size: 76, max: 640, min: 0.55 });
  s += share.text(`${L.vs} ${o.opp}`.toUpperCase(), PX + tWidth + 18, 170, { size: 46, fill: '#9fb0d8', max: Math.max(120, 780 - tWidth) });
  if (o.formation) { s += share.text(o.formation, W - PX, 120, { size: 64, fill: '#ffd23f', anchor: 'end' }); s += share.text(L.form, W - PX, 156, { size: 26, f: 'Barlow', w: 600, fill: '#9fb0d8', anchor: 'end' }); }
  // the pitch
  s += `<clipPath id="pc"><rect x="${PX}" y="${PY}" width="${PW}" height="${PH}" rx="28"/></clipPath><g clip-path="url(#pc)">`;
  for (let i = 0; i < 10; i++) s += `<rect x="${PX}" y="${PY + i * PH / 10}" width="${PW}" height="${PH / 10}" fill="${i % 2 ? '#0f6b34' : '#127a3c'}"/>`;
  s += `<circle cx="${W / 2}" cy="${PY}" r="140" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3"/><rect x="${W / 2 - 210}" y="${PY + PH - 150}" width="420" height="160" fill="none" stroke="#fff" stroke-opacity=".35" stroke-width="3"/><rect x="${W / 2 - 95}" y="${PY + PH - 60}" width="190" height="70" fill="none" stroke="#fff" stroke-opacity=".3" stroke-width="3"/></g>`;
  s += `<rect x="${PX}" y="${PY}" width="${PW}" height="${PH}" rx="28" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="3"/>`;
  // players: keeper at the bottom, forwards at the top
  const n = rows.length, top = PY + 40, bottom = PY + PH - 150, step = n > 1 ? (bottom - top) / (n - 1) : 0;
  let id = 0;
  rows.forEach((row, ri) => {
    const y = bottom - ri * step, gap = PW / row.length;
    row.forEach((p, j) => { const cx = PX + gap * (j + 0.5); s += shirt(cx, y, o.kit, p.no, id++) + pill(p.n, cx, y + 78, Math.min(gap - 8, 260)); });
  });
  // bench and footer
  const benchY = PY + PH + 62;
  if (o.bench?.length) {
    s += share.text(L.bench.toUpperCase(), PX, benchY, { size: 36, fill: '#36d7ff' });
    wrap(o.bench.join(', '), 28, PW).slice(0, 3).forEach((l, i) => { s += share.text(l, PX, benchY + 46 + i * 40, { size: 28, f: 'Barlow', w: 400, fill: '#dfe6f5' }); });
  }
  s += share.text(o.brand || 'Golazo Daily', W - PX, H - 40, { size: 28, f: 'Barlow', w: 600, fill: '#9fb0d8', anchor: 'end' });
  return s + '</svg>';
}
const draw = o => share.draw(svg(o), 88);
module.exports = { svg, draw, shirt };
