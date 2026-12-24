// My team: a player follows one club and chooses which messages the bot sends about it.
// Everything is off until the player switches it on:
//   n  next match, an hour before kick-off
//   l  line-ups, when they're announced (Highlightly, about 40 minutes before kick-off)
//   v  live score: one message that the bot keeps updating during the game
//   f  full time: the final score and the team's place in the table
// Fixtures, scores and tables come from football-data.org (free plan: no daily limit, scores a few minutes behind).
// Each match is fetched once and shared by every fan, so the cost doesn't grow with the number of players.
const { InputFile } = require('grammy'), card = require('./lineupcard'), PF = require('./playerfind');
module.exports = function ({ app, auth, db, save: saveAll, store, bot, InlineKeyboard, WEBAPP_URL, kitOf, hl, tables, DEV, profile, BOT, tell, out, clAssists, fanCard }) {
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
  // two lines: live scores, line-ups and results first; club pages and squads only when nobody else is waiting
  const hi = [], lo = []; let pumping = false, last = 0;
  async function pump() {
    if (pumping) return; pumping = true;
    while (hi.length || lo.length) {
      const wait = last + 6500 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
      const j = hi.shift() || lo.shift(); last = Date.now();
      try {
        const r = await fetch(URL_ + j.path, { headers: { 'X-Auth-Token': KEY }, signal: AbortSignal.timeout(25000) });
        if (!r.ok) throw new Error(`football-data ${r.status} ${(await r.text()).slice(0, 100)}`);
        j.ok(await r.json());
      } catch (e) { j.no(e); }
    }
    pumping = false;
  }
  const fd = (path, low) => new Promise((ok, no) => { low === 'first' ? lo.unshift({ path, ok, no }) : (low ? lo : hi).push({ path, ok, no }); pump(); });
  const fdLow = path => fd(path, true);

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
  // One request per competition brings every club's name and squad, another one every game, a third one the scorers:
  // about 80 requests a day for all the clubs together, however many people open however many pages.
  const C = (db.mtc ||= {}); C.sq ||= {}; C.m ||= {}; C.sc ||= {};   // each competition is its own row in the database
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
      if (Object.keys(sq).length) db.mtc.sq[c] = sq;
    }
    if (Object.keys(teams).length > 40) { M.teams = teams; M.tAt = db.mtc.at = Date.now(); db.mtc.v = 2; names1 = null; save(); }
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
  async function send(uid, text, p) {
    try { const r = await out.one(() => bot.api.sendMessage(uid, text, { reply_markup: kb(p) })); return r?.message_id ?? null; }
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
      const r = await out.one(() => bot.api.sendMediaGroup(uid, P.map((x, i) => ({ type: 'photo', media: x.id || new InputFile(x.buf, `lineup-${i + 1}.jpg`), ...(i ? {} : { caption, parse_mode: 'HTML' }) }))));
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
      if (!Object.keys(M.teams).length || Date.now() - (M.tAt || 0) > 7 * 864e5) await loadTeams();   // (club pages refresh it daily, see warm)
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
          if (lu) { S.l = 1; save(); const cache = new Map(), rest = [], had = new Set();
            for (const f of fansOf(m, 'l')) { const g = f[1].lang || 'en'; if (had.has(g)) { rest.push(f); continue; } had.add(g); await sendLineups(m, lu, ...f, cache); }   // the first fan of each language uploads the pictures, the others get them again
            await out.bulk(rest, ([uid, p, mine]) => sendLineups(m, lu, uid, p, mine, cache)); }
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
          const watching = fansOf(m, 'v'), key = `${m.s}|${m.sh}|${m.sa}|${watching.length > 800 ? '' : m.min || ''}`;   // Telegram allows about 30 messages a second: with many fans only goals and breaks are updated, not every minute
          const changed = key !== Lv.key; Lv.key = key;
          await out.bulk(watching, async ([uid, p]) => {
            const mid = Lv.u[uid];
            if (!mid) { if (['FINISHED', 'AWARDED'].includes(m.s)) return; Lv.u[uid] = await send(uid, board(m, p), p) || -1; }
            else if (changed && mid > 0) { try { await out.one(() => bot.api.editMessageText(uid, mid, board(m, p), { reply_markup: kb(p) })); } catch (e) { if (!/not modified/i.test(e.description || e.message || '')) console.log('My team live:', e.message); } }
          });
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

  // ---------- club pages: any club's results, fixtures, squad and each player's goals and assists ----------
  const DONE = ['FINISHED', 'AWARDED'], pending = new Set(), fails = {};
  const once = (key, fn) => {
    if (pending.has(key) || (fails[key] || 0) > Date.now()) return; pending.add(key);
    fn().then(() => { delete fails[key]; }, e => { fails[key] = Date.now() + 10 * 60e3; console.log('Club pages:', e.message); }).finally(() => pending.delete(key));
  };
  async function loadGames(c) {
    const j = await fdLow(`/competitions/${c}/matches`), from = Date.now() - 75 * 864e5, to = Date.now() + 75 * 864e5;
    const list = (j.matches || []).filter(x => x.homeTeam?.id && x.awayTeam?.id).map(x => ({ ...mapM(x), c })).filter(m => m.ko > from && m.ko < to);
    db.mtc.m[c] = { at: Date.now(), list }; saveAll();
  }
  async function loadScorers(c) {
    const j = await fdLow(`/competitions/${c}/scorers?limit=500`), by = {}, nm = {};
    for (const s of j.scorers || []) if (s.player?.id) { by[s.player.id] = [s.goals || 0, s.assists || 0, s.playedMatches || 0, s.penalties || 0]; nm[s.player.id] = [s.player.name || '?', s.team?.id || 0, s.team?.shortName || s.team?.name || '']; }
    if (!Object.keys(by).length && Object.keys(C.sc[c]?.by || {}).length) throw new Error(`no scorers for ${c}`);   // an empty answer never wipes a good list
    db.mtc.sc[c] = { at: Date.now(), by, nm }; saveAll();
  }
  // every 6 hours, and soon after a game of this competition has finished
  const scorersOld = c => { const x = C.sc[c]; if (!x?.nm) return true; const t = Date.now(), age = t - x.at; return age > 6 * 3600e3 || (age > 45 * 60e3 && (C.m[c]?.list || []).some(m => DONE.includes(m.s) && m.ko + 115 * 60e3 > x.at - 90 * 60e3 && m.ko < t)); };
  // games change more often on match days
  const gamesOld = c => { const x = C.m[c]; if (!x) return true; const t = Date.now(), on = x.list.some(m => m.ko < t && m.ko > t - 5 * 3600e3 && !DONE.includes(m.s)); return t - x.at > (on ? 20 * 60e3 : 3 * 3600e3); };
  const freshen = c => { if (gamesOld(c)) once('m' + c, () => loadGames(c)); if (scorersOld(c)) once('sc' + c, () => loadScorers(c)); };
  function warm() {   // keeps every club ready before somebody asks
    if (Object.keys(M.teams).length && (Date.now() - (C.at || 0) > 864e5 || C.v !== 2)) once('teams', () => loadTeams(true));
    for (const c of COMPS) freshen(c);
  }
  if (KEY) { setTimeout(warm, 40000); setInterval(warm, 5 * 60e3).unref?.(); }
  const gamesOf = id => {   // from the lists; games of this week come fresher from the live clock
    const by = new Map(); for (const c of M.teams[id]?.c || []) for (const m of C.m[c]?.list || []) if (+m.h.id === +id || +m.a.id === +id) by.set(m.id, m);
    for (const m of Object.values(M.m)) if ((+m.h.id === +id || +m.a.id === +id) && (!by.has(m.id) || (M.mAt || 0) > (C.m[m.c]?.at || 0))) by.set(m.id, m);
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
    return { at: x.at, g: list('g', 'a'), a: list('a', 'g'), full };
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
      const A = ask[k]; if ((x[k + 'At'] || 0) > Date.now() - 12 * 3600e3 || A.off > Date.now() || lo.length > 12) continue;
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
    return { g: wait && !has ? null : g, a, mp, ga: a == null ? null : g + a, pen: has ? sum('pen') : null, gpm: sum('g') && sum('mp') ? Math.round(sum('g') / sum('mp') * 100) / 100 : has ? 0 : null,
      sh: main.length ? Math.round(main.reduce((s, c) => s + c.g, 0) / main.reduce((s, c) => s + c.tg, 0) * 100) : has ? 0 : null, cl: cl && !cl.w ? cl.g : null, min: U && !d.ucl.miss ? U.min : null, fp: U ? d.ucl.tp : null, pr: d.ucl?.pr ?? null };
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
  function shareData(ids, uid) {
    const D = ids.map(id => playerData(+id || 0, uid)); if (D.some(d => !d) || (ids.length === 2 && +ids[0] === +ids[1])) return null;
    return D.map(d => ({ n: d.n, t: d.team?.n || '', k: d.team?.k || null, no: d.no || null, pos: d.pos || d.ucl?.pos || '', age: d.age, ...totals(d), best: d.comps.filter(c => c.rg && c.rg <= 10).sort((x, y) => x.rg - y.rg)[0] || null }));
  }
  app.post('/api/player', (req, res) => {
    const a = auth(req, res); if (!a) return;
    if (!KEY) return res.json({ enabled: false });
    const d = playerData(+req.body.id || 0, a.id); if (!d) return res.status(404).json({ error: 'player' });
    res.json({ enabled: true, ...d, tot: totals(d) });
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
  app.post('/api/myteam/club', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const fav = db.profile[a.id]?.fav || null, id = +(req.body.t || fav?.t || 0);
    if (!KEY) return res.json({ enabled: false });
    if (!id) return res.json({ enabled: true, fav: null });
    const d = clubData(id); if (!d) return res.status(400).json({ error: 'team' });
    res.json({ enabled: true, fav, ...d });
  });

  // ---------- the app ----------
  const teamList = () => Object.entries(M.teams).map(([id, t]) => { const k = kitOf(t.f, +id); return [+id, t.n, t.t, t.c, { a: k.a, b: k.b, p: k.p }, t.f]; }).sort((a, b) => a[1].localeCompare(b[1]));
  app.post('/api/myteam', async (req, res) => {
    const a = auth(req, res); if (!a) return;
    const p = db.profile[a.id] || {}, fav = p.fav || null;
    const out = { enabled: !!KEY, lu: !!hl, fav, teams: req.body.list ? teamList() : undefined };
    if (fav?.t && req.body.lite) { const t = M.teams[fav.t]; out.team = t ? { id: fav.t, n: t.n, k: (k => ({ a: k.a, b: k.b, p: k.p }))(kitOf(t.f, fav.t)) } : null; return res.json(out); }   // the Fantasy page card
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
  return { shareData, matchHelp, tick, todayLine, soon, team, idByName, on: () => !!KEY && Object.keys(M.teams).length > 0, fd: KEY ? fdLow : null };
};
