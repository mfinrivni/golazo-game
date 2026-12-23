// My team: a player follows one club and chooses which messages the bot sends about it.
// Everything is off until the player switches it on:
//   n  next match, an hour before kick-off
//   l  line-ups, when they're announced (Highlightly, about 40 minutes before kick-off)
//   v  live score: one message that the bot keeps updating during the game
//   f  full time: the final score and the team's place in the table
// Fixtures, scores and tables come from football-data.org (free plan: no daily limit, scores a few minutes behind).
// Each match is fetched once and shared by every fan, so the cost doesn't grow with the number of players.
const { InputFile } = require('grammy'), card = require('./lineupcard');
module.exports = function ({ app, auth, db, save: saveAll, store, bot, InlineKeyboard, WEBAPP_URL, kitOf, hl, tables, DEV, profile, BOT, tell }) {
  const save = () => { void db.mt; saveAll(); };   // reading db.mt marks the row as changed for the store
  const KEY = (process.env.FOOTBALL_DATA_KEY || '').trim();
  const URL_ = (process.env.FOOTBALL_DATA_URL || 'https://api.football-data.org/v4').replace(/\/$/, '');
  const COMPS = ['PL', 'PD', 'SA', 'BL1', 'FL1', 'CL'];
  const HLQ = { PL: 'countryName=England', PD: 'countryName=Spain', SA: 'countryName=Italy', BL1: 'countryName=Germany', FL1: 'countryName=France', CL: 'leagueName=UEFA%20Champions%20League' };
  const LU_RESERVE = 35;   // line-ups only while Fantasy still has this many Highlightly requests left today
  const M = (db.mt ||= {});
  M.teams ||= {}; M.m ||= {}; M.sent ||= {}; M.live ||= {}; M.tm ||= {};
  const HLC = new Map();   // Highlightly match lists by query and day (memory only)
  const now = () => Date.now() + (DEV ? M.off || 0 : 0);

  // ---------- football-data, one call at a time (10 calls a minute is shared with the tables and the predictor) ----------
  let chain = Promise.resolve(), last = 0;
  const fd = path => (chain = chain.catch(() => {}).then(async () => {
    const wait = last + 6500 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
    last = Date.now();
    const r = await fetch(URL_ + path, { headers: { 'X-Auth-Token': KEY } });
    if (!r.ok) throw new Error(`football-data ${r.status} ${(await r.text()).slice(0, 100)}`);
    return r.json();
  }));

  // ---------- who follows whom ----------
  const fans = new Map();   // team id -> Set of player ids
  const addFan = (uid, t) => { if (t) (fans.get(+t) || fans.set(+t, new Set()).get(+t)).add(String(uid)); };
  const dropFan = (uid, t) => { fans.get(+t)?.delete(String(uid)); };
  const oldFav = [];
  store.scan('profile', (id, p) => { if (p.fav?.t) addFan(id, p.fav.t); else if (typeof p.fav === 'string') oldFav.push(id); });
  for (const id of oldFav) { const p = db.profile[id]; p.fclub = p.fav; delete p.fav; }   // the profile's favourite club used to share this field
  if (oldFav.length) saveAll();
  const fansOf = (m, k) => { const out = []; for (const t of [m.h.id, m.a.id]) for (const uid of fans.get(+t) || []) { const p = db.profile[uid]; if (p?.chat !== false && !p?.noRemind && p?.fav?.t === +t && p.fav.o?.[k]) out.push([uid, p, +t]); } return out; };

  // ---------- clubs and fixtures ----------
  async function loadTeams() {
    const teams = {};
    for (const c of COMPS) {
      const j = await fd(`/competitions/${c}/teams`);
      for (const x of j.teams || []) { const t = teams[x.id] ||= { n: x.shortName || x.name, f: x.name, t: x.tla || '', c: [] }; t.c.push(c); }
    }
    if (Object.keys(teams).length > 40) { M.teams = teams; M.tAt = Date.now(); save(); }
  }
  const day = (ms, d = 0) => new Date(ms + d * 864e5).toISOString().slice(0, 10);
  const mapM = x => ({ id: x.id, c: x.competition?.code, ko: Date.parse(x.utcDate), s: x.status, min: x.minute ?? null, h: { id: x.homeTeam?.id, n: x.homeTeam?.shortName || x.homeTeam?.name || '?' }, a: { id: x.awayTeam?.id, n: x.awayTeam?.shortName || x.awayTeam?.name || '?' }, sh: x.score?.fullTime?.home ?? null, sa: x.score?.fullTime?.away ?? null, st: x.stage || null });
  async function loadMatches() {
    const j = await fd(`/matches?competitions=${COMPS.join(',')}&dateFrom=${day(now(), -1)}&dateTo=${day(now(), 6)}`);
    for (const x of j.matches || []) { if (!x.homeTeam?.id || !x.awayTeam?.id) continue; const m = mapM(x); M.m[m.id] = { ...M.m[m.id], ...m }; }
    for (const [id, m] of Object.entries(M.m)) if (now() - m.ko > 2 * 864e5) { delete M.m[id]; delete M.sent[id]; delete M.live[id]; }
    M.mAt = Date.now(); save();
  }
  const followed = m => fans.get(+m.h.id)?.size || fans.get(+m.a.id)?.size;
  const hot = m => followed(m) && now() > m.ko - 75 * 60e3 && now() < m.ko + 3.5 * 3600e3 && !['FINISHED', 'AWARDED', 'CANCELLED', 'POSTPONED'].includes(m.s);

  // ---------- messages ----------
  const T = {
    en: { next: '⏰ {h} vs {a} kicks off in 1 hour ({c}, {t}).', lu: '📋 Line-ups · {h} vs {a}', bench: 'Bench', live: '🔴 LIVE · {c}', ht: 'Half-time', h1: '1st half', h2: '2nd half', fin: '🏁 Full time', goal: '⚽ {t} score! {s}', ft: '🏁 Full time · {c}\n{h} {sh}–{sa} {a}', pos: '📊 {t} are {p} in {c} with {pts} points.', post: '⚠️ {h} vs {a} has been postponed.', btn: '⚽ Open Golazo', ord: n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th') },
    ru: { next: '⏰ {h} – {a}: начало через час ({c}, {t}).', lu: '📋 Составы · {h} – {a}', bench: 'Запас', live: '🔴 LIVE · {c}', ht: 'Перерыв', h1: '1-й тайм', h2: '2-й тайм', fin: '🏁 Матч окончен', goal: '⚽ Гол! {t} · {s}', ft: '🏁 Матч окончен · {c}\n{h} {sh}–{sa} {a}', pos: '📊 {t}: {p} место в турнире «{c}», {pts} очк.', post: '⚠️ Матч {h} – {a} перенесён.', btn: '⚽ Открыть Golazo', ord: n => n + '-е' },
    uz: { next: '⏰ {h} – {a}: o‘yin 1 soatdan keyin boshlanadi ({c}, {t}).', lu: '📋 Tarkiblar · {h} – {a}', bench: 'Zaxira', live: '🔴 JONLI · {c}', ht: 'Tanaffus', h1: '1-bo‘lim', h2: '2-bo‘lim', fin: '🏁 O‘yin tugadi', goal: '⚽ Gol! {t} · {s}', ft: '🏁 O‘yin tugadi · {c}\n{h} {sh}–{sa} {a}', pos: '📊 {t} — «{c}»da {p}-o‘rin, {pts} ochko.', post: '⚠️ {h} – {a} o‘yini qoldirildi.', btn: '⚽ Golazo’ni ochish', ord: n => String(n) },
  };
  const CN = { PL: 'Premier League', PD: 'LaLiga', SA: 'Serie A', BL1: 'Bundesliga', FL1: 'Ligue 1', CL: 'Champions League' };
  const L = p => T[p?.lang] || T.en;
  const fill = (s, o) => s.replace(/\{(\w+)\}/g, (_, k) => (o[k] ?? ''));
  const clock = (ms, z) => { const d = new Date(ms + (Number.isFinite(z) ? z : 300) * 60e3); return `${String(d.getUTCHours()).padStart(2, '0')}:${String(d.getUTCMinutes()).padStart(2, '0')}`; };
  const kb = p => new InlineKeyboard().webApp(L(p).btn, WEBAPP_URL);
  const pause = () => new Promise(r => setTimeout(r, 45));
  async function send(uid, text, p) {
    try { const r = await bot.api.sendMessage(uid, text, { reply_markup: kb(p) }); return r?.message_id ?? null; }
    catch (e) { if (e.error_code === 403 && db.profile[uid]) { db.profile[uid].chat = false; save(); } return null; }
  }
  const board = (m, p) => {
    const l = L(p), st = m.s === 'PAUSED' ? l.ht : ['FINISHED', 'AWARDED'].includes(m.s) ? l.fin : m.min ? `${m.min}'` : now() - m.ko > 62 * 60e3 ? l.h2 : l.h1;
    const goals = (M.live[m.id]?.g || []).map(g => fill(l.goal, { t: g[0], s: g[1] })).join('\n');
    return `${fill(l.live, { c: CN[m.c] || '' })}\n\n${m.h.n}  ${m.sh ?? 0} – ${m.sa ?? 0}  ${m.a.n}\n⏱ ${st}${goals ? '\n\n' + goals : ''}`;
  };

  // ---------- line-ups from Highlightly ----------
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !/^(fc|cf|afc|ac|as|ss|ssc|us|rc|rcd|cd|ud|sc|sv|vfb|vfl|tsg|fsv|bc|club|calcio|de|of|the|1|04|05|1899|1907|1909|1910|1913|1846|1901|29)$/.test(w));
  const like = (a, b) => { const A = norm(a), B = norm(b); let s = 0; for (const w of A) if (B.some(v => v === w || (w.length >= 4 && (v.startsWith(w) || w.startsWith(v))))) s++; return s; };
  async function hlMatchId(m) {
    if (M.tm[m.id]) return M.tm[m.id];
    const key = `${HLQ[m.c]}|${day(m.ko)}`;
    let c = HLC.get(key);
    if (!c || (Date.now() - c.at > 30 * 60e3 && !c.list.some(x => Math.abs(x.ko - m.ko) < 20 * 60e3))) {
      const j = await hl.get(`/matches?${HLQ[m.c]}&date=${day(m.ko)}&limit=100`);
      c = { at: Date.now(), list: (j.data || []).map(x => ({ id: x.id, ko: Date.parse(x.date), h: x.homeTeam?.name, a: x.awayTeam?.name })) }; HLC.set(key, c);
    }
    let best = null, bs = 0;
    for (const x of c.list) { if (Math.abs(x.ko - m.ko) > 20 * 60e3) continue; const s = like(m.h.n, x.h) + like(M.teams[m.h.id]?.f, x.h) + like(m.a.n, x.a) + like(M.teams[m.a.id]?.f, x.a); if (s > bs) { bs = s; best = x; } }
    if (best && bs >= 2) { M.tm[m.id] = best.id; save(); return best.id; }
    return null;
  }
  const names = arr => (arr || []).map(p => p?.name).filter(Boolean);
  const people = arr => (arr || []).filter(p => p?.name).map(p => ({ n: p.name, no: p.number ?? null }));
  const xi = t => {   // rows from the keeper forward (Highlightly lists the keeper's row first; turned round if it ever comes last)
    const rows = t?.initialLineup || t?.startingXI || [], out = Array.isArray(rows[0]) ? rows.map(people).filter(r => r.length) : [people(rows)];
    return out.length > 1 && out[0].length > 1 && out.at(-1).length === 1 ? out.reverse() : out;
  };
  async function lineups(m) {
    const id = await hlMatchId(m); if (!id) return null;
    const r = await hl.get(`/lineups/${id}`), o = Array.isArray(r) ? r[0] : Array.isArray(r?.data) ? r.data[0] : r;
    const side = t => ({ f: t?.formation || '', xi: xi(t), b: names(t?.substitutes) });
    const H = side(o?.homeTeam), A = side(o?.awayTeam);
    return H.xi.flat().length >= 11 && A.xi.flat().length >= 11 ? { H, A } : null;
  }
  const luText = (m, lu, p, mine) => {
    const l = L(p), part = (n, s, full) => `${n}${s.f ? ` (${s.f})` : ''}:\n${s.xi.map(r => r.map(x => x.n).join(', ')).join('\n')}${full && s.b.length ? `\n${l.bench}: ${s.b.join(', ')}` : ''}`;
    const home = mine === +m.h.id, first = home ? part(m.h.n, lu.H, true) : part(m.a.n, lu.A, true), second = home ? part(m.a.n, lu.A, false) : part(m.h.n, lu.H, false);
    return `${fill(l.lu, { h: m.h.n, a: m.a.n })}\n\n${first}\n\n${second}`;
  };

  // ---------- line-ups as two pictures (own team first) in one post; text if pictures can't be drawn ----------
  const CAPL = {
    en: { t: '📋 <b>Line-ups: {h} vs {a}</b>\n🏆 {c} · ⏰ kick-off {k}', sw: '👉 Swipe to see {o}’s line-up' },
    ru: { t: '📋 <b>Составы: {h} – {a}</b>\n🏆 {c} · ⏰ начало в {k}', sw: '👉 Листай, чтобы увидеть состав соперника ({o})' },
    uz: { t: '📋 <b>Tarkiblar: {h} – {a}</b>\n🏆 {c} · ⏰ boshlanishi {k}', sw: '👉 Raqib tarkibini ko‘rish uchun suring ({o})' },
  };
  const hx = s => String(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  async function pic(m, lu, side, lang, cache) {
    const key = side + lang; if (cache.has(key)) return cache.get(key);
    const S = side === 'H' ? lu.H : lu.A, team = side === 'H' ? m.h : m.a, opp = side === 'H' ? m.a : m.h, k = kitOf(M.teams[team.id]?.f || team.n, team.id);
    const c = { buf: await card.draw({ team: team.n, opp: opp.n, comp: CN[m.c] || '', formation: S.f, rows: S.xi, bench: S.b, kit: { a: k.a, b: k.b, p: k.p }, lang, brand: BOT ? `Golazo Daily · @${BOT}` : 'Golazo Daily' }) };
    cache.set(key, c); return c;
  }
  async function sendLineups(m, lu, uid, p, mine, cache) {
    const lang = ['en', 'ru', 'uz'].includes(p.lang) ? p.lang : 'en', own = +mine === +m.h.id ? 'H' : 'A', oth = own === 'H' ? 'A' : 'H';
    try {
      const P = [await pic(m, lu, own, lang, cache), await pic(m, lu, oth, lang, cache)], C = CAPL[lang];
      const me = own === 'H' ? m.h : m.a, op = own === 'H' ? m.a : m.h, fo = own === 'H' ? lu.H.f : lu.A.f, ff = own === 'H' ? lu.A.f : lu.H.f;
      const caption = fill(C.t, { h: hx(m.h.n), a: hx(m.a.n), c: CN[m.c] || '', k: clock(m.ko, p.fav?.z) }) + `\n\n${hx(me.n)}${fo ? ': ' + fo : ''}\n${hx(op.n)}${ff ? ': ' + ff : ''}\n\n` + fill(C.sw, { o: hx(op.n) });
      const r = await bot.api.sendMediaGroup(uid, P.map((x, i) => ({ type: 'photo', media: x.id || new InputFile(x.buf, `lineup-${i + 1}.jpg`), ...(i ? {} : { caption, parse_mode: 'HTML' }) })));
      if (Array.isArray(r)) r.forEach((msg, i) => { const ph = msg?.photo?.at?.(-1); if (ph?.file_id) P[i].id = ph.file_id; });   // later fans get the uploaded pictures again
      return true;
    } catch (e) {
      if (e.error_code === 403) { if (db.profile[uid]) { db.profile[uid].chat = false; save(); } return false; }
      console.log('My team line-up pictures:', e.message);
      return !!(await send(uid, luText(m, lu, p, mine), p));
    }
  }

  // ---------- the clock ----------
  let busy = false;
  async function tick(force) {
    if (!KEY || busy) return; busy = true;
    try {
      if (!Object.keys(M.teams).length || Date.now() - (M.tAt || 0) > 7 * 864e5) await loadTeams();
      if (!fans.size) return;
      const anyHot = Object.values(M.m).some(hot);
      if (force || Date.now() - (M.mAt || 0) > (anyHot ? 60e3 : 15 * 60e3)) await loadMatches();
      for (const m of Object.values(M.m)) {
        if (!followed(m)) continue;
        const S = (M.sent[m.id] ||= {}), t = now();
        // line-ups: tried from 50 minutes before, every 7 minutes, up to 6 times
        if (!S.l && hl && t >= m.ko - 50 * 60e3 && t < m.ko + 20 * 60e3 && (S.lt || 0) < 6 && now() - (S.la || 0) > 7 * 60e3 && fansOf(m, 'l').length && hl.left() > LU_RESERVE) {
          S.la = now(); S.lt = (S.lt || 0) + 1; save();
          let lu = null; try { lu = await lineups(m); } catch (e) { console.log('My team line-ups:', e.message); }
          if (lu) { S.l = 1; save(); const cache = new Map(); for (const [uid, p, mine] of fansOf(m, 'l')) { await sendLineups(m, lu, uid, p, mine, cache); await pause(); } }
        }
        // live board: one message per fan, edited when something changes
        const on = ['IN_PLAY', 'PAUSED', 'FINISHED', 'AWARDED'].includes(m.s);
        if (on && !(['FINISHED', 'AWARDED'].includes(m.s) && !M.live[m.id])) {
          const Lv = (M.live[m.id] ||= { u: {}, g: [], key: '', sh: 0, sa: 0 });
          if ((m.sh ?? 0) + (m.sa ?? 0) > Lv.sh + Lv.sa) {   // goals since the last look
            for (let i = Lv.sh; i < (m.sh ?? 0); i++) Lv.g.push([m.h.n, `${i + 1}–${Lv.sa}`]);
            for (let i = Lv.sa; i < (m.sa ?? 0); i++) Lv.g.push([m.a.n, `${m.sh ?? 0}–${i + 1}`]);
          }
          Lv.sh = m.sh ?? 0; Lv.sa = m.sa ?? 0;
          const key = `${m.s}|${m.sh}|${m.sa}|${m.min || ''}`;
          const changed = key !== Lv.key; Lv.key = key;
          for (const [uid, p] of fansOf(m, 'v')) {
            const mid = Lv.u[uid];
            if (!mid) { if (['FINISHED', 'AWARDED'].includes(m.s)) continue; Lv.u[uid] = await send(uid, board(m, p), p) || -1; await pause(); }
            else if (changed && mid > 0) { try { await bot.api.editMessageText(uid, mid, board(m, p), { reply_markup: kb(p) }); } catch (e) { if (!/not modified/i.test(e.description || e.message || '')) console.log('My team live:', e.message); } await pause(); }
          }
          save();
          if (['FINISHED', 'AWARDED'].includes(m.s)) M.live[m.id] = { done: 1, u: {}, g: Lv.g, key: Lv.key, sh: Lv.sh, sa: Lv.sa };
        }
        // full time: score and place in the table (the table is refreshed first; up to 20 minutes for it to catch up)
        if (!S.f && ['FINISHED', 'AWARDED'].includes(m.s) && fansOf(m, 'f').length) {
          S.ft ||= now();
          const tb = m.c && tables ? await tables.refreshOne(m.c, DEV && M.off ? 0 : undefined) : null, row = id => tb?.rows?.find(r => r[12] === +id);
          const fresh = [m.h.id, m.a.id].every(id => { const r = row(id); return !r || !S.pg || r[3] > (S.pg[id] ?? -1); });
          if (fresh || now() - S.ft > 20 * 60e3 || !tb?.rows?.length || m.st !== 'LEAGUE_STAGE' && m.st !== 'REGULAR_SEASON') {
            S.f = 1; save();
            for (const [uid, p, mine] of fansOf(m, 'f')) {
              const l = L(p), r = row(mine), name = +mine === +m.h.id ? m.h.n : m.a.n;
              const pos = r && (m.st === 'LEAGUE_STAGE' || m.st === 'REGULAR_SEASON') ? '\n' + fill(l.pos, { t: name, p: l.ord(r[0]), c: CN[m.c], pts: r[9] }) : '';
              tell(uid, 'club', fill(l.ft, { c: CN[m.c] || '', h: m.h.n, a: m.a.n, sh: m.sh ?? 0, sa: m.sa ?? 0 }) + pos, { key: 'ft:' + m.id });   // in the next daily message
            }
          }
        }
        // remember games played before kick-off, to know when the table has caught up
        if (!S.pg && t < m.ko && tables && db.tables?.[m.c]?.rows) { S.pg = {}; for (const id of [m.h.id, m.a.id]) { const r = db.tables[m.c].rows.find(x => x[12] === +id); if (r) S.pg[id] = r[3]; } }
        if (!S.p && m.s === 'POSTPONED') { S.p = 1; save(); for (const [uid, p] of fansOf(m, 'n')) tell(uid, 'club', fill(L(p).post, { h: m.h.n, a: m.a.n }), { key: 'post:' + m.id }); }
      }
      save();
    } catch (e) { console.log('⚠️  My team:', e.message); }
    finally { busy = false; }
  }
  if (KEY) { setTimeout(() => tick(), 15000); setInterval(() => tick(), 30e3).unref?.(); }

  // ---------- a team's last and next match, for the screen (cached 3 hours per team) ----------
  async function teamMatches(id) {
    const c = M.tc?.[id]; if (c && Date.now() - c.at < 3 * 3600e3) return c;
    try {
      const j = await fd(`/teams/${id}/matches?dateFrom=${day(Date.now(), -28)}&dateTo=${day(Date.now(), 28)}`);
      const ms = (j.matches || []).filter(x => x.homeTeam?.id && x.awayTeam?.id).map(mapM).sort((a, b) => a.ko - b.ko);
      const out = { at: Date.now(), last: ms.filter(m => ['FINISHED', 'AWARDED'].includes(m.s)).at(-1) || null, next: ms.find(m => m.ko > Date.now() && !['FINISHED', 'AWARDED', 'CANCELLED'].includes(m.s)) || null };
      (M.tc ||= {})[id] = out; save(); return out;
    } catch (e) { return c || { last: null, next: null }; }
  }

  // ---------- the Club page: results, fixtures, squad and each player's goals and assists ----------
  // Squads (football-data /teams/{id}) are kept a day; scorer lists (goals, assists, games) per competition 6 hours.
  // Requests go through the same one-at-a-time queue, so a club nobody looked at yet fills in over ~20 seconds:
  // the page shows what is ready and asks again.
  M.sq ||= {}; M.sc ||= {}; M.cm ||= {};
  const posOf = s => /keep|goal/i.test(s) ? 'GK' : /back|defen/i.test(s) ? 'DEF' : /mid/i.test(s) ? 'MID' : /wing|forw|strik|offen|attack/i.test(s) ? 'FWD' : 'MID';
  const age = dob => { const t = Date.parse(dob); return t ? Math.floor((Date.now() - t) / 31557600000) : null; };
  const pending = new Set();
  const once = (key, fn) => { if (pending.has(key)) return; pending.add(key); fn().catch(e => console.log('My club:', e.message)).finally(() => pending.delete(key)); };
  function clubData(id) {
    const t = M.teams[id]; if (!t) return null;
    if (Date.now() - (M.sq[id]?.at || 0) > 864e5) once('sq' + id, async () => {
      const j = await fd(`/teams/${id}`);
      M.sq[id] = { at: Date.now(), coach: j.coach?.name || null, venue: j.venue || null, list: (j.squad || []).map(p => ({ id: p.id, n: p.name, pos: posOf(p.position || ''), nat: p.nationality || '', age: age(p.dateOfBirth), no: p.shirtNumber ?? null })) };
      save();
    });
    for (const c of t.c) if (Date.now() - (M.sc[c]?.at || 0) > 6 * 3600e3) once('sc' + c, async () => {
      const j = await fd(`/competitions/${c}/scorers?limit=500`), by = {};
      for (const s of j.scorers || []) if (s.player?.id) by[s.player.id] = [s.goals || 0, s.assists || 0, s.playedMatches || 0, s.penalties || 0];
      M.sc[c] = { at: Date.now(), by }; save();
    });
    if (Date.now() - (M.cm[id]?.at || 0) > 3 * 3600e3) once('cm' + id, async () => {
      const j = await fd(`/teams/${id}/matches?dateFrom=${day(Date.now(), -60)}&dateTo=${day(Date.now(), 60)}`);
      const ms = (j.matches || []).filter(x => x.homeTeam?.id && x.awayTeam?.id).map(mapM).sort((a, b) => a.ko - b.ko);
      M.cm[id] = { at: Date.now(), res: ms.filter(m => ['FINISHED', 'AWARDED'].includes(m.s)).slice(-6).reverse(), fix: ms.filter(m => m.ko > Date.now() - 3 * 3600e3 && !['FINISHED', 'AWARDED', 'CANCELLED'].includes(m.s)).slice(0, 6) };
      save();
    });
    const sq = M.sq[id], cm = M.cm[id];
    const squad = sq ? sq.list.map(p => {
      const st = [0, 0, 0, 0]; let seen = 0; for (const c of t.c) { const x = M.sc[c]?.by?.[p.id]; if (x) { seen = 1; for (let i = 0; i < 4; i++) st[i] += x[i]; } }
      return { ...p, g: st[0], a: st[1], mp: st[2] || null, pen: st[3], s: seen };   // s: 1 = he is in a scorer list, so games and assists are known
    }) : null;
    const lg = t.c.find(c => c !== 'CL'), r = lg && db.tables?.[lg]?.rows?.find(x => x[12] === +id);
    return {
      team: { id, n: t.n, f: t.f, c: t.c, k: (k => ({ a: k.a, b: k.b, p: k.p }))(kitOf(t.f, id)) },
      pos: r ? { c: lg, p: r[0], pts: r[9], pl: r[3], w: r[4], d: r[5], l: r[6], gf: r[7], ga: r[8], form: r[10] } : null,
      res: cm?.res || null, fix: cm?.fix || null, squad, coach: sq?.coach || null, venue: sq?.venue || null,
      loading: !sq || !cm || t.c.some(c => !M.sc[c]),
    };
  }
  app.post('/api/myteam/club', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const fav = db.profile[a.id]?.fav || null, id = +(req.body.t || fav?.t || 0);
    if (!KEY) return res.json({ enabled: false });
    if (!id) return res.json({ enabled: true, fav: null });
    const d = clubData(id); if (!d) return res.status(400).json({ error: 'team' });
    res.json({ enabled: true, fav, ...d });
  });

  // ---------- the app ----------
  const teamList = () => Object.entries(M.teams).map(([id, t]) => { const k = kitOf(t.f, +id); return [+id, t.n, t.t, t.c, { a: k.a, b: k.b, p: k.p }]; }).sort((a, b) => a[1].localeCompare(b[1]));
  app.post('/api/myteam', async (req, res) => {
    const a = auth(req, res); if (!a) return;
    const p = db.profile[a.id] || {}, fav = p.fav || null;
    const out = { enabled: !!KEY, lu: !!hl, fav, teams: req.body.list ? teamList() : undefined };
    if (fav?.t && req.body.lite) { const t = M.teams[fav.t]; out.team = t ? { id: fav.t, n: t.n, k: (k => ({ a: k.a, b: k.b, p: k.p }))(kitOf(t.f, fav.t)) } : null; return res.json(out); }   // the Fantasy page card
    if (fav?.t) {
      // wait at most 4 seconds (the football-data queue can be busy); otherwise use the matches already known
      const known = Object.values(M.m).filter(m => +m.h.id === +fav.t || +m.a.id === +fav.t).sort((x, y) => x.ko - y.ko);
      const quick = { last: known.filter(m => ['FINISHED', 'AWARDED'].includes(m.s)).at(-1) || null, next: known.find(m => m.ko > Date.now() && !['FINISHED', 'AWARDED', 'CANCELLED'].includes(m.s)) || null };
      const tm = await Promise.race([teamMatches(fav.t), new Promise(r => setTimeout(() => r(M.tc?.[fav.t] || quick), 4000))]), t = M.teams[fav.t];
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
    else { p.fav = { t, o: { n: !!o.n, l: !!o.l, v: !!o.v, f: !!o.f }, z }; addFan(a.id, t); p.chat ??= true; }
    save(); res.json({ ok: true, fav: p.fav || null });
  });
  if (DEV) app.post('/api/myteam/dev', async (req, res) => {   // tests: move the clock and run the clock now
    const a = auth(req, res); if (!a) return;
    if (req.body.off != null) M.off = +req.body.off;
    if (req.body.reset) { M.sent = {}; M.live = {}; M.tm = {}; HLC.clear(); }
    await tick(true); res.json({ ok: true, now: now(), teams: Object.keys(M.teams).length, fans: [...fans].map(([k, v]) => [k, v.size]), m: Object.keys(M.m).length });
  });
  // the club's next match, when it starts in the next 24 hours (for the daily message)
  function todayLine(uid, p) {
    const id = +p.fav?.t, m = Object.values(M.m).filter(x => (+x.h.id === id || +x.a.id === id) && x.ko > now() && x.ko < now() + 24 * 3600e3 && ['TIMED', 'SCHEDULED'].includes(x.s)).sort((a, b) => a.ko - b.ko)[0];
    return m ? { h: m.h.n, a: m.a.n, c: CN[m.c] || '', t: clock(m.ko, p.fav.z) } : null;
  }
  const team = id => { const t = M.teams[id]; if (!t) return null; const k = kitOf(t.f, +id); return { t: +id, n: t.n, k: { a: k.a, b: k.b, p: k.p } }; };
  return { tick, todayLine, team, on: () => !!KEY && Object.keys(M.teams).length > 0, fd: KEY ? fd : null };
};
