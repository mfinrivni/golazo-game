// My team: a player follows one club and chooses which messages the bot sends about it.
// Everything is off until the player switches it on:
//   n  the club plays today: a line in the daily message
//   l  40 minutes before the game: one picture with both line-ups and a button that opens the live board in the app (live.js).
//      When the line-ups can't be found it is a short text with the same button. (Until 25 Dec 2026 there was also v, a live score in the chat.)
//   f  full time: the score and the place in the table, in the next daily message
// Fixtures, scores and tables come from football-data.org (free plan: no daily limit, scores a few minutes behind).
// Each match is fetched once and shared by every fan, so the cost doesn't grow with the number of players.
const { InputFile } = require('grammy'), card = require('./lineupcard'), PF = require('./playerfind'), FD = require('./football');
module.exports = function ({ app, auth, db, save: saveAll, store, bot, InlineKeyboard, WEBAPP_URL, kitOf, hl, tables, DEV, profile, BOT, tell, out, clAssists, fanCard, count, onMatches }) {
  const save = () => saveAll();
  const KEY = FD.KEY;
  const COMPS = ['PL', 'PD', 'SA', 'BL1', 'FL1', 'CL'];
  const MIN = 60e3, DONE = ['FINISHED', 'AWARDED'];
  db.mt ||= {}; const M = db.mt;   // every game and every note about a sent message is a row of its own
  M.teams ||= {}; M.m ||= {}; M.sent ||= {}; delete M.live;
  if (!M.lv) { for (const S of Object.values(M.sent)) { if (S.l) S.ld = 1; if (S.f) S.fd = 1; if (S.p) S.pd = 1; } M.lv = 1; saveAll(); }   // the first start with the live board: what was sent before stays sent
  const now = () => Date.now() + (DEV ? M.off || 0 : 0);

  // football-data (football.js): live scores, line-ups and results go first; club pages and squads only when nobody else is waiting
  const fd = (path, low) => FD.ask(path, low ? 2 : 0, low === 'first');
  const fdLow = path => fd(path, true);

  // ---------- who follows whom ----------
  const fans = new Map(), lfans = new Map();   // team id -> Set of player ids: everybody, and those who want the message before the game
  const put = (S, t, uid) => (S.get(+t) || S.set(+t, new Set()).get(+t)).add(String(uid));
  const addFan = (uid, t, o) => { if (!t) return; put(fans, t, uid); if (o?.l || o?.v) put(lfans, t, uid); else lfans.get(+t)?.delete(String(uid)); };
  const dropFan = (uid, t) => { for (const S of [fans, lfans]) S.get(+t)?.delete(String(uid)); };
  const sizeOf = (S, m) => (S.get(+m.h.id)?.size || 0) + (S.get(+m.a.id)?.size || 0);
  const idsOf = (S, m) => [...new Set([m.h.id, m.a.id].flatMap(t => [...(S.get(+t) || [])]))];
  const wants = (p, m, k) => p && p.chat !== false && !p.noRemind && !p.banned && [+m.h.id, +m.a.id].includes(+p.fav?.t) && (k === 'l' ? p.fav.o?.l || p.fav.o?.v : p.fav.o?.[k]);
  const oldFav = [];
  store.scan('profile', (id, p) => { if (p.fav?.t) addFan(id, p.fav.t, p.fav.o); else if (typeof p.fav === 'string') oldFav.push(id); });
  for (const id of oldFav) { const p = db.profile[id]; p.fclub = p.fav; delete p.fav; }   // the profile's favourite club used to share this field
  if (oldFav.length) saveAll();


  // ---------- clubs and fixtures ----------
  // One request per competition brings every club's name and squad, another one every game, a third one the scorers:
  // about 80 requests a day for all the clubs together, however many people open however many pages.
  db.mtc ||= {}; const C = db.mtc; C.sq ||= {}; C.m ||= {}; C.sc ||= {};   // each competition is its own row in the database
  // A list is written (and sent to the backup) only when something in it changed. When it was last looked at is kept in memory: atOf.
  const AT = new Map(), atOf = (k, c) => Math.max(AT.get(k + c) || 0, C[k][c]?.at || 0);
  const same = (a, b) => JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 }), keep = (k, c, x) => { AT.set(k + c, Date.now()); if (!C[k][c] || !same(C[k][c], x)) { C[k][c] = x; saveAll(); } };
  for (const k of ['sq', 'sc', 'cm', 'tc']) delete M[k];              // the older per-club copies
  const posOf = s => /keep|goal/i.test(s) ? 'GK' : /back|defen/i.test(s) ? 'DEF' : /mid/i.test(s) ? 'MID' : /wing|forw|strik|offen|attack/i.test(s) ? 'FWD' : 'MID';
  const age = dob => { const t = Date.parse(dob); return t ? Math.floor((Date.now() - t) / 31557600000) : null; };
  // shirt number, market value and contract: only some football-data plans send them, so they are kept when they come and left out when they don't
  const ym = d => (/^\d{4}-\d{2}/.test(String(d || '')) ? String(d).slice(0, 7) : null);
  const extra = p => { const o = {}, k = p.contract || p.currentTeam?.contract; if (+p.shirtNumber > 0) o.no = +p.shirtNumber; if (+p.marketValue > 0) o.mv = +p.marketValue; if (ym(k?.until)) { o.cu = ym(k.until); if (ym(k.start)) o.cs = ym(k.start); } return o; };
  const squadOf = j => ({ at: Date.now(), coach: j.coach?.name || null, venue: j.venue || null, list: (j.squad || []).map(p => ({ id: p.id, n: p.name, pos: posOf(p.position || ''), nat: p.nationality || '', b: p.dateOfBirth || null, ...extra(p) })) });
  async function loadTeams(low) {
    const teams = {};
    for (const c of COMPS) {
      const j = await fd(`/competitions/${c}/teams`, low), sq = {};
      for (const x of j.teams || []) { const t = teams[x.id] ||= { n: x.shortName || x.name, f: x.name, t: x.tla || '', c: [] }; t.c.push(c); if (x.squad?.length) sq[x.id] = squadOf(x); }
      const old = C.sq[c] || {}, ids = Object.keys(sq); if (ids.length && (ids.length !== Object.keys(old).length || ids.some(id => !old[id] || !same(old[id], sq[id])))) C.sq[c] = sq;
    }
    if (Object.keys(teams).length > 40) { M.teams = teams; M.tAt = db.mtc.at = Date.now(); db.mtc.v = 2; names1 = null; save(); }
  }
  const day = (ms, d = 0) => new Date(ms + d * 864e5).toISOString().slice(0, 10);
  // the Live pages: every game with its stats, and the line-ups for the messages below
  const LIVE = require('./live')({ db, store, save, M, now, fd, hl, kitOf, clubOf: id => M.teams[id] || null, fansOf: m => sizeOf(fans, m), wantN: m => sizeOf(lfans, m), COMPS, count, DEV }), { mapM, like } = LIVE;
  async function loadMatches() {
    const j = await fd(`/matches?competitions=${COMPS.join(',')}&dateFrom=${day(now(), -2)}&dateTo=${day(now(), 7)}`);
    for (const x of j.matches || []) { if (!x.homeTeam?.id || !x.awayTeam?.id) continue; const m = mapM(x); M.m[m.id] = m; LIVE.track(m); }
    for (const [id, m] of Object.entries(M.m)) if (now() - m.ko > 2 * 864e5) { delete M.m[id]; delete M.sent[id]; }
    M.mAt = Date.now(); LIVE.prune(); save(); onMatches?.(j.matches || []);
  }


  // ---------- messages ----------
  const T = {
    en: { ft: '🏁 Full time · {c}\n{h} {sh}–{sa} {a}', pos: '📊 {t} are {p} in {c} with {pts} points.', post: '⚠️ {h} vs {a} has been postponed.', btn: '🔴 Live board', bench: 'Bench',
      lu: '📋 <b>Line-ups: {h} vs {a}</b>', soon: '⚽ <b>{h} vs {a}</b>', ko: '🏆 {c} · ⏰ kick-off {k}', go: '👇 Follow the game: score, goals and stats', later: '👇 Follow the game: line-ups, score, goals and stats', ord: n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th') },
    ru: { ft: '🏁 Матч окончен · {c}\n{h} {sh}–{sa} {a}', pos: '📊 {t}: {p} место в турнире «{c}», {pts} очк.', post: '⚠️ Матч {h} – {a} перенесён.', btn: '🔴 Матч онлайн', bench: 'Запас',
      lu: '📋 <b>Составы: {h} – {a}</b>', soon: '⚽ <b>{h} – {a}</b>', ko: '🏆 {c} · ⏰ начало в {k}', go: '👇 Следи за матчем: счёт, голы и статистика', later: '👇 Следи за матчем: составы, счёт, голы и статистика', ord: n => n + '-е' },
    uz: { ft: '🏁 O‘yin tugadi · {c}\n{h} {sh}–{sa} {a}', pos: '📊 {t} — «{c}»da {p}-o‘rin, {pts} ochko.', post: '⚠️ {h} – {a} o‘yini qoldirildi.', btn: '🔴 Jonli tablo', bench: 'Zaxira',
      lu: '📋 <b>Tarkiblar: {h} – {a}</b>', soon: '⚽ <b>{h} – {a}</b>', ko: '🏆 {c} · ⏰ boshlanishi {k}', go: '👇 O‘yinni kuzating: hisob, gollar va statistika', later: '👇 O‘yinni kuzating: tarkiblar, hisob, gollar va statistika', ord: n => String(n) },
  };
  const CN = { PL: 'Premier League', PD: 'LaLiga', SA: 'Serie A', BL1: 'Bundesliga', FL1: 'Ligue 1', CL: 'Champions League' };
  const langOf = p => (T[p?.lang] ? p.lang : 'en'), L = p => T[langOf(p)];
  const fill = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => (o[k] ?? ''));
  const clock = (ms, z) => { const d = new Date(ms + (Number.isFinite(z) ? z : 300) * 60e3); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  const hx = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c])), wait = ms => new Promise(r => setTimeout(r, ms));
  const drawLu = (m, lu, lang) => { const one = (t, S) => { const k = kitOf(M.teams[t.id]?.f || t.n, t.id); return { n: t.n, f: S.f, rows: S.xi, bench: S.b, kit: { a: k.a, b: k.b, p: k.p } }; }; return card.both({ h: one(m.h, lu.H), a: one(m.a, lu.A), comp: CN[m.c] || '', lang, brand: BOT ? `Golazo Daily · @${BOT}` : 'Golazo Daily' }); };
  // The one message before a game. The first fan of each language uploads the picture, the others get the same one again (cache).
  async function sendBefore(m, lu, uid, p, cache) {
    const lang = langOf(p), l = T[lang], o = { h: hx(m.h.n), a: hx(m.a.n), c: CN[m.c] || '', k: clock(m.ko, p.tz ?? p.fav?.z) }, form = lu ? [[m.h.n, lu.H.f], [m.a.n, lu.A.f]].filter(x => x[1]).map(x => `${hx(x[0])}: ${x[1]}`).join('\n') : '';
    const text = [`${fill(lu ? l.lu : l.soon, o)}\n${fill(l.ko, o)}`, form, lu ? l.go : l.later].filter(Boolean).join('\n\n'), kb = new InlineKeyboard().webApp(l.btn, `${WEBAPP_URL}?live=${m.id}&l=${lang}`);
    const mark = () => { const q = db.profile[uid]; if (q) { q.lum = m.id; saveAll(); } }, photo = f => out.one(() => { mark(); return bot.api.sendPhoto(uid, f, { caption: text, parse_mode: 'HTML', reply_markup: kb }); }, true);   // p.lum: this game's message was sent, so a restart sends it to nobody twice
    const gone = e => { if (e.error_code !== 403) return false; const q = db.profile[uid]; if (q) { q.chat = false; saveAll(); } return true; };
    if (lu) try {
      const c = cache.get(lang) || cache.set(lang, {}).get(lang); while (c.wait) await c.wait;   // somebody is uploading it right now
      if (c.id) { await photo(c.id); return true; }
      if (!c.bad) { let done; c.wait = new Promise(r => (done = r)); try { try { c.buf ||= await drawLu(m, lu, lang); } catch (e) { c.bad = 1; throw e; } const r = await photo(new InputFile(c.buf, 'line-ups.jpg')); c.id = r?.photo?.at?.(-1)?.file_id || null; return true; } finally { c.wait = null; done(); } }
    } catch (e) { if (gone(e)) return false; console.log('My team line-up picture:', e.description || e.message); }
    const names = lu ? '\n\n' + [[m.h, lu.H], [m.a, lu.A]].map(([t, S]) => `<b>${hx(t.n)}</b>\n${S.xi.map(r => hx(r.map(x => x.n).join(', '))).join('\n')}${S.b.length ? `\n${l.bench}: ${hx(S.b.join(', '))}` : ''}`).join('\n\n') : '';   // no picture: the names as text
    try { await out.one(() => { mark(); return bot.api.sendMessage(uid, text + names, { parse_mode: 'HTML', reply_markup: kb }); }, true); return true; }
    catch (e) { if (!gone(e)) console.log('My team message:', e.description || e.message); return false; }
  }
  // Messages go out one job after another in the background, so the scores keep being refreshed meanwhile. A restart goes on with an unfinished job.
  const jobs = []; let working = false;
  const job = (id, k) => { if (!jobs.some(j => j[0] === id && j[1] === k)) { jobs.push([id, k]); work(); } };
  async function work() {
    if (working) return; working = true;
    try { while (jobs.length) { const [id, k] = jobs[0]; try { await (k === 'l' ? before(id) : news(id, k)); } catch (e) { console.log('My team messages:', e.message); } jobs.shift(); } } finally { working = false; }
  }
  async function before(id) {
    const m = M.m[id]; if (!m) return; const lu = LIVE.lu(id), cache = new Map(), t0 = Date.now(); let n = 0;
    await out.rush(idsOf(lfans, m), async (uid, i) => {
      if (i % 50 === 0) await wait(1); const p = db.profile[uid];
      if (wants(p, m, 'l') && p.lum !== m.id && now() < m.ko + 45 * MIN && await sendBefore(m, lu, uid, p, cache)) n++;
    });
    (M.sent[id] ||= {}).ld = 1; save(); if (n) console.log(`My team: ${m.h.n} – ${m.a.n}, ${lu ? 'line-ups' : 'no line-ups'} to ${n} fans in ${Math.round((Date.now() - t0) / 1000)} s`);
  }
  async function news(id, k) {   // full time (f) and postponed games (p): a line in the next daily message
    const m = M.m[id]; if (!m) return; const rows = db.tables?.[m.c]?.rows, league = m.st === 'LEAGUE_STAGE' || m.st === 'REGULAR_SEASON'; let i = 0;
    for (const uid of idsOf(fans, m)) {
      if (++i % 100 === 0) await wait(1); const p = db.profile[uid]; if (!wants(p, m, k === 'p' ? 'n' : 'f')) continue; const l = L(p), mine = +p.fav.t, r = league && rows?.find(x => x[12] === mine);
      if (k === 'p') tell(uid, 'club', fill(l.post, { h: m.h.n, a: m.a.n }), { key: 'post:' + m.id });
      else tell(uid, 'club', fill(l.ft, { c: CN[m.c] || '', h: m.h.n, a: m.a.n, sh: m.sh ?? 0, sa: m.sa ?? 0 }) + (r ? '\n' + fill(l.pos, { t: mine === +m.h.id ? m.h.n : m.a.n, p: l.ord(r[0]), c: CN[m.c], pts: r[9] }) : ''), { key: 'ft:' + m.id });
    }
    (M.sent[id] ||= {})[k + 'd'] = 1; save();
  }
  async function fanNews(m) {
    const S = (M.sent[m.id] ||= {}), t = now(), left = m.ko - t, n = sizeOf(lfans, m), cl = Object.values(M.m).some(x => x.c === 'CL' && day(x.ko) === day(t));
    if (!S.l && n && left < 55 * MIN && left > -20 * MIN && !['POSTPONED', 'CANCELLED'].includes(m.s)) {
      let lu = LIVE.lu(m.id);
      // line-ups: Highlightly has them from 40 minutes before; tried every 7 minutes, up to 5 times; on Champions League days 35 requests stay for Fantasy
      if (!lu && hl && left < 41 * MIN && (S.lt || 0) < 5 && t - (S.la || 0) > 7 * MIN && hl.left() > (cl ? 35 : 3)) { S.la = t; S.lt = (S.lt || 0) + 1; save(); try { lu = await LIVE.lineups(m); } catch (e) { console.log('My team line-ups:', e.message); } }
      if (lu || left < Math.max(12 * MIN, n * 45 + 5 * MIN)) { S.l = lu ? 1 : 2; save(); }   // without line-ups it goes out early enough for everybody to have it before kick-off (40,000 messages take half an hour)
    }
    if (S.l && !S.ld && n && left > -45 * MIN) job(m.id, 'l');
    if (!S.f && DONE.includes(m.s) && m.sh != null && sizeOf(fans, m)) {   // full time: the table is refreshed first; up to 20 minutes for it to catch up
      S.ft ||= t; const tb = m.c && tables ? await tables.refreshOne(m.c, DEV && M.off ? 0 : undefined) : null, row = id => tb?.rows?.find(r => r[12] === +id);
      const fresh = [m.h.id, m.a.id].every(id => { const r = row(id); return !r || !S.pg || r[3] > (S.pg[id] ?? -1); });
      if (fresh || now() - S.ft > 20 * MIN || !tb?.rows?.length || m.st !== 'LEAGUE_STAGE' && m.st !== 'REGULAR_SEASON') { S.f = 1; save(); }
    }
    if (S.f && !S.fd) job(m.id, 'f');
    if (!S.pg && t < m.ko && db.tables?.[m.c]?.rows) { S.pg = {}; for (const id of [m.h.id, m.a.id]) { const r = db.tables[m.c].rows.find(x => x[12] === +id); if (r) S.pg[id] = r[3]; } }   // games played before kick-off, to know when the table has caught up
    if (!S.p && m.s === 'POSTPONED') { S.p = 1; save(); } if (S.p && !S.pd) job(m.id, 'p');
  }

  // ---------- the clock ----------
  let busy = false;
  async function tick(force) {
    if (!KEY || busy) return; busy = true;
    try {
      if (!Object.keys(M.teams).length || Date.now() - (M.tAt || 0) > 7 * 864e5) await loadTeams();   // (club pages refresh it daily, see warm)
      if (force || Date.now() - (M.mAt || 0) > (Object.values(M.m).some(LIVE.hot) ? 55e3 : 15 * MIN)) await loadMatches();
      await LIVE.more(force);
      for (const m of Object.values(M.m)) if (sizeOf(fans, m)) await fanNews(m);
      save();
    } catch (e) { console.log('⚠️  My team:', e.message); }
    finally { busy = false; }
  }
  if (KEY) { setTimeout(() => tick(), 15000); setInterval(() => tick(), 20e3).unref?.(); }

  // ---------- club pages: any club's results, fixtures, squad and each player's goals and assists ----------
  const pending = new Set(), fails = {};
  const once = (key, fn) => {
    if (pending.has(key) || (fails[key] || 0) > Date.now()) return; pending.add(key);
    fn().then(() => { delete fails[key]; }, e => { fails[key] = Date.now() + 10 * 60e3; console.log('Club pages:', e.message); }).finally(() => pending.delete(key));
  };
  async function loadGames(c) {
    const j = await fdLow(`/competitions/${c}/matches`), week = Math.floor(Date.now() / 6048e5) * 6048e5, from = week - 70 * 864e5, to = week + 84 * 864e5;   // whole weeks: the list doesn't change just because time goes on
    const list = (j.matches || []).filter(x => x.homeTeam?.id && x.awayTeam?.id).map(x => ({ ...mapM(x), c })).filter(m => m.ko > from && m.ko < to);
    keep('m', c, { at: Date.now(), list });
  }
  async function loadScorers(c) {
    const j = await fdLow(`/competitions/${c}/scorers?limit=500`), by = {}, nm = {};
    for (const s of j.scorers || []) if (s.player?.id) { by[s.player.id] = [s.goals || 0, s.assists || 0, s.playedMatches || 0, s.penalties || 0]; nm[s.player.id] = [s.player.name || '?', s.team?.id || 0, s.team?.shortName || s.team?.name || '']; }
    if (!Object.keys(by).length && Object.keys(C.sc[c]?.by || {}).length) throw new Error(`no scorers for ${c}`);   // an empty answer never wipes a good list
    keep('sc', c, { at: Date.now(), by, nm });
  }
  // every 6 hours, and soon after a game of this competition has finished
  const scorersOld = c => { const x = C.sc[c]; if (!x?.nm) return true; const t = Date.now(), at = atOf('sc', c), age = t - at; return age > 6 * 3600e3 || (age > 45 * 60e3 && (C.m[c]?.list || []).some(m => DONE.includes(m.s) && m.ko + 115 * 60e3 > at - 90 * 60e3 && m.ko < t)); };
  // games change more often on match days
  const gamesOld = c => { const x = C.m[c]; if (!x) return true; const t = Date.now(), on = x.list.some(m => m.ko < t && m.ko > t - 5 * 3600e3 && !DONE.includes(m.s)); return t - atOf('m', c) > (on ? 20 * 60e3 : 3 * 3600e3); };
  const freshen = c => { if (gamesOld(c)) once('m' + c, () => loadGames(c)); if (scorersOld(c)) once('sc' + c, () => loadScorers(c)); };
  function warm() {   // keeps every club ready before somebody asks
    if (Object.keys(M.teams).length && (Date.now() - (C.at || 0) > 864e5 || C.v !== 2)) once('teams', () => loadTeams(true));
    for (const c of COMPS) freshen(c);
  }
  if (KEY) { setTimeout(warm, 40000); setInterval(warm, 5 * 60e3).unref?.(); }
  const gamesOf = id => {   // from the lists; games of this week come fresher from the live clock
    const by = new Map(); for (const c of M.teams[id]?.c || []) for (const m of C.m[c]?.list || []) if (+m.h.id === +id || +m.a.id === +id) by.set(m.id, m);
    for (const m of Object.values(M.m)) if ((+m.h.id === +id || +m.a.id === +id) && (!by.has(m.id) || (M.mAt || 0) > (C.m[m.c] ? atOf('m', m.c) : 0))) by.set(m.id, m);
    return [...by.values()].sort((a, b) => a.ko - b.ko);
  };
  const isNext = m => m.ko > Date.now() - 3 * 3600e3 && !DONE.includes(m.s) && m.s !== 'CANCELLED';
  const lastNext = id => { const ms = gamesOf(id); return { last: ms.filter(m => DONE.includes(m.s)).at(-1) || null, next: ms.find(isNext) || null }; };
  function clubData(id) {
    const t = M.teams[id]; if (!t) return null;
    for (const c of t.c) freshen(c);
    let sq = t.c.map(c => C.sq[c]?.[id]).filter(Boolean).sort((a, b) => b.at - a.at)[0];
    if (!sq) { sq = C.one?.[id]; if (Date.now() - (sq?.at || 0) > 864e5) once('sq' + id, async () => { const x = squadOf(await fdLow(`/teams/${id}`)); (db.mtc.one ||= {})[id] = x; saveAll(); }); }   // a list without squads: ask for this club alone
    const known = t.c.some(c => C.m[c]), ms = gamesOf(id);
    const squad = sq ? sq.list.map(({ b, mv, cu, cs, ...p }) => {
      const st = [0, 0, 0, 0]; let seen = 0; for (const c of t.c) { const x = C.sc[c]?.by?.[p.id]; if (x) { seen = 1; for (let i = 0; i < 4; i++) st[i] += x[i]; } }
      return { ...p, age: age(b), g: st[0], a: st[1], mp: st[2] || null, pen: st[3], s: seen };   // s: 1 = he is in a scorer list, so games and assists are known
    }) : null;
    const place = c => { const r = c && db.tables?.[c]?.rows?.find(x => x[12] === +id); return r ? { c, p: r[0], pts: r[9], pl: r[3], w: r[4], d: r[5], l: r[6], gf: r[7], ga: r[8], form: r[10] } : null; };
    const cl = t.c.includes('CL') ? place('CL') : null, pos = place(t.c.find(c => c !== 'CL'));
    const wait = k => pending.has(k);
    return {
      team: { id, n: t.n, f: t.f, c: t.c, k: (k => ({ a: k.a, b: k.b, p: k.p }))(kitOf(t.f, id)) },
      pos: pos || cl, cl: pos ? cl : null,
      res: known ? ms.filter(m => DONE.includes(m.s)).slice(-6).reverse() : null, fix: known ? ms.filter(isNext).slice(0, 6) : null,
      squad, coach: sq?.coach || null, venue: sq?.venue || null,
      loading: (!sq && wait('sq' + id)) || t.c.some(c => (!C.m[c] && wait('m' + c)) || (!C.sc[c] && wait('sc' + c))),
    };
  }
  // ---------- top scorers and top assists of a competition ----------
  const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').trim().split(/ +/);
  function topPlayers(c) {
    const x = C.sc[c]; if (!x?.nm) return null;
    const all = Object.entries(x.by).map(([id, [g, a, mp, pen]]) => ({ id: +id, n: x.nm[id]?.[0] || '?', t: x.nm[id]?.[1] || 0, tn: x.nm[id]?.[2] || '', g, a, mp, pen }));
    let full = all.some(p => !p.g && p.a);   // some lists hold only players who have scored: then a player with assists and no goal is missing
    if (!full && c === 'CL') {               // the Champions League can be completed from Fantasy's match statistics, once every game played is in there
      const more = clAssists?.();
      if (more) {
        full = true; const last = new Map(); for (const p of all) last.set(p.t, [...(last.get(p.t) || []), plain(p.n).at(-1)]);
        for (const p of more) { const id = idByName(p.club); if (!id) { full = false; continue; } if (!p.g && !(last.get(id) || []).includes(plain(p.n).at(-1))) all.push({ n: p.n, t: id, tn: M.teams[id]?.n || p.club, g: 0, a: p.a, mp: p.mp, pen: 0 }); }
      }
    }
    const list = (k, o) => {
      const s = all.filter(p => p[k] > 0).sort((p, q) => q[k] - p[k] || q[o] - p[o] || (p.mp || 99) - (q.mp || 99) || p.n.localeCompare(q.n)).slice(0, 50); let r = 0;
      return s.map((p, i) => { if (!i || p[k] !== s[i - 1][k]) r = i + 1; const kt = kitOf(M.teams[p.t]?.f || p.tn, p.t); return [r, p.n, M.teams[p.t]?.n || p.tn, M.teams[p.t] ? p.t : 0, { a: kt.a, b: kt.b, p: kt.p }, p[k], p.mp || 0, k === 'g' ? p.pen : 0, p.id || 0]; });   // same number, same place
    };
    return { at: atOf('sc', c), g: list('g', 'a'), a: list('a', 'g'), full };
  }
  app.post('/api/scorers', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const c = String(req.body.c || ''); if (!COMPS.includes(c)) return res.status(400).json({ error: 'comp' });
    if (!KEY) return res.json({ enabled: false, c });
    if (scorersOld(c)) once('sc' + c, () => loadScorers(c));
    res.json({ enabled: true, c, loading: pending.has('sc' + c), fav: db.profile[a.id]?.fav?.t || null, ...(topPlayers(c) || { g: [], a: [] }) });
  });
  // ---------- one player's page ----------
  // everything comes from lists that are already here; the only extra questions are his own record and his season totals (at most two, kept for 12 hours)
  const PP = new Map(), ask = { rec: { n: 0, ok: 0, err: null, off: 0 }, sum: { n: 0, ok: 0, err: null, off: 0 } };
  const seasonStart = () => { const d = new Date(), y = d.getUTCFullYear() - (d.getUTCMonth() < 6 ? 1 : 0); return `${y}-07-01`; };
  function askMore(id, want) {   // want: rec = number, value, contract · sum = minutes, starts, cards
    let x = PP.get(id); if (!x) { if (PP.size > 1500) PP.delete(PP.keys().next().value); PP.set(id, x = {}); }
    for (const k of want) {
      const A = ask[k]; if ((x[k + 'At'] || 0) > Date.now() - 12 * 3600e3 || A.off > Date.now() || FD.waiting() > 12) continue;
      once('p' + k + id, async () => {
        A.n++; let got = null;
        try {
          if (k === 'rec') { const o = extra(await fd(`/persons/${id}`, 'first')); if (Object.keys(o).length) got = o; }
          else { const g = (await fd(`/persons/${id}/matches?dateFrom=${seasonStart()}&dateTo=${day(Date.now())}&competitions=${COMPS.join(',')}&limit=100`, 'first')).aggregations; if (g && Number.isFinite(g.minutesPlayed)) got = { mp: g.matchesOnPitch || 0, st: g.startingXI || 0, min: g.minutesPlayed, g: g.goals || 0, a: g.assists || 0, y: g.yellowCards || 0, r: (g.redCards || 0) + (g.yellowRedCards || 0) }; }
        } catch (e) { A.err = e.message.slice(0, 120); }
        x[k] = got; x[k + 'At'] = Date.now();
        if (got) { A.ok++; A.miss = 0; } else if ((A.miss = (A.miss || 0) + 1) >= 6 && !A.ok) A.off = Date.now() + 864e5;   // this plan doesn't give it: stop asking for a day
      });
    }
    return x;
  }
  function findPlayer(id) {
    let best = null;
    for (const c of COMPS) for (const [t, sq] of Object.entries(C.sq[c] || {})) { const p = sq.list.find(x => +x.id === id); if (p && (!best || sq.at > best.at)) best = { p, t: +t, at: sq.at }; }
    if (!best) for (const [t, sq] of Object.entries(C.one || {})) { const p = sq.list?.find(x => +x.id === id); if (p) best = { p, t: +t, at: sq.at }; }
    if (!best) for (const c of COMPS) { const x = C.sc[c]?.nm?.[id]; if (x) { best = { p: { id, n: x[0], pos: '', nat: '', b: null }, t: +x[1], at: 0 }; break; } }
    return best;
  }
  function playerData(id, uid) {
    const f = findPlayer(id); if (!f) return null;
    const { p, t } = f, tm = M.teams[t] || null, comps = [];
    for (const c of COMPS) {
      const S = C.sc[c], x = S?.by?.[id], here = tm?.c.includes(c); if (!x && !here) continue;
      const row = db.tables?.[c]?.rows?.find(r => r[12] === t), o = { c, k: x ? 1 : 0, w: S ? 0 : 1, g: x?.[0] || 0, a: x?.[1] || 0, mp: x?.[2] || 0, pen: x?.[3] || 0, tg: here && row ? row[7] : null };
      if (x) { const all = Object.values(S.by); if (x[0]) o.rg = 1 + all.filter(y => y[0] > x[0]).length; if (x[1]) o.ra = 1 + all.filter(y => y[1] > x[1]).length; }
      comps.push(o);
    }
    for (const c of comps) if (scorersOld(c.c)) once('sc' + c.c, () => loadScorers(c.c));
    const more = askMore(id, ['sum', ...(p.no && p.mv && p.cu ? [] : ['rec'])]), ex = { ...(more.rec || {}), ...Object.fromEntries(['no', 'mv', 'cu', 'cs'].filter(k => p[k]).map(k => [k, p[k]])) };
    const kt = kitOf(tm?.f || '', t), ln = tm ? lastNext(t) : {};
    return { id, n: p.n, pos: p.pos, nat: p.nat, b: p.b, age: age(p.b), ...ex, team: tm && { id: t, n: tm.n, k: { a: kt.a, b: kt.b, p: kt.p } }, comps, sum: more.sum || null, next: ln.next || null,
      ucl: tm?.c.includes('CL') ? fanCard?.(t, p.n, uid) || null : null, loading: ['prec', 'psum'].some(k => pending.has(k + id)) || comps.some(c => c.w && pending.has('sc' + c.c)) };
  }
  // the season in one line, for the comparison and the shared picture; null = our data doesn't count it for this player
  function totals(d) {
    const k = d.comps.filter(c => c.k), S = d.sum, U = d.ucl?.sum, has = k.length || S, sum = x => k.reduce((s, c) => s + c[x], 0), cl = d.comps.find(c => c.c === 'CL');
    const g = Math.max(sum('g'), S?.g || 0), a = has ? Math.max(sum('a'), S?.a || 0) : null, mp = has ? Math.max(sum('mp'), S?.mp || 0) || null : null;
    const main = k.filter(c => c.tg && c.g && c.g <= c.tg), wait = d.comps.some(c => c.w);
    return { g: wait && !has ? null : g, a, mp, ga: a == null ? null : g + a, pen: has ? sum('pen') : null, gpm: g && mp ? Math.round(g / mp * 100) / 100 : has ? 0 : null,   // gpm: of the two numbers that are shown
      sh: main.length ? Math.round(main.reduce((s, c) => s + c.g, 0) / main.reduce((s, c) => s + c.tg, 0) * 100) : has ? 0 : null, cl: cl && !cl.w ? cl.g : null, min: U && !d.ucl.miss ? U.min : null };
  }
  // ---------- find a player by name ----------
  let IDX = null, idxKey = '';
  function playerIndex() {
    const key = [C.at, ...COMPS.map(c => C.sc[c]?.at || 0)].join(); if (IDX && key === idxKey) return IDX;
    const by = new Map(), pop = id => COMPS.reduce((s, c) => { const x = C.sc[c]?.by?.[id]; return s + (x ? x[0] * 1.2 + x[1] : 0); }, 0);
    for (const c of COMPS) for (const [t, sq] of Object.entries(C.sq[c] || {})) for (const p of sq.list) { const o = by.get(+p.id); if (!o || sq.at > o.at) by.set(+p.id, { id: +p.id, n: p.n, t: +t, pos: p.pos, at: sq.at }); }
    for (const c of COMPS) for (const [id, x] of Object.entries(C.sc[c]?.nm || {})) if (!by.has(+id)) by.set(+id, { id: +id, n: x[0], t: +x[1], pos: '', at: 0 });
    IDX = [...by.values()].map(p => PF.prep({ ...p, pop: pop(p.id) + (M.teams[p.t]?.c.includes('CL') ? 0.5 : 0) })); idxKey = key; return IDX;
  }
  app.post('/api/player/find', (req, res) => {
    const a = auth(req, res); if (!a) return;
    if (!KEY) return res.json({ enabled: false, list: [] });
    const q = String(req.body.q || '').slice(0, 40).trim(), not = +req.body.not || 0, all = playerIndex();
    const list = (q ? PF.find(all, q, 13) : [...all].sort((x, y) => y.pop - x.pop).slice(0, 13)).filter(p => p.id !== not).slice(0, 12);
    res.json({ enabled: true, q, list: list.map(p => { const t = M.teams[p.t], k = kitOf(t?.f || '', p.t); return [p.id, p.n, t?.n || '', { a: k.a, b: k.b, p: k.p }, p.pos]; }) });
  });
  // what the picture of a player, or of two, needs (the picture itself: share.js)
  function shareData(ids, uid, career) {   // career: two careers side by side instead of this season
    const D = ids.map(id => playerData(+id || 0, uid)); if (D.some(d => !d) || (ids.length === 2 && +ids[0] === +ids[1])) return null;
    if (career) { const L = D.map(d => { const c = careerOf(d).car, x = c?.tt || []; return { n: d.n, t: d.team?.n || '', k: d.team?.k || null, no: d.no || null, g: x[1] ?? null, a: x[2] ?? null, mp: x[0] ?? null, tr: c?.k ? c.k.all : null, lg: c?.k ? c.k.lg : null }; }); return L.some(x => x.g != null || x.tr != null) ? L : null; }
    return D.map(d => ({ n: d.n, t: d.team?.n || '', k: d.team?.k || null, no: d.no || null, pos: d.pos || d.ucl?.pos || '', age: d.age, ...totals(d), best: d.comps.filter(c => c.rg && c.rg <= 10).sort((x, y) => x.rg - y.rg)[0] || null }));
  }
  // ---------- career and trophies, from Wikipedia (wiki.js) ----------
  const WP = require('./wiki').P, WIKI = require('./wiki')({ db, save: saveAll }), kitKnown = n => { const k = kitOf(n, 0); return k.t ? { a: k.a, b: k.b, p: k.p } : 0; };
  const HLP = require('./hlplayer')({ db, save: saveAll, hl, P: WP, top: () => [...playerIndex()].sort((a, b) => b.pop - a.pop).slice(0, 3000).map(p => ({ id: p.id, name: p.n, get born() { return findPlayer(p.id)?.p.b || null; }, get title() { return db.wiki['p' + p.id]?.t; } })) });
  // his trophies in a few numbers, for the comparison: all · leagues · Champions League · World Cup · others with his country · Ballon d'Or
  const sums = x => {
    const n = f => x.tr.reduce((s, [t, y]) => s + (f(t, WP.size(t)) ? y.length : 0), 0);
    return { all: n(() => true), lg: n((t, z) => z === 80), cl: n(t => t === 'Champions League'), wc: n(t => t === 'World Cup'), ct: n((t, z) => [95, 86, 84, 83].includes(z)), bo: x.aw.find(a => /^ballon d.or$/i.test(a[0]))?.[1].length || 0 };
  };
  const careerOf = d => {
    const w = WIKI.player(d.id, d.n, d.b), x = w.d, H = w.wait ? null : HLP.get(d.id, d.n, d.b, x?.t), h = H?.d, wt = x?.tt || null;   // (first his article: its title is the better name to search for)
    const full = h?.g && (!wt || h.g > wt[0] * 0.85) ? h : null;   // a list with holes in it isn't used
    const tt = full ? [Math.max(full.g, wt?.[0] || 0), Math.max(full.o, wt?.[1] || 0), full.a, d.pos === 'GK' ? full.c : null] : wt ? [wt[0], wt[1], null, null] : null;
    const more = { ...(h?.mv && !d.mv ? { mv: h.mv } : {}), ...(h?.cu && !d.cu ? { cu: h.cu } : {}), ...(h ? { hl: 1 } : {}), ...(H?.wait ? { hlw: 1 } : {}) };
    if (!x && !tt) return { ...more, carw: w.wait ? 1 : 0 };
    return { ...more, car: { tr: x?.tr || [], aw: x?.aw || [], cl: (x?.cl || []).map(c => [...c, kitKnown(c[0])]), nt: x?.nt || null, tt, k: x ? sums(x) : null, w: x ? 1 : 0, h: full ? 1 : 0 } };
  };
  app.get('/health/wiki', (req, res) => res.json({ ...WIKI.health(), highlightly: HLP.health() }));   // nothing personal: does Wikipedia answer, how many articles were found?
  app.post('/api/player', (req, res) => {
    const a = auth(req, res); if (!a) return;
    if (!KEY) return res.json({ enabled: false });
    const d = playerData(+req.body.id || 0, a.id); if (!d) return res.status(404).json({ error: 'player' });
    res.json({ enabled: true, ...d, tot: totals(d), ...careerOf(d) });
  });
  app.get('/health/player', (req, res) => {   // nothing personal: which details does our football-data plan send?
    const all = COMPS.flatMap(c => Object.values(C.sq[c] || {}).flatMap(s => s.list)), n = k => all.filter(p => p[k]).length;
    res.json({ v: C.v || 1, players: all.length, number: n('no'), value: n('mv'), contract: n('cu'), born: n('b'), record: { asked: ask.rec.n, useful: ask.rec.ok, err: ask.rec.err }, season: { asked: ask.sum.n, useful: ask.sum.ok, err: ask.sum.err } });
  });
  app.get('/health/scorers', (req, res) => res.json(Object.fromEntries(COMPS.map(c => { const x = topPlayers(c); return [c, x && { at: new Date(x.at).toISOString(), players: Object.keys(C.sc[c].by).length, full: x.full, goals: x.g.slice(0, 3).map(p => `${p[1]} (${p[2]}) ${p[5]}`), assists: x.a.slice(0, 3).map(p => `${p[1]} (${p[2]}) ${p[5]}`) }]; }))));   // nothing personal: are the lists right on the live server?

  // the number football-data uses for a club known by name only (Fantasy's Champions League clubs come from another source)
  let names1 = null;
  function idByName(name) {
    if (!names1) names1 = new Map();
    if (names1.has(name)) return names1.get(name);
    const all = Object.entries(M.teams).filter(([, t]) => t.c.includes('CL')); if (!all.length) return null;
    const k = kitOf(name, 0).t; let hit = k ? all.filter(([, t]) => kitOf(t.f, 0).t === k || kitOf(t.n, 0).t === k) : [];
    if (hit.length !== 1) { const sc = all.map(x => [x, Math.max(like(name, x[1].f), like(name, x[1].n))]).filter(x => x[1]).sort((a, b) => b[1] - a[1]); hit = sc.length && (sc.length < 2 || sc[0][1] > sc[1][1]) ? [sc[0][0]] : []; }
    const id = hit.length ? +hit[0][0] : null; names1.set(name, id); return id;
  }
  const favOf = p => (p?.fav ? { ...p.fav, o: { n: !!p.fav.o?.n, l: !!(p.fav.o?.l || p.fav.o?.v), f: !!p.fav.o?.f } } : null);   // v: the old live score switch counts as line-ups and live board
  app.post('/api/myteam/club', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const fav = favOf(db.profile[a.id]), id = +(req.body.t || fav?.t || 0);
    if (!KEY) return res.json({ enabled: false });
    if (!id) return res.json({ enabled: true, fav: null });
    const d = clubData(id); if (!d) return res.status(400).json({ error: 'team' });
    const w = WIKI.club(id, d.team.f || d.team.n);
    res.json({ enabled: true, fav, ...d, ...(w.d?.tr.length ? { tr: w.d.tr } : w.wait ? { trw: 1 } : {}) });
  });

  // ---------- the app ----------
  const teamList = () => Object.entries(M.teams).map(([id, t]) => { const k = kitOf(t.f, +id); return [+id, t.n, t.t, t.c, { a: k.a, b: k.b, p: k.p }, t.f]; }).sort((a, b) => a[1].localeCompare(b[1]));
  function nextOf(id) {   // the next game in one line: o = the other club, h = at home, s = the score when it is being played
    const cs = M.teams[id]?.c || []; for (const c of cs) freshen(c); if (!cs.some(c => C.m[c])) return undefined;   // the lists aren't here yet
    const m = lastNext(id).next; if (!m) return null; const h = +m.h.id === +id;
    return { i: m.id, ko: m.ko, h, o: (h ? m.a : m.h).n, s: ['IN_PLAY', 'PAUSED'].includes(m.s) ? [m.sh ?? 0, m.sa ?? 0] : null };
  }
  app.post('/api/myteam', async (req, res) => {
    const a = auth(req, res); if (!a) return;
    const fav = favOf(db.profile[a.id]);
    const out = { enabled: !!KEY, lu: !!hl, fav, teams: req.body.list ? teamList() : undefined };
    if (fav?.t && req.body.lite) { const t = M.teams[fav.t]; out.team = t ? { id: fav.t, n: t.n, k: (k => ({ a: k.a, b: k.b, p: k.p }))(kitOf(t.f, fav.t)) } : null; out.nx = nextOf(fav.t); return res.json(out); }   // the club at the top of the Matches page
    if (fav?.t) {
      const tm = lastNext(fav.t), t = M.teams[fav.t];
      out.team = t ? { id: fav.t, n: t.n, f: t.f, c: t.c, k: (k => ({ a: k.a, b: k.b, p: k.p }))(kitOf(t.f, fav.t)) } : null;
      out.last = tm.last; out.next = tm.next;
      const lg = t?.c?.find(c => c !== 'CL'), r = lg && db.tables?.[lg]?.rows?.find(x => x[12] === +fav.t);
      out.pos = r ? { c: lg, p: r[0], pts: r[9], pl: r[3] } : null;
    }
    res.json(out);
  });
  app.post('/api/myteam/set', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const p = profile(a.id);
    const t = req.body.t == null ? null : +req.body.t;
    if (t && !M.teams[t]) return res.status(400).json({ error: 'team' });
    const o = req.body.o || {}, z = Number.isFinite(+req.body.z) ? Math.max(-720, Math.min(840, Math.round(+req.body.z))) : p.fav?.z ?? 300;
    if (p.fav?.t && p.fav.t !== t) dropFan(a.id, p.fav.t);
    if (!t) delete p.fav;
    else { p.fav = { t, o: { n: !!o.n, l: !!(o.l || o.v), f: !!o.f }, z }; addFan(a.id, t, p.fav.o); p.chat ??= true; }
    save(); res.json({ ok: true, fav: p.fav || null });
  });
  if (DEV) app.post('/api/myteam/dev', async (req, res) => {   // tests: move the clock and run the clock now
    const a = auth(req, res); if (!a) return;
    if (req.body.off != null) M.off = +req.body.off;
    if (req.body.reset) { M.sent = {}; M.tm = {}; db.lv = {}; }
    await tick(true); if (req.body.spend) await require('./live').test.spend(+req.body.spend);
    res.json({ ok: true, now: now(), teams: Object.keys(M.teams).length, fans: [...fans].map(([k, v]) => [k, v.size]), jobs: jobs.length, m: Object.keys(M.m).length });
  });
  // the club's next match, when it starts in the next 24 hours (for the daily message)
  function todayLine(uid, p) {
    const id = +p.fav?.t, m = Object.values(M.m).filter(x => (+x.h.id === id || +x.a.id === id) && x.ko > now() && x.ko < now() + 24 * 3600e3 && ['TIMED', 'SCHEDULED'].includes(x.s)).sort((a, b) => a.ko - b.ko)[0];
    return m ? { h: m.h.n, a: m.a.n, c: CN[m.c] || '', t: clock(m.ko, p.fav.z) } : null;
  }
  function soon() {   // the next match of each club in the coming 24 hours, for those who want to hear about it
    const at = new Map(); for (const x of Object.values(M.m)) if (x.ko > now() && x.ko < now() + 24 * 3600e3 && ['TIMED', 'SCHEDULED'].includes(x.s)) for (const id of [+x.h.id, +x.a.id]) if (!(at.get(id) < x.ko)) at.set(id, x.ko);
    return (uid, p) => (p.fav?.o?.n ? at.get(+p.fav.t) || null : null);
  }
  const team = id => { const t = M.teams[id]; if (!t) return null; const k = kitOf(t.f, +id); return { t: +id, n: t.n, k: { a: k.a, b: k.b, p: k.p } }; };
  // help for a prediction: the place in this competition, the last five games and the top scorer of both clubs
  function matchHelp(hid, aid, comp) {
    const one = id => {
      const t = M.teams[id]; if (!t) return null; for (const c of t.c) if (!C.m[c]) freshen(c);
      const r = db.tables?.[comp]?.rows?.find(x => x[12] === +id), last = gamesOf(id).filter(m => DONE.includes(m.s) && m.sh != null).slice(-5), sum = new Map();
      for (const c of t.c) for (const [pid, x] of Object.entries(C.sc[c]?.nm || {})) if (+x[1] === +id) { const g = C.sc[c].by[pid][0]; if (g) sum.set(pid, [x[0], (sum.get(pid)?.[1] || 0) + g]); }
      const top = [...sum].sort((a, b) => b[1][1] - a[1][1])[0];
      return { p: r?.[3] ? r[0] : null, pts: r?.[3] ? r[9] : null, gf: r?.[3] ? r[7] : null, ga: r?.[3] ? r[8] : null, top: top ? [top[1][0], top[1][1], +top[0]] : null,
        form: last.map(m => { const me = +m.h.id === +id, a = me ? m.sh : m.sa, b = me ? m.sa : m.sh; return [a > b ? 'W' : a < b ? 'L' : 'D', me ? m.a.n : m.h.n, a, b]; }) };
    };
    return { h: one(hid), a: one(aid) };
  }
  const sync = uid => { const p = db.profile[uid]; if (p?.fav?.t) addFan(uid, p.fav.t, p.fav.o); };   // the switches in /settings changed
  return { live: LIVE, sync, shareData, matchHelp, tick, todayLine, soon, team, idByName, on: () => !!KEY && Object.keys(M.teams).length > 0, fd: KEY ? fdLow : null };
};
