'use strict';
// Live: every game of the Champions League and the top five leagues with its score, minute, goals, stats and line-ups, for the Live pages in the app.
// One answer is made for everybody and kept ready in memory (/live.json = all games, /live/ID.json = one game). So it costs almost nothing
// when thousands watch at once, and everybody sees the same score at the same moment.
//   scores: football-data.org, once a minute while something is being played (its free plan is a few minutes behind)
//   minute, scorers, cards, team stats, line-ups: Highlightly, one request a game. The free plan has 100 requests a day for everything,
//   so they go to the games people are watching. With a paid plan (HIGHLIGHTLY_DAILY=7000) every watched game is fetched once a minute.
const zlib = require('zlib'), crypto = require('crypto'), FD = require('./football');
module.exports = function ({ db, store, save, M, now, fd, hl, kitOf, clubOf, fansOf, wantN, COMPS, count, DEV }) {
  const MORE = (process.env.LIVE_MORE || '').split(',').map(s => s.trim()).filter(Boolean);   // more leagues for the Live page, for example ELC,DED,PPL. None by default: a longer list, and requests for games few people look for
  const ORDER = ['CL', 'PL', 'PD', 'SA', 'BL1', 'FL1', ...MORE], rankC = c => { const i = ORDER.indexOf(c); return i < 0 ? 99 : i; };
  const LID = { CL: 2486, PL: 33973, PD: 119924, SA: 115669, BL1: 67162, FL1: 52695, ELC: 34824, DED: 75672, PPL: 80778 };   // Highlightly's numbers of the leagues
  const LAND = { PL: 'England', PD: 'Spain', SA: 'Italy', BL1: 'Germany', FL1: 'France', ELC: 'England', DED: 'Netherlands', PPL: 'Portugal' };
  const RICH = (+process.env.HIGHLIGHTLY_DAILY || 90) >= 1000, MIN = 60e3, HOUR = 3600e3;
  const DONE = ['FINISHED', 'AWARDED'], OFF = { POSTPONED: 'PP', CANCELLED: 'PP', SUSPENDED: 'SUS' };
  const RANK = { NS: 0, '1H': 1, HT: 2, '2H': 3, ET: 4, PEN: 5, FT: 6 }, ON = new Set(['1H', 'HT', '2H', 'ET', 'PEN', 'SUS']);
  // db.lv: one row a game. p, f, ht, h2, ft, g: what football-data showed and when · x: Highlightly's state · d: its details · lu: line-ups
  db.lv ||= {}; M.x ||= {}; M.tm ||= {}; for (const [id, m] of Object.entries(M.x)) if (!MORE.includes(m.c)) delete M.x[id];
  const peek = id => store.peek('lv', String(id)) || {}, own = id => (db.lv[id] ||= {});
  const all = () => [...Object.values(M.m), ...Object.values(M.x)], find = id => M.m[id] || M.x[id] || null;
  const day = (ms, d = 0) => new Date(ms + d * 864e5).toISOString().slice(0, 10);
  // results that football-data had taken back before the server started: what we saw when the game ended goes into the memory of finished games (football.js)
  for (const m of all()) { const D = peek(m.id), s = D.x?.ps ? null : D.ft && D.f ? D.f : D.x?.p === 'FT' && m.c !== 'CL' ? D.x.s : null; if (s && m.sh == null && !DONE.includes(m.s) && !OFF[m.s] && m.ko < now() - 2 * HOUR) FD.know(m.id, m.ko, { fullTime: { home: s[0], away: s[1] } }); }

  // ---------- names in two sources ----------
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter(w => w && !/^(fc|cf|afc|ac|as|ss|ssc|us|rc|rcd|cd|ud|sc|sv|vfb|vfl|tsg|fsv|bc|club|calcio|de|of|the|1|04|05|1899|1907|1909|1910|1913|1846|1901|29)$/.test(w));
  const like = (a, b) => { const A = norm(a), B = norm(b); let s = 0; for (const w of A) if (B.some(v => v === w || (w.length >= 4 && (v.startsWith(w) || w.startsWith(v))))) s++; return s; };

  // ---------- where a game is ----------
  const hot = m => now() > m.ko - 5 * MIN && now() < m.ko + 3.5 * HOUR && !DONE.includes(m.s) && !['POSTPONED', 'CANCELLED'].includes(m.s);   // worth asking football-data every minute
  function fdPhase(m, D) {
    if (DONE.includes(m.s)) return 'FT'; if (OFF[m.s]) return OFF[m.s];
    if (m.s === 'EXTRA_TIME') return 'ET'; if (m.s === 'PENALTY_SHOOTOUT') return 'PEN';
    if (m.s === 'PAUSED') return now() - m.ko > 100 * MIN ? 'ET' : 'HT';
    if (m.s === 'IN_PLAY' || m.s === 'LIVE') return D.ht || now() - m.ko > 62 * MIN ? '2H' : '1H';
    return 'NS';
  }
  function phase(m, D) {   // the later one of the two sources: a game never goes back
    const f = fdPhase(m, D), x = D.x?.p; let p = f;
    if (f !== 'FT' && x === 'PP') p = 'PP'; else if (x && RANK[x] != null && RANK[f] != null && RANK[x] > RANK[f]) p = x;
    return ON.has(p) && now() - m.ko > 4 * HOUR ? 'FT' : p;
  }
  const fdScore = m => (m.rs ? m.rs : m.sh == null || m.sa == null ? null : [m.sh, m.sa]);
  function score(m, D, p) {
    if (p === 'NS' || p === 'PP') return null; const f = fdScore(m), x = D.x?.s;
    if (!x) return f || (p === 'FT' ? null : [0, 0]); if (!f) return x; if (DONE.includes(m.s)) return f;
    return (now() - D.x.at < 6 * MIN || D.x.p === 'FT') && x[0] + x[1] >= f[0] + f[1] ? x : f;   // football-data can be some minutes behind
  }
  function clock(m, D, p) {   // [minute, when it was that minute, 1 = worked out from the kick-off time]
    if (D.x?.p === p && D.x.cl != null && p !== 'HT') return [D.x.cl, D.x.at, 0];
    if (m.min != null && p !== 'HT' && !D.x?.cl) return [m.min, m.at || M.mAt, 0];
    return p === '1H' ? [0, m.ko, 1] : p === '2H' ? [45, D.h2 || m.ko + 63 * MIN, 1] : null;
  }
  const minuteOf = c => (c ? Math.max(1, Math.floor(c[0] + (now() - c[1]) / MIN)) : null);
  function track(m) {   // after every look at football-data: when the halves began, and each new goal
    const t = now(); if (t < m.ko - 5 * MIN) return;
    const D = peek(m.id), p = fdPhase(m, D), s = fdScore(m), old = D.f, set = {};
    if (p !== D.p) { set.p = p; if (p === 'HT' && !D.ht) set.ht = t; if (p === '2H' && D.p === 'HT') set.h2 = t; if (p === 'FT' && !D.ft) set.ft = t; }
    if (s && (!old || old[0] !== s[0] || old[1] !== s[1])) {
      set.f = s; let g = [...(D.g || [])];
      if (old || t - m.ko < 8 * MIN) {   // (first look in the middle of a game: we can't know when those goals were)
        const o = old || [0, 0], half = p === 'HT' ? '1H' : p, min = Math.min(minuteOf(clock(m, { ...D, ...set }, half)) ?? 999, { '1H': 45, '2H': 90 }[half] || 120);
        for (const i of [0, 1]) { for (let k = o[i] + 1; k <= s[i]; k++) g.push([i, i ? s[0] : k, i ? k : s[1], min < 120 ? min : null]); if (s[i] < o[i]) { let cut = o[i] - s[i]; g = g.reverse().filter(x => !(x[0] === i && cut-- > 0)).reverse(); } }   // fewer goals than before: taken back by the referee
      }
      set.g = g;
    }
    if (Object.keys(set).length) { Object.assign(own(m.id), set); save(); }
  }

  // ---------- the other competitions (same free football-data key) ----------
  async function more(force) {
    if (!MORE.length || (M.xOff || 0) > Date.now()) return;
    if (!force && Date.now() - (M.xAt || 0) < (Object.values(M.x).some(hot) ? 55e3 : 30 * MIN)) return;
    try {
      const j = await fd(`/matches?competitions=${MORE.join(',')}&dateFrom=${day(now(), -1)}&dateTo=${day(now(), 2)}`), X = {};
      for (const x of j.matches || []) if (x.homeTeam?.id && x.awayTeam?.id) { const m = mapM(x); X[m.id] = m; track(m); }
      M.x = X; M.xAt = Date.now(); save();
    } catch (e) { M.xOff = Date.now() + (/ 40[034] /.test(e.message) ? 12 * HOUR : 10 * MIN); console.log('Live, other leagues:', e.message.slice(0, 120)); }
  }
  const club = t => ({ id: t?.id, n: t?.shortName || t?.name || '?', ...(t?.name && !clubOf(t.id) ? { f: t.name } : {}) });   // f: the full name, for clubs without a page
  function mapM(x) {
    const sc = x.score || {}, pens = sc.duration === 'PENALTY_SHOOTOUT' && sc.regularTime?.home != null;   // then "full time" has the shoot-out inside
    return { id: x.id, c: x.competition?.code, ko: Date.parse(x.utcDate), s: x.status, min: x.minute ?? null, ...(x.minute != null ? { at: now() } : {}), h: club(x.homeTeam), a: club(x.awayTeam),
      sh: sc.fullTime?.home ?? null, sa: sc.fullTime?.away ?? null, st: x.stage || null, ...(pens ? { rs: [sc.regularTime.home + (sc.extraTime?.home || 0), sc.regularTime.away + (sc.extraTime?.away || 0)], ps: sc.penalties?.home != null ? [sc.penalties.home, sc.penalties.away] : null } : {}) };
  }

  // ---------- Highlightly ----------
  const STATE = { 'not started': 'NS', 'to be announced': 'NS', 'first half': '1H', 'half time': 'HT', 'second half': '2H', 'extra time': 'ET', 'break time': 'ET', penalties: 'PEN', finished: 'FT', 'finished after penalties': 'FT', 'finished after extra time': 'FT', awarded: 'FT', postponed: 'PP', cancelled: 'PP', abandoned: 'PP', suspended: 'SUS', interrupted: 'SUS' };
  const pair = s => { const m = String(s || '').match(/(\d+)\s*-\s*(\d+)/); return m ? [+m[1], +m[2]] : null; };
  const stateOf = o => { const p = STATE[String(o.state?.description || '').toLowerCase()] || null; return { at: now(), p, s: pair(o.state?.score?.current), cl: Number.isFinite(o.state?.clock) ? o.state.clock : null, ...(pair(o.state?.score?.penalties) ? { ps: pair(o.state.score.penalties) } : {}) }; };
  const LISTS = new Map();   // when a league's list of a day was fetched, and how often nothing was found
  async function hlId(m) {   // one request finds all the games of that league and day
    if (M.tm[m.id]) return M.tm[m.id];
    const d = day(m.ko), key = m.c + d, L = LISTS.get(key) || { at: 0, n: 0 }; if (Date.now() - L.at < 30 * MIN || L.n > 4) return null;
    LISTS.set(key, { at: Date.now(), n: L.n + 1 }); if (LISTS.size > 200) LISTS.delete(LISTS.keys().next().value);
    let j = await hl.get(`/matches?leagueId=${LID[m.c]}&date=${d}&limit=100`);
    if (!j.data?.length && LAND[m.c]) j = await hl.get(`/matches?countryName=${LAND[m.c]}&date=${d}&limit=100`);   // the league's number changed? then by country
    const list = (j.data || []).map(x => ({ o: x, id: x.id, ko: Date.parse(x.date), h: x.homeTeam?.name, a: x.awayTeam?.name }));
    for (const q of all()) {
      if (q.c !== m.c || day(q.ko) !== d || M.tm[q.id]) continue; let best = null, bs = 0;
      for (const x of list) { if (Math.abs(x.ko - q.ko) > 20 * MIN) continue; const h = Math.max(like(q.h.n, x.h), like(clubOf(q.h.id)?.f || q.h.f, x.h)), a = Math.max(like(q.a.n, x.a), like(clubOf(q.a.id)?.f || q.a.f, x.a)), s = h && a ? h + a + 2 : h + a; if (s > bs) { bs = s; best = x; } }
      if (best && (bs >= 2 || list.filter(x => Math.abs(x.ko - q.ko) <= 20 * MIN).length === 1 && bs)) { M.tm[q.id] = best.id; if (best.o.state) own(q.id).x = stateOf(best.o); }
    }
    save(); return M.tm[m.id] || null;
  }
  const KEYS = { possession: 'pos', 'ball possession': 'pos', 'expected goals': 'xg', 'shots on target': 'on', 'shots off target': 'off', 'blocked shots': 'blk', 'shots blocked': 'blk', 'total shots': 'sh', 'big chances created': 'big', corners: 'cor', 'corner kicks': 'cor', fouls: 'fou', offsides: 'ofs', 'yellow cards': 'yel', 'red cards': 'red', 'goalkeeper saves': 'sav', 'total passes': 'pas', 'successful passes': 'pok' };
  const EV = { goal: 'G', 'own goal': 'O', penalty: 'P', 'missed penalty': 'M', 'yellow card': 'Y', 'red card': 'R', substitution: 'S', 'var goal confirmed': 'VC', 'var goal cancelled': 'VX', 'var goal cancelled - offside': 'VO', 'var penalty': 'VP', 'var penalty cancelled': 'VN' };
  const seen = new Set();   // the names of the stats that came (for /health/live)
  function details(o) {
    const sideOf = t => (t?.id != null && t.id === o.homeTeam?.id ? 0 : t?.id != null && t.id === o.awayTeam?.id ? 1 : like(t?.name, o.homeTeam?.name) >= like(t?.name, o.awayTeam?.name) ? 0 : 1), v = {};
    for (const b of o.statistics || []) for (const { displayName, value } of b.statistics || []) { seen.add(displayName); const k = KEYS[String(displayName).toLowerCase().trim()], n = parseFloat(value); if (k && Number.isFinite(n)) (v[k] ||= [0, 0])[sideOf(b.team)] = n; }
    if (v.pos) { const [h, a] = v.pos, k = h + a <= 2.5 ? 100 : 1, H = Math.round(h * k); v.pos = h + a > 0 ? [H, 100 - H] : null; }
    if (!v.sh && (v.on || v.off)) v.sh = [0, 1].map(i => (v.on?.[i] || 0) + (v.off?.[i] || 0) + (v.blk?.[i] || 0));
    if (v.pas && v.pok && v.pas[0] && v.pas[1]) v.acc = [0, 1].map(i => Math.round(v.pok[i] / v.pas[i] * 100));
    const st = ['pos', 'xg', 'sh', 'on', 'big', 'cor', 'sav', 'fou', 'ofs', 'yel', 'red', 'pas', 'acc'].filter(k => v[k]).map(k => [k, ...v[k]]);
    const at = s => { const [a, b] = String(s ?? '').split('+').map(x => parseInt(x)); return (a || 0) + (b || 0) / 100; };
    const ev = (o.events || []).map((e, i) => ({ i, t: at(e.time), r: [String(e.time ?? ''), sideOf(e.team), EV[String(e.type || '').toLowerCase()] || null, e.player || '', (e.type === 'Substitution' ? e.substituted : e.assist) || ''] })).filter(e => e.r[2]).sort((a, b) => a.t - b.t || a.i - b.i).map(e => e.r);
    return { at: now(), st: st.length > 2 ? st : null, ev, ...(o.venue?.name ? { ven: String(o.venue.name).slice(0, 60) } : {}), ...(o.referee?.name ? { ref: String(o.referee.name).slice(0, 60) } : {}) };
  }
  const one = r => (Array.isArray(r) ? r[0] : Array.isArray(r?.data) ? r.data[0] : r) || {};
  async function look(m) {   // everything about one game
    const id = await hlId(m); if (!id) { own(m.id).no = now() + 30 * MIN; save(); return; }
    const o = one(await hl.get(`/matches/${id}`)), x = stateOf(o); let d = details(o);
    if (!d.st && (x.cl || 0) > 8 && (peek(m.id).sx || 0) < 2) {   // the stats have an address of their own too: tried twice a game when they are missing here
      { const D = own(m.id); D.sx = (D.sx || 0) + 1; } const r = await hl.get(`/statistics/${id}`), L = Array.isArray(r) ? r : r?.data; if (Array.isArray(L) && L.length) d = details({ ...o, statistics: L });
    }
    const D = own(m.id);
    if (x.p || x.s) D.x = x; D.d = { ...d, st: d.st || D.d?.st || null, ev: d.ev.length ? d.ev : D.d?.ev || [] };
    if (phase(m, D) === 'FT') { D.n = (D.n || 0) + 1; if (x.p === 'FT' && d.st) D.fin = 1; }
    save();
  }
  const names = arr => (arr || []).map(p => p?.name).filter(Boolean), people = arr => (arr || []).filter(p => p?.name).map(p => ({ n: p.name, no: p.number ?? null }));
  const xi = t => {   // rows from the keeper forward (Highlightly lists the keeper's row first; turned round if it ever comes last)
    const rows = t?.initialLineup || t?.startingXI || [], out = Array.isArray(rows[0]) ? rows.map(people).filter(r => r.length) : [people(rows)];
    return out.length > 1 && out[0].length > 1 && out.at(-1).length === 1 ? out.reverse() : out;
  };
  async function lineups(m) {   // both teams, or null when they are not out yet
    const D0 = peek(m.id); if (D0.lu) return D0.lu;
    { const D = own(m.id); D.lt = (D.lt || 0) + 1; D.la = now(); save(); }
    const id = await hlId(m); if (!id) return null;
    const o = one(await hl.get(`/lineups/${id}`)), side = t => ({ f: t?.formation || '', xi: xi(t), b: names(t?.substitutes) }), H = side(o.homeTeam), A = side(o.awayTeam);
    if (H.xi.flat().length < 11 || A.xi.flat().length < 11) return null;
    own(m.id).lu = { H, A }; save(); return { H, A };
  }

  // ---------- which game gets the next request: the more people watch and the older its stats, the sooner; everybody's game gets a first look ----------
  const SEE = new Map(), W = 40e3;   // an open board asks every 40 seconds, so the requests in 40 seconds = the people watching
  function hit(id) { const w = Math.floor(Date.now() / W); let e = SEE.get(id); if (!e) { if (SEE.size > 400) SEE.clear(); SEE.set(id, e = { w, n: 0, p: 0 }); } if (e.w !== w) { e.p = w - e.w === 1 ? e.n : 0; e.n = 0; e.w = w; } e.n++; if (!peek(id).seen) { own(id).seen = 1; save(); } }
  const viewers = id => { const e = SEE.get(id), w = Math.floor(Date.now() / W); return !e ? 0 : e.w === w ? Math.max(e.n, e.p) : w - e.w <= 2 ? e.n : 0; };
  function reserve() {   // requests kept for Fantasy (Champions League days) and for line-up messages still to come
    if (RICH) return 200; const t = now(), d = day(t); let cl = 0, lu = 0;
    for (const m of all()) { if (day(m.ko) !== d) continue; if (m.c === 'CL') cl = 1; if (m.ko > t - 10 * MIN && wantN(m) && !peek(m.id).lu) lu++; }
    return (cl ? 38 : 4) + Math.min(25, lu);
  }
  const free = () => (hl ? Math.max(0, hl.left() - reserve()) : 0);
  function pace() {   // requests a minute: what is left today, shared over the minutes of football still to be played (our count starts again at midnight UTC)
    const t = now(), d = day(t), f = free(); let on = 0, sum = 0;
    for (const m of all()) { const left = day(m.ko) === d ? Math.min(112, (m.ko + 112 * MIN - t) / MIN) : 0; if (left > 0) { sum += left; if (t > m.ko) on++; } }
    return Math.max(1.25 * f * on / Math.max(sum, 60), f / 360);
  }
  const luDue = (m, D) => !D.lu && (D.lt || 0) < 7 && now() - (D.la || 0) > 8 * MIN && now() > m.ko - 41 * MIN && now() < m.ko + 3 * HOUR;   // Highlightly has line-ups from 40 minutes before kick-off
  function next() {
    const t = now(); let best = null; const put = (m, k, s) => { if (s > 0 && (!best || s > best.s)) best = { m, k, s }; };
    for (const m of all()) {
      if (!LID[m.c] || m.ko > t + 50 * MIN || m.ko < t - 48 * HOUR) continue;
      const D = peek(m.id), v = viewers(m.id), p = phase(m, D); if (p === 'PP' || (D.no || 0) > t) continue;
      const pull = v ? 2 + Math.log2(v) : RICH ? 0.5 : 0, old = D.d ? t - D.d.at : Infinity;
      if (pull && luDue(m, D)) put(m, 'lu', pull * 3);
      if (p === 'FT') { if (!D.fin && (D.n || 0) < 3 && t - Math.min(D.ft || Infinity, m.ko + 125 * MIN) > 3 * MIN && old > (D.n ? 12 : 2) * MIN) put(m, 'look', v ? 90 + pull : D.seen && D.d ? 70 : D.seen || fansOf(m) ? 8 : RICH ? 4 : 0); }   // the last look: the final stats
      else if (ON.has(p) && t > m.ko + 2 * MIN && old >= (RICH ? (v ? 55e3 : 10 * MIN) : 9 * MIN)) put(m, 'look', pull * Math.min(30, old / MIN) + (v && !D.d ? 60 : 0));
    }
    return best;
  }
  let tok = 8, tokAt = Date.now(), spending = false, pause = 0, err = null;
  async function spend() {
    if (!hl || spending) return; spending = true;
    try {
      const t = Date.now(); tok = Math.min(RICH ? 15 : 8, tok + (t - tokAt) / MIN * pace()); tokAt = t;
      while (tok >= 1 && Date.now() > pause && free() > 0) {
        const j = next(); if (!j) break; tok--;
        try { await (j.k === 'lu' ? lineups(j.m) : look(j.m)); } catch (e) { err = e.message.slice(0, 160); pause = Date.now() + (/limit|429/i.test(err) ? 10 : 2) * MIN; console.log('Live:', err); }
      }
    } finally { spending = false; }
  }
  if (hl) setInterval(() => spend().catch(e => console.log('Live:', e.message)), 4000).unref?.();

  // ---------- the answers ----------
  const kitC = new Map(), kit = (id, n) => { const k = id + '|' + n; let v = kitC.get(k); if (!v) { const x = kitOf(n, id); if (kitC.size > 2000) kitC.clear(); kitC.set(k, v = { a: x.a, b: x.b, p: x.p }); } return v; };
  const side = t => { const c = clubOf(t.id); return { i: t.id, n: t.n, k: kit(t.id, c?.f || t.f || t.n), ...(c ? { g: 1 } : {}) }; };   // g: this club has a page
  const line = m => { const D = peek(m.id), p = phase(m, D), s = score(m, D, p), c = ON.has(p) ? clock(m, D, p) : null, ps = m.ps || (p === 'PEN' || p === 'FT' ? D.x?.ps : null); return { i: m.id, c: m.c, ko: m.ko, p, h: side(m.h), a: side(m.a), ...(s ? { s } : {}), ...(c ? { m: c } : {}), ...(ps ? { ps } : {}) }; };
  const late = () => (all().some(hot) && Date.now() - (M.mAt || 0) > 7 * MIN ? 1 : undefined);   // football-data doesn't answer
  const order = (a, b) => rankC(a.c) - rankC(b.c) || a.ko - b.ko || a.id - b.id;
  function list() {
    const t = now(), L = all().filter(m => m.ko > t - 44 * HOUR && m.ko < t + 50 * HOUR && !(m.ko < t - 5 * HOUR && fdPhase(m, peek(m.id)) === 'NS')).sort(order).map(line);
    const nx = L.some(m => m.ko > t) ? null : Object.values(M.m).filter(m => m.ko > t).sort((a, b) => a.ko - b.ko)[0];
    return { m: L, ...(nx ? { nx: nx.ko } : {}), ...(late() ? { late: 1 } : {}) };
  }
  // goals for the top of the board: with names when we have them, otherwise from the score changes
  function goalsOf(m, D, s) {
    const E = (D.d?.ev || []).filter(e => 'GPO'.includes(e[2])), n = [0, 0], own_ = []; for (const e of E) if (e[2] === 'O') own_.push(e); else n[e[1]]++;
    const flip = (n[0] + own_.filter(e => e[1] === 1).length === s?.[0] && n[1] + own_.filter(e => e[1] === 0).length === s?.[1]) || !(n[0] + own_.filter(e => e[1] === 0).length === s?.[0]);   // an own goal belongs to the player's team in some games and to the other in others: the score decides
    const G = E.map(e => [e[2] === 'O' && flip ? 1 - e[1] : e[1], e[0], e[3], e[2]]), named = [0, 1].map(i => G.filter(g => g[0] === i).length);
    if (!s || !G.length && !D.g?.length) return G;
    for (const g of D.g || []) if ((g[0] ? g[2] : g[1]) > named[g[0]]) G.push([g[0], g[3] ? '~' + g[3] : '', '', 'G']);   // newer than the last look
    return G;
  }
  const subDir = (D, side, a, b) => {   // who came on? Whoever was on the bench. 1: b came on for a · 2: a came on for b · 0: not known
    const T = side ? D.lu?.A : D.lu?.H; if (!T) return 0; const last = x => norm(x).at(-1), has = (L, x) => L.some(y => y === x || last(y) === last(x)), X = T.xi.flat().map(p => p.n);
    return has(T.b, b) && !has(T.b, a) ? 1 : has(T.b, a) && !has(T.b, b) ? 2 : has(X, a) && !has(X, b) ? 1 : has(X, b) && !has(X, a) ? 2 : 0;
  };
  function board(id) {
    const m = find(id); if (!m) return null; const D = peek(id), L = line(m), p = L.p, d = D.d;
    let dir = 0; const S = (d?.ev || []).filter(e => e[2] === 'S').map(e => subDir(D, e[1], e[3], e[4])); { const a = S.filter(x => x === 1).length, b = S.filter(x => x === 2).length; dir = a > b ? 1 : b > a ? 2 : 0; }   // the same order for the whole game
    const ev = (d?.ev || []).map(e => (e[2] === 'S' ? [e[0], e[1], dir ? 'S' : 'SX', dir === 2 ? e[3] : e[4], dir === 2 ? e[4] : e[3]] : e));   // [minute, side, what, who (came on), other (went off, or assist)]
    const why = d?.st ? null : p === 'NS' ? 'pre' : !hl || !LID[m.c] ? 'none' : (D.no || 0) > now() || (p === 'FT' && (D.n || 0) >= 3) ? 'none' : !free() ? 'lim' : d && ON.has(p) ? 'soon' : 'wait';
    return { ...L, g: goalsOf(m, D, L.s), ...(ev.length ? { ev } : {}), ...(d?.st ? { st: d.st, sat: p === 'FT' ? 0 : d.at } : {}), ...(why ? { why } : {}), ...(LID[m.c] && luDue(m, D) && free() ? { lw: 1 } : {}), ...(D.lu ? { lu: { h: D.lu.H, a: D.lu.A } } : {}), ...(d?.ven ? { ven: d.ven } : {}), ...(d?.ref ? { ref: d.ref } : {}), ...(late() ? { late: 1 } : {}) };
  }
  const OUT = new Map();   // ready answers: made at most every 2 seconds each
  function packet(id) {
    const t = Date.now(); let x = OUT.get(id); if (x && t - x.t < 2000) return x;
    const data = id ? board(id) : list(); if (!data) { OUT.delete(id); return null; }
    const raw = JSON.stringify(data); if (x && x.raw === raw) { x.t = t; return x; }
    x = { t, raw, body: Buffer.from(raw), gz: zlib.gzipSync(raw, { level: 6 }), tag: `W/"${crypto.createHash('sha1').update(raw).digest('base64url').slice(0, 14)}"` };
    if (OUT.size > 300) OUT.clear(); OUT.set(id, x); return x;
  }
  function serve(req, res, id) {   // public and the same for everybody: no names, no login
    const x = packet(id); if (!x) { res.statusCode = 404; res.setHeader('Cache-Control', 'public, max-age=30'); return res.end('{}'); }
    if (id && !req.query?.h) hit(id); if (req.query?.o) count?.('live');   // o: a page was opened · h: only the line on Home
    res.setHeader('Cache-Control', 'public, max-age=10'); res.setHeader('ETag', x.tag); res.setHeader('Vary', 'Accept-Encoding'); res.setHeader('Content-Type', 'application/json; charset=utf-8');
    if (req.headers['if-none-match'] === x.tag) { res.statusCode = 304; return res.end(); }
    const gz = /\bgzip\b/.test(req.headers['accept-encoding'] || ''), b = gz ? x.gz : x.body; if (gz) res.setHeader('Content-Encoding', 'gzip');
    res.setHeader('Content-Length', b.length); res.end(b);
  }
  function summary(fav) {   // for the Home page: how many games are on now, and one of them (your club's first)
    const L = all().map(m => [m, phase(m, peek(m.id))]).filter(x => ON.has(x[1]) && x[1] !== 'SUS'); if (!L.length) return null;
    const mine = m => (fav && (+m.h.id === +fav || +m.a.id === +fav) ? 0 : 1);
    return { n: L.length, m: line(L.map(x => x[0]).sort((a, b) => mine(a) - mine(b) || viewers(b.id) - viewers(a.id) || order(a, b))[0]) };
  }
  function prune() {
    for (const id of Object.keys(store.peek('lv') || {})) if (!find(id)) delete db.lv[id];
    for (const id of Object.keys(M.tm)) if (!find(id)) delete M.tm[id];
  }
  const health = () => { const t = now(), L = all(), on = L.filter(m => ON.has(phase(m, peek(m.id)))); return { games: L.length, live: on.length, kept: FD.kept(), left: hl ? hl.left() : null, free: free(), plan: RICH ? 'paid' : 'free', details: L.filter(m => peek(m.id).d?.st).length, lineups: L.filter(m => peek(m.id).lu).length, scores: M.mAt ? new Date(M.mAt).toISOString() : null, other: (M.xOff || 0) > Date.now() ? 'off' : M.xAt ? new Date(M.xAt).toISOString() : null, stats: [...seen], unknown: [...seen].filter(n => !KEYS[String(n).toLowerCase().trim()]).length, err, now: on.slice(0, 20).map(m => `${m.h.n} ${(score(m, peek(m.id), '1H') || []).join('–')} ${m.a.n} ${phase(m, peek(m.id))} ${minuteOf(clock(m, peek(m.id), phase(m, peek(m.id)))) ?? ''} · ${viewers(m.id)} watching · stats ${peek(m.id).d ? Math.round((t - peek(m.id).d.at) / MIN) + ' min ago' : 'none'}`) }; };
  if (DEV) { module.exports.test = { run: spend, spend: async n => { tok = n || 3; pause = 0; tokAt = Date.now(); await spend(); }, look, next, free, reserve, viewers, hit, clear: () => OUT.clear() }; }
  return { hot, track, more, mapM, like, norm, lineups, lu: id => peek(id).lu || null, serve, summary, prune, health, phase: m => phase(m, peek(m.id)), board, list };
};
