'use strict';
// Result pictures to share. How they look: public/card.js (the phone uses the same file to show the picture at once). The one that is sent is always drawn
// here, from results this server saved itself, so a picture can never show a made-up score. The drawing is done by a small program of its own (draw.js).
// Fonts in /fonts: Barlow and Fira Sans (SIL Open Font License).
const fs = require('fs'), path = require('path'), vm = require('vm'), crypto = require('crypto'), { fork } = require('child_process');
const VERSION = 7;   // change this when the design changes, so old pictures are drawn again

// ---------- the drawing, with what it needs on the server: the faces, Golo (art3d/<pose>.png, rendered from public/golo3d.js), and the widths of letters ----------
const art = {}, GOLO = {}, MET = {};
function width(s, size, font, w) {   // from the font files (fonts/metrics.json)
  const d = MET[`${font}|${w}`] || MET[`${font}|600`]; let t = 0;
  for (const ch of s) t += d?.get(ch.codePointAt(0)) ?? 560;
  return t / 1000 * size;
}
let webp = true;   // the slower drawing tool can't read WebP pictures: then faces are drawn, not photographed
const pic = f => { if (!webp) return ''; try { return 'data:image/webp;base64,' + fs.readFileSync(path.join(__dirname, 'public', f)).toString('base64'); } catch { return ''; } }, clean = s => String(s).replace(/[^a-z0-9-]/gi, '');
const CARD = require('./public/card.js')({ art, golo: pose => GOLO[pose] || GOLO.wave, width, cyr: 'Fira Sans Extra Condensed', face: (id, big) => pic(`faces/${big ? '' : 's/'}${clean(id)}.webp`), front: n => pic(`art/card-${clean(n)}.webp`) }), { L, unit, fill, svgCard } = CARD;
function load() {
  const ctx = { window: {} }; vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(path.join(__dirname, 'public', 'art.js'), 'utf8'), ctx); Object.assign(art, ctx.window.GolazoArt);
  const dir = path.join(__dirname, 'art3d');
  for (const f of fs.existsSync(dir) ? fs.readdirSync(dir) : []) if (f.endsWith('.png')) GOLO[f.slice(0, -4)] = 'data:image/png;base64,' + fs.readFileSync(path.join(dir, f)).toString('base64');
  for (const [k, runs] of Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, 'fonts', 'metrics.json'), 'utf8')))) { const d = MET[k] = new Map(); for (const [s, ws] of runs) ws.forEach((w, i) => d.set(s + i, w)); }
}

// ---------- the drawing program: started when a picture is wanted, draws one after another, stopped after two minutes without work ----------
const REST = 120e3, WAIT = 80;   // WAIT: when more pictures than this are waiting, new ones are refused (the words are shared instead)
let TOOL = null, able = false, broke = 0, falls = [], rest = null, seq = 0, DIR = null, job = null, said = false;   // TOOL: { p: the program, ready } · job: what it is drawing now · broke: it couldn't be kept running, a pause of 30 s
const line = [], off = () => !able || Date.now() - broke < 30e3;
const resting = () => { clearTimeout(rest); rest = setTimeout(() => { if (job || line.length || !TOOL) return; const { p } = TOOL; TOOL = null; p.disconnect(); }, REST).unref(); };
function wake() {
  if (TOOL) { if (!job && !line.length) resting(); return; }
  if (off()) return;
  const { PATH, HOME, DRAW } = process.env;   // nothing secret is passed on
  const p = fork(path.join(__dirname, 'draw.js'), [], { serialization: 'advanced', execArgv: ['--expose-gc', '--max-old-space-size=64', '--max-semi-space-size=1'], env: { PATH, HOME, ...(DRAW ? { DRAW } : {}), DISABLE_SYSTEM_FONTS_LOAD: '1', MALLOC_ARENA_MAX: '1', MALLOC_TRIM_THRESHOLD_: '131072', UV_THREADPOOL_SIZE: '1' } });
  const me = TOOL = { p, ready: false };
  const end = (why, never) => {   // it has stopped by itself: the picture it was drawing is tried once more, the others go on waiting. After the third time in a minute there is a pause
    if (TOOL !== me) return; TOOL = null; clearTimeout(rest); const now = Date.now(), j = job; job = null;
    if (j) { clearTimeout(j.t); if (j.again) j.no(new Error(why)); else { j.again = true; line.unshift(j); } }
    falls = [...falls.filter(t => now - t < 60e3), now]; if (never) able = false; if (falls.length > 2) broke = now;
    if (off()) for (const x of line.splice(0)) x.no(new Error(why)); else if (line.length) wake();
  };
  p.on('message', m => {
    if (TOOL !== me) return;
    if (m.ready) { me.ready = true; webp = m.ready === 'Skia'; if (!said) { said = true; console.log(`Pictures are drawn with ${m.ready}`); } resting(); return next(); }
    if (m.fatal) { console.warn('⚠️  Share pictures are off: ' + m.fatal); return end(m.fatal, true); }
    if (!job || m.id !== job.id) return; const j = job; job = null; clearTimeout(j.t);
    if (m.error) j.no(new Error(m.error)); else j.ok(m.bufs.map(b => Buffer.from(b.buffer, b.byteOffset, b.byteLength)));
    if (line.length) next(); else resting();
  });
  p.on('error', e => end(e.message)); p.on('exit', (c, sig) => { if (TOOL === me) console.warn(`The drawing program stopped (${sig || c})`); end('stopped'); });
  p.unref(); p.channel?.unref?.();
}
function next() {
  if (job || !line.length || !TOOL?.ready) return; clearTimeout(rest); job = line.shift(); const { id, svg, sizes } = job, { p } = TOOL;
  job.t = setTimeout(() => { if (job?.id === id) p.kill('SIGKILL'); }, 25e3); p.send({ id, svg, sizes });   // it hangs: stop it
}
const pictures = (svg, sizes) => new Promise((ok, no) => {   // sizes: [[width (0: the drawing's own), quality], …] → the JPEGs
  if (off() || line.length >= WAIT) return no(new Error(off() ? 'off' : 'busy'));
  line.push({ id: ++seq, svg, sizes, ok, no }); wake(); next();
});
const draw = async (svg, q = 80, w = 0) => (await pictures(svg, [[w, q]]))[0];

// ---------- the files on disk ----------
const keyOf = I => crypto.createHash('sha1').update(VERSION + JSON.stringify(I)).digest('hex').slice(0, 20);
const pending = new Map();   // the same picture asked for twice at once is drawn once
function once(key, fn) { if (pending.has(key)) return pending.get(key); const p = fn().finally(() => pending.delete(key)); pending.set(key, p); return p; }
const keep = async (f, buf) => { await fs.promises.writeFile(f + '.tmp', buf); await fs.promises.rename(f + '.tmp', f); };
async function make(I) {   // draws the chat card and its thumbnail (if not drawn before) and returns the key
  const key = keyOf(I), f = path.join(DIR, key);
  if (!fs.existsSync(f + '.jpg')) await once(key, async () => {
    const [big, thumb] = await pictures(svgCard(I, false), [[0, 72], [320, 66]]);
    await keep(f + '-t.jpg', thumb); await fs.promises.writeFile(f + '.json', JSON.stringify(I)); await keep(f + '.jpg', big);
  });
  return key;
}
const KIND_OF = { '-s': [true, 72], '-p': [false, 70, 720], '-t': [false, 66, 320] };   // story · for a phone that can't draw the picture itself · Telegram's thumbnail
async function fileFor(name) {   // "<key>.jpg" or "<key>-s.jpg" (-p, -t): its path. The story and -p are drawn when they are asked for
  const m = /^([a-f0-9]{20})(-[spt])?\.jpg$/.exec(name); if (!m || !DIR) return null;
  const f = path.join(DIR, name);
  if (pending.has(m[1])) await pending.get(m[1]).catch(() => {});
  if (fs.existsSync(f)) return f;
  if (!m[2]) return null;
  let I; try { I = JSON.parse(await fs.promises.readFile(path.join(DIR, m[1] + '.json'), 'utf8')); } catch { return null; }
  const [story, q, w] = KIND_OF[m[2]];
  await once(name, async () => keep(f, await draw(svgCard(I, story), q, w)));
  return f;
}
function sweep(days = 7) {   // pictures older than a week are deleted
  if (!DIR) return; const cut = Date.now() - days * 864e5;
  fs.promises.readdir(DIR).then(list => list.forEach(n => fs.promises.stat(path.join(DIR, n)).then(st => { if (st.mtimeMs < cut) fs.promises.unlink(path.join(DIR, n)).catch(() => {}); }).catch(() => {}))).catch(() => {});
}
function init(dataDir) {
  load();
  DIR = path.join(dataDir, 'share'); fs.mkdirSync(DIR, { recursive: true });
  const has = m => { try { require.resolve(m); return true; } catch { return false; } };
  able = has('@napi-rs/canvas') || (has('@resvg/resvg-wasm') && has('jpeg-js'));
  if (!able) console.warn('⚠️  Share pictures are off until you run "npm install" in the game folder.');
  else setTimeout(wake, 20e3).unref();   // tried once after the start, so a problem shows up in the log and not at a player's
  sweep(); setInterval(sweep, 3600e3).unref();
}

// ---------- the words under the picture in the chat ----------
const CAP = {
  en: { card: 'I got {n} ({r}) in a pack! {e}', player: '{n} ({t}) this season: {s} ⚽', versus: '{a} or {b}? {s} Who is better? ⚽', versusC: 'Career of {a} or {b}? {s} Whose is better? ⚽', pt: '{n} trophies', pg: '{g} goals', pa: '{a} assists', week: 'My week in Golazo: {n} {u}{f} 📸', weekF: ', #{r} of {n} among friends', daily: 'I scored {n} {u} in today’s Daily match ⚽', wordleW: 'I solved today’s {t} in {n}/{m} 🟩', wordleL: 'Today’s {t} beat me 😅', grid: 'I filled {n} of 9 in today’s {t} 🟩',
    shots: 'I scored {n} of {m} in {t} 🥅', saves: 'I saved {n} of {m} shots in {t} 🧤', keepy: '{n} {u} in a row in Keepie-uppie ⚽', keepyBest: 'New record: {n} {u} in a row in Keepie-uppie ⚽',
    matchW: '{me} beat {opp} {a}–{b}{p} ⚔️', matchL: '{me} lost {a}–{b}{p} to {opp}. Revenge next time ⚔️', matchD: '{me} {a}–{b}{p} {opp} ⚔️',
    duelW: 'I beat {opp} {a}–{b} in a penalty duel 🧤', duelL: '{opp} beat me {b}–{a} in a penalty duel. Rematch? 😤', duelD: '{a}–{b} with {opp} in a penalty duel 🤝',
    draft: 'My team won {w} of {n} matches in the Draft cup 🏆', draftC: 'I won the Draft cup 🏆', champ: '{me} are Golazo Cup champions! 🏆',
    pitch: '⚽ Golazo Daily: free football games in Telegram every day. Quiz, Wordle, penalties, club battles and more.' },
  ru: { card: 'Мне выпал {n} ({r})! {e}', player: '{n} ({t}) в этом сезоне: {s} ⚽', versus: '{a} или {b}? {s} Кто лучше? ⚽', versusC: 'Вся карьера: {a} или {b}? {s} Чья лучше? ⚽', pt: 'трофеи: {n}', pg: 'голы: {g}', pa: 'передачи: {a}', week: 'Моя неделя в Golazo: {n} {u}{f} 📸', weekF: ', {r} место из {n} среди друзей', daily: 'Мой результат в Матче дня: {n} {u} ⚽', wordleW: '{t}: угадано с {n}-й попытки из {m} 🟩', wordleL: '{t} сегодня оказался сильнее 😅', grid: '{t}: {n} из 9 🟩',
    shots: '{t}: {n} из {m} в сетке 🥅', saves: '{t}: отбито {n} из {m} 🧤', keepy: 'Чеканка: {n} {u} подряд ⚽', keepyBest: 'Новый рекорд в чеканке: {n} {u} подряд ⚽',
    matchW: '{me} — {opp}: {a}–{b}{p}, победа! ⚔️', matchL: '{me} — {opp}: {a}–{b}{p}. Отыграемся! ⚔️', matchD: '{me} — {opp}: {a}–{b}{p}, ничья ⚔️',
    duelW: 'Дуэль пенальти с {opp}: {a}–{b}, победа! 🧤', duelL: 'Дуэль пенальти с {opp}: {a}–{b}. Реванш? 😤', duelD: 'Дуэль пенальти с {opp}: {a}–{b}, ничья 🤝',
    draft: 'Кубок драфта: побед {w} из {n} 🏆', draftC: 'Кубок драфта мой! 🏆', champ: '{me} — чемпионы Кубка Golazo! 🏆',
    pitch: '⚽ Golazo Daily — бесплатные футбольные игры в Telegram каждый день: викторина, Wordle, пенальти, битвы клубов и многое другое.' },
  uz: { card: 'Paketdan {n} ({r}) chiqdi! {e}', player: '{n} ({t}) shu mavsum: {s} ⚽', versus: '{a} yoki {b}? {s} Kim zo‘r? ⚽', versusC: 'Butun karyera: {a} yoki {b}? {s} Kimniki zo‘r? ⚽', pt: '{n} ta sovrin', pg: '{g} ta gol', pa: '{a} ta assist', week: 'Golazo’dagi haftam: {n} {u}{f} 📸', weekF: ', do‘stlar orasida {n} tadan {r}-o‘rin', daily: 'Bugungi Kun o‘yinida {n} {u} to‘pladim ⚽', wordleW: '{t}: {n}-urinishda topdim 🟩', wordleL: '{t}: bugun topa olmadim 😅', grid: '{t}: 9 tadan {n} 🟩',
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
  const nums = p => [p.g != null ? fill(K.pg, p) : '', p.a != null ? fill(K.pa, p) : '', p.tr != null ? fill(K.pt, { n: p.tr }) : ''].filter(Boolean).join(', ');
  switch (CARD.KIND[I.kind]) {
    case 'card': return `${fill(K.card, { n: d.n, r: d.r, e: { legend: '👑', elite: '🔥' }[d.rar] || '✨' })} ${S.ccta}\n\n${K.pitch}`.slice(0, 1000);
    case 'player': return `${fill(K.player, { n: d.n, t: d.t, s: nums(d) || '–' })}\n\n${K.pitch}`.slice(0, 1000);
    case 'versus': return `${fill(d.car ? K.versusC : K.versus, { a: d.p[0].n, b: d.p[1].n, s: d.p.map(p => `${p.n}: ${nums(p) || '–'}.`).join(' ') })}\n\n${K.pitch}`.slice(0, 1000);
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

module.exports = { init, ok: () => !off(), wake, make, fileFor, caption, svgCard, keyOf, draw, L, cleanName: CARD.cleanName, KINDS: CARD.KINDS, text: CARD.text, tw: CARD.tw, esc: CARD.esc, shirt: CARD.shirt };
