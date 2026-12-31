require('dotenv').config({ override: true });   // .env always wins over old values a terminal may still hold
const express = require('express');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const { say, list: sayList } = require('./say');
const { Bot, InlineKeyboard, webhookCallback } = require('grammy');
const store = require('./store');
const share = require('./share');   // result pictures for sharing

const WEBAPP_URL = process.env.WEBAPP_URL || process.env.RENDER_EXTERNAL_URL;   // on Render the address is known automatically
const { BOT_TOKEN, PORT = 3000, DEV_MODE, ADMIN_ID = '' } = process.env, BOT_USERNAME = String(process.env.BOT_USERNAME || '').trim().replace(/^@/, '') || undefined;
if (!BOT_TOKEN) { console.error('Missing BOT_TOKEN in .env'); process.exit(1); }

// ---------- Data ----------
const PROMPTS = JSON.parse(fs.readFileSync(path.join(__dirname, 'prompts.json'), 'utf8'));
for (const q of require('./lists.json')) if (!PROMPTS.some(p => p.id === q.id)) PROMPTS.push(q);   // the complete lists are used by the daily match and by Last one standing
const PLAYERS = JSON.parse(fs.readFileSync(path.join(__dirname, 'players.json'), 'utf8'));
const TRIVIA = JSON.parse(fs.readFileSync(path.join(__dirname, 'trivia.json'), 'utf8'));
const qOf = (p, lang) => (lang === 'ru' && p.q_ru) || (lang === 'uz' && p.q_uz) || p.q;
// The database (store.js): each player's records and each shared item are separate rows in a SQLite file,
// saved a moment after they change. npm start opens it first (and restores from Turso if needed).
const db = store.ready ? store.db : store.openSync();
share.init(process.env.DATA_DIR || path.join(__dirname, 'data'));
const save = () => store.save();
let NOTIFY = null, STATS = null, MOVED = null;   // the daily message (notify.js) and the admin's numbers (stats.js)
const tell = (uid, kind, text, o) => NOTIFY?.news(String(uid), kind, text, o);   // news that waits for the player's one message a day
db.scores ||= {}; db.counts ||= {}; db.profile ||= {}; db.teams ||= {}; db.wallet ||= {}; db.past ||= {}; db.free ||= {}; db.payments ||= []; db.redeemed ||= {}; db.seen ||= {}; db.leagues ||= {}; db.weekPaid ||= {};

// Telegram Stars buy GEMS. Everything in the game is then paid with gems (or coins earned by playing).
const GEM_PACKS = {
  g60:   { gems: 60,   stars: 30,  title: '60 gems' },
  g350:  { gems: 350,  stars: 150, title: '350 gems' },
  g800:  { gems: 800,  stars: 300, title: '800 gems' },
  g2200: { gems: 2200, stars: 750, title: '2200 gems' },
};
// The prize wheel: 20 equal slices, each equally likely, so the odds a player sees are exactly the real odds.
// 10 coins x7 (35%), 25 x6 (30%), 50 x3 (15%), 100 x2 (10%), 1 gem x1 (5%), 5 gems x1 (5%)
const WHEEL = [10, 25, 10, 50, 10, 25, 'g1', 10, 25, 100, 10, 25, 50, 10, 25, 'g5', 10, 25, 50, 100]
  .map(x => (typeof x === 'number' ? { coins: x, gems: 0 } : { coins: 0, gems: Number(x.slice(1)) }));
const ASK_LIMIT_MS = 32000; // server-side timer: 25 s on screen + a little network slack
const yesterday = () => new Date(Date.now() - 864e5).toISOString().slice(0, 10);
const pic = id => db.profile[id]?.photo || null;   // Telegram profile photo address, if the player has one
const SEEDS = new Map();   // a short code for each player, so the app can draw them a face without seeing their Telegram id
const seedOf = id => { id = String(id); let k = SEEDS.get(id); if (!k) { k = crypto.createHash('sha1').update('face:' + id).digest('hex').slice(0, 10); if (SEEDS.size > 50000) SEEDS.clear(); SEEDS.set(id, k); } return k; };
let HOL = null, NY = null;   // holiday gifts (holiday.js), the New Year post and pack (newyear.js)
let PREM = null;   // Golazo Premium (premium.js), set when the bot is ready
const who = id => ({ ph: pic(id), k: seedOf(id), ...(PREM?.on(id) ? { pm: 1 } : {}) });   // pm: his name is gold
// ---------- The last result of each game, kept for its share picture (p.lastRes; p.last is the streak's last day) ----------
function lastResult(uid, kind, data) { const p = profile(uid); (p.lastRes ||= {})[kind] = { ...data, d: today() }; if (kind !== 'cup') INV?.ended(uid, kind, data); }   // (a cup is played without you)
const clubSide = t => ({ name: t.name || 'Club', color: t.color ?? null, crest: t.crest || null });
const hashStr = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const profile = id => (db.profile[id] ||= { streak: 0, last: '', lastClaim: '', lang: 'en', invites: 0, since: new Date().toISOString().slice(0, 10) });
// Streak protection: a streak freeze (bought with gems, up to FREEZE_MAX) covers one missed day automatically.
const FREEZE_GEMS = 15, FREEZE_MAX = 2;
const daysBetween = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const missedDays = p => (p.last ? Math.max(0, daysBetween(p.last, today()) - 1) : 0);
const streakNow = p => (p.last === today() || p.last === yesterday() || (p.streak > 0 && missedDays(p) <= (p.freeze || 0)) ? p.streak : 0);
const rewardFor = p => 20 + Math.min(streakNow(p), 7) * 5;   // old daily reward, kept for reference
// 7-day login calendar: rewards grow each day you come back. Miss a day and it starts again from day 1.
const CALENDAR = [{ coins: 100 }, { coins: 200 }, { gems: 5 }, { coins: 400 }, { pack: 'starter' }, { gems: 10 }, { pack: 'club' }];
const PACK_COINS = { starter: 400, club: 1500 };   // if you have no club yet, a pack day pays its price in coins
const calDay = p => (p.cal && p.cal.last === yesterday() ? p.cal.day : 0);   // the day you can claim today
const calView = p => { const claimed = p.cal?.last === today(); return { list: CALENDAR, claimed, day: claimed ? (p.cal.day + 6) % 7 : calDay(p) }; };
let INV = null;   // friends who come by a link, and challenges (invites.js), set when the bot is ready
function touchStreak(id) {
  INV?.played(id); const p = profile(id); if (p.last === today()) return;
  const miss = missedDays(p);
  if (p.last === yesterday()) p.streak += 1;
  else if (p.streak > 0 && miss <= (p.freeze || 0)) { p.freeze -= miss; p.streak += 1; p.saved = { day: today(), n: miss, streak: p.streak }; }   // freezes used up
  else p.streak = 1;
  p.last = today(); p.days = (p.days || 0) + 1;
  const st = (p.stats ||= {}); st.streak = Math.max(st.streak || 0, p.streak);
}

// ---------- Answer matching (typo tolerant) ----------
const norm = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]/g, '');
const match = (q, typed) => ANS.find(q, typed)[0] || null;   // spelling mistakes, surnames, Russian and Uzbek: see answers.js

// ---------- Rarity scoring ----------
// Early on (few players) we use the order in prompts.json: first answers = most obvious.
// As more people play, real answer counts take over.
function rate(prompt, answer) {
  const c = (db.counts[prompt.id] ||= {}), out = rateOf(prompt, answer, c);
  c[answer] = (c[answer] || 0) + 1; return out;
}
function rateOf(prompt, answer, c) {   // how rare an answer is, without counting it
  const total = Object.values(c).reduce((a, b) => a + b, 0);
  const mine = c[answer] || 0;
  const idx = prompt.answers.findIndex(a => a[0] === answer);
  const seedR = prompt.answers.length > 1 ? idx / (prompt.answers.length - 1) : 0;
  const liveR = total ? 1 - mine / total : seedR;
  const w = Math.min(total / 50, 1);
  const r = seedR * (1 - w) + liveR * w;
  const label = r < 0.25 ? 'Tap-in' : r < 0.5 ? 'Volley' : r < 0.8 ? 'Screamer' : 'Top corner';
  return { points: Math.round(10 + 90 * r), label };
}

// ---------- Squad boost (what the lineup is for) ----------
// Like topbinz icons: every real player has a favourite finish. When you score that finish,
// the best starting-11 player with it adds bonus points to your answer. Rookies add nothing.
const FINISH_BONUS = { common: 4, rare: 6, elite: 8, legend: 10 };
const FIN_BY_POS = { FWD: ['Top corner', 'Screamer'], MID: ['Screamer', 'Volley'], DEF: ['Volley', 'Tap-in'], GK: ['Tap-in', 'Volley'] };
function ensureFin(c) {
  if (!c?.pid || c.fin) return c;
  const h = [...c.pid].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  c.fin = FIN_BY_POS[c.pos][h % 2]; c.fadd = FINISH_BONUS[c.rar] || 0;
  return c;
}
function squadBoosts(t) {   // best bonus per finish from the starting 11
  const out = {};
  for (const id of t?.slots.slice(0, 11) || []) {
    const c = ensureFin(t.cards[id]);
    if (c?.fin && (!out[c.fin] || c.fadd > out[c.fin].add)) out[c.fin] = { add: c.fadd, name: c.short || c.name };
  }
  return out;
}
const squadBoost = (uid, label) => squadBoosts(db.teams[uid])[label] || null;

// ---------- Same 7 prompts for everyone each day ----------
const today = () => new Date().toISOString().slice(0, 10);
// The day's 7 prompts are locked the first time anyone asks, so later additions never change a day in progress.
function daily(date) {
  const sets = (db.dailySet ||= {});
  if (sets[date]) { const got = sets[date].map(id => PROMPTS.find(p => p.id === id)).filter(Boolean); if (got.length === 7) return got; }
  let pick;
  const ai = db.ai?.[date];
  if (ai?.status === 'approved' && ai.prompts?.length >= 7) pick = ai.prompts.slice(0, 7).map(p => PROMPTS.find(x => x.id === p.id) || p);
  else {
    // the questions not used for the longest time come first; at most 2 hard ones and at most 2 of the same kind a day
    let seed = [...date].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
    const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32, last = {};
    for (const d of Object.keys(sets).sort()) if (d < date) for (const id of sets[d]) last[id] = d;
    const base = PROMPTS.filter(p => !String(p.id).startsWith('ai-')).map(p => [last[p.id] || '', rnd(), p]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] - b[1])).map(x => x[2]);
    const kinds = {}; let hard = 0; pick = [];
    for (const p of base) { if (pick.length === 7) break; const k = p.kind || 'mix'; if ((kinds[k] || 0) >= (k === 'mix' ? 3 : 2) || (p.pack === 'niche' && hard >= 2)) continue; kinds[k] = (kinds[k] || 0) + 1; if (p.pack === 'niche') hard++; pick.push(p); }
    pick.sort((a, b) => (a.pack === 'niche') - (b.pack === 'niche'));   // the easier ones first
  }
  sets[date] = pick.map(p => p.id);
  for (const k of Object.keys(sets)) if (k < new Date(Date.now() - 200 * 864e5).toISOString().slice(0, 10)) delete sets[k];
  return pick;
}

// ---------- Telegram login check ----------
const LOGIN_SECRET = crypto.createHmac('sha256', 'WebAppData').update(BOT_TOKEN).digest(), OLD_SECRET = require('./moved').signs((process.env.OLD_BOT_TOKEN || '').trim());   // OLD_SECRET: the game opened with a button of the old bot (moved.js)
function userFrom(initData) {
  if (!initData) return DEV_MODE === 'true' ? { id: 'dev', first_name: 'Dev' } : null;
  if (DEV_MODE === 'true' && initData.startsWith('dev:')) { const n = initData.slice(4, 24).replace(/[^\w]/g, '') || 'Dev'; return { id: 'dev_' + n, first_name: n }; }   // local testing only
  const p = new URLSearchParams(initData);
  const hash = p.get('hash');
  p.delete('hash');
  const check = [...p.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([k, v]) => `${k}=${v}`).join('\n');
  const calc = crypto.createHmac('sha256', LOGIN_SECRET).update(check).digest('hex');
  const old = calc !== hash; if (old && !(OLD_SECRET && crypto.createHmac('sha256', OLD_SECRET).update(check).digest('hex') === hash)) return null;
  if (Date.now() / 1000 - Number(p.get('auth_date') || 0) > 7 * 86400) return null;   // stale login data
  const user = JSON.parse(p.get('user'));
  if (db.profile[user.id]?.banned) return null; if (old) MOVED?.seen(user);
  return user;
}
const ADMIN = String(ADMIN_ID || '').trim();
const isAdmin = u => !!(u && ADMIN && String(u.id) === ADMIN);
const isAdminId = id => !!(ADMIN && String(id) === ADMIN);

// ---------- API ----------
const app = express();
let WATCH = null;   // watch.js: tells the admin when something is wrong
app.use((req, res, next) => (WATCH ? WATCH.meter(req, res, next) : next()));
require('./files').answers(app);   // every answer compressed
app.use(express.json());
app.get('/health', (req, res) => res.send('ok'));
app.post('/handover', async (req, res) => { if (req.headers['x-handover'] !== store.handKey()) return res.status(404).end(); try { await store.handOver(); } catch (e) { console.error('Handover:', e.message); } res.json({ ok: true }); });   // a new version is starting: see store.js
let LIVE = null;   // live.js: ready answers for the Live pages, the same for everybody. Before everything else, so thousands of people watching cost almost nothing
app.get(/^\/live(?:\/(\d{1,9}))?\.json$/, (req, res) => (LIVE ? LIVE.serve(req, res, +req.params[0] || 0) : res.status(503).end('{}')));
app.get('/health/live', (req, res) => res.json(LIVE ? LIVE.health() : {}));

// ---------- Limits against spam: requests per player and per network address ----------
// A player can make 90 requests every 10 seconds (far more than playing needs). Telegram signs who the player is, so real players
// are counted one by one, however many phones share one address (mobile operators put thousands behind one).
// The address limit is only for requests without a valid Telegram signature.
const LIMITS = { user: [90, 10e3], ip: [300, 10e3] }, hits = new Map();
const clientIp = req => String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || 'x';
function overLimit(key, [max, win]) {
  const now = Date.now(); let h = hits.get(key);
  if (!h || now - h.t > win) { h = { t: now, n: 0 }; hits.set(key, h); }
  return ++h.n > max;
}
setInterval(() => { const now = Date.now(); for (const [k, h] of hits) if (now - h.t > 60e3) hits.delete(k); }, 60e3).unref();
app.use('/api', (req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');   // answers are personal: never kept by phones or the CDN
  const u = req.body?.initData ? userFrom(req.body.initData) : null;
  if (u ? overLimit('u:' + u.id, LIMITS.user) : overLimit('ip:' + clientIp(req), LIMITS.ip)) return res.status(429).json({ error: 'toofast' });
  next();
});

const LEGAL = {};   // terms and privacy, with the operator's name and contact from the settings (OPERATOR_NAME, SUPPORT_CONTACT)
app.get(['/terms.html', '/privacy.html'], (req, res) => {
  const h = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])), c = process.env.SUPPORT_CONTACT || '';
  LEGAL[req.path] ||= fs.readFileSync(path.join(__dirname, 'public', req.path.slice(1)), 'utf8').replaceAll('{{OPERATOR}}', h(process.env.OPERATOR_NAME || 'Golazo Daily'))
    .replaceAll('{{CONTACT}}', `${c ? h(c) + ', or ' : ''}<a href="https://t.me/${h(BOT_USERNAME)}">@${h(BOT_USERNAME)}</a> (send /support)`);
  res.type('html').send(LEGAL[req.path]);
});
// ---------- Files: the page, its code, pictures and 3D files (files.js) ----------
const FILES = require('./files').files({ app, DEV: DEV_MODE === 'true' });
const ADS = require('./ads')({ db, save, today, BOT: BOT_USERNAME });   // a link of its own for every advert
STATS = require('./stats')({ app, db, save, userFrom, profile, today, daysBetween, isAdminId: id => isAdminId(id), ADS, prem: () => PREM?.count() });
if (DEV_MODE === 'true') app.post('/api/dev/verify', (req, res) => res.json(store.verify()));   // tests only: is everything in memory saved?
app.use(express.static(path.join(__dirname, 'public')));

app.post('/api/daily', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const d = today();
  const me = db.scores[d]?.[u.id];
  res.json({
    date: d,
    prompts: daily(d).map(p => ({ id: p.id })),   // question text only comes with /api/daily/ask, when the clock starts
    answered: Object.keys(me?.answered || {}),
    total: matchPts(me), day: me?.total || 0,
    bot: BOT_USERNAME,
  });
});

const ASK_MS = 32000;   // 25 s on screen + network slack
app.post('/api/daily/ask', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const d = today(), p = daily(d).find(x => x.id === req.body.id);
  if (!p) return res.status(400).json({ error: 'unknown prompt' });
  const me = ((db.scores[d] ||= {})[u.id] ||= { name: u.first_name, total: 0, answered: {} });
  if (me.answered[p.id]) return res.status(409).json({ error: 'already answered' });
  (me.asked ||= {})[p.id] ||= Date.now();   // reloading does not restart the clock
  const left = Math.max(0, Math.ceil((25000 - (Date.now() - me.asked[p.id])) / 1000));
  res.json({ id: p.id, q: qOf(p, profile(u.id).lang), left });
});
app.post('/api/answer', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const d = today();
  const p = daily(d).find(p => p.id === req.body.id);
  if (!p) return res.status(400).json({ error: 'unknown prompt' });
  const day = (db.scores[d] ||= {});
  const me = (day[u.id] ||= { name: u.first_name, total: 0, answered: {} });
  if (me.answered[p.id]) return res.status(409).json({ error: 'already answered', total: matchPts(me) });
  if (!me.asked?.[p.id]) return res.status(400).json({ error: 'ask first' });
  const late = Date.now() - me.asked[p.id] > ASK_MS;
  const typed = late ? '' : (req.body.answer || '').trim();
  const ans = typed ? match(p, typed) : null;
  // not a right answer and not any name we know: probably a typing mistake, so let them fix it (twice a question, the clock keeps running)
  const left = Math.ceil((25000 - (Date.now() - me.asked[p.id])) / 1000);
  if (typed && !ans && left >= 3 && !ANS.known(typed) && ((me.sp ||= {})[p.id] || 0) < 2) { me.sp[p.id] = (me.sp[p.id] || 0) + 1; save(); return res.json({ retry: true, left }); }
  const r = ans ? { ...rate(p, ans), answer: ANS.country(ans, profile(u.id).lang || 'en') } : { points: 0, label: late ? 'Too slow' : typed ? 'Miss' : 'Skipped', answer: null };
  const sq = ans && squadBoost(u.id, r.label); if (sq) { r.points += sq.add; r.squad = sq; }
  if (r.answer && r.points > (me.best?.p || 0)) me.best = { a: r.answer, l: r.label, p: r.points };
  me.answered[p.id] = true; (me.given ||= {})[p.id] = { a: ans || typed.slice(0, 40), p: r.points }; me.marks = (me.marks || '') + ({ 'Top corner': 'T', Screamer: 'S', Volley: 'V', 'Tap-in': 'P' }[r.label] || 'M');
  if (ans) { track(u.id, 'goal'); if (r.label === 'Top corner') track(u.id, 'top'); }
  if (Object.keys(me.answered).length >= 7) track(u.id, 'daily_done');
  if (r.points > 0) addDaily(u.id, u.first_name, 'match', r.points); else me.m = matchPts(me);
  touchStreak(u.id); if (Object.keys(me.answered).length >= 7) INV.ended(u.id, 'daily', { total: matchPts(me) });
  wallet(u.id).coins += Math.round(r.points / 2);
  save();
  res.json({ ...r, total: matchPts(me), day: me.total });
});

// after the match: every question you have answered today, with the best and the easiest answers
app.post('/api/daily/review', (req, res) => {
  const u = userFrom(req.body.initData); if (!u) return res.status(401).json({ error: 'auth' });
  const d = today(), me = db.scores[d]?.[u.id], lang = profile(u.id).lang || 'en', nm = a => ANS.country(a, lang);
  res.json({ list: daily(d).filter(p => me?.answered?.[p.id]).map(p => {
    const c = db.counts[p.id] || {}, g = me.given?.[p.id], by = p.answers.map(a => [a[0], rateOf(p, a[0], c).points]).sort((x, y) => y[1] - x[1]);
    const rare = by.slice(0, 3).map(x => x[0]), easy = by.slice(3).slice(-2).map(x => x[0]).reverse();
    return { q: qOf(p, lang), a: g?.a ? (g.p ? nm(g.a) : g.a) : '', pts: g?.p || 0, rare: rare.map(nm), easy: easy.map(nm) };
  }) });
});

app.post('/api/leaderboard', (req, res) => {
  res.json(topToday(10));
});

// ---------- Trivia: "quiz shootout", 7 questions, one game a day. A game that was left goes on where it stopped (its clock doesn't wait) ----------
const TRIVIA_GAMES = 1, TRIVIA_LEN = 7, TRIVIA_MS = 20000;
const FIRST_Q = [711, 2, 3, 4, 6, 7, 8, 9, 12, 14, 15, 16, 21, 22, 23, 24, 25, 27, 28, 31, 32, 37, 38, 39, 40, 42, 47, 52, 53, 54, 55, 56, 65, 66, 76, 78, 79, 86, 90, 98, 100, 120, 121, 143, 151, 152, 168, 192, 202, 218, 566, 574, 622];   // the very first game: only well-known things (numbers of questions in trivia.json; new questions are always added at its end). 711 is the question in the advert's picture (assets/ad-*.jpg): it comes first, so people find the answer they came for
// games: started today · cur: the game being played · fin: how it ended · seen: questions he has had
const triviaDay = uid => { const day = (db.trivia ||= {}), o = day[uid]; return o?.date === today() ? o : (day[uid] = { date: today(), games: 0, seen: o?.seen || [], ...(o?.cur && Date.now() - o.cur.at < 120e3 ? { cur: o.cur } : {}) }); };   // a game that is being played at midnight may be finished
const triviaHome = uid => { const o = db.trivia?.[uid], me = o?.date === today() ? o : null; return { n: TRIVIA_LEN, i: me?.cur ? me.cur.i : 0, on: !!me?.cur, done: !!me && me.games >= TRIVIA_GAMES && !me.cur, right: me?.fin?.right ?? null }; };
function triviaQ(s, again) {   // again: the same question once more, with the time that is left
  const q = TRIVIA[s.qs[s.i]]; if (!again) { s.order = [0, 1, 2, 3].sort(() => Math.random() - 0.5); s.at = Date.now(); }
  return { full: TRIVIA_MS, i: s.i, len: s.qs.length, q: q['q_' + s.lang] || q.q, o: s.order.map(k => (q['o_' + s.lang] || q.o)[k]), ms: again ? Math.max(1500, TRIVIA_MS - (Date.now() - s.at)) : TRIVIA_MS, fifty: s.fifty, skip: s.skip };
}
function triviaAdvance(u, s, extra) {
  s.i++; const w = wallet(u.id), out = { ...extra, right: s.right, res: s.res, coins: w.coins };
  if (s.i < s.qs.length) { save(); return { ...out, next: triviaQ(s) }; }
  const bonus = s.right === s.qs.length ? 25 : 0; w.coins += bonus; s.coins += bonus; const me = triviaDay(u.id); delete me.cur; addDaily(u.id, u.first_name, 'trivia', s.coins); touchStreak(u.id); INV.played(u.id, true);
  const fin = { right: s.right, res: s.res, total: s.coins, bonus, best: s.best, stars: s.right >= 7 ? 3 : s.right >= 5 ? 2 : s.right >= 3 ? 1 : 0 }; if (me.games) me.fin = fin; save();
  return { ...out, ...fin, coins: w.coins, done: true, left: TRIVIA_GAMES - me.games };   // left: 1 after a game that was going on at midnight
}
const triviaGame = (req, res) => { const u = userFrom(req.body.initData); if (!u) { res.status(401).json({ error: 'auth' }); return {}; } const s = triviaDay(u.id).cur; if (!s) { res.status(400).json({ error: 'nogame' }); return {}; } return { u, s }; };
app.post('/api/trivia/start', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const me = triviaDay(u.id);
  if (me.cur) {   // he left in the middle
    const s = me.cur, back = q => ({ ...q, res: s.res, streak: s.streak, left: 0 });
    if (Date.now() - s.at < TRIVIA_MS - 1500) return res.json(back(triviaQ(s, true)));
    s.streak = 0; s.res.push(0); me.seen.push(s.qs[s.i]); const r = triviaAdvance(u, s, {});   // the time of that question has run out
    return res.json(r.done ? { locked: true, last: { ...r, next: undefined } } : back(r.next));
  }
  if (me.games >= TRIVIA_GAMES) return res.json({ locked: true, games: TRIVIA_GAMES, last: me.fin || null });
  const qs = me.seen.length ? LEV.trivia(me.seen) : [FIRST_Q[0], ...LEV.mix(FIRST_Q.slice(1), Math.random)].slice(0, TRIVIA_LEN); me.games++;   // from easy to hard: levels.js
  const s = me.cur = { qs, i: 0, right: 0, streak: 0, best: 0, coins: 0, fifty: true, skip: true, res: [], lang: profile(u.id).lang || 'en' };
  save(); res.json({ ...triviaQ(s), left: TRIVIA_GAMES - me.games });
});
app.post('/api/trivia/answer', (req, res) => {
  const { u, s } = triviaGame(req, res); if (!u) return;
  const q = TRIVIA[s.qs[s.i]], correct = s.order.indexOf(q.a), late = Date.now() - s.at > TRIVIA_MS + 7000;
  const ok = !late && parseInt(req.body.pick) === correct;
  let got = 0;
  if (ok) { s.right++; s.streak++; s.best = Math.max(s.best, s.streak); got = 5 + 2 * Math.min(s.streak - 1, 5); wallet(u.id).coins += got; s.coins += got; track(u.id, 'trivia_right'); }
  else s.streak = 0;
  s.res.push(ok ? 1 : 0); triviaDay(u.id).seen.push(s.qs[s.i]);
  res.json(triviaAdvance(u, s, { ok, correct, late, got, streak: s.streak }));
});
app.post('/api/trivia/skip', (req, res) => {
  const { u, s } = triviaGame(req, res); if (!u) return;
  if (!s.skip) return res.status(400).json({ error: 'used' });
  s.skip = false; s.res.push(null); triviaDay(u.id).seen.push(s.qs[s.i]);
  res.json(triviaAdvance(u, s, { skipped: true, correct: s.order.indexOf(TRIVIA[s.qs[s.i]].a), streak: s.streak }));
});
app.post('/api/trivia/fifty', (req, res) => {
  const { u, s } = triviaGame(req, res); if (!u) return;
  if (!s.fifty) return res.status(400).json({ error: 'used' });
  s.fifty = false;
  const correct = s.order.indexOf(TRIVIA[s.qs[s.i]].a);
  res.json({ hide: [0, 1, 2, 3].filter(k => k !== correct).sort(() => Math.random() - 0.5).slice(0, 2) });
});

// ---------- Free daily spin (odds are shown to the player) ----------
const spinOdds = () => {
  const g = {};
  for (const x of WHEEL) { const k = x.coins ? 'c' + x.coins : 'g' + x.gems; (g[k] ||= { coins: x.coins, gems: x.gems, n: 0 }).n++; }
  return Object.values(g).map(x => ({ coins: x.coins, gems: x.gems, pct: Math.round(x.n / WHEEL.length * 100) }));
};
app.post('/api/spin', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const p = profile(u.id);
  if (p.lastSpin === today()) return res.status(409).json({ error: 'spun' });
  const slice = crypto.randomInt(WHEEL.length), prize = WHEEL[slice];
  p.lastSpin = today(); p.lastSlice = slice; track(u.id, 'spin');
  const w = wallet(u.id); w.coins += prize.coins; w.gems += prize.gems; save();
  res.json({ slice, coins: prize.coins, gems: prize.gems, wallet: { coins: w.coins, gems: w.gems } });
});

app.post('/api/status', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const w = wallet(u.id);
  res.json({ coins: w.coins, gems: w.gems,
    packs: Object.entries(GEM_PACKS).map(([id, p]) => ({ id, gems: p.gems, stars: p.stars })),
    spinReady: profile(u.id).lastSpin !== today(), lastSlice: profile(u.id).lastSlice ?? 0, wheel: WHEEL, odds: spinOdds() });
});
// Stars -> gems
app.post('/api/buy', async (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const p = Object.hasOwn(GEM_PACKS, String(req.body.pack)) && GEM_PACKS[req.body.pack];
  if (!p) return res.status(400).json({ error: 'unknown pack' });
  try {
    const link = await bot.api.createInvoiceLink(p.title, `${p.gems} gems for Golazo`, `gem:${req.body.pack}:${u.id}`, '', 'XTR', [{ label: p.title, amount: p.stars }]);
    res.json({ link });
  } catch (e) { console.error('Invoice error:', e.message); res.status(500).json({ error: 'invoice' }); }
});

// ---------- My team: user-made cards ----------
const wallet = id => (db.wallet[id] ||= { coins: 0, gems: 0 });
const POS = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'FWD', 'GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD'];
// Formations: rows from defence to attack. The bench is always GK, 2 DEF, 2 MID, 2 FWD.
const FORMATIONS = {
  '4-3-3': [['DEF', 4], ['MID', 3], ['FWD', 3]], '4-4-2': [['DEF', 4], ['MID', 4], ['FWD', 2]], '4-2-3-1': [['DEF', 4], ['MID', 2], ['MID', 3], ['FWD', 1]],
  '3-5-2': [['DEF', 3], ['MID', 5], ['FWD', 2]], '3-4-3': [['DEF', 3], ['MID', 4], ['FWD', 3]], '5-3-2': [['DEF', 5], ['MID', 3], ['FWD', 2]], '4-5-1': [['DEF', 4], ['MID', 5], ['FWD', 1]],
};
const BENCH_POS = ['GK', 'DEF', 'DEF', 'MID', 'MID', 'FWD', 'FWD'];
const slotPos = t => ['GK', ...FORMATIONS[t.formation || '4-3-3'].flatMap(([p, n]) => Array(n).fill(p)), ...BENCH_POS];
function arrange(t) {   // best player of each position into each slot (starters first, then bench); a free player fills any gap
  const pos = slotPos(t), all = Object.values(t.cards), used = new Set();
  t.next = Math.max(t.next || 0, ...Object.keys(t.cards).map(k => parseInt(k.slice(1)) + 1 || 0));
  t.slots = pos.map(p => {
    let c = all.filter(x => x.pos === p && !used.has(x.id)).sort((a, b) => b.rating - a.rating)[0];
    if (!c) { c = newCard(t, freePlayer(t, p), 60 + crypto.randomInt(4), true) || (id => (t.cards[id] = { id, name: `Rookie ${t.next}`, pos: p, rating: 40 + crypto.randomInt(8) }))('c' + (t.next++)); all.push(c); }
    used.add(c.id); return c.id;
  });
}
// ---------- The first squad: 18 different real players, 17 rated 60–75 and one star rated 80–82 ----------
const freePlayer = (t, pos, ok = p => rarityOf(p.cap) === 'common') => {   // a random real player for this position whom the club has never had
  const had = new Set([...(t.got || []), ...Object.values(t.cards).map(c => c.pid)]), l = PLAYERS.filter(p => p.pos === pos && ok(p) && !had.has(p.id));
  return l.length ? l[crypto.randomInt(l.length)] : null;
};
function newCard(t, p, rating, free) {   // free: it only fills a gap in a formation, so it sells for next to nothing and squad challenges don't take it
  if (!p) return null; const id = 'c' + (t.next++);
  const c = { id, pid: p.id, name: p.name, short: p.short, pos: p.pos, nat: p.nat, cap: p.cap, rar: rarityOf(p.cap), rating: Math.min(rating, p.cap - 1), xp: 0 };
  if (p.legend) c.legend = true; if (p.img) c.img = p.img; if (free) c.free = true;
  ensureFin(c); return (t.cards[id] = c);
}
function firstSquad(name, color) {
  const t = { name, color, cards: {}, slots: [], next: 0, got: [], fs: 1 }, star = crypto.randomInt(11);   // the star is always in the starting 11
  t.slots = POS.map((pos, i) => {
    const p = i === star ? freePlayer(t, pos, x => rarityOf(x.cap) === 'rare' && x.cap >= 82) : freePlayer(t, pos);
    const c = newCard(t, p, i === star ? 80 + crypto.randomInt(3) : 60 + crypto.randomInt(16)); t.got.push(p.id); return c.id;
  });
  return t;
}
// ---------- Clubs from before 24 Dec 2026 began with rookies: they get what new clubs get (once) ----------
// Every rookie is replaced in his own place by a real player of the same position, never a weaker one; one of the starting 11 is a star rated 80–82
// (a club without rookies gets the star as an extra player). Coins spent on training rookies come back, plus a gift.
const spentOn = c => { let n = (c.xp || 0) * upCost(c.rating); if (c.rating > 55 || c.xp) for (let r = 48; r < c.rating; r++) n += upCost(r) * sessionsNeeded(r); return Math.round(n); };   // rookies began at 40–55
function realSquad(uid) {
  const t = db.teams[uid]; if (!t || t.fs) return null;
  t.fs = 1; if (t.cards.c0?.pid || t.got?.length >= 18 && !Object.values(t.cards).some(c => !c.pid)) return null;   // a new kind of club already
  const old = Object.values(t.cards).filter(c => !c.pid), first = old.filter(c => t.slots.slice(0, 11).includes(c.id)), star = first.length ? first[crypto.randomInt(first.length)] : null;
  t.next = Math.max(t.next || 0, ...Object.keys(t.cards).map(k => parseInt(k.slice(1)) + 1 || 0)); t.got ||= [];
  const mine = () => new Set(Object.values(t.cards).map(c => c.pid));
  const pick = (pos, min, ok) => freePlayer(t, pos, p => ok(p) && p.cap > min) || (l => l[crypto.randomInt(Math.max(1, Math.min(8, l.length)))])(PLAYERS.filter(p => p.pos === pos && p.cap > min && !mine().has(p.id)).sort((a, b) => a.cap - b.cap));   // none left of the ordinary ones: one of the next best
  const isStar = p => rarityOf(p.cap) === 'rare' && p.cap >= 82, isCommon = p => rarityOf(p.cap) === 'common';
  let back = 0, n = 0, got = null; const was = [];
  for (const c of old) {
    const top = c === star, need = Math.min(c.rating, 88), p = pick(c.pos, Math.max(need, top ? 80 : 60), top ? isStar : isCommon); if (!p) continue;
    was.push([c.id, c.rating, c.xp || 0]); back += spentOn(c); delete t.cards[c.id];
    const x = newCard(t, p, Math.max(need, top ? 80 + crypto.randomInt(3) : 60 + crypto.randomInt(16))); delete t.cards[x.id]; x.id = c.id; t.cards[c.id] = x; t.got.push(p.id); n++; if (top) got = x;
  }
  if (!got) { const p = pick(['DEF', 'MID', 'FWD'][crypto.randomInt(3)], 80, isStar); if (p) { got = newCard(t, p, 80 + crypto.randomInt(3)); t.got.push(p.id); } }
  if (!n && !got) return null;
  const coins = Math.round(back / 10) * 10 + 300; wallet(uid).coins += coins; t.was = was;
  t.up = { n, star: got ? { name: got.short || got.name, rating: got.rating, id: got.id } : null, coins };
  return t.up;
}
async function upgradeClubs() {
  if (db.mig?.real) return; let clubs = 0, coins = 0; const ids = []; store.scan('teams', (id, t) => { if (!t.fs) ids.push(id); });
  for (const [i, id] of ids.entries()) {
    if (i % 50 === 49) await new Promise(r => setImmediate(r));
    try { const u = realSquad(id); if (u) { clubs++; coins += u.coins; tell(id, 'res', sayTo(id, u.star ? 'real_squad' : 'real_squad0', { n: u.n, s: u.star?.name, r: u.star?.rating, c: u.coins }), { btn: sayTo(id, 'b_squad'), url: `${WEBAPP_URL}?team=1`, key: 'real' }); } save(); } catch (e) { console.error('Real squad', id, e.message); }
  }
  db.mig = { ...(db.mig || {}), real: today() }; save(); if (ids.length) { console.log(`Clubs with real players now: ${clubs} of ${ids.length}`); if (ADMIN && clubs) bot.api.sendMessage(ADMIN, `✅ ${clubs} clubs got real players instead of rookies, and a star each. ${coins} coins given in total.`).catch(() => {}); }
}
setTimeout(() => upgradeClubs().catch(e => console.error('Clubs:', e)), 6000);
const BLOCK = ['fuck', 'shit', 'nazi', 'hitler', 'porn', 'cunt', 'bitch', 'dick', 'sex', 'admin'];
function cleanName(n, max = 20) {
  n = String(n || '').trim().replace(/\s+/g, ' ');
  if (n.length < 2 || n.length > max || !/^[\p{L}][\p{L}0-9 '’.-]*$/u.test(n)) return null;
  return BLOCK.some(b => norm(n).includes(b)) ? null : n;
}
const upCost = r => Math.round(10 + Math.pow(r - 40, 1.6) / 3);
const MAX_RATING = 95;
const sessionsNeeded = r => (r < 70 ? 3 : 4); // training sessions per +1 rating
// ---------- Club design: kit and badge ----------
// Colours are indexes into the app's 16-colour palette (the first 6 are the old club colours).
const KIT_COLORS = 16;
function cleanDesign(b) {
  const n = (v, max) => Math.max(0, Math.min(max, parseInt(v) || 0)), k = b.kit || {}, c = b.crest || {};
  const kit = { a: n(k.a, KIT_COLORS - 1), b: n(k.b, KIT_COLORS - 1), p: n(k.p, 5), s: n(k.s, KIT_COLORS - 1), k: n(k.k, KIT_COLORS - 1) };
  const ini = String(c.t || '').toUpperCase().replace(/[^\p{L}0-9]/gu, '').slice(0, 3);
  if (ini && BLOCK.some(w => norm(ini).includes(w))) return { error: 'name' };
  const crest = { s: n(c.s, 3), a: n(c.a, KIT_COLORS - 1), b: n(c.b, KIT_COLORS - 1), p: n(c.p, 5), y: n(c.y, 7), t: ini };
  return { kit, crest };
}
const designOf = t => (t ? { kit: t.kit || null, crest: t.crest || null } : {});
const teamOf = (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) { res.status(401).json({ error: 'auth' }); return {}; }
  return { u, t: db.teams[u.id] };
};
app.post('/api/team', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  let up; if (t) { if (!t.fs) { realSquad(u.id); save(); } Object.values(t.cards).forEach(ensureFin); if (t.up) { up = t.up; delete t.up; save(); } }   // up: shown once
  res.json({ up, team: t || null, coins: wallet(u.id).coins, gems: wallet(u.id).gems, welcome: !profile(u.id).welcome, sell: SELL, squad: squadBoosts(t), chem: t ? chemistry(t) : null });
});
app.post('/api/team/create', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  if (t) return res.status(409).json({ error: 'exists' });
  const name = cleanName(req.body.name, 24);
  if (!name) return res.status(400).json({ error: 'name' });
  db.teams[u.id] = firstSquad(name, Math.max(0, Math.min(5, parseInt(req.body.color) || 0)));
  save();
  res.json({ team: db.teams[u.id], coins: wallet(u.id).coins });
});
app.post('/api/team/formation', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  if (!t) return res.status(400).json({ error: 'team' });
  if (req.body.f && !FORMATIONS[req.body.f]) return res.status(400).json({ error: 'formation' });
  if (req.body.f) t.formation = req.body.f;
  arrange(t); save();
  res.json({ team: t });
});
app.post('/api/team/swap', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  if (!t || !t.cards[req.body.a] || !t.cards[req.body.b]) return res.status(400).json({ error: 'bad cards' });
  const a = t.slots.indexOf(req.body.a), b = t.slots.indexOf(req.body.b);
  const SP = slotPos(t), fits = (id, i) => i < 0 || t.cards[id].pos === SP[i];   // a player can only take a slot for his own position
  if (!fits(req.body.a, b) || !fits(req.body.b, a)) return res.status(400).json({ error: 'pos' });
  if (a >= 0 && b >= 0) [t.slots[a], t.slots[b]] = [t.slots[b], t.slots[a]];      // two squad players swap places
  else if (a >= 0) t.slots[a] = req.body.b;                                         // a reserve comes into the squad
  else if (b >= 0) t.slots[b] = req.body.a;
  else return res.status(400).json({ error: 'reserves' });
  save(); res.json({ team: t });
});
app.post('/api/card/rename', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  const c = t?.cards[req.body.id], name = cleanName(req.body.name);
  if (!c) return res.status(400).json({ error: 'bad card' });
  if (c.pid) return res.status(400).json({ error: 'real' });   // real players keep their names
  if (!name) return res.status(400).json({ error: 'name' });
  c.name = name; save(); res.json({ team: t });
});
app.post('/api/card/upgrade', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  const c = t?.cards[req.body.id], w = wallet(u.id);
  if (!c) return res.status(400).json({ error: 'bad card' });
  if (c.rating >= (c.cap || MAX_RATING)) return res.status(400).json({ error: 'max' });
  const cost = upCost(c.rating);
  if (w.coins < cost) return res.status(402).json({ error: 'coins', coins: w.coins });
  w.coins -= cost; c.xp = (c.xp || 0) + 1; track(u.id, 'train');
  let levelUp = false;
  if (c.xp >= sessionsNeeded(c.rating)) { c.rating++; c.xp = 0; levelUp = true; }
  save();
  res.json({ team: t, coins: w.coins, levelUp });
});

// ---------- Real players and packs ----------
// Ratings are Golazo's own numbers. Rarity comes from a player's top rating (cap).
const rarityOf = cap => (cap >= 90 ? 'legend' : cap >= 85 ? 'elite' : cap >= 78 ? 'rare' : 'common');
const BY_RARITY = { common: [], rare: [], elite: [], legend: [] };
for (const p of PLAYERS) BY_RARITY[rarityOf(p.cap)].push(p);
const PACKS = {   // odds are per card and are shown to players before they buy
  gift: { cards: 1, cost: {}, gift: true, odds: { common: 78, rare: 19, elite: 2.7, legend: 0.3 } },   // for a friend's first game: p.fp of them wait
  newyear: { cards: 1, cost: {}, ny: true, caps: [85, 86], full: true, odds: { elite: 100 } },   // 1–7 January 2027 (newyear.js). caps: only players with this highest rating · full: the card has it from the start
  welcome: { cards: 3, cost: {}, once: true, odds: { common: 70, rare: 30 } },
  starter: { cards: 1, cost: { coins: 400 }, odds: { common: 78, rare: 19, elite: 2.7, legend: 0.3 } },
  club:    { cards: 3, cost: { coins: 1500 }, odds: { common: 62, rare: 30, elite: 7, legend: 1 } },
  gold:    { cards: 1, cost: { gems: 50 }, odds: { rare: 70, elite: 26, legend: 4 } },
  legend:  { cards: 1, cost: { gems: 300 }, odds: { elite: 75, legend: 25 } },
};
const SELL = { rookie: 10, common: 60, rare: 200, elite: 600, legend: 1500 };
const MAX_RESERVES = 300;
function rollRarity(odds) {
  let x = crypto.randomInt(1_000_000) / 10_000;   // 0–99.9999
  for (const [r, pct] of Object.entries(odds)) { if ((x -= pct) < 0) return r; }
  return Object.keys(odds).pop();
}
const reservesOf = t => Object.keys(t.cards).filter(id => !t.slots.includes(id));
function levelUpTo(c, sessions) {   // a duplicate becomes free training for the copy you own
  let ups = 0; c.xp = (c.xp || 0) + sessions;
  while (c.rating < c.cap && c.xp >= sessionsNeeded(c.rating)) { c.xp -= sessionsNeeded(c.rating); c.rating++; ups++; }
  if (c.rating >= c.cap) c.xp = 0;
  return ups;
}
function giveCard(uid, t, p) {
  const rar = rarityOf(p.cap), w = wallet(uid);
  const own = Object.values(t.cards).find(c => c.pid === p.id);
  if (own) {
    if (own.rating >= own.cap) { w.coins += SELL[rar]; return { card: own, dupe: true, sold: SELL[rar] }; }
    return { card: own, dupe: true, ups: levelUpTo(own, 2) };
  }
  if (reservesOf(t).length >= MAX_RESERVES) {
    w.coins += SELL[rar];
    return { card: { pid: p.id, name: p.name, short: p.short, pos: p.pos, nat: p.nat, cap: p.cap, rar, rating: p.cap - 3 }, sold: SELL[rar], full: true };
  }
  const id = 'c' + (t.next++);
  const c = { id, pid: p.id, name: p.name, short: p.short, pos: p.pos, nat: p.nat, cap: p.cap, rar, rating: p.cap - 3 - crypto.randomInt(6), xp: 0 };
  if (p.legend) c.legend = true;
  if (p.img) c.img = p.img;   // only add an image URL you have the rights to use
  ensureFin(c);
  t.cards[id] = c;
  return { card: c, isNew: true };
}
// ---------- The invite page: +100 coins for each friend who plays 3 days, an Elite card and 3 days of Premium for 3 of them, a Legend and a month for 10 (invites.js) ----------
{ const old = {}; store.scan('profile', (id, p) => { if (p.ref && !db.profile[p.ref]?.invd?.includes(String(id))) (old[p.ref] ||= []).push(String(id)); }); for (const [r, l] of Object.entries(old)) { const p = db.profile[r]; if (p) p.invd = [...new Set([...(p.invd || []), ...l])].slice(0, 60); } if (Object.keys(old).length) save(); }   // friends invited before this page existed
const invHome = uid => { const p = db.profile[uid] || {}, n = p.invites || 0; return { n, ready: INV.STEPS.filter(s => n >= s.n && !p.invGot?.[s.n]).length, packs: p.fp || undefined }; };
function invOptions(uid, step) {   // three cards to choose from; they stay the same until one is taken
  const p = profile(uid), t = db.teams[uid], own = new Set(Object.values(t?.cards || {}).map(c => c.pid)), o = (p.invOpt ||= {});
  let ids = (o[step.n] || []).filter(id => PLAYERS.some(x => x.id === id) && !own.has(id));
  if (ids.length < 3) { const pool = BY_RARITY[step.rar].filter(x => !own.has(x.id) && !ids.includes(x.id)); while (ids.length < 3 && pool.length) ids.push(pool.splice(crypto.randomInt(pool.length), 1)[0].id); o[step.n] = ids; }
  return ids.map(id => PLAYERS.find(x => x.id === id)).map(x => ({ pid: x.id, name: x.name, short: x.short, pos: x.pos, nat: x.nat, cap: x.cap, rating: x.cap, rar: rarityOf(x.cap), legend: x.legend }));
}
function invView(uid) {
  INV.premium(uid); const p = profile(uid), n = p.invites || 0;
  return { n, packs: p.fp || 0, coins: INV.COINS, days: INV.DAYS, hasTeam: !!db.teams[uid], link: `https://t.me/${BOT_USERNAME}?start=ref_${uid}`,
    steps: INV.STEPS.map(s => ({ n: s.n, rar: s.rar, pm: s.pm, got: !!p.invGot?.[s.n], ready: n >= s.n && !p.invGot?.[s.n], cards: n >= s.n && !p.invGot?.[s.n] && db.teams[uid] ? invOptions(uid, s) : null })),
    friends: (p.invd || []).slice(-30).reverse().map(id => ({ id, p: db.profile[id] })).filter(x => x.p).map(x => ({ name: x.p.name || 'Player', ...who(x.id), days: INV.days(x.p), ok: !x.p.refWait })) };
}
app.post('/api/invite', (req, res) => { const u = auth(req, res); if (!u) return; const v = invView(u.id); v.pop = INV.take(u.id); save(); res.json(v); });
app.post('/api/invite/take', (req, res) => {
  const u = auth(req, res); if (!u) return; const p = profile(u.id), t = db.teams[u.id], s = INV.STEPS.find(x => x.n === Number(req.body.n));
  if (!s || (p.invites || 0) < s.n || p.invGot?.[s.n]) return res.status(400).json({ error: 'step' });
  if (!t) return res.json({ error: 'team' }); if (reservesOf(t).length >= MAX_RESERVES) return res.json({ error: 'full' });
  const x = invOptions(u.id, s).find(c => c.pid === req.body.pid), pl = x && PLAYERS.find(q => q.id === x.pid); if (!pl) return res.status(400).json({ error: 'card' });
  (p.invGot ||= {})[s.n] = pl.id; delete p.invOpt[s.n]; const g = giveCard(u.id, t, pl); if (s.rar === 'legend') track(u.id, 'legend'); save();
  res.json({ ok: true, card: g.card, view: invView(u.id) });
});
const packList = uid => Object.entries(PACKS)
  .filter(([id, p]) => (p.ny ? NY.ready(uid) : p.gift ? profile(uid).fp > 0 : !p.once || !profile(uid).welcome))
  .map(([id, p]) => ({ id, cards: p.cards, cost: p.cost, odds: p.odds, n: p.gift ? profile(uid).fp : undefined }));
app.post('/api/packs', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const w = wallet(u.id);
  res.json({ packs: packList(u.id), coins: w.coins, gems: w.gems, hasTeam: !!db.teams[u.id] });
});
function rollPack(uid, t, pk, packId) {
  t.next = Math.max(t.next || 0, ...Object.keys(t.cards).map(k => parseInt(k.slice(1)) + 1 || 0));
  // Never give a player this user has ever pulled before (owned now or sold). If a rarity runs out,
  // take an unpulled player from a higher rarity first, then a lower one. Coins only if every player is taken.
  t.got ||= [];
  const taken = new Set([...t.got, ...Object.values(t.cards).map(c => c.pid).filter(Boolean)]), ORDER = ['common', 'rare', 'elite', 'legend'];
  const got = [];
  for (let i = 0; i < pk.cards; i++) {
    const want = rollRarity(pk.odds), k = ORDER.indexOf(want);
    const tryOrder = [want, ...ORDER.slice(k + 1), ...ORDER.slice(0, k).reverse()];
    let pl = null, rar = want;
    for (const c of pk.caps ? [pk.caps, null] : [null]) for (const r of pl ? [] : tryOrder) { const pool = BY_RARITY[r].filter(x => !taken.has(x.id) && (!c || (x.cap >= c[0] && x.cap <= c[1]))); if (pool.length) { pl = pool[crypto.randomInt(pool.length)]; rar = r; break; } }
    if (!pl) { const c = SELL[want] * 2; wallet(uid).coins += c; got.push({ card: null, rar: want, allOwned: true, coins: c }); continue; }
    taken.add(pl.id); t.got.push(pl.id);
    const g = giveCard(uid, t, pl); if (pk.full && g.isNew) g.card.rating = g.card.cap;
    got.push({ ...g, rar }); if (rar === 'legend') track(uid, 'legend');
  }
  db.packLog ||= []; db.packLog.push({ uid, pack: packId, got: got.map(g => g.card?.pid || null), at: Date.now() });
  if (db.packLog.length > 5000) db.packLog.splice(0, db.packLog.length - 5000);
  return got;
}
app.post('/api/packs/open', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  if (!t) return res.status(400).json({ error: 'team' });
  const pk = Object.hasOwn(PACKS, String(req.body.pack)) && PACKS[req.body.pack], p = profile(u.id), w = wallet(u.id);
  if (!pk) return res.status(400).json({ error: 'pack' });
  if (pk.ny && !NY.ready(u.id)) return res.status(409).json({ error: 'opened' }); if (pk.ny && reservesOf(t).length >= MAX_RESERVES) return res.json({ error: 'full' });
  if (pk.once && p.welcome) return res.status(409).json({ error: 'opened' }); if (pk.gift && !p.fp) return res.status(409).json({ error: 'opened' });
  if ((pk.cost.coins || 0) > w.coins) return res.status(402).json({ error: 'coins' });
  if ((pk.cost.gems || 0) > w.gems) return res.status(402).json({ error: 'gems' });
  w.coins -= pk.cost.coins || 0; w.gems -= pk.cost.gems || 0;
  if (pk.ny) NY.opened(u.id); if (pk.once) p.welcome = true; if (pk.gift && !--p.fp) delete p.fp;
  if (!pk.once && !pk.gift && !pk.ny) track(u.id, 'pack');
  const got = rollPack(u.id, t, pk, req.body.pack);
  save();
  res.json({ got, coins: w.coins, gems: w.gems, team: t });
});
app.post('/api/card/sell', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  const c = t?.cards[req.body.id];
  if (!c) return res.status(400).json({ error: 'bad card' });
  if (t.slots.includes(c.id)) return res.status(400).json({ error: 'in squad' });
  const v = SELL[c.free ? 'rookie' : c.rar || 'rookie']; delete t.cards[c.id];
  const w = wallet(u.id); w.coins += v; save();
  res.json({ team: t, coins: w.coins, sold: v });
});

// ---------- Daily missions + achievements ----------
const MISSIONS = [   // off: retired, but keeps its place so the other days' picks stay the same
  { id: 'goals5', ev: 'goal', goal: 5, coins: 60 }, { id: 'top1', ev: 'top', goal: 1, coins: 50 },
  { id: 'battle1', ev: 'battle_win', goal: 1, coins: 80 }, { id: 'trivia3', ev: 'trivia_right', goal: 3, coins: 50 },
  { id: 'career1', ev: 'career_right', goal: 1, coins: 50 }, { id: 'train2', ev: 'train', goal: 2, coins: 40 },
  { id: 'pack1', ev: 'pack', goal: 1, coins: 50 }, { id: 'spin1', ev: 'spin', goal: 1, coins: 30 },
  { id: 'unl5', off: true }, { id: 'daily7', ev: 'daily_done', goal: 1, coins: 70 },
  { id: 'wordle1', ev: 'wordle', goal: 1, coins: 60 }, { id: 'keepy20', ev: 'keepy20', goal: 1, coins: 50 }, { id: 'gk3', ev: 'gk_save', goal: 3, coins: 60 },
];
const MISSION_BONUS_GEMS = 2;
const ACHIEVEMENTS = [
  { id: 'first', st: 'goals', goal: 1, coins: 20 }, { id: 'goals100', st: 'goals', goal: 100, gems: 5 }, { id: 'goals500', st: 'goals', goal: 500, gems: 15 },
  { id: 'tops25', st: 'tops', goal: 25, gems: 5 }, { id: 'trivia50', st: 'trivia_right', goal: 50, gems: 5 }, { id: 'career25', st: 'career_right', goal: 25, gems: 5 },
  { id: 'wins10', st: 'battle_win', goal: 10, gems: 5 }, { id: 'wins50', st: 'battle_win', goal: 50, gems: 15 }, { id: 'packs10', st: 'pack', goal: 10, gems: 5 },
  { id: 'legend1', st: 'legend', goal: 1, gems: 10 }, { id: 'streak7', st: 'streak', goal: 7, gems: 5 }, { id: 'streak30', st: 'streak', goal: 30, gems: 20 },
  { id: 'league1', st: 'league', goal: 1, gems: 3 }, { id: 'invite3', st: 'invite', goal: 3, gems: 10 },
];
function missionsToday() {   // the same 3 missions for everyone today
  let seed = [...today()].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 11);
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32;
  return MISSIONS.map(m => [rnd(), m]).filter(x => !x[1].off).sort((a, b) => a[0] - b[0]).slice(0, 3).map(x => x[1]);
}
function track(uid, ev, n = 1) {
  if (!uid) return;
  const p = profile(uid), st = (p.stats ||= {});
  st[ev] = (st[ev] || 0) + n;
  if (ev === 'goal') st.goals = (st.goals || 0) + n;
  if (ev === 'top') st.tops = (st.tops || 0) + n;
  const m = p.mis?.date === today() ? p.mis : (p.mis = { date: today(), prog: {}, claimed: [], bonus: false });
  m.prog[ev] = (m.prog[ev] || 0) + n;
}
const achProgress = (p, a) => Math.min(a.goal, a.st === 'streak' ? Math.max(p.stats?.streak || 0, p.streak || 0) : (p.stats?.[a.st] || 0));
app.post('/api/missions', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const p = profile(u.id), m = p.mis?.date === today() ? p.mis : { prog: {}, claimed: [], bonus: false };
  const list = missionsToday().map(x => ({ id: x.id, goal: x.goal, coins: x.coins, prog: Math.min(x.goal, m.prog[x.ev] || 0), claimed: m.claimed.includes(x.id) }));
  const ach = ACHIEVEMENTS.map(a => ({ id: a.id, goal: a.goal, coins: a.coins || 0, gems: a.gems || 0, prog: achProgress(p, a), claimed: (p.ach || []).includes(a.id) }));
  res.json({ list, bonusGems: MISSION_BONUS_GEMS, bonus: !!m.bonus, ach });
});
app.post('/api/missions/claim', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const p = profile(u.id), w = wallet(u.id), id = req.body.id;
  const m = p.mis?.date === today() ? p.mis : (p.mis = { date: today(), prog: {}, claimed: [], bonus: false });
  const ms = missionsToday();
  if (id === 'bonus') {
    if (m.bonus || ms.some(x => !m.claimed.includes(x.id))) return res.status(400).json({ error: 'not yet' });
    m.bonus = true; w.gems += MISSION_BONUS_GEMS; save(); return res.json({ gems: MISSION_BONUS_GEMS, wallet: { coins: w.coins, gems: w.gems } });
  }
  const x = ms.find(k => k.id === id);
  if (x) {
    if (m.claimed.includes(id) || (m.prog[x.ev] || 0) < x.goal) return res.status(400).json({ error: 'not yet' });
    m.claimed.push(id); w.coins += x.coins; save(); return res.json({ coins: x.coins, wallet: { coins: w.coins, gems: w.gems } });
  }
  const a = ACHIEVEMENTS.find(k => k.id === id);
  if (!a || (p.ach ||= []).includes(id) || achProgress(p, a) < a.goal) return res.status(400).json({ error: 'not yet' });
  p.ach.push(id); w.coins += a.coins || 0; w.gems += a.gems || 0; save();
  res.json({ coins: a.coins || 0, gems: a.gems || 0, wallet: { coins: w.coins, gems: w.gems } });
});

// ---------- Reports, admin, account deletion ----------
app.post('/api/report', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const p = profile(u.id), d = today();
  p.rep = p.rep?.date === d ? p.rep : { date: d, n: 0 };
  if (p.rep.n >= 20) return res.status(429).json({ error: 'limit' });
  const kinds = ['prompt', 'trivia', 'career', 'other'], reasons = ['accepted', 'rejected', 'wrongq', 'other'];
  const r = { id: crypto.randomBytes(4).toString('hex'), uid: u.id, name: u.first_name, at: Date.now(),
    kind: kinds.includes(req.body.kind) ? req.body.kind : 'other', reason: reasons.includes(req.body.reason) ? req.body.reason : 'other',
    item: String(req.body.item || '').slice(0, 80), answer: String(req.body.answer || '').slice(0, 60), text: String(req.body.text || '').slice(0, 300) };
  (db.reports ||= []).push(r); if (db.reports.length > 2000) db.reports.splice(0, db.reports.length - 2000);
  p.rep.n++; save();
  if (ADMIN) bot.api.sendMessage(ADMIN, `🚩 Report (${r.kind}, ${r.reason}) from ${r.name}\n${r.item}${r.answer ? `\nAnswer: ${r.answer}` : ''}${r.text ? `\n“${r.text}”` : ''}`).catch(() => {});
  res.json({ ok: true });
});
const adminOnly = (req, res) => { const u = userFrom(req.body.initData); if (!isAdmin(u)) { res.status(403).json({ error: 'admin' }); return null; } return u; };
app.post('/api/admin', (req, res) => {
  if (!adminOnly(req, res)) return;
  const d = today(), wk = new Date(Date.now() - 7 * 864e5).toISOString().slice(0, 10);
  const paid = db.payments.filter(x => !x.back), stars = paid.reduce((a, x) => a + (x.stars || 0), 0);   // back: Stars given back (refund.js)
  let users = 0, botUsers = 0, week = 0, gems = 0;
  store.scan('profile', (id, p) => { users++; if (p.chat) botUsers++; if ((p.seen || p.last || '') >= wk) week++; });
  store.scan('wallet', (id, w) => { gems += w.gems || 0; });
  res.json({
    users, botUsers, today: Object.keys(store.peek('scores', d) || {}).length,
    week, teams: store.count('teams'), leagues: Object.keys(db.leagues).length,
    packs: (db.packLog || []).length, payments: paid.length, stars, gems,
    reports: (db.reports || []).filter(r => !r.done).slice(-40).reverse(),
    server: store.stats(), stats: STATS.report(),
  });
});
app.post('/api/admin/report', (req, res) => {
  if (!adminOnly(req, res)) return;
  const r = (db.reports || []).find(x => x.id === req.body.id); if (r) { r.done = true; save(); }
  res.json({ ok: !!r });
});
app.post('/api/admin/grant', (req, res) => {
  if (!adminOnly(req, res)) return;
  const id = String(req.body.user || '').trim(), gems = parseInt(req.body.gems) || 0, coins = parseInt(req.body.coins) || 0;
  if (!db.profile[id]) return res.status(404).json({ error: 'user' });
  const w = wallet(id); w.gems = Math.max(0, w.gems + gems); w.coins = Math.max(0, w.coins + coins);
  if (typeof req.body.ban === 'boolean') db.profile[id].banned = req.body.ban;
  save(); res.json({ ok: true, wallet: w, banned: !!db.profile[id].banned });
});
let broadcasting = false;
app.post('/api/admin/broadcast', async (req, res) => {
  if (!adminOnly(req, res)) return;
  const text = String(req.body.text || '').trim().slice(0, 1000);
  if (text.length < 3 || broadcasting) return res.status(400).json({ error: text.length < 3 ? 'text' : 'busy' });
  broadcasting = true; res.json({ started: true });
  let sent = 0;
  const ids = []; store.scan('profile', (id, p) => { if (p.chat && !p.banned) ids.push(id); });
  await NOTIFY.bulk(ids, async id => {
    try { await NOTIFY.one(() => bot.api.sendMessage(id, text, { reply_markup: new InlineKeyboard().webApp('▶ Play', WEBAPP_URL) })); sent++; } catch (e) { if (e.error_code === 403 && db.profile[id]) { db.profile[id].chat = false; save(); } }
  });
  broadcasting = false; save(); if (ADMIN) bot.api.sendMessage(ADMIN, `📣 Broadcast sent to ${sent} players.`).catch(() => {});
});

// ---------- Leagues: weekly tables from the daily match ----------
const weekStart = (d = new Date()) => { const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate())); x.setUTCDate(x.getUTCDate() - (x.getUTCDay() + 6) % 7); return x; };
const weekKey = st => st.toISOString().slice(0, 10);
const weekDates = st => Array.from({ length: 7 }, (_, i) => new Date(st.getTime() + i * 864e5).toISOString().slice(0, 10));
const nameOf = uid => db.profile[uid]?.name || Object.values(store.peek('scores') || {}).find(day => day[uid])?.[uid]?.name || 'Player';
const WEEK_CACHE = new Map();   // week → points per player. New points are added to it at once (addDaily); the full count is repeated now and then, less often when it takes long
function weekTotals(st) {
  const k = weekKey(st), c = WEEK_CACHE.get(k);
  if (c && Date.now() - c.at < c.keep) return c.tot;
  const tot = {}, t0 = performance.now();
  const add = (uid, n) => { tot[uid] = (tot[uid] || 0) + n; }; for (const d of weekDates(st)) store.eachTotal(d, add);
  for (const x of WEEK_CACHE.keys()) if (WEEK_CACHE.size > 1 && x !== weekKey(weekStart())) WEEK_CACHE.delete(x);
  WEEK_CACHE.set(k, { at: Date.now(), tot, keep: Math.min(60e3, Math.max(5000, (performance.now() - t0) * 200)) });
  return tot;
}
// In every table the same points give the same place and the same prize (1, 1, 3), and the order is always the same, also after a restart.
const placed = (list, points) => { let p = 0; return list.map((x, i) => (p = i && points(list[i - 1]) === points(x) ? p : i + 1)); };   // the places for a list that is sorted already
const byId = (a, b) => (a < b ? -1 : 1);
function places(tot) {
  const list = Object.entries(tot).sort((a, b) => b[1] - a[1] || byId(a[0], b[0])), P = placed(list, x => x[1]); return { list, rank: new Map(list.map(([id], i) => [id, P[i]])) };
}
// Everyone's place this week. With few players it is always fresh; with thousands it is sorted again at most every few seconds.
let WEEK_ORDER = null;
function weekOrder(st) {
  const tot = weekTotals(st), k = weekKey(st), o = WEEK_ORDER;
  if (o && o.k === k && Date.now() - o.at < o.keep) return o;
  const t0 = performance.now(), { list, rank } = places(tot), ms = performance.now() - t0;
  return (WEEK_ORDER = { k, at: Date.now(), keep: list.length < 2000 ? 0 : Math.min(30e3, Math.max(3000, ms * 200)), list, rank });
}
// ---------- Daily score: every daily game adds to one total (Today's match, Career, Trivia, Wordle, Grid) ----------
// x.total is the whole day; x.m is Today's match alone; x.g holds the other games' points by name.
const matchPts = x => x ? (x.m ?? Math.max(0, (x.total || 0) - Object.values(x.g || {}).reduce((a, b) => a + b, 0))) : 0;
function addDaily(uid, name, game, pts) {
  pts = Math.round(pts); if (!(pts > 0)) return;
  const d = today(), me = ((db.scores[d] ||= {})[uid] ||= { name: name || nameOf(uid), total: 0, answered: {} });
  if (game === 'match') me.m = matchPts(me) + pts; else (me.g ||= {})[game] = (me.g[game] || 0) + pts;
  me.total = (me.total || 0) + pts;
  const wc = WEEK_CACHE.get(weekKey(weekStart())); if (wc) wc.tot[uid] = (wc.tot[uid] || 0) + pts;
  if (TOP_CACHE.d === d && (TOP_CACHE.list.length < 10 || me.total > TOP_CACHE.list[TOP_CACHE.list.length - 1].total)) TOP_CACHE.at = 0;
  return me;
}
const dailyParts = x => ({ match: matchPts(x), career: x?.g?.career || 0, trivia: x?.g?.trivia || 0, wordle: x?.g?.wordle || 0, grid: x?.g?.grid || 0, who: x?.g?.who || 0 });
let TOP_CACHE = { d: '', at: 0, list: [] };   // today's top 10, worked out at most every 3 s
function topToday(n) {
  const d = today();
  if (TOP_CACHE.d !== d || Date.now() - TOP_CACHE.at > 3000) {
    const best = [], day = store.peek('scores', d);
    for (const uid in day) {
      const x = day[uid], z = best[9]; if (z && (x.total < z.total || (x.total === z.total && uid > z.uid))) continue;
      best.push({ uid, name: x.name, total: x.total }); best.sort((a, b) => b.total - a.total || byId(a.uid, b.uid)); if (best.length > 10) best.pop();
    }
    TOP_CACHE = { d, at: Date.now(), list: best.map(({ uid, ...x }) => ({ ...x, ...who(uid) })) };
  }
  return TOP_CACHE.list.slice(0, n);
}
const WEEK_PRIZES = [30, 20, 10];   // gems for the places 1 to 3 each week. Who shares a place gets the same prize (at most 10 players)
function settleLastWeek() {
  const prev = new Date(weekStart().getTime() - 7 * 864e5), key = weekKey(prev);
  if (db.weekPaid[key]) return;
  db.weekPaid[key] = true;
  const { list, rank } = places(weekTotals(prev)), top = list.filter(([uid, p]) => p > 0 && rank.get(uid) <= 3).slice(0, 10);
  top.forEach(([uid, pts]) => {
    const i = rank.get(uid) - 1;
    wallet(uid).gems += WEEK_PRIZES[i];
    tell(uid, 'res', sayTo(uid, 'week_prize', { i: i + 1, p: pts, g: WEEK_PRIZES[i] }));
  });
  save();
}
const CODE_ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const newCode = () => { let c; do { c = Array.from({ length: 6 }, () => CODE_ABC[crypto.randomInt(CODE_ABC.length)]).join(''); } while (db.leagues[c]); return c; };
const leagueLink = (code, uid) => INV.signed(`https://t.me/${BOT_USERNAME}?start=league_${code}`, uid);
function leagueRows(lg, uid, tot) {
  const rows = lg.members.map(m => ({ name: nameOf(m), ...who(m), points: tot[m] || 0, me: String(m) === String(uid) })).sort((a, b) => b.points - a.points), P = placed(rows, r => r.points);
  return rows.map((r, i) => ({ ...r, rank: P[i] }));
}
function joinLeague(uid, code) {
  const lg = db.leagues[String(code || '').toUpperCase().trim()];   // (upper case, so no trick word can get through)
  if (!lg) return { error: 'code' };
  const p = profile(uid); p.leagues ||= [];
  if (lg.members.map(String).includes(String(uid))) return { lg };
  if (lg.members.length >= 200) return { error: 'full' };
  if (p.leagues.length >= 10) return { error: 'many' };
  lg.members.push(uid); p.leagues.push(lg.code); track(uid, 'league'); save();
  return { lg, joined: true };
}
// ---------- Friends and profiles ----------
// Friends are kept in each player's profile (friends: [ids], freq: incoming requests). A friend code finds a player;
// opening a friend's invite link makes you friends straight away (they shared it with you).
db.codes ||= {};
const FRIENDS_MAX = 200, FAV_CLUBS = ['RMA', 'BAR', 'ATM', 'MUN', 'LIV', 'ARS', 'CHE', 'MCI', 'TOT', 'JUV', 'MIL', 'INT', 'BAY', 'BVB', 'PSG'];
function friendCode(uid) {
  const p = profile(uid);
  if (p.code && db.codes[p.code] === String(uid)) return p.code;
  let c; do { c = Array.from({ length: 6 }, () => CODE_ABC[crypto.randomInt(CODE_ABC.length)]).join(''); } while (db.codes[c] || db.leagues[c]);
  db.codes[c] = String(uid); p.code = c; save(); return c;
}
const areFriends = (a, b) => (db.profile[a]?.friends || []).includes(String(b));
function makeFriends(a, b) {
  a = String(a); b = String(b); if (a === b || !db.profile[a] || !db.profile[b]) return false;
  for (const [x, y] of [[a, b], [b, a]]) { const p = profile(x); p.friends ||= []; if (!p.friends.includes(y) && p.friends.length < FRIENDS_MAX) p.friends.push(y); p.freq = (p.freq || []).filter(r => r.id !== y); }
  save(); return true;
}
function friendCard(id) {
  const p = db.profile[id]; if (!p) return null;
  const t = db.teams[id];
  return { id: String(id), name: p.name || 'Player', ...who(id), nat: p.nat || null, club: t ? { name: t.name, color: t.color || 0, crest: t.crest || null, rating: teamRating(t) } : null,
    streak: streakNow(p), today: db.scores[today()]?.[id]?.total || 0, week: weekTotals(weekStart())[id] || 0, seen: p.seen || p.last || null, div: typeof rankedOf === 'function' ? rankedOf(id).div : null };
}
app.post('/api/friends', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const p = profile(u.id), list = (p.friends || []).map(friendCard).filter(Boolean);
  res.json({ code: friendCode(u.id), link: `https://t.me/${BOT_USERNAME}?start=ref_${u.id}`, me: friendCard(u.id), friends: list,
    requests: (p.freq || []).map(r => ({ id: r.id, name: db.profile[r.id]?.name || 'Player', pm: PREM.on(r.id) ? 1 : undefined, club: db.teams[r.id]?.name || null, crest: db.teams[r.id] ? { name: db.teams[r.id].name, color: db.teams[r.id].color || 0, crest: db.teams[r.id].crest || null } : null })) });
});
app.post('/api/friends/add', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const id = db.codes[String(req.body.code || '').toUpperCase().trim()];
  if (!id) return res.json({ error: 'code' });
  if (id === String(u.id)) return res.json({ error: 'self' });
  if (areFriends(u.id, id)) return res.json({ error: 'already' });
  const me = profile(u.id);
  if ((me.freq || []).some(r => r.id === id)) { makeFriends(u.id, id); return res.json({ ok: true, friends: true }); }   // they had asked you already
  const them = profile(id); them.freq ||= [];
  if (!them.freq.some(r => r.id === String(u.id))) {
    them.freq.unshift({ id: String(u.id), at: Date.now() }); them.freq = them.freq.slice(0, 50);
    tell(id, 'fr', sayTo(id, 'friend_ask', { n: me.name || sayTo(id, 'player') }), { btn: sayTo(id, 'b_request'), url: `${WEBAPP_URL}?friends=1`, key: 'ask:' + u.id });
  }
  save(); res.json({ ok: true, sent: true, name: them.name || 'Player' });
});
app.post('/api/friends/answer', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const id = String(req.body.id || ''), me = profile(u.id);
  if (!(me.freq || []).some(r => r.id === id)) return res.json({ error: 'request' });
  me.freq = me.freq.filter(r => r.id !== id);
  if (req.body.ok) { makeFriends(u.id, id); tell(id, 'fr', sayTo(id, 'friend_yes', { n: me.name || sayTo(id, 'player') })); }
  save(); res.json({ ok: true });
});
app.post('/api/friends/remove', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const id = String(req.body.id || '');
  for (const [x, y] of [[String(u.id), id], [id, String(u.id)]]) { const p = db.profile[x]; if (p?.friends) p.friends = p.friends.filter(f => f !== y); }
  save(); res.json({ ok: true });
});
app.post('/api/profile', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const id = String(req.body.id || u.id), self = id === String(u.id);
  if (!self && !areFriends(u.id, id)) return res.status(403).json({ error: 'private' });
  const p = db.profile[id]; if (!p) return res.status(404).json({ error: 'user' });
  const t = db.teams[id];
  res.json({ self, id, name: p.name || 'Player', ...who(id), fav: (p.fav?.t && MYT.team(p.fav.t)) || p.fclub || null, mt: self && MYT.on(), nat: p.nat || null, since: p.since || null,
    club: t ? { name: t.name, color: t.color || 0, kit: t.kit || null, crest: t.crest || null, rating: teamRating(t), stadium: t.stadium?.lvl || 1, cupWins: t.cupWins || 0, cards: Object.keys(t.cards || {}).length } : null,
    stats: { days: p.days || 0, streak: streakNow(p), best: p.stats?.streak || 0, bw: p.bw || 0, bl: p.bl || 0, invites: p.invites || 0, today: db.scores[today()]?.[id]?.total || 0, week: weekTotals(weekStart())[id] || 0 },
    ach: (p.ach || []).slice(-12), friends: (p.friends || []).length, ranked: typeof rankedOf === 'function' ? rankedOf(id) : null });
});
app.post('/api/profile/edit', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const p = profile(u.id);
  if ('fav' in req.body) p.fclub = FAV_CLUBS.includes(req.body.fav) ? req.body.fav : null;   // p.fav is the club followed in My team
  if ('nat' in req.body) p.nat = /^[A-Z]{3}$/.test(String(req.body.nat || '')) ? req.body.nat : null;
  save(); res.json({ ok: true, fav: (p.fav?.t && MYT.team(p.fav.t)) || p.fclub || null, nat: p.nat });
});

// "My player": how your 3D player looks in every 3D game. Only small whole numbers are kept (the same list as LOOKS in public/player3d.js).
const LOOK_N = { f: 6, s: 8, h: 12, c: 12, b: 6, w: 3, t: 5, o: 12, v: 2, k: 2, j: 2, x: 32, g: 6, l: 2, n: 100, u: 4, e: 4 };   // o 11, u (shirt) and e (celebration): Premium only, see premium.js
const cleanLook = l => Object.fromEntries(Object.entries(LOOK_N).map(([k, n]) => [k, Math.max(0, Math.min(n - 1, parseInt(l?.[k]) || 0))]));
app.post('/api/look', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  if (!req.body.look || typeof req.body.look !== 'object') return res.status(400).json({ error: 'look' });
  const p = profile(u.id); p.look = PREM.keepLook(u.id, p.look, cleanLook(req.body.look));
  save(); res.json({ ok: true, look: PREM.look(u.id) });
});

app.post('/api/leagues', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  settleLastWeek();
  const st = weekStart(), tot = weekTotals(st), p = profile(u.id);
  const mine = (p.leagues || []).map(c => db.leagues[c]).filter(Boolean).map(lg => {
    const rows = leagueRows(lg, u.id, tot); return { code: lg.code, name: lg.name, members: lg.members.length, rank: rows.find(r => r.me)?.rank || 0, leader: rows[0]?.name || '' };
  });
  const { list: global, rank } = weekOrder(st);
  res.json({ ends: st.getTime() + 7 * 864e5, mine, me: { points: tot[u.id] || 0, rank: rank.get(String(u.id)) || 0 },
    global: global.slice(0, 30).map(([id, pts]) => ({ rank: rank.get(id), name: nameOf(id), ...who(id), points: pts, me: String(id) === String(u.id) })), prizes: WEEK_PRIZES, players: global.length });
});
app.post('/api/leagues/create', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const name = cleanName(req.body.name, 24), p = profile(u.id);
  if (!name) return res.status(400).json({ error: 'name' });
  if ((p.leagues || []).length >= 10) return res.status(400).json({ error: 'many' });
  const code = newCode();
  db.leagues[code] = { code, name, owner: u.id, members: [u.id], created: Date.now() };
  (p.leagues ||= []).push(code); track(u.id, 'league'); save();
  res.json({ code, link: leagueLink(code, u.id) });
});
app.post('/api/leagues/join', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const r = joinLeague(u.id, req.body.code);
  if (r.error) return res.status(400).json({ error: r.error });
  res.json({ code: r.lg.code, joined: !!r.joined });
});
app.post('/api/leagues/leave', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const lg = db.leagues[req.body.code], p = profile(u.id);
  if (!lg?.members) return res.status(400).json({ error: 'code' });
  lg.members = lg.members.filter(m => String(m) !== String(u.id)); p.leagues = (p.leagues || []).filter(c => c !== lg.code);
  if (!lg.members.length) delete db.leagues[lg.code]; else if (String(lg.owner) === String(u.id)) lg.owner = lg.members[0];
  save(); res.json({ ok: true });
});
app.post('/api/leagues/table', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const lg = db.leagues[req.body.code];
  if (!lg?.members || !lg.members.map(String).includes(String(u.id))) return res.status(404).json({ error: 'code' });
  const st = weekStart();
  res.json({ code: lg.code, name: lg.name, link: leagueLink(lg.code, u.id), ends: st.getTime() + 7 * 864e5, rows: leagueRows(lg, u.id, weekTotals(st)) });
});

// ---------- Footballer Wordle: one secret surname a day, 6 tries, checked on the server ----------
const WORDLE_TRIES = 6, WORDLE_COINS = [300, 250, 200, 150, 100, 60];
const deaccent = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const WORDLE_POOL = PLAYERS.filter(p => p.cap >= 80).map(p => {
  const sh = deaccent(p.short || p.name).replace(/^([A-Z]\.\s*)+/, '').trim();
  return /^[A-Za-z]{4,8}$/.test(sh) ? { p, w: sh.toUpperCase() } : null;
}).filter(Boolean);
const dayNo = d => Math.floor(Date.parse(d + 'T00:00:00Z') / 864e5);
const WORDLE_START = dayNo('2026-12-17');
// From db.wdFrom on: only players that nearly everybody knows. The days before keep the old list, so a game that is being played and the past days don't change.
const WORDLE_TOP = ('MESSI RONALDO MBAPPE HAALAND NEUER MODRIC SALAH KANE RAMOS RODRI DEMBELE COURTOIS ALISSON MUSIALA WIRTZ PEDRI SAKA PALMER RICE VALVERDE KIMMICH VITINHA SALIBA DIAS HAKIMI LAUTARO OBLAK MAIGNAN MARTINEZ BERNARDO ALVAREZ ISAK FODEN RUDIGER '
  + 'BARELLA RAPHINHA GYOKERES GVARDIOL OSIMHEN MENDES DIAZ KOUNDE WILLIAMS LEAO CARVAJAL EDERSON RODRYGO MILITAO OLMO THURAM THEO PULISIC BENZEMA KANTE NEYMAR SUAREZ GAVI CUBARSI OLISE DOUE NEVES CAICEDO DAVIES CASEMIRO DYBALA GUNDOGAN SANE HAVERTZ MULLER WALKER RASHFORD GREALISH '
  + 'MORATA CANCELO SIMONS DEPAY LUKAKU NUNEZ SZCZESNY MARMOUSH MANE GULER MAHREZ XHAKA CAVANI NAVAS ALEXIS JAMES ARAUJO GNABRY SESKO PELE MARADONA ZIDANE CRUYFF MALDINI HENRY INIESTA XAVI KAKA BUFFON CASILLAS CAFU PIRLO KROOS DJEPAROV BECKHAM GERRARD LAMPARD ROONEY TERRY RIBERY '
  + 'KLOSE LAHM TOTTI RAUL PUYOL VILLA TORRES ALONSO BUSQUETS PIQUE SILVA FABREGAS ROBBEN SNEIJDER FIGO RIVALDO ALVES MARCELO AGUERO TEVEZ CECH DROGBA TOURE BALE GIGGS HAZARD KOMPANY HUMMELS BALLACK KAHN YASHIN').split(' ').map(w => WORDLE_POOL.find(x => x.w === w)).filter(Boolean);
db.wdFrom ||= new Date(Date.now() + 864e5).toISOString().slice(0, 10);
function wordleOf(d) {   // walks through the whole pool before any player comes back
  if (d >= db.wdFrom) { const n = WORDLE_TOP.length, k = dayNo(d) - WORDLE_START; let step = 61; while (n % step === 0) step++; return { ...WORDLE_TOP[(k * step + 40) % n], no: k + 1 }; }
  const n = WORDLE_POOL.length, gcd = (a, b) => (b ? gcd(b, a % b) : a);
  let step = 97; while (gcd(step, n) !== 1) step++;
  const k = dayNo(d) - WORDLE_START;
  return { ...WORDLE_POOL[(((k * step + 13) % n) + n) % n], no: k + 1 };
}
function wordleScore(guess, ans) {   // g = right spot, y = in the name, x = not in it
  const r = Array(ans.length).fill('x'), left = {};
  for (let i = 0; i < ans.length; i++) { if (guess[i] === ans[i]) r[i] = 'g'; else left[ans[i]] = (left[ans[i]] || 0) + 1; }
  for (let i = 0; i < ans.length; i++) if (r[i] !== 'g' && left[guess[i]] > 0) { r[i] = 'y'; left[guess[i]]--; }
  return r.join('');
}
const wordleMe = (uid, d = today()) => { db.wordle ||= {}; return ((db.wordle[d] ||= {})[uid] ||= { g: [], done: false, won: false }); };
const wordleHome = uid => { const m = db.wordle?.[today()]?.[uid]; return { done: !!m?.done, won: !!m?.won, tries: m?.g.length || 0 }; };
function wordleView(uid) {
  const d = today(), x = wordleOf(d), me = wordleMe(uid, d), p = profile(uid);
  const v = { no: x.no, len: x.w.length, tries: WORDLE_TRIES, guesses: me.g.map(w => ({ w, r: wordleScore(w, x.w) })), done: me.done, won: me.won, earned: me.earned || 0, streak: p.wst?.last === d || p.wst?.last === yesterday() ? p.wst.n : 0 };
  if (me.g.length >= 2 || me.done) v.hint = { nat: x.p.nat, pos: x.p.pos };
  if (me.done) v.card = { pid: x.p.id, name: x.p.name, short: x.p.short, pos: x.p.pos, nat: x.p.nat, cap: x.p.cap, rating: x.p.cap, rar: rarityOf(x.p.cap), legend: !!x.p.legend }, v.answer = x.w;
  return v;
}
app.post('/api/wordle', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  res.json(wordleView(u.id));
});
app.post('/api/wordle/guess', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const d = today(), x = wordleOf(d), me = wordleMe(u.id, d);
  const w = deaccent(req.body.w || '').toUpperCase().replace(/[^A-Z]/g, '');
  if (me.done) return res.status(409).json({ error: 'done' });
  if (w.length !== x.w.length) return res.status(400).json({ error: 'len' });
  me.g.push(w);
  if (w === x.w || me.g.length >= WORDLE_TRIES) {
    me.done = true; me.won = w === x.w;
    const p = profile(u.id);
    if (me.won) {
      me.earned = WORDLE_COINS[me.g.length - 1]; wallet(u.id).coins += me.earned; track(u.id, 'wordle'); addDaily(u.id, u.first_name, 'wordle', me.earned);
      p.wst = { n: (p.wst?.last === yesterday() ? p.wst.n : 0) + 1, last: d };
    }
    INV.ended(u.id, 'wordle', { won: me.won, rows: me.g });
    for (const k of Object.keys(db.wordle)) if (dayNo(k) < dayNo(d) - 1) delete db.wordle[k];   // only today's is ever shown
  }
  save();
  res.json({ ...wordleView(u.id), coins: wallet(u.id).coins });
});

// ---------- Stadium: bigger stands bring ticket money and home advantage ----------
const STADIUM = [   // seats, and the coins it costs to build up to that level
  { cap: 5000, cost: 0 }, { cap: 10000, cost: 2000 }, { cap: 18000, cost: 5000 }, { cap: 28000, cost: 10000 },
  { cap: 40000, cost: 18000 }, { cap: 55000, cost: 30000 }, { cap: 70000, cost: 50000 }, { cap: 85000, cost: 80000 },
];
const STADIUM_HOURS = 12;   // ticket money piles up for at most 12 hours, then waits for you
const stPerHour = lvl => Math.round(STADIUM[lvl - 1].cap / 500);   // 5,000 seats → 10 coins an hour
const stHome = lvl => Math.floor(lvl / 2);                          // +rating in battles you start
const stadiumOf = t => (t.stadium ||= { lvl: 1, name: `${t.name} Arena`.slice(0, 28), seats: t.color || 0, since: Date.now() });
const stStored = s => Math.floor(Math.min(STADIUM_HOURS, (Date.now() - s.since) / 36e5) * stPerHour(s.lvl));
function stadiumView(t) {
  const s = stadiumOf(t), nx = STADIUM[s.lvl];
  return { lvl: s.lvl, max: STADIUM.length, name: s.name, seats: s.seats, cap: STADIUM[s.lvl - 1].cap, perHour: stPerHour(s.lvl), home: stHome(s.lvl),
    stored: stStored(s), hours: STADIUM_HOURS, fullAt: s.since + STADIUM_HOURS * 36e5,
    next: nx ? { cap: nx.cap, cost: nx.cost, perHour: stPerHour(s.lvl + 1), home: stHome(s.lvl + 1) } : null };
}
const stadiumHome = t => { if (!t) return null; const s = stadiumOf(t); return { lvl: s.lvl, stored: stStored(s), full: Date.now() >= s.since + STADIUM_HOURS * 36e5 }; };
function stadiumReq(req, res) {
  const u = userFrom(req.body.initData);
  if (!u) { res.status(401).json({ error: 'auth' }); return {}; }
  const t = db.teams[u.id]; if (!t) { res.status(400).json({ error: 'team' }); return {}; }
  return { u, t, s: stadiumOf(t), w: wallet(u.id) };
}
app.post('/api/stadium', (req, res) => { const { t, w } = stadiumReq(req, res); if (!t) return; res.json({ ...stadiumView(t), coins: w.coins, gems: w.gems }); });
app.post('/api/stadium/collect', (req, res) => {
  const { t, s, w } = stadiumReq(req, res); if (!t) return;
  const got = stStored(s); if (got <= 0) return res.status(400).json({ error: 'empty' });
  w.coins += got; s.since = Date.now(); save();
  res.json({ ...stadiumView(t), got, coins: w.coins, gems: w.gems });
});
app.post('/api/stadium/upgrade', (req, res) => {
  const { u, t, s, w } = stadiumReq(req, res); if (!t) return;
  if (req.body.lvl != null && +req.body.lvl !== s.lvl) return res.json({ error: 'changed', ...stadiumView(t), coins: w.coins, gems: w.gems });   // a second tap: this level is already built
  const nx = STADIUM[s.lvl]; if (!nx) return res.status(400).json({ error: 'max' });
  if (w.coins < nx.cost) return res.status(400).json({ error: 'coins' });
  const got = stStored(s);   // pay out the ticket money first so nothing is lost
  w.coins += got - nx.cost; s.since = Date.now(); s.lvl++; track(u.id, 'stadium'); save();
  res.json({ ...stadiumView(t), got, coins: w.coins, gems: w.gems, upgraded: true });
});
app.post('/api/stadium/style', (req, res) => {
  const { t, s, w } = stadiumReq(req, res); if (!t) return;
  if (req.body.name != null) {
    const n = String(req.body.name).replace(/\s+/g, ' ').trim();
    if (n.length < 2 || n.length > 28 || !/^[\p{L}\p{N} .'’&-]+$/u.test(n)) return res.status(400).json({ error: 'name' });
    s.name = n;
  }
  if (req.body.seats != null) s.seats = Math.max(0, Math.min(5, parseInt(req.body.seats) || 0));
  save(); res.json({ ...stadiumView(t), coins: w.coins, gems: w.gems });
});

// ---------- Squad challenges: hand in players you don't need, get a pack ----------
// Only reserves (not in your starting 11 or bench) and only real players, never rookies.
// Players you hand in are gone for good, like sold players: packs won't give them again.
const RANK = { common: 1, rare: 2, elite: 3, legend: 4 };
const SBC = [
  { id: 'bench3', n: 3, reward: { coins: 500 } },
  { id: 'nation3', n: 3, sameNat: true, reward: { pack: 'club' } },
  { id: 'def4', n: 4, pos: 'DEF', reward: { pack: 'club' } },
  { id: 'rare4', n: 4, minRar: 'rare', reward: { pack: 'gold' } },
  { id: 'elite3', n: 3, minRar: 'elite', reward: { pack: 'legend' }, weekly: true },
];
const sbcKey = c => (c.weekly ? 'w' + weekKey(weekStart()) : today());
const sbcFits = (c, card) => card.pid && !card.free && (!c.pos || card.pos === c.pos) && (!c.minRar || RANK[card.rar] >= RANK[c.minRar]);
function sbcCheck(c, cards) {   // returns a reason code, or '' if this set of players completes the challenge
  if (cards.length !== c.n) return 'count';
  if (cards.some(x => !sbcFits(c, x))) return 'fit';
  if (c.sameNat && new Set(cards.map(x => x.nat)).size !== 1) return 'nation';
  return '';
}
app.post('/api/sbc', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  if (!t) return res.status(400).json({ error: 'team' });
  const done = profile(u.id).sbc || {};
  res.json({ list: SBC.map(c => ({ id: c.id, n: c.n, pos: c.pos || null, minRar: c.minRar || null, sameNat: !!c.sameNat, reward: c.reward, weekly: !!c.weekly, done: done[c.id] === sbcKey(c) })), resetAt: weekStart().getTime() + 7 * 864e5 });
});
app.post('/api/sbc/submit', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  if (!t) return res.status(400).json({ error: 'team' });
  const c = SBC.find(x => x.id === req.body.id), p = profile(u.id), w = wallet(u.id);
  if (!c) return res.status(400).json({ error: 'id' });
  if ((p.sbc ||= {})[c.id] === sbcKey(c)) return res.status(409).json({ error: 'done' });
  const ids = [...new Set((req.body.cards || []).map(String))];
  if (ids.some(id => !t.cards[id] || t.slots.includes(id))) return res.status(400).json({ error: 'cards' });
  const why = sbcCheck(c, ids.map(id => t.cards[id])); if (why) return res.status(400).json({ error: why });
  for (const id of ids) { (t.got ||= []).includes(t.cards[id].pid) || t.got.push(t.cards[id].pid); delete t.cards[id]; }
  p.sbc[c.id] = sbcKey(c); track(u.id, 'sbc');
  let got = null;
  if (c.reward.coins) w.coins += c.reward.coins;
  if (c.reward.pack) got = rollPack(u.id, t, PACKS[c.reward.pack], 'sbc:' + c.id);
  save();
  res.json({ ok: true, got, pack: c.reward.pack || null, coins: w.coins, gems: w.gems, team: t, reward: c.reward });
});

// ---------- Home, rewards, language, invites ----------
app.post('/api/home', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const d = today(), p = profile(u.id), day = db.scores[d] || {}, t = db.teams[u.id], w = wallet(u.id);
  if (u.first_name && p.name !== u.first_name) p.name = String(u.first_name).slice(0, 32);
  const photo = typeof u.photo_url === 'string' && /^https:\/\/([a-z0-9-]+\.)*(t\.me|telegram\.org|telesco\.pe|cdn-telegram\.org|telegram-cdn\.org)\//i.test(u.photo_url) ? u.photo_url.slice(0, 300) : null;   // the Telegram profile photo, only from Telegram's own addresses
  if (photo !== (p.photo || null)) { if (photo) p.photo = photo; else delete p.photo; }
  { const n = p.hrs?.at(-1), z = p.tz, g = p.dga; NOTIFY.noteOpen(p, req.body.tz); if (p.hrs?.at(-1) !== n || p.tz !== z || g) save(); }   // when this player usually plays
  let back = null;
  if (p.seen && p.seen !== d && daysBetween(p.seen, d) >= 3) {   // welcome back after 3+ days away
    const away = daysBetween(p.seen, d), coins = away >= 14 ? 300 : away >= 7 ? 200 : 100, gems = away >= 14 ? 10 : away >= 7 ? 5 : 0;
    w.coins += coins; w.gems += gems; back = { away, coins, gems };
  }
  if (p.seen !== d) { STATS.opened(p); p.seen = d; save(); }
  HOL.give(u.id); NY.home(u.id);
  res.json({ cdn: FILES.CDN.on || undefined,
    uid: u.id, bot: BOT_USERNAME, looking: ROOM.looking(u.id), live: LIVE?.summary(p.fav?.t) || undefined, lang: p.lang, streak: streakNow(p), claimed: p.cal?.last === d, cal: calView(p),
    played: Object.keys(day[u.id]?.answered || {}).length, fav: p.fav?.t || null, myTotal: matchPts(day[u.id]), dayScore: day[u.id]?.total || 0, dayParts: dailyParts(day[u.id]),
    coins: w.coins, gems: w.gems, invites: p.invites || 0, games: gamesLeft(u.id), spinReady: p.lastSpin !== d,
    check: checklist(u.id), friends: (p.friends || []).length, freq: (p.freq || []).length, album: (() => { const a = albumOf(u.id); return { n: albumCount(a), of: ALBUM_IDS.length, packets: a.packets, free: a.free !== d, swaps: (p.swapIn || []).length }; })(), duelTurn: typeof duelTurns === 'function' ? duelTurns(u.id) : 0, freeze: p.freeze || 0, freezeMax: FREEZE_MAX, freezeGems: FREEZE_GEMS, saved: p.saved?.day === d ? p.saved : null, back, name: p.name || '', look: PREM.look(u.id), pm: PREM.on(u.id) || undefined,
    admin: isAdmin(u), pop: INV.take(u.id), ny: NY.state(u.id), wait: INV.waits(u.id), remind: !p.noRemind, wordle: wordleHome(u.id), who: WHO.home(u.id), car: carHome(u.id), triv: triviaHome(u.id), inv: invHome(u.id), stadium: stadiumHome(t), grid: gridHome(u.id), cup: cupHome(u.id), squad: squadBoosts(t), missionsReady: (() => { const m = p.mis?.date === d ? p.mis : null; return missionsToday().filter(x => m && !m.claimed.includes(x.id) && (m.prog[x.ev] || 0) >= x.goal).length; })(),
    team: t ? { name: t.name, color: t.color || 0, kit: t.kit || null, crest: t.crest || null, formation: t.formation || '4-3-3', ratings: t.slots.slice(0, 11).map(id => t.cards[id].rating),
      rating: teamRating(t), base: baseRating(t), chem: chemistry(t) } : null,
    top: topToday(3),
  });
});
// ---------- Today's checklist: six things to do each day, a bonus for all six ----------
const CHECK_BONUS = { coins: 60, gems: 3 };
function checklist(uid) {
  const d = today(), p = db.profile[uid] || {}, pl = db.plays?.[uid]?.date === d ? db.plays[uid] : {}, tr = db.trivia?.[uid]?.date === d ? db.trivia[uid] : {};
  const items = [
    { id: 'match', done: Object.keys(db.scores[d]?.[uid]?.answered || {}).length >= daily(d).length },
    { id: 'reward', done: p.cal?.last === d },
    { id: 'spin', done: p.lastSpin === d },
    { id: 'wordle', done: !!wordleHome(uid).done },
    { id: 'trivia', done: (tr.games || 0) > 0 && !tr.cur },
    { id: 'battle', done: (pl.bat || 0) > 0 },
  ];
  return { items, done: items.filter(x => x.done).length, all: items.every(x => x.done), claimed: p.chk === d, bonus: CHECK_BONUS };
}
app.post('/api/checklist/claim', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const c = checklist(u.id), p = profile(u.id);
  if (!c.all) return res.json({ error: 'notyet' });
  if (p.chk === today()) return res.json({ error: 'claimed' });
  p.chk = today(); const w = wallet(u.id); w.coins += CHECK_BONUS.coins; w.gems += CHECK_BONUS.gems; albumGift(u.id); track(u.id, 'checklist'); save();
  res.json({ ok: true, coins: w.coins, gems: w.gems, packet: 1, check: checklist(u.id) });
});
app.post('/api/freeze/buy', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const p = profile(u.id), w = wallet(u.id);
  if ((p.freeze || 0) >= FREEZE_MAX) return res.json({ error: 'max' });
  if (w.gems < FREEZE_GEMS) return res.json({ error: 'gems' });
  w.gems -= FREEZE_GEMS; p.freeze = (p.freeze || 0) + 1; save();
  res.json({ ok: true, freeze: p.freeze, gems: w.gems });
});
function claimCal(id) {   // today's reward from the 7-day calendar
  const p = profile(id), day = calDay(p), rw = CALENDAR[day], w = wallet(id), t = db.teams[id];
  p.cal = { day: (day + 1) % 7, last: today() }; p.lastClaim = today();
  let got = null, coins = rw.coins || 0;
  if (rw.gems) w.gems += rw.gems;
  if (rw.pack) { if (t) got = rollPack(id, t, PACKS[rw.pack], 'cal:' + rw.pack); else coins = PACK_COINS[rw.pack]; }
  w.coins += coins; return { day, reward: rw, got, pack: got ? rw.pack : null, amount: coins };
}
app.post('/api/reward/claim', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const p = profile(u.id), w = wallet(u.id);
  if (p.cal?.last === today()) return res.status(409).json({ error: 'claimed' });
  const r = claimCal(u.id); save();
  res.json({ ...r, coins: w.coins, gems: w.gems, team: db.teams[u.id] || null, cal: calView(p) });
});
app.post('/api/today/collect', (req, res) => {   // everything that is ready, with one tap: daily reward, missions, today's list, achievements
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const id = u.id, p = profile(id), w = wallet(id), d = today(), c0 = w.coins, g0 = w.gems; let packet = 0, n = 0, cal = null, list = false;
  if (p.cal?.last !== d) { cal = claimCal(id); n++; }
  const m = p.mis?.date === d ? p.mis : (p.mis = { date: d, prog: {}, claimed: [], bonus: false }), ms = missionsToday();
  for (const x of ms) if (!m.claimed.includes(x.id) && (m.prog[x.ev] || 0) >= x.goal) { m.claimed.push(x.id); w.coins += x.coins; n++; }
  if (!m.bonus && ms.every(x => m.claimed.includes(x.id))) { m.bonus = true; w.gems += MISSION_BONUS_GEMS; n++; }
  if (p.chk !== d && checklist(id).all) { p.chk = d; w.coins += CHECK_BONUS.coins; w.gems += CHECK_BONUS.gems; albumGift(id); track(id, 'checklist'); packet = 1; n++; list = true; }
  for (const a of ACHIEVEMENTS) if (!(p.ach ||= []).includes(a.id) && achProgress(p, a) >= a.goal) { p.ach.push(a.id); w.coins += a.coins || 0; w.gems += a.gems || 0; n++; }
  save(); res.json({ n, list, got: { coins: w.coins - c0, gems: w.gems - g0, packet }, cal, coins: w.coins, gems: w.gems, team: db.teams[id] || null, check: checklist(id), calv: calView(p) });
});
app.post('/api/remind', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  profile(u.id).noRemind = !req.body.on; save(); res.json({ on: !!req.body.on });
});
app.post('/api/lang', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  if (!['en', 'ru', 'uz'].includes(req.body.lang)) return res.status(400).json({ error: 'lang' });
  profile(u.id).lang = req.body.lang; save(); res.json({ ok: true });
});
app.post('/api/team/design', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  if (!t) return res.status(400).json({ error: 'no team' });
  const d = cleanDesign(req.body); if (d.error) return res.status(400).json(d);
  t.kit = d.kit; t.crest = d.crest; if (d.kit.a < 6) t.color = d.kit.a;
  save(); res.json({ team: t });
});
app.post('/api/team/style', (req, res) => {
  const { u, t } = teamOf(req, res); if (!u) return;
  if (!t) return res.status(400).json({ error: 'no team' });
  t.color = Math.max(0, Math.min(5, parseInt(req.body.color) || 0)); save(); res.json({ team: t });
});

// ---------- Mini-games: penalty shootout, free kick, battle ----------
// You aim at a spot in the goal. Your club rating sets how accurate the ball is (small ring = accurate)
// and how far the keeper can reach. Everything is rolled on the server.
const PEN_PER_DAY = 3, FK_PER_DAY = 3, BATTLE_REWARDED = 10, CAR_PER_DAY = 1;
const plays = id => { db.plays ||= {}; const o = db.plays[id]; if (o?.date !== today()) db.plays[id] = { date: today(), pen: 0, fk: 0, bat: 0, car: 0, ...(o?.cg && Date.now() - o.cg.at < 600e3 ? { cg: o.cg } : {}) }; db.plays[id].car ||= 0; return db.plays[id]; };
const gamesLeft = id => { const p = plays(id); return { fk3d: Math.max(0, FK_PER_DAY - (p.fk3d || 0)), gk3d: Math.max(0, 3 - (p.gk3d || 0)), pen3d: Math.max(0, PEN_PER_DAY - (p.pen3d || 0)), gk: Math.max(0, 3 - (p.gk || 0)), pen: Math.max(0, PEN_PER_DAY - p.pen), fk: Math.max(0, FK_PER_DAY - p.fk), battle: Math.max(0, BATTLE_REWARDED - p.bat), career: p.cg || p.car < CAR_PER_DAY ? 1 : 0 }; };
// Chemistry: real players from the same country in the starting 11 lift the team rating (max +5)
function chemistry(t) {
  const n = {};
  for (const id of t.slots.slice(0, 11)) { const c = t.cards[id]; if (c?.nat) n[c.nat] = (n[c.nat] || 0) + 1; }
  const links = Object.entries(n).filter(([, k]) => k >= 2).map(([nat, k]) => ({ nat, n: k, add: Math.min(3, k - 1) })).sort((a, b) => b.add - a.add);
  return { links, bonus: Math.min(5, links.reduce((a, l) => a + l.add, 0)) };
}
const baseRating = t => Math.round(t.slots.slice(0, 11).reduce((a, c) => a + t.cards[c].rating, 0) / 11);
const teamRating = t => Math.min(99, baseRating(t) + chemistry(t).bonus);
const ratingOf = id => { const t = db.teams[id]; return t ? teamRating(t) : null; };
const GS = {};
const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
const rz = () => Math.floor(Math.random() * 6);
const aimOk = (x, y) => [x, y].every(v => typeof v === 'number' && isFinite(v) && v >= 0 && v <= 1);
const auth = (req, res) => { const u = userFrom(req.body.initData); if (!u) res.status(401).json({ error: 'auth' }); return u; };
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 2;
const sigmaFor = (att, def) => clamp(0.2 - (att - 50) * 0.0035 + (def - 55) * 0.0015, 0.05, 0.32); // aim error
const reachFor = (def, att) => clamp(0.2 + (def - att) * 0.002, 0.12, 0.3);                        // keeper reach
const KP = [[.22, .42], [.5, .42], [.78, .42], [.22, .8], [.5, .8], [.78, .8]];                    // keeper dive spots
const STYLE = { curl: { sig: 1.2, reach: 1, bend: 0.1 }, power: { sig: 1.5, reach: 0.6, bend: 0 }, dip: { sig: 1, reach: 1, bend: 0 } };
const STYLE_SIG = Object.fromEntries(Object.entries(STYLE).map(([k, v]) => [k, v.sig]));
// Coordinates are 0-1 across the goal: x 0 = left post, y 0 = crossbar, y 1 = grass.
function shotXY(att, def, ax, ay, o = {}) {
  const st = o.style ? STYLE[o.style] : { sig: 1, reach: 1, bend: 0 };
  // Power: the green zone (0.62-0.86) is a clean strike. Too soft dips and is easy to save; too hard sails high.
  const pw = typeof o.power === 'number' ? clamp(o.power, 0, 1) : 0.75;
  const sg = sigmaFor(att, def) * st.sig * (Math.abs(pw - 0.74) < 0.05 ? 0.85 : 1) * (pw > 0.86 ? 1.3 : 1);
  const bx = ax + st.bend * (ax < 0.5 ? -1 : 1) + gauss() * sg;
  const by = Math.min(1, ay + gauss() * sg * 0.8 + (pw > 0.86 ? -(pw - 0.86) * 3 : pw < 0.62 ? (0.62 - pw) * 1.2 : 0));   // a low shot skims along the grass (it can still go in); only wide or over the bar is a miss
  const [kx, ky] = o.dive || KP[rz()];
  const base = { bx, by, kx, ky };
  if (o.wall && o.style !== 'dip' && ay > 0.55 && Math.abs(ax - 0.5) < 0.2 && Math.random() < 0.9) return { ...base, result: 'wall' };
  if (bx < 0 || bx > 1 || by < 0 || by > 1) return { ...base, result: 'miss' };
  if ((bx < 0.035 || bx > 0.965 || by < 0.05) && Math.random() < 0.6) return { ...base, result: 'post' };
  return { ...base, result: Math.hypot(bx - kx, (by - ky) * 0.9) < reachFor(def, att) * st.reach * (pw < 0.62 ? 1 + (0.62 - pw) * 1.5 : 1) ? 'saved' : 'goal' };
}

function soloStart(type, perDay) {
  return (req, res) => {
    const u = auth(req, res); if (!u) return;
    const p = plays(u.id), prem = PREM.on(u.id); if ((p[type] || 0) >= perDay && !prem) return res.json({ locked: true });
    p[type] = (p[type] || 0) + 1; const rating = ratingOf(u.id) ?? (INV.inGame(u.id, type.slice(0, type === 'pen3d' ? 3 : 2)) ? 70 : 45);
    GS[u.id] = { type, kicks: 0, goals: 0, rating, extra: p[type] > perDay }; save();   // extra: a game above the daily three (Premium). It is for fun: no coins
    res.json({ rating, left: Math.max(0, perDay - p[type]), more: prem || undefined, sigma: sigmaFor(rating, 55), styles: STYLE_SIG });
  };
}
function soloKick(type, coinsPerGoal) {
  return (req, res) => {
    const u = auth(req, res); if (!u) return;
    const s = GS[u.id], { x, y, style } = req.body;
    const isFk = type === 'fk' || type === 'fk3d';
    if (s?.type !== type || !aimOk(x, y) || (isFk && !STYLE[style])) return res.status(400).json({ error: 'no game' });
    const o = shotXY(s.rating, 55, x, y, isFk ? { style, wall: true, power: req.body.power } : { power: req.body.power });
    s.kicks++; if (o.result === 'goal') s.goals++;
    (s.seq ||= []).push({ r: o.result, x: +o.bx.toFixed(3), y: +o.by.toFixed(3) });
    const done = s.kicks >= 5; let coins = 0;
    if (done) { coins = s.extra ? 0 : s.goals * coinsPerGoal; wallet(u.id).coins += coins; delete GS[u.id]; lastResult(u.id, type, { goals: s.goals, n: 5, seq: s.seq }); save(); }
    res.json({ ...o, kicks: s.kicks, goals: s.goals, done, coins });
  };
}
app.post('/api/pen/start', soloStart('pen', PEN_PER_DAY)); app.post('/api/pen/kick', soloKick('pen', 2));
app.post('/api/fk/start', soloStart('fk', FK_PER_DAY)); app.post('/api/fk/kick', soloKick('fk', 3));
app.post('/api/pen3d/start', soloStart('pen3d', PEN_PER_DAY)); app.post('/api/pen3d/kick', soloKick('pen3d', 3));
app.post('/api/fk3d/start', soloStart('fk3d', FK_PER_DAY)); app.post('/api/fk3d/kick', soloKick('fk3d', 4));   // 3D free kicks: free-kick rules (wall, styles)   // the 3D penalty game: same rules, its own 3 games a day

// ----- Battle: 5 rounds, you shoot then you save. Opponent = another real club (played by the computer) -----
db.challenges ||= {};
let CLUB_IDX = null;   // club id → { r: rating, n: name, c: colour, s: has a line-up }, kept up to date by the database
const clubList = () => (CLUB_IDX ||= store.index('teams', t => (t ? { r: teamRating(t), n: t.name, c: t.color || 0, s: !!t.slots, k: t.kit || null, cr: t.crest || null } : null), 'v2:' + PLAYERS.length));
function clubPool(uid, myR, span, needXI) {
  const near = [], all = [];
  for (const [id, x] of clubList()) { if (!x || x.r == null || id === String(uid) || (needXI && !x.s)) continue; all.push(id); if (Math.abs(x.r - myR) <= span) near.push(id); }
  return near.length ? near : all;
}
function pickOpponent(uid, myR) {
  const list = clubPool(uid, myR, 15, false);
  if (list.length) { const id = list[Math.floor(Math.random() * list.length)], x = clubList().get(id); return { name: x.n, rating: x.r }; }
  const names = ['Samarkand FC', 'Bukhara Stars', 'Navoi United', 'Fergana Lions', 'Khiva Warriors'];
  return { name: names[Math.floor(Math.random() * names.length)], rating: clamp(myR + Math.floor(Math.random() * 17) - 8, 40, 95) };
}
app.post('/api/battle/friend/create', (req, res) => {
  const u = auth(req, res); if (!u) return;
  if (!db.teams[u.id]) return res.json({ error: 'noteam' });
  const id = crypto.randomBytes(4).toString('hex'); db.challenges[id] = { from: String(u.id), at: Date.now() }; save();
  res.json({ link: `https://t.me/${BOT_USERNAME}?start=battle_${id}` });
});
app.post('/api/battle/start', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const base = ratingOf(u.id); if (base == null) return res.json({ error: 'noteam' });
  const home = stHome(stadiumOf(db.teams[u.id]).lvl), my = base + home;
  let opp, challengerId = null, mode = 'random';
  if (req.body.mode === 'friend') {
    const c = db.challenges[req.body.challenge];
    if (!c || !db.teams[c.from]) return res.json({ error: 'challenge' });
    if (c.from === String(u.id)) return res.json({ error: 'self' });
    opp = { name: db.teams[c.from].name, rating: ratingOf(c.from) }; challengerId = c.from; mode = 'friend';
  } else opp = pickOpponent(u.id, my);
  GS[u.id] = { type: 'battle', mode, opp, my, round: 1, phase: 'attack', me: 0, them: 0, challengerId, myName: u.first_name };
  res.json({ opp, my, home, round: 1, phase: 'attack', sigma: sigmaFor(my, opp.rating), reach: reachFor(my, opp.rating) });
});
app.post('/api/battle/shoot', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const s = GS[u.id], { x, y } = req.body;
  if (s?.type !== 'battle' || s.phase !== 'attack' || !aimOk(x, y)) return res.status(400).json({ error: 'no game' });
  const o = shotXY(s.my, s.opp.rating, x, y, { power: req.body.power }); if (o.result === 'goal') s.me++;
  s.phase = 'defend';
  res.json({ ...o, me: s.me, them: s.them, round: s.round, phase: 'defend' });
});
app.post('/api/battle/dive', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const s = GS[u.id], { x, y } = req.body;
  if (s?.type !== 'battle' || s.phase !== 'defend' || !aimOk(x, y)) return res.status(400).json({ error: 'no game' });
  const ax = [.17, .5, .83][Math.floor(Math.random() * 3)] + (Math.random() - .5) * .12, ay = [.25, .7][Math.floor(Math.random() * 2)] + (Math.random() - .5) * .12;
  const o = shotXY(s.opp.rating, s.my, clamp(ax, .05, .95), clamp(ay, .08, .92), { dive: [x, y], power: 0.6 + Math.random() * 0.3 });
  if (o.result === 'goal') s.them++;
  const done = (s.round >= 5 && s.me !== s.them) || s.round >= 8;
  const out = { ...o, me: s.me, them: s.them, done };
  if (!done) { s.round++; s.phase = 'attack'; return res.json({ ...out, round: s.round, phase: 'attack' }); }
  const tie = s.me === s.them;
  const win = s.me > s.them || (tie && Math.random() < clamp(0.5 + (s.my - s.opp.rating) / 200, 0.2, 0.8));
  const p = plays(u.id), rewarded = p.bat < BATTLE_REWARDED; p.bat++;
  const coins = rewarded ? (win ? 30 : 5) : 0; wallet(u.id).coins += coins;
  const pr = profile(u.id); if (win) { pr.bw = (pr.bw || 0) + 1; track(u.id, 'battle_win'); } else pr.bl = (pr.bl || 0) + 1;
  if (s.challengerId) tell(s.challengerId, 'res', sayTo(s.challengerId, 'battle_shoot', { n: s.myName, c: s.opp.name, a: s.me, b: s.them, r: sayTo(s.challengerId, win ? 'they_won' : 'you_won') }));
  delete GS[u.id]; save();
  res.json({ ...out, win, tie, coins });
});

// ----- Battle as a full match: your club against another club. Tactics + ratings decide it, your real XI scores -----
const TACTIC = { attack: [1.3, 1.2], balanced: [1, 1], defend: [0.72, 0.7] };   // [your goals, their goals] multipliers
function oppClub(uid, myR) {
  const list = clubPool(uid, myR, 12, true);
  if (list.length) { const id = list[crypto.randomInt(list.length)], x = clubList().get(id); return { id, name: x.n, rating: x.r, color: x.c, kit: x.k || null, crest: x.cr || null }; }
  const names = ['Samarkand FC', 'Bukhara Stars', 'Navoi United', 'Fergana Lions', 'Khiva Warriors'];
  return { id: null, name: names[crypto.randomInt(names.length)], rating: clamp(myR + crypto.randomInt(13) - 6, 40, 95), color: crypto.randomInt(6) };
}
// what the phone needs to draw the cards of a team: [name, position, rating, rarity, country, picture, id]. xi: from xiNames or botXI ("b-…": a player of a computer club)
const PBY = new Map(PLAYERS.map(p => [p.id, p]));
const xiCards = (t, xi) => (xi || []).map(x => { const c = t?.cards[x.id], p = c ? null : String(x.id).startsWith('b-') && PBY.get(String(x.id).slice(2)); return c ? [c.short || c.name, c.pos, c.rating, c.rar || 'rookie', c.nat || '', c.pid || '', c.id] : p ? [p.short || p.name, p.pos, p.cap, rarityOf(p.cap), p.nat, p.id, x.id] : null; }).filter(Boolean);
function xiNames(t) { return t ? t.slots.slice(0, 11).map(id => t.cards[id]).filter(Boolean).map(c => ({ id: c.id, name: c.short || c.name, pos: c.pos, r: c.rating })) : []; }
function simMatch(my, opp, tactic, mine, theirs, oppTactic = 'balanced', draws = false) {   // draws: group games can end level
  const [tm0, to0] = TACTIC[tactic] || TACTIC.balanced, [om, oo] = TACTIC[oppTactic] || TACTIC.balanced, tm = tm0 * oo, to = to0 * om;
  // Expected goals stay in real-football range even when the two clubs are far apart
  const lm = clamp(1.35 * Math.exp((my - opp) / 24), 0.3, 3.1) * tm, lo = clamp(1.35 * Math.exp((opp - my) / 24), 0.3, 3.1) * to;
  const gm = Math.min(poisson(lm), 7), go = Math.min(poisson(lo), 7), ev = [];
  const w = p => (p.pos === 'FWD' ? 5 : p.pos === 'MID' ? 2.5 : p.pos === 'DEF' ? 0.7 : 0.05) * (p.r / 75);   // who scores
  const wa = p => (p.pos === 'MID' ? 3 : p.pos === 'FWD' ? 2 : p.pos === 'DEF' ? 1 : 0.05);                 // who sets goals up
  const wc = p => (p.pos === 'DEF' ? 3 : p.pos === 'MID' ? 2.5 : p.pos === 'FWD' ? 1 : 0.2);                 // who gets booked
  const pickBy = (list, f, not) => { const l = list.filter(p => p !== not); if (!l.length) return null; const tot = l.reduce((a, p) => a + f(p), 0); let x = Math.random() * tot; for (const p of l) { x -= f(p); if (x <= 0) return p; } return l[0]; };
  const gkOf = list => list.find(p => p.pos === 'GK')?.name || null;
  const goal = (side, list) => { const sc = pickBy(list, w), as = sc && Math.random() < 0.75 ? pickBy(list, wa, sc) : null;
    ev.push({ min: 1 + crypto.randomInt(90), side, type: 'goal', name: sc?.name || '', cid: sc?.id, pid: sc?.pid, aname: as?.name || '', aid: as?.id }); };
  for (let i = 0; i < gm; i++) goal('me', mine);
  for (let i = 0; i < go; i++) goal('opp', theirs);
  const chances = 3 + crypto.randomInt(5);   // saves and near misses so the feed feels like a match
  for (let i = 0; i < chances; i++) { const mineSide = Math.random() < clamp(0.5 + (my - opp) / 60 + (tm - to) * 0.2, 0.2, 0.8), sh = pickBy(mineSide ? mine : theirs, w);
    ev.push({ min: 1 + crypto.randomInt(90), side: mineSide ? 'me' : 'opp', type: Math.random() < 0.55 ? 'save' : 'miss', name: sh?.name || '', cid: sh?.id, gk: mineSide ? gkOf(theirs) : gkOf(mine) }); }
  for (const [side, list] of [['me', mine], ['opp', theirs]]) {
    const yc = poisson((side === 'me' ? tactic : oppTactic) === 'attack' ? 1.1 : 0.8);
    for (let i = 0; i < yc; i++) { const pl = pickBy(list, wc); ev.push({ min: 5 + crypto.randomInt(85), side, type: 'card', name: pl?.name || '', cid: pl?.id }); }
    if (Math.random() < 0.06) { const pl = pickBy(list, wc); ev.push({ min: 20 + crypto.randomInt(70), side, type: 'red', name: pl?.name || '', cid: pl?.id }); }
  }
  ev.sort((a, b) => a.min - b.min);
  let pens = null, win = gm > go;
  if (gm === go && draws) win = null;
  else if (gm === go) { win = Math.random() < clamp(0.5 + (my - opp) / 60, 0.25, 0.75); const ws = 3 + crypto.randomInt(3), ls = ws - 1 - crypto.randomInt(2); pens = win ? [ws, ls] : [ls, ws]; }
  const poss = Math.round(clamp(50 + (my - opp) * 0.9 + (tm - to) * 8 + (Math.random() - 0.5) * 8, 28, 72));
  const shotsOf = side => ev.filter(e => e.side === side && ['goal', 'save', 'miss'].includes(e.type)).length + crypto.randomInt(4);
  // Man of the match: goals, assists, a clean sheet for keeper and defenders. From the winning side.
  const score = (p, side) => ev.filter(e => e.side === side && e.cid === p.id && e.type === 'goal').length * 3 + ev.filter(e => e.side === side && e.aid === p.id).length * 2
    + ((side === 'me' ? go : gm) === 0 ? (p.pos === 'GK' ? 3 : p.pos === 'DEF' ? 1.5 : 0) : 0) - ev.filter(e => e.side === side && e.cid === p.id && e.type === 'red').length * 3 + p.r / 100 + Math.random() * 0.5;
  const best = (list, side) => list.map(p => [score(p, side), p]).sort((a, b) => b[0] - a[0])[0]?.[1];
  const bm = best(mine, 'me'), bo = best(theirs, 'opp');
  const side = !theirs.length || win === true ? 'me' : win === false ? 'opp' : (bm && bo && score(bo, 'opp') > score(bm, 'me') ? 'opp' : 'me');
  const ms = side === 'me' ? bm : bo, motm = ms ? { name: ms.name, side, cid: ms.id } : null;
  return { me: gm, them: go, pens, win, ev, motm, stats: { poss: [poss, 100 - poss], shots: [shotsOf('me'), shotsOf('opp')] } };
}
// Your club's private record: every battle adds to each starter's appearances, goals, assists, cards and clean sheets
function recordMatch(t, m, oppName, xi) {
  const S = (t.stats ||= { p: {}, team: { pl: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, form: [], best: null } }), T = S.team;
  const P = id => (S.p[id] ||= { apps: 0, g: 0, a: 0, y: 0, r: 0, cs: 0, motm: 0 });
  for (const p of xi) { P(p.id).apps++; if (m.them === 0 && (p.pos === 'GK' || p.pos === 'DEF')) P(p.id).cs++; }
  for (const e of m.ev) { if (e.side !== 'me') continue;
    if (e.type === 'goal') { if (e.cid) P(e.cid).g++; if (e.aid) P(e.aid).a++; }
    if (e.type === 'card' && e.cid) P(e.cid).y++;
    if (e.type === 'red' && e.cid) P(e.cid).r++; }
  if (m.motm?.cid && m.motm.side === 'me') P(m.motm.cid).motm++;
  const res = m.me > m.them ? 'w' : m.me < m.them ? 'l' : 'd';
  T.pl++; T[res]++; T.gf += m.me; T.ga += m.them; T.form = [...T.form, m.pens ? (m.win ? 'W' : 'L') + 'p' : res.toUpperCase()].slice(-5);
  if (m.me - m.them > 0 && (!T.best || m.me - m.them > T.best.me - T.best.them || (m.me - m.them === T.best.me - T.best.them && m.me > T.best.me))) T.best = { me: m.me, them: m.them, opp: oppName };
}
app.post('/api/team/stats', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const t = db.teams[u.id]; if (!t) return res.status(400).json({ error: 'team' });   // only your own club, never anyone else's
  const S = t.stats || { p: {}, team: { pl: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, form: [], best: null } };
  const players = Object.values(t.cards).map(c => ({ id: c.id, name: c.name, short: c.short, pos: c.pos, nat: c.nat, rating: c.rating, rar: c.rar || 'rookie', xi: t.slots.slice(0, 11).includes(c.id), ...(S.p[c.id] || { apps: 0, g: 0, a: 0, y: 0, r: 0, cs: 0, motm: 0 }) }));
  res.json({ team: S.team, players, name: t.name, cupWins: t.cupWins || 0, cupLog: t.cupLog || [] });
});
// ---------- Ranked battle seasons ----------
// A season is a calendar month. Random battles earn ranked points (the first RANKED_PER_DAY each day).
// 11 divisions: Bronze III–I, Silver III–I, Gold III–I, Diamond, Legend. You can't drop below the start of the
// tier you reached (Silver, Gold…). Next season starts at half your points (at most Gold III).
const DIVS = [0, 100, 200, 300, 450, 600, 750, 950, 1150, 1350, 1700];
const TIER_FLOOR = [0, 0, 0, 300, 300, 300, 750, 750, 750, 1350, 1700];
const TIER_OF = d => (d < 3 ? 0 : d < 6 ? 1 : d < 9 ? 2 : d === 9 ? 3 : 4);   // bronze, silver, gold, diamond, legend
const SEASON_PRIZE = [{ coins: 50, gems: 0 }, { coins: 150, gems: 5 }, { coins: 300, gems: 15 }, { coins: 500, gems: 30 }, { coins: 1000, gems: 60 }];
const RANKED_PER_DAY = 10;
db.seasons ||= {};
const seasonKey = (d = new Date()) => d.toISOString().slice(0, 7);
const prevSeasonKey = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() - 1); return seasonKey(d); };
const seasonEnds = () => { const d = new Date(); return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 1); };
const divOfPts = pts => { let d = 0; DIVS.forEach((v, i) => { if (pts >= v) d = i; }); return d; };
function rankedOf(uid) {   // read only: this season's record, or where the player would start
  const r = db.seasons[seasonKey()]?.[uid], prev = db.seasons[prevSeasonKey()]?.[uid];
  const pts = r ? r.pts : prev ? Math.min(DIVS[6], Math.floor(prev.pts / 2)) : 0;
  return { pts, div: divOfPts(pts), w: r?.w || 0, l: r?.l || 0, best: r?.best || pts };
}
function rankedRec(uid) {   // this season's record, created when a player plays their first ranked battle of the month
  const S = (db.seasons[seasonKey()] ||= {});
  if (!S[uid]) { const st = rankedOf(uid).pts; S[uid] = { pts: st, w: 0, l: 0, best: st, day: '', n: 0 }; }
  return S[uid];
}
function rankedResult(uid, m, myR, oppR) {
  const r = rankedRec(uid), d = today();
  if (r.day !== d) { r.day = d; r.n = 0; }
  if (r.n >= RANKED_PER_DAY) return { capped: true, pts: r.pts, div: divOfPts(r.pts) };
  r.n++;
  const before = r.pts, oldDiv = divOfPts(before), gap = clamp(oppR - myR, -10, 10);
  const delta = m.win ? 30 + Math.round(gap) + Math.min(10, Math.max(0, (m.me - m.them - 1) * 5)) : -Math.max(8, 20 - Math.round(Math.max(0, gap) / 2));
  r.pts = Math.max(TIER_FLOOR[oldDiv], before + delta); m.win ? r.w++ : r.l++; r.best = Math.max(r.best, r.pts);
  const div = divOfPts(r.pts);
  if (div > oldDiv) track(uid, 'promoted');
  return { before, pts: r.pts, delta: r.pts - before, div, oldDiv, left: RANKED_PER_DAY - r.n, next: DIVS[div + 1] ?? null, floor: DIVS[div] };
}
let SEASON_ORDER = null;   // everyone who played this month, best first (sorted again at most every few seconds when there are thousands)
function seasonOrder(key) {
  const o = SEASON_ORDER; if (o && o.key === key && Date.now() - o.at < o.keep) return o.list;
  const t0 = performance.now(), list = Object.entries(store.peek('seasons', key) || {}).filter(([, r]) => r.w + r.l > 0).sort((a, b) => b[1].pts - a[1].pts || byId(a[0], b[0]));
  SEASON_ORDER = { key, at: Date.now(), keep: list.length < 2000 ? 0 : Math.min(30e3, Math.max(3000, (performance.now() - t0) * 200)), list }; return list;
}
function seasonTable(key, n = 20) {
  const top = seasonOrder(key).slice(0, n), P = placed(top, x => x[1].pts);
  return top.map(([id, r], i) => ({ rank: P[i], id, name: db.profile[id]?.name || 'Player', pm: PREM.on(id) ? 1 : undefined, club: db.teams[id] ? { name: db.teams[id].name, color: db.teams[id].color || 0, crest: db.teams[id].crest || null } : null, pts: r.pts, div: divOfPts(r.pts) }));
}
async function settleSeason() {   // pay last month's season once: a prize by final division, extra gems for the top 3
  const key = prevSeasonKey(), flag = 'S:' + key;
  if (db.weekPaid[flag]) return;
  db.weekPaid[flag] = true; save();
  const rows = seasonOrder(key), P = placed(rows, x => x[1].pts);
  for (const [i, [uid, r]] of rows.entries()) {
    const tier = TIER_OF(divOfPts(r.pts)), pz = SEASON_PRIZE[tier], top = P[i] <= 3 && r.pts >= DIVS[6] ? [100, 60, 30][P[i] - 1] : 0, w = wallet(uid);
    w.coins += pz.coins; w.gems += pz.gems + top; save();
    { tell(uid, 'res', sayTo(uid, 'season', { k: key, t: sayList(langOf(uid), 'tiers')[tier], o: top ? sayTo(uid, 'overall', { n: P[i] }) : '', c: pz.coins, g: pz.gems + top ? sayTo(uid, 'plus_gems', { n: pz.gems + top }) : '' })); }
  }
}
setInterval(() => { if (new Date().getUTCDate() <= 3) settleSeason().catch(e => console.error('Season:', e.message)); }, 10 * 60e3).unref();
app.post('/api/ranked', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const me = rankedOf(u.id), r = db.seasons[seasonKey()]?.[u.id], left = r && r.day === today() ? RANKED_PER_DAY - r.n : RANKED_PER_DAY;
  const all = seasonOrder(seasonKey()), rank = all.filter(([, x]) => x.pts > me.pts).length + 1;
  res.json({ season: seasonKey(), ends: seasonEnds(), me: { ...me, left, rank: r ? rank : null, players: all.length }, divs: DIVS, prizes: SEASON_PRIZE, perDay: RANKED_PER_DAY, top: seasonTable(seasonKey()) });
});

app.post('/api/battle/match', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const t = db.teams[u.id]; if (!t) return res.json({ error: 'noteam' });
  const home = stHome(stadiumOf(t).lvl), my = teamRating(t) + home;
  let opp, challengerId = null;
  if (req.body.mode === 'friend') {
    const c = db.challenges[req.body.challenge];
    if (!c || !db.teams[c.from]) return res.json({ error: 'challenge' });
    if (c.from === String(u.id)) return res.json({ error: 'self' });
    opp = { id: c.from, name: db.teams[c.from].name, rating: ratingOf(c.from), color: db.teams[c.from].color || 0, ...designOf(db.teams[c.from]) }; challengerId = c.from;
  } else opp = oppClub(u.id, my);
  const tactic = TACTIC[req.body.tactic] ? req.body.tactic : 'balanced';
  const xi = xiNames(t), oxi = opp.id ? xiNames(db.teams[opp.id]) : botXI(opp.rating), m = simMatch(my, opp.rating, tactic, xi, oxi);
  recordMatch(t, m, opp.name, xi);
  const ranked = challengerId ? null : rankedResult(u.id, m, my, opp.rating);
  const oppT = opp.id ? db.teams[opp.id] : null;
  lastResult(u.id, 'battle', { gm: m.me, go: m.them, pens: m.pens || null, win: m.win, motm: m.motm?.side === 'me' ? m.motm.name : null, me: clubSide(t), opp: oppT ? clubSide(oppT) : { name: opp.name, color: opp.color ?? null, crest: opp.crest || null }, ranked: !!ranked });
  const p = plays(u.id), rewarded = p.bat < BATTLE_REWARDED; p.bat++;
  const coins = rewarded ? (m.win ? 30 : 5) : 0; wallet(u.id).coins += coins;
  const pr = profile(u.id); if (m.win) { pr.bw = (pr.bw || 0) + 1; track(u.id, 'battle_win'); } else pr.bl = (pr.bl || 0) + 1;
  if (challengerId) tell(challengerId, 'res', sayTo(challengerId, 'battle_match', { n: u.first_name || sayTo(challengerId, 'friend'), c: opp.name, a: m.me, b: m.them, p: m.pens ? sayTo(challengerId, 'pens', { a: m.pens[0], b: m.pens[1] }) : '', r: sayTo(challengerId, m.win ? 'they_won' : 'you_won') }));
  save();
  res.json({ ...m, xi: xiCards(t, xi), oxi: xiCards(oppT, oxi), my, home, tactic, opp: { name: opp.name, rating: opp.rating, color: opp.color, kit: opp.kit || null, crest: opp.crest || null }, myName: t.name, myColor: t.color || 0, myKit: t.kit || null, myCrest: t.crest || null, coins, wallet: wallet(u.id).coins, left: Math.max(0, BATTLE_REWARDED - p.bat), ranked });
});

// ---------- Golazo Cup: a weekly World Cup. 32 clubs, 8 groups of 4, then knockouts. One round every evening ----------
// Mon–Wed group matchdays, Thu round of 16, Fri quarter-finals, Sat semi-finals, Sun final. Computer clubs fill empty places.
const CUP_HOUR = Number(process.env.CUP_HOUR_UTC ?? 15);   // 15:00 UTC = 20:00 in Tashkent
const CUP_ROUNDS = ['md1', 'md2', 'md3', 'r16', 'qf', 'sf', 'final'];
const CUP_PRIZE = { champion: { gems: 100 }, final: { gems: 50 }, sf: { gems: 25 }, qf: { gems: 10 }, r16: { coins: 300 }, group: { coins: 100 } };
const CUP_BOTS = ['Tashkent Tigers', 'Samarkand FC', 'Bukhara Stars', 'Navoi United', 'Fergana Lions', 'Khiva Warriors', 'Andijan Eagles', 'Namangan City', 'Termez Rovers', 'Nukus Falcons', 'Karshi Comets', 'Jizzakh Giants', 'Urgench Athletic', 'Kokand Rangers', 'Margilan Wanderers', 'Chirchiq Steel', 'Almalyk Miners', 'Angren Blues', 'Gulistan Hawks', 'Zarafshan Gold', 'Shahrisabz Royals', 'Denau Dynamo', 'Bekabad Sparta', 'Kattakurgan Stars', 'Yangiyer Rockets', 'Chust Athletic', 'Asaka Motors', 'Quvasoy City', 'Sirdaryo Sharks', 'Romitan Rovers', 'Kitob Knights', 'Boysun Bears'];
// db.cup.w[week][cup id] = a cup, db.cup.r[week][player id] = signed up: every cup and every sign-up is a row of its own, so thousands of clubs are fine.
db.cup ||= {}; db.cup.w ||= {}; db.cup.r ||= {};
for (const [wk, cups] of Object.entries(store.peek('cup', 'cups') || {})) { if (!db.cup.w[wk]) db.cup.w[wk] = Object.fromEntries(cups.map(c => [c.id, c])); }   // before 25 Dec 2026 a week's cups were one block, and sign-ups one list
for (const [wk, ids] of Object.entries(store.peek('cup', 'reg') || {})) { if (!db.cup.r[wk]) db.cup.r[wk] = Object.fromEntries(ids.map(id => [id, 1])); }
delete db.cup.cups; delete db.cup.reg; save();
const wkOf = ms => weekKey(weekStart(new Date(ms)));
const cupTime = (wk, r) => Date.parse(wk + 'T00:00:00Z') + r * 864e5 + CUP_HOUR * 36e5;
const cupsOf = wk => Object.keys(store.peek('cup', 'w', wk) || {});   // ids of a week's cups
const cupGet = id => db.cup.w[String(id).slice(0, 10)]?.[id] || null;
const regList = wk => Object.keys(store.peek('cup', 'r', wk) || {}), REGN = {};   // REGN: how many signed up, counted once
const regCount = wk => (REGN[wk] ??= regList(wk).length);
const CUPOF = new Map();   // week → which cup each club plays in
function cupIdOf(wk, uid) {
  let m = CUPOF.get(wk); const ids = cupsOf(wk); if (!ids.length) return null;
  if (!m || m.n !== ids.length) { m = { n: ids.length, map: new Map() }; for (const id of ids) for (const c of store.peek('cup', 'w', wk, id).clubs) if (!c.bot) m.map.set(c.id, id); CUPOF.set(wk, m); }
  return m.map.get(String(uid)) || ids[0];
}
const breathe = () => new Promise(r => setImmediate(r)), calm = n => new Promise(r => (n > 30 ? setTimeout(r, 60) : setImmediate(r)));   // calm: with many cups, players' requests get their turn between two cups (600 cups take about a minute)
const langOf = id => db.profile[id]?.lang || 'en', sayTo = (id, k, v) => say(langOf(id), k, v);
const tkt = (ms, l = 'en') => new Date(ms).toLocaleString({ ru: 'ru-RU', uz: 'uz-Latn-UZ' }[l] || 'en-GB', { timeZone: 'Asia/Tashkent', weekday: 'short', hour: '2-digit', minute: '2-digit' }) + ' ' + say(l, 'tashkent');
const drawTime = wk => cupTime(wk, 0) - 3 * 36e5;   // the draw is 3 hours before matchday 1, so everyone sees their group
// New sign-ups go into this week's cup until its first kick-off, then into next week's
const regWeek = () => { const wk = wkOf(Date.now()); return !cupsOf(wk).length && Date.now() < drawTime(wk) ? wk : wkOf(Date.now() + 7 * 864e5); };
function botXI(rating) {
  const take = (pos, n) => { const near = (BY_POS[pos] || []).filter(p => p.cap >= rating - 7 && p.cap <= rating + 4), list = near.length >= n ? near : BY_POS[pos];
    return list.map(p => [Math.random(), p]).sort((a, b) => a[0] - b[0]).slice(0, n).map(([, p]) => ({ id: 'b-' + p.id, name: p.short || p.name, pos, r: p.cap })); };
  return [...take('GK', 1), ...take('DEF', 4), ...take('MID', 3), ...take('FWD', 3)];
}
async function cupDraw(wk, uids, times) {
  const clubs = []; for (const [i, id] of uids.entries()) { if (i % 100 === 99) await breathe(); if (db.teams[id]) clubs.push(({ id: String(id), name: db.teams[id].name, color: db.teams[id].color || 0, crest: db.teams[id].crest || null, rating: teamRating(db.teams[id]) })); }
  clubs.sort((a, b) => b.rating - a.rating);
  const out = [];
  for (let k = 0; k < Math.max(1, Math.ceil(clubs.length / 32)); k++) {
    const real = clubs.slice(k * 32, k * 32 + 32); if (!real.length) break; if (k) await breathe();
    const avg = Math.round(real.reduce((a, c) => a + c.rating, 0) / real.length), names = CUP_BOTS.slice().sort(() => Math.random() - 0.5);
    const all = [...real]; while (all.length < 32) { const r = clamp(avg + crypto.randomInt(15) - 8, 45, 95); all.push({ id: 'bot' + all.length, name: names.pop(), color: crypto.randomInt(6), rating: r, bot: true, xi: botXI(r) }); }
    all.sort((a, b) => b.rating - a.rating);
    const pots = [0, 1, 2, 3].map(p => all.slice(p * 8, p * 8 + 8).sort(() => Math.random() - 0.5));   // seeded like a real draw
    const groups = Array.from({ length: 8 }, (_, g) => pots.map(p => all.indexOf(p[g])));
    const fixtures = [];
    groups.forEach((G, g) => [[0, 1, 2, 3], [0, 2, 1, 3], [0, 3, 1, 2]].forEach((o, r) => { fixtures.push({ r, g, h: G[o[0]], a: G[o[1]] }, { r, g, h: G[o[2]], a: G[o[3]] }); }));
    out.push({ id: `${wk}-${k + 1}`, wk, name: k ? `Golazo Cup ${k + 1}` : 'Golazo Cup', clubs: all, groups, fixtures, round: 0, times: times || CUP_ROUNDS.map((_, r) => cupTime(wk, r)), tac: {}, done: false });
  }
  return out;
}
function groupTable(cup, g) {
  const rows = cup.groups[g].map(ci => ({ ci, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0 })), R = ci => rows.find(x => x.ci === ci);
  for (const f of cup.fixtures) if (f.g === g && f.res) { const h = R(f.h), a = R(f.a), { hg, ag } = f.res;
    h.p++; a.p++; h.gf += hg; h.ga += ag; a.gf += ag; a.ga += hg;
    if (hg > ag) { h.w++; a.l++; h.pts += 3; } else if (hg < ag) { a.w++; h.l++; a.pts += 3; } else { h.d++; a.d++; h.pts++; a.pts++; } }
  return rows.sort((x, y) => y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || cup.clubs[y.ci].rating - cup.clubs[x.ci].rating);
}
const winnerOf = f => (f.res.hg > f.res.ag || (f.res.hg === f.res.ag && f.res.pens?.[0] > f.res.pens?.[1]) ? f.h : f.a);
function cupPrize(cup, ci, stage) {
  const c = cup.clubs[ci]; if (c.bot || !db.teams[c.id]) return;
  const pz = CUP_PRIZE[stage], w = wallet(c.id); w.coins += pz.coins || 0; w.gems += pz.gems || 0;
  const t = db.teams[c.id]; t.cupLog = [{ wk: cup.wk, cup: cup.name, stage }, ...(t.cupLog || [])].slice(0, 10); if (stage === 'champion') { t.cupWins = (t.cupWins || 0) + 1; lastResult(c.id, 'cup', { champion: true, me: clubSide(t), cup: cup.name }); }
  tell(c.id, 'res', sayTo(c.id, 'cup_end', { m: sayTo(c.id, 'cup_' + stage), k: cup.name, z: pz.gems ? sayTo(c.id, 'gems', { n: pz.gems }) : sayTo(c.id, 'coins', { n: pz.coins || 0 }) }), { btn: sayTo(c.id, 'b_cup'), url: `${WEBAPP_URL}?cup=1`, key: 'cupend' });
}
function cupPlayRound(cup) {
  const r = cup.round; if (r >= CUP_ROUNDS.length || cup.done) return;
  const ratingNow = c => (c.bot ? c.rating : db.teams[c.id] ? teamRating(db.teams[c.id]) : c.rating);
  const xiOf = c => (c.bot ? c.xi : xiNames(db.teams[c.id]));
  for (const f of cup.fixtures.filter(x => x.r === r)) {
    const H = cup.clubs[f.h], A = cup.clubs[f.a], hx = xiOf(H), ax = xiOf(A);
    const m = simMatch(ratingNow(H), ratingNow(A), cup.tac[f.h] || 'balanced', hx, ax, cup.tac[f.a] || 'balanced', r < 3);
    f.res = { hg: m.me, ag: m.them, pens: m.pens, ev: m.ev, motm: m.motm, stats: m.stats, hr: ratingNow(H), ar: ratingNow(A) };
    const flip = { ...m, me: m.them, them: m.me, pens: m.pens && [m.pens[1], m.pens[0]], win: m.win == null ? null : !m.win, ev: m.ev.map(e => ({ ...e, side: e.side === 'me' ? 'opp' : 'me' })), motm: m.motm && { ...m.motm, side: m.motm.side === 'me' ? 'opp' : 'me' } };
    if (!H.bot && db.teams[H.id]) recordMatch(db.teams[H.id], m, A.name, hx);
    if (!A.bot && db.teams[A.id]) recordMatch(db.teams[A.id], flip, H.name, ax);
    if (r >= 3) { const loser = winnerOf(f) === f.h ? f.a : f.h; cupPrize(cup, loser, ['r16', 'qf', 'sf', 'final'][r - 3]); if (r === 6) { cup.champion = winnerOf(f); cupPrize(cup, cup.champion, 'champion'); } }
  }
  // Set up the next round straight away, so everyone sees their next opponent the evening before
  if (r === 2) {   // groups done: top two go through, A1–B2, B1–A2, C1–D2 …
    const T = cup.groups.map((_, g) => groupTable(cup, g));
    T.forEach(tb => tb.slice(2).forEach(x => cupPrize(cup, x.ci, 'group')));
    for (let g = 0; g < 8; g += 2) cup.fixtures.push({ r: 3, h: T[g][0].ci, a: T[g + 1][1].ci }, { r: 3, h: T[g + 1][0].ci, a: T[g][1].ci });
  } else if (r >= 3 && r < 6) {
    const won = cup.fixtures.filter(f => f.r === r).map(winnerOf);
    for (let i = 0; i < won.length; i += 2) cup.fixtures.push({ r: r + 1, h: won[i], a: won[i + 1] });
  }
  cup.round++; if (cup.round >= CUP_ROUNDS.length) cup.done = true;
  for (const f of cup.fixtures.filter(x => x.r === r)) for (const [ci, oi, hg, ag] of [[f.h, f.a, f.res.hg, f.res.ag], [f.a, f.h, f.res.ag, f.res.hg]]) {   // tell each real club how it went
    const c = cup.clubs[ci]; if (c.bot) continue;
    const l = langOf(c.id), next = cup.done ? '' : say(l, 'cup_next', { t: tkt(cup.times[cup.round], l) });
    tell(c.id, 'res', say(l, 'cup_match', { k: cup.name, r: sayList(l, 'rounds')[r], h: c.name, a: hg, b: ag, o: cup.clubs[oi].name, p: f.res.pens ? say(l, 'cup_pens') : '', x: next }), { btn: say(l, 'b_watch'), url: `${WEBAPP_URL}?cup=1`, key: 'cup' });
  }
  save();
}
async function cupDrawNews(wk) {
  for (const id of cupsOf(wk)) { const cup = cupGet(id); await calm(cupsOf(wk).length); cup.groups.forEach((G, g) => G.forEach(ci => { const c = cup.clubs[ci]; if (c.bot) return;
    const others = G.filter(x => x !== ci).map(x => cup.clubs[x].name).join(', ');
    tell(c.id, 'res', sayTo(c.id, 'cup_draw', { k: cup.name, c: c.name, g: 'ABCDEFGH'[g], o: others, t: tkt(cup.times[0], langOf(c.id)) }), { btn: sayTo(c.id, 'b_group'), url: `${WEBAPP_URL}?cup=1`, key: 'cup' }); })); }
}
let CUPBUSY = false;
async function cupStart(wk, times) {   // the draw: everything is worked out first and saved in one go, so a restart in the middle just draws again
  const from = times ? regWeek() : wk, cups = await cupDraw(wk, regList(from), times); if (!cups.length) return 0;
  db.cup.w[wk] = Object.fromEntries(cups.map(c => [c.id, c])); delete db.cup.r[from]; delete REGN[from]; CUPOF.delete(wk); save();
  await cupDrawNews(wk); return cups.length;
}
const cupDue = (cup, wk, now) => !cup.done && (cup.wk !== wk || now >= cup.times[cup.round]);
async function cupTick() {
  if (CUPBUSY) return; CUPBUSY = true;
  try {
    const now = Date.now(), wk = wkOf(now);
    if (!cupsOf(wk).length && now >= drawTime(wk) && regCount(wk)) await cupStart(wk);
    for (const k of Object.keys(store.peek('cup', 'w') || {})) {
      if (k < wkOf(now - 14 * 864e5)) { delete db.cup.w[k]; CUPOF.delete(k); save(); continue; }
      for (const id of cupsOf(k)) while (cupDue(store.peek('cup', 'w', k, id), wk, now)) { cupPlayRound(cupGet(id)); await calm(cupsOf(k).length); }   // one cup at a time; missed rounds are caught up too
    }
    for (const k of Object.keys(store.peek('cup', 'r') || {})) if (k < wk) {   // the server was off at the draw: these clubs go into the next cup
      const to = regWeek(), r = (db.cup.r[to] ||= {}); for (const id of regList(k)) r[id] = 1; delete db.cup.r[k]; delete REGN[k]; delete REGN[to]; save();
    }
  } finally { CUPBUSY = false; }
}
const cupTock = () => cupTick().catch(e => console.error('Cup:', e));
setTimeout(cupTock, 5000); setInterval(cupTock, 60e3);
const myCup = uid => { const id = cupIdOf(wkOf(Date.now()), uid) || cupIdOf(wkOf(Date.now() - 7 * 864e5), uid); return id ? store.peek('cup', 'w', id.slice(0, 10), id) : null; };   // only for reading: cupGet(id) to change it
function cupView(uid) {
  const cup = myCup(uid), wk = regWeek(), reg = store.peek('cup', 'r', wk) || {};
  const v = { hour: CUP_HOUR, reg: { wk, open: true, closes: drawTime(wk), joined: !!reg[String(uid)], count: regCount(wk) }, prizes: CUP_PRIZE, rounds: CUP_ROUNDS };
  if (!cup) return v;
  const ci = cup.clubs.findIndex(c => c.id === String(uid));
  v.cup = { id: cup.id, name: cup.name, wk: cup.wk, round: cup.round, times: cup.times, done: cup.done, champion: cup.champion ?? null, me: ci,
    clubs: cup.clubs.map(c => ({ name: c.name, color: c.color, crest: c.crest || null, rating: c.rating, bot: !!c.bot })),
    groups: cup.groups.map((_, g) => groupTable(cup, g)),
    fixtures: cup.fixtures.map((f, i) => ({ i, r: f.r, g: f.g, h: f.h, a: f.a, res: f.res ? { hg: f.res.hg, ag: f.res.ag, pens: f.res.pens } : null })),
    tactic: ci >= 0 ? cup.tac[ci] || 'balanced' : null };
  return v;
}
const cupHome = uid => {   // the small line on the home screen
  const cup = myCup(uid), wk = regWeek(), ci = cup && !cup.done ? cup.clubs.findIndex(c => c.id === String(uid)) : -1;
  if (ci >= 0) { const f = cup.fixtures.find(x => !x.res && (x.h === ci || x.a === ci)); return { playing: true, out: !f, at: cup.times[cup.round], opp: f ? cup.clubs[f.h === ci ? f.a : f.h].name : null, round: cup.round }; }
  return { joined: !!store.peek('cup', 'r', wk, String(uid)), count: regCount(wk), closes: drawTime(wk) };
};
app.post('/api/cup', (req, res) => { const u = auth(req, res); if (!u) return; const c = myCup(u.id), wk = wkOf(Date.now()); while (c && cupDue(c, wk, Date.now())) cupPlayRound(cupGet(c.id)); cupTock(); res.json({ ...cupView(u.id), admin: isAdmin(u) }); });
app.post('/api/cup/join', (req, res) => {
  const u = auth(req, res); if (!u) return;
  if (!db.teams[u.id]) return res.status(400).json({ error: 'team' });
  const wk = regWeek(), reg = (db.cup.r[wk] ||= {}), n = regCount(wk); if (!reg[String(u.id)]) { reg[String(u.id)] = 1; REGN[wk] = n + 1; } track(u.id, 'cup_join'); save();
  res.json(cupView(u.id));
});
function cupQuit(uid) { const wk = regWeek(), reg = db.cup.r[wk], n = regCount(wk); if (reg?.[String(uid)]) { delete reg[String(uid)]; REGN[wk] = n - 1; save(); } }
app.post('/api/cup/leave', (req, res) => { const u = auth(req, res); if (!u) return; cupQuit(u.id); res.json(cupView(u.id)); });
app.post('/api/cup/tactic', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const cup = myCup(u.id), ci = cup ? cup.clubs.findIndex(c => c.id === String(u.id)) : -1;
  if (ci < 0 || cup.done || !TACTIC[req.body.tactic]) return res.status(400).json({ error: 'cup' });
  cupGet(cup.id).tac[ci] = req.body.tactic; save(); res.json({ ok: true, tactic: req.body.tactic });
});
app.post('/api/cup/match', (req, res) => {   // replay any played match, seen from your side if you played in it
  const u = auth(req, res); if (!u) return;
  const cup = cupGet(req.body.cup), f = cup?.fixtures[req.body.i];
  if (!f?.res) return res.status(404).json({ error: 'match' });
  const ci = cup.clubs.findIndex(c => c.id === String(u.id)), away = ci >= 0 && f.a === ci, H = cup.clubs[away ? f.a : f.h], A = cup.clubs[away ? f.h : f.a], R = f.res;
  const flipSide = s => (away ? (s === 'me' ? 'opp' : 'me') : s);
  const seen = (c, side) => xiCards(c.bot ? null : db.teams[c.id], [...new Set([...R.ev.filter(e => flipSide(e.side) === side), ...(R.motm && flipSide(R.motm.side) === side ? [R.motm] : [])].map(e => e.cid).filter(Boolean))].map(id => ({ id })));   // the cards of those who did something in the match
  res.json({ replay: true, xi: seen(H, 'me'), oxi: seen(A, 'opp'), myName: H.name, myColor: H.color, myCrest: H.crest || null, my: away ? R.ar : R.hr, home: 0, opp: { name: A.name, rating: away ? R.hr : R.ar, color: A.color, crest: A.crest || null }, tactic: cup.tac[away ? f.a : f.h] || 'balanced',
    me: away ? R.ag : R.hg, them: away ? R.hg : R.ag, pens: R.pens && (away ? [R.pens[1], R.pens[0]] : R.pens), win: R.hg === R.ag && !R.pens ? null : (winnerOf(f) === (away ? f.a : f.h)),
    ev: R.ev.map(e => ({ ...e, side: flipSide(e.side) })), motm: R.motm && { ...R.motm, side: flipSide(R.motm.side) }, stats: { poss: away ? [R.stats.poss[1], R.stats.poss[0]] : R.stats.poss, shots: away ? [R.stats.shots[1], R.stats.shots[0]] : R.stats.shots }, round: f.r, cupName: cup.name });
});
app.post('/api/cup/admin', async (req, res) => {   // for testing: draw now and play rounds without waiting
  const u = auth(req, res); if (!u) return; if (!isAdmin(u)) return res.status(403).json({ error: 'admin' });
  const wk = wkOf(Date.now());
  if (req.body.action === 'draw') {
    if (CUPBUSY || cupsOf(wk).some(id => !store.peek('cup', 'w', wk, id).done)) return res.status(400).json({ error: 'running' });
    if (!regCount(regWeek())) return res.status(400).json({ error: 'empty' });
    const start = Date.now() + 60 * 60e3;   // first round in an hour, then every 24 hours (or press "play next round")
    CUPBUSY = true; try { await cupStart(wk, CUP_ROUNDS.map((_, r) => start + r * 864e5)); } finally { CUPBUSY = false; }
  }
  if (req.body.action === 'next') { const cup = cupGet(cupsOf(wk).find(id => !store.peek('cup', 'w', wk, id).done) || ''); if (!cup) return res.status(400).json({ error: 'none' }); cupPlayRound(cup); }
  save(); res.json({ ...cupView(u.id), admin: true });
});

// ---------- Keepie-uppie: juggle as long as you can. Weekly high-score table ----------
const KEEPY_DAY_CAP = 150;   // most coins a day from juggling
const keepyBoard = () => { db.keepy ||= {}; const k = weekKey(weekStart()); if (db.keepy.week !== k) db.keepy = { week: k, best: {} }; return db.keepy; };
const keepyTop = uid => { const kb = keepyBoard(); const { list, rank } = places(store.peek('keepy', 'best') || kb.best);
  return { top: list.slice(0, 10).map(([id, s]) => ({ rank: rank.get(id), name: nameOf(id), ...who(id), score: s, me: String(id) === String(uid) })), rank: rank.get(String(uid)) || 0, players: list.length }; };
app.post('/api/keepy/start', (req, res) => {
  const u = auth(req, res); if (!u) return;
  GS['k' + u.id] = { at: Date.now() };
  const p = profile(u.id), kb = keepyBoard();
  res.json({ best: p.keepyBest || 0, week: kb.best[u.id] || 0, ...keepyTop(u.id) });
});
app.post('/api/keepy/score', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const g = GS['k' + u.id]; delete GS['k' + u.id];
  if (!g) return res.status(400).json({ error: 'no game' });
  // You can't touch the ball more than about 4 times a second, so the clock caps what a score can be
  const score = Math.max(0, Math.min(parseInt(req.body.score) || 0, Math.floor((Date.now() - g.at) / 240) + 1, 5000));
  const p = profile(u.id), kb = keepyBoard(), w = wallet(u.id);
  if (p.keepyDay?.d !== today()) p.keepyDay = { d: today(), coins: 0 };
  const coins = Math.min(Math.floor(score / 2), KEEPY_DAY_CAP - p.keepyDay.coins);
  p.keepyDay.coins += coins; w.coins += coins;
  const newBest = score > (p.keepyBest || 0); if (newBest) p.keepyBest = score;
  if (score > (kb.best[u.id] || 0)) kb.best[u.id] = score;
  if (score >= 20) track(u.id, 'keepy20');
  if (score > 0) lastResult(u.id, 'keepy', { score, best: p.keepyBest || score, newBest }); else INV.ended(u.id, 'keepy', { score });
  save();
  res.json({ score, coins, capLeft: KEEPY_DAY_CAP - p.keepyDay.coins, newBest, best: p.keepyBest, week: kb.best[u.id] || 0, wallet: w.coins, ...keepyTop(u.id) });
});

// ---------- Goalkeeper: five real stars take penalties against your keeper ----------
const GK_PER_DAY = 3, GK_SHOTS = 5;
const GK_TAKERS = PLAYERS.filter(p => p.cap >= 82 && p.pos !== 'GK');
function gkGame(kind, counter) {   // /api/<kind>/start, /shot, /dive: you are the keeper, 5 shots from real players
  const key = uid => kind + ':' + uid;
  app.post(`/api/${kind}/start`, (req, res) => {
    const u = auth(req, res); if (!u) return;
    const t = db.teams[u.id]; if (!t && !INV.inGame(u.id, 'gk')) return res.json({ error: 'noteam' });   // challenged by a friend: he can play before he has a club
    const pl = plays(u.id); pl[counter] ||= 0;
    const prem = PREM.on(u.id); if (pl[counter] >= GK_PER_DAY && !prem) return res.json({ locked: true });
    pl[counter]++;
    const gk = t?.cards[t.slots[0]], r = gk?.rating || (t ? 50 : 70);
    GS[key(u.id)] = { n: 0, saves: 0, r, shot: null, used: [], extra: pl[counter] > GK_PER_DAY }; save();
    res.json({ left: Math.max(0, GK_PER_DAY - pl[counter]), more: prem || undefined, keeper: { name: gk?.short || gk?.name || 'Keeper', rating: r }, shots: GK_SHOTS });
  });
  app.post(`/api/${kind}/shot`, (req, res) => {
    const u = auth(req, res); if (!u) return;
    const g = GS[key(u.id)]; if (!g || g.n >= GK_SHOTS) return res.status(400).json({ error: 'no game' });
    let p; do p = GK_TAKERS[crypto.randomInt(GK_TAKERS.length)]; while (g.used.includes(p.id) && g.used.length < 50);
    g.used.push(p.id);
    // Better takers go closer to the corners and hit it harder; a better keeper gets a little more time
    const corner = clamp((p.cap - 78) / 20, 0.15, 0.9), side = Math.random() < 0.5 ? -1 : 1;
    const x = clamp(0.5 + side * (0.12 + Math.random() * 0.34 * (0.6 + corner * 0.4)), 0.06, 0.94);
    const y = clamp(Math.random() < 0.55 ? 0.62 + Math.random() * 0.3 : 0.12 + Math.random() * 0.4 * (1.1 - corner), 0.1, 0.92);
    const ms = Math.round(clamp(820 - (p.cap - g.r) * 7 - corner * 120, 470, 900));
    g.shot = { x, y, ms, at: Date.now() };
    res.json({ taker: { pid: p.id, name: p.name, short: p.short, nat: p.nat, cap: p.cap, pos: p.pos }, x, y, ms, n: g.n + 1 });
  });
  app.post(`/api/${kind}/dive`, (req, res) => {
    const u = auth(req, res); if (!u) return;
    const g = GS[key(u.id)]; if (!g?.shot) return res.status(400).json({ error: 'no shot' });
    const s = g.shot; g.shot = null;
    const x = clamp(+req.body.x || 0.5, 0, 1), y = clamp(+req.body.y || 0.5, 0, 1), rt = clamp(Number.isFinite(+req.body.rt) && req.body.rt !== null && req.body.rt !== '' ? +req.body.rt : 9999, 0, 9999);   // 0 = dived before the kick (a guess)
    const reach = clamp(0.15 + (g.r - 60) * 0.0035, 0.13, 0.26) * (kind === 'gk3d' ? 1.15 : 1);   // 3D: the dive is aimed on a goal seen from behind, a bit more forgiving
    const inTime = rt <= s.ms + 80 && Date.now() - s.at >= rt - 400;
    const saved = inTime && Math.hypot((x - s.x) * 0.91, y - s.y) <= reach;   // measured on screen: the goal is 320 × 352
    g.n++; if (saved) { g.saves++; track(u.id, 'gk_save'); }
    (g.seq ||= []).push({ s: saved ? 1 : 0, x: +s.x.toFixed(3), y: +s.y.toFixed(3) });
    const done = g.n >= GK_SHOTS; let coins = 0;
    if (done) { coins = g.extra ? 0 : g.saves * 6 + (g.saves === GK_SHOTS ? 10 : 0); wallet(u.id).coins += coins; delete GS[key(u.id)]; lastResult(u.id, kind, { saves: g.saves, n: GK_SHOTS, seq: g.seq }); }
    save();
    res.json({ saved, late: !inTime, n: g.n, saves: g.saves, done, coins, reach, shot: { x: s.x, y: s.y } });
  });
}
gkGame('gk', 'gk'); gkGame('gk3d', 'gk3d');

// ---------- Penalty duel with a friend: you shoot 5 at them, they save live and shoot 5 back, then you save theirs ----------
// steps: 0 the challenger shoots · 1 the friend keeps · 2 the friend shoots · 3 the challenger keeps · 4 finished
db.duels ||= {};
const DUEL_KICKS = 5, DUEL_PER_DAY = 5, DUEL_TURN_MS = 48 * 3600e3, DUEL_START_MS = 2 * 3600e3, DUEL_KEEP_DAYS = 14;
const DUEL_PRIZE = { win: 60, draw: 30, loss: 15 };
const duelWho = (d, step) => (step === 0 || step === 3 ? d.a : d.b);   // whose turn each step is
const duelKicks = (d, step) => (step <= 1 ? d.ka : d.kb);   // the shots in play: the challenger's in steps 0-1, the friend's in 2-3
const duelGoals = list => list.filter(k => k.res === 'goal').length;
const keeperOf = uid => { const t = db.teams[uid], gk = t?.cards?.[t.slots?.[0]]; return { r: gk?.rating || 50, name: gk?.short || gk?.name || 'Keeper' }; };
const duelTxt = (uid, m) => m[db.profile[uid]?.lang] || m.en;
function duelTell(uid, m, d) {
  if (!db.profile[uid]?.chat) return;
  tell(uid, 'fr', duelTxt(uid, m), { btn: duelTxt(uid, { en: 'Open the duel', ru: 'Открыть дуэль', uz: 'Duelni ochish' }), url: `${WEBAPP_URL}?duel=${d.id}`, key: 'duel:' + d.id });
}
function duelSettle(d) {
  d.step = 4; d.end = Date.now();
  const ga = duelGoals(d.ka), gb = duelGoals(d.kb);
  d.win = ga > gb ? d.a : gb > ga ? d.b : null;
  for (const uid of [d.a, d.b]) {
    const out = !d.win ? 'draw' : d.win === uid ? 'win' : 'loss', p = profile(uid);
    if (!d.x) { wallet(uid).coins += DUEL_PRIZE[out]; albumGift(uid); }   // x: above the daily five (Premium), only for fun
    (p.duel ||= { w: 0, d: 0, l: 0 })[out[0]]++;   // and a sticker packet for playing it out
    if (out === 'win') track(uid, 'duel_win');
    const other = uid === d.a ? d.b : d.a, mine = uid === d.a ? ga : gb, theirs = uid === d.a ? gb : ga;
    lastResult(uid, 'duel', { faces: true, gm: mine, go: theirs, pens: null, win: out === 'win' ? true : out === 'loss' ? false : null, me: { name: db.profile[uid]?.name || 'Player', seed: seedOf(uid) }, opp: { name: db.profile[other]?.name || 'Player', seed: seedOf(other) } });
  }
  const na = db.profile[d.a]?.name || 'Player', nb = db.profile[d.b]?.name || 'Player';
  const msg = (me, them, mg, tg) => ({ en: `⚽ Duel with ${them} finished: ${mg}–${tg}. ${mg > tg ? `You won! +${DUEL_PRIZE.win} coins` : mg < tg ? `They won this time. +${DUEL_PRIZE.loss} coins` : `A draw! +${DUEL_PRIZE.draw} coins`}`,
    ru: `⚽ Дуэль с ${them} окончена: ${mg}–${tg}. ${mg > tg ? `Ты победил! +${DUEL_PRIZE.win} монет` : mg < tg ? `В этот раз победа за соперником. +${DUEL_PRIZE.loss} монет` : `Ничья! +${DUEL_PRIZE.draw} монет`}`,
    uz: `⚽ ${them} bilan duel tugadi: ${mg}–${tg}. ${mg > tg ? `Siz yutdingiz! +${DUEL_PRIZE.win} tanga` : mg < tg ? `Bu safar raqib yutdi. +${DUEL_PRIZE.loss} tanga` : `Durang! +${DUEL_PRIZE.draw} tanga`}` });
  duelTell(d.b, msg(d.b, na, gb, ga), d);   // the challenger has just finished and sees it on screen
}
function duelTick(d) {   // turns that waited too long: what is missing counts against whoever stopped
  if (d.step >= 4 || d.status) return;
  if (Date.now() < d.exp) return;
  if (d.step === 0) { d.status = 'expired'; return; }   // never sent: the friend was not told
  if (d.step === 1 && d.i === 0) {   // the friend never started
    d.status = 'expired'; d.end = Date.now(); duelTell(d.a, { en: `⌛ ${db.profile[d.b]?.name || 'Your friend'} didn’t answer your duel in time.`, ru: `⌛ ${db.profile[d.b]?.name || 'Друг'} не ответил на дуэль вовремя.`, uz: `⌛ ${db.profile[d.b]?.name || 'Do‘stingiz'} duelga vaqtida javob bermadi.` }, d); return; }
  const list = duelKicks(d, d.step);
  if (d.step === 1 || d.step === 3) for (const k of list) if (k.res === 'pending') k.res = 'goal';   // no keeper turned up: on-target shots go in
  if (d.step === 2) while (d.kb.length < DUEL_KICKS) d.kb.push({ x: 0.5, y: -0.2, res: 'miss', pw: 0 });
  if (d.step === 1) { d.step = 2; d.i = 0; d.exp = Date.now() + DUEL_TURN_MS; return duelTick(d); }
  if (d.step === 2) { if (!d.kb.some(k => k.res === 'pending')) return duelSettle(d); d.step = 3; d.i = 0; d.exp = Date.now() + DUEL_TURN_MS; return; }
  if (d.step === 3) duelSettle(d);
}
const duelFaced = (d, me, i) => (me === 'b' ? d.step > 1 || (d.step === 1 && i < d.i) : d.step > 3 || (d.step === 3 && i < d.i));   // has this player already faced their friend's shot i?
function duelView(d, uid) {
  uid = String(uid); const me = uid === d.a ? 'a' : 'b', opp = me === 'a' ? d.b : d.a, t = db.teams[opp], p = db.profile[opp];
  const mine = me === 'a' ? d.ka : d.kb, theirs = me === 'a' ? d.kb : d.ka;
  const hide = k => (k.res === 'pending' ? 'pending' : k.res);   // where an unsaved shot is going stays secret
  const view = { id: d.id, step: d.step, status: d.status || null, i: d.i, at: d.at, exp: d.exp, end: d.end || null, challenger: me === 'a',
    myTurn: !d.status && d.step < 4 && duelWho(d, d.step) === uid,
    opp: { id: opp, name: p?.name || 'Player', ...who(opp), club: t?.name || null, color: t?.color ?? 2, look: PREM.look(opp), ...designOf(t) },
    mine: mine.map(hide), theirs: theirs.map((k, i) => (d.step >= 4 || d.status || duelFaced(d, me, i) ? hide(k) : 'hidden')),   // their shots stay secret until you have faced them
    score: d.step >= 4 ? { me: duelGoals(mine), them: duelGoals(theirs) } : null };
  view.next = view.myTurn ? (d.step === 0 || d.step === 2 ? 'kick' : 'keep') : null;
  view.res = d.step >= 4 ? (!d.win ? 'draw' : d.win === uid ? 'win' : 'loss') : null;
  return view;
}
const duelMineDone = (d, uid) => d.step >= 4 || !!d.status || duelWho(d, d.step) !== String(uid);   // nothing more for this player to do now
const duelFor = (req, res, u) => {
  const d = db.duels[String(req.body.id || '')];
  if (!d || (d.a !== String(u.id) && d.b !== String(u.id))) { res.status(404).json({ error: 'duel' }); return null; }
  duelTick(d); return d;
};
function duelTurns(uid) {   // duels waiting for this player
  let n = 0; for (const id of db.profile[uid]?.duelIds || []) { const d = db.duels[id]; if (!d) continue; duelTick(d); if (!d.status && d.step < 4 && duelWho(d, d.step) === String(uid) && !(d.step === 0)) n++; }
  return n;
}
app.post('/api/duels', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const p = profile(u.id), out = [], keep = [];
  for (const id of p.duelIds || []) {
    const d = db.duels[id]; if (!d) continue;
    duelTick(d);
    if ((d.step >= 4 || d.status) && Date.now() - (d.end || d.at) > DUEL_KEEP_DAYS * 864e5) {   // old: off my list, and gone once neither player lists it
      const other = d.a === String(u.id) ? d.b : d.a; if (!(db.profile[other]?.duelIds || []).includes(id)) delete db.duels[id]; continue;
    }
    if (d.status === 'expired' && d.step === 0) { keep.push(id); continue; }   // never sent: nothing to show
    keep.push(id); out.push(duelView(d, u.id));
  }
  if (keep.length !== (p.duelIds || []).length) p.duelIds = keep;
  const pl = plays(u.id);
  save(); res.json({ duels: out, left: Math.max(0, DUEL_PER_DAY - (pl.duel || 0)), record: p.duel || { w: 0, d: 0, l: 0 } });
});
app.post('/api/duel/new', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const to = String(req.body.to || ''), me = String(u.id);
  if (!db.teams[me]) return res.json({ error: 'noteam' });
  if (to === me || !areFriends(me, to)) return res.json({ error: 'friend' });
  if (!db.teams[to]) return res.json({ error: 'theirteam' });
  const pl = plays(u.id); if ((pl.duel || 0) >= DUEL_PER_DAY && !PREM.on(me)) return res.json({ error: 'limit' });
  const open = (profile(me).duelIds || []).map(id => db.duels[id]).find(d => d && d.step < 4 && !d.status && [d.a, d.b].includes(to));
  if (open) return res.json({ error: 'open', id: open.id, ...(open.step === 0 && open.a === me ? { resume: true } : {}) });
  pl.duel = (pl.duel || 0) + 1;
  const id = crypto.randomBytes(5).toString('hex');
  db.duels[id] = { id, a: me, b: to, at: Date.now(), exp: Date.now() + DUEL_START_MS, step: 0, i: 0, ka: [], kb: [], ...(pl.duel > DUEL_PER_DAY ? { x: 1 } : {}) };
  for (const x of [me, to]) { const p = profile(x); p.duelIds = [id, ...(p.duelIds || [])].slice(0, 40); }
  save(); res.json({ ok: true, id, left: Math.max(0, DUEL_PER_DAY - pl.duel) });
});
app.post('/api/duel/state', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const d = duelFor(req, res, u); if (!d) return;
  const me = String(u.id), opp = d.a === me ? d.b : d.a, mt = db.teams[me], ot = db.teams[opp];
  save(); res.json({ ...duelView(d, u.id), myKit: designOf(mt).kit, myColor: mt?.color ?? 2, oppKit: designOf(ot).kit, keeper: keeperOf(me), oppKeeper: keeperOf(opp) });
});
app.post('/api/duel/decline', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const d = duelFor(req, res, u); if (!d) return;
  if (d.b !== String(u.id) || d.step !== 1 || d.i > 0 || d.status) return res.json({ error: 'state' });
  d.status = 'declined'; d.end = Date.now();
  duelTell(d.a, { en: `🙅 ${db.profile[d.b]?.name || 'Your friend'} said no to the penalty duel this time.`, ru: `🙅 ${db.profile[d.b]?.name || 'Друг'} в этот раз отказался от дуэли.`, uz: `🙅 ${db.profile[d.b]?.name || 'Do‘stingiz'} bu safar dueldan voz kechdi.` }, d);
  save(); res.json({ ok: true });
});
function duelAdvance(d) {   // the current turn is complete: move on and tell whoever plays next
  const na = db.profile[d.a]?.name || 'Your friend', nb = db.profile[d.b]?.name || 'Your friend';
  d.i = 0; d.step++; d.exp = Date.now() + DUEL_TURN_MS;
  if (d.step === 1) duelTell(d.b, { en: `⚽ ${na} challenged you to a penalty duel! Save their 5 penalties, then take 5 of your own.`, ru: `⚽ ${na} вызывает тебя на дуэль пенальти! Отбей 5 ударов, затем пробей 5 своих.`, uz: `⚽ ${na} sizni penalti dueliga chaqirdi! Uning 5 zarbasini qaytaring, keyin o‘zingiz 5 ta zarba bering.` }, d);
  if (d.step === 3) { const s = d.ka.filter(k => k.res === 'saved').length; duelTell(d.a, { en: `🧤 ${nb} saved ${s} of your penalties and took 5 of their own. Your turn: save them!`, ru: `🧤 ${nb} отбил ${s} твоих пенальти и пробил 5 своих. Твоя очередь: отбивай!`, uz: `🧤 ${nb} sizning ${s} ta penaltingizni qaytardi va o‘zi 5 ta zarba berdi. Navbat sizda: qaytaring!` }, d); }
  if (d.step === 4) duelSettle(d);
}
app.post('/api/duel/kick', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const d = duelFor(req, res, u); if (!d) return;
  if (d.status || (d.step !== 0 && d.step !== 2) || duelWho(d, d.step) !== String(u.id)) return res.status(400).json({ error: 'turn' });
  const { x, y } = req.body; if (!aimOk(x, y)) return res.status(400).json({ error: 'aim' });
  const list = duelKicks(d, d.step), pw = clamp(+req.body.power || 0.75, 0, 1);
  const o = shotXY(ratingOf(u.id) ?? 45, 55, +x, +y, { power: pw, dive: [-9, -9] });   // no keeper yet: only misses and posts are decided now
  const k = { x: o.bx, y: o.by, pw, res: o.result === 'goal' ? 'pending' : o.result };
  list.push(k); d.i++;
  const mine = list.length, turnDone = d.i >= DUEL_KICKS;
  if (turnDone) duelAdvance(d);
  save(); res.json({ result: k.res, bx: k.x, by: k.y, kicks: mine, goals: list.filter(q => q.res === 'pending').length, done: duelMineDone(d, u.id), next: duelMineDone(d, u.id) ? null : 'kick', view: duelView(d, u.id) });
});
app.post('/api/duel/shot', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const d = duelFor(req, res, u); if (!d) return;
  if (d.status || (d.step !== 1 && d.step !== 3) || duelWho(d, d.step) !== String(u.id)) return res.status(400).json({ error: 'turn' });
  const list = duelKicks(d, d.step), k = list[d.i]; if (!k) return res.status(400).json({ error: 'turn' });
  const shooter = d.step === 1 ? d.a : d.b, ts = db.teams[shooter], kr = keeperOf(u.id).r, att = ratingOf(shooter) ?? 45;
  const corner = clamp(Math.abs(k.x - 0.5) * 2, 0, 1), ms = Math.round(clamp(820 - (att - kr) * 6 - corner * 110 - (k.pw - 0.74) * 260, 450, 900));
  const taker = { name: db.profile[shooter]?.name || 'Player', club: ts?.name || '' };
  if (k.res !== 'pending') {   // it was going wide or onto the post anyway
    d.i++; const n = d.i, turnDone = d.i >= DUEL_KICKS; if (turnDone) duelAdvance(d);
    save(); return res.json({ x: k.x, y: k.y, ms, taker, n, result: k.res, saved: false, decided: true, done: duelMineDone(d, u.id), next: duelMineDone(d, u.id) ? null : d.step === 2 ? 'kick' : 'keep', view: duelView(d, u.id) });
  }
  GS['duel:' + d.id] = { at: Date.now(), ms, i: d.i };
  save(); res.json({ x: k.x, y: k.y, ms, taker, n: d.i + 1 });
});
app.post('/api/duel/dive', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const d = duelFor(req, res, u); if (!d) return;
  const g = GS['duel:' + d.id];
  if (!g || d.status || (d.step !== 1 && d.step !== 3) || duelWho(d, d.step) !== String(u.id) || g.i !== d.i) return res.status(400).json({ error: 'turn' });
  delete GS['duel:' + d.id];
  const list = duelKicks(d, d.step), k = list[d.i];
  const x = clamp(+req.body.x || 0.5, 0, 1), y = clamp(+req.body.y || 0.5, 0, 1), rt = clamp(Number.isFinite(+req.body.rt) && req.body.rt !== null && req.body.rt !== '' ? +req.body.rt : 9999, 0, 9999);
  const reach = clamp(0.15 + (keeperOf(u.id).r - 60) * 0.0035, 0.13, 0.26) * 1.15;
  const inTime = rt <= g.ms + 80 && Date.now() - g.at >= rt - 400;
  const saved = inTime && Math.hypot((x - k.x) * 0.91, y - k.y) <= reach;
  k.res = saved ? 'saved' : 'goal'; d.i++;
  const n = d.i, turnDone = d.i >= DUEL_KICKS, saves = list.filter(q => q.res === 'saved').length;
  if (turnDone) duelAdvance(d);
  save(); res.json({ saved, late: !inTime, n, saves, done: duelMineDone(d, u.id), next: duelMineDone(d, u.id) ? null : d.step === 2 ? 'kick' : 'keep', shot: { x: k.x, y: k.y }, view: duelView(d, u.id) });
});

// ---------- Draft: pick 1 of 5 for every position, then win a 3-round cup ----------
const DRAFT_ORDER = ['GK', 'DEF', 'DEF', 'DEF', 'DEF', 'MID', 'MID', 'MID', 'FWD', 'FWD', 'FWD'];
const DRAFT_GEMS = 40;
const DRAFT_PRIZES = [{ coins: 100 }, { coins: 250 }, { coins: 500, gems: 5 }, { coins: 600, pack: 'gold' }];   // lost QF, lost SF, lost final, champion
const DRAFT_OPP = ['Tashkent Tigers', 'Samarkand FC', 'Bukhara Stars', 'Navoi United', 'Fergana Lions', 'Khiva Warriors', 'Andijan Eagles', 'Namangan City', 'Termez Rovers', 'Nukus Falcons', 'Karshi Comets', 'Jizzakh Giants'];
const BY_POS = {}; for (const p of PLAYERS) (BY_POS[p.pos] ||= []).push(p);
function draftOffer(d) {
  const pos = DRAFT_ORDER[d.picks.length], pool = BY_POS[pos].filter(p => !d.picks.some(x => x.id === p.id));
  const roll = () => { const x = Math.random(); return x < 0.08 ? 'legend' : x < 0.3 ? 'elite' : x < 0.65 ? 'rare' : 'common'; };
  const want = Array.from({ length: 5 }, roll), out = []; if (want.every(r => r === 'common')) want[0] = 'rare';
  for (const r of want) { const c = pool.filter(p => rarityOf(p.cap) === r && !out.includes(p)); const list = c.length ? c : pool.filter(p => !out.includes(p)); out.push(list[crypto.randomInt(list.length)]); }
  d.offer = out.map(p => p.id);
  return out.map(p => ({ pid: p.id, name: p.name, short: p.short, pos: p.pos, nat: p.nat, cap: p.cap, rating: p.cap, rar: rarityOf(p.cap), legend: !!p.legend }));
}
function draftRating(picks) {
  const n = {}; picks.forEach(p => { n[p.nat] = (n[p.nat] || 0) + 1; });
  const chem = Math.min(5, Object.values(n).filter(k => k >= 2).reduce((a, k) => a + Math.min(3, k - 1), 0));
  return { base: Math.round(picks.reduce((a, p) => a + p.cap, 0) / Math.max(1, picks.length)), chem };
}
const draftOf = uid => { const d = (db.draft ||= {})[uid]; return d && d.date === today() ? d : null; };
function draftView(uid) {
  const d = draftOf(uid), p = profile(uid);
  const freeUsed = p.draftFree === today();
  if (!d) return { state: 'none', free: !freeUsed, gems: DRAFT_GEMS, prizes: DRAFT_PRIZES };
  const r = draftRating(d.picks);
  return { state: d.state, picks: d.picks.map(x => ({ pid: x.id, name: x.name, short: x.short, pos: x.pos, nat: x.nat, cap: x.cap, rar: rarityOf(x.cap) })), next: DRAFT_ORDER[d.picks.length] || null,
    offer: d.state === 'pick' ? d.offerView : null, rating: r.base + r.chem, base: r.base, chem: r.chem, round: d.round, results: d.results, prize: d.prize || null, free: !freeUsed, gems: DRAFT_GEMS, prizes: DRAFT_PRIZES };
}
app.post('/api/draft', (req, res) => { const u = auth(req, res); if (!u) return; res.json(draftView(u.id)); });
app.post('/api/draft/start', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const cur = draftOf(u.id); if (cur && cur.state !== 'done') return res.json(draftView(u.id));
  const p = profile(u.id), w = wallet(u.id);
  if (p.draftFree === today()) { if (w.gems < DRAFT_GEMS) return res.status(402).json({ error: 'gems' }); w.gems -= DRAFT_GEMS; } else p.draftFree = today();
  const d = db.draft[u.id] = { date: today(), state: 'pick', picks: [], round: 0, results: [] };
  d.offerView = draftOffer(d); save();
  res.json({ ...draftView(u.id), gemsLeft: w.gems });
});
app.post('/api/draft/pick', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const d = draftOf(u.id); if (!d || d.state !== 'pick') return res.status(400).json({ error: 'state' });
  if (!d.offer.includes(req.body.pid)) return res.status(400).json({ error: 'pid' });
  d.picks.push(PLAYERS.find(p => p.id === req.body.pid));
  if (d.picks.length >= DRAFT_ORDER.length) { d.state = 'cup'; d.offer = []; d.offerView = null; } else d.offerView = draftOffer(d);
  save(); res.json(draftView(u.id));
});
const poisson = l => { let k = 0, p = Math.exp(-l), s = p, u = Math.random(); while (u > s && k < 9) { k++; p *= l / k; s += p; } return k; };
app.post('/api/draft/play', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const d = draftOf(u.id); if (!d || d.state !== 'cup') return res.status(400).json({ error: 'state' });
  const r = draftRating(d.picks), me = r.base + r.chem;
  const opp = { name: DRAFT_OPP.filter(n => !d.results.some(x => x.opp === n))[crypto.randomInt(DRAFT_OPP.length - d.results.length)], rating: [78, 82, 86][d.round] + crypto.randomInt(5) };   // a better draft really does win more
  const lm = 1.35 * Math.exp((me - opp.rating) / 22), lo = 1.35 * Math.exp((opp.rating - me) / 22);
  const gm = poisson(lm), go = poisson(lo), ev = [];
  const scorers = d.picks.filter(p => p.pos !== 'GK'), wsc = p => (p.pos === 'FWD' ? 5 : p.pos === 'MID' ? 2.5 : 0.7) * (p.cap / 80);
  const pickScorer = () => { const tot = scorers.reduce((a, p) => a + wsc(p), 0); let x = Math.random() * tot; for (const p of scorers) { x -= wsc(p); if (x <= 0) return p; } return scorers[0]; };
  for (let i = 0; i < gm; i++) ev.push({ min: 1 + crypto.randomInt(90), side: 'me', name: pickScorer().short || 'Goal' });
  for (let i = 0; i < go; i++) ev.push({ min: 1 + crypto.randomInt(90), side: 'opp' });
  ev.sort((a, b) => a.min - b.min);
  let pens = null, win = gm > go;
  if (gm === go) { win = Math.random() < clamp(0.5 + (me - opp.rating) / 60, 0.25, 0.75); const ws = 3 + crypto.randomInt(3), ls = ws - 1 - crypto.randomInt(2); pens = win ? [ws, ls] : [ls, ws]; }
  const res1 = { round: d.round, opp: opp.name, oppRating: opp.rating, me: gm, them: go, pens, win, ev };
  d.results.push(res1); d.round++;
  { const t = db.teams[u.id], wins = d.results.filter(x => x.win).length;
    lastResult(u.id, 'draft', { gm, go, pens, win, champion: win && d.round >= 3, me: t ? clubSide(t) : { name: 'Draft XI', color: 2 }, opp: { name: opp.name, color: hashStr(opp.name) % 6 }, wins, played: d.results.length }); }
  if (!win || d.round >= 3) {
    d.state = 'done'; const prize = DRAFT_PRIZES[win ? 3 : d.round - 1], w = wallet(u.id), t = db.teams[u.id];
    w.coins += prize.coins || 0; w.gems += prize.gems || 0;
    let got = null; if (prize.pack) { if (t) got = rollPack(u.id, t, PACKS[prize.pack], 'draft'); else w.gems += 50; }
    d.prize = { ...prize, champion: win && d.round >= 3 }; if (d.prize.champion) track(u.id, 'draft_win');
    save(); return res.json({ ...draftView(u.id), match: res1, got, pack: got ? prize.pack : null, coins: w.coins, gemsNow: w.gems, team: t || null });
  }
  save(); res.json({ ...draftView(u.id), match: res1 });
});

// ---------- Clans: one clan each; clans race on a weekly table of their members' daily-match points ----------
const CLAN_MAX = 30, CLAN_PRIZES = [15, 10, 5];   // gems for every member of the top 3 clans each week
const clanLink = (code, uid) => INV.signed(`https://t.me/${BOT_USERNAME}?start=clan_${code}`, uid);
db.clans ||= {}; db.clanPaid ||= {};
const clanCode = () => { let c; do { c = Array.from({ length: 6 }, () => CODE_ABC[crypto.randomInt(CODE_ABC.length)]).join(''); } while (db.clans[c] || db.leagues[c]); return c; };
function clanScores(st) {
  const tot = weekTotals(st);
  const all = Object.values(store.peek('clans') || {}).map(c => ({ code: c.code, name: c.name, color: c.color, members: c.members.length, points: c.members.reduce((a, m) => a + (tot[m] || 0), 0) }))
    .sort((a, b) => b.points - a.points || b.members - a.members || byId(a.code, b.code)), P = placed(all, c => c.points);
  return all.map((c, i) => ({ ...c, rank: P[i] }));
}
function settleClans() {
  const prev = new Date(weekStart().getTime() - 7 * 864e5), key = weekKey(prev);
  if (db.clanPaid[key]) return; db.clanPaid[key] = true;
  clanScores(prev).filter(c => c.points > 0 && c.rank <= 3).slice(0, 6).forEach(c => db.clans[c.code].members.forEach(uid => {
    const g = CLAN_PRIZES[c.rank - 1]; wallet(uid).gems += g;
    tell(uid, 'res', sayTo(uid, 'clan_prize', { n: c.name, i: c.rank, g }));
  }));
  save();
}
function joinClan(uid, code) {
  const c = db.clans[String(code || '').toUpperCase().trim()], p = profile(uid);
  if (!c) return { error: 'code' };
  if (p.clan === c.code) return { c };
  if (p.clan && db.clans[p.clan]) return { error: 'already' };
  if (c.members.length >= CLAN_MAX) return { error: 'full' };
  c.members.push(String(uid)); p.clan = c.code; track(uid, 'clan'); save();
  return { c, joined: true };
}
function leaveClan(uid) {
  const p = profile(uid), c = db.clans[p.clan]; delete p.clan;
  if (!c) return;
  c.members = c.members.filter(m => m !== String(uid));
  if (!c.members.length) delete db.clans[c.code];
  else if (c.owner === String(uid)) c.owner = c.members[0];   // the longest-serving member takes over
}
app.post('/api/clans', (req, res) => {
  const u = auth(req, res); if (!u) return;
  settleClans();
  const st = weekStart(), tot = weekTotals(st), table = clanScores(st), p = profile(u.id), c = db.clans[p.clan];
  if (p.clan && !c) delete p.clan;
  const mine = c ? { code: c.code, name: c.name, color: c.color, owner: c.owner === String(u.id), link: clanLink(c.code, u.id), max: CLAN_MAX, rank: table.find(x => x.code === c.code)?.rank || 0,
    points: table.find(x => x.code === c.code)?.points || 0,
    wall: clanWall(c), members: c.members.map(m => ({ name: nameOf(m), ...who(m), points: tot[m] || 0, me: m === String(u.id), owner: m === c.owner })).sort((a, b) => b.points - a.points) } : null;
  res.json({ mine, table: table.slice(0, 20).map(x => ({ ...x, mine: x.code === c?.code })), open: c ? [] : table.filter(x => x.members < CLAN_MAX).slice(0, 8), prizes: CLAN_PRIZES, ends: st.getTime() + 7 * 864e5, total: table.length });
});
app.post('/api/clans/create', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const p = profile(u.id); if (p.clan && db.clans[p.clan]) return res.status(400).json({ error: 'already' });
  const name = String(req.body.name || '').replace(/\s+/g, ' ').trim();
  if (name.length < 2 || name.length > 24 || !/^[\p{L}\p{N} .'’&-]+$/u.test(name)) return res.status(400).json({ error: 'name' });
  const code = clanCode();
  db.clans[code] = { code, name, color: Math.max(0, Math.min(5, parseInt(req.body.color) || 0)), owner: String(u.id), members: [String(u.id)], created: Date.now() };
  p.clan = code; track(u.id, 'clan'); save(); res.json({ code });
});
app.post('/api/clans/join', (req, res) => { const u = auth(req, res); if (!u) return; const r = joinClan(u.id, req.body.code); if (r.error) return res.status(400).json({ error: r.error }); res.json({ code: r.c.code }); });
app.post('/api/clans/leave', (req, res) => { const u = auth(req, res); if (!u) return; leaveClan(u.id); save(); res.json({ ok: true }); });

// ---------- Score predictor (predict.js) ----------
require('./football').remember(db, save);
const PREDX = { url: WEBAPP_URL };
const PRED = require('./predict')({ app, auth, db, save, isAdmin, wallet, track, nameOf, who, weekStart, weekKey, tell, DEV: DEV_MODE === 'true', X: PREDX });
const ymd = d => d.toISOString().slice(0, 10);

// ---------- Football Grid: 3×3. Each square is a row and a column (a club or a country); name a player who fits both ----------
// Players and their clubs: gridpool.js (clubs.json, gridplayers.json and the clubs' current squads). Fix a wrong entry in those files and restart.
const GPOOL = require('./gridpool')({ PLAYERS, db, save });
const CLUB_NAMES = { RMA: 'Real Madrid', BAR: 'Barcelona', ATM: 'Atlético Madrid', MUN: 'Man United', LIV: 'Liverpool', ARS: 'Arsenal', CHE: 'Chelsea', MCI: 'Man City', TOT: 'Tottenham', JUV: 'Juventus', MIL: 'AC Milan', INT: 'Inter', BAY: 'Bayern', BVB: 'Dortmund', PSG: 'PSG' };
const GRID_NATS = ['ENG', 'ESP', 'FRA', 'BRA', 'GER', 'ITA', 'NED', 'ARG', 'POR'];
const GRID_GUESSES = 15, GRID_HINTS = 3, GRID_COINS = 15, GRID_BONUS = 50;   // 9 squares, 15 guesses (6 spare) and 3 free hints a day
const gridFits = GPOOL.fits, gridAnswers = GPOOL.answers, allNames = () => [...GPOOL.names(false), ...GPOOL.names(true)];
function gridOf(d) {
  db.gridDef ||= {}; if (db.gridDef[d]) return db.gridDef[d];
  for (const k of Object.keys(db.gridDef)) if (k < ymd(new Date(Date.now() - 8 * 864e5))) delete db.gridDef[k];
  return (db.gridDef[d] = makeGrid(d));
}
function makeGrid(d) {   // the same day always gives the same squares
  let seed = [...('grid' + d)].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rnd = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32, pick = (arr, n) => arr.map(x => [rnd(), x]).sort((a, b) => a[0] - b[0]).slice(0, n).map(x => x[1]);
  const clubs = Object.keys(CLUB_NAMES);
  for (let k = 0; k < 3000; k++) {
    const rows = pick(clubs, 3).map(v => ({ t: 'club', v })), nNat = 1 + Math.floor(rnd() * 2);
    const cols = [...pick(GRID_NATS, nNat).map(v => ({ t: 'nat', v })), ...pick(clubs.filter(c => !rows.some(r => r.v === c)), 3 - nNat).map(v => ({ t: 'club', v }))].sort(() => rnd() - 0.5);
    if (rows.every(r => cols.every(c => gridAnswers(r, c).length >= 5))) return { rows, cols };
  }
  return { rows: [{ t: 'club', v: 'RMA' }, { t: 'club', v: 'BAR' }, { t: 'club', v: 'JUV' }], cols: [{ t: 'nat', v: 'FRA' }, { t: 'nat', v: 'BRA' }, { t: 'club', v: 'MIL' }] };
}
const gridDay = d => { db.grid ||= {}; for (const k of Object.keys(db.grid)) if (k < ymd(new Date(Date.now() - 864e5))) delete db.grid[k]; return (db.grid[d] ||= { users: {}, picks: Array.from({ length: 9 }, () => ({})) }); };
const gridHome = uid => { const m = db.grid?.[today()]?.users[uid]; return { done: !!m?.done, got: m ? m.cells.filter(Boolean).length : 0 }; };
function gridView(uid) {
  const d = today(), g = gridOf(d), day = gridDay(d), me = gridMe(day.users[uid] || { left: GRID_GUESSES, cells: Array(9).fill(null), earned: 0, v2: 1 });
  const cat = c => ({ t: c.t, v: c.v, name: c.t === 'club' ? CLUB_NAMES[c.v] : c.v });
  const cells = me.cells.map((pid, i) => {
    const tot = Object.values(day.picks[i]).reduce((a, n) => a + n, 0), r = g.rows[Math.floor(i / 3)], c = g.cols[i % 3];
    const out = { n: gridAnswers(r, c).length };
    const got = pid && GPOOL.get(pid);
    if (got) { const p = got; Object.assign(out, { pid, name: p.name, short: p.short, nat: p.nat, pct: Math.round((day.picks[i][pid] || 0) / Math.max(1, tot) * 100) }); }
    else if (me.done) out.examples = gridAnswers(r, c).sort((a, b) => b.cap - a.cap).slice(0, 2).map(p => p.short || p.name);
    else if (me.hints?.[i]) { const p = GPOOL.get(me.hints[i]); if (p) out.hint = gridHint(p); }
    return out;
  });
  const v = { no: dayNo(d) - WORDLE_START + 1, rows: g.rows.map(cat), cols: g.cols.map(cat), cells, left: me.left, total: GRID_GUESSES, hints: GRID_HINTS - Object.keys(me.hints || {}).length, done: !!me.done, earned: me.earned || 0, coins: GRID_COINS, bonus: GRID_BONUS };
  return v;
}
// A grid started on the old 9-guess rule gets the extra guesses too.
function gridMe(me) { if (!me.v2 && me.left != null) { if (!me.done) me.left += GRID_GUESSES - 9; me.v2 = 1; } return me; }
// a hint names no one: the initials, the country and the position of one famous answer for that square
const gridHint = p => ({ ini: p.name.split(/\s+/).filter(Boolean).map(w => w[0].toUpperCase()).join('. ') + '.', nat: p.nat, pos: p.pos });
app.post('/api/grid', (req, res) => { const u = auth(req, res); if (!u) return; res.json(req.body.names ? { ...gridView(u.id), names: allNames() } : gridView(u.id)); });   // names: only a page opened before the last update still asks for them
app.post('/api/grid/guess', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const d = today(), g = gridOf(d), day = gridDay(d), i = parseInt(req.body.cell), p = GPOOL.get(req.body.pid);
  const me = gridMe(day.users[u.id] ||= { left: GRID_GUESSES, cells: Array(9).fill(null), earned: 0, v2: 1 });
  if (me.done || me.left <= 0) return res.status(409).json({ error: 'done' });
  if (!(i >= 0 && i < 9) || me.cells[i] || !p) return res.status(400).json({ error: 'cell' });
  me.left--;
  const fitR = gridFits(p, g.rows[Math.floor(i / 3)]), fitC = gridFits(p, g.cols[i % 3]), ok = fitR && fitC;
  let coins = 0;
  if (ok) { me.cells[i] = p.id; day.picks[i][p.id] = (day.picks[i][p.id] || 0) + 1; coins = GRID_COINS; track(u.id, 'grid_right'); }
  if (me.cells.every(Boolean)) { me.done = true; coins += GRID_BONUS; }
  else if (me.left <= 0) me.done = true;
  me.earned += coins; wallet(u.id).coins += coins; addDaily(u.id, u.first_name, 'grid', coins); if (me.done) INV.ended(u.id, 'grid', me); save();
  res.json({ ok, got: coins, miss: ok ? null : { row: !fitR, col: !fitC }, ...gridView(u.id), wallet: wallet(u.id).coins });
});
app.post('/api/grid/hint', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const d = today(), g = gridOf(d), day = gridDay(d), i = parseInt(req.body.cell);
  const me = gridMe(day.users[u.id] ||= { left: GRID_GUESSES, cells: Array(9).fill(null), earned: 0, v2: 1 });
  if (me.done) return res.status(409).json({ error: 'done' });
  if (!(i >= 0 && i < 9) || me.cells[i]) return res.status(400).json({ error: 'cell' });
  me.hints ||= {};
  if (!me.hints[i]) {
    if (Object.keys(me.hints).length >= GRID_HINTS) return res.status(409).json({ error: 'nohints' });
    const taken = new Set([...me.cells.filter(Boolean), ...Object.values(me.hints)]);
    const pool = gridAnswers(g.rows[Math.floor(i / 3)], g.cols[i % 3]).sort((a, b) => b.cap - a.cap);
    const p = pool.find(x => !taken.has(x.id)) || pool[0]; if (!p) return res.status(400).json({ error: 'cell' });
    me.hints[i] = p.id; save();
  }
  res.json(gridView(u.id));
});

// ---------- Career path: guess the player from his clubs. One game a day with three players; a game that was left goes on where it stopped ----------
const CAREERS = JSON.parse(fs.readFileSync(path.join(__dirname, 'careers.json'), 'utf8'));
const LEV = require('./levels')({ CAREERS, TRIVIA, CAR_LEN: 3 });   // how hard the career path and trivia are
const ANS = require('./answers')({ PROMPTS, LISTS: require('./lists.json'), GPOOL, CAREERS, MORE: require('./whoami.json').map(x => x.n), norm });   // checks typed answers
const CAR_LEN = 3, HINT_COST = { nat: 15, pos: 10, letter: 20, choices: 30 };
const NAMES = require('./names')({ PLAYERS, CAREERS, LIST: require('./whoami.json'), grid: GPOOL.names(false) }), CAR_NAMES = NAMES.c;
const carPoints = (s, p) => Math.max(10, 100 - (s.revealed - (s.st || 2)) * 10 - Object.keys(s.hints).reduce((a, k) => a + HINT_COST[k], 0) - s.wrong * 15);
function carChoices(s, p) {
  if (!s.choices) {
    const others = CAREERS.filter(c => c.id !== p.id).sort((a, b) => Math.abs(a.level - p.level) - Math.abs(b.level - p.level) || Math.random() - 0.5).slice(0, 8).sort(() => Math.random() - 0.5).slice(0, 3);
    s.choices = [p, ...others].map(c => c.names[0]).sort(() => Math.random() - 0.5);
  }
  return s.choices;
}
const carView = s => {
  const p = CAREERS.find(c => c.id === s.list[s.idx]), h = s.hints;
  return { round: s.idx + 1, total: s.list.length, clubs: p.clubs.slice(0, s.revealed), n: p.clubs.length, level: p.level, points: carPoints(s, p), triesLeft: 3 - s.wrong, score: s.total,
    hint: { nat: h.nat ? p.nat : null, pos: h.pos ? p.pos : null, letter: h.letter ? p.names[0][0] : null, choices: h.choices ? carChoices(s, p) : null }, cost: HINT_COST, can: { nat: !!p.nat, pos: !!p.pos } };
};
function carNext(u, s, pts, p) {
  s.total += pts; s.results.push(pts > 0); (s.names ||= []).push({ name: p.names[0], ok: pts > 0, pts }); s.idx++; LEV.open(s); s.wrong = 0; s.hints = {}; s.choices = null;
  const reveal = { answer: p.names[0], nat: p.nat || null, pos: p.pos || null, clubs: p.clubs };
  if (s.idx >= s.list.length) { const coins = Math.round(s.total / 20); wallet(u.id).coins += coins; const pl = plays(u.id); delete pl.cg; if (pl.car) pl.cf = { total: s.total, coins, names: s.names }; addDaily(u.id, u.first_name, 'career', s.total); INV.played(u.id, true); save(); return { done: true, left: pl.car ? 0 : 1, total: s.total, coins, results: s.results, ...reveal }; }
  save(); return { done: false, results: s.results, ...reveal, next: carView(s) };
}
const carGame = pl => (pl.cg && pl.cg.list.every(id => CAREERS.some(c => c.id === id)) ? pl.cg : null);
const carState = (req, res) => { const u = auth(req, res); if (!u) return {}; const s = carGame(plays(u.id)); if (!s) { res.status(400).json({ error: 'no game' }); return {}; } s.at = Date.now(); return { u, s, p: CAREERS.find(c => c.id === s.list[s.idx]) }; };
const carHome = uid => { const o = db.plays?.[uid], p = o?.date === today() ? o : null; return { n: CAR_LEN, i: p?.cg ? p.cg.idx : 0, on: !!p?.cg, done: !!p && (p.car || 0) >= CAR_PER_DAY && !p.cg, pts: p?.cf?.total ?? null }; };
app.post('/api/career/start', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const pl = plays(u.id), on = carGame(pl), names = req.body.n ? undefined : CAR_NAMES;   // n: the page has the names already
  if (on) return res.json({ ...carView(on), results: on.results, done: on.names || [], left: 0, names });
  if (pl.car >= CAR_PER_DAY) return res.json({ locked: true, last: pl.cf || null });
  pl.car++; db.seenCar ||= {}; const seen = (db.seenCar[u.id] ||= []);
  const list = LEV.career(seen, today()), s = pl.cg = LEV.open({ at: Date.now(), list, idx: 0, wrong: 0, total: 0, results: [], hints: {} }); save();   // which players: levels.js
  res.json({ ...carView(s), left: 0, names });
});
app.post('/api/career/reveal', (req, res) => { const { s, p } = carState(req, res); if (!s) return; if (s.revealed < p.clubs.length) s.revealed++; save(); res.json(carView(s)); });
app.post('/api/career/hint', (req, res) => {
  const { s, p } = carState(req, res); if (!s) return;
  const k = req.body.kind; if (!HINT_COST[k] || (k === 'nat' && !p.nat) || (k === 'pos' && !p.pos)) return res.status(400).json({ error: 'hint' });
  s.hints[k] = true; const v = carView(s); save(); res.json(v);
});
app.post('/api/career/guess', (req, res) => {
  const { u, s, p } = carState(req, res); if (!s) return;
  const typed = String(req.body.answer || '').slice(0, 40), ok = typed && match({ answers: [p.names], people: true }, typed);
  if (ok) { const earned = carPoints(s, p); track(u.id, 'career_right'); return res.json({ correct: true, earned, ...carNext(u, s, earned, p) }); }
  s.wrong++;
  if (s.wrong >= 3 || s.hints.choices) return res.json({ correct: false, failed: true, earned: 0, ...carNext(u, s, 0, p) });   // with 4 choices you get one pick
  save(); res.json({ correct: false, triesLeft: 3 - s.wrong, view: carView(s) });
});
app.post('/api/career/skip', (req, res) => { const { u, s, p } = carState(req, res); if (!s) return; res.json({ correct: false, skipped: true, earned: 0, ...carNext(u, s, 0, p) }); });

const WHO = require('./whoami')({ app, auth, save, db, profile, wallet, who, today, track, addDaily, touchStreak, ended: (uid, d) => INV.ended(uid, 'who', d), ANS, NAMES: CAR_NAMES, BOT: BOT_USERNAME, LIST: require('./whoami.json') });
// The names a player can choose from while typing (career path, Who am I, the grid, tic-tac-toe): the same for everybody, so the phone keeps them.
// base: part of the build (public/app/names.json) · more: the clubs' newest players, from football-data
FILES.list('/names/base.json', () => 1, () => NAMES, 'public, max-age=86400');
FILES.list('/names/more.json', () => GPOOL.version(), () => GPOOL.names(true), 'public, max-age=43200');

// ---------- AI writes the daily content (Claude API) ----------
// When AI_DAILY=true, every evening (AI_HOUR_UTC) Claude writes tomorrow's prompts (7 used for the daily match, 2 are spare in case one fails the checks), 10 trivia questions and 3 Career path players.
// Everything is checked by code, then sent to ADMIN_ID in the bot to Publish / Regenerate / Skip (AI_MODE=approve),
// or published straight away (AI_MODE=auto). Nothing happens without ANTHROPIC_API_KEY.
const AI_KEY = process.env.ANTHROPIC_API_KEY || '', AI_MODEL = process.env.AI_MODEL || 'claude-sonnet-5-5';
const AI_MODE = process.env.AI_MODE === 'auto' ? 'auto' : 'approve', AI_HOUR = Number(process.env.AI_HOUR_UTC ?? 16);
const AI_EFFORT = ['low', 'medium', 'high', 'xhigh', 'max'].includes(process.env.AI_EFFORT) ? process.env.AI_EFFORT : 'high';
const Anthropic = require('@anthropic-ai/sdk');
const ai = new Anthropic({ apiKey: AI_KEY || 'missing', maxRetries: 2,
  ...(process.env.AI_API_URL ? { baseURL: process.env.AI_API_URL.replace(/\/v1\/messages\/?$/, '') } : {}) });
const NATS = ['ALG', 'ARG', 'AUT', 'BEL', 'BRA', 'BUL', 'CIV', 'CMR', 'COL', 'CRO', 'DEN', 'EGY', 'ENG', 'ESP', 'FRA', 'GEO', 'GER', 'GHA', 'HUN', 'ITA', 'JPN', 'KOR', 'MAR', 'MEX', 'NED', 'NGA', 'NOR', 'POL', 'POR', 'SCO', 'SEN', 'SRB', 'SUI', 'SVN', 'SWE', 'TUR', 'UKR', 'URU', 'USA', 'UZB', 'WAL'];
db.ai ||= {}; db.extra ||= { prompts: [], trivia: [], careers: [] };
for (const p of db.extra.prompts) if (!PROMPTS.some(x => x.id === p.id)) PROMPTS.push(p);
// what the AI wrote before the big question update: anything that is also in the files now is left out
const words = q => new Set(norm(q).split(' ').filter(w => w.length > 2)), sameQ = (a, b) => { if (norm(a.o[a.a]) !== norm(b.o[b.a])) return false; const A = words(a.q), B = words(b.q); let n = 0; for (const w of A) if (B.has(w)) n++; return n / Math.max(1, Math.min(A.size, B.size)) >= 0.75; };
for (const q of db.extra.trivia) if (!TRIVIA.some(x => x.q === q.q || sameQ(x, q))) TRIVIA.push(q);
for (const c of db.extra.careers) if (!CAREERS.some(x => x.id === c.id || norm(x.names[0]) === norm(c.names[0]))) CAREERS.push(c);
const tomorrow = () => new Date(Date.now() + 864e5).toISOString().slice(0, 10);
function aiPrompt(date) {
  const have = PROMPTS.map(p => p.q).join('\n- '), haveCar = CAREERS.map(c => c.names[0]).join(', ');
  return `You write content for "Golazo Daily", a football (soccer) trivia game in Telegram. Players are mostly from Uzbekistan and Central Asia but know world football. Today is ${today()}; write the set for ${date}.

Return ONLY one JSON object, no other text. Output compact JSON on one line: no spaces or line breaks between items, no markdown fences:
{"prompts":[9 items],"trivia":[10 items],"careers":[3 items]}

prompts: open-answer prompts where players type ONE answer from a closed list, like "Name a club that won the Europa League (up to 2025)".
Each: {"q": English question, "q_ru": Russian, "q_uz": Uzbek (Latin script), "pack": "normal" or "niche", "answers": [["Canonical name","alias",...], ...]}
- 8 to 30 correct answers, EVERY valid answer must be listed (the game marks anything else wrong), ordered from most obvious to rarest.
- Add common spellings/short names as aliases (e.g. ["Manchester United","Man United","Man Utd"]). Use plain spellings players would type.
- Put a time limit in the question when the list can change ("up to 2025"). Only facts you are certain about; skip anything after mid-2025.
- 6 normal (well-known football) and 3 niche (deep cuts). Mix leagues, eras, World Cups, Champions League, Asian football.
- Do not repeat these existing questions:
- ${have}

trivia: 4-option multiple choice. Each: {"q": English question, "q_ru": Russian, "q_uz": Uzbek (Latin script), "o": [4 different options in English], "o_ru": [the same 4 options in the same order in Russian], "o_uz": [the same in Uzbek], "a": index 0-3 of the correct option}. Keep the names of clubs and players in Latin letters in every language. Mix easy and hard. Only facts you are certain about, nothing after mid-2025.

careers: famous players whose club path is easy to recognise. Each: {"names": ["Full Name","Surname"], "clubs": [senior clubs in order, include loans only if famous], "level": 1 easy to 3 hard, "nat": one of ${NATS.join(',')}, "pos": "GK"|"DEF"|"MID"|"FWD"}. Not any of: ${haveCar}.`;
}
function aiValidate(j) {
  const nq = q => norm(q).slice(0, 60), seen = new Set(PROMPTS.map(p => nq(p.q)));
  const prompts = (Array.isArray(j.prompts) ? j.prompts : []).filter(p => p && typeof p.q === 'string' && p.q.length < 160 && Array.isArray(p.answers) && p.answers.length >= 5
    && p.answers.every(a => Array.isArray(a) && a.length && a.every(x => typeof x === 'string' && x.length < 60)) && !seen.has(nq(p.q)))
    .map(p => ({ q: p.q.trim(), q_ru: String(p.q_ru || '').trim() || undefined, q_uz: String(p.q_uz || '').trim() || undefined, pack: p.pack === 'niche' ? 'niche' : 'normal', answers: p.answers.slice(0, 40) }));
  const trivia = (Array.isArray(j.trivia) ? j.trivia : []).filter(q => q && typeof q.q === 'string' && Array.isArray(q.o) && q.o.length === 4 && new Set(q.o.map(norm)).size === 4 && Number.isInteger(q.a) && q.a >= 0 && q.a < 4 && !TRIVIA.some(x => x.q === q.q))
    .map(q => { const x = { q: q.q.trim(), o: q.o.map(String), a: q.a };
      for (const l of ['ru', 'uz']) { if (typeof q['q_' + l] === 'string' && q['q_' + l].trim()) x['q_' + l] = q['q_' + l].trim(); const o = q['o_' + l]; if (Array.isArray(o) && o.length === 4 && o.every(y => typeof y === 'string' && y) && new Set(o).size === 4) x['o_' + l] = o; }
      return x; });
  const careers = (Array.isArray(j.careers) ? j.careers : []).filter(c => c && Array.isArray(c.names) && c.names.length && Array.isArray(c.clubs) && c.clubs.length >= 3 && !CAREERS.some(x => norm(x.names[0]) === norm(c.names[0])))
    .map(c => ({ names: c.names.map(String), clubs: c.clubs.map(String), level: [1, 2, 3].includes(c.level) ? c.level : 2, nat: NATS.includes(c.nat) ? c.nat : undefined, pos: ['GK', 'DEF', 'MID', 'FWD'].includes(c.pos) ? c.pos : undefined }));
  return { prompts, trivia, careers };
}
let aiBusy = false;
async function aiGenerate(date) {
  if (!AI_KEY || aiBusy) return null;
  aiBusy = true;
  const rec = db.ai[date] = { status: 'working', at: Date.now() };
  try {
    // Sonnet 5.5 thinks before answering and thinking counts toward max_tokens, so give it plenty of room.
    // Streaming is required for a max_tokens this large (avoids HTTP timeouts).
    const body = await ai.beta.messages.stream({
      model: AI_MODEL, max_tokens: 64000,
      output_config: { effort: AI_EFFORT },          // high = more careful fact-checking before writing
      betas: ['server-side-fallback-2026-07-01'], fallbacks: 'default',   // if the model declines, the API retries on a fallback model
      messages: [{ role: 'user', content: aiPrompt(date) }],
    }, { timeout: 15 * 60 * 1000 }).finalMessage();
    if (body.stop_reason === 'max_tokens') throw new Error('reply was cut off (too long, max_tokens) — try again');
    if (body.stop_reason === 'refusal') throw new Error(`the AI declined (${body.stop_details?.category || 'no reason given'}) — try again`);
    const text = (body.content || []).filter(c => c.type === 'text').map(c => c.text).join('');
    const a = text.indexOf('{'), b = text.lastIndexOf('}');
    if (a < 0 || b <= a) throw new Error(`no JSON in reply: ${text.slice(0, 80) || '(empty)'}`);
    let j;
    try { j = JSON.parse(text.slice(a, b + 1)); } catch (e) { throw new Error(`bad JSON from AI: ${e.message}`); }
    const v = aiValidate(j), tag = date.replace(/-/g, '');
    v.prompts.forEach((p, i) => { p.id = `ai-${tag}-${i + 1}`; }); v.careers.forEach((c, i) => { c.id = `ai-${tag}-c${i + 1}`; });
    if (v.prompts.length < 7) throw new Error(`only ${v.prompts.length} usable prompts`);
    Object.assign(rec, { status: 'pending', ...v, model: AI_MODEL });
  } catch (e) {
    const msg = e instanceof Anthropic.APIError ? `API error ${e.status ?? ''}: ${e.error?.error?.message || e.message}` : String(e.message || e);
    Object.assign(rec, { status: 'failed', error: msg.slice(0, 200) });
  }
  aiBusy = false; save();
  if (rec.status === 'pending' && AI_MODE === 'auto') aiPublish(date);
  aiNotify(date);
  return rec;
}
function aiPublish(date) {
  const rec = db.ai[date]; if (!rec || rec.status !== 'pending') return false;
  rec.status = 'approved';
  for (const p of rec.prompts) if (!PROMPTS.some(x => x.id === p.id)) { PROMPTS.push(p); db.extra.prompts.push(p); }
  for (const q of rec.trivia) if (!TRIVIA.some(x => x.q === q.q)) { TRIVIA.push(q); db.extra.trivia.push(q); }
  for (const c of rec.careers) if (!CAREERS.some(x => x.id === c.id)) { CAREERS.push(c); db.extra.careers.push(c); }
  save(); return true;
}
function aiSummary(date) {
  const r = db.ai[date]; if (!r) return `No AI content for ${date}.`;
  if (r.status === 'failed') return `⚠️ AI content for ${date} failed: ${r.error}\nYesterday's normal pool will be used.`;
  const lines = [`🤖 AI content for ${date} (${r.status})`, '', '📝 Daily prompts:'];
  r.prompts.slice(0, 7).forEach((p, i) => lines.push(`${i + 1}. ${p.q} [${p.pack}] (${p.answers.length} answers: ${p.answers.slice(0, 4).map(a => a[0]).join(', ')}…)`));
  lines.push('', '❓ Trivia:'); r.trivia.forEach(q => lines.push(`• ${q.q} → ${q.o[q.a]}`));
  lines.push('', '🧭 Career path:'); r.careers.forEach(c => lines.push(`• ${c.names[0]}: ${c.clubs.join(' → ')}`));
  return lines.join('\n').slice(0, 3900);
}
function aiNotify(date) {
  if (!ADMIN) return;
  const r = db.ai[date], kb = new InlineKeyboard();
  if (r?.status === 'pending') kb.text('✅ Publish', `ai:pub:${date}`).text('🔄 Regenerate', `ai:regen:${date}`).row().text('❌ Skip', `ai:skip:${date}`);
  else kb.text('🔄 Try again', `ai:regen:${date}`);
  bot.api.sendMessage(ADMIN, aiSummary(date), { reply_markup: r?.status === 'approved' ? undefined : kb }).catch(e => console.error('AI notify:', e.message));
}
// The files hold enough for months, so the evening run is off unless AI_DAILY=true. New questions can still be made by hand on the admin page.
const AI_DAILY = process.env.AI_DAILY === 'true';
setInterval(() => { if (AI_KEY && AI_DAILY && new Date().getUTCHours() === AI_HOUR && !db.ai[tomorrow()]) aiGenerate(tomorrow()); }, 10 * 60 * 1000);
app.post('/api/admin/ai', (req, res) => {
  if (!adminOnly(req, res)) return;
  const d = req.body.date || tomorrow();
  if (req.body.act === 'run') { if (!AI_KEY) return res.status(400).json({ error: 'nokey' }); aiGenerate(d); }
  if (req.body.act === 'pub') aiPublish(d);
  if (req.body.act === 'skip' && db.ai[d]) { db.ai[d].status = 'skipped'; save(); }
  const r = db.ai[d];
  res.json({ key: !!AI_KEY, model: AI_MODEL, mode: AI_MODE, daily: AI_DAILY, hour: AI_HOUR, date: d, busy: aiBusy, status: r?.status || 'none', fail: r?.error,
    prompts: (r?.prompts || []).map(p => ({ q: p.q, pack: p.pack, n: p.answers.length, top: p.answers.slice(0, 5).map(a => a[0]) })),
    trivia: (r?.trivia || []).map(q => ({ q: q.q, a: q.o[q.a] })), careers: (r?.careers || []).map(c => ({ name: c.names[0], clubs: c.clubs })),
    published: { prompts: db.extra.prompts.length, trivia: db.extra.trivia.length, careers: db.extra.careers.length } });
});

// ---------- Imposter: 3–6 friends, one imposter, 3 clue rounds, then a vote ----------
const IMP = {}, IMP_MIN = 3, IMP_MAX = 6, IMP_ROUNDS = 3, TURN_MS = 45000, VOTE_MS = 60000, GUESS_MS = 30000;
const IMP_REWARD = { crew: 40, imposter: 100 }, IMP_REWARDED_PER_DAY = 5;
const IMP_CLUBS = ['Real Madrid', 'Barcelona', 'Manchester United', 'Manchester City', 'Liverpool', 'Chelsea', 'Arsenal', 'Tottenham', 'Newcastle United', 'Aston Villa',
  'Bayern Munich', 'Borussia Dortmund', 'Bayer Leverkusen', 'Juventus', 'AC Milan', 'Inter', 'Napoli', 'Roma', 'Paris Saint-Germain', 'Marseille', 'Monaco', 'Lyon',
  'Atlético Madrid', 'Sevilla', 'Valencia', 'Ajax', 'PSV', 'Porto', 'Benfica', 'Sporting CP', 'Celtic', 'Galatasaray', 'Fenerbahçe', 'Boca Juniors', 'River Plate',
  'Flamengo', 'Santos', 'Al-Nassr', 'Inter Miami', 'LA Galaxy', 'Pakhtakor', 'Nasaf', 'Bunyodkor', 'Leicester City', 'Zenit'];
function impSecret() {
  if (crypto.randomInt(10) < 6) {
    const pool = PLAYERS.filter(p => p.cap >= 84), p = pool[crypto.randomInt(pool.length)];   // names most fans know
    return { kind: 'player', text: p.name, names: [...new Set([p.name, p.short, p.name.split(' ').pop()])] };
  }
  const c = IMP_CLUBS[crypto.randomInt(IMP_CLUBS.length)];
  return { kind: 'club', text: c, names: [c] };
}
// Does this clue give the secret away? Whole words of the name, or the name inside a longer word; Russian letters count too.
function impGives(secret, text) {
  const cut = s => ANS.latin(String(s)).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean), W = cut(text), all = W.join('');
  const own = [...new Set(secret.names.flatMap(cut))].filter(w => w.length >= 3 && !['van', 'von', 'der', 'den', 'dos', 'del', 'jr', 'junior'].includes(w));
  if (own.some(n => W.includes(n) || (n.length >= 5 && all.includes(n)))) return true;
  const q = { answers: [secret.names], people: secret.kind === 'player' }; if (secret.names.map(n => norm(n)).some(n => n.length >= 3 && n === all)) return true;
  return ANS.isCyr(text) && [text, ...String(text).split(/[^\p{L}]+/u).filter(w => w.length >= 4)].some(w => ANS.find(q, w).length > 0);
}
function impPay(id, asImposter) {   // coins for a win, a few times a day; the same count in the app and in groups
  const pr = profile(id); pr.impDay = pr.impDay?.date === today() ? pr.impDay : { date: today(), n: 0 };
  if (pr.impDay.n >= IMP_REWARDED_PER_DAY) return 0;
  pr.impDay.n++; const c = asImposter ? IMP_REWARD.imposter : IMP_REWARD.crew; wallet(id).coins += c; return c;
}
const impRude = s => ROOM.engine.clean(s) !== s;
const impCode = () => { let c; do { c = Array.from({ length: 4 }, () => CODE_ABC[crypto.randomInt(CODE_ABC.length)]).join(''); } while (IMP[c]); return c; };
const impLink = (code, uid) => INV.signed(`https://t.me/${BOT_USERNAME}?start=imp_${code}`, uid);
const { wake: impWake, news: impNews } = require('./wait'), impBump = r => { r.v++; r.at = Date.now(); impWake(r); };
function impClear(r) { clearTimeout(r.timer); r.timer = null; }
function impSchedule(r, ms, fn) { impClear(r); r.deadline = Date.now() + ms; r.timer = setTimeout(() => { r.timer = null; fn(); }, ms); }
function impNextTurn(r) {
  r.turn++;
  if (r.turn >= r.order.length) { r.turn = 0; r.round++; }
  if (r.round > IMP_ROUNDS) return impStartVote(r);
  const away = r.clues.filter(c => c.id === r.order[r.turn]).at(-1)?.skipped;   // missed his last turn: the others do not wait the full time again
  impSchedule(r, away ? 15000 : TURN_MS, () => { r.clues.push({ id: r.order[r.turn], round: r.round, text: '', skipped: true }); impNextTurn(r); });
  impBump(r);
}
function impStartVote(r) { r.state = 'vote'; r.votes = {}; impSchedule(r, VOTE_MS, () => impTally(r)); impBump(r); }
function impTally(r) {
  impClear(r);
  const count = {}; for (const t of Object.values(r.votes)) count[t] = (count[t] || 0) + 1;
  const top = Object.entries(count).sort((a, b) => b[1] - a[1]);
  const caught = top.length && (top.length === 1 || top[0][1] > top[1][1]) && String(top[0][0]) === String(r.imposter);
  r.count = count;
  if (caught) { r.state = 'guess'; impSchedule(r, GUESS_MS, () => impEnd(r, 'crew', 'caught')); impBump(r); }
  else impEnd(r, 'imposter', top.length > 1 && top[0][1] === top[1][1] ? 'tie' : 'escaped');
}
function impEnd(r, winner, why) {
  impClear(r); r.state = 'end'; r.winner = winner; r.why = why; r.deadline = 0; r.coins = {};
  if (winner) for (const p of r.players) {
    const won = winner === 'imposter' ? String(p.id) === String(r.imposter) : String(p.id) !== String(r.imposter);
    if (!won) continue;
    const c = impPay(p.id, winner === 'imposter'); if (c) r.coins[p.id] = c;
  }
  if (winner) for (const p of r.players) INV.played(p.id, true);
  save(); impBump(r);
}
const impRoom = (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) { res.status(401).json({ error: 'auth' }); return {}; }
  const r = IMP[String(req.body.code || '').toUpperCase()];
  if (!r) { res.status(404).json({ error: 'room' }); return {}; }
  return { u, r, me: r.players.find(p => String(p.id) === String(u.id)) };
};
function impView(r, uid) {
  const imp = String(uid) === String(r.imposter), playing = r.state !== 'lobby'; { const p = r.players.find(x => String(x.id) === String(uid)); if (p) p.got = r.v; }
  return {
    code: r.code, link: impLink(r.code, uid), v: r.v, now: Date.now(), state: r.state, host: String(r.host) === String(uid),
    players: r.players.map(p => ({ id: String(p.id), name: p.name, pm: p.pm, host: String(p.id) === String(r.host), me: String(p.id) === String(uid), voted: r.state === 'vote' ? !!r.votes[p.id] : undefined })),
    min: IMP_MIN, max: IMP_MAX, rounds: IMP_ROUNDS, round: r.round, turn: playing && r.state === 'clues' ? String(r.order[r.turn]) : null, deadline: r.deadline,
    role: !playing ? null : imp ? { imposter: true, kind: r.secret.kind } : { imposter: false, kind: r.secret.kind, secret: r.secret.text },
    clues: (r.clues || []).map(c => ({ id: String(c.id), name: r.players.find(p => String(p.id) === String(c.id))?.name || '—', round: c.round, text: c.text, skipped: !!c.skipped })),
    myVote: r.votes?.[uid] ? String(r.votes[uid]) : null,
    reveal: r.state === 'guess' ? { imposter: String(r.imposter), name: r.players.find(p => String(p.id) === String(r.imposter))?.name } : null,
    result: r.state === 'end' ? { winner: r.winner, why: r.why, imposter: String(r.imposter), impName: r.players.find(p => String(p.id) === String(r.imposter))?.name || '—', secret: r.secret?.text, kind: r.secret?.kind, guess: r.guess || null, count: r.count || {}, coins: r.coins?.[uid] || 0 } : null,
  };
}
app.post('/api/imp/create', (req, res) => {
  const u = userFrom(req.body.initData);
  if (!u) return res.status(401).json({ error: 'auth' });
  const code = impCode(); if (req.body.m) STATS.count('wgo');   // m: from the message about the game of the week
  IMP[code] = { code, host: u.id, players: [{ id: u.id, name: String(u.first_name || 'Player').slice(0, 20), ...who(u.id) }], state: 'lobby', v: 1, at: Date.now() };
  res.json(impView(IMP[code], u.id));
});
app.post('/api/imp/join', (req, res) => {
  const { u, r, me } = impRoom(req, res); if (!u) return;
  if (!me) {
    if (r.state !== 'lobby') return res.status(409).json({ error: 'started' });
    if (r.players.length >= IMP_MAX) return res.status(409).json({ error: 'full' });
    r.players.push({ id: u.id, name: String(u.first_name || 'Player').slice(0, 20), ...who(u.id) }); impBump(r);
  }
  res.json(impView(r, u.id));
});
app.post('/api/imp/state', async (req, res) => {
  const { u, r, me } = impRoom(req, res); if (!u) return;
  if (!me) return res.status(403).json({ error: 'notin' });
  let same = Number(req.body.v) === r.v;
  if (same && req.body.w) { await impNews(r, res); if (res.destroyed) return; if (IMP[r.code] !== r || !r.players.includes(me)) return res.status(404).json({ error: 'room' }); same = Number(req.body.v) === r.v || me.got === r.v; }   // see wait.js
  res.json(same ? { same: true, v: r.v, now: Date.now() } : impView(r, u.id));
});
app.post('/api/imp/start', (req, res) => {
  const { u, r } = impRoom(req, res); if (!u) return;
  if (String(r.host) !== String(u.id)) return res.status(403).json({ error: 'host' });
  if (r.state !== 'lobby' || r.players.length < IMP_MIN) return res.status(400).json({ error: 'players' });
  r.seen = (r.seen || []).slice(-15); for (let i = 0; i < 20; i++) { r.secret = impSecret(); if (!r.seen.includes(r.secret.text)) break; } r.seen.push(r.secret.text); r.imposter = r.players[crypto.randomInt(r.players.length)].id;
  r.order = r.players.map(p => p.id).sort(() => Math.random() - 0.5);
  r.state = 'clues'; r.round = 1; r.turn = -1; r.clues = []; r.votes = {}; r.count = null; r.guess = null; r.winner = null;
  impNextTurn(r); res.json(impView(r, u.id));
});
app.post('/api/imp/clue', (req, res) => {
  const { u, r } = impRoom(req, res); if (!u) return;
  if (r.state !== 'clues' || String(r.order[r.turn]) !== String(u.id)) return res.status(409).json({ error: 'turn' });
  const text = String(req.body.text || '').trim().replace(/\s+/g, ' ').slice(0, 40);
  if (text.length < 2) return res.status(400).json({ error: 'short' });
  if (impRude(text)) return res.status(400).json({ error: 'bad' });
  // never told to the imposter: a refused name would tell him the secret
  if (String(u.id) !== String(r.imposter) && impGives(r.secret, text)) return res.status(400).json({ error: 'giveaway' });
  r.clues.push({ id: u.id, round: r.round, text }); impNextTurn(r);
  res.json(impView(r, u.id));
});
app.post('/api/imp/vote', (req, res) => {
  const { u, r } = impRoom(req, res); if (!u) return;
  const target = r.players.find(p => String(p.id) === String(req.body.target));
  if (r.state !== 'vote' || !target || String(target.id) === String(u.id)) return res.status(400).json({ error: 'vote' });
  r.votes[u.id] = target.id; impBump(r);
  if (r.players.every(p => r.votes[p.id])) impTally(r);
  res.json(impView(r, u.id));
});
app.post('/api/imp/guess', (req, res) => {
  const { u, r } = impRoom(req, res); if (!u) return;
  if (r.state !== 'guess' || String(u.id) !== String(r.imposter)) return res.status(409).json({ error: 'guess' });
  r.guess = ROOM.engine.clean(String(req.body.text || '').trim().slice(0, 40));
  const ok = !!match({ answers: [r.secret.names], people: r.secret.kind === 'player' }, r.guess);
  impEnd(r, ok ? 'imposter' : 'crew', ok ? 'stole' : 'caught');
  res.json(impView(r, u.id));
});
app.post('/api/imp/again', (req, res) => {
  const { u, r } = impRoom(req, res); if (!u) return;
  if (String(r.host) !== String(u.id) || r.state !== 'end') return res.status(400).json({ error: 'host' });
  r.state = 'lobby'; r.clues = []; r.votes = {}; r.secret = null; r.imposter = null; r.deadline = 0; impBump(r);
  res.json(impView(r, u.id));
});
app.post('/api/imp/leave', (req, res) => {
  const { u, r, me } = impRoom(req, res); if (!u) return;
  if (me) {
    r.players = r.players.filter(p => p !== me);
    if (!r.players.length) { impClear(r); delete IMP[r.code]; return res.json({ ok: true }); }
    if (String(r.host) === String(u.id)) r.host = r.players[0].id;
    if (r.state !== 'lobby' && r.state !== 'end') {
      if (String(r.imposter) === String(u.id) || r.players.length < IMP_MIN) impEnd(r, null, String(r.imposter) === String(u.id) ? 'impleft' : 'few');
      else {
        const i = r.order.indexOf(me.id), wasTurn = r.state === 'clues' && i === r.turn;
        r.order.splice(i, 1); if (i < r.turn) r.turn--;
        delete r.votes[me.id];
        if (wasTurn) { r.turn--; impNextTurn(r); } else if (r.state === 'vote' && r.players.every(p => r.votes[p.id])) impTally(r); else impBump(r);
      }
    } else impBump(r);
  }
  res.json({ ok: true });
});
setInterval(() => { const cut = Date.now() - 30 * 60 * 1000; for (const [c, r] of Object.entries(IMP)) if (r.at < cut) { impClear(r); delete IMP[c]; } }, 60 * 1000);

// ---------- Last one standing and Football tic-tac-toe ----------
const ROOM = require('./rooms')({ count: k => STATS.count(k), app, auth, save, wallet, profile, who, bot: BOT_USERNAME, GPOOL, ANS, PROMPTS, CLUB_NAMES, GRID_NATS, gridFits, gridAnswers, norm, BLOCK, CODE_ABC, today, PLAYERS,
  prem: id => PREM.on(id), played: id => INV.played(id, true), PEND: { ratingOf, keeperOf, shotXY, aimOk, track, albumGift: id => albumGift(id), lastResult, seedOf, areFriends,
    lookOf: id => { const t = db.teams[id], p = db.profile[id]; return { id: String(id), name: p?.name || 'Player', ...who(id), color: t?.color ?? 2, look: PREM.look(id), ...designOf(t) }; },
    call: (from, to, r) => penTell(to, { en: `⚽ ${from.first_name || 'A friend'} is waiting for you in a live penalty duel! Play now: one shoots, the other saves.`, ru: `⚽ ${from.first_name || 'Друг'} ждёт тебя на дуэль пенальти вживую! Играйте прямо сейчас: один бьёт, другой отбивает.`, uz: `⚽ ${from.first_name || 'Do‘stingiz'} sizni jonli penalti duelida kutyapti! Hozir o‘ynang: biri zarba beradi, ikkinchisi qaytaradi.` }, r),
    nudge: (to, from, r) => penTell(to, { en: `⚽ ${from.first_name || 'Your friend'} is in the room. Come back and play your penalty duel!`, ru: `⚽ ${from.first_name || 'Друг'} уже в комнате. Возвращайся на дуэль пенальти!`, uz: `⚽ ${from.first_name || 'Do‘stingiz'} xonada. Qaytib keling, penalti dueli boshlansin!` }, r) } });
// A friend is waiting right now, so this message does not wait for the one a day. At most 6 a day, only if the player allows messages from friends, and silent at night
function penTell(uid, m, r) {
  const p = db.profile[uid]; if (!p?.chat || p.noRemind || p.banned || p.off?.fr) return 'off';
  const c = (p.penCalls = p.penCalls?.d === today() ? p.penCalls : { d: today(), n: 0 }); if (c.n >= 6) return 'many'; c.n++; save();
  const h = (new Date().getUTCHours() + 5) % 24;
  bot.api.sendMessage(uid, m[p.lang] || m.en, { disable_notification: h >= 23 || h < 8, reply_markup: { inline_keyboard: [[{ text: { en: '⚽ Play now', ru: '⚽ Играть', uz: '⚽ O‘ynash' }[p.lang] || '⚽ Play now', web_app: { url: `${WEBAPP_URL}?room=${r.code}` } }]] } }).catch(() => {});
  return 'sent';
}

const STARTED = new Date().toISOString().replace('T', ' ').slice(0, 16) + ' UTC';
Object.assign(app.listen(PORT, () => { console.log(`Game running at http://localhost:${PORT}`); console.log(`Admin ID: ${ADMIN || '(not set, add ADMIN_ID to .env)'}`); }), { keepAliveTimeout: 120e3, headersTimeout: 121e3 })   // Render keeps its connections to us open: we must not be the first to close one
  .on('error', e => { console.error(e.code === 'EADDRINUSE' ? `\n❌ Port ${PORT} is already used by another copy of the game. Stop it first (run: lsof -ti tcp:${PORT} | xargs kill), then npm start again.\n` : e.message); process.exit(1); });

// ---------- Bot ----------
const bot = new Bot(BOT_TOKEN);
PREM = require('./premium')({ app, bot, db, store, auth, profile, wallet, sayTo, keepNow: () => keepNow(), onPaid: (p, n) => ADS.paid(p, n), DEV: DEV_MODE === 'true' });
HOL = require('./holiday')({ db, save, today, PREM, count: k => STATS.count(k) });
INV = require('./invites')({ app, auth, db, save, profile, wallet, tell, today, who, track, WEBAPP_URL, PREM, secret: BOT_TOKEN, count: k => STATS.count(k),
  send: (uid, text, o) => NOTIFY.one(() => bot.api.sendMessage(uid, text, o), true).catch(() => {}),
  owner: m => { const i = m.indexOf('_'), c = m.slice(i + 1); return { rm: () => ROOM.ROOMS[c.toUpperCase()]?.host, imp: () => IMP[c.toUpperCase()]?.host, clan: () => db.clans[c.toUpperCase()]?.owner, league: () => db.leagues[c.toUpperCase()]?.owner, fl: () => FAN.leagueOwner(c), battle: () => db.challenges[c]?.from }[m.slice(0, i)]?.(); },   // an invite that doesn't say who sent it
  score: (uid, g) => { const d = today(); return (g === 'daily' && Object.keys(db.scores[d]?.[uid]?.answered || {}).length < 7) || (g === 'grid' && !gridDay(d).users[uid]?.done) ? null : shareInput(uid, g)?.d || null; } });   // today's finished game
require('./past')({ app, auth, save, db, store, PREM, profile, today, FIRST: '2026-12-17', BOT: BOT_USERNAME, D: { LEV, PROMPTS, qOf, match, rateOf, ANS, matchPts, WHO, CAREERS, CAR_LEN, HINT_COST, carPoints, carView, TRIVIA, TRIVIA_LEN, TRIVIA_MS, triviaQ,
  wordleOf, wordleScore, WORDLE_TRIES, deaccent, rarityOf, makeGrid, gridFits, gridAnswers, gridHint, GRID_GUESSES, GRID_HINTS, GPOOL, CLUB_NAMES, gridNo: d => dayNo(d) - WORDLE_START + 1 } });
// The first message after /start: a picture and what the game has, in the player's Telegram language
const WTXT = {
  en: { cap: '⚽ <b>Welcome to Golazo Daily, {name}!</b>\n\nYour football game right here in Telegram:\n\n🧠 <b>Daily match</b>: 7 football questions. The rarer your answer, the better the goal\n🎯 <b>3D penalties</b>, free kicks and goalkeeper mode\n🌟 <b>Golazo Fantasy</b>: pick real Champions League players and win your league\n📊 <b>Live tables</b>: Champions League and the top 5 leagues\n🃏 Open packs, build your club and battle your friends\n\n🔥 Play every day to grow your <b>streak</b>. I’ll remind you before it runs out.\n\nTap <b>Play</b> to start. It takes 2 minutes.', play: '▶ Play now', fan: '🌟 Fantasy', tbl: '📊 Tables', back: '⚽ Welcome back, {name}! Today’s match is waiting.' },
  ru: { cap: '⚽ <b>Добро пожаловать в Golazo Daily, {name}!</b>\n\nФутбольная игра прямо в Telegram:\n\n🧠 <b>Матч дня</b>: 7 футбольных вопросов. Чем реже ответ, тем красивее гол\n🎯 <b>3D-пенальти</b>, штрафные и режим вратаря\n🌟 <b>Golazo Fantasy</b>: собери настоящих игроков Лиги чемпионов и выиграй свою лигу\n📊 <b>Таблицы</b>: Лига чемпионов и топ-5 лиг\n🃏 Открывай паки, собирай клуб и сражайся с друзьями\n\n🔥 Играй каждый день, чтобы росла твоя <b>серия</b>. Я напомню, пока она не сгорела.\n\nЖми <b>Играть</b>, это займёт 2 минуты.', play: '▶ Играть', fan: '🌟 Фэнтези', tbl: '📊 Таблицы', back: '⚽ С возвращением, {name}! Матч дня ждёт тебя.' },
  uz: { cap: '⚽ <b>Golazo Daily’ga xush kelibsiz, {name}!</b>\n\nTelegram ichidagi futbol o‘yini:\n\n🧠 <b>Kun o‘yini</b>: 7 ta futbol savoli. Javob qanchalik noyob bo‘lsa, gol shunchalik chiroyli\n🎯 <b>3D penaltilar</b>, jarima zarbalari va darvozabon rejimi\n🌟 <b>Golazo Fantasy</b>: Chempionlar ligasining haqiqiy futbolchilarini tanlang va ligangizni yuting\n📊 <b>Jadvallar</b>: Chempionlar ligasi va top-5 liga\n🃏 Paketlarni oching, klub tuzing va do‘stlaringiz bilan bellashing\n\n🔥 <b>Seriyangiz</b> o‘sishi uchun har kuni o‘ynang. U tugashidan oldin eslatib qo‘yaman.\n\nBoshlash uchun <b>O‘ynash</b>ni bosing. Bor-yo‘g‘i 2 daqiqa.', play: '▶ O‘ynash', fan: '🌟 Fantasy', tbl: '📊 Jadvallar', back: '⚽ Qaytganingiz bilan, {name}! Bugungi o‘yin sizni kutmoqda.' },
};
const tgLang = code => (/^ru|^be|^uk|^kk|^ky/.test(code || '') ? 'ru' : /^uz/.test(code || '') ? 'uz' : 'en');
const htmlEsc = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
async function sendWelcome(ctx, p, first) {
  const lang = ['en', 'ru', 'uz'].includes(p.lang) ? p.lang : 'en', W = WTXT[lang], name = htmlEsc(p.name || 'Player');
  const kb = new InlineKeyboard().webApp(W.play, WEBAPP_URL).row().webApp(W.fan, `${WEBAPP_URL}?fantasy=1`).webApp(W.tbl, `${WEBAPP_URL}?tables=1`);
  if (!first) return ctx.reply(W.back.replace('{name}', p.name || 'Player'), { reply_markup: kb });
  const file = path.join(__dirname, 'assets', `welcome-${lang}.jpg`), more = { caption: W.cap.replace('{name}', name), parse_mode: 'HTML', reply_markup: kb };
  try {   // Telegram keeps the picture after the first time, so for everybody else it is sent by its number (100 KB less for each new player)
    const had = db.wpic?.[lang], v = fs.statSync(file).size; if (had?.v === v) try { return await ctx.replyWithPhoto(had.id, more); } catch (e) { if (e.error_code !== 400) throw e; }
    const r = await ctx.replyWithPhoto(new InputFile(file), more), id = r.photo?.at(-1)?.file_id; if (id) { (db.wpic ||= {})[lang] = { v, id }; save(); } return r;
  }
  catch (e) { console.log('Welcome picture:', e.message); return ctx.reply(W.cap.replace('{name}', name), { parse_mode: 'HTML', reply_markup: kb }); }
}
const GROUP = require('./groupgame')({ bot, db, save, profile, ROOM, ANS, tgLang, username: BOT_USERNAME, today, TRIVIA: require('./trivia.json'), wallet, count: (k, n) => STATS.count(k, n), IMPO: { secret: impSecret, gives: impGives, pay: impPay, guess: (s, t) => !!match({ answers: [s.names], people: s.kind === 'player' }, t) } });   // games inside Telegram groups; must stay above every other bot handler
bot.command('start', ctx => {
  const uid = ctx.from.id, isNew = !db.profile[uid] || !!db.profile[uid].grp, p = profile(uid); let m = String(ctx.match || '');   // grp: known only from a game in a group so far
  delete p.grp;
  p.name = String(ctx.from.first_name || p.name || 'Player').slice(0, 32); p.chat = true; MOVED?.came(p);
  if (isNew) p.lang = tgLang(ctx.from.language_code);
  if (/^ad_/i.test(m)) ADS.start(m, p, isNew);   // from an advert in a channel
  const real = /^(?:pl_(\d{1,9})|vs_(\d{1,9})_(\d{1,9}))_(\w{1,20})$/.exec(m), beat = m.startsWith('bm_') ? m.slice(3) : '', [m2, from] = INV.split(m);   // real: the link under a shared picture of one or two real players
  const rid = real ? real[4] : m.startsWith('ref_') ? m.slice(4) : beat ? beat.split('-')[3] || '' : from, came = isNew && INV.brought(uid, rid);   // whose link it is. Every link counts as an invite; he is rewarded when this friend has played (invites.js)
  if ((real || beat || m.startsWith('ref_') || came) && rid !== String(uid) && db.profile[rid] && !areFriends(uid, rid) && makeFriends(uid, rid)) {
    if (real || m.startsWith('ref_')) ctx.reply(say(p.lang, 'friends_now', { n: db.profile[rid].name || say(p.lang, 'friend') })).catch(() => {});
    tell(rid, 'fr', sayTo(rid, 'friend_link', { n: p.name }));
  }
  m = m2;
  save();
  if (real) { return ctx.reply(say(p.lang, real[1] ? 'pl_open' : 'vs_open'), { reply_markup: new InlineKeyboard().webApp(say(p.lang, real[1] ? 'b_pl' : 'b_vs'), `${WEBAPP_URL}?${real[1] ? `pl=${real[1]}` : `vs=${real[2]}-${real[3]}`}`) }); }
  if (beat) { const i = INV.open(uid, beat); if (i) return ctx.reply(i.text, { reply_markup: new InlineKeyboard().webApp(i.btn, WEBAPP_URL + i.q) }); }
  if (m.startsWith('imp_')) return ctx.reply(say(p.lang, 'imp'), { reply_markup: new InlineKeyboard().webApp(say(p.lang, 'b_room'), `${WEBAPP_URL}?imp=${m.slice(4)}`) });
  if (m.startsWith('rm_')) { const i = ROOM.invite(m.slice(3), p.lang); return ctx.reply(i.text, { reply_markup: new InlineKeyboard().webApp(i.btn, WEBAPP_URL + i.q) }); }
  if (m.startsWith('clan_')) {
    const r = joinClan(uid, m.slice(5));
    if (r.c) return ctx.reply(say(p.lang, 'clan_in', { n: r.c.name }), { reply_markup: new InlineKeyboard().webApp(say(p.lang, 'b_clan'), `${WEBAPP_URL}?clan=${r.c.code}`) });
    if (r.error === 'already') return ctx.reply(say(p.lang, 'clan_already'), { reply_markup: new InlineKeyboard().webApp(say(p.lang, 'b_open'), `${WEBAPP_URL}?clan=${m.slice(5)}`) });
    return ctx.reply(say(p.lang, r.error === 'full' ? 'clan_full' : 'clan_bad'), { reply_markup: new InlineKeyboard().webApp(say(p.lang, 'b_play'), WEBAPP_URL) });
  }
  if (m.startsWith('fl_')) {   // a Golazo Fantasy league invite
    const r = FAN.joinLeague(uid, m.slice(3)), L = FAN.TXT[p.lang] || FAN.TXT.en;
    if (r.L) return ctx.reply(L.join.replace('{n}', r.L.name), { reply_markup: new InlineKeyboard().webApp(L.btn, `${WEBAPP_URL}?fl=${r.L.code}`) });
    return ctx.reply(L.bad, { reply_markup: new InlineKeyboard().webApp(L.btn, `${WEBAPP_URL}?fantasy=1`) });
  }
  if (m.startsWith('league_')) {
    const r = joinLeague(uid, m.slice(7));
    if (r.lg) return ctx.reply(say(p.lang, 'lg_in', { n: r.lg.name }), { reply_markup: new InlineKeyboard().webApp(say(p.lang, 'b_league'), `${WEBAPP_URL}?league=${r.lg.code}`) });
    return ctx.reply(say(p.lang, 'lg_bad'), { reply_markup: new InlineKeyboard().webApp(say(p.lang, 'b_play'), WEBAPP_URL) });
  }
  if (m.startsWith('battle_') && db.challenges[m.slice(7)])
    return ctx.reply(say(p.lang, 'battle_inv'), { reply_markup: new InlineKeyboard().webApp(say(p.lang, 'b_battle'), `${WEBAPP_URL}?battle=${m.slice(7)}`) });
  const first = !p.welcomed; p.welcomed = true; save();
  return sendWelcome(ctx, p, first);
});

// ---------- Daily reminders from the bot ----------
// Once a day at REMIND_HOUR_UTC (default 9 = 14:00 in Tashkent): one message with everything (notify.js).
const REMIND_HOUR = Number(process.env.REMIND_HOUR_UTC ?? 9);
NOTIFY = require('./notify')({ bot, db, store, save, profile, InlineKeyboard, WEBAPP_URL, today, streakNow, tgLang, share, weekInput: (uid, last) => shareInput(uid, 'week', last), HOUR: REMIND_HOUR,
  valid: (uid, x) => {   // still worth telling? (a request that was answered in the meantime is not)
    const [k, id] = String(x.key || '').split(':'), p = db.profile[uid] || {};
    if (k === 'ask') return (p.freq || []).some(r => String(r.id) === id);
    if (k === 'swap') return (p.swapIn || []).some(o => String(o.from) === id);
    if (k === 'duel') { const d = db.duels[id]; return !!d && (d.step >= 4 || d.status || String(duelWho(d, d.step)) === String(uid)); }
    return true;
  } });
WATCH = require('./watch')({ bot, app, db, store, save, ADMIN, isAdminId: id => isAdminId(id), extra: () => [
  ...FILES.state(),
  ...(process.env.FOOTBALL_DATA_KEY && db.pred?.fetched ? [{ key: 'foot', bad: Date.now() - db.pred.fetched > 3 * 3600e3, text: 'No new football results for more than 3 hours. football-data.org may be down, or the key stopped working.', fine: 'Football results arrive again.', line: `Football results: ${Math.round((Date.now() - db.pred.fetched) / 60e3)} min ago` }] : [])] });
NOTIFY.EXTRA.game = require('./weekgame')({ today, WEBAPP_URL }).line; NOTIFY.EXTRA.gift = p => HOL.line(p); NOTIFY.EXTRA.given = id => HOL.give(id);
NY = require('./newyear')({ bot, db, store, save, NOTIFY, HOL, InlineKeyboard, WEBAPP_URL, isAdminId, count: k => STATS.count(k) });
NOTIFY.EXTRA.done = r => { if (r.failed > 20 && r.failed > r.of * .05) WATCH.alert('daily', `Daily messages: ${r.failed} of ${r.of} could not be sent.`); };
STATS.command(bot); ADS.command(bot, isAdminId);
bot.command('whoami', ctx => ctx.reply(`Your Telegram ID: ${ctx.from.id}\nAdmin ID this server loaded: ${!ADMIN ? '(none, ADMIN_ID is empty)' : isAdminId(ctx.from.id) ? ADMIN : 'set, ends in …' + ADMIN.slice(-2)}\nYou are admin here: ${isAdminId(ctx.from.id) ? 'YES ✅' : 'NO ❌'}\nServer started: ${STARTED}`));
bot.command('remindnow', async ctx => {   // admin only: see today's message as you would get it (nobody else gets anything)
  if (!isAdminId(ctx.from.id)) return;
  const m = NOTIFY.compose(String(ctx.from.id), profile(ctx.from.id)); return m ? NOTIFY.send(ctx.from.id, m) : ctx.reply('Nothing for you today: you have played, and there is no news. Players in the same situation get no message.');
});

// ---------- Terms, privacy, payment support, deleting your data ----------
const SITE = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL || WEBAPP_URL;
const SUPPORT = process.env.SUPPORT_CONTACT || '';
const ctxLang = ctx => db.profile[ctx.from.id]?.lang || tgLang(ctx.from.language_code);
bot.command('terms', ctx => ctx.reply(say(ctxLang(ctx), 'terms', { u: `${SITE}/terms.html` })));
bot.command('privacy', ctx => ctx.reply(say(ctxLang(ctx), 'privacy', { u: `${SITE}/privacy.html` })));
// Support: the player's next message (or /support TEXT) goes to the admin; the admin answers with Telegram's Reply on that message.
async function toSupport(ctx, text) {
  const id = String(ctx.from.id), l = ctxLang(ctx), p = profile(id), d = p.supDay?.date === today() ? p.supDay : (p.supDay = { date: today(), n: 0 });
  delete p.sup; if (d.n >= 10) { save(); return ctx.reply(say(l, 'support_many')); }
  d.n++; save();
  try {
    if (!ADMIN) throw new Error('ADMIN_ID is not set');
    await bot.api.sendMessage(ADMIN, `🆘 Support · ${ctx.from.first_name || 'Player'}${ctx.from.username ? ` (@${ctx.from.username})` : ''}\nID ${id} · ${l}\n\n${text || '(picture or file below)'}\n\n↩️ Reply to this message to answer.`);
    if (!text || ctx.message.photo || ctx.message.document) await bot.api.forwardMessage(ADMIN, ctx.chat.id, ctx.message.message_id);
    return ctx.reply(say(l, 'support_ok'));
  } catch (e) { console.error('Support message:', e.message); return ctx.reply(say(l, 'support', { c: SUPPORT ? say(l, 'support_or', { c: SUPPORT }) : '' })); }
}
bot.command(['support', 'paysupport'], ctx => {
  const l = ctxLang(ctx), text = String(ctx.match || '').trim(); if (text) return toSupport(ctx, text.slice(0, 2000));
  profile(ctx.from.id).sup = Date.now(); save();
  return ctx.reply(say(l, 'support', { c: SUPPORT ? say(l, 'support_or', { c: SUPPORT }) : '' }));
});
bot.command('deleteme', ctx => {
  const id = String(ctx.from.id);
  if (String(ctx.match || '').trim().toLowerCase() !== 'confirm') return ctx.reply(say(ctxLang(ctx), 'delete_ask'));
  const lang = ctxLang(ctx);
  delete db.teams[id]; delete db.wallet[id]; PREM.drop(id); delete db.past[id]; delete db.free[id]; delete db.seen[id];
  delete db.plays[id]; delete db.trivia?.[id]; delete db.seenCar?.[id]; delete db.draft?.[id];
  if (db.pred?.picks) delete db.pred.picks[id];
  if (db.keepy?.best) delete db.keepy.best[id]; cupQuit(id);
  for (const day of Object.values(db.wordle || {})) delete day[id];
  for (const g of Object.values(db.grid || {})) if (g.users) delete g.users[id];
  for (const day of Object.values(db.scores)) delete day[id];
  store.purgeUser(id);
  for (const lg of Object.values(db.leagues)) lg.members = lg.members.filter(m => String(m) !== id);
  for (const [c, lg] of Object.entries(db.leagues)) if (!lg.members.length) delete db.leagues[c];
  GROUP.purge(id);
  delete db.profile[id]; save();
  ctx.reply(say(lang, 'deleted'));
});
// AI content buttons for the admin
bot.callbackQuery(/^ai:(pub|regen|skip):(\d{4}-\d{2}-\d{2})$/, async ctx => {
  if (!isAdminId(ctx.from.id)) return ctx.answerCallbackQuery({ text: 'Admin only' });
  const [, act, date] = ctx.match;
  if (act === 'pub') { const ok = aiPublish(date); await ctx.answerCallbackQuery({ text: ok ? 'Published ✅' : 'Nothing to publish' }); return ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => {}); }
  if (act === 'skip') { if (db.ai[date]) { db.ai[date].status = 'skipped'; save(); } await ctx.answerCallbackQuery({ text: 'Skipped. The normal pool will be used.' }); return ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => {}); }
  await ctx.answerCallbackQuery({ text: 'Writing a new set… this can take a few minutes' }); ctx.editMessageReplyMarkup({ reply_markup: undefined }).catch(() => {});
  aiGenerate(date);
});
bot.command('squads', async ctx => {   // admin: refresh the squads used by Football Grid and tic-tac-toe now
  if (!isAdminId(ctx.from.id)) return; if (!MYT.fd) return ctx.reply('Add FOOTBALL_DATA_KEY first.');
  await ctx.reply('Reading the squads of 15 clubs. This takes about 2 minutes.');
  GPOOL.sync(MYT.fd).then(n => ctx.reply(n === undefined ? 'Already running.' : `✅ ${n} of 15 clubs read. ${GPOOL.all().length} players in Football Grid and tic-tac-toe.`)).catch(() => {});
});
bot.command('aitomorrow', ctx => { if (!isAdminId(ctx.from.id)) return ctx.reply(`This command is only for the admin. Your Telegram ID is ${ctx.from.id}. Put it in .env as ADMIN_ID=${ctx.from.id} and restart the server.`); if (!AI_KEY) return ctx.reply('Add ANTHROPIC_API_KEY to your settings first.'); ctx.reply('Writing tomorrow’s content… this can take a few minutes.'); aiGenerate(tomorrow()); });
const onCheckout = ctx => (/^prem:/.test(ctx.preCheckoutQuery.invoice_payload) && PREM.refuse(ctx.from.id) ? ctx.answerPreCheckoutQuery(false, sayTo(ctx.from.id, 'pm_has')) : ctx.answerPreCheckoutQuery(true)); bot.on('pre_checkout_query', onCheckout);
const onPay = ctx => {
  const pay = ctx.message.successful_payment;
  const [kind, pack, uid] = pay.invoice_payload.split(':');
  if (kind === 'prem') { const t = String(ctx.from.id) === uid && PREM.paid(uid, pay); return t ? ctx.reply(t) : undefined; }
  if (kind !== 'gem' || String(ctx.from.id) !== uid || !GEM_PACKS[pack]) return;
  if (db.payments.some(x => x.charge === pay.telegram_payment_charge_id)) return; // never credit twice
  wallet(uid).gems += GEM_PACKS[pack].gems;
  db.payments.push({ uid, pack, stars: pay.total_amount, charge: pay.telegram_payment_charge_id, at: Date.now() });
  ADS.paid(profile(uid), pay.total_amount); keepNow();
  ctx.reply(say(ctxLang(ctx), 'gems_added', { n: GEM_PACKS[pack].gems }));
}; bot.on('message:successful_payment', onPay);
const keepNow = () => { save(); store.flush(); store.pushRemote?.(true); };   // about money: into the backup at once
require('./refund')({ bot, db, nameOf, isAdminId, keepNow, gemsOf: pack => (pack === 'prem' ? PREM.GEMS : GEM_PACKS[pack]?.gems || 0), tell: (uid, n, pack) => bot.api.sendMessage(uid, sayTo(uid, pack === 'prem' ? 'pm_back' : 'stars_back', { n })).catch(() => {}), onBack: x => { ADS.paid(db.profile[x.uid], -x.stars); if (x.pack === 'prem') PREM.back(x); } });
const BASE = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
MOVED = require('./moved')({ bot, token: BOT_TOKEN, old: process.env.OLD_BOT_TOKEN, to: BOT_USERNAME, db, store, save, keepNow, isAdminId, tgLang, today, getNotify: () => NOTIFY, hook: BASE ? { app, base: BASE } : null, onPay, onCheckout });   // the way from the old bot to this one

// ---------- Sticker album: 6 pages × 12, packets of 4, page prizes, swaps with friends ----------
const ALBUM_PAGES = ['golo', 'flags', 'kits', 'legends', 'uzb', 'gear'], ALBUM_N = 12;
const ALBUM_IDS = ALBUM_PAGES.flatMap(pg => Array.from({ length: ALBUM_N }, (_, i) => `${pg}-${i}`)), ALBUM_SET = new Set(ALBUM_IDS);
const isShiny = id => +id.split('-')[1] >= ALBUM_N - 2;   // the last two of every page
const PACKET = 4, PACKET_COST = 250, BUY_PER_DAY = 5, SHINY_ODDS = 0.08;
const PAGE_PRIZE = { coins: 200, gems: 5 }, ALBUM_PRIZE = { coins: 1000, gems: 50 };
function albumOf(uid) {
  const p = profile(uid);
  return (p.album ||= { have: {}, packets: 1, free: '', buy: { d: '', n: 0 }, pages: {}, done: false });   // the first packet is on us
}
const albumCount = a => Object.values(a.have).filter(n => n > 0).length;
function drawSticker() {
  const pg = ALBUM_PAGES[Math.floor(Math.random() * ALBUM_PAGES.length)];
  const i = Math.random() < SHINY_ODDS ? ALBUM_N - 2 + Math.floor(Math.random() * 2) : Math.floor(Math.random() * (ALBUM_N - 2));
  return `${pg}-${i}`;
}
function albumView(uid) {
  const a = albumOf(uid), d = today();
  return { have: a.have, packets: a.packets, freeReady: a.free !== d, freeN: PREM.on(uid) ? 2 : 1, buyLeft: BUY_PER_DAY - (a.buy.d === d ? a.buy.n : 0), cost: PACKET_COST, pages: a.pages, done: a.done,
    count: albumCount(a), total: ALBUM_IDS.length, coins: wallet(uid).coins, prizes: { page: PAGE_PRIZE, album: ALBUM_PRIZE },
    swaps: (profile(uid).swapIn || []).map(o => ({ id: o.id, from: o.from, name: db.profile[o.from]?.name || 'Player', ...who(o.from), give: o.give, want: o.want, at: o.at })) };
}
const albumGift = (uid, n = 1) => { albumOf(uid).packets += n; };   // other games hand out packets
app.post('/api/album', (req, res) => { const u = auth(req, res); if (!u) return; save(); res.json(albumView(u.id)); });
app.post('/api/album/free', (req, res) => {
  const u = auth(req, res); if (!u) return; const a = albumOf(u.id), d = today();
  if (a.free === d) return res.json({ error: 'done' });
  a.free = d; a.packets += PREM.on(u.id) ? 2 : 1; save(); res.json(albumView(u.id));   // Premium: two a day
});
app.post('/api/album/buy', (req, res) => {
  const u = auth(req, res); if (!u) return; const a = albumOf(u.id), d = today(), w = wallet(u.id);
  if (a.buy.d !== d) a.buy = { d, n: 0 };
  if (req.body.left != null && +req.body.left !== BUY_PER_DAY - a.buy.n) return res.json({ error: 'changed', ...albumView(u.id) });   // a second tap: this one is already bought
  if (a.buy.n >= BUY_PER_DAY) return res.json({ error: 'limit' });
  if (w.coins < PACKET_COST) return res.json({ error: 'coins' });
  w.coins -= PACKET_COST; a.buy.n++; a.packets++; save(); res.json(albumView(u.id));
});
app.post('/api/album/open', (req, res) => {
  const u = auth(req, res); if (!u) return; const a = albumOf(u.id);
  if (a.packets < 1) return res.json({ error: 'none' });
  a.packets--;
  const got = Array.from({ length: PACKET }, () => { const id = drawSticker(), isNew = !(a.have[id] > 0); a.have[id] = (a.have[id] || 0) + 1; return { id, isNew, shiny: isShiny(id) }; });
  save(); res.json({ got, ...albumView(u.id) });
});
app.post('/api/album/claim', (req, res) => {   // a full page pays out once; the full album pays out a big prize
  const u = auth(req, res); if (!u) return; const a = albumOf(u.id), pg = String(req.body.page || ''), w = wallet(u.id);
  if (!ALBUM_PAGES.includes(pg) || a.pages[pg]) return res.json({ error: 'page' });
  if (!Array.from({ length: ALBUM_N }, (_, i) => `${pg}-${i}`).every(id => a.have[id] > 0)) return res.json({ error: 'missing' });
  a.pages[pg] = Date.now(); w.coins += PAGE_PRIZE.coins; w.gems += PAGE_PRIZE.gems;
  let album = false;
  if (!a.done && ALBUM_PAGES.every(x => a.pages[x])) { a.done = Date.now(); w.coins += ALBUM_PRIZE.coins; w.gems += ALBUM_PRIZE.gems; album = true; }
  save(); res.json({ ok: true, album, ...albumView(u.id) });
});
app.post('/api/album/friend', (req, res) => {   // a friend's spare stickers, to plan a swap
  const u = auth(req, res); if (!u) return; const me = String(u.id), id = String(req.body.id || '');
  if (!areFriends(me, id)) return res.json({ error: 'friend' });
  const a = albumOf(id);
  res.json({ id, name: db.profile[id]?.name || 'Player', ...who(id), dupes: Object.keys(a.have).filter(k => a.have[k] >= 2), owned: Object.keys(a.have).filter(k => a.have[k] > 0), count: albumCount(a) });
});
app.post('/api/album/offer', (req, res) => {   // swap one of my spares for one of theirs
  const u = auth(req, res); if (!u) return; const me = String(u.id), to = String(req.body.to || ''), give = String(req.body.give || ''), want = String(req.body.want || '');
  if (!areFriends(me, to)) return res.json({ error: 'friend' });
  if (!ALBUM_SET.has(give) || !ALBUM_SET.has(want) || give === want) return res.json({ error: 'sticker' });
  if (!(albumOf(me).have[give] >= 2) || !(albumOf(to).have[want] >= 2)) return res.json({ error: 'spare' });
  const tp = profile(to); tp.swapIn = (tp.swapIn || []).filter(o => o.from !== me);
  if (tp.swapIn.length >= 10) return res.json({ error: 'full' });
  tp.swapIn.unshift({ id: crypto.randomBytes(4).toString('hex'), from: me, give, want, at: Date.now() });
  tell(to, 'fr', sayTo(to, 'swap_ask', { n: db.profile[me]?.name || sayTo(to, 'friend') }), { btn: sayTo(to, 'b_swap'), url: `${WEBAPP_URL}?album=1`, key: 'swap:' + me });
  save(); res.json({ ok: true });
});
app.post('/api/album/answer', (req, res) => {
  const u = auth(req, res); if (!u) return; const me = String(u.id), p = profile(me), o = (p.swapIn || []).find(x => x.id === String(req.body.id || ''));
  if (!o) return res.json({ error: 'gone' });
  p.swapIn = p.swapIn.filter(x => x !== o);
  let done = false;
  if (req.body.ok) {
    const A = albumOf(o.from).have, M = albumOf(me).have;
    if (!(A[o.give] >= 2) || !(M[o.want] >= 2)) { save(); return res.json({ error: 'spare', ...albumView(me) }); }
    A[o.give]--; M[o.give] = (M[o.give] || 0) + 1; M[o.want]--; A[o.want] = (A[o.want] || 0) + 1; done = true;
    tell(o.from, 'fr', sayTo(o.from, 'swap_yes', { n: db.profile[me]?.name || sayTo(o.from, 'friend') }), { btn: sayTo(o.from, 'b_album'), url: `${WEBAPP_URL}?album=1`, key: 'swapy:' + me });
  }
  save(); res.json({ ok: true, swapped: done, ...albumView(me) });
});

// ---------- Golo stickers: a Telegram sticker pack the admin creates with /stickers, sent on big wins and between friends ----------
const { InputFile } = require('grammy');
const STICKERS = [['golazo', '⚽'], ['save', '🧤'], ['gg', '🤝'], ['nooo', '😱'], ['rematch', '😤'], ['nice', '👍'], ['fire', '🔥'], ['champs', '🏆'], ['close', '😢'], ['haha', '😂'], ['love', '❤️'], ['hmm', '🤔'], ['sleep', '😴'], ['hello', '👋']];
const STICKER_IDS = new Set(STICKERS.map(s => s[0]));
const STICKER_DIR = path.join(__dirname, 'public', 'stickers');
const STICK_PER_DAY = 30;
db.stickers ||= {};   // { name, ids: { golazo: file_id, … } } once the pack exists
const packName = () => `golazo_by_${String(process.env.BOT_USERNAME || bot.botInfo?.username || 'bot').replace(/^@/, '')}`.toLowerCase();
function sendGolo(uid, id, extra = {}) {   // a sticker from the pack, if the admin made it
  const fid = db.stickers.ids?.[id]; if (!fid || !db.profile[uid]?.chat) return Promise.resolve();
  return bot.api.sendSticker(uid, fid, extra).catch(() => {});
}
const STICKER_ART = 2;   // 2 = the 3D Golo pictures; when this goes up, /stickers swaps the pictures in the existing pack
bot.command('stickers', async ctx => {
  if (!isAdminId(ctx.from.id)) return ctx.reply('This command is only for the admin.');
  const name = packName(), owner = ctx.from.id;
  const inputs = ids => ids.map(([id, emoji]) => ({ sticker: new InputFile(path.join(STICKER_DIR, id + '.png')), format: 'static', emoji_list: [emoji] }));
  try {
    let set = await bot.api.getStickerSet(name).catch(() => null);
    if (!set) {
      await ctx.reply('Making the Golazo sticker pack… (a few seconds)');
      await bot.api.createNewStickerSet(owner, name, 'Golazo Daily · Golo', inputs(STICKERS));
      set = await bot.api.getStickerSet(name);
    } else {
      const have = set.stickers.length;
      // new sticker pictures (STICKER_ART went up), or "/stickers refresh": swap every sticker in the pack for the new picture
      if ((db.stickers?.art || 1) < STICKER_ART || /refresh/i.test(String(ctx.match || ''))) {
        await ctx.reply('Updating the stickers in your pack to the new pictures… (about 20 seconds)');
        for (const [i, s] of STICKERS.slice(0, have).entries()) await bot.api.replaceStickerInSet(owner, name, set.stickers[i].file_id, inputs([s])[0]);
      }
      for (const s of STICKERS.slice(have)) await bot.api.addStickerToSet(owner, name, inputs([s])[0]);
      set = await bot.api.getStickerSet(name);
    }
    db.stickers = { name, art: STICKER_ART, ids: Object.fromEntries(STICKERS.map(([id], i) => [id, set.stickers[i]?.file_id]).filter(([, f]) => f)) };
    save();
    await ctx.reply(`✅ The sticker pack is ready: https://t.me/addstickers/${name}\nPlayers get Golo stickers when they win a duel or the cup, and can send them to friends in the game.`);
    await sendGolo(owner, 'golazo');
  } catch (e) { ctx.reply('Could not make the pack: ' + e.message); }
});
// friends send each other stickers from the game; clans get a small sticker wall
app.post('/api/sticker/send', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const me = String(u.id), to = String(req.body.to || ''), s = String(req.body.s || '');
  if (!STICKER_IDS.has(s)) return res.status(400).json({ error: 'sticker' });
  if (to === me || !areFriends(me, to)) return res.json({ error: 'friend' });
  const pl = plays(me); if ((pl.stick || 0) >= STICK_PER_DAY) return res.json({ error: 'limit' });
  pl.stick = (pl.stick || 0) + 1;
  const tp = profile(to); tp.inbox = [{ from: me, s, at: Date.now() }, ...(tp.inbox || [])].slice(0, 20);
  const from = db.profile[me]?.name || 'A friend';
  tell(to, 'fr', sayTo(to, 'sticker', { n: from }), { btn: sayTo(to, 'b_request2'), url: `${WEBAPP_URL}?friends=1`, key: 'st:' + me });
  save(); res.json({ ok: true, left: STICK_PER_DAY - pl.stick });
});
app.post('/api/sticker/inbox', (req, res) => {   // stickers friends sent since you last looked
  const u = auth(req, res); if (!u) return;
  const p = profile(u.id), seen = p.inboxSeen || 0, list = (p.inbox || []).filter(x => x.at > seen).slice(0, 5);
  if (req.body.seen) { p.inboxSeen = Date.now(); save(); }
  res.json({ list: list.map(x => ({ from: x.from, name: db.profile[x.from]?.name || 'Player', ...who(x.from), s: x.s, at: x.at })) });
});
app.post('/api/sticker/clan', (req, res) => {
  const u = auth(req, res); if (!u) return;
  const me = String(u.id), s = String(req.body.s || ''), c = db.clans[profile(me).clan];
  if (!STICKER_IDS.has(s)) return res.status(400).json({ error: 'sticker' });
  if (!c) return res.json({ error: 'clan' });
  const pl = plays(me); if ((pl.stick || 0) >= STICK_PER_DAY) return res.json({ error: 'limit' });
  pl.stick = (pl.stick || 0) + 1;
  c.wall = [{ from: me, s, at: Date.now() }, ...(c.wall || [])].slice(0, 12);
  save(); res.json({ ok: true, wall: clanWall(c) });
});
const clanWall = c => (c.wall || []).map(x => ({ name: db.profile[x.from]?.name || 'Player', ...who(x.from), s: x.s, at: x.at }));

// ---------- Share a result as a picture ----------
// The phone shows the picture by itself (public/card.js, from the data it gets here with "see"). The one that is sent is drawn on this server, from the
// result it saved itself (never from numbers the phone sends), then Telegram
// shares it: to any chat with a "Play" button under it (a prepared message), to a story, or saved to the phone.
const SHARE_PER_DAY = 40, PREP = new Map(), SEEN = new Map();   // PREP: "player:picture" → the prepared Telegram message for it · SEEN: player → the data of the picture he is looking at, so exactly that one is sent
setInterval(() => { const now = Date.now() / 1000; for (const [k, v] of PREP) if (v.exp < now) PREP.delete(k); }, 3600e3).unref();
function shareInput(uid, kind, last, ids, cid) {   // last: the week picture shows last week (also on Mondays, when the new week has just begun)
  const p = profile(uid), d = today(), lang = ['en', 'ru', 'uz'].includes(p.lang) ? p.lang : 'en', S = share.L[lang];
  const st = streakNow(p) ? p.streak || 0 : 0, club = db.teams[uid]?.name;
  const me = { name: share.cleanName(p.name || 'Player'), seed: seedOf(uid), sub: st >= 2 ? S.streak.replace('{n}', st) : club || '' };
  const I = { kind, lang, date: d, bot: BOT_USERNAME, me };
  if (kind === 'daily') {
    const day = store.peek('scores', d) || {}, mine = day[uid]; if (!mine || !Object.keys(mine.answered || {}).length) return null;
    const all = Object.values(day).filter(x => Object.keys(x.answered || {}).length), mt = matchPts(mine);
    I.d = { total: mt, marks: mine.marks || '', rank: 1 + all.filter(x => matchPts(x) > mt).length, of: all.length };
  } else if (kind === 'wordle') {
    const x = wordleOf(d), w = wordleMe(uid, d); if (!w.done) return null;
    I.title = `${S.wordle} #${x.no}`;
    I.d = { won: !!w.won, tries: WORDLE_TRIES, len: x.w.length, rows: w.g.map(g => wordleScore(g, x.w).split('')), streak: p.wst?.last === d ? p.wst.n : 0 };
  } else if (kind === 'who') {
    I.d = WHO.result(uid); if (!I.d) return null;
  } else if (kind === 'grid') {
    const g = gridDay(d).users[uid]; if (!g || !g.cells.some(Boolean) && !g.done) return null;
    I.title = `${S.grid} #${dayNo(d) - WORDLE_START + 1}`;
    I.d = { cells: g.cells.map(c => c || null) };
  } else if (kind === 'card') {   // a card this player really owns
    const t = db.teams[uid], c = t && Object.hasOwn(t.cards, String(cid)) && t.cards[cid]; if (!c?.pid) return null;
    I.cta = 'ccta'; I.me.sub = club || ''; I.d = { n: c.name, r: c.rating, pos: c.pos, nat: c.nat || '', rar: c.rar || 'rookie', f: c.pid, cap: c.cap || 0, icon: c.legend ? 1 : 0 };
  } else if (kind === 'player' || kind === 'versus') {   // a real player's season, or two of them
    const car = kind === 'versus' && !!ids[2], P = MYT.shareData?.(kind === 'versus' ? ids.slice(0, 2) : ids.slice(0, 1), uid, car); if (!P) return null;
    I.cta = 'pcta'; I.me.sub = S.pby; if (kind === 'player') { I.title = P[0].n; I.d = P[0]; } else { I.d = { p: P, ...(car ? { car: 1 } : {}) }; if (car) I.title = S.versusC; }
  } else if (kind === 'week') {
    const mon = new Date().getUTCDay() === 1, st0 = last || mon ? new Date(weekStart().getTime() - 7 * 864e5) : weekStart();
    let W = null; for (const s0 of last ? [st0] : [st0, weekStart()]) {
      const D = weekDates(s0), all = D.map(x => store.score(x, uid)), days = all.map(x => x?.total || 0); if (days.some(Boolean)) { W = { D, all, days, s0 }; break; }
    }
    if (!W) return null; const tot = weekTotals(W.s0), mine = W.days.reduce((a, b) => a + b, 0), fr = (p.friends || []).map(String);
    let best = null; for (const x of W.all) { const b = x?.best; if (b && b.p > (best?.p || 0)) best = b; }
    if (!best) { const mk = W.all.map(x => x?.marks || '').join(''), k = ['T', 'S', 'V', 'P'].find(c => mk.includes(c)); if (k) best = { a: null, l: { T: 'Top corner', S: 'Screamer', V: 'Volley', P: 'Tap-in' }[k] }; }
    const all = Object.values(tot).filter(x => x > 0);
    I.date = W.D[6]; I.from = W.D[0]; I.d = { total: mine, days: W.days, n: W.days.filter(Boolean).length, best: best && { a: best.a ? share.cleanName(best.a) : null, l: best.l }, fr: fr.length ? { r: 1 + fr.filter(f => (tot[f] || 0) > mine).length, n: fr.length + 1 } : null, all: { r: 1 + all.filter(x => x > mine).length, n: all.length } };
  } else {
    const r = p.lastRes?.[kind]; if (!r) return null;
    I.date = r.d || d; I.d = { ...r }; delete I.d.d;
    if (kind === 'battle' && r.ranked) I.title = S.ranked;
    if (kind === 'draft') I.d.note = S.draftW.replace('{w}', r.wins).replace('{n}', r.played);
    if (kind === 'cup' && r.cup) I.me.sub = r.cup;
  }
  return I;
}
async function preparedShare(uid, key, I, text, link, btn) {   // a message the player can send to any chat; Telegram fetches the picture from us
  if (!/^\d+$/.test(String(uid)) || !/^https:\/\//.test(WEBAPP_URL || '')) return null;
  const k = uid + ':' + key, c = PREP.get(k); if (c && c.exp > Date.now() / 1000 + 120) return c.id;
  const url = `${WEBAPP_URL.replace(/\/$/, '')}/s/${key}.jpg`, thumb = url.replace('.jpg', '-t.jpg'), S = share.L[I.lang] || share.L.en;
  try {
    const r = await bot.api.raw.savePreparedInlineMessage({ user_id: Number(uid), allow_user_chats: true, allow_group_chats: true, allow_channel_chats: true,
      result: { type: 'photo', id: key, photo_url: url, thumbnail_url: thumb, photo_width: 1080, photo_height: 1350, caption: text, reply_markup: { inline_keyboard: [[{ text: '⚽ ' + (btn || S.play), url: link }]] } } });
    PREP.set(k, { id: r.id, exp: r.expiration_date || Date.now() / 1000 + 3600 }); return r.id;
  } catch (e) {
    console.warn('Could not prepare the share message:', e.description || e.message, /inline/i.test(e.description || e.message || '') ? '→ turn on inline mode: @BotFather → /setinline' : '');
    return null;
  }
}
app.post('/api/share', async (req, res) => {
  const u = auth(req, res); if (!u) return;
  const kind = String(req.body.kind || ''); if (!share.KINDS.includes(kind)) return res.status(400).json({ error: 'kind' });
  const real = kind === 'player' || kind === 'versus', ids = real ? [req.body.id, req.body.id2, req.body.car ? 1 : 0].map(x => Math.floor(+x) || 0) : null;
  const was = req.body.key && SEEN.get(u.id), I = was && was.key === req.body.key && was.I.kind === kind ? was.I : shareInput(u.id, kind, false, ids, req.body.cid); if (!I) return res.json({ error: 'nothing' });
  const beat = INV.share(u.id, kind, I);   // a result to beat: the link opens the same game for the friend
  const link = `https://t.me/${BOT_USERNAME}?start=` + (kind === 'player' ? `pl_${ids[0]}_${u.id}` : kind === 'versus' ? `vs_${ids[0]}_${ids[1]}_${u.id}` : beat || `ref_${u.id}`), text = share.caption(I), storyText = text.split('\n')[0].slice(0, 190);
  const p = profile(u.id); if (p.shareDay?.d !== today()) p.shareDay = { d: today(), n: 0 };
  if (!share.ok() || p.shareDay.n >= SHARE_PER_DAY) return res.json({ fallback: true, text, link });
  if (req.body.see) { const key = share.keyOf(I); SEEN.delete(u.id); SEEN.set(u.id, { key, I }); if (SEEN.size > 2000) SEEN.delete(SEEN.keys().next().value); share.wake(); return res.json({ I, key, text, link }); }   // the phone draws this for the player to look at, and asks for the one to send right after
  let key; try { key = await share.make(I); } catch (e) { console.warn('Share picture failed:', e.message); return res.json({ fallback: true, text, link }); }
  p.shareDay.n++; save();
  const S = share.L[I.lang] || share.L.en, msg = await preparedShare(u.id, key, I, text, link, kind === 'player' ? S.plook : kind === 'versus' ? S.vlook : beat ? say(I.lang, 'bt_share') : null);
  res.json({ img: `/s/${key}.jpg`, pre: `/s/${key}-p.jpg`, story: `/s/${key}-s.jpg`, msg, text, storyText, link, file: `golazo-${kind}.jpg` });
});
// The pictures themselves: public (Telegram and friends' phones fetch them), named by a hash nobody can guess, kept a week
app.get('/s/:name', async (req, res) => {
  let f = null; try { f = await share.fileFor(req.params.name); } catch {}
  if (!f) return res.status(404).end();
  res.setHeader('Cache-Control', 'public, max-age=604800, immutable');
  res.setHeader('Access-Control-Allow-Origin', '*');
  if (req.query.dl) res.setHeader('Content-Disposition', `attachment; filename="${/^[a-z0-9-]{1,40}\.jpg$/.test(String(req.query.dl)) ? req.query.dl : 'golazo.jpg'}"`);
  if (/Telegram/i.test(req.headers['user-agent'] || '')) {   // Telegram fetching a picture to send: say in the terminal whether it got all of it
    const t0 = Date.now(), size = fs.statSync(f).size;
    res.on('close', () => console.log(res.writableFinished ? `📤 Telegram took picture ${req.params.name} (${Math.round(size / 1024)} KB, ${Date.now() - t0} ms)` : `⚠️  Telegram's download of picture ${req.params.name} was cut off after ${Date.now() - t0} ms`));
  }
  res.type('jpg').sendFile(f);
});
// ---------- Golazo Fantasy (European nights): see fantasy.js ----------
const FAN = require('./fantasy')({ app, bot, tell, db, store, save, auth, profile, nameOf, who, isAdminId, InlineKeyboard, WEBAPP_URL, BOT_USERNAME, DEV: DEV_MODE === 'true', PLAYERS, list: FILES.list });
// league tables of the top five leagues (football-data.org, the predictor's key)
const TABLES = require('./tables')({ app, auth, db, save, kitOf: FAN.kitOf });
// My team: follow one club, opt-in messages about its matches
const MYT = require('./myteam')({ app, auth, db, save, store, bot, InlineKeyboard, WEBAPP_URL, kitOf: FAN.kitOf, hl: FAN.hl, tables: TABLES, DEV: DEV_MODE === 'true', profile, BOT: BOT_USERNAME, tell, out: NOTIFY, clAssists: FAN.assists, fanCard: FAN.cardOf, count: k => STATS.count(k), onMatches: PRED.apply });
LIVE = MYT.live;
if (MYT.fd) GPOOL.start(MYT.fd);   // current squads for Football Grid and tic-tac-toe
FAN.EXTRA.fdId = MYT.idByName; NOTIFY.EXTRA.club = MYT.todayLine; NOTIFY.EXTRA.fan = FAN.dailyLine; NOTIFY.EXTRA.pred = PRED.lines; NOTIFY.EXTRA.sent = PRED.told; NOTIFY.EXTRA.count = k => STATS.count(k); NOTIFY.EXTRA.fav = MYT.sync; NOTIFY.EXTRA.soon = [MYT.soon, FAN.soon, PRED.soon];
Object.assign(PREDX, { kitOf: FAN.kitOf, club: id => !!MYT.team(id), help: MYT.matchHelp });
bot.command('live', ctx => { const p = NOTIFY.mine(ctx), n = LIVE?.summary()?.n || 0, W = { en: [n ? `🔴 Games being played now: ${n}.` : '⚽ No games right now. See what’s on today.', '🔴 Live games'], ru: [n ? `🔴 Сейчас идут матчи: ${n}.` : '⚽ Сейчас матчей нет. Посмотри, что сегодня.', '🔴 Матчи онлайн'], uz: [n ? `🔴 Hozir ${n} ta o‘yin ketyapti.` : '⚽ Hozir o‘yin yo‘q. Bugungi o‘yinlarni ko‘ring.', '🔴 Jonli o‘yinlar'] }[p.lang] || []; p.chat = true; save(); return ctx.reply(W[0] || '⚽', { reply_markup: new InlineKeyboard().webApp(W[1] || 'Live', `${WEBAPP_URL}?live=1`) }); });
bot.command('myteam', ctx => { const p = NOTIFY.mine(ctx), W = WTXT[p.lang] || WTXT.en; p.chat = true; save(); ctx.reply({ en: '⭐ Pick your team and choose what I send you about it.', ru: '⭐ Выбери свою команду и что мне о ней присылать.', uz: '⭐ Jamoangizni tanlang va u haqida nimalarni yuborishimni belgilang.' }[p.lang] || '⭐ Pick your team and choose what I send you about it.', { reply_markup: new InlineKeyboard().webApp({ ru: '⭐ Моя команда', uz: '⭐ Mening jamoam' }[p.lang] || '⭐ My team', `${WEBAPP_URL}?myteam=1`) }); });
const HELP = {
  en: 'ℹ️ <b>What I can do</b>\n\n/start – open the game\n/myteam – follow your club: next match, line-ups, result\n/live – games being played now: score, goals, stats\n/settings – choose which messages you get, and the language\n/play – games in your group chat\n/support – write to us\n/stop – no more messages\n/terms · /privacy · /deleteme',
  ru: 'ℹ️ <b>Что я умею</b>\n\n/start – открыть игру\n/myteam – следить за клубом: следующий матч, составы, результат\n/live – матчи, которые идут сейчас: счёт, голы, статистика\n/settings – какие сообщения присылать, и язык\n/play – игры в вашей группе\n/support – написать нам\n/stop – больше не присылать сообщения\n/terms · /privacy · /deleteme',
  uz: 'ℹ️ <b>Nimalar qila olaman</b>\n\n/start – o‘yinni ochish\n/myteam – klubingizni kuzatish: keyingi o‘yin, tarkiblar, natija\n/live – hozirgi o‘yinlar: hisob, gollar, statistika\n/settings – qaysi xabarlar kelishi va til\n/play – guruhingizda o‘yinlar\n/support – bizga yozish\n/stop – xabarlarni to‘xtatish\n/terms · /privacy · /deleteme',
};
const HELP_ADMIN = '\n\n🛠 <b>Only you see this</b>\n/stats – how many came, came back and what they play\n/ad – a link and a finished advert for a channel\n/refund – give Stars back\n/status – does everything work\n/remindnow – today’s message, sent only to you' + (process.env.OLD_BOT_TOKEN ? '\n/moved – tell the players of the old bot that we moved' : '');
// Inline mode (needed by Telegram for sharing to chats): typing @bot in any chat offers an invite to the game
bot.on('message', async (ctx, next) => {
  if (ctx.chat.type !== 'private') return next();
  const m = ctx.message, text = m.text || m.caption || '', re = m.reply_to_message;
  if (isAdminId(ctx.from.id) && re?.from?.id === bot.botInfo?.id && /^🆘 Support/.test(re.text || '')) {
    const to = re.text.match(/\nID (\d+) ·/)?.[1]; if (!to || !text) return ctx.reply('Write your answer as text.');
    try { await bot.api.sendMessage(to, sayTo(to, 'support_reply', { t: text })); return ctx.reply('✅ Sent to the player.'); } catch (e) { return ctx.reply('Could not send it: ' + (e.description || e.message)); }
  }
  const p = db.profile[ctx.from.id];
  if (p?.sup && Date.now() - p.sup < 3600e3 && (text || m.photo || m.document) && !text.startsWith('/')) return toSupport(ctx, text.slice(0, 2000));
  if (text && !text.startsWith('/')) { const l = ctxLang(ctx); return ctx.reply(say(l, 'other'), { reply_markup: new InlineKeyboard().webApp(say(l, 'b_open'), WEBAPP_URL) }); }
  if (text.startsWith('/')) { const l = ctxLang(ctx); return ctx.reply((HELP[l] || HELP.en) + (isAdminId(ctx.from.id) ? HELP_ADMIN : ''), { parse_mode: 'HTML', reply_markup: new InlineKeyboard().webApp(say(l, 'b_open'), WEBAPP_URL) }); }   // /help, and any command the bot doesn't have
  return next();
});
bot.on('inline_query', ctx => {
  const p = db.profile[ctx.from.id], lang = ['en', 'ru', 'uz'].includes(p?.lang) ? p.lang : 'en', S = share.L[lang], link = `https://t.me/${BOT_USERNAME}?start=ref_${ctx.from.id}`;
  const msg = { en: '⚽ Play Golazo Daily with me: football quiz, penalties, Wordle and more, every day in Telegram.', ru: '⚽ Играй со мной в Golazo Daily: футбольная викторина, пенальти, Wordle и не только, каждый день в Telegram.', uz: '⚽ Men bilan Golazo Daily o‘ynang: futbol viktorinasi, penaltilar, Wordle va boshqalar, har kuni Telegram’da.' }[lang];
  return ctx.answerInlineQuery([{ type: 'article', id: 'invite', title: 'Golazo Daily ⚽', description: S.free, input_message_content: { message_text: msg }, reply_markup: { inline_keyboard: [[{ text: '▶ ' + S.play, url: link }]] } }], { cache_time: 300, is_personal: true }).catch(() => {});
});

bot.catch(err => console.error('Bot error:', err.message));
// the chat's menu button always opens the game's current address (no old or mistyped link left in BotFather's menu button)
const syncMenu = () => (/^https:\/\//.test(WEBAPP_URL || '') ? bot.api.setChatMenuButton({ menu_button: { type: 'web_app', text: 'Play', web_app: { url: WEBAPP_URL } } })
  .then(() => console.log('Menu button opens', WEBAPP_URL), e => console.error('Menu button:', e.message)) : null);
// The bot's own page: the line under its name (at most 120 letters) and what people read before they press Start (at most 512). Telegram gets it only when it has changed
const ABOUT = {
  en: ['⚽ Free football game: daily quiz, “Who am I?”, 3D penalties, your own club, live scores. Play with friends!',
    '⚽ How well do you know football?\n\nGolazo Daily is a free football game inside Telegram.\n\n🧠 Quiz, “Who am I?” and guess the footballer, new every day\n🥅 3D penalties, free kicks and goalkeeper mode\n👕 Build your own club and beat your friends\n🌟 Fantasy and score predictions\n🔴 Live scores, line-ups and tables\n\nNothing to download. Press Start and play 👇'],
  ru: ['⚽ Бесплатная футбольная игра: викторина, «Кто я?», 3D-пенальти, свой клуб, матчи онлайн. Играй с друзьями!',
    '⚽ Насколько хорошо ты знаешь футбол?\n\nGolazo Daily: бесплатная футбольная игра прямо в Telegram.\n\n🧠 Викторина, «Кто я?» и «Угадай футболиста», новое каждый день\n🥅 3D-пенальти, штрафные и режим вратаря\n👕 Собери свой клуб и обыграй друзей\n🌟 Фэнтези и прогнозы на матчи\n🔴 Матчи онлайн, составы и таблицы\n\nНичего не нужно скачивать. Жми кнопку внизу и играй 👇'],
  uz: ['⚽ Bepul futbol o‘yini: viktorina, “Men kimman?”, 3D penalti, o‘z klubingiz, jonli natijalar. Do‘stlar bilan o‘ynang!',
    '⚽ Futbolni qanchalik bilasiz?\n\nGolazo Daily: Telegram ichidagi bepul futbol o‘yini.\n\n🧠 Viktorina, “Men kimman?” va “Futbolchini toping”, har kuni yangi\n🥅 3D penaltilar, jarima zarbalari va darvozabon rejimi\n👕 O‘z klubingizni tuzing va do‘stlaringizni yuting\n🌟 Fantasy va hisob bashoratlari\n🔴 Jonli o‘yinlar, tarkiblar va jadvallar\n\nHech narsa yuklab olinmaydi. Pastdagi tugmani bosing va o‘ynang 👇'],
};
async function syncAbout() {
  const v = crypto.createHash('sha1').update(JSON.stringify(ABOUT)).digest('hex').slice(0, 12); if (db.about === v) return;
  try {
    for (const [c, l] of [['', 'en'], ['ru', 'ru'], ['be', 'ru'], ['uk', 'ru'], ['kk', 'ru'], ['ky', 'ru'], ['uz', 'uz']]) { const o = c ? { language_code: c } : {}; await bot.api.setMyShortDescription(ABOUT[l][0], o); await bot.api.setMyDescription(ABOUT[l][1], o); }   // the same languages as tgLang
    db.about = v; save(); console.log('The text on the bot’s page has been updated');
  } catch (e) { console.error('Text on the bot’s page:', e.description || e.message); }
}
// The links in the game are made with BOT_USERNAME: if it is not this bot's name, they lead somewhere else, so the admin hears about it
const checkName = () => { const is = bot.botInfo?.username || '', set = BOT_USERNAME || ''; if (!is || is.toLowerCase() === set.toLowerCase()) return; console.error(`BOT_USERNAME is ${set || 'empty'}, but this bot is ${is}`); if (ADMIN) bot.api.sendMessage(ADMIN, `⚠️ The links in the game lead to the wrong bot.\n\nOn Render, BOT_USERNAME is “${set || 'empty'}”, but this bot is @${is}. Change BOT_USERNAME to ${is}.`).catch(() => {}); };
const BOT_UPDATES = ['message', 'pre_checkout_query', 'callback_query', 'inline_query', 'my_chat_member'];   // inline_query: typing @bot in a chat, and sharing pictures
if (BASE) {   // hosted: Telegram sends updates to us (works with hosts that sleep)
  const hook = '/tg/' + crypto.createHash('sha256').update(BOT_TOKEN).digest('hex').slice(0, 24);
  const secretToken = crypto.createHash('sha256').update('hook:' + BOT_TOKEN).digest('hex').slice(0, 48);   // Telegram sends this back with every update
  app.post(hook, webhookCallback(bot, 'express', { secretToken }));
  bot.init().then(() => bot.api.setWebhook(BASE + hook, { allowed_updates: BOT_UPDATES, secret_token: secretToken }))
    .then(() => { console.log('Bot webhook set'); checkName(); syncMenu(); syncAbout(); GROUP.setCommands(); NOTIFY.setCommands(); }, e => console.error('Webhook error:', e.message));
} else {
  bot.start({ allowed_updates: BOT_UPDATES, onStart: () => { console.log('Bot is listening for /start'); checkName(); syncMenu(); syncAbout(); GROUP.setCommands(); NOTIFY.setCommands(); } })
    .catch(e => { console.error(/409|Conflict/i.test(e.message) ? '\n❌ Another copy of this bot is already running (another terminal, another folder, or a server like Render).\n   Only one copy can run at a time. Stop the other one, then npm start again.\n' : 'Bot stopped: ' + e.message); process.exit(1); });
}
app.use((err, req, res, next) => WATCH.errors(err, req, res, next));   // last: a request that failed
