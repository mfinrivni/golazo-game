// Golazo Fantasy · European nights
// A fantasy game that follows the real Champions League: pick 11 real players, they score points from their real matches.
// Rules follow the usual Champions League fantasy rules, adapted to an 11-player squad (no bench):
//  - budget 80.0 for the league phase, 84.0 from the knockouts; at most 3 players per club (more in later rounds)
//  - 2 free transfers per matchday in the league phase (one unused carries over), unlimited before the knockout
//    play-offs and the round of 16, a set number later; each extra transfer costs 4 points
//  - captain scores double; Wildcard and Limitless chips once each
// Data: football-data.org (FOOTBALL_DATA_KEY). Fixtures and results are on the free plan; squads, line-ups, goals and
// cards need the "Deep Data" plan. Without them the game still runs on goals, assists and clean sheets only.
// Club crests are never shown: shirts are drawn in each club's colours.
'use strict';

const GOALPTS = { GK: 6, DEF: 6, MID: 5, FWD: 4 };
const CSPTS = { GK: 4, DEF: 4, MID: 1, FWD: 0 };
const BASEPRICE = { GK: 45, DEF: 45, MID: 50, FWD: 55 };           // prices are kept in tenths: 45 = 4.5
const LIMITS = { GK: [1, 1], DEF: [3, 5], MID: [2, 5], FWD: [1, 3] };
const MAXCLUB = { L: 3, PO: 4, R16: 4, QF: 5, SF: 6, F: 8 };
const FREE_T = { PO1: 99, PO2: 2, R161: 99, R162: 3, QF1: 5, QF2: 3, SF1: 5, SF2: 3, F: 5 };   // 99 = unlimited
const NO_CHIP = new Set(['L1', 'PO1', 'R161']);
const STAGE_N = { PO: 8, R16: 10, QF: 12, SF: 14, F: 16 };          // fantasy matchday number = this + leg
const HIT = 4;

module.exports = function fantasy(ctx) {
  const { app, bot, db, store, save, auth, profile, nameOf, who, isAdminId, InlineKeyboard, WEBAPP_URL, BOT_USERNAME, DEV, PLAYERS } = ctx;
  const KEY = (process.env.FOOTBALL_DATA_KEY || '').trim();
  const URL_ = (process.env.FOOTBALL_DATA_URL || 'https://api.football-data.org/v4').replace(/\/$/, '');
  const COMP = process.env.FANTASY_COMP || 'CL';
  const BUDGET = Math.round((+process.env.FANTASY_BUDGET || 80) * 10), KO_EXTRA = 40;
  const FAKE = process.env.FANTASY_FAKE === '1' || (DEV && !KEY && process.env.FANTASY_FAKE !== '0');
  const MINGAP = +process.env.FANTASY_API_GAP_MS || 6500;           // the free plan allows 10 calls a minute

  db.fan ||= {}; const F = db.fan;
  F.meta ||= { synced: {}, src: FAKE ? 'fake' : KEY ? 'fd' : 'none', err: null };
  F.clubs ||= {}; F.players ||= {}; F.matches ||= {}; F.rounds ||= []; F.leagues ||= {}; F.sel ||= {}; F.top ||= { list: [], n: 0 };
  F.meta.src = FAKE ? 'fake' : KEY ? 'fd' : 'none';
  db.fteam ||= {};
  if (FAKE) F.fake ||= { t0: Date.now(), off: 0 };
  const now = () => Date.now() + (FAKE ? F.fake.off || 0 : 0);

  // ---------- helpers ----------
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const RATING = new Map();
  for (const p of PLAYERS) { if (p.legend) continue; RATING.set(norm(p.name), p.cap); const w = norm(p.name).split(' '); if (w.length > 1) RATING.set(w[0][0] + ' ' + w[w.length - 1], p.cap); }
  const ratingOf = name => { const n = norm(name); if (RATING.has(n)) return RATING.get(n); const w = n.split(' '); return w.length > 1 ? RATING.get(w[0][0] + ' ' + w[w.length - 1]) : undefined; };
  function posOf(s) {
    s = String(s || '').toLowerCase();
    if (/goal|keeper/.test(s)) return 'GK';
    if (/back|defen|sweeper/.test(s)) return 'DEF';
    if (/mid/.test(s)) return 'MID';
    if (/wing|forward|offen|strik|attack/.test(s)) return 'FWD';
    return null;
  }
  const shortName = n => { const w = String(n || '').trim().split(/\s+/); if (w.length < 2) return w[0] || '?'; const last = w[w.length - 1]; return /^(jr\.?|junior|ii|iii)$/i.test(last) && w.length > 2 ? `${w[w.length - 2]} ${last}` : last; };
  const fmt = p => (p / 10).toFixed(1);

  // Club colours (shirts only, never crests). Matched on words of the club's name; unknown clubs get a colour from their id.
  const KITS = [
    ['real madrid', '#f4f7f2', '#13306b', 0], ['barcelona', '#004d98', '#a50044', 1], ['atletico', '#f4f7f2', '#cb3524', 1], ['athletic', '#ee2523', '#f4f7f2', 1],
    ['villarreal', '#ffe667', '#005187', 0], ['real sociedad', '#f4f7f2', '#0067b1', 1], ['betis', '#f4f7f2', '#00954c', 1], ['sevilla', '#f4f7f2', '#d4001f', 0], ['girona', '#f4f7f2', '#cd2534', 1],
    ['bayern', '#dc052d', '#f4f7f2', 0], ['dortmund', '#fde100', '#15181c', 0], ['leipzig', '#f4f7f2', '#dd0741', 0], ['leverkusen', '#e32221', '#15181c', 5], ['stuttgart', '#f4f7f2', '#e32219', 2],
    ['frankfurt', '#15181c', '#e1000f', 0], ['wolfsburg', '#65b32e', '#f4f7f2', 0], ['freiburg', '#15181c', '#e30613', 0], ['hoffenheim', '#1961b5', '#f4f7f2', 0],
    ['manchester city', '#6cabdd', '#f4f7f2', 0], ['man city', '#6cabdd', '#f4f7f2', 0], ['manchester united', '#da291c', '#f4f7f2', 0], ['man united', '#da291c', '#f4f7f2', 0],
    ['liverpool', '#c8102e', '#f4f7f2', 0], ['arsenal', '#ef0107', '#f4f7f2', 5], ['chelsea', '#034694', '#f4f7f2', 0], ['tottenham', '#f4f7f2', '#132257', 0], ['newcastle', '#f4f7f2', '#15181c', 1], ['aston villa', '#670e36', '#95bfe5', 5],
    ['paris', '#004170', '#da291c', 0], ['marseille', '#f4f7f2', '#2faee0', 0], ['monaco', '#e7192e', '#f4f7f2', 3], ['lille', '#e01e13', '#24216a', 0], ['lens', '#fbe117', '#e3001b', 2], ['lyon', '#f4f7f2', '#da0812', 0], ['brest', '#e30613', '#f4f7f2', 0], ['nice', '#e2001a', '#15181c', 1],
    ['inter', '#0068a8', '#15181c', 1], ['milan', '#fb090b', '#15181c', 1], ['juventus', '#f4f7f2', '#15181c', 1], ['napoli', '#12a0d7', '#f4f7f2', 0], ['roma', '#8e1f2f', '#f0bc42', 0], ['atalanta', '#1e71b8', '#15181c', 1], ['lazio', '#87d8f7', '#f4f7f2', 0], ['bologna', '#1a2f48', '#a21c26', 1],
    ['benfica', '#e4002b', '#f4f7f2', 0], ['porto', '#f4f7f2', '#00428c', 1], ['sporting', '#f4f7f2', '#008057', 2], ['braga', '#e30613', '#f4f7f2', 5],
    ['psv', '#ed1c24', '#f4f7f2', 1], ['ajax', '#f4f7f2', '#d2122e', 3], ['feyenoord', '#f4f7f2', '#e30613', 3], ['brugge', '#0074bd', '#15181c', 1], ['union', '#ffd200', '#003b8e', 0], ['anderlecht', '#4f2d7f', '#f4f7f2', 0],
    ['celtic', '#f4f7f2', '#018749', 2], ['rangers', '#1b458f', '#f4f7f2', 0], ['galatasaray', '#a90432', '#fdb912', 3], ['fenerbahce', '#fff200', '#00205b', 1], ['besiktas', '#15181c', '#f4f7f2', 3],
    ['shakhtar', '#f27c00', '#15181c', 0], ['crvena', '#e2001a', '#f4f7f2', 1], ['red star', '#e2001a', '#f4f7f2', 1], ['salzburg', '#f4f7f2', '#d6001c', 0], ['sturm', '#15181c', '#f4f7f2', 1], ['lask', '#15181c', '#f4f7f2', 1],
    ['young boys', '#fcde00', '#15181c', 0], ['slavia', '#f4f7f2', '#e30613', 3], ['sparta', '#a1192f', '#f4f7f2', 0], ['plzen', '#d0021b', '#0b2d6e', 3], ['kobenhavn', '#f4f7f2', '#0f2e6e', 0], ['copenhagen', '#f4f7f2', '#0f2e6e', 0], ['midtjylland', '#15181c', '#e2001a', 0],
    ['bodo', '#ffdd00', '#15181c', 0], ['glimt', '#ffdd00', '#15181c', 0], ['viking', '#1d3f8a', '#f4f7f2', 0], ['qarabag', '#15181c', '#f4f7f2', 1], ['sabah', '#f28c00', '#15181c', 0],
    ['olympiacos', '#e20613', '#f4f7f2', 1], ['olympiakos', '#e20613', '#f4f7f2', 1], ['aek', '#ffd700', '#15181c', 0], ['panathinaikos', '#007a3d', '#f4f7f2', 0], ['paok', '#15181c', '#f4f7f2', 1],
    ['dinamo zagreb', '#0057a8', '#f4f7f2', 0], ['slovan', '#6cace4', '#f4f7f2', 0], ['ferencvaros', '#008f4c', '#f4f7f2', 1], ['kairat', '#ffd200', '#15181c', 0], ['pafos', '#0b2d6e', '#f4f7f2', 0],
  ];
  const PAL = ['#e8453c', '#2f7de1', '#ffd23f', '#1f8a4f', '#9b5de5', '#ff8c42', '#00a6a6', '#7a1f2b', '#13306b', '#c9a227'];
  function kitOf(name, id) {
    const n = norm(name);
    for (const [k, a, b, p] of KITS) if (n.includes(k)) return { a, b, p };
    const c = PAL[Math.abs(+id || 0) % PAL.length]; return { a: c, b: '#f4f7f2', p: 0 };
  }

  // ---------- data source: football-data.org, one call at a time ----------
  let qTail = Promise.resolve(), lastCall = 0;
  function fdGet(path, deep) {
    const run = async () => {
      const wait = lastCall + MINGAP - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
      lastCall = Date.now();
      const h = { 'X-Auth-Token': KEY };
      if (deep) Object.assign(h, { 'X-Unfold-Lineups': 'true', 'X-Unfold-Goals': 'true', 'X-Unfold-Bookings': 'true', 'X-Unfold-Subs': 'true' });
      const r = await fetch(URL_ + path, { headers: h });
      if (r.status === 429) { lastCall = Date.now() + 30e3; throw new Error('rate limit'); }
      if (!r.ok) throw new Error(`${r.status} ${(await r.text()).slice(0, 160)}`);
      return r.json();
    };
    const p = qTail.then(run, run); qTail = p.catch(() => {}); return p;
  }
  const FD = {
    teams: async () => (await fdGet(`/competitions/${COMP}/teams`)).teams || [],
    matches: async () => (await fdGet(`/competitions/${COMP}/matches`)).matches || [],
    match: async id => { const j = await fdGet(`/matches/${id}`, true); return j.match || j; },
    scorers: async () => (await fdGet(`/competitions/${COMP}/scorers?limit=200`)).scorers || [],
    standings: async () => ((await fdGet(`/competitions/${COMP}/standings`)).standings || []).find(s => s.type === 'TOTAL')?.table || [],
  };
  const SRC = FAKE ? require('./fantasy-fake')({ F, now, PLAYERS }) : FD;

  // ---------- rounds from fixtures ----------
  function stageKey(s) {
    s = String(s || '').toUpperCase();
    if (/LEAGUE|GROUP/.test(s)) return 'L';
    if (/PLAY.?OFF/.test(s)) return 'PO';
    if (/QUARTER/.test(s)) return 'QF';
    if (/SEMI/.test(s)) return 'SF';
    if (/16/.test(s)) return 'R16';
    if (/FINAL/.test(s)) return 'F';
    return null;
  }
  function buildRounds(list) {
    const firstL = Math.min(...list.filter(m => stageKey(m.stage) === 'L').map(m => Date.parse(m.utcDate)));
    const groups = new Map();
    for (const m of list) {
      const ko = Date.parse(m.utcDate), st = stageKey(m.stage);
      if (!st || !(ko >= firstL)) continue;   // qualifying rounds are not part of the game
      const old = F.matches[m.id] || {};
      const ft = m.score?.fullTime || {};
      F.matches[m.id] = { ...old, id: m.id, st, ko, h: m.homeTeam?.id ?? null, a: m.awayTeam?.id ?? null, s: m.status, sh: ft.home ?? null, sa: ft.away ?? null, md: m.matchday ?? null };
      const g = st === 'L' ? `L${m.matchday}` : st; (groups.get(g) || groups.set(g, []).get(g)).push(F.matches[m.id]);
    }
    const rounds = [];
    for (const [g, ms] of groups) {
      ms.sort((x, y) => x.ko - y.ko);
      if (g.startsWith('L') || g === 'F') { rounds.push({ id: g, st: g === 'F' ? 'F' : 'L', leg: g === 'F' ? 1 : +g.slice(1), ms }); continue; }
      let cut = ms.findIndex((m, i) => i && m.ko - ms[i - 1].ko > 4 * 864e5);   // first and second legs are a week apart
      if (cut < 0) cut = ms.length;
      rounds.push({ id: g + '1', st: g, leg: 1, ms: ms.slice(0, cut) });
      if (cut < ms.length) rounds.push({ id: g + '2', st: g, leg: 2, ms: ms.slice(cut) });
    }
    const old = new Map(F.rounds.map(r => [r.id, r]));
    F.rounds = rounds.map(r => {
      const o = old.get(r.id) || {};
      for (const m of r.ms) m.r = r.id;
      return { ...o, id: r.id, st: r.st, leg: r.leg, n: r.st === 'L' ? r.leg : STAGE_N[r.st] + r.leg, dl: r.ms[0].ko, end: r.ms[r.ms.length - 1].ko, m: r.ms.map(m => m.id) };
    }).sort((a, b) => a.dl - b.dl);
  }
  const roundById = id => F.rounds.find(r => r.id === id);
  const DONE = new Set(['FINISHED', 'AWARDED', 'CANCELLED']);
  const finished = r => r.m.every(id => { const m = F.matches[id]; return !m || DONE.has(m.s) || now() - m.ko > 36 * 3600e3; });
  const state = r => (now() < r.dl ? 'open' : r.scored ? 'done' : finished(r) ? 'ended' : 'live');
  const nextRound = () => F.rounds.find(r => now() < r.dl) || null;            // the round you are picking for
  const liveRound = () => F.rounds.find(r => now() >= r.dl && !finished(r)) || null;   // transfers wait until its last game is over
  const lastDone = () => [...F.rounds].reverse().find(r => r.scored) || null;
  const budgetFor = r => BUDGET + (r && r.st !== 'L' ? KO_EXTRA : 0);
  const maxClubFor = r => MAXCLUB[r?.st || 'L'];
  function freeFor(r, carried) { if (!r) return 0; if (r.id === 'L1') return 99; if (r.st === 'L') return carried ?? 2; return FREE_T[r.id] ?? 3; }
  const chipOk = r => r && !NO_CHIP.has(r.id);
  // a club is out when the knockout fixtures from the next round on are all known and it is in none of them
  function clubOut(cid) {
    const r = nextRound(); if (!r || r.st === 'L') return false;
    const ms = F.rounds.filter(x => x.dl >= r.dl).flatMap(x => x.m.map(id => F.matches[id]));
    if (!r.m.every(id => F.matches[id]?.h && F.matches[id]?.a)) return false;
    return !ms.some(m => m.h === cid || m.a === cid);
  }

  // ---------- players and prices ----------
  function priceOf(pos, cid, name, goals = 0, assists = 0) {
    const strength = F.clubs[cid]?.str ?? 0.4;
    let p = BASEPRICE[pos] + Math.round(strength * 20);
    const r = ratingOf(name); if (r) p += Math.max(0, Math.round((r - 78) * 2));
    p += Math.min(25, goals * 3 + assists * 2);
    return Math.max(40, Math.min(130, Math.round(p / 5) * 5));
  }
  async function syncTeams() {
    const teams = await SRC.teams();
    let table = []; try { table = await SRC.standings(); } catch {}
    let scorers = []; try { scorers = await SRC.scorers(); } catch {}
    const rank = new Map(table.map(t => [t.team?.id, t.position])), sc = new Map(scorers.map(s => [s.player?.id, s]));
    const n = Math.max(table.length, teams.length, 2);
    let squads = 0;
    for (const t of teams) {
      const pos = rank.get(t.id);
      F.clubs[t.id] = { ...(F.clubs[t.id] || {}), id: t.id, name: t.shortName || t.name, tla: t.tla || (t.shortName || t.name || '???').slice(0, 3).toUpperCase(), kit: kitOf(t.name + ' ' + (t.shortName || ''), t.id), str: pos ? 1 - (pos - 1) / (n - 1) : (F.clubs[t.id]?.str ?? 0.4) };
      for (const s of t.squad || []) {
        const ps = posOf(s.position); if (!ps) continue; squads++;
        const old = F.players[s.id];
        if (old) { if (old.c !== t.id) old.c = t.id; continue; }    // a player who moves club keeps his price and points
        const g = sc.get(s.id);
        F.players[s.id] = { id: s.id, n: s.name, s: shortName(s.name), c: t.id, pos: ps, nat: s.nationality || '', pr: priceOf(ps, t.id, s.name, g?.goals || 0, g?.assists || 0), tp: 0, r: {}, st: {} };
      }
    }
    // without squads (free plan) the scorers list is the only list of players we get
    if (!squads) for (const s of scorers) {
      const pl = s.player, cid = s.team?.id; if (!pl || F.players[pl.id] || !F.clubs[cid]) continue;
      const ps = posOf(pl.section || pl.position) || 'FWD';
      F.players[pl.id] = { id: pl.id, n: pl.name, s: shortName(pl.name), c: cid, pos: ps, nat: pl.nationality || '', pr: priceOf(ps, cid, pl.name, s.goals || 0, s.assists || 0), tp: 0, r: {}, st: {} };
    }
    F.meta.squads = squads > 0; F.meta.synced.teams = Date.now(); PV = null;
  }
  async function syncMatches() { buildRounds(await SRC.matches()); F.meta.synced.matches = Date.now(); }

  // ---------- points ----------
  function pointsOf(pos, s) {
    if (!s) return 0;
    let p = 0;
    if (s.m != null) { if (s.m > 0) p += 1; if (s.m >= 60) p += 1; }
    p += (s.g || 0) * GOALPTS[pos] + (s.a || 0) * 3 - (s.og || 0) * 2 - (s.y || 0) - (s.r || 0);
    if (s.cs) p += CSPTS[pos];
    if ((pos === 'GK' || pos === 'DEF') && s.gc) p -= Math.floor(s.gc / 2);
    return p;
  }
  // one match → stats for every player in it. With line-ups we know minutes; without them only goals and clean sheets.
  function matchStats(m, full) {
    const out = new Map(), sideOf = new Map(), on = new Map();
    const end = full.score?.duration === 'REGULAR' || !full.score?.duration ? 90 : 120;
    const home = full.homeTeam || {}, away = full.awayTeam || {};
    const lineups = (home.lineup || []).length + (away.lineup || []).length > 0;
    for (const side of [home, away]) {
      for (const p of side.lineup || []) { sideOf.set(p.id, side.id); on.set(p.id, [0, end]); }
      for (const p of side.bench || []) sideOf.set(p.id, side.id);
    }
    for (const s of full.substitutions || []) {
      const o = on.get(s.playerOut?.id); if (o) o[1] = Math.min(o[1], s.minute);
      if (s.playerIn?.id) { on.set(s.playerIn.id, [s.minute, end]); sideOf.set(s.playerIn.id, s.team?.id); }
    }
    const st = id => { let x = out.get(id); if (!x) out.set(id, (x = { g: 0, a: 0, og: 0, y: 0, r: 0, gc: 0, m: lineups ? 0 : null })); return x; };
    for (const b of full.bookings || []) {
      if (!b.player?.id) continue; const x = st(b.player.id);
      if (b.card === 'YELLOW') x.y = 1;
      else { x.r = b.card === 'RED' ? 3 : 2; const o = on.get(b.player.id); if (o) o[1] = Math.min(o[1], b.minute); }   // a second yellow costs -1 and -2, a straight red -3
    }
    const goals = (full.goals || []).filter(g => g.minute == null || g.minute <= 120);
    for (const g of goals) {
      if (g.type === 'OWN') { if (g.scorer?.id) st(g.scorer.id).og++; }
      else { if (g.scorer?.id) st(g.scorer.id).g++; if (g.assist?.id) st(g.assist.id).a++; }
    }
    if (lineups) {
      for (const [id, [a, b]] of on) {
        const x = st(id); x.m = Math.max(0, b - a);
        const mine = sideOf.get(id);
        x.gc = goals.filter(g => g.team?.id !== mine && (g.minute ?? 0) > a && (g.minute ?? 0) <= b).length;
        x.cs = x.m >= 60 && x.gc === 0;
      }
    }
    return { stats: out, lineups };
  }
  async function scoreRound(r) {
    const per = new Map(), seen = new Set();
    let lineups = false;
    for (const id of r.m) {
      const m = F.matches[id]; if (!m || !m.h || !m.a) continue;
      let full = null; try { full = await SRC.match(id); } catch (e) { F.meta.err = 'match ' + id + ': ' + e.message; }
      const res = full ? matchStats(m, full) : { stats: new Map(), lineups: false };
      if (full) for (const side of [full.homeTeam, full.awayTeam]) for (const pl of [...(side?.lineup || []), ...(side?.bench || [])]) {
        const ps = posOf(pl.position); if (!pl.id || F.players[pl.id] || !ps || !F.clubs[side.id]) continue;
        F.players[pl.id] = { id: pl.id, n: pl.name, s: shortName(pl.name), c: side.id, pos: ps, nat: pl.nationality || '', pr: priceOf(ps, side.id, pl.name), tp: 0, r: {}, st: {} };
      }
      lineups ||= res.lineups;
      for (const [pid, s] of res.stats) per.set(+pid, s);
      // without line-ups, everyone in the two squads gets the clean sheet of his team
      for (const [cid, conceded] of [[m.h, m.sa], [m.a, m.sh]]) {
        seen.add(cid);
        if (res.lineups) continue;
        for (const p of Object.values(F.players)) if (p.c === cid) { const s = per.get(p.id) || { g: 0, a: 0, og: 0, y: 0, r: 0, m: null }; s.gc = conceded ?? 0; s.cs = conceded === 0; per.set(p.id, s); }
      }
    }
    for (const p of Object.values(F.players)) {
      if (!seen.has(p.c)) continue;
      const s = per.get(p.id) || null;
      p.r ||= {}; p.st ||= {};
      p.r[r.id] = pointsOf(p.pos, s); if (s) p.st[r.id] = s; else delete p.st[r.id];
      p.tp = Object.values(p.r).reduce((a, b) => a + b, 0);
    }
    F.meta.lineups = lineups;
    // every manager's points for the round, then the totals and the overall ranking
    const first = !r.scored, ranked = [];
    let sum = 0, cnt = 0, best = 0;
    const ids = []; store.scan('fteam', id => ids.push(id));
    for (const id of ids) {
      const u = db.fteam[id]; const rp = u?.rp?.[r.id]; if (!rp) { if (u?.tot != null && u.rp && Object.keys(u.rp).length) ranked.push([id, u.tot]); continue; }
      rp.p = rp.sq.reduce((a, pid) => a + (F.players[pid]?.r?.[r.id] || 0), 0) + (F.players[rp.cap]?.r?.[r.id] || 0);
      u.tot = Object.values(u.rp).reduce((a, x) => a + (x.p || 0) - (x.hit || 0), 0);
      sum += rp.p; cnt++; best = Math.max(best, rp.p); ranked.push([id, u.tot]);
    }
    ranked.sort((a, b) => b[1] - a[1]);
    ranked.forEach(([id, tot], i) => { const u = db.fteam[id]; if (first) u.prank = u.rank || null; u.rank = i + 1; });
    F.top = { n: ranked.length, at: Date.now(), list: ranked.slice(0, 100).map(([id, tot]) => ({ id, t: db.fteam[id].name, tot, m: nameOf(id) })) };
    r.avg = cnt ? Math.round(sum / cnt) : 0; r.max = best; r.scored = Date.now(); r.rescore = (r.rescore || 0) + 1;
    PV = null; save();
    if (first) notifyRound(r, ids).catch(e => console.log('Fantasy notify:', e.message));
    console.log(`Fantasy: ${r.id} scored for ${cnt} managers (line-ups ${lineups ? 'yes' : 'no'})`);
  }

  // ---------- deadlines: every squad is frozen for the round ----------
  function lockRound(r) {
    const i = F.rounds.indexOf(r), nx = F.rounds[i + 1] || null;
    const ids = []; store.scan('fteam', id => ids.push(id));
    const sel = {}; let mgr = 0;
    for (const id of ids) {
      const u = db.fteam[id]; if (!u || (u.sq || []).length !== 11) continue;
      const made = u.base ? u.sq.filter(p => !u.base.includes(p)).length : 0;
      const free = u.ftFor === r.id ? u.ft : freeFor(r, 2);
      const unlimited = !u.base || free >= 99 || (u.chip && u.chipR === r.id);
      const hit = unlimited ? 0 : Math.max(0, made - free) * HIT;
      (u.rp ||= {})[r.id] = { sq: [...u.sq], cap: u.sq.includes(u.cap) ? u.cap : u.sq[0], hit, chip: u.chipR === r.id ? u.chip : null };
      if (u.chipR === r.id && u.chip === 'lim' && u.limBack) { u.sq = [...u.limBack]; if (!u.sq.includes(u.cap)) u.cap = u.sq[0]; }   // Limitless lasts one round
      u.base = [...u.sq]; u.limBack = null;
      if (nx) { u.ftFor = nx.id; u.ft = r.st === 'L' && nx.st === 'L' ? 2 + Math.min(1, unlimited ? 0 : Math.max(0, free - made)) : freeFor(nx, 2); }
      for (const p of u.rp[r.id].sq) sel[p] = (sel[p] || 0) + 1; mgr++;
    }
    F.sel = sel; F.mgr = mgr; r.locked = Date.now(); PV = null; save();
    console.log(`Fantasy: ${r.id} locked for ${mgr} managers`);
  }

  // ---------- bot messages ----------
  const TXT = {
    en: { dl: '⏰ Golazo Fantasy: {r} locks in 3 hours. Check your team and your captain!', res: '🌟 Golazo Fantasy · {r}: you scored {p} points. Overall rank #{k}{d}.', btn: '▶ Open my team', join: '🏆 You joined the fantasy league "{n}". Your points count from the next deadline.', bad: 'That fantasy league link is not valid any more.' },
    ru: { dl: '⏰ Golazo Fantasy: {r} закрывается через 3 часа. Проверь состав и капитана!', res: '🌟 Golazo Fantasy · {r}: ты набрал {p} очков. Общее место #{k}{d}.', btn: '▶ Открыть мою команду', join: '🏆 Ты в фэнтези-лиге «{n}». Очки считаются со следующего дедлайна.', bad: 'Эта ссылка на фэнтези-лигу больше не работает.' },
    uz: { dl: '⏰ Golazo Fantasy: {r} 3 soatdan keyin yopiladi. Tarkib va sardorni tekshiring!', res: '🌟 Golazo Fantasy · {r}: siz {p} ochko to‘pladingiz. Umumiy o‘rin #{k}{d}.', btn: '▶ Jamoamni ochish', join: '🏆 Siz «{n}» fentezi ligasiga qo‘shildingiz. Ochkolar keyingi muddatdan hisoblanadi.', bad: 'Bu fentezi liga havolasi endi ishlamaydi.' },
  };
  const RNAME = { en: { L: 'Matchday {n}', PO: 'Play-offs, leg {l}', R16: 'Round of 16, leg {l}', QF: 'Quarter-finals, leg {l}', SF: 'Semi-finals, leg {l}', F: 'Final' },
    ru: { L: '{n}-й тур', PO: 'Плей-офф, {l}-й матч', R16: '1/8 финала, {l}-й матч', QF: '1/4 финала, {l}-й матч', SF: '1/2 финала, {l}-й матч', F: 'Финал' },
    uz: { L: '{n}-tur', PO: 'Pley-off, {l}-o‘yin', R16: '1/8 final, {l}-o‘yin', QF: '1/4 final, {l}-o‘yin', SF: 'Yarim final, {l}-o‘yin', F: 'Final' } };
  const rname = (r, lang) => (RNAME[lang] || RNAME.en)[r.st].replace('{n}', r.n).replace('{l}', r.leg);
  const link = () => `${WEBAPP_URL}?fantasy=1`;
  async function sendAll(ids, make) {
    let sent = 0;
    for (const id of ids) {
      const p = db.profile[id]; if (!p?.chat || p.noRemind) continue;
      const L = TXT[p.lang] || TXT.en, msg = make(L, p.lang || 'en', id); if (!msg) continue;
      try { await bot.api.sendMessage(id, msg, { reply_markup: new InlineKeyboard().webApp(L.btn, link()) }); sent++; }
      catch (e) { if (e.error_code === 403 && db.profile[id]) { db.profile[id].chat = false; save(); } }
      await new Promise(r => setTimeout(r, 60));
    }
    return sent;
  }
  async function notifyRound(r, ids) {
    const sent = await sendAll(ids, (L, lang, id) => {
      const u = db.fteam[id], rp = u?.rp?.[r.id]; if (!rp) return null;
      const d = u.prank && u.rank ? (u.prank > u.rank ? ` (↑${u.prank - u.rank})` : u.prank < u.rank ? ` (↓${u.rank - u.prank})` : '') : '';
      return L.res.replace('{r}', rname(r, lang)).replace('{p}', rp.p - (rp.hit || 0)).replace('{k}', u.rank).replace('{d}', d);
    });
    console.log(`Fantasy: results for ${r.id} sent to ${sent}`);
  }
  async function remindDeadline(r) {
    const ids = []; store.scan('fteam', (id, u) => { if ((u.sq || []).length === 11) ids.push(id); });
    const sent = await sendAll(ids, (L, lang) => L.dl.replace('{r}', rname(r, lang)));
    console.log(`Fantasy: deadline reminder for ${r.id} sent to ${sent}`);
  }

  // ---------- the clock: sync, lock, score, remind ----------
  let ticking = false;
  async function tick(force) {
    if (ticking || F.meta.src === 'none') return; ticking = true;
    try {
      const t = Date.now(), S = F.meta.synced, live = liveRound();
      if (force || !S.teams || t - S.teams > 24 * 3600e3) await syncTeams();
      if (force || !S.matches || t - S.matches > (live ? 5 : 30) * 60e3) await syncMatches();
      // the game opens only with real squads (keepers included); without them nothing is locked or scored
      F.ready = Object.keys(F.players).length >= 100 && Object.values(F.players).filter(p => p.pos === 'GK').length >= 10 && F.rounds.length > 0;
      if (!F.ready) { F.meta.err = F.meta.squads ? null : 'No squads from the data feed: Golazo Fantasy needs the football-data.org Deep Data plan.'; save(); return; }
      for (const r of F.rounds) if (now() >= r.dl && !r.locked) lockRound(r);
      for (const r of F.rounds) {
        if (!r.locked || !finished(r)) continue;
        const settle = now() - r.end > 2.25 * 3600e3;   // give the data a little time after the last game
        if (!r.scored && settle) await scoreRound(r);
        else if (r.scored && r.rescore < 3 && now() - r.scored > 6 * 3600e3) await scoreRound(r);   // pick up late corrections
      }
      const nx = nextRound();
      if (nx && !nx.reminded && nx.dl - now() < 3 * 3600e3 && nx.dl - now() > 20 * 60e3) { nx.reminded = Date.now(); save(); remindDeadline(nx).catch(e => console.log('Fantasy remind:', e.message)); }
      F.meta.err = null; save();
    } catch (e) { F.meta.err = e.message; console.log('⚠️  Fantasy:', e.message); }
    finally { ticking = false; }
  }
  if (F.meta.src !== 'none') { setTimeout(() => tick(), 6000); setInterval(() => tick(), 60e3).unref?.(); }

  // ---------- what the app sees ----------
  let PV = null;   // the player list, cached until something changes
  function playerList() {
    if (PV) return PV;
    const mgr = F.mgr || 0, last = lastDone();
    const list = Object.values(F.players).map(p => [p.id, p.n, p.s, p.c, p.pos, p.pr, p.tp || 0, mgr ? Math.round((F.sel[p.id] || 0) / mgr * 1000) / 10 : 0, last ? p.r?.[last.id] ?? null : null]);
    PV = { v: Date.now(), list };
    return PV;
  }
  const clubsOut = () => Object.fromEntries(Object.values(F.clubs).map(c => [c.id, { s: c.name, t: c.tla, k: c.kit, o: clubOut(c.id) || undefined }]));
  function fixturesOf(r) {
    if (!r) return {};
    const fx = {};
    for (const id of r.m) { const m = F.matches[id]; if (!m?.h || !m?.a) continue; fx[m.h] = { o: m.a, h: 1, ko: m.ko, s: m.s, sc: m.sh != null ? [m.sh, m.sa] : null }; fx[m.a] = { o: m.h, h: 0, ko: m.ko, s: m.s, sc: m.sh != null ? [m.sa, m.sh] : null }; }
    return fx;
  }
  const roundOut = (r, lang) => r && { id: r.id, n: r.n, st: r.st, leg: r.leg, name: rname(r, lang), dl: r.dl, end: r.end, state: state(r), budget: budgetFor(r), maxClub: maxClubFor(r), chipOk: chipOk(r), avg: r.avg ?? null, max: r.max ?? null };
  function transfersInfo(u, r) {
    if (!u || !r) return null;
    const unlimited = !u.base || (u.chip && u.chipR === r.id);
    const free = u.ftFor === r.id ? u.ft : freeFor(r, 2);
    const made = u.base ? (u.sq || []).filter(p => !u.base.includes(p)).length : 0;
    return { free: unlimited ? 99 : free, made, cost: unlimited || free >= 99 ? 0 : Math.max(0, made - free) * HIT };
  }
  function view(uid) {
    const lang = profile(uid).lang || 'en';
    const u = db.fteam[uid] || null, nx = nextRound(), lv = liveRound(), ld = lastDone();
    const me = u && {
      name: u.name, sq: u.sq || [], cap: u.cap || null, tot: u.tot || 0, rank: u.rank || null, prank: u.prank || null,
      base: u.base || null, tr: transfersInfo(u, nx), chips: { wc: u.wcUsed || null, lim: u.limUsed || null }, chip: u.chipR === nx?.id ? u.chip : null,
      rounds: Object.entries(u.rp || {}).map(([id, x]) => ({ id, p: x.p ?? null, hit: x.hit || 0, chip: x.chip || null })),
      live: lv && u.rp?.[lv.id] ? { sq: u.rp[lv.id].sq, cap: u.rp[lv.id].cap, cs: !!u.rp[lv.id].cs } : null,
      last: ld && u.rp?.[ld.id] ? { id: ld.id, sq: u.rp[ld.id].sq, cap: u.rp[ld.id].cap, p: u.rp[ld.id].p, hit: u.rp[ld.id].hit || 0 } : null,
      lg: u.lg || [],
    };
    return {
      ready: !!F.ready, src: F.meta.src, full: !!F.meta.squads, lineups: F.meta.lineups ?? null, now: now(),
      next: roundOut(nx, lang), live: roundOut(lv, lang), last: roundOut(ld, lang), first: roundOut(F.rounds[0], lang),
      n: F.top.n || F.mgr || 0, clubs: clubsOut(), fx: fixturesOf(nx), lfx: fixturesOf(lv || ld), me, defName: defaultName(uid),
      rules: { budget: BUDGET, ko: BUDGET + KO_EXTRA, hit: HIT },
    };
  }
  function defaultName(uid) { const tm = db.teams[uid]; return tm?.name ? String(tm.name).slice(0, 24) : `${nameOf(uid)} XI`.slice(0, 24); }

  // ---------- checks for a squad ----------
  function check(sq, r, u, chip) {
    if (!Array.isArray(sq) || sq.length !== 11 || new Set(sq).size !== 11) return 'size';
    const ps = sq.map(id => F.players[id]); if (ps.some(p => !p)) return 'player';
    const cnt = { GK: 0, DEF: 0, MID: 0, FWD: 0 }; ps.forEach(p => cnt[p.pos]++);
    for (const [k, [lo, hi]] of Object.entries(LIMITS)) if (cnt[k] < lo || cnt[k] > hi) return 'shape';
    const lim = chip === 'lim' || (u?.chip === 'lim' && u.chipR === r.id);
    if (!lim && ps.reduce((a, p) => a + p.pr, 0) > budgetFor(r)) return 'budget';
    const per = {}; for (const p of ps) per[p.c] = (per[p.c] || 0) + 1;
    if (Object.values(per).some(n => n > maxClubFor(r))) return 'club';
    const had = new Set(u?.sq || []);
    if (ps.some(p => !had.has(p.id) && clubOut(p.c))) return 'out';
    return null;
  }

  // ---------- routes ----------
  app.post('/api/fan', (req, res) => { const u = auth(req, res); if (!u) return; res.json(view(u.id)); });
  app.post('/api/fan/players', (req, res) => { const u = auth(req, res); if (!u) return; const pv = playerList(); if (+req.body.v === pv.v) return res.json({ v: pv.v, same: true }); res.json(pv); });
  app.post('/api/fan/save', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const r = nextRound(); if (!r) return res.status(409).json({ error: 'over' });
    const u = (db.fteam[a.id] ||= { name: defaultName(a.id), sq: [], cap: null, rp: {}, tot: 0, joined: r.id });
    if (liveRound() && u.base) return res.status(409).json({ error: 'live' });
    const sq = (req.body.sq || []).map(Number), chip = ['wc', 'lim'].includes(req.body.chip) ? req.body.chip : null;
    if (chip) {
      if (!chipOk(r)) return res.status(400).json({ error: 'chipround' });
      if ((chip === 'wc' && u.wcUsed) || (chip === 'lim' && u.limUsed) || (u.chipR === r.id && u.chip && u.chip !== chip)) return res.status(400).json({ error: 'chipused' });
    }
    const bad = check(sq, r, u, chip); if (bad) return res.status(400).json({ error: bad });
    if (chip && u.chipR !== r.id) {
      u.chip = chip; u.chipR = r.id; if (chip === 'wc') u.wcUsed = r.id; else { u.limUsed = r.id; u.limBack = [...((u.sq || []).length === 11 ? u.sq : u.base || sq)]; }   // after the round the team goes back to the one saved before the chip
    }
    const old = u.sq || [];
    u.sq = sq; u.cap = sq.includes(+req.body.cap) ? +req.body.cap : (sq.includes(u.cap) ? u.cap : [...sq].sort((x, y) => F.players[y].pr - F.players[x].pr)[0]);
    const nm = String(req.body.name || '').replace(/[<>]/g, '').trim().slice(0, 24); if (nm) u.name = nm;
    if (old.length !== 11) F.mgr = (F.mgr || 0) + 1;
    for (const p of old) if (F.sel[p]) F.sel[p]--; for (const p of sq) F.sel[p] = (F.sel[p] || 0) + 1;
    PV = null; save();
    res.json(view(a.id));
  });
  app.post('/api/fan/captain', (req, res) => {   // during a live round: move the armband once, to a player whose game hasn't started
    const a = auth(req, res); if (!a) return;
    const u = db.fteam[a.id], pid = +req.body.pid, lv = liveRound(), nx = nextRound();
    if (!lv) { if (!u || !u.sq?.includes(pid) || !nx) return res.status(400).json({ error: 'cap' }); u.cap = pid; save(); return res.json(view(a.id)); }
    const rp = u?.rp?.[lv.id]; if (!rp || !rp.sq.includes(pid)) return res.status(400).json({ error: 'cap' });
    if (rp.cs) return res.status(409).json({ error: 'capused' });
    const fx = fixturesOf(lv), started = cid => !fx[cid] || now() >= fx[cid].ko;
    if (started(F.players[pid].c)) return res.status(409).json({ error: 'started' });
    rp.cap = pid; rp.cs = true; save(); res.json(view(a.id));
  });
  app.post('/api/fan/player', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const p = F.players[+req.body.pid]; if (!p) return res.status(404).json({ error: 'player' });
    const lang = profile(a.id).lang || 'en', nx = nextRound(), fx = fixturesOf(nx)[p.c] || null;
    res.json({ id: p.id, n: p.n, c: p.c, pos: p.pos, pr: p.pr, tp: p.tp || 0, nat: p.nat, sel: F.mgr ? Math.round((F.sel[p.id] || 0) / F.mgr * 1000) / 10 : 0,
      rounds: F.rounds.filter(r => p.r?.[r.id] != null).map(r => ({ id: r.id, name: rname(r, lang), p: p.r[r.id], s: p.st?.[r.id] || null })), next: fx, out: clubOut(p.c) });
  });
  function leagueRow(code, uid) {
    const L = F.leagues[code]; if (!L) return null;
    const rows = L.members.map(id => ({ id, t: db.fteam[id]?.name || nameOf(id), m: nameOf(id), tot: db.fteam[id]?.tot || 0 })).sort((x, y) => y.tot - x.tot);
    return { code, name: L.name, n: rows.length, rank: rows.findIndex(x => String(x.id) === String(uid)) + 1, rows, owner: String(L.owner) === String(uid) };
  }
  app.post('/api/fan/board', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const u = db.fteam[a.id], lang = profile(a.id).lang || 'en';
    const top = (F.top.list || []).slice(0, 50).map((x, i) => ({ rank: i + 1, t: x.t, m: x.m, tot: x.tot, me: String(x.id) === String(a.id), ...who(x.id) }));
    const leagues = (u?.lg || []).map(c => leagueRow(c, a.id)).filter(Boolean).map(({ rows, ...x }) => x);
    let clan = null; const cc = profile(a.id).clan, C = cc && db.clans?.[cc];
    if (C) { const rows = C.members.filter(id => db.fteam[id]?.rp && Object.keys(db.fteam[id].rp).length).map(id => ({ id, tot: db.fteam[id].tot || 0 })).sort((x, y) => y.tot - x.tot); clan = { name: C.name, n: rows.length, rank: rows.findIndex(x => String(x.id) === String(a.id)) + 1 }; }
    const rounds = F.rounds.filter(r => r.scored).map(r => ({ id: r.id, name: rname(r, lang), my: u?.rp?.[r.id] ? (u.rp[r.id].p || 0) - (u.rp[r.id].hit || 0) : null, avg: r.avg, max: r.max }));
    res.json({ top, n: F.top.n || 0, me: u ? { t: u.name, tot: u.tot || 0, rank: u.rank || null, prank: u.prank || null } : null, leagues, clan, rounds });
  });
  app.post('/api/fan/league', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const row = leagueRow(String(req.body.code || '').toUpperCase(), a.id); if (!row) return res.status(404).json({ error: 'league' });
    row.rows = row.rows.map((x, i) => ({ rank: i + 1, t: x.t, m: x.m, tot: x.tot, me: String(x.id) === String(a.id), ...who(x.id) }));
    row.link = `https://t.me/${BOT_USERNAME}?start=fl_${row.code}`;
    res.json(row);
  });
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  app.post('/api/fan/league/create', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const u = db.fteam[a.id]; if (!u || (u.sq || []).length !== 11) return res.status(400).json({ error: 'team' });
    if ((u.lg || []).length >= 10) return res.status(400).json({ error: 'many' });
    const name = String(req.body.name || '').replace(/[<>]/g, '').trim().slice(0, 28); if (!name) return res.status(400).json({ error: 'name' });
    let code; do { code = Array.from({ length: 6 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join(''); } while (F.leagues[code]);
    F.leagues[code] = { code, name, owner: a.id, members: [a.id], at: Date.now() }; (u.lg ||= []).push(code); save();
    res.json({ code });
  });
  function joinLeague(uid, code) {
    code = String(code || '').toUpperCase().trim(); const L = F.leagues[code]; if (!L) return { error: 'league' };
    const u = (db.fteam[uid] ||= { name: defaultName(uid), sq: [], cap: null, rp: {}, tot: 0 });
    if (!L.members.some(m => String(m) === String(uid))) { if (L.members.length >= 500) return { error: 'full' }; L.members.push(uid); }
    if (!(u.lg ||= []).includes(code)) u.lg.push(code);
    save(); return { L };
  }
  app.post('/api/fan/league/join', (req, res) => { const a = auth(req, res); if (!a) return; const r = joinLeague(a.id, req.body.code); if (r.error) return res.status(400).json(r); res.json({ code: r.L.code }); });
  app.post('/api/fan/league/leave', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const code = String(req.body.code || '').toUpperCase(), L = F.leagues[code], u = db.fteam[a.id];
    if (L) { L.members = L.members.filter(m => String(m) !== String(a.id)); if (!L.members.length) delete F.leagues[code]; else if (String(L.owner) === String(a.id)) L.owner = L.members[0]; }
    if (u?.lg) u.lg = u.lg.filter(c => c !== code); save(); res.json({ ok: true });
  });
  if (DEV) app.post('/api/fan/dev', async (req, res) => {   // test helpers: move the fake clock, run the clock now
    if (req.body.op === 'clock' && FAKE) F.fake.off = (F.fake.off || 0) + (+req.body.h || 0) * 3600e3;
    if (req.body.op === 'at' && FAKE) { const r = roundById(req.body.r); if (r) F.fake.off += (r.dl + (+req.body.min || 0) * 60e3) - now(); }
    await tick(true); res.json({ now: now(), rounds: F.rounds.map(r => ({ id: r.id, state: state(r), locked: !!r.locked, scored: !!r.scored })), players: Object.keys(F.players).length });
  });

  // ---------- admin ----------
  bot.command('fantasy', async ctx => {
    if (!isAdminId(ctx.from.id)) return;
    const arg = String(ctx.match || '').trim();
    if (arg === 'sync') { await tick(true); }
    if (arg === 'reprice') {
      if (F.rounds.some(r => r.locked)) return ctx.reply('Prices are fixed once the first round has locked.');
      for (const p of Object.values(F.players)) p.pr = priceOf(p.pos, p.c, p.n); PV = null; save();
    }
    const nx = nextRound(), lv = liveRound();
    ctx.reply([`Golazo Fantasy · data: ${F.meta.src}${F.meta.src === 'fd' ? ` (${COMP})` : ''}`,
      `Clubs ${Object.keys(F.clubs).length} · players ${Object.keys(F.players).length} · squads ${F.meta.squads ? 'yes' : 'NO (needs the Deep Data plan)'} · line-ups ${F.meta.lineups == null ? 'not seen yet' : F.meta.lineups ? 'yes' : 'NO'}`,
      `Rounds ${F.rounds.length} · next ${nx ? `${nx.id} locks ${new Date(nx.dl).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '—'}${lv ? ` · live ${lv.id}` : ''}`,
      `Managers ${F.mgr || 0} · leagues ${Object.keys(F.leagues).length} · ready ${F.ready ? 'yes' : 'no'}`,
      F.meta.err ? `Last error: ${F.meta.err}` : 'No errors.', '', '/fantasy sync · /fantasy reprice'].join('\n'));
  });

  return { joinLeague: (uid, code) => joinLeague(uid, code), TXT, tick, view };
};
