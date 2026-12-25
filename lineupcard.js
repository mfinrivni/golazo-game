'use strict';
// A line-up picture (1080 × 1350): the starting 11 on a pitch in their formation, shirts in the club's colours,
// numbers and names, the bench underneath. Drawn with the same SVG → JPEG worker as the share cards.
// both(): the two teams of a game on one pitch (1080 × 1500), for the message before the game.
const share = require('./share');
const W = 1080, H = 1350, PX = 56, PY = 230, PW = W - 2 * PX, PH = 840;
const T = {
  en: { lu2: 'Line-ups', lu: 'Line-up', bench: 'Bench', form: 'formation', vs: 'vs' },
  ru: { lu2: 'Составы', lu: 'Состав', bench: 'Запас', form: 'схема', vs: 'против' },
  uz: { lu2: 'Tarkiblar', lu: 'Tarkib', bench: 'Zaxira', form: 'sxema', vs: '–' },
};
const lum = h => { const n = parseInt(String(h || '#888').slice(1), 16); return (0.299 * (n >> 16 & 255) + 0.587 * (n >> 8 & 255) + 0.114 * (n & 255)) / 255; };
function shirt(x, y, k, no, id) {   // a shirt 84 wide, centred on x, top at y
  const a = k?.a || '#2f7de1', b = k?.b || '#f4f7f2', p = k?.p || 0, s = 1.4, path = 'M18 4 6 12l5 13 6-3v30h26V22l6 3 5-13-12-8c-2 5-6 8-12 8s-10-3-12-8z';
  const stripes = p === 1 ? `<clipPath id="c${id}"><path d="${path}"/></clipPath><g clip-path="url(#c${id})">${[17, 27, 37].map(sx => `<rect x="${sx}" y="0" width="5" height="60" fill="${b}"/>`).join('')}</g>`
    : p === 3 ? `<clipPath id="c${id}"><path d="${path}"/></clipPath><g clip-path="url(#c${id})"><rect x="0" y="22" width="60" height="9" fill="${b}"/></g>` : '';
  const numFill = Math.abs(lum(a) - lum(b)) > 0.35 ? b : lum(a) > 0.55 ? '#0b1446' : '#f4f7f2';
  return `<g transform="translate(${x - 42},${y}) scale(${s})"><path d="${path}" fill="${a}"/>${stripes}<path d="${path}" fill="none" stroke="${lum(a) > 0.8 ? '#13306b' : b}" stroke-width="2.4" stroke-linejoin="round"/>`
    + (no != null && p === 1 ? `<rect x="19" y="23" width="22" height="22" rx="4" fill="${a}"/>` : '')   // stripes: a plain patch under the number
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
const draw = o => share.draw(svg(o), 84);

// ---------- both teams: home from the top, away from the bottom, forwards meet in the middle ----------
const BH = 1500, BY = 176, BPH = 1030, BB = BY + BPH + 26;
const short = n => { const w = String(n).trim().split(/\s+/); return w.length > 1 && w[0].length <= 2 ? w.slice(1).join(' ') : n; };   // "K. Mbappé" → "Mbappé"
function name2(name, cx, y, max) {
  let n = short(name); const size = 23, fits = x => share.tw(x, size, 'Barlow', 600) <= max - 14;
  if (!fits(n)) { const w = n.split(' '); if (w.length > 1) n = w.slice(-1)[0].length > 2 ? w.slice(-1)[0] : w.slice(-2).join(' '); }   // too long: the last name
  const w = Math.min(max, share.tw(n, size, 'Barlow', 600) + 20);
  return `<rect x="${cx - w / 2}" y="${y}" width="${w}" height="32" rx="8" fill="#040c28" fill-opacity=".85"/>` + share.text(n, cx, y + 23.5, { size, f: 'Barlow', w: 600, anchor: 'middle', max: max - 12, min: 0.72 });
}
function bothSvg(o) {
  const L = T[o.lang] || T.en, H1 = BPH / 2; let id = 0;
  let s = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${BH}" viewBox="0 0 ${W} ${BH}"><rect width="${W}" height="${BH}" fill="#071033"/>`;
  s += share.text(`${L.lu2} · ${o.comp}`, W / 2, 56, { size: 32, f: 'Barlow', w: 600, fill: '#36d7ff', anchor: 'middle', max: 900 });
  // names with their shirts left and right, formations underneath
  const top = (t, x, a) => { const d = a === 'start' ? 1 : -1; return `<g transform="translate(${x + d * 34 - 30},76) scale(1.02)">${shirt(42, 0, t.kit, null, 'h' + id++).replace(/translate\([^)]*\) scale\([^)]*\)/, 'scale(1.15)')}</g>` + share.text(t.n.toUpperCase(), x + d * 84, 122, { size: 50, anchor: a, max: 372, min: 0.55 }) + (t.f ? share.text(t.f, x + d * 84, 158, { size: 30, fill: '#ffd23f', anchor: a }) : ''); };
  s += top(o.h, PX, 'start') + top(o.a, W - PX, 'end');
  s += `<clipPath id="pb"><rect x="${PX}" y="${BY}" width="${PW}" height="${BPH}" rx="28"/></clipPath><g clip-path="url(#pb)">`;
  for (let i = 0; i < 12; i++) s += `<rect x="${PX}" y="${BY + i * BPH / 12}" width="${PW}" height="${BPH / 12 + 1}" fill="${i % 2 ? '#0f6b34' : '#127a3c'}"/>`;
  const ln = 'fill="none" stroke="#fff" stroke-opacity=".32" stroke-width="3"';
  s += `<path d="M${PX} ${BY + H1}h${PW}" ${ln}/><circle cx="${W / 2}" cy="${BY + H1}" r="92" ${ln}/><rect x="${W / 2 - 220}" y="${BY - 10}" width="440" height="130" ${ln}/><rect x="${W / 2 - 220}" y="${BY + BPH - 120}" width="440" height="130" ${ln}/></g>`;
  s += `<rect x="${PX}" y="${BY}" width="${PW}" height="${BPH}" rx="28" fill="none" stroke="#fff" stroke-opacity=".25" stroke-width="3"/>`;
  const team = (t, down) => {   // down: this team starts at the top and plays downwards
    const rows = t.rows.filter(r => r.length), n = rows.length, room = H1 - 12, h = 92, step = n > 1 ? (room - h) / (n - 1) : 0; let r = '';
    rows.forEach((row, i) => { const y = down ? BY + 8 + i * step : BY + BPH - h - 8 - i * step, gap = PW / row.length, R = down ? [...row].reverse() : row;
      R.forEach((p, j) => { const cx = PX + gap * (j + .5); r += `<g transform="translate(${cx},${y}) scale(.72) translate(${-cx},${-y})">${shirt(cx, y, t.kit, p.no, 'b' + id++)}</g>` + name2(p.n, cx, y + 58, Math.min(gap - 6, 236)); }); });
    return r;
  };
  s += team(o.h, true) + team(o.a, false);
  // the two benches side by side
  const half = PW / 2 - 14; let low = 0;
  [[o.h, PX], [o.a, PX + PW / 2 + 14]].forEach(([t, x]) => {
    if (!t.bench?.length) return; s += share.text(L.bench.toUpperCase(), x, BB + 34, { size: 30, fill: '#36d7ff' });
    const all = wrap(t.bench.map(short).join(', '), 24, half), ls = all.slice(0, 5); if (all.length > 5) ls[4] = ls[4].replace(/,?\s*$/, '…'); ls.forEach((l, i) => { s += share.text(l, x, BB + 68 + i * 30, { size: 23, f: 'Barlow', w: 600, fill: '#dfe6f5', max: half, min: .8 }); }); low = Math.max(low, ls.length);
  });
  s += share.text(o.brand || 'Golazo Daily', W / 2, BH - 28, { size: 27, f: 'Barlow', w: 600, fill: '#9fb0d8', anchor: 'middle' });
  return s + '</svg>';
}
const both = o => share.draw(bothSvg(o), 84);
module.exports = { svg, draw, shirt, bothSvg, both };
