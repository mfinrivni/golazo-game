'use strict';
// Result pictures to share: a 1080 × 1350 card for chats and a 1080 × 1920 one for stories.
// The server draws them from results it saved itself, so a picture can never show a made-up score.
// SVG → resvg (WebAssembly, nothing to compile) → JPEG (mozjpeg: half the size of an ordinary one; jpeg-js if it is missing). The drawing runs in a worker thread,
// so the game never pauses while a picture is made. Fonts in /fonts: Barlow and Fira Sans (SIL Open Font License).
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');

// ---------- worker thread: turns SVG into JPEG ----------
if (!isMainThread) {
  (async () => {
    if (workerData?.small) try { require('v8').setFlagsFromString('--liftoff-only'); } catch {}   // half the memory; a picture takes a little longer
    const { Resvg, initWasm } = require('@resvg/resvg-wasm'), jpeg = require('jpeg-js');
    await initWasm(fs.readFileSync(require.resolve('@resvg/resvg-wasm/index_bg.wasm')));
    const dir = path.join(__dirname, 'fonts');
    const fonts = fs.readdirSync(dir).filter(f => f.endsWith('.ttf')).sort().map(f => new Uint8Array(fs.readFileSync(path.join(dir, f))));
    let moz = null; try { const m = await import('@jsquash/jpeg/encode.js'); await m.init(await WebAssembly.compile(fs.readFileSync(require.resolve('@jsquash/jpeg/codec/enc/mozjpeg_enc.wasm')))); moz = m.default; } catch { console.warn('Share pictures: @jsquash/jpeg is not installed, so they are twice as big (npm install)'); }
    parentPort.on('message', async ({ id, svg, q, w }) => {   // q: quality · w: another width than the drawing's own
      try {
        const r = new Resvg(svg, { ...(w ? { fitTo: { mode: 'width', value: w } } : {}), font: { fontBuffers: fonts, loadSystemFonts: false, defaultFontFamily: 'Barlow' } });
        const img = r.render(), data = img.pixels, size = { width: img.width, height: img.height }; img.free(); r.free(); let buf = null;
        if (moz) try { buf = new Uint8Array(await moz({ data: new Uint8ClampedArray(data.buffer, data.byteOffset, data.byteLength), ...size }, { quality: q || 78 })); } catch {}
        parentPort.postMessage({ id, buf: buf || jpeg.encode({ data, ...size }, Math.min(92, (q || 78) + 7)).data });
      } catch (e) { parentPort.postMessage({ id, error: e.message }); }
    });
    parentPort.postMessage({ ready: true });
  })().catch(e => parentPort.postMessage({ fatal: e.message }));
  return;
}

// ---------- main thread ----------
const W = 1080, H = 1350, SH = 1920, OFF = 330, FOOT = 1160;
const C = { pitch: '#1d5c36', stripe: '#22683d', chalk: '#f4f7f2', gold: '#ffd23f', ink: '#10261a', dim: '#cfe2d6', ok: '#3ddc84', amber: '#f0a830', red: '#ff6b5f', night: '#06170d' };
const VERSION = 5;   // change this when the design changes, so old pictures are drawn again

const L = {
  en: { pg: 'Games', pgo: 'Goals', pas: 'Assists', pga: 'G + A', pby: 'shared this with you', pgm: 'Goals per game', pcl: 'Champions League goals', prk: '#{n} scorer · {c}', versus: 'Who is better?', ppos: { GK: 'Goalkeeper', DEF: 'Defender', MID: 'Midfielder', FWD: 'Forward' }, page: '{n} years old', pseas: 'This season', pcta: 'See more players', plook: 'See his page', vlook: 'Compare them', week: 'My week', wbest: 'Best goal:', wfr: 'Among friends:', wall: 'Among all players:', wof: '#{r} of {n}', wd: ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'], fin: { 'Tap-in': 'Tap-in', Volley: 'Volley', Screamer: 'Screamer', 'Top corner': 'Top corner' }, daily: 'Daily match', wordle: 'Footballer Wordle', grid: 'Football Grid', pen: 'Penalties', fk: 'Free kicks', pen3d: 'Penalty 3D', fk3d: 'Free kick 3D', gk: 'Goalkeeper', gk3d: 'Goalkeeper 3D', keepy: 'Keepie-uppie', battle: 'Club battle', ranked: 'Ranked battle', draft: 'Draft cup', cup: 'Golazo Cup', duel: 'Penalty duel',
    pts: ['pt', 'pts'], goals: ['goal', 'goals'], saves: ['save', 'saves'], touches: ['touch', 'touches'], who: 'Who am I?', clue: ['clue', 'clues'], whoNo: 'not found', cta: 'Can you beat me?', win: 'WIN', draw: 'DRAW', loss: 'LOSS', champs: 'CHAMPIONS', best: 'New best!', bestN: 'Best: {n}', streak: '{n}-day streak', rank: '#{r} today out of {n} players', motm: 'Man of the match: {n}', pens: '{a}–{b} on penalties', solved: 'Solved in {n}', lost: 'Not today', perfect: 'Perfect grid!', draftW: 'Won {w} of {n}', free: 'Free football games in Telegram, every day', play: 'Play Golazo Daily', months: 'en-GB' },
  ru: { pg: 'Матчи', pgo: 'Голы', pas: 'Передачи', pga: 'Гол + пас', pby: 'делится с тобой', pgm: 'Голов за матч', pcl: 'Голы в Лиге чемпионов', prk: '{n}-е место по голам · {c}', versus: 'Кто лучше?', ppos: { GK: 'Вратарь', DEF: 'Защитник', MID: 'Полузащитник', FWD: 'Нападающий' }, page: 'возраст: {n}', pseas: 'Этот сезон', pcta: 'Другие игроки', plook: 'Открыть его страницу', vlook: 'Сравнить их', week: 'Моя неделя', wbest: 'Лучший гол:', wfr: 'Среди друзей:', wall: 'Среди всех:', wof: '{r} место из {n}', wd: ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'], fin: { 'Tap-in': 'Добивание', Volley: 'С лёта', Screamer: 'Пушка', 'Top corner': 'В девятку' }, daily: 'Матч дня', wordle: 'Футбольный Wordle', grid: 'Футбольная сетка', pen: 'Пенальти', fk: 'Штрафные', pen3d: 'Пенальти 3D', fk3d: 'Штрафной 3D', gk: 'Вратарь', gk3d: 'Вратарь 3D', keepy: 'Чеканка', battle: 'Битва клубов', ranked: 'Рейтинговая битва', draft: 'Кубок драфта', cup: 'Кубок Golazo', duel: 'Дуэль пенальти',
    pts: ['очко', 'очка', 'очков'], goals: ['гол', 'гола', 'голов'], saves: ['сейв', 'сейва', 'сейвов'], touches: ['касание', 'касания', 'касаний'], who: 'Кто я?', clue: ['подсказка', 'подсказки', 'подсказок'], whoNo: 'не угадан', cta: 'Сможешь лучше?', win: 'ПОБЕДА', draw: 'НИЧЬЯ', loss: 'ПОРАЖЕНИЕ', champs: 'ЧЕМПИОНЫ', best: 'Новый рекорд!', bestN: 'Рекорд: {n}', streak: 'Серия: {n} дн.', rank: '#{r} сегодня из {n}', motm: 'Игрок матча: {n}', pens: '{a}–{b} по пенальти', solved: 'С {n}-й попытки', lost: 'Не сегодня', perfect: 'Вся сетка!', draftW: 'Побед: {w} из {n}', free: 'Бесплатные футбольные игры в Telegram каждый день', play: 'Играть в Golazo Daily', months: 'ru' },
  uz: { pg: 'O‘yinlar', pgo: 'Gollar', pas: 'Assistlar', pga: 'Gol + assist', pby: 'siz bilan ulashdi', pgm: 'Har o‘yinga gol', pcl: 'Chempionlar ligasi gollari', prk: 'Gollar bo‘yicha {n}-o‘rin · {c}', versus: 'Kim zo‘r?', ppos: { GK: 'Darvozabon', DEF: 'Himoyachi', MID: 'Yarim himoyachi', FWD: 'Hujumchi' }, page: '{n} yosh', pseas: 'Shu mavsum', pcta: 'Boshqa futbolchilar', plook: 'Sahifasini ochish', vlook: 'Ularni solishtirish', week: 'Mening haftam', wbest: 'Eng zo‘r gol:', wfr: 'Do‘stlar orasida:', wall: 'Hamma orasida:', wof: '{n} tadan {r}-o‘rin', wd: ['Du', 'Se', 'Cho', 'Pay', 'Ju', 'Sha', 'Yak'], fin: { 'Tap-in': 'Yaqindan', Volley: 'Havodan', Screamer: 'Kuchli zarba', 'Top corner': 'To‘qqizlik' }, daily: 'Kun o‘yini', wordle: 'Futbol Wordle', grid: 'Futbol to‘ri', pen: 'Penaltilar', fk: 'Jarima zarbalari', pen3d: 'Penalti 3D', fk3d: 'Jarima zarbasi 3D', gk: 'Darvozabon', gk3d: 'Darvozabon 3D', keepy: 'Jonglyor', battle: 'Klublar jangi', ranked: 'Reyting jangi', draft: 'Draft kubogi', cup: 'Golazo kubogi', duel: 'Penalti dueli',
    pts: ['ochko'], goals: ['gol'], saves: ['seyv'], touches: ['zarba'], who: 'Men kimman?', clue: ['ishora'], whoNo: 'topilmadi', cta: 'Mendan o‘zib ketasanmi?', win: 'G‘ALABA', draw: 'DURANG', loss: 'MAG‘LUBIYAT', champs: 'CHEMPIONLAR', best: 'Yangi rekord!', bestN: 'Rekord: {n}', streak: '{n} kunlik seriya', rank: 'Bugun {n} kishidan #{r}', motm: 'Match o‘yinchisi: {n}', pens: 'Penaltilarda {a}–{b}', solved: '{n}-urinishda', lost: 'Bugun emas', perfect: 'To‘liq to‘r!', draftW: '{n} tadan {w} g‘alaba', free: 'Har kuni Telegram’da bepul futbol o‘yinlari', play: 'Golazo Daily o‘ynash', months: 'uz-Latn' },
};
const fill = (s, o) => String(s).replace(/\{(\w+)\}/g, (_, k) => o[k] ?? '');
// a unit after a number: English 1 goal / 2 goals; Russian 1 гол / 2 гола / 5 голов; Uzbek has one form
function unit(forms, n) {
  if (!Array.isArray(forms)) return forms; n = Math.abs(n);
  if (forms.length === 3) { const a = n % 10, b = n % 100; return forms[a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 12 || b > 14) ? 1 : 2]; }
  return forms[n === 1 ? 0 : forms.length - 1];
}

// ---------- the art from the game itself: faces, Golo ----------
let A = null; const GOLO = {};   // GOLO: the 3D Golo pictures (art3d/<pose>.png, rendered from public/golo3d.js)
function loadArt() {
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', 'art.js'), 'utf8'), ctx); A = ctx.window.GolazoArt;
  const dir = path.join(__dirname, 'art3d');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f.endsWith('.png')) GOLO[f.slice(0, -4)] = fs.readFileSync(path.join(dir, f)).toString('base64');
}
const goloArt = (pose, x, y, w) => (GOLO[pose] || GOLO.wave
  ? `<image href="data:image/png;base64,${GOLO[pose] || GOLO.wave}" x="${x}" y="${y}" width="${w}" height="${w}"/>`
  : `<svg x="${x}" y="${y}" width="${w}" height="${w}" viewBox="0 0 200 200">${A.mascotArt(pose)}</svg>`);

// ---------- text: measured from the font files, so long names shrink to fit instead of running off the card ----------
const MET = {}, CYR = /[\u0400-\u04FF]/;
function loadMetrics() {
  const m = JSON.parse(fs.readFileSync(path.join(__dirname, 'fonts', 'metrics.json'), 'utf8'));
  for (const [k, runs] of Object.entries(m)) { const d = MET[k] = new Map(); for (const [s, ws] of runs) ws.forEach((w, i) => d.set(s + i, w)); }
}
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
function face(s, f, w) {   // Cyrillic text is set in Fira Sans, which has it; everything else in Barlow
  if (!CYR.test(s)) return [f, w];
  return ['Fira Sans Extra Condensed', Math.max(600, w)];
}
function tw(s, size, f = 'Barlow Condensed', w = 800) {
  const [F, W8] = face(s, f, w), d = MET[`${F}|${W8}`] || MET[`${F}|600`]; let t = 0;
  for (const ch of String(s)) t += d?.get(ch.codePointAt(0)) ?? 560;
  return t / 1000 * size;
}
function text(s, x, y, o = {}) {
  s = String(s); let size = o.size || 40;
  const f = o.f || 'Barlow Condensed', w0 = o.w || 800, [F, W8] = face(s, f, w0);
  if (o.max && tw(s, size, f, w0) > o.max) {
    size = Math.max(size * (o.min || 0.6), size * o.max / tw(s, size, f, w0));
    if (tw(s, size, f, w0) > o.max + 0.5) { let b = s; while (b.length > 1 && tw(b + '…', size, f, w0) > o.max) b = b.slice(0, -1); s = b.trimEnd() + '…'; }
  }
  return `<text x="${x}" y="${y}" font-family="${F}" font-weight="${W8}" font-size="${size.toFixed(1)}" fill="${o.fill || C.chalk}"${o.anchor ? ` text-anchor="${o.anchor}"` : ''}${o.op ? ` fill-opacity="${o.op}"` : ''}${o.tr ? ` transform="${o.tr}"` : ''}>${esc(s)}</text>`;
}
// Names come from Telegram and can hold anything: keep the letters our fonts have (Latin, Cyrillic), drop emoji and the rest
function cleanName(s, fb = 'Player') {
  const t = String(s || '').normalize('NFC').replace(/[^\u0020-\u024F\u0300-\u036F\u0400-\u04FF\u2018\u2019\u02BB\u02BC]/g, '').replace(/\s+/g, ' ').trim().slice(0, 28);
  return /[\p{L}\p{N}]/u.test(t) ? t : fb;
}
function dateLabel(d, S) {
  try { return new Intl.DateTimeFormat(S.months, { day: 'numeric', month: 'short', timeZone: 'UTC' }).format(new Date(d + 'T12:00:00Z')).replace('.', ''); } catch { return d; }
}

// ---------- club badges: the same drawing as in the game ----------
const COLORS = ['#ffd23f', '#e8453c', '#2f7de1', '#f4f7f2', '#9b5de5', '#ff8c42'];
const initials = n => n.split(' ').filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('');
const LIGHTC = [0, 3, 5];
function shade(hex, amt) {
  const n = parseInt(hex.slice(1), 16), f = c => Math.max(0, Math.min(255, Math.round(amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map(f).map(v => v.toString(16).padStart(2, '0')).join('');
}
const SHIELD_D = 'M28 2 52 9v21c0 16-11 26-24 32C15 56 4 46 4 30V9z';
let SHN = 0;
const KITC = ['#ffd23f', '#e8453c', '#2f7de1', '#f4f7f2', '#9b5de5', '#ff8c42', '#15181c', '#1f8a4f', '#13306b', '#7a1f2b', '#6ec6ff', '#ff5fa2', '#c9a227', '#8a939b', '#00a6a6', '#3ddc84'];
const isLight = h => { const n = parseInt(String(h).slice(1), 16); return ((n >> 16) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000 > 150; };
const CREST_D = [SHIELD_D, 'M28 5a27 27 0 1 0 .01 0z', 'M5 4h46v25c0 15-10 26-23 32C15 55 5 44 5 29z', 'M28 2 53 11l-3 26c-2 12-11 19-22 25C17 56 8 49 6 37L3 11z'];
const CREST_SYM = ['',
  '<circle cx="12" cy="12" r="10" fill="#fff" stroke="#06170d" stroke-width="1.6"/><path d="M12 7l4 3-1.5 4.5h-5L8 10z" fill="#06170d"/><path d="M12 7V2.5M16 10l4.3-1.4M14.5 14.5l2.6 3.8M9.5 14.5l-2.6 3.8M8 10 3.7 8.6" stroke="#06170d" stroke-width="1.3" fill="none"/>',
  '<path d="M12 1.8l3 6.4 7 .8-5.2 4.8 1.4 6.9L12 17.2l-6.2 3.5 1.4-6.9L2 9l7-.8z"/>',
  '<path d="M2 17.5 3.5 6l5 5L12 3l3.5 8 5-5L22 17.5z"/><rect x="2" y="19" width="20" height="3" rx="1"/>',
  '<path d="M14 1 4 14h7l-2 9 11-14h-7z"/>',
  '<path d="M12 1c1 5 7 7 7 14a7 7 0 0 1-14 0c0-4 2-6 4-8 0 3 1 4 2.5 4C11 8 10 5 12 1z"/>',
  '<path d="M3 22V8h3v3h3V8h2v3h2V8h2v3h3V8h3v14h-7v-5a2 2 0 0 0-4 0v5z"/>',
  '<path d="M12 9.5C10 5.5 6 3.5 1 3.5c2 4 4 7 8 8-3 1-5 3-6 6 3-1 6-1 8 1h2c2-2 5-2 8-1-1-3-3-5-6-6 4-1 6-4 8-8-5 0-9 2-11 6z"/><circle cx="12" cy="11.5" r="2.2"/>'];
function crestOf(tm) {   // the badge: the saved design, or one made from the club colour (how badges looked before)
  if (tm?.crest) { const c = tm.crest; return { s: c.s || 0, a: KITC[c.a] || KITC[2], b: KITC[c.b] || '#f4f7f2', p: c.p || 0, y: c.y || 0, t: c.t ?? initials(tm.name || '') }; }
  const c = tm?.color ?? 2, a = COLORS[c] || '#2f7de1';
  return { s: 0, a, b: shade(a, LIGHTC.includes(c) ? -0.16 : 0.18), p: c % 2 === 0 ? 1 : 3, y: 0, t: initials(tm?.name || '') };
}
function crestPat(p, b) {
  return p === 1 ? [9, 25, 41].map(x => `<rect x="${x}" width="7" height="64" fill="${b}"/>`).join('')
    : p === 2 ? `<rect x="28" width="28" height="64" fill="${b}"/>`
    : p === 3 ? `<path d="M-8 50 58-8 70 4 4 62z" fill="${b}"/>`
    : p === 4 ? `<path d="M0 20 28 38 56 20v14L28 52 0 34z" fill="${b}"/>`
    : p === 5 ? `<rect x="28" width="28" height="32" fill="${b}"/><rect y="32" width="28" height="32" fill="${b}"/>` : '';
}
function crestDraw(cr, w = 60) {
  const id = 'csh' + (++SHN), D = CREST_D[cr.s] || SHIELD_D, light = isLight(cr.a), ink = light ? '#10261a' : '#f4f7f2';
  const sym = CREST_SYM[cr.y] ? `<g transform="translate(17 ${cr.t ? 9 : 19}) scale(.92)" fill="${ink}" stroke="${light ? 'none' : 'rgba(6,23,13,.35)'}" stroke-width=".8">${CREST_SYM[cr.y]}</g>` : '';
  const txt = cr.t ? `<text x="28" y="${sym ? 53 : 39}" text-anchor="middle" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-size="${sym ? 13 : cr.t.length > 2 ? 16 : 19}" fill="${ink}" stroke="${light ? 'rgba(255,255,255,.55)' : 'rgba(6,23,13,.55)'}" stroke-width="3" paint-order="stroke">${esc(cr.t)}</text>` : '';
  return `<svg viewBox="0 0 56 64" width="${w}" height="${Math.round(w * 64 / 56)}" aria-hidden="true"><defs><clipPath id="${id}"><path d="${D}"/></clipPath></defs>
    <path d="${D}" fill="#000" opacity=".35" transform="translate(0 3)"/>
    <g clip-path="url(#${id})"><rect width="56" height="64" fill="${cr.a}"/>${crestPat(cr.p, cr.b)}<rect width="56" height="20" fill="#fff" opacity=".13"/></g>
    <path d="${D}" fill="none" stroke="#f4f7f2" stroke-width="2.6" stroke-linejoin="round"/>${sym}${txt}</svg>`;
}

// ---------- small drawings ----------
function ball(cx, cy, r, op) {
  return `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) scale(${(r / 50).toFixed(3)})"${op ? ` opacity="${op}"` : ''}><circle r="47" fill="#fff" stroke="${C.ink}" stroke-width="6"/><path d="M0-16 15-5 9 13H-9L-15-5z" fill="${C.ink}"/><path d="M0-16V-45M15-5 43-13M9 13 26 37M-9 13-26 37M-15-5-43-13" stroke="${C.ink}" stroke-width="5"/></g>`;
}
function glove(cx, cy, s, rot = 0) {   // Golo's goalkeeper glove
  return `<g transform="translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${rot}) scale(${(s / 50).toFixed(3)})"><path d="M-20 24V-10c0-6 3-9 7-9v-14c0-5 3-8 7-8s7 3 7 8v-4c0-5 3-8 7-8s7 3 7 8v6c4 0 7 3 7 8v23l7-7c3-3 8-3 10 0s2 7-1 10L14 26z" fill="#2fbf71" stroke="${C.ink}" stroke-width="5" stroke-linejoin="round"/><rect x="-23" y="22" width="40" height="15" rx="4" fill="${C.gold}" stroke="${C.ink}" stroke-width="5"/></g>`;
}
function cross(cx, cy, r) {
  return `<g stroke="${C.red}" stroke-width="${Math.max(4, r / 4)}" stroke-linecap="round"><circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.night}" fill-opacity=".55"/><path d="M${cx - r * .45} ${cy - r * .45}L${cx + r * .45} ${cy + r * .45}M${cx + r * .45} ${cy - r * .45}L${cx - r * .45} ${cy + r * .45}"/></g>`;
}
function goalFrame(x, y, w, h, post, net = 'net') {
  return `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${C.night}" fill-opacity=".28"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#${net})"/>
  <path d="M${x - w * .06} ${y + h}H${x + w * 1.06}" stroke="${C.chalk}" stroke-opacity=".5" stroke-width="${post * .45}" stroke-linecap="round"/>
  <path d="M${x} ${y + h}V${y}H${x + w}V${y + h}" fill="none" stroke="${C.chalk}" stroke-width="${post}" stroke-linejoin="round" stroke-linecap="round"/>`;
}
function bigScore(main, unit, y, size, S, extra = {}) {   // "84 pts": the number in chalk, the unit in gold right after it
  const nw = tw(main, size);
  return text(main, 60, y, { size, fill: extra.fill || C.chalk }) + (unit ? text(unit, 60 + nw + size * 0.07, y, { size: size * 0.3, fill: C.gold, max: 960 - nw - 40 }) : '');
}
function avatarDisc(cx, cy, r, seed, shirt, id) {
  return `<clipPath id="${id}"><circle cx="${cx}" cy="${cy}" r="${r - 4}"/></clipPath><circle cx="${cx}" cy="${cy}" r="${r}" fill="${C.ink}" stroke="${C.chalk}" stroke-width="${Math.max(5, r / 12)}"/>
  <g clip-path="url(#${id})"><svg x="${cx - r * 1.17}" y="${cy - r * 1.1}" width="${r * 2.34}" height="${r * 2.34}" viewBox="0 0 100 100">${A.faceArt(seed, shirt)}</svg></g>`;
}
function stamp(word, cx, cy, kind, S) {
  const size = 76, wd = tw(word, size) + 70, bg = kind === 'win' || kind === 'champs' ? C.gold : kind === 'loss' ? C.red : 'none';
  return `<g transform="rotate(-5 ${cx} ${cy})"><rect x="${cx - wd / 2}" y="${cy - 56}" width="${wd}" height="100" rx="10" fill="${bg}" stroke="${bg === 'none' ? C.chalk : C.ink}" stroke-width="6"/>${text(word, cx, cy + 26, { size, anchor: 'middle', fill: bg === 'none' ? C.chalk : C.ink })}</g>`;
}

// ---------- what each game's picture shows ----------
const SHOT_SPOT = { T: [0.85, 0.2], S: [0.2, 0.3], V: [0.62, 0.5], P: [0.47, 0.8] };
const CLN = { PL: 'Premier League', PD: 'LaLiga', SA: 'Serie A', BL1: 'Bundesliga', FL1: 'Ligue 1', CL: 'Champions League' };
const kitArt = (k, cx, y, sc, no, id) => `<g transform="translate(${cx} ${y}) scale(${sc})">${require('./lineupcard').shirt(0, 0, k, no, id)}</g>`;   // a shirt in the club's colours: no badges, no photos
const dash = v => (v == null ? '–' : String(v));
const HERO = {
  player(d, S) {   // one player: shirt, club, four big numbers, his best place among the scorers
    let s = kitArt(d.k, 178, 306, 2.7, d.no, 'pl') + text(d.t, 340, 396, { size: 78, max: 680 });
    s += text([S.ppos[d.pos], d.age ? fill(S.page, { n: d.age }) : ''].filter(Boolean).join(' · '), 342, 452, { size: 42, f: 'Barlow', w: 600, fill: C.dim, max: 670 });
    s += text(S.pseas, 342, 512, { size: 42, f: 'Barlow', w: 600, fill: C.gold, max: 670 });
    [[S.pg, d.mp], [S.pgo, d.g], [S.pas, d.a], [S.pga, d.ga]].forEach(([l, v], i) => {
      const x = 60 + i * 244; s += `<rect x="${x}" y="592" width="228" height="196" rx="24" fill="${C.night}" fill-opacity=".72" stroke="${C.chalk}" stroke-opacity=".18" stroke-width="3"/>` + text(dash(v), x + 114, 704, { size: 112, anchor: 'middle', fill: i === 1 ? C.gold : C.chalk, max: 210 }) + text(l, x + 114, 758, { size: 34, f: 'Barlow', w: 600, fill: C.dim, anchor: 'middle', max: 206, min: 0.5 });
    });
    if (d.best) s += text(fill(S.prk, { n: d.best.rg, c: CLN[d.best.c] }), 62, 862, { size: 46, fill: C.gold, max: 640 });
    return { svg: s, pose: d.g >= 10 ? 'fire' : d.g >= 4 ? 'golazo' : 'thumbs' };
  },
  versus(d, S) {   // two players side by side; the better number is gold
    const [a, b] = d.p; let s = kitArt(a.k, 200, 300, 1.9, a.no, 'va') + kitArt(b.k, 880, 300, 1.9, b.no, 'vb') + text('VS', 540, 408, { size: 104, anchor: 'middle', fill: C.gold });
    s += text(a.n, 60, 534, { size: 58, max: 470, min: 0.5 }) + text(b.n, 1020, 534, { size: 58, max: 470, min: 0.5, anchor: 'end' });
    s += text(a.t, 61, 578, { size: 34, f: 'Barlow', w: 600, fill: C.dim, max: 440 }) + text(b.t, 1020, 578, { size: 34, f: 'Barlow', w: 600, fill: C.dim, max: 440, anchor: 'end' });
    [[S.pgo, a.g, b.g], [S.pas, a.a, b.a], [S.pg, a.mp, b.mp, 1], [S.pgm, a.gpm, b.gpm, 0, 1]].forEach(([l, x, y, plain, dec], i) => {
      const f = v => (v != null && dec ? v.toFixed(2) : dash(v)), Y = 612 + i * 62, win = plain || x == null || y == null || x === y ? 0 : x > y ? 1 : 2;
      s += `<rect x="60" y="${Y}" width="960" height="54" rx="12" fill="${C.night}" fill-opacity="${i % 2 ? '.5' : '.72'}"/>` + text(f(x), 88, Y + 43, { size: 48, fill: win === 1 ? C.gold : C.chalk }) + text(f(y), 992, Y + 43, { size: 48, fill: win === 2 ? C.gold : C.chalk, anchor: 'end' }) + text(l, 540, Y + 39, { size: 34, f: 'Barlow', w: 600, fill: C.dim, anchor: 'middle', max: 560 });
    });
    return { svg: s, pose: 'think' };
  },
  daily(d, S) {   // the score, then the 7 answers drawn as 7 shots on goal: a rare answer flies into the top corner
    let s = bigScore(String(d.total), unit(S.pts, d.total), 590, 330, S);
    if (d.rank) s += text(fill(S.rank, { r: d.rank, n: d.of }), 62, 668, { size: 42, f: 'Barlow', w: 600, fill: C.dim, max: 900 });
    const marks = String(d.marks || '').padEnd(7, '-').slice(0, 7).split(''), gw = 124, gh = 86, gap = (960 - 7 * gw) / 6;
    marks.forEach((m, i) => {
      const x = 60 + i * (gw + gap), y = 742;
      s += `<g${m === '-' ? ' opacity=".4"' : ''}>${goalFrame(x, y, gw, gh, 7, 'netS')}</g>`;
      if (SHOT_SPOT[m]) { const [fx, fy] = SHOT_SPOT[m], bx = x + fx * gw, by = y + fy * gh; if (m === 'T') s += `<circle cx="${bx}" cy="${by}" r="27" fill="${C.gold}" fill-opacity=".45"/>`; s += ball(bx, by, 16); }
      else if (m === 'M') s += ball(x + gw + 4, y - 18, 14, 0.55) + cross(x + gw * 0.5, y + gh * 0.5, 16);
    });
    const good = marks.filter(m => SHOT_SPOT[m]).length;
    return { svg: s, pose: good >= 6 ? 'golazo' : good >= 4 ? 'thumbs' : good >= 2 ? 'think' : 'sad' };
  },
  wordle(d, S) {   // like the real Wordle share: colours only, so the answer stays secret
    const rows = d.rows || [], n = rows.length, L8 = Math.max(4, Math.min(9, d.len || 5));
    let s = bigScore(d.won ? `${n}/${d.tries}` : `X/${d.tries}`, '', 590, 300, S, { fill: d.won ? C.chalk : C.red });
    s += text(d.won ? fill(S.solved, { n }) : S.lost, 62, 668, { size: 44, f: 'Barlow', w: 600, fill: C.dim, max: 470 });
    if (d.streak > 1) s += text(fill(S.streak, { n: d.streak }), 62, 724, { size: 44, f: 'Barlow', w: 600, fill: C.gold, max: 470 });
    const gap = 10, ts = Math.min(62, (412 - (L8 - 1) * gap) / L8), gw = L8 * ts + (L8 - 1) * gap, gh = d.tries * ts + (d.tries - 1) * gap;
    const pw = gw + 56, ph = gh + 56, px = 1020 - pw, py = 300 + (590 - ph) / 2;
    s += `<rect x="${px}" y="${py}" width="${pw}" height="${ph}" rx="24" fill="${C.night}" fill-opacity=".8" stroke="${C.chalk}" stroke-opacity=".25" stroke-width="3"/>`;
    for (let r = 0; r < d.tries; r++) for (let c = 0; c < L8; c++) {
      const v = rows[r]?.[c], x = px + 28 + c * (ts + gap), y = py + 28 + r * (ts + gap);
      s += v ? `<rect x="${x}" y="${y}" width="${ts}" height="${ts}" rx="8" fill="${v === 'g' ? C.ok : v === 'y' ? C.amber : '#3a4a40'}"/>` : `<rect x="${x + 1.5}" y="${y + 1.5}" width="${ts - 3}" height="${ts - 3}" rx="7" fill="none" stroke="${C.chalk}" stroke-opacity=".18" stroke-width="3"/>`;
    }
    return { svg: s, pose: !d.won ? 'sad' : n <= 2 ? 'fire' : n <= 4 ? 'golazo' : 'thumbs' };
  },
  grid(d, S) {   // 3 × 3: each right answer shows a drawn face (made up, so it gives nothing away)
    const got = d.cells.filter(Boolean).length;
    let s = bigScore(`${got}/9`, '', 590, 300, S);
    if (got === 9) s += text(S.perfect, 62, 668, { size: 44, f: 'Barlow', w: 600, fill: C.gold, max: 440 });
    const ts = 128, gap = 14, gw = 3 * ts + 2 * gap, pw = gw + 48, px = 1020 - pw, py = 300 + (590 - pw) / 2;
    s += `<rect x="${px}" y="${py}" width="${pw}" height="${pw}" rx="24" fill="${C.night}" fill-opacity=".8" stroke="${C.chalk}" stroke-opacity=".25" stroke-width="3"/>`;
    d.cells.forEach((pid, i) => {
      const x = px + 24 + (i % 3) * (ts + gap), y = py + 24 + Math.floor(i / 3) * (ts + gap);
      if (!pid) { s += `<rect x="${x + 1.5}" y="${y + 1.5}" width="${ts - 3}" height="${ts - 3}" rx="14" fill="${C.chalk}" fill-opacity=".05" stroke="${C.chalk}" stroke-opacity=".2" stroke-width="3"/>`; return; }
      s += `<clipPath id="gc${i}"><rect x="${x}" y="${y}" width="${ts}" height="${ts}" rx="14"/></clipPath><rect x="${x}" y="${y}" width="${ts}" height="${ts}" rx="14" fill="${C.ok}"/>
      <g clip-path="url(#gc${i})"><svg x="${x + 4}" y="${y + 8}" width="${ts - 8}" height="${ts - 8}" viewBox="0 0 100 100">${A.faceArt(pid, SHIRTS[hashOf(pid) % SHIRTS.length])}</svg></g>`;
    });
    return { svg: s, pose: got === 9 ? 'trophy' : got >= 6 ? 'golazo' : got >= 3 ? 'thumbs' : 'think' };
  },
  who(d, S) {   // the three players of the day: points and clues only, so nobody learns the names from the picture
    let s = bigScore(String(d.total), unit(S.pts, d.total), 570, 310, S);
    d.r.forEach(([pts, k], i) => {
      const x = 60 + i * 330, y = 628, col = pts >= 60 ? C.ok : pts ? C.amber : '#5b6f63';
      s += `<rect x="${x}" y="${y}" width="300" height="200" rx="26" fill="${C.night}" fill-opacity=".82" stroke="${col}" stroke-width="6"/>
      <clipPath id="wc${i}"><rect x="${x + 3}" y="${y + 3}" width="294" height="194" rx="23"/></clipPath><g clip-path="url(#wc${i})"><path d="M${x + 14} ${y + 200}c0-52 26-76 62-76s62 24 62 76z" fill="${col}"/></g><circle cx="${x + 76}" cy="${y + 76}" r="46" fill="${col}"/>`
        + text('?', x + 76, y + 104, { size: 82, anchor: 'middle', fill: C.ink }) + text(pts ? '+' + pts : '0', x + 214, y + 110, { size: 84, anchor: 'middle', fill: pts ? C.chalk : C.dim, max: 150 })
        + text(pts ? `${k} ${unit(S.clue, k)}` : S.whoNo, x + 217, y + 156, { size: 34, f: 'Barlow', w: 600, fill: C.dim, anchor: 'middle', max: 138, min: 0.5 });
    });
    return { svg: s, pose: d.total >= 240 ? 'golazo' : d.total >= 140 ? 'thumbs' : d.total >= 40 ? 'think' : 'sad' };
  },
  shots(d, S) {   // penalties and free kicks: where every shot went
    let s = bigScore(`${d.goals}/${d.n || 5}`, unit(S.goals, d.goals), 520, 250, S);
    const gx = 110, gy = 600, gw = 860, gh = 290;
    s += goalFrame(gx, gy, gw, gh, 16);
    for (const sh of d.seq || []) {
      const x = gx + Math.max(-0.08, Math.min(1.08, sh.x)) * gw, y = gy + Math.max(-0.32, Math.min(1, sh.y)) * gh;
      if (sh.r === 'goal') s += ball(x, y, 30);
      else if (sh.r === 'saved') s += ball(x, y, 28) + glove(x + 18, y - 12, 34, 20);
      else if (sh.r === 'post') s += `<g stroke="${C.gold}" stroke-width="6" stroke-linecap="round"><path d="M${x - 44} ${y - 30}l-14-10M${x - 48} ${y}h-18M${x - 44} ${y + 30}l-14 10"/></g>` + ball(x, y, 28);
      else if (sh.r === 'wall') s += `<g opacity=".8">${ball(x, y, 26)}</g><rect x="${x - 34}" y="${y + 18}" width="68" height="16" rx="5" fill="${C.chalk}" stroke="${C.ink}" stroke-width="4"/>`;
      else s += ball(x, y, 26, 0.6) + cross(x + 30, y - 22, 16);
    }
    return { svg: s, pose: d.goals >= 5 ? 'golazo' : d.goals >= 3 ? 'thumbs' : d.goals >= 1 ? 'think' : 'nooo' };
  },
  saves(d, S) {   // goalkeeper: a glove where you saved it, the ball in the net where you didn't
    let s = bigScore(`${d.saves}/${d.n || 5}`, unit(S.saves, d.saves), 520, 250, S);
    const gx = 110, gy = 600, gw = 860, gh = 290;
    s += goalFrame(gx, gy, gw, gh, 16);
    for (const sh of d.seq || []) {
      const x = gx + Math.max(0.04, Math.min(0.96, sh.x)) * gw, y = gy + Math.max(0.08, Math.min(0.92, sh.y)) * gh;
      s += sh.s ? glove(x, y, 46, sh.x < 0.5 ? -24 : 24) : `<circle cx="${x}" cy="${y}" r="38" fill="none" stroke="${C.red}" stroke-width="6"/>` + ball(x, y, 28);
    }
    return { svg: s, pose: d.saves >= 4 ? 'save' : d.saves >= 2 ? 'thumbs' : 'sad' };
  },
  keepy(d, S) {
    const num = String(d.score), size = num.length > 3 ? 330 : 400;
    let s = text(num, 60, 640, { size }) + text(unit(S.touches, d.score), 66, 738, { size: 92, fill: C.gold, max: 560 });
    if (d.newBest) {
      const bw = tw(S.best, 58) + 56, bx = 60 + tw(num, size) + 36, by = 380;
      s += `<g transform="rotate(-7 ${bx + bw / 2} ${by})"><rect x="${bx}" y="${by - 50}" width="${bw}" height="88" rx="10" fill="${C.gold}" stroke="${C.ink}" stroke-width="6"/>${text(S.best, bx + bw / 2, by + 16, { size: 58, anchor: 'middle', fill: C.ink })}</g>`;
    } else if (d.best) s += text(fill(S.bestN, { n: d.best }), 62, 806, { size: 44, f: 'Barlow', w: 600, fill: C.dim });
    s += `<path d="M752 820C760 640 800 560 846 520S920 430 936 330" fill="none" stroke="${C.chalk}" stroke-opacity=".35" stroke-width="6" stroke-dasharray="2 18" stroke-linecap="round"/>`;
    s += ball(752, 820, 22, 0.45) + ball(846, 520, 32, 0.7) + ball(936, 318, 46);
    return { svg: s, pose: d.newBest ? 'fire' : d.score >= 30 ? 'golazo' : 'thumbs' };
  },
  week(d, S, I) {   // the week: points, a bar for every day, the best goal and the place among friends
    let s = bigScore(String(d.total), unit(S.pts, d.total), 510, 240, S), y = 586;
    const gold = (a, b) => { s += text(a, 62, y, { size: 42, f: 'Barlow', w: 600, fill: C.dim }) + text(b, 62 + tw(a, 42, 'Barlow', 600) + 16, y, { size: 46, fill: C.chalk, max: 900 - tw(a, 42, 'Barlow', 600) }); y += 58; };
    if (d.best) gold(S.wbest, d.best.a ? `${d.best.a} (${S.fin[d.best.l] || d.best.l})` : S.fin[d.best.l] || d.best.l);
    if (d.fr) gold(S.wfr, fill(S.wof, d.fr)); else if (d.all.n > 1) gold(S.wall, fill(S.wof, d.all));
    const top = Math.max(...d.days, 1), bw = 104, gap = (960 - 7 * bw) / 6, y0 = 836, hh = 112, bi = d.days.indexOf(top);
    d.days.forEach((v, i) => {
      const x = 60 + i * (bw + gap), h = v ? Math.max(14, v / top * hh) : 8;
      s += `<rect x="${x}" y="${y0 - h}" width="${bw}" height="${h}" rx="${Math.min(12, h / 2)}" fill="${!v ? C.night : i === bi ? C.gold : C.chalk}" fill-opacity="${!v ? 0.5 : i === bi ? 1 : 0.85}"/>`;
      if (v) s += text(v, x + bw / 2, y0 - h - 10, { size: 36, anchor: 'middle', fill: i === bi ? C.gold : C.chalk });
      s += text(S.wd[i], x + bw / 2, y0 + 38, { size: 32, f: 'Barlow', w: 600, anchor: 'middle', fill: C.dim });
    });
    return { svg: s, pose: d.fr?.r === 1 || d.n >= 5 ? 'golazo' : d.n >= 3 ? 'thumbs' : 'wave' };
  },
  match(d, S, I) {   // battle, draft, cup, duel: two badges (or two faces) and the score
    if (d.champion) {
      let s = `<g transform="translate(${540 - 130} 296)">${crestDraw(crestOf(d.me), 260)}</g>`;
      s += text(cleanName(d.me.name, 'Club'), 540, 680, { size: 66, anchor: 'middle', max: 900 });
      s += stamp(S.champs, 540, 790, 'champs', S);
      return { svg: s, pose: 'trophy' };
    }
    const emblem = (side, cx) => d.faces ? avatarDisc(cx, 440, 124, side.seed, shirtOf(side.seed), 'mf' + cx) : `<g transform="translate(${cx - 120} 306)">${crestDraw(crestOf(side), 240)}</g>`;
    let s = emblem(d.me, 230) + emblem(d.opp, 850);
    const big = Math.max(d.gm, d.go) >= 10 ? 150 : 200;
    s += text(d.gm, 492, 535, { size: big, anchor: 'end' }) + text('–', 540, 520, { size: big * 0.6, anchor: 'middle', fill: C.dim }) + text(d.go, 588, 535, { size: big, anchor: 'start' });
    if (d.pens) s += text(fill(S.pens, { a: d.pens[0], b: d.pens[1] }), 540, 616, { size: 40, f: 'Barlow', w: 600, fill: C.dim, anchor: 'middle', max: 360 });
    s += text(cleanName(d.me.name, 'Club'), 230, 650, { size: 46, anchor: 'middle', max: 300 }) + text(cleanName(d.opp.name, 'Club'), 850, 650, { size: 46, anchor: 'middle', max: 300 });
    const res = d.win === true ? 'win' : d.win === false ? 'loss' : 'draw';
    s += stamp(S[res], 540, 752, res, S);
    if (d.motm) s += text(fill(S.motm, { n: d.motm }), 540, 842, { size: 40, f: 'Barlow', w: 600, fill: C.dim, anchor: 'middle', max: 900 });
    else if (d.note) s += text(d.note, 540, 842, { size: 40, f: 'Barlow', w: 600, fill: C.dim, anchor: 'middle', max: 900 });
    return { svg: s, pose: res === 'win' ? 'golazo' : res === 'loss' ? 'sad' : 'gg' };
  },
};
const KIND = { player: 'player', versus: 'versus', week: 'week', daily: 'daily', wordle: 'wordle', grid: 'grid', who: 'who', pen: 'shots', fk: 'shots', pen3d: 'shots', fk3d: 'shots', gk: 'saves', gk3d: 'saves', keepy: 'keepy', battle: 'match', draft: 'match', cup: 'match', duel: 'match' };
const SHIRTS = ['#2f7de1', '#e8453c', '#2fbf71', '#ffd23f', '#8a5cff', '#ff8a1f'];
const hashOf = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);   // the game's own hash, so faces get the same shirt colours as in the app
const shirtOf = seed => SHIRTS[hashOf(seed) % SHIRTS.length];

// ---------- the whole picture ----------
function svgCard(I, story) {
  const S = L[I.lang] || L.en, Hh = story ? SH : H, dy = story ? OFF : 0, hero = HERO[KIND[I.kind]](I.d, S, I);
  const title = (I.title || S[I.kind] || I.kind).toLocaleUpperCase(I.lang === 'uz' ? 'en' : I.lang);
  const stripes = Array.from({ length: 8 }, (_, i) => (i % 2 ? `<rect x="${i * 135}" width="135" height="${Hh}" fill="${C.stripe}"/>` : '')).join('');
  const holes = Array.from({ length: 31 }, (_, i) => `<circle cx="${i * 36}" cy="${FOOT + dy}" r="9" fill="#000"/>`).join('');
  const me = I.me, fy = FOOT + dy;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${Hh}" viewBox="0 0 ${W} ${Hh}">
<defs>
  <radialGradient id="vig" cx="50%" cy="40%" r="78%"><stop offset="55%" stop-color="#000" stop-opacity="0"/><stop offset="100%" stop-color="#000" stop-opacity=".45"/></radialGradient>
  <pattern id="net" width="30" height="30" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H30M0 0V30" stroke="${C.chalk}" stroke-opacity=".24" stroke-width="2.4" fill="none"/></pattern>
  <pattern id="netS" width="12" height="12" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><path d="M0 0H12M0 0V12" stroke="${C.chalk}" stroke-opacity=".26" stroke-width="1.6" fill="none"/></pattern>
  <mask id="perf"><rect y="${fy}" width="${W}" height="${Hh - fy}" fill="#fff"/>${holes}</mask>
</defs>
<rect width="${W}" height="${Hh}" fill="${C.pitch}"/>${stripes}<rect width="${W}" height="${Hh}" fill="url(#vig)"/>
<g transform="translate(0 ${dy})">
  <circle cx="540" cy="610" r="330" fill="none" stroke="${C.chalk}" stroke-opacity=".08" stroke-width="8"/>
  ${ball(86, 94, 26)}${text('GOLAZO', 124, 114, { size: 58 })}${text('DAILY', 124 + tw('GOLAZO ', 58), 114, { size: 58, fill: C.gold })}
  ${text((I.from ? dateLabel(I.from, S) + ' – ' : '') + dateLabel(I.date, S), 1020, 110, { size: 38, f: 'Barlow', w: 600, fill: C.dim, anchor: 'end' })}
  ${text(title, 60, 254, { size: 112, fill: C.gold, max: 960 })}
  ${hero.svg}
  ${avatarDisc(152, 1018, 88, me.seed, me.shirt || shirtOf(me.seed), 'me')}
  ${text(cleanName(me.name), 266, 1012, { size: 74, max: 440 })}
  ${me.sub ? text(me.sub, 268, 1066, { size: 40, f: 'Barlow', w: 600, fill: C.dim, max: 440 }) : ''}
</g>
<rect y="${fy}" width="${W}" height="${Hh - fy}" fill="${C.gold}" mask="url(#perf)"/>
${text(I.cta ? S[I.cta] : S.cta, 60, fy + 92, { size: 70, fill: C.ink, max: 610 })}
${text('@' + (I.bot || 'GolazoDailyBot'), 62, fy + 146, { size: 40, f: 'Barlow', w: 600, fill: C.ink, op: 0.78, max: 610 })}
${story ? text(S.free, 62, fy + 214, { size: 38, f: 'Barlow', w: 600, fill: C.ink, op: 0.62, max: 900 }) : ''}
${goloArt(hero.pose, 724, fy - 326, 345)}
</svg>`;
}

// ---------- drawing in the worker, and the files on disk ----------
// The worker needs about 100 MB, so it only runs while pictures are wanted: it starts with the first one and stops after 3 minutes without work.
const REST = 3 * 60e3, SMALL = (() => { const m = +process.env.MEMORY_MB * 1048576 || process.constrainedMemory?.() || 0; return !(m > 1e9 && m < 64 * 1024 ** 3); })();   // a server with less than 1 GB
let TOOL = null, able = false, broke = 0, rest = null, seq = 0, DIR = null;   // TOOL: the running worker { w, up: resolves when it can draw } · able: drawing works on this server
const jobs = new Map(), resting = () => { clearTimeout(rest); rest = setTimeout(() => { if (jobs.size || !TOOL) return; const { w } = TOOL; TOOL = null; w.terminate(); }, REST).unref(); };
function wake() {
  if (TOOL) return TOOL.up;
  if (Date.now() - broke < 30e3) return Promise.reject(new Error('off'));
  const w = new Worker(__filename, { workerData: { small: SMALL } }), me = TOOL = { w, up: null };
  me.up = new Promise((ok, no) => {
    const end = why => { if (TOOL !== me) return; TOOL = null; broke = Date.now(); for (const j of jobs.values()) { clearTimeout(j.t); j.no(new Error('stopped')); } jobs.clear(); no(new Error(why)); };
    w.on('message', m => {
      if (m.ready) { able = true; resting(); return ok(); }
      if (m.fatal) { console.warn('⚠️  Share pictures are off: ' + m.fatal); able = false; end(m.fatal); return void w.terminate(); }
      const j = jobs.get(m.id); if (!j) return;
      jobs.delete(m.id); clearTimeout(j.t); if (!jobs.size) resting();
      if (m.error) j.no(new Error(m.error)); else j.ok(Buffer.from(m.buf.buffer, m.buf.byteOffset, m.buf.byteLength));
    });
    w.on('error', e => { console.warn('Share picture worker stopped: ' + e.message); end(e.message); }); w.on('exit', () => end('stopped'));
  });
  me.up.catch(() => {}); w.unref(); return me.up;
}
async function draw(svg, q, w) {
  await wake();
  return new Promise((ok, no) => {
    if (!TOOL) return no(new Error('off'));
    const id = ++seq; clearTimeout(rest); jobs.set(id, { ok, no, t: setTimeout(() => { jobs.delete(id); if (!jobs.size) resting(); no(new Error('timeout')); }, 20e3) });
    TOOL.w.postMessage({ id, svg, q, w });
  });
}
const keyOf = I => crypto.createHash('sha1').update(VERSION + JSON.stringify(I)).digest('hex').slice(0, 20);
const pending = new Map();   // the same picture asked for twice at once is drawn once
function once(key, fn) { if (pending.has(key)) return pending.get(key); const p = fn().finally(() => pending.delete(key)); pending.set(key, p); return p; }
async function make(I) {   // draws the chat card (if not drawn before) and returns its key
  const key = keyOf(I), f = path.join(DIR, key + '.jpg');
  if (!fs.existsSync(f)) await once(key, async () => {
    const buf = await draw(svgCard(I, false));
    await fs.promises.writeFile(path.join(DIR, key + '.json'), JSON.stringify(I));
    await fs.promises.writeFile(f + '.tmp', buf); await fs.promises.rename(f + '.tmp', f);
  });
  return key;
}
const KIND_OF = { '-s': [true], '-p': [false, 72, 720], '-t': [false, 70, 320] };   // story · the smaller one that the player sees before sending · Telegram's thumbnail
async function fileFor(name) {   // "<key>.jpg" or "<key>-s.jpg" (-p, -t): its path. All but the first are drawn when they are asked for
  const m = /^([a-f0-9]{20})(-[spt])?\.jpg$/.exec(name); if (!m || !DIR) return null;
  const f = path.join(DIR, name);
  if (fs.existsSync(f)) return f;
  if (!m[2]) return null;
  let I; try { I = JSON.parse(await fs.promises.readFile(path.join(DIR, m[1] + '.json'), 'utf8')); } catch { return null; }
  const [story, q, w] = KIND_OF[m[2]];
  await once(name, async () => { const buf = await draw(svgCard(I, story), q, w); await fs.promises.writeFile(f + '.tmp', buf); await fs.promises.rename(f + '.tmp', f); });
  return f;
}
function sweep(days = 7) {   // pictures older than a week are deleted
  if (!DIR) return; const cut = Date.now() - days * 864e5;
  fs.promises.readdir(DIR).then(list => list.forEach(n => fs.promises.stat(path.join(DIR, n)).then(st => { if (st.mtimeMs < cut) fs.promises.unlink(path.join(DIR, n)).catch(() => {}); }).catch(() => {}))).catch(() => {});
}
function init(dataDir) {
  loadArt(); loadMetrics();
  DIR = path.join(dataDir, 'share'); fs.mkdirSync(DIR, { recursive: true });
  try { require.resolve('@resvg/resvg-wasm'); require.resolve('jpeg-js'); wake().catch(() => {}); }   // once at the start, to know that it works here
  catch { console.warn('⚠️  Share pictures are off until you run "npm install" in the game folder.'); }
  sweep(); setInterval(sweep, 3600e3).unref();
}

// ---------- the words under the picture in the chat ----------
const CAP = {
  en: { player: '{n} ({t}) this season: {s} ⚽', versus: '{a} or {b}? {s} Who is better? ⚽', pg: '{g} goals', pa: '{a} assists', week: 'My week in Golazo: {n} {u}{f} 📸', weekF: ', #{r} of {n} among friends', daily: 'I scored {n} {u} in today’s Daily match ⚽', wordleW: 'I solved today’s {t} in {n}/{m} 🟩', wordleL: 'Today’s {t} beat me 😅', grid: 'I filled {n} of 9 in today’s {t} 🟩',
    shots: 'I scored {n} of {m} in {t} 🥅', saves: 'I saved {n} of {m} shots in {t} 🧤', keepy: '{n} {u} in a row in Keepie-uppie ⚽', keepyBest: 'New record: {n} {u} in a row in Keepie-uppie ⚽',
    matchW: '{me} beat {opp} {a}–{b}{p} ⚔️', matchL: '{me} lost {a}–{b}{p} to {opp}. Revenge next time ⚔️', matchD: '{me} {a}–{b}{p} {opp} ⚔️',
    duelW: 'I beat {opp} {a}–{b} in a penalty duel 🧤', duelL: '{opp} beat me {b}–{a} in a penalty duel. Rematch? 😤', duelD: '{a}–{b} with {opp} in a penalty duel 🤝',
    draft: 'My team won {w} of {n} matches in the Draft cup 🏆', draftC: 'I won the Draft cup 🏆', champ: '{me} are Golazo Cup champions! 🏆',
    pitch: '⚽ Golazo Daily: free football games in Telegram every day. Quiz, Wordle, penalties, club battles and more.' },
  ru: { player: '{n} ({t}) в этом сезоне: {s} ⚽', versus: '{a} или {b}? {s} Кто лучше? ⚽', pg: 'голы: {g}', pa: 'передачи: {a}', week: 'Моя неделя в Golazo: {n} {u}{f} 📸', weekF: ', {r} место из {n} среди друзей', daily: 'Мой результат в Матче дня: {n} {u} ⚽', wordleW: '{t}: угадано с {n}-й попытки из {m} 🟩', wordleL: '{t} сегодня оказался сильнее 😅', grid: '{t}: {n} из 9 🟩',
    shots: '{t}: {n} из {m} в сетке 🥅', saves: '{t}: отбито {n} из {m} 🧤', keepy: 'Чеканка: {n} {u} подряд ⚽', keepyBest: 'Новый рекорд в чеканке: {n} {u} подряд ⚽',
    matchW: '{me} — {opp}: {a}–{b}{p}, победа! ⚔️', matchL: '{me} — {opp}: {a}–{b}{p}. Отыграемся! ⚔️', matchD: '{me} — {opp}: {a}–{b}{p}, ничья ⚔️',
    duelW: 'Дуэль пенальти с {opp}: {a}–{b}, победа! 🧤', duelL: 'Дуэль пенальти с {opp}: {a}–{b}. Реванш? 😤', duelD: 'Дуэль пенальти с {opp}: {a}–{b}, ничья 🤝',
    draft: 'Кубок драфта: побед {w} из {n} 🏆', draftC: 'Кубок драфта мой! 🏆', champ: '{me} — чемпионы Кубка Golazo! 🏆',
    pitch: '⚽ Golazo Daily — бесплатные футбольные игры в Telegram каждый день: викторина, Wordle, пенальти, битвы клубов и многое другое.' },
  uz: { player: '{n} ({t}) shu mavsum: {s} ⚽', versus: '{a} yoki {b}? {s} Kim zo‘r? ⚽', pg: '{g} ta gol', pa: '{a} ta assist', week: 'Golazo’dagi haftam: {n} {u}{f} 📸', weekF: ', do‘stlar orasida {n} tadan {r}-o‘rin', daily: 'Bugungi Kun o‘yinida {n} {u} to‘pladim ⚽', wordleW: '{t}: {n}-urinishda topdim 🟩', wordleL: '{t}: bugun topa olmadim 😅', grid: '{t}: 9 tadan {n} 🟩',
    shots: '{t}: {m} tadan {n} gol 🥅', saves: '{t}: {m} tadan {n} seyv 🧤', keepy: 'Jonglyor: ketma-ket {n} {u} ⚽', keepyBest: 'Jonglyorda yangi rekord: ketma-ket {n} {u} ⚽',
    matchW: '{me} — {opp}: {a}–{b}{p}, g‘alaba! ⚔️', matchL: '{me} — {opp}: {a}–{b}{p}. Keyingi safar qasos olamiz! ⚔️', matchD: '{me} — {opp}: {a}–{b}{p}, durang ⚔️',
    duelW: '{opp} bilan penalti dueli: {a}–{b}, g‘alaba! 🧤', duelL: '{opp} bilan penalti dueli: {a}–{b}. Revansh? 😤', duelD: '{opp} bilan penalti dueli: {a}–{b}, durang 🤝',
    draft: 'Draft kubogi: {n} tadan {w} g‘alaba 🏆', draftC: 'Draft kubogini yutdim! 🏆', champ: '{me} — Golazo kubogi chempionlari! 🏆',
    pitch: '⚽ Golazo Daily — har kuni Telegram’da bepul futbol o‘yinlari: viktorina, Wordle, penaltilar, klublar jangi va boshqalar.' },
};
// The words under the picture: one line about this result (with the challenge), then one line about the whole game
function caption(I) {
  const S = L[I.lang] || L.en, K = CAP[I.lang] || CAP.en, d = I.d, t = I.title || S[I.kind] || I.kind;
  let line = '';
  const nums = p => [p.g != null ? fill(K.pg, p) : '', p.a != null ? fill(K.pa, p) : ''].filter(Boolean).join(', ');
  switch (KIND[I.kind]) {
    case 'player': return `${fill(K.player, { n: d.n, t: d.t, s: nums(d) || '–' })}\n\n${K.pitch}`.slice(0, 1000);
    case 'versus': return `${fill(K.versus, { a: d.p[0].n, b: d.p[1].n, s: d.p.map(p => `${p.n}: ${nums(p) || '–'}.`).join(' ') })}\n\n${K.pitch}`.slice(0, 1000);
    case 'week': line = fill(K.week, { n: d.total, u: unit(S.pts, d.total), f: d.fr ? fill(K.weekF, d.fr) : '' }); break;
    case 'daily': line = fill(K.daily, { n: d.total, u: unit(S.pts, d.total) }); break;
    case 'wordle': line = d.won ? fill(K.wordleW, { t, n: d.rows.length, m: d.tries }) : fill(K.wordleL, { t }); break;
    case 'grid': line = fill(K.grid, { t, n: d.cells.filter(Boolean).length }); break;
    case 'who': line = `🕵️ ${t} ${d.r.map(([p]) => (p >= 60 ? '🟩' : p ? '🟨' : '⬛')).join('')} ${d.total} ${unit(S.pts, d.total)}.`; break;
    case 'shots': line = fill(K.shots, { t, n: d.goals, m: d.n || 5 }); break;
    case 'saves': line = fill(K.saves, { t, n: d.saves, m: d.n || 5 }); break;
    case 'keepy': line = fill(d.newBest ? K.keepyBest : K.keepy, { n: d.score, u: unit(S.touches, d.score) }); break;
    case 'match': {
      if (d.champion) { line = I.kind === 'draft' ? K.draftC : fill(K.champ, { me: d.me.name }); break; }
      const o = { me: d.me.name, opp: d.opp.name, a: d.gm, b: d.go, p: d.pens ? ` (${fill(S.pens, { a: d.pens[0], b: d.pens[1] })})` : '' }, r = d.win === true ? 'W' : d.win === false ? 'L' : 'D';
      line = I.kind === 'duel' ? fill(K['duel' + r], o) : I.kind === 'draft' && d.played ? fill(K.draft, { w: d.wins, n: d.played }) : fill(K['match' + r], o);
    }
  }
  return `${line} ${S.cta}\n\n${K.pitch}`.slice(0, 1000);
}

module.exports = { init, ok: () => able && Date.now() - broke > 30e3, make, fileFor, caption, svgCard, keyOf, L, cleanName, KINDS: Object.keys(KIND), draw, text, tw, esc };
