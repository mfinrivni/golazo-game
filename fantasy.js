// Golazo Fantasy · European nights
// A fantasy game that follows the real Champions League, with the usual Champions League fantasy rules:
//  - a squad of 15 (2 keepers, 5 defenders, 5 midfielders, 3 forwards) for 100.0 (105.0 from the knockouts)
//  - each round you pick 11 starters and order a bench of 4; a starter who doesn't play is replaced from the bench
//  - captain scores double (the vice-captain if the captain doesn't play); at most 3 players per club, more later on
//  - 2 free transfers per matchday in the league phase (one unused carries over), unlimited before the knockout
//    play-offs and the round of 16, a set number later; each extra transfer costs 4 points; Wildcard and Limitless once each
// Data, in this order of choice:
//  - HIGHLIGHTLY_API_KEY: Highlightly (free plan, 100 requests a day): fixtures, per-player match stats, events
//  - FOOTBALL_DATA_KEY: football-data.org (squads, line-ups and goals need its paid Deep Data plan)
//  - neither, on a laptop in DEV_MODE: a pretend season (fantasy-fake.js) for testing
// Club crests are never shown: shirts are drawn in each club's colours.
'use strict';
const crypto = require('crypto');

const GOALPTS = { GK: 6, DEF: 6, MID: 5, FWD: 4 };
const CSPTS = { GK: 4, DEF: 4, MID: 1, FWD: 0 };
const BASEPRICE = { GK: 40, DEF: 40, MID: 45, FWD: 45 };           // prices are kept in tenths: 45 = 4.5
const SQUAD = { GK: 2, DEF: 5, MID: 5, FWD: 3 };
const XI = { GK: [1, 1], DEF: [3, 5], MID: [2, 5], FWD: [1, 3] };
const MAXCLUB = { L: 3, PO: 4, R16: 4, QF: 5, SF: 6, F: 8 };
const FREE_T = { PO1: 99, PO2: 2, R161: 99, R162: 3, QF1: 5, QF2: 3, SF1: 5, SF2: 3, F: 5 };   // 99 = unlimited
const NO_CHIP = new Set(['L1', 'PO1', 'R161']);
const STAGE_N = { PO: 8, R16: 10, QF: 12, SF: 14, F: 16 };          // fantasy matchday number = this + leg
const HIT = 4;
const POSES = ['GK', 'DEF', 'MID', 'FWD'];

module.exports = function fantasy(ctx) {
  const { app, bot, tell, db, store, save, auth, profile, nameOf, who, isAdminId, InlineKeyboard, WEBAPP_URL, BOT_USERNAME, DEV, PLAYERS, list } = ctx;
  const FDKEY = (process.env.FOOTBALL_DATA_KEY || '').trim(), HLKEY = (process.env.HIGHLIGHTLY_API_KEY || '').trim();
  const CHOICE = (process.env.FANTASY_SOURCE || '').trim();
  const KIND = CHOICE || (HLKEY ? 'hl' : FDKEY ? 'fd' : DEV ? 'fake' : 'none');
  const BUDGET = Math.round((+process.env.FANTASY_BUDGET || 100) * 10), KO_EXTRA = 50;

  db.fan ||= {}; const F = db.fan;
  F.meta ||= { synced: {}, err: null };
  F.clubs ||= {}; F.players ||= {}; F.matches ||= {}; F.rounds ||= []; F.leagues ||= {}; F.sel ||= {}; F.top ||= { list: [], n: 0 }; F.ms ||= {};
  F.meta.src = KIND; F.meta.synced ||= {};
  if (F.kind && F.kind !== KIND && !F.mgr) { F.clubs = {}; F.players = {}; F.matches = {}; F.rounds = []; F.ms = {}; F.sel = {}; F.top = { list: [], n: 0 }; F.meta.synced = {}; F.priced = 0; F.meta.lineups = null; }   // a new data source has its own ids
  F.kind = KIND;
  if (F.v !== 2) { F.v = 2; db.fteam ||= {}; store.scan?.('fteam', id => { const u = db.fteam[id]; if (u && (u.sq || []).length === 11) { u.sq = []; u.xi = []; u.bench = []; u.base = null; } }); }   // the 11-player test version → 15
  db.fteam ||= {};
  if (KIND === 'fake') F.fake ||= { t0: Date.now(), off: 0 };
  const now = () => Date.now() + (KIND === 'fake' ? F.fake.off || 0 : DEV ? F.meta.devOff || 0 : 0);
  const today = () => new Date().toISOString().slice(0, 10);

  // ---------- helpers ----------
  const norm = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[øłđıßæ]/g, c => ({ ø: 'o', ł: 'l', đ: 'd', ı: 'i', ß: 'ss', æ: 'ae' }[c])).replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ').trim();
  const RATING = new Map();
  for (const p of PLAYERS) { if (p.legend) continue; RATING.set(norm(p.name), p.cap); const w = norm(p.name).split(' '); if (w.length > 1) RATING.set(w[0][0] + ' ' + w[w.length - 1], p.cap); }
  const ratingOf = name => { const n = norm(name); if (RATING.has(n)) return RATING.get(n); const w = n.split(' '); return w.length > 1 ? RATING.get(w[0][0] + ' ' + w[w.length - 1]) ?? RATING.get(w[w.length - 1]) : RATING.get(n); };
  function posOf(s) {
    s = String(s || '').toLowerCase();
    if (/goal|keeper/.test(s)) return 'GK';
    if (/back|defen|sweeper/.test(s)) return 'DEF';
    if (/mid/.test(s)) return 'MID';
    if (/wing|forward|offen|strik|attack/.test(s)) return 'FWD';
    return null;
  }
  const shortName = n => { const w = String(n || '').trim().split(/\s+/); if (w.length < 2) return w[0] || '?'; const last = w[w.length - 1]; return /^(jr\.?|junior|ii|iii)$/i.test(last) && w.length > 2 ? `${w[w.length - 2]} ${last}` : last; };
  // Club colours (shirts only, never crests) and three-letter names, matched on words of the club's name
  const KITS = [
    ['paris fc', '#13306b', '#f4f7f2', 0, 'PFC'], ['union berlin', '#eb1923', '#f4f7f2', 0, 'FCU'], ['st pauli', '#5b3a29', '#f4f7f2', 0, 'STP'], ['hamburg', '#f4f7f2', '#0a3f86', 0, 'HSV'],
    ['brighton', '#0057b8', '#f4f7f2', 1, 'BHA'], ['brentford', '#e30613', '#f4f7f2', 1, 'BRE'], ['bournemouth', '#da291c', '#15181c', 1, 'BOU'], ['crystal palace', '#1b458f', '#c4122e', 1, 'CRY'],
    ['everton', '#003399', '#f4f7f2', 0, 'EVE'], ['fulham', '#f4f7f2', '#15181c', 0, 'FUL'], ['west ham', '#7a263a', '#1bb1e7', 5, 'WHU'], ['wolverhampton', '#fdb913', '#15181c', 0, 'WOL'], ['wolves', '#fdb913', '#15181c', 0, 'WOL'],
    ['nottingham', '#dd0000', '#f4f7f2', 0, 'NFO'], ['leeds', '#f4f7f2', '#1d428a', 0, 'LEE'], ['burnley', '#6c1d45', '#99d6ea', 5, 'BUR'], ['sunderland', '#eb172b', '#f4f7f2', 1, 'SUN'], ['leicester', '#003090', '#fdbe11', 0, 'LEI'],
    ['ipswich', '#3a64a3', '#f4f7f2', 0, 'IPS'], ['southampton', '#d71920', '#f4f7f2', 1, 'SOU'], ['watford', '#fbee23', '#ed2127', 0, 'WAT'], ['norwich', '#fff200', '#00a650', 0, 'NOR'], ['sheffield', '#ee2737', '#f4f7f2', 1, 'SHU'], ['coventry', '#87ceeb', '#f4f7f2', 0, 'COV'],
    ['valencia', '#f4f7f2', '#15181c', 0, 'VAL'], ['osasuna', '#d91a21', '#0a346f', 0, 'OSA'], ['celta', '#8ac3ee', '#f4f7f2', 0, 'CEV'], ['getafe', '#005999', '#f4f7f2', 0, 'GET'], ['mallorca', '#e20613', '#15181c', 0, 'MLL'],
    ['rayo', '#f4f7f2', '#e53027', 4, 'RAY'], ['alaves', '#0761af', '#f4f7f2', 1, 'ALA'], ['espanyol', '#007fc8', '#f4f7f2', 1, 'ESP'], ['las palmas', '#ffe400', '#0066b3', 0, 'LPA'], ['leganes', '#f4f7f2', '#0f4c99', 1, 'LEG'],
    ['valladolid', '#5b2b82', '#f4f7f2', 1, 'VLL'], ['levante', '#004b9b', '#a3192e', 1, 'LEV'], ['elche', '#f4f7f2', '#05642c', 4, 'ELC'], ['oviedo', '#0047ab', '#f4f7f2', 0, 'OVI'], ['cadiz', '#ffe500', '#0045a5', 0, 'CAD'], ['granada', '#e30613', '#f4f7f2', 3, 'GRA'],
    ['fiorentina', '#5b2b82', '#f4f7f2', 0, 'FIO'], ['torino', '#8a1e03', '#f4f7f2', 0, 'TOR'], ['udinese', '#15181c', '#f4f7f2', 1, 'UDI'], ['genoa', '#ad1919', '#002350', 5, 'GEN'], ['cagliari', '#a6192e', '#002350', 5, 'CAG'],
    ['lecce', '#ffe600', '#e30613', 1, 'LEC'], ['verona', '#002f6c', '#ffd200', 0, 'VER'], ['parma', '#ffe500', '#002f6c', 0, 'PAR'], ['como', '#003e7e', '#f4f7f2', 0, 'COM'], ['empoli', '#005bab', '#f4f7f2', 0, 'EMP'],
    ['monza', '#e30613', '#f4f7f2', 4, 'MON'], ['venezia', '#15181c', '#f46a25', 0, 'VEN'], ['sassuolo', '#00a752', '#15181c', 1, 'SAS'], ['pisa', '#15181c', '#005baa', 1, 'PIS'], ['cremonese', '#a6192e', '#9ea2a2', 1, 'CRE'], ['salernitana', '#8b0000', '#f4f7f2', 0, 'SLR'], ['frosinone', '#ffe600', '#005ca9', 0, 'FRO'],
    ['monchengladbach', '#f4f7f2', '#15181c', 0, 'BMG'], ['gladbach', '#f4f7f2', '#15181c', 0, 'BMG'], ['mainz', '#c3141e', '#f4f7f2', 0, 'M05'], ['augsburg', '#f4f7f2', '#ba3733', 0, 'FCA'], ['bremen', '#1d9053', '#f4f7f2', 0, 'SVW'],
    ['heidenheim', '#e2001a', '#003b79', 0, 'HDH'], ['koln', '#f4f7f2', '#ed1c24', 0, 'KOE'], ['bochum', '#005ca9', '#f4f7f2', 0, 'BOC'], ['kiel', '#003a87', '#f4f7f2', 0, 'KSV'], ['darmstadt', '#004e9e', '#f4f7f2', 0, 'D98'], ['dusseldorf', '#e30613', '#f4f7f2', 0, 'F95'],
    ['rennes', '#e13327', '#15181c', 0, 'REN'], ['rennais', '#e13327', '#15181c', 0, 'REN'], ['strasbourg', '#009fe3', '#f4f7f2', 0, 'RCS'], ['toulouse', '#5b2b82', '#f4f7f2', 0, 'TFC'], ['nantes', '#fce600', '#00845a', 0, 'NAN'], ['reims', '#e30613', '#f4f7f2', 0, 'REI'],
    ['montpellier', '#00264d', '#f37021', 0, 'MHS'], ['auxerre', '#f4f7f2', '#00539f', 0, 'AUX'], ['le havre', '#7ac3ea', '#00255c', 0, 'HAC'], ['lorient', '#f58113', '#15181c', 0, 'FCL'], ['metz', '#7b0f2a', '#f4f7f2', 0, 'MET'], ['saint etienne', '#009639', '#f4f7f2', 0, 'ASSE'],
    ['real madrid', '#f4f7f2', '#13306b', 0, 'RMA'], ['barcelona', '#004d98', '#a50044', 1, 'BAR'], ['atletico', '#f4f7f2', '#cb3524', 1, 'ATM'], ['athletic', '#ee2523', '#f4f7f2', 1, 'ATH'],
    ['villarreal', '#ffe667', '#005187', 0, 'VIL'], ['real sociedad', '#f4f7f2', '#0067b1', 1, 'RSO'], ['betis', '#f4f7f2', '#00954c', 1, 'BET'], ['sevilla', '#f4f7f2', '#d4001f', 0, 'SEV'], ['girona', '#f4f7f2', '#cd2534', 1, 'GIR'],
    ['bayern', '#dc052d', '#f4f7f2', 0, 'BAY'], ['dortmund', '#fde100', '#15181c', 0, 'BVB'], ['leipzig', '#f4f7f2', '#dd0741', 0, 'RBL'], ['leverkusen', '#e32221', '#15181c', 5, 'B04'], ['stuttgart', '#f4f7f2', '#e32219', 2, 'VFB'],
    ['frankfurt', '#15181c', '#e1000f', 0, 'SGE'], ['wolfsburg', '#65b32e', '#f4f7f2', 0, 'WOB'], ['freiburg', '#15181c', '#e30613', 0, 'SCF'], ['hoffenheim', '#1961b5', '#f4f7f2', 0, 'TSG'],
    ['manchester city', '#6cabdd', '#f4f7f2', 0, 'MCI'], ['man city', '#6cabdd', '#f4f7f2', 0, 'MCI'], ['manchester united', '#da291c', '#f4f7f2', 0, 'MUN'], ['man united', '#da291c', '#f4f7f2', 0, 'MUN'],
    ['liverpool', '#c8102e', '#f4f7f2', 0, 'LIV'], ['arsenal', '#ef0107', '#f4f7f2', 5, 'ARS'], ['chelsea', '#034694', '#f4f7f2', 0, 'CHE'], ['tottenham', '#f4f7f2', '#132257', 0, 'TOT'], ['newcastle', '#f4f7f2', '#15181c', 1, 'NEW'], ['aston villa', '#670e36', '#95bfe5', 5, 'AVL'],
    ['paris', '#004170', '#da291c', 0, 'PSG'], ['marseille', '#f4f7f2', '#2faee0', 0, 'OM'], ['monaco', '#e7192e', '#f4f7f2', 3, 'ASM'], ['lille', '#e01e13', '#24216a', 0, 'LIL'], ['lens', '#fbe117', '#e3001b', 2, 'RCL'], ['lyon', '#f4f7f2', '#da0812', 0, 'OL'], ['brest', '#e30613', '#f4f7f2', 0, 'SB29'], ['nice', '#e2001a', '#15181c', 1, 'NIC'],
    ['inter', '#0068a8', '#15181c', 1, 'INT'], ['milan', '#fb090b', '#15181c', 1, 'MIL'], ['juventus', '#f4f7f2', '#15181c', 1, 'JUV'], ['napoli', '#12a0d7', '#f4f7f2', 0, 'NAP'], ['roma', '#8e1f2f', '#f0bc42', 0, 'ROM'], ['atalanta', '#1e71b8', '#15181c', 1, 'ATA'], ['lazio', '#87d8f7', '#f4f7f2', 0, 'LAZ'], ['bologna', '#1a2f48', '#a21c26', 1, 'BOL'],
    ['benfica', '#e4002b', '#f4f7f2', 0, 'BEN'], ['porto', '#f4f7f2', '#00428c', 1, 'POR'], ['sporting', '#f4f7f2', '#008057', 2, 'SCP'], ['braga', '#e30613', '#f4f7f2', 5, 'BRA'],
    ['psv', '#ed1c24', '#f4f7f2', 1, 'PSV'], ['ajax', '#f4f7f2', '#d2122e', 3, 'AJA'], ['feyenoord', '#f4f7f2', '#e30613', 3, 'FEY'], ['brugge', '#0074bd', '#15181c', 1, 'BRU'], ['union', '#ffd200', '#003b8e', 0, 'USG'], ['anderlecht', '#4f2d7f', '#f4f7f2', 0, 'AND'],
    ['celtic', '#f4f7f2', '#018749', 2, 'CEL'], ['rangers', '#1b458f', '#f4f7f2', 0, 'RAN'], ['galatasaray', '#a90432', '#fdb912', 3, 'GAL'], ['fenerbahce', '#fff200', '#00205b', 1, 'FEN'], ['besiktas', '#15181c', '#f4f7f2', 3, 'BJK'],
    ['shakhtar', '#f27c00', '#15181c', 0, 'SHA'], ['crvena', '#e2001a', '#f4f7f2', 1, 'CZV'], ['red star', '#e2001a', '#f4f7f2', 1, 'CZV'], ['salzburg', '#f4f7f2', '#d6001c', 0, 'SAL'], ['sturm', '#15181c', '#f4f7f2', 1, 'STU'], ['lask', '#15181c', '#f4f7f2', 1, 'LAS'],
    ['young boys', '#fcde00', '#15181c', 0, 'YB'], ['slavia', '#f4f7f2', '#e30613', 3, 'SLA'], ['sparta', '#a1192f', '#f4f7f2', 0, 'SPA'], ['plzen', '#d0021b', '#0b2d6e', 3, 'PLZ'], ['kobenhavn', '#f4f7f2', '#0f2e6e', 0, 'FCK'], ['copenhagen', '#f4f7f2', '#0f2e6e', 0, 'FCK'], ['midtjylland', '#15181c', '#e2001a', 0, 'FCM'],
    ['bodo', '#ffdd00', '#15181c', 0, 'BOD'], ['glimt', '#ffdd00', '#15181c', 0, 'BOD'], ['viking', '#1d3f8a', '#f4f7f2', 0, 'VIK'], ['qarabag', '#15181c', '#f4f7f2', 1, 'QAR'], ['sabah', '#f28c00', '#15181c', 0, 'SAB'],
    ['olympiacos', '#e20613', '#f4f7f2', 1, 'OLY'], ['olympiakos', '#e20613', '#f4f7f2', 1, 'OLY'], ['aek', '#ffd700', '#15181c', 0, 'AEK'], ['panathinaikos', '#007a3d', '#f4f7f2', 0, 'PAO'], ['paok', '#15181c', '#f4f7f2', 1, 'PAOK'],
    ['barca', '#004d98', '#a50044', 1, 'BAR'], ['atleti', '#f4f7f2', '#cb3524', 1, 'ATM'], ['psg', '#004170', '#da291c', 0, 'PSG'], ['m gladbach', '#f4f7f2', '#15181c', 0, 'BMG'], ['hsv', '#f4f7f2', '#0a3f86', 0, 'HSV'],
    ['angers', '#15181c', '#f4f7f2', 1, 'ANG'], ['dinamo zagreb', '#0057a8', '#f4f7f2', 0, 'DZG'], ['slovan', '#6cace4', '#f4f7f2', 0, 'SLO'], ['ferencvaros', '#008f4c', '#f4f7f2', 1, 'FTC'], ['kairat', '#ffd200', '#15181c', 0, 'KAI'], ['pafos', '#0b2d6e', '#f4f7f2', 0, 'PAF'],
  ];
  const PAL = ['#e8453c', '#2f7de1', '#ffd23f', '#1f8a4f', '#9b5de5', '#ff8c42', '#00a6a6', '#7a1f2b', '#13306b', '#c9a227'];
  function kitOf(name, id) {
    const n = norm(name);
    for (const [k, a, b, p, t] of KITS) if (n.includes(k)) return { a, b, p, t };
    return { a: PAL[Math.abs(+id || 0) % PAL.length], b: '#f4f7f2', p: 0, t: null };
  }
  function addClub(id, name, tla) {
    if (id == null || F.alias?.[id] != null) return;
    const c = F.clubs[id] ||= { id, str: 0.4 };
    if (name && (!c.name || c.name === '?')) c.name = name; c.name ||= '?';
    const k = kitOf(c.name, id); c.kit = { a: k.a, b: k.b, p: k.p };
    c.tla = tla || c.tla || k.t || norm(name).split(' ').sort((x, y) => y.length - x.length)[0]?.slice(0, 3).toUpperCase() || '???';
  }

  // ---------- one club, one number ----------
  // The same club can arrive under two numbers: when the data source changes (each has its own numbers and spellings), or
  // when a source lists it twice. F.alias remembers "this number is really that club".
  F.alias ||= {};
  const cid = id => (id == null ? null : F.alias[id] ?? id);
  const FILL = new Set(['fc', 'cf', 'afc', 'ac', 'as', 'sc', 'sk', 'fk', 'sv', 'ss', 'ssc', 'rc', 'cd', 'ud', 'club', 'de', 'of', 'the', 'and']);
  const sigOf = name => kitOf(name, 0).t || norm(name).split(' ').filter(w => w && !FILL.has(w) && !/^\d+$/.test(w)).sort().join(' ');

  // ---------- data sources: each answers in the same shape ----------
  //  matches(): [{ id, ko, stage, md, h:{id,name}, a:{id,name}, s, sh, sa }]   s = FINISHED / TIMED / IN_PLAY / POSTPONED…
  //  stats(id, m): { lineups, people:[{id,name,pos,team}], stats: Map(id → {m,g,a,og,y,r,sv,pm,gc,cs}) }
  //  squads(): [{ id, name, tla, players:[{id,name,pos,nat}] }]   (empty when the source has no squads)
  let qTail = Promise.resolve(), lastCall = 0;
  const queued = run => { const p = qTail.then(run, run); qTail = p.catch(() => {}); return p; };
  // football-data.org (and the pretend season, which answers in its shape)
  function matchStatsFD(m, full) {
    const out = new Map(), sideOf = new Map(), on = new Map(), people = [];
    const end = full.score?.duration === 'REGULAR' || !full.score?.duration ? 90 : 120;
    const home = full.homeTeam || {}, away = full.awayTeam || {};
    const lineups = (home.lineup || []).length + (away.lineup || []).length > 0;
    for (const side of [home, away]) {
      for (const p of side.lineup || []) { sideOf.set(p.id, side.id); on.set(p.id, [0, end]); people.push({ id: p.id, name: p.name, pos: posOf(p.position), team: side.id }); }
      for (const p of side.bench || []) { sideOf.set(p.id, side.id); people.push({ id: p.id, name: p.name, pos: posOf(p.position), team: side.id }); }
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
    if (lineups) for (const [id, [a, b]] of on) {
      const x = st(id); x.m = Math.max(0, b - a);
      const mine = sideOf.get(id);
      x.gc = goals.filter(g => g.team?.id !== mine && (g.minute ?? 0) > a && (g.minute ?? 0) <= b).length;
      x.cs = x.m >= 60 && x.gc === 0;
    }
    return { stats: out, lineups, people: people.filter(p => p.pos) };
  }
  function fdSource(raw) {
    return {
      squads: async () => (await raw.teams()).map(t => ({ id: t.id, name: t.shortName || t.name, full: t.name, tla: t.tla, players: (t.squad || []).map(s => ({ id: s.id, name: s.name, pos: posOf(s.position), nat: s.nationality || '' })).filter(p => p.pos) })),
      matches: async () => (await raw.matches()).map(m => ({ id: m.id, ko: Date.parse(m.utcDate), stage: m.stage, md: m.matchday ?? null, h: m.homeTeam?.id ? { id: m.homeTeam.id, name: m.homeTeam.shortName || m.homeTeam.name } : null, a: m.awayTeam?.id ? { id: m.awayTeam.id, name: m.awayTeam.shortName || m.awayTeam.name } : null, s: m.status, sh: m.score?.fullTime?.home ?? null, sa: m.score?.fullTime?.away ?? null, pen: m.score?.penalties?.home != null ? [m.score.penalties.home, m.score.penalties.away] : undefined })),
      stats: async (id, m) => matchStatsFD(m, await raw.match(id)),
    };
  }
  function fdRaw() {
    const URL_ = (process.env.FOOTBALL_DATA_URL || 'https://api.football-data.org/v4').replace(/\/$/, ''), COMP = process.env.FANTASY_COMP || 'CL', GAP = +process.env.FANTASY_API_GAP_MS || 6500;
    const get = (path, deep) => queued(async () => {
      const wait = lastCall + GAP - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
      lastCall = Date.now();
      const h = { 'X-Auth-Token': FDKEY }; if (deep) Object.assign(h, { 'X-Unfold-Lineups': 'true', 'X-Unfold-Goals': 'true', 'X-Unfold-Bookings': 'true', 'X-Unfold-Subs': 'true' });
      const r = await fetch(URL_ + path, { headers: h });
      if (!r.ok) throw new Error(`football-data ${r.status} ${(await r.text()).slice(0, 120)}`);
      return r.json();
    });
    return { teams: async () => (await get(`/competitions/${COMP}/teams`)).teams || [], matches: async () => (await get(`/competitions/${COMP}/matches`)).matches || [], match: async id => { const j = await get(`/matches/${id}`, true); return j.match || j; } };
  }
  // Highlightly (free plan: 100 requests a day, counted here so the game never runs out mid-round)
  function hlSource() {
    const BASE = (process.env.HIGHLIGHTLY_URL || 'https://soccer.highlightly.net').replace(/\/$/, '');
    const LEAGUE = process.env.HIGHLIGHTLY_LEAGUE || 'UEFA Champions League', DAILY = +process.env.HIGHLIGHTLY_DAILY || 90;
    const d = new Date(), SEASON = +process.env.FANTASY_SEASON || (d.getUTCMonth() >= 6 ? d.getUTCFullYear() : d.getUTCFullYear() - 1);
    const left = () => { const q = F.meta.q?.d === today() ? F.meta.q : (F.meta.q = { d: today(), n: 0 }); return DAILY - q.n; };
    const get = path => queued(async () => {
      if (left() <= 0) throw new Error('daily request limit reached, continuing tomorrow');
      const wait = lastCall + 1200 - Date.now(); if (wait > 0) await new Promise(r => setTimeout(r, wait));
      lastCall = Date.now(); F.meta.q.n++;
      const r = await fetch(BASE + path, { headers: { 'x-rapidapi-key': HLKEY } });
      const rem = r.headers.get('x-ratelimit-requests-remaining'); if (rem != null) { F.meta.q.left = +rem; if (+rem <= 2) F.meta.q.n = DAILY; }
      if (!r.ok) throw new Error(`Highlightly ${r.status} ${(await r.text()).slice(0, 120)}`);
      return r.json();
    });
    const STATE = s => /^finished|awarded/i.test(s || '') ? 'FINISHED' : /postponed/i.test(s) ? 'POSTPONED' : /cancel/i.test(s) ? 'CANCELLED' : /not started|to be announced|unknown/i.test(s || '') ? 'TIMED' : 'IN_PLAY';
    const score = s => { const m = String(s || '').match(/(\d+)\s*-\s*(\d+)/); return m ? [+m[1], +m[2]] : [null, null]; };
    // only this competition: not the women's, youth or qualifying-only ones with nearly the same name
    const LID = process.env.HIGHLIGHTLY_LEAGUE ? null : '2486';
    const ours = m => (!LID || m.league?.id == null || String(m.league.id) === LID) && !/\b(women|femen\w*|frauen|youth|u\s?-?\d\d)\b/i.test(m.league?.name || '');
    const mapMatch = m => { const [sh, sa] = score(m.state?.score?.current); return { id: m.id, ko: Date.parse(m.date), stage: m.round, md: +(String(m.round || '').match(/(\d+)\s*$/) || [])[1] || null, h: m.homeTeam ? { id: m.homeTeam.id, name: m.homeTeam.name } : null, a: m.awayTeam ? { id: m.awayTeam.id, name: m.awayTeam.name } : null, s: STATE(m.state?.description), et: /extra|penalt/i.test(m.state?.description || '') || undefined, pen: (([x, y]) => (x == null ? undefined : [x, y]))(score(m.state?.score?.penalties)), sh, sa }; };
    const flat = st => { if (!Array.isArray(st)) return st || {}; const o = {}; for (const x of st) { if (x && typeof x === 'object') { if ('type' in x && 'value' in x) o[x.type] = x.value; else if ('name' in x && 'value' in x) o[x.name] = x.value; else Object.assign(o, x); } } return o; };
    const num = v => { const n = parseFloat(v); return Number.isFinite(n) ? n : 0; };
    return {
      left, get, season: SEASON,
      squads: async () => [],
      matches: async date => {
        const out = []; let off = 0;
        for (let k = 0; k < 6; k++) {
          const j = await get(`/matches?leagueName=${encodeURIComponent(LEAGUE)}&season=${SEASON}&limit=100&offset=${off}${date ? `&date=${date}` : ''}`);
          const data = j.data || []; out.push(...data.filter(ours).map(mapMatch)); off += data.length;
          if (!data.length || off >= (j.pagination?.totalCount ?? 0)) break;
        }
        return out;
      },
      stats: async (id, m, opt = {}) => {
        const box = await get(`/box-score/${id}`), teams = Array.isArray(box) ? box : box.data || [];
        // goal events give own goals and who was on the pitch for each goal; fetched once per game, a rescore reuses them
        let events = opt.ev ? opt.ev.map(([type, time, playerId, tid]) => ({ type, time, playerId, team: { id: tid } })) : null;
        if (!events && opt.events && left() > 25) { try { const e = await get(`/matches/${id}`); const x = Array.isArray(e) ? e[0] : Array.isArray(e.data) ? e.data[0] : e; events = x?.events || null; } catch {} }
        const stats = new Map(), people = [], on = new Map();
        const end = m?.et ? 120 : 90;
        for (const t of teams) for (const p of t.players || []) {
          const s = flat(p.statistics), pos = posOf(p.position), mins = num(p.minutesPlayed);
          if (!p.id) continue;
          people.push({ id: p.id, name: p.fullName || p.name, pos, team: cid(t.team?.id) });
          on.set(p.id, p.isSubstitute ? [end - mins, end] : [0, mins]);
          if (p.minutesPlayed == null) F.meta.noMinutes = (F.meta.noMinutes || 0) + 1;
          stats.set(p.id, { m: mins, g: num(s.goalsScored), a: num(s.assists), og: 0, y: num(s.cardsYellow) ? 1 : 0, r: num(s.cardsRed) ? 3 : num(s.cardsSecondYellow) ? 2 : 0, sv: num(s.goalsSaved), pm: num(s.penaltiesMissed), gcGK: num(s.goalsConceded), team: cid(t.team?.id) });
        }
        const goals = (events || []).filter(e => /goal|penalty/i.test(e.type || '') && !/cancel|disallow|miss|var|shootout/i.test(e.type || ''));
        for (const e of goals) {
          const pid = e.playerId ?? e.player?.id, own = /own/i.test(e.type), x = stats.get(pid), side = x?.team ?? cid(e.team?.id);
          if (own && x) x.og++;
          e._for = own ? (side == m?.h?.id ? m?.a?.id : m?.h?.id) : side;   // the team that the goal counts for
        }
        const conceded = { [m?.h?.id]: m?.sa ?? null, [m?.a?.id]: m?.sh ?? null };
        for (const [pid, x] of stats) {
          const [a, b] = on.get(pid) || [0, 0];
          if (goals.length) x.gc = goals.filter(e => { const min = parseInt(e.time ?? e.minute ?? 0) || 0; return e._for != null && e._for != x.team && min > a && min <= b; }).length;
          else x.gc = x.gcGK || (x.m >= 60 ? conceded[x.team] || 0 : 0);
          x.cs = x.m >= 60 && x.gc === 0; delete x.gcGK; delete x.team;
        }
        return { stats, lineups: stats.size > 0, people: people.filter(p => p.pos), ev: events ? goals.map(e => [e.type, e.time, e.playerId ?? e.player?.id ?? null, e.team?.id ?? null]) : null };
      },
    };
  }
  const SRC = KIND === 'hl' ? hlSource() : KIND === 'fd' ? fdSource(fdRaw()) : KIND === 'fake' ? fdSource(require('./fantasy-fake')({ F, now, PLAYERS })) : null;

  // ---------- rounds from fixtures ----------
  function stageKey(s) {
    s = String(s || '').toUpperCase();
    if (/QUALIF|PRELIM/.test(s)) return null;
    if (/LEAGUE|GROUP|REGULAR/.test(s)) return 'L';
    if (/PLAY.?OFF|KNOCKOUT ROUND/.test(s)) return 'PO';
    if (/QUARTER|1\/4/.test(s)) return 'QF';
    if (/SEMI|1\/2/.test(s)) return 'SF';
    if (/16|EIGHTH|1\/8/.test(s)) return 'R16';
    if (/FINAL/.test(s)) return 'F';
    return null;
  }
  // names of players differ between sources ("Kylian Mbappé", "K. Mbappé"): same club, same last name, first letters that agree
  function samePlayer(a, pool) {
    const w = norm(a.n).split(' '), hit = pool.filter(b => { const v = norm(b.n).split(' '); return v[v.length - 1] === w[w.length - 1] && (v.length < 2 || w.length < 2 || v[0][0] === w[0][0]); });
    if (hit.length === 1) return hit[0];
    if (hit.length > 1) return hit.find(b => norm(b.n) === norm(a.n)) || hit.find(b => b.pos === a.pos) || hit[0];
    const loose = pool.filter(b => { const v = norm(b.n).split(' '); return v.filter(x => x.length > 3 && w.includes(x)).length; });
    return loose.length === 1 ? loose[0] : null;
  }
  // players left over from an earlier source (p.old) become the same man in the current one; squads keep him
  function mergePlayers() {
    const old = Object.values(F.players).filter(p => p.old); if (!old.length) return;
    const pool = {}; for (const p of Object.values(F.players)) if (!p.old) (pool[p.c] ||= []).push(p);
    const owned = new Set(), ids = []; store.scan('fteam', id => ids.push(id));
    const lists = u => [u, u.limBack, ...Object.values(u.rp || {})].filter(Boolean);
    for (const id of ids) for (const L of lists(db.fteam[id] || {})) for (const p of [...(L.sq || []), ...(L.base || [])]) owned.add(+p);
    const to = new Map(), taken = new Set();
    for (const p of old) { const q = samePlayer(p, (pool[p.c] || []).filter(x => !taken.has(x.id))); if (q) { to.set(+p.id, +q.id); taken.add(q.id); } }
    for (const [a, b] of to) {
      const p = F.players[a], q = F.players[b];
      q.n = p.n.length > q.n.length ? p.n : q.n; q.s = shortName(q.n); q.nat ||= p.nat;
      if (owned.has(a) && !owned.has(b)) { q.pr = p.pr; q.pos = p.pos; }   // whoever owns him bought him at this price, for this place
      if (F.sel[a]) { F.sel[b] = (F.sel[b] || 0) + F.sel[a]; delete F.sel[a]; }
      delete F.players[a];
    }
    // the rest never played for the club this season; once every past round is in, only the ones somebody owns stay
    const all = F.rounds.every(r => !finished(r) || now() < r.end + 3 * 3600e3 || r.scored);
    if (all && KIND === 'hl') for (const p of old) if (F.players[p.id] && !owned.has(+p.id)) delete F.players[p.id];
    if (to.size) for (const id of ids) {
      const u = db.fteam[id]; if (!u) continue;
      const mv = x => to.get(+x) ?? x;
      for (const L of lists(u)) {
        for (const k of ['sq', 'xi', 'bench', 'base']) if (Array.isArray(L[k])) L[k] = L[k].map(mv);
        for (const k of ['cap', 'vc', 'capUsed']) if (L[k]) L[k] = mv(L[k]);
        if (L.subs) L.subs = L.subs.map(x => (Array.isArray(x) ? x.map(mv) : x));
      }
      // he owned both copies of one player: the second place goes to the best player he can have for the same money
      for (const L of [u, u.limBack].filter(x => x && Array.isArray(x.sq))) for (let i = 0; i < L.sq.length; i++) {
        const dup = L.sq[i]; if (L.sq.indexOf(dup) === i) continue;
        const d = F.players[dup], n = c => L.sq.filter((x, k) => k !== i && F.players[x]?.c === c).length;
        const r = Object.values(F.players).filter(p => !p.old && p.pos === d.pos && p.pr <= d.pr && !L.sq.includes(p.id) && n(p.c) < MAXCLUB.L).sort((x, y) => y.pr - x.pr || y.tp - x.tp)[0];
        if (!r) continue;
        L.sq[i] = r.id;
        const all15 = [...(L.xi || []), ...(L.bench || [])], at = all15.lastIndexOf(dup); if (at >= 0) { all15[at] = r.id; L.xi = all15.slice(0, 11); L.bench = all15.slice(11); }
        if (L.vc === dup && L.cap === dup) L.vc = L.xi.find(x => x !== L.cap);
        if (Array.isArray(L.base)) { const k = L.base.lastIndexOf(dup); if (k > L.base.indexOf(dup)) L.base[k] = r.id; }
      }
    }
    PV = null; if (to.size) console.log(`Fantasy: ${to.size} players from the old data source joined with the current ones`);
  }
  // clubs and games that the current list doesn't have: joined with the right club, or removed
  function tidy(kept, before) {
    const cur = new Set(kept.flatMap(m => [m.h, m.a]).filter(x => x != null).map(String)), ids = new Set(kept.map(m => String(m.id)));
    const gone = Object.values(F.matches).filter(m => !ids.has(String(m.id)));
    if (cur.size < 20 || kept.length < before * 0.9) return;   // a short answer (fewer games than last time): change nothing
    const left = Object.keys(F.clubs).filter(id => !cur.has(id)); if (!gone.length && !left.length) return;
    const bySig = new Map([...cur].map(id => [sigOf(F.clubs[id]?.name), +id])), map = new Map();
    for (const id of left) { const c = bySig.get(sigOf(F.clubs[id].name)); if (c != null) map.set(id, c); }
    // a spelling nobody knows: the same game (same time, one club already known) tells who it is
    for (let more = true; more;) {
      more = false;
      for (const g of gone) for (const [x, y] of [['h', 'a'], ['a', 'h']]) {
        const X = String(g[x]), Y = String(g[y]); if (g[x] == null || cur.has(X) || map.has(X)) continue;
        const k = map.get(Y) ?? (cur.has(Y) ? +Y : null); if (k == null) continue;
        const same = kept.filter(m => m.st === g.st && m[y] === k && Math.abs(m.ko - g.ko) < 3 * 3600e3); if (same.length === 1 && same[0][x] != null) { map.set(X, same[0][x]); more = true; }
      }
    }
    for (const p of Object.values(F.players)) { const c = map.get(String(p.c)); if (c != null) { p.c = c; p.old = 1; } }
    for (const m of gone) { delete F.matches[m.id]; delete F.ms[m.id]; }
    const used = new Set(Object.values(F.players).map(p => String(p.c)));
    for (const id of left) { if (map.has(id)) { F.alias[id] = map.get(id); delete F.clubs[id]; } else if (!used.has(id)) delete F.clubs[id]; }
    if (map.size) {   // points of past rounds came from the old source: collect them again from this one
      for (const r of F.rounds) if (r.scored && !r.m.some(id => F.ms[id])) { delete r.scored; delete r.rescore; delete r.tries; delete r.waitTill; }
      PV = null; console.log(`Fantasy: ${map.size} clubs were listed twice and are joined, ${gone.length} old games removed`);
    }
  }
  function buildRounds(list) {
    const lm = list.filter(m => stageKey(m.stage) === 'L');
    const firstL = Math.min(...lm.map(m => m.ko));
    // league matchdays: from the round's number, or one week apart when the source has no numbers
    const lDates = [...new Set(lm.map(m => m.ko))].sort((a, b) => a - b);
    const mdOf = ko => { let n = 1, prev = lDates[0]; for (const d of lDates) { if (d - prev > 4 * 864e5) n++; prev = d; if (d === ko) return n; } return n; };
    const groups = new Map(), games = list.filter(m => stageKey(m.stage) && m.ko >= firstL);   // qualifying rounds are not part of the game
    // one club under two numbers inside this list: the number with more games stays
    const seen = new Map(), by = new Map();
    for (const m of games) for (const t of [m.h, m.a]) if (t?.id != null) { const x = seen.get(t.id) || seen.set(t.id, { id: t.id, n: 0, name: t.name }).get(t.id); x.n++; }
    for (const x of seen.values()) { delete F.alias[x.id]; const k = sigOf(x.name); if (k) (by.get(k) || by.set(k, []).get(k)).push(x); }
    for (const g of by.values()) if (g.length > 1) {
      g.sort((x, y) => y.n - x.n || x.id - y.id); const main = g[0];
      for (const x of g.slice(1)) {   // two real clubs with alike names meet each other, or have different opponents at the same time
        const of = id => games.filter(m => m.h?.id === id || m.a?.id === id), opp = (m, id) => sigOf((m.h?.id === id ? m.a : m.h)?.name);
        const A = of(main.id), B = of(x.id), clash = B.some(m => A.includes(m)) || B.some(m => A.some(n => Math.abs(n.ko - m.ko) < 36 * 3600e3 && opp(n, main.id) !== opp(m, x.id)));
        if (!clash) F.alias[x.id] = main.id;
      }
    }
    // the same game listed twice: the played one stays, otherwise the later date
    const one = new Map(), rank = m => (F.ms[m.id] ? 4 : 0) + (m.s === 'FINISHED' ? 2 : m.s === 'IN_PLAY' ? 1 : 0);
    for (const m of games) {
      const h = cid(m.h?.id), a = cid(m.a?.id), st = stageKey(m.stage), k = h != null && a != null ? `${st}${st === 'L' ? m.md || new Date(m.ko).toISOString().slice(0, 10) : ''}|${h}|${a}` : 'm' + m.id, o = one.get(k);
      if (!o || rank(m) > rank(o) || (rank(m) === rank(o) && m.ko > o.ko)) one.set(k, m);
    }
    const kept = [];
    for (const m of one.values()) {
      const st = stageKey(m.stage), h = cid(m.h?.id), a = cid(m.a?.id);
      addClub(h, m.h?.name); addClub(a, m.a?.name);
      const old = F.matches[m.id] || {};
      kept.push(F.matches[m.id] = { ...old, id: m.id, st, ko: m.ko, h, a, s: m.s, sh: m.sh, sa: m.sa, et: m.et, pen: m.pen });
      const g = st === 'L' ? `L${m.md && m.md <= 8 ? m.md : mdOf(m.ko)}` : st; (groups.get(g) || groups.set(g, []).get(g)).push(F.matches[m.id]);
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
    const old = new Map(F.rounds.map(r => [r.id, r])), before = F.rounds.reduce((n, r) => n + r.m.length, 0);
    F.rounds = rounds.map(r => {
      const o = old.get(r.id) || {};
      for (const m of r.ms) m.r = r.id;
      return { ...o, id: r.id, st: r.st, leg: r.leg, n: r.st === 'L' ? r.leg : STAGE_N[r.st] + r.leg, dl: r.ms[0].ko, end: r.ms[r.ms.length - 1].ko, m: r.ms.map(m => m.id) };
    }).sort((a, b) => a.dl - b.dl);
    tidy(kept, before); mergePlayers();
    // club strength (for prices) from the league phase table we can work out ourselves
    const pts = {};
    for (const m of Object.values(F.matches)) if (m.st === 'L' && m.s === 'FINISHED' && m.sh != null) {
      pts[m.h] = (pts[m.h] || 0) + (m.sh > m.sa ? 3 : m.sh === m.sa ? 1 : 0) + (m.sh - m.sa) / 100; pts[m.a] = (pts[m.a] || 0) + (m.sa > m.sh ? 3 : m.sh === m.sa ? 1 : 0) + (m.sa - m.sh) / 100;
    }
    const order = Object.keys(F.clubs).sort((x, y) => (pts[y] || 0) - (pts[x] || 0));
    if (Object.keys(pts).length) order.forEach((id, i) => { F.clubs[id].str = order.length > 1 ? 1 - i / (order.length - 1) : 0.5; });
  }
  // The saved data is cleaned when the server starts, without asking the source (the next full fixture list can be 12 hours
  // away). The rounds are always built from one source's list, so their games are the ones to keep.
  function cleanSaved() {
    const SN = { L: 'LEAGUE', PO: 'PLAY-OFF', R16: 'ROUND OF 16', QF: 'QUARTER', SF: 'SEMI', F: 'FINAL' }, side = id => (id == null ? null : { id, name: F.clubs[id]?.name });
    const list = F.rounds.flatMap(r => r.m.map(id => F.matches[id]).filter(Boolean).map(m => ({ id: m.id, ko: m.ko, stage: SN[r.st], md: r.st === 'L' ? r.leg : null, h: side(m.h), a: side(m.a), s: m.s, sh: m.sh, sa: m.sa, et: m.et, pen: m.pen })));
    if (!list.some(m => m.stage === 'LEAGUE')) return;
    const n = Object.keys(F.clubs).length; buildRounds(list); if (Object.keys(F.clubs).length < n) save();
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
  function clubOut(cid) {   // out when the knockout fixtures from the next round on are all known and the club is in none of them
    const r = nextRound(); if (!r || r.st === 'L') return false;
    if (!r.m.every(id => F.matches[id]?.h && F.matches[id]?.a)) return false;
    const ms = F.rounds.filter(x => x.dl >= r.dl).flatMap(x => x.m.map(id => F.matches[id]));
    return !ms.some(m => m.h == cid || m.a == cid);
  }

  // ---------- players and prices ----------
  function priceOf(p) {
    const strength = F.clubs[p.c]?.str ?? 0.4;
    let pr = BASEPRICE[p.pos] + Math.round(strength * 25);
    const r = ratingOf(p.n); if (r) pr += Math.max(0, Math.round((r - 76) * 3.2));
    const st = Object.values(p.st || {}), g = st.reduce((a, s) => a + (s.g || 0), 0), as = st.reduce((a, s) => a + (s.a || 0), 0), m = st.reduce((a, s) => a + (s.m || 0), 0), n = st.length || 1;
    pr += Math.min(30, g * 4 + as * 2) + (m / n >= 60 ? 5 : 0);
    return Math.max(40, Math.min(150, Math.round(pr / 5) * 5));
  }
  function addPlayer(pl, team) {
    team = cid(team); if (!pl.id || !pl.pos || !F.clubs[team]) return;
    const old = F.players[pl.id]; if (old) delete old.old;
    if (old) { if (old.c !== team) old.c = team; return; }   // a player who moves club keeps his price and points
    const p = F.players[pl.id] = { id: pl.id, n: pl.name, s: shortName(pl.name), c: team, pos: pl.pos, nat: pl.nat || '', tp: 0, r: {}, st: {} };
    p.pr = priceOf(p); PV = null;
  }
  async function syncSquads() {
    const sq = await SRC.squads();
    for (const t of sq) { addClub(t.id, t.name, t.tla); for (const p of t.players) addPlayer(p, t.id); }
    F.meta.squads = sq.some(t => t.players.length) || KIND === 'hl'; F.meta.synced.squads = Date.now();
  }
  const anyLocked = () => F.rounds.some(r => r.locked && r.mgr);
  function repriceAll() { for (const p of Object.values(F.players)) p.pr = priceOf(p); PV = null; F.priced = Date.now(); }

  // ---------- points ----------
  function pointsOf(pos, s) {
    if (!s) return 0;
    let p = 0;
    if (s.m != null) { if (s.m > 0) p += 1; if (s.m >= 60) p += 1; if (!s.m) return 0; }
    p += (s.g || 0) * GOALPTS[pos] + (s.a || 0) * 3 - (s.og || 0) * 2 - (s.y || 0) - (s.r || 0) - (s.pm || 0) * 2;
    if (s.cs) p += CSPTS[pos];
    if (pos === 'GK' && s.sv) p += Math.floor(s.sv / 3);
    if ((pos === 'GK' || pos === 'DEF') && s.gc) p -= Math.floor(s.gc / 2);
    return p;
  }
  const validXI = ids => { const c = { GK: 0, DEF: 0, MID: 0, FWD: 0 }; for (const id of ids) { const p = F.players[id]; if (!p) return false; c[p.pos]++; } return ids.length === 11 && POSES.every(k => c[k] >= XI[k][0] && c[k] <= XI[k][1]); };
  // the round's points for one manager: starters, automatic substitutes from the bench in order, captain (or vice) double
  function teamPoints(rp, rid) {
    const pts = id => F.players[id]?.r?.[rid] || 0;
    const played = id => { const s = F.players[id]?.st?.[rid]; return s ? (s.m == null ? true : s.m > 0) : false; };
    let xi = [...rp.xi]; const subs = [], used = new Set();
    if (F.meta.lineups !== false) for (let i = 0; i < xi.length; i++) {
      const out = xi[i]; if (played(out)) continue;
      const gk = F.players[out]?.pos === 'GK';
      for (const b of rp.bench) {
        if (used.has(b) || !played(b) || (F.players[b]?.pos === 'GK') !== gk) continue;
        const trial = xi.map((x, k) => (k === i ? b : x)); if (!validXI(trial)) continue;
        xi = trial; used.add(b); subs.push([out, b]); break;
      }
    }
    let cap = rp.cap; if (!played(cap) && rp.vc && played(rp.vc) && xi.includes(rp.vc)) cap = rp.vc;
    return { p: xi.reduce((a, id) => a + pts(id), 0) + (xi.includes(cap) ? pts(cap) : 0), subs, cap };
  }
  async function scoreRound(r) {
    const per = new Map(), seen = new Set();
    let lineups = false, late = 0;
    for (const id of r.m) {
      const m = F.matches[id]; if (!m || !m.h || !m.a || !DONE.has(m.s)) continue;
      let res = F.ms[id] && !r.refetch ? F.ms[id] : null;
      if (!res) {
        const raw = await SRC.stats(id, { ...m, h: { id: m.h }, a: { id: m.a } }, { events: !!r.mgr, ev: F.ms[id]?.ev });   // a full day's limit throws here: the round waits for tomorrow
        // no player data yet for a game that ended in the last day: wait for it rather than score everyone 0
        if (KIND === 'hl' && !raw.lineups && now() - m.ko < 26 * 3600e3) { late++; continue; }
        res = F.ms[id] = { lineups: raw.lineups, people: raw.people, stats: [...raw.stats], ev: raw.ev || F.ms[id]?.ev || undefined };
      }
      for (const p of res.people) addPlayer(p, p.team);
      lineups ||= res.lineups;
      for (const [pid, s] of res.stats) per.set(+pid, s);
      for (const [cid, conceded] of [[m.h, m.sa], [m.a, m.sh]]) {   // without line-ups everyone in the squad gets his team's clean sheet
        seen.add(+cid); if (res.lineups) continue;
        for (const p of Object.values(F.players)) if (p.c == cid) { const s = per.get(p.id) || { g: 0, a: 0, og: 0, y: 0, r: 0, m: null }; s.gc = conceded ?? 0; s.cs = conceded === 0; per.set(p.id, s); }
      }
    }
    if (late && !r.scored) { r.tries = (r.tries || 0) + 1; r.waitTill = Date.now() + Math.min(8, 2 ** (r.tries - 1)) * 3600e3; save(); console.log(`Fantasy: ${r.id} waiting for player data of ${late} games`); return; }
    r.refetch = false; mergePlayers();
    for (const p of Object.values(F.players)) {
      if (!seen.has(+p.c)) continue;
      const s = per.get(+p.id) || null;
      p.r ||= {}; p.st ||= {};
      p.r[r.id] = pointsOf(p.pos, s); if (s) p.st[r.id] = s; else delete p.st[r.id];
      p.tp = Object.values(p.r).reduce((a, b) => a + b, 0);
    }
    if (r.m.some(id => F.ms[id])) F.meta.lineups = lineups;
    const first = !r.scored, ranked = [];
    let sum = 0, cnt = 0, best = 0;
    const ids = []; store.scan('fteam', id => ids.push(id));
    for (const id of ids) {
      const u = db.fteam[id]; const rp = u?.rp?.[r.id];
      if (!rp) { if (u?.rp && Object.keys(u.rp).length) ranked.push([id, u.tot || 0]); continue; }
      const t = teamPoints(rp, r.id); rp.p = t.p; rp.subs = t.subs; rp.capUsed = t.cap;
      u.tot = Object.values(u.rp).reduce((a, x) => a + (x.p || 0) - (x.hit || 0), 0);
      sum += rp.p; cnt++; best = Math.max(best, rp.p); ranked.push([id, u.tot]);
    }
    ranked.sort((a, b) => b[1] - a[1]);
    ranked.forEach(([id], i) => { const u = db.fteam[id]; if (first) u.prank = u.rank || null; u.rank = i + 1; });
    F.top = { n: ranked.length, at: Date.now(), list: ranked.slice(0, 100).map(([id, tot]) => ({ id, t: db.fteam[id].name, tot, m: nameOf(id) })) };
    r.avg = cnt ? Math.round(sum / cnt) : 0; r.max = best; r.scored = Date.now(); r.rescore = (r.rescore || 0) + 1;
    PV = null; save();
    if (first && cnt) notifyRound(r, ids).catch(e => console.log('Fantasy notify:', e.message));
    console.log(`Fantasy: ${r.id} scored for ${cnt} managers (line-ups ${lineups ? 'yes' : 'no'})`);
  }

  // ---------- deadlines: every squad is frozen for the round ----------
  const lineupOf = u => ({ sq: [...u.sq], xi: [...u.xi], bench: [...u.bench], cap: u.cap, vc: u.vc });
  function lockRound(r) {
    const i = F.rounds.indexOf(r), nx = F.rounds[i + 1] || null;
    const ids = []; store.scan('fteam', id => ids.push(id));
    const sel = {}; let mgr = 0;
    for (const id of ids) {
      const u = db.fteam[id]; if (!u || (u.sq || []).length !== 15) continue;
      const made = u.base ? u.sq.filter(p => !u.base.includes(p)).length : 0;
      const free = u.ftFor === r.id ? u.ft : freeFor(r, 2);
      const unlimited = !u.base || free >= 99 || (u.chip && u.chipR === r.id);
      const hit = unlimited ? 0 : Math.max(0, made - free) * HIT;
      (u.rp ||= {})[r.id] = { ...lineupOf(u), hit, chip: u.chipR === r.id ? u.chip : null };
      if (u.chipR === r.id && u.chip === 'lim' && u.limBack) Object.assign(u, u.limBack);   // Limitless lasts one round
      u.base = [...u.sq]; u.limBack = null;
      if (nx) { u.ftFor = nx.id; u.ft = r.st === 'L' && nx.st === 'L' ? 2 + Math.min(1, unlimited ? 0 : Math.max(0, free - made)) : freeFor(nx, 2); }
      for (const p of u.sq) sel[p] = (sel[p] || 0) + 1; mgr++;
    }
    F.sel = sel; F.mgr = mgr; r.locked = Date.now(); r.mgr = mgr; PV = null; save();
    console.log(`Fantasy: ${r.id} locked for ${mgr} managers`);
  }

  // ---------- bot messages ----------
  const TXT = {
    en: { dl24: '📅 Golazo Fantasy: the {r} deadline is in 24 hours. Plan your transfers and pick your captain.', inv: '🌟 Golazo Fantasy is on! Pick 15 real Champions League players for free and beat your friends. {r} locks in 24 hours.', ibtn: '🌟 Build my team', dl: '⏰ Golazo Fantasy: {r} locks in 3 hours. Check your team, your bench and your captain!', res: '🌟 Golazo Fantasy · {r}: you scored {p} points. Overall rank #{k}{d}.', btn: '▶ Open my team', join: '🏆 You joined the fantasy league "{n}". Your points count from the next deadline.', bad: 'That fantasy league link is not valid any more.' },
    ru: { dl24: '📅 Golazo Fantasy: дедлайн «{r}» через 24 часа. Спланируй трансферы и выбери капитана.', inv: '🌟 Golazo Fantasy уже идёт! Собери бесплатно 15 настоящих игроков Лиги чемпионов и обыграй друзей. «{r}» закрывается через 24 часа.', ibtn: '🌟 Собрать команду', dl: '⏰ Golazo Fantasy: {r} закрывается через 3 часа. Проверь состав, скамейку и капитана!', res: '🌟 Golazo Fantasy · {r}: ты набрал {p} очков. Общее место #{k}{d}.', btn: '▶ Открыть мою команду', join: '🏆 Ты в фэнтези-лиге «{n}». Очки считаются со следующего дедлайна.', bad: 'Эта ссылка на фэнтези-лигу больше не работает.' },
    uz: { dl24: '📅 Golazo Fantasy: «{r}» muddati 24 soatdan keyin tugaydi. Transferlarni rejalashtiring va sardorni tanlang.', inv: '🌟 Golazo Fantasy boshlandi! Chempionlar ligasining 15 ta haqiqiy futbolchisini bepul tanlang va do‘stlaringizni yuting. «{r}» 24 soatdan keyin yopiladi.', ibtn: '🌟 Jamoa tuzish', dl: '⏰ Golazo Fantasy: {r} 3 soatdan keyin yopiladi. Tarkib, zaxira va sardorni tekshiring!', res: '🌟 Golazo Fantasy · {r}: siz {p} ochko to‘pladingiz. Umumiy o‘rin #{k}{d}.', btn: '▶ Jamoamni ochish', join: '🏆 Siz «{n}» fentezi ligasiga qo‘shildingiz. Ochkolar keyingi muddatdan hisoblanadi.', bad: 'Bu fentezi liga havolasi endi ishlamaydi.' },
  };
  const RNAME = { en: { L: 'Matchday {n}', PO: 'Play-offs, leg {l}', R16: 'Round of 16, leg {l}', QF: 'Quarter-finals, leg {l}', SF: 'Semi-finals, leg {l}', F: 'Final' },
    ru: { L: '{n}-й тур', PO: 'Плей-офф, {l}-й матч', R16: '1/8 финала, {l}-й матч', QF: '1/4 финала, {l}-й матч', SF: '1/2 финала, {l}-й матч', F: 'Финал' },
    uz: { L: '{n}-tur', PO: 'Pley-off, {l}-o‘yin', R16: '1/8 final, {l}-o‘yin', QF: '1/4 final, {l}-o‘yin', SF: 'Yarim final, {l}-o‘yin', F: 'Final' } };
  const rname = (r, lang) => (RNAME[lang] || RNAME.en)[r.st].replace('{n}', r.n).replace('{l}', r.leg);
  const link = () => `${WEBAPP_URL}?fantasy=1`;
  async function notifyRound(r, ids) {   // the round's points wait for each player's daily message
    let n = 0;
    for (const id of ids) {
      const u = db.fteam[id], rp = u?.rp?.[r.id], p = db.profile[id]; if (!rp || !p?.chat) continue; const L = TXT[p.lang] || TXT.en;
      const d = u.prank && u.rank ? (u.prank > u.rank ? ` (↑${u.prank - u.rank})` : u.prank < u.rank ? ` (↓${u.rank - u.prank})` : '') : '';
      if (tell(id, 'fan', L.res.replace('{r}', rname(r, p.lang || 'en')).replace('{p}', rp.p - (rp.hit || 0)).replace('{k}', u.rank).replace('{d}', d), { btn: L.btn, url: link(), key: 'fan:' + r.id })) n++;
    }
    console.log(`Fantasy: results for ${r.id} queued for ${n}`);
  }
  // the line about the next deadline, when it is less than 28 hours away (so everyone hears about it in time)
  const DLT = { en: ['⏰ Golazo Fantasy: {r} closes {d} at {t}. Check your team and captain.', 'today', 'tomorrow', '🌟 Golazo Fantasy: pick 15 Champions League players for free. {r} closes {d} at {t}.'], ru: ['⏰ Golazo Fantasy: «{r}» закрывается {d} в {t}. Проверь состав и капитана.', 'сегодня', 'завтра', '🌟 Golazo Fantasy: собери бесплатно 15 игроков Лиги чемпионов. «{r}» закрывается {d} в {t}.'], uz: ['⏰ Golazo Fantasy: {r} {d} soat {t} da yopiladi. Tarkib va sardorni tekshiring.', 'bugun', 'ertaga', '🌟 Golazo Fantasy: Chempionlar ligasining 15 futbolchisini bepul tanlang. {r} {d} soat {t} da yopiladi.'] };
  function dailyLine(uid, p) {
    const nx = F.ready ? nextRound() : null; if (!nx || nx.dl - now() > 28 * 3600e3 || nx.dl - now() < 10 * 60e3) return null;
    const has = (db.fteam[uid]?.sq || []).length === 15; if (!has) { if (p.fanInv > Date.now() - 14 * 864e5) return null; p.fanInv = Date.now(); }
    const D = DLT[p.lang] || DLT.en, z = (Number.isFinite(p.fav?.z) ? p.fav.z : 300) * 60e3, a = new Date(nx.dl + z), b = new Date(now() + z), L = TXT[p.lang] || TXT.en;
    return { t: D[has ? 0 : 3].replace('{r}', rname(nx, p.lang || 'en')).replace('{d}', D[a.getUTCDate() === b.getUTCDate() ? 1 : 2]).replace('{t}', a.toISOString().slice(11, 16)), b: has ? L.btn : L.ibtn, u: link() };
  }

  async function soon() {   // the deadline, for managers who have a team
    const nx = F.ready ? nextRound() : null, dl = nx && nx.dl - now() < 24 * 3600e3 ? nx.dl : null; if (!dl) return () => null;
    const has = new Set(); await store.scanSlow('fteam', (id, t) => { if ((t.sq || []).length === 15) has.add(id); });
    return (uid, p) => (!p.off?.fan && has.has(uid) ? dl : null);
  }

  // ---------- the clock: sync, lock, score, remind ----------
  let ticking = false;
  async function tick(force) {
    if (ticking || !SRC) return; ticking = true;
    try {
      const t = Date.now(), S = F.meta.synced, live = liveRound();
      if (KIND !== 'hl' && (force || !S.squads || t - S.squads > 24 * 3600e3)) await syncSquads();
      // fixtures: the whole season twice a day (a few requests); on match days just that day, every half hour
      const fullEvery = KIND === 'hl' ? 12 * 3600e3 : 30 * 60e3;
      if (force || !S.matches || t - S.matches > fullEvery) { buildRounds(await SRC.matches()); S.matches = Date.now(); }
      else if (KIND === 'hl' && live && t - (S.day || 0) > 30 * 60e3 && live.m.some(id => { const m = F.matches[id]; return m && m.s !== 'FINISHED' && now() >= m.ko && now() < m.ko + 4 * 3600e3; })) {
        const day = new Date(now()).toISOString().slice(0, 10), ms = await SRC.matches(day);
        for (const m of ms) if (F.matches[m.id]) Object.assign(F.matches[m.id], { s: m.s, sh: m.sh, sa: m.sa, ko: m.ko });
        S.day = Date.now();
      }
      // past rounds first (players and their form come from them), then live ones once the data has settled
      for (const r of F.rounds) {
        if (now() >= r.dl && !r.locked) lockRound(r);
        if (!r.locked || !finished(r) || (KIND === 'fd' && !F.meta.squads)) continue;   // football-data without squads: nothing worth fetching
        if (!r.scored && now() - r.end > 2.25 * 3600e3 && !(r.waitTill > Date.now())) await scoreRound(r);
        else if (r.scored && (r.rescore || 0) < (KIND === 'hl' ? 2 : 3) && now() - r.scored > 6 * 3600e3 && now() - r.end < 4 * 864e5) { r.refetch = true; await scoreRound(r); }   // pick up late corrections
      }
      const nPlayers = Object.keys(F.players).length, gks = Object.values(F.players).filter(p => p.pos === 'GK').length;
      F.ready = nPlayers >= 150 && gks >= 15 && F.rounds.length > 0 && !!nextRound();
      if (F.ready && !F.priced && !F.mgr && !anyLocked()) repriceAll();   // prices are set once, from this season's form, before anyone picks
      const nx = nextRound();
      F.meta.err = F.ready ? null : nPlayers < 150 ? `Collecting players from this season's matches (${nPlayers} so far).` : 'Waiting for the next fixtures.';
      save();
    } catch (e) { F.meta.err = e.message; console.log('⚠️  Fantasy:', e.message); mergePlayers(); save(); }   // stopped half-way: nobody stays in the list twice
    finally { ticking = false; }
  }
  if (SRC) { setTimeout(() => tick(), 6000); setInterval(() => tick(), (KIND === 'hl' ? 5 : 1) * 60e3).unref?.(); }

  // ---------- what the app sees ----------
  let PV = null, pvOld = false;   // the player list, cached until something changes. How many managers have each player changes all the time: that alone makes a new list only every 20 minutes
  if (SRC) try { cleanSaved(); } catch (e) { console.log('⚠️  Fantasy clean-up:', e.message); }
  function playerList() {
    if (PV && !(pvOld && Date.now() - PV.at > 20 * 60e3)) return PV;
    const mgr = F.mgr || 0, last = lastDone();
    const P = Object.values(F.players), sum = x => crypto.createHash('sha1').update(JSON.stringify(x)).digest('base64url').slice(0, 10);   // the same list always has the same sum, so phones keep it
    // two lists: names, clubs and prices (rarely new), and the numbers that change: points, how many managers have him, points last round (in the same order)
    const names = P.map(p => [p.id, p.n, p.s, p.c, p.pos, p.pr]), nums = [P.map(p => p.tp || 0), P.map(p => (mgr ? Math.round((F.sel[p.id] || 0) / mgr * 1000) / 10 : 0)), P.map(p => (last ? p.r?.[last.id] ?? null : null))], n = sum(names);
    pvOld = false; PV = { n, v: sum([n, nums]), names, nums, at: Date.now() };
    return PV;
  }
  function uclTable() {
    const lm = F.rounds.filter(r => r.st === 'L').flatMap(r => r.m.map(id => F.matches[id])).filter(m => m?.h && m?.a), rows = new Map();   // only games of the current list, never leftovers
    const row = c => rows.get(c) || rows.set(c, { c, p: 0, w: 0, d: 0, l: 0, gf: 0, ga: 0, pts: 0, agf: 0, aw: 0, f: [] }).get(c);
    for (const m of lm) { row(m.h); row(m.a); }
    for (const m of lm.filter(m => DONE.has(m.s) && m.s !== 'CANCELLED' && m.sh != null).sort((a, b) => a.ko - b.ko)) {
      const H = row(m.h), A = row(m.a); H.p++; A.p++; H.gf += m.sh; H.ga += m.sa; A.gf += m.sa; A.ga += m.sh; A.agf += m.sa;
      if (m.sh > m.sa) { H.w++; H.pts += 3; A.l++; H.f.push('W'); A.f.push('L'); }
      else if (m.sh < m.sa) { A.w++; A.aw++; A.pts += 3; H.l++; H.f.push('L'); A.f.push('W'); }
      else { H.d++; A.d++; H.pts++; A.pts++; H.f.push('D'); A.f.push('D'); }
    }
    // UEFA's order: points, goal difference, goals, away goals, wins, away wins
    const name = c => F.clubs[c]?.name || '';
    const list = [...rows.values()].sort((x, y) => y.pts - x.pts || (y.gf - y.ga) - (x.gf - x.ga) || y.gf - x.gf || y.agf - x.agf || y.w - x.w || y.aw - x.aw || name(x.c).localeCompare(name(y.c)));
    const live = lm.filter(m => m.s === 'IN_PLAY').flatMap(m => [m.h, m.a]);
    const left = lm.filter(m => !DONE.has(m.s)).length;
    return { rows: list.map(r => [r.c, r.p, r.w, r.d, r.l, r.gf, r.ga, r.pts, r.f.slice(-5).join('')]), live, left };
  }
  function knockouts() {
    return ['PO', 'R16', 'QF', 'SF', 'F'].map(st => {
      const ties = new Map();
      for (const m of Object.values(F.matches).filter(m => m.st === st).sort((a, b) => a.ko - b.ko)) {
        const key = m.h && m.a ? [m.h, m.a].sort().join('-') : 'm' + m.id;
        const t = ties.get(key) || ties.set(key, { a: m.h, b: m.a, legs: [] }).get(key);
        t.legs.push(m);
      }
      return { st, ties: [...ties.values()].map(t => {
        const need = st === 'F' ? 1 : 2, done = t.legs.filter(m => DONE.has(m.s) && m.sh != null);
        let ga = 0, gb = 0; for (const m of done) { if (m.h === t.a) { ga += m.sh; gb += m.sa; } else { ga += m.sa; gb += m.sh; } }
        let w = null;
        if (done.length >= need && t.a && t.b) {
          if (ga !== gb) w = ga > gb ? t.a : t.b;
          else { const last = done.at(-1); if (last.pen) w = (last.pen[0] > last.pen[1]) === (last.h === t.a) ? t.a : t.b; }
        }
        return { a: t.a, b: t.b, agg: done.length ? [ga, gb] : null, w, legs: t.legs.map(m => [m.h, m.a, m.ko, m.s, m.sh, m.sa, m.pen || null, m.et ? 1 : 0]) };
      }) };
    });
  }
  app.post('/api/fan/cl', (req, res) => {   // Champions League table and knockout ties
    const a = auth(req, res); if (!a) return;
    res.json({ table: uclTable(), ko: knockouts(), clubs: clubsOut(), src: KIND });
  });
  app.get('/health/table', (req, res) => {   // nothing personal: is the table right on the live server?
    const rows = uclTable().rows.map(r => F.clubs[r[0]]?.name || '?'), sig = rows.map(sigOf);
    res.json({ v: 2, source: KIND, clubs: Object.keys(F.clubs).length, rows: rows.length, games: Object.keys(F.matches).length, twice: rows.filter((n, i) => sig.indexOf(sig[i]) !== i), old: Object.values(F.players).filter(p => p.old).length, players: Object.keys(F.players).length, scored: F.rounds.filter(r => r.scored).map(r => r.id), ready: !!F.ready, note: F.meta.err || null, names: rows });
  });
  const EXTRA = {};
  const clubsOut = () => Object.fromEntries(Object.values(F.clubs).map(c => [c.id, { s: c.name, t: c.tla, k: c.kit, o: clubOut(c.id) || undefined, f: EXTRA.fdId?.(c.name) || undefined }]));   // f: his number on the club pages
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
  const snap = x => x && { sq: x.sq, xi: x.xi, bench: x.bench, cap: x.cap, vc: x.vc, p: x.p ?? null, hit: x.hit || 0, subs: x.subs || [], capUsed: x.capUsed ?? null, chip: x.chip || null };
  function view(uid) {
    const lang = profile(uid).lang || 'en';
    const u = db.fteam[uid] || null, nx = nextRound(), lv = liveRound(), ld = lastDone();
    const me = u && {
      name: u.name, sq: u.sq || [], xi: u.xi || [], bench: u.bench || [], cap: u.cap || null, vc: u.vc || null, tot: u.tot || 0, rank: u.rank || null, prank: u.prank || null,
      base: u.base || null, tr: transfersInfo(u, nx), chips: { wc: u.wcUsed || null, lim: u.limUsed || null }, chip: u.chipR === nx?.id ? u.chip : null,
      rounds: F.rounds.filter(r => u.rp?.[r.id]).map(r => ({ id: r.id, p: u.rp[r.id].p ?? null, hit: u.rp[r.id].hit || 0 })),
      live: lv && u.rp?.[lv.id] ? snap(u.rp[lv.id]) : null, last: ld && u.rp?.[ld.id] ? { id: ld.id, ...snap(u.rp[ld.id]) } : null, lg: u.lg || [],
    };
    const fixtures = F.rounds.map(r => ({ id: r.id, name: rname(r, lang), dl: r.dl, ms: r.m.map(id => F.matches[id]).filter(m => m).map(m => [m.h, m.a, m.ko, m.s, m.sh, m.sa]) }));
    return {
      ready: !!F.ready, pv: playerList().n + '.' + playerList().v, src: F.meta.src, lineups: F.meta.lineups ?? null, now: now(),
      next: roundOut(nx, lang), live: roundOut(lv, lang), last: roundOut(ld, lang),
      n: F.top.n || F.mgr || 0, clubs: clubsOut(), fx: fixturesOf(nx), lfx: fixturesOf(lv || ld), fixtures, me, defName: defaultName(uid), manager: nameOf(uid),
      rules: { budget: BUDGET, ko: BUDGET + KO_EXTRA, hit: HIT },
    };
  }
  function defaultName(uid) { const tm = db.teams[uid]; return tm?.name ? String(tm.name).slice(0, 24) : `${nameOf(uid)} XI`.slice(0, 24); }
  app.post('/api/fan/round', (req, res) => {   // one past round of a manager, for the points screen
    const a = auth(req, res); if (!a) return;
    const u = db.fteam[a.id], r = roundById(req.body.r), x = u?.rp?.[req.body.r]; if (!r || !x) return res.status(404).json({ error: 'round' });
    const lang = profile(a.id).lang || 'en';
    res.json({ id: r.id, name: rname(r, lang), avg: r.avg ?? null, max: r.max ?? null, ...snap(x), pts: Object.fromEntries([...x.sq].map(id => [id, F.players[id]?.r?.[r.id] ?? 0])), fx: fixturesOf(r) });
  });

  // ---------- checks ----------
  function check(sq, r, u, chip) {
    if (!Array.isArray(sq) || sq.length !== 15 || new Set(sq).size !== 15) return 'size';
    const ps = sq.map(id => F.players[id]); if (ps.some(p => !p)) return 'player';
    const cnt = { GK: 0, DEF: 0, MID: 0, FWD: 0 }; ps.forEach(p => cnt[p.pos]++);
    if (POSES.some(k => cnt[k] !== SQUAD[k])) return 'shape';
    const lim = chip === 'lim' || (u?.chip === 'lim' && u.chipR === r.id);
    if (!lim && ps.reduce((a, p) => a + p.pr, 0) > budgetFor(r)) return 'budget';
    const per = {}; for (const p of ps) per[p.c] = (per[p.c] || 0) + 1;
    if (Object.values(per).some(n => n > maxClubFor(r))) return 'club';
    const had = new Set(u?.sq || []);
    if (ps.some(p => !had.has(p.id) && clubOut(p.c))) return 'out';
    return null;
  }
  function lineupFix(sq, xi, bench, cap, vc) {   // a valid starting 11 and bench from what the app sent, or a sensible default
    xi = (xi || []).map(Number).filter(id => sq.includes(id)); bench = (bench || []).map(Number).filter(id => sq.includes(id) && !xi.includes(id));
    if (!validXI(xi)) {
      const by = pos => sq.filter(id => F.players[id].pos === pos);
      xi = [by('GK')[0], ...by('DEF').slice(0, 4), ...by('MID').slice(0, 4), ...by('FWD').slice(0, 2)];
    }
    const rest = sq.filter(id => !xi.includes(id)); bench = [...bench.filter(id => rest.includes(id)), ...rest.filter(id => !bench.includes(id))];
    bench.sort((x, y) => (F.players[y].pos === 'GK') - (F.players[x].pos === 'GK'));   // the reserve keeper sits first
    const byPrice = [...xi].sort((x, y) => F.players[y].pr - F.players[x].pr);
    cap = xi.includes(+cap) ? +cap : byPrice[0]; vc = xi.includes(+vc) && +vc !== cap ? +vc : byPrice.find(id => id !== cap);
    return { xi, bench, cap, vc };
  }

  // ---------- routes ----------
  app.post('/api/fan', (req, res) => { const u = auth(req, res); if (!u) return; res.json(view(u.id)); });
  app.post('/api/fan/players', (req, res) => { const u = auth(req, res); if (!u) return; const { v, names, nums } = playerList(); res.json(req.body.v === v ? { v, same: true } : { v, list: names.map((p, i) => [...p, ...nums.map(x => x[i])]) }); });   // for a page opened before the last update
  // the same for everybody: the phone keeps each of them until something changes
  const kept = k => req => (req.query.v === playerList()[k] ? 'public, max-age=31536000, immutable' : 'public, no-cache');
  list('/fan/names.json', () => playerList().n, () => ({ v: playerList().n, l: playerList().names }), kept('n'));
  list('/fan/points.json', () => playerList().v, () => ({ v: playerList().v, of: playerList().n, l: playerList().nums }), kept('v'));
  // if the server was asleep at a deadline, lock that round before any change, so late changes go to the next round
  const lockDue = () => { for (const r of F.rounds) if (now() >= r.dl && !r.locked) lockRound(r); };
  app.post('/api/fan/save', (req, res) => {
    const a = auth(req, res); if (!a) return;
    lockDue();
    const r = nextRound(); if (!r) return res.status(409).json({ error: 'over' });
    const u = (db.fteam[a.id] ||= { name: defaultName(a.id), sq: [], xi: [], bench: [], cap: null, vc: null, rp: {}, tot: 0, joined: r.id });
    if (liveRound() && u.base) return res.status(409).json({ error: 'live' });
    const sq = (req.body.sq || []).map(Number), chip = ['wc', 'lim'].includes(req.body.chip) ? req.body.chip : null;
    if (chip) {
      if (!chipOk(r)) return res.status(400).json({ error: 'chipround' });
      if ((chip === 'wc' && u.wcUsed) || (chip === 'lim' && u.limUsed) || (u.chipR === r.id && u.chip && u.chip !== chip)) return res.status(400).json({ error: 'chipused' });
    }
    const bad = check(sq, r, u, chip); if (bad) return res.status(400).json({ error: bad });
    const L = lineupFix(sq, req.body.xi, req.body.bench, req.body.cap, req.body.vc);
    if (Array.isArray(req.body.xi) && req.body.xi.length && !validXI(req.body.xi.map(Number).filter(id => sq.includes(id)))) return res.status(400).json({ error: 'xi' });
    if (chip && u.chipR !== r.id) {
      u.chip = chip; u.chipR = r.id;
      if (chip === 'wc') u.wcUsed = r.id; else { u.limUsed = r.id; u.limBack = (u.sq || []).length === 15 ? lineupOf(u) : null; }   // after the round the team goes back to the one saved before the chip
    }
    const old = u.sq || [];
    Object.assign(u, { sq }, L);
    const nm = String(req.body.name || '').replace(/[<>]/g, '').trim().slice(0, 24); if (nm) u.name = nm;
    if (old.length !== 15) F.mgr = (F.mgr || 0) + 1;
    for (const p of old) if (F.sel[p]) F.sel[p]--; for (const p of sq) F.sel[p] = (F.sel[p] || 0) + 1;
    pvOld = true; save();
    res.json(view(a.id));
  });
  app.post('/api/fan/captain', (req, res) => {   // during a live round: move the armband once, to a starter whose game hasn't started
    const a = auth(req, res); if (!a) return;
    lockDue();
    const u = db.fteam[a.id], pid = +req.body.pid, lv = liveRound();
    if (!lv) return res.status(400).json({ error: 'cap' });
    const rp = u?.rp?.[lv.id]; if (!rp || !rp.xi.includes(pid)) return res.status(400).json({ error: 'cap' });
    if (rp.cs) return res.status(409).json({ error: 'capused' });
    const fx = fixturesOf(lv), started = cid => !fx[cid] || now() >= fx[cid].ko;
    if (started(F.players[pid].c)) return res.status(409).json({ error: 'started' });
    if (rp.vc === pid) rp.vc = rp.cap;
    rp.cap = pid; rp.cs = true; save(); res.json(view(a.id));
  });
  app.post('/api/fan/player', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const p = F.players[+req.body.pid]; if (!p) return res.status(404).json({ error: 'player' });
    const lang = profile(a.id).lang || 'en', nx = nextRound();
    const upcoming = F.rounds.filter(r => r.dl >= (nx?.dl ?? Infinity)).slice(0, 4).map(r => ({ id: r.id, name: rname(r, lang), f: fixturesOf(r)[p.c] || null }));
    res.json({ id: p.id, n: p.n, c: p.c, pos: p.pos, pr: p.pr, tp: p.tp || 0, nat: p.nat, sel: F.mgr ? Math.round((F.sel[p.id] || 0) / F.mgr * 1000) / 10 : 0,
      rounds: F.rounds.filter(r => p.r?.[r.id] != null).map(r => ({ id: r.id, name: rname(r, lang), p: p.r[r.id], s: p.st?.[r.id] || null, f: fixturesOf(r)[p.c] || null })), upcoming, out: clubOut(p.c) });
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
    const rounds = F.rounds.filter(r => r.scored && r.mgr).map(r => ({ id: r.id, name: rname(r, lang), my: u?.rp?.[r.id] ? (u.rp[r.id].p || 0) - (u.rp[r.id].hit || 0) : null, avg: r.avg, max: r.max }));
    res.json({ top, n: F.top.n || 0, me: u ? { t: u.name, tot: u.tot || 0, rank: u.rank || null, prank: u.prank || null } : null, leagues, clan, rounds });
  });
  app.post('/api/fan/league', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const row = leagueRow(String(req.body.code || '').toUpperCase(), a.id); if (!row) return res.status(404).json({ error: 'league' });
    row.rows = row.rows.map((x, i) => ({ rank: i + 1, t: x.t, m: x.m, tot: x.tot, me: String(x.id) === String(a.id), ...who(x.id) }));
    row.link = `https://t.me/${BOT_USERNAME}?start=fl_${row.code}-${a.id}`;
    res.json(row);
  });
  const ABC = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  app.post('/api/fan/league/create', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const u = db.fteam[a.id]; if (!u || (u.sq || []).length !== 15) return res.status(400).json({ error: 'team' });
    if ((u.lg || []).length >= 10) return res.status(400).json({ error: 'many' });
    const name = String(req.body.name || '').replace(/[<>]/g, '').trim().slice(0, 28); if (!name) return res.status(400).json({ error: 'name' });
    let code; do { code = Array.from({ length: 6 }, () => ABC[Math.floor(Math.random() * ABC.length)]).join(''); } while (F.leagues[code]);
    F.leagues[code] = { code, name, owner: a.id, members: [a.id], at: Date.now() }; (u.lg ||= []).push(code); save();
    res.json({ code });
  });
  function joinLeague(uid, code) {
    code = String(code || '').toUpperCase().trim(); const L = F.leagues[code]; if (!L) return { error: 'league' };
    const u = (db.fteam[uid] ||= { name: defaultName(uid), sq: [], xi: [], bench: [], cap: null, vc: null, rp: {}, tot: 0 });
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
  if (DEV) app.post('/api/fan/dev', async (req, res) => {   // test helpers: move the pretend clock, run the clock now
    if (req.body.op === 'nowait') F.rounds.forEach(r => delete r.waitTill);
    if (req.body.op === 'at') { const r = roundById(req.body.r); if (r) { const d = (r.dl + (+req.body.min || 0) * 60e3) - now(); if (KIND === 'fake') F.fake.off += d; else F.meta.devOff = (F.meta.devOff || 0) + d; } }
    if (!req.body.notick) await tick(true);
    res.json({ now: now(), rounds: F.rounds.map(r => ({ id: r.id, state: state(r), locked: !!r.locked, scored: !!r.scored })), players: Object.keys(F.players).length, err: F.meta.err });
  });

  // ---------- admin ----------
  let repriceAsk = 0;
  bot.command('fantasy', async ctx => {
    if (!isAdminId(ctx.from.id)) return;
    const arg = String(ctx.match || '').trim();
    if (arg === 'sync') { await tick(true); }
    if (/^reprice\b/.test(arg)) {   // a safety lock: prices change only after a second message within 2 minutes
      if (anyLocked()) return ctx.reply('🔒 Prices are fixed once the first round with managers has locked.');
      if (arg !== 'reprice yes' || Date.now() - repriceAsk > 2 * 60e3) { repriceAsk = arg === 'reprice' ? Date.now() : 0; return ctx.reply(`⚠️ This sets new prices for all ${Object.keys(F.players).length} players${F.mgr ? `. ${F.mgr} managers already have a team, and their money left will change` : ''}. It can’t be undone.\n\n` + (repriceAsk ? 'To go on, send within 2 minutes:\n/fantasy reprice yes' : 'Send /fantasy reprice first.')); }
      repriceAsk = 0; repriceAll(); save(); return ctx.reply(`✅ New prices set for ${Object.keys(F.players).length} players.`);
    }
    const nx = nextRound(), lv = liveRound(), q = F.meta.q;
    const scored = F.rounds.filter(r => r.scored).map(r => r.id).join(' ') || '—';
    ctx.reply([`Golazo Fantasy · data: ${{ hl: 'Highlightly', fd: 'football-data.org', fake: 'test season', none: 'none' }[KIND] || KIND}`,
      `Clubs ${Object.keys(F.clubs).length} · players ${Object.keys(F.players).length} (keepers ${Object.values(F.players).filter(p => p.pos === 'GK').length}) · player stats ${F.meta.lineups == null ? 'not seen yet' : F.meta.lineups ? 'yes' : 'NO'}`,
      `Rounds ${F.rounds.length} · scored ${scored}`,
      `Next: ${nx ? `${nx.id}, locks ${new Date(nx.dl).toISOString().slice(0, 16).replace('T', ' ')} UTC` : '—'}${lv ? ` · live ${lv.id}` : ''}`,
      `Managers ${F.mgr || 0} · leagues ${Object.keys(F.leagues).length} · open to players: ${F.ready ? 'yes' : 'not yet'}`,
      KIND === 'hl' ? `Requests today: ${q?.d === today() ? q.n : 0} of ${+process.env.HIGHLIGHTLY_DAILY || 90}${F.meta.noMinutes ? ` · ${F.meta.noMinutes} players without minutes` : ''}` : '',
      F.meta.err ? `Note: ${F.meta.err}` : 'No errors.', '', '/fantasy sync · /fantasy reprice'].filter(Boolean).join('\n'));
  });

  // Highlightly access for other parts of the game (My team line-ups); same daily limit as Fantasy
  const hl = HLKEY ? (SRC?.get ? { get: SRC.get, left: SRC.left } : (() => { const h = hlSource(); return { get: h.get, left: h.left }; })()) : null;
  // assists (and goals) of every player this season from the match statistics; null until every finished game is in
  function assists() {
    const done = Object.values(F.matches).filter(m => ['FINISHED', 'AWARDED'].includes(m.s) && m.h && m.a); if (!done.length) return null;
    const sum = new Map();
    for (const m of done) {
      const x = F.ms[m.id]; if (!x?.stats?.length) return null;
      const ppl = new Map((x.people || []).map(p => [+p.id, p]));
      for (const [pid, s] of x.stats) { if (!s.m && !s.a && !s.g) continue; const p = ppl.get(+pid), club = F.clubs[p?.team ?? F.players[pid]?.c]?.name, e = sum.get(+pid) || { n: p?.name || F.players[pid]?.n, g: 0, a: 0, mp: 0 }; e.club = club || e.club; e.g += s.g || 0; e.a += s.a || 0; e.mp++; sum.set(+pid, e); }
    }
    return [...sum.values()].filter(p => p.a && p.n && p.club);
  }
  // one player's Champions League season for his page: found by club and name, only when exactly one player fits
  function cardOf(fdTeam, name, uid) {
    const club = Object.values(F.clubs).find(c => +EXTRA.fdId?.(c.name) === +fdTeam); if (!club) return null;
    const w = norm(name).split(' ').filter(Boolean), last = w.at(-1), pool = Object.values(F.players).filter(p => +p.c === +club.id && !p.old);
    let hit = pool.filter(p => norm(p.n) === norm(name));
    if (!hit.length) hit = pool.filter(p => { const v = norm(p.n).split(' ').filter(Boolean); return v.at(-1) === last && (v.length < 2 || w.length < 2 || v[0][0] === w[0][0]); });
    if (!hit.length) hit = pool.filter(p => { const v = norm(p.n).split(' ').filter(x => x.length > 1), W = w.filter(x => x.length > 1), [a, b] = v.length < W.length ? [v, W] : [W, v]; return a.length && a.every(x => b.includes(x)); });   // "Vinícius Júnior" and "Vinícius José Oliveira Júnior"
    if (hit.length !== 1) return null;
    const p = hit[0], lang = profile(uid).lang || 'en', sum = { mp: 0, min: 0, g: 0, a: 0, y: 0, r: 0, sv: 0, cs: 0 }, rounds = [];
    for (const r of F.rounds) {
      const s = p.st?.[r.id]; if (!s || !(s.m > 0)) continue;
      sum.mp++; sum.min += s.m; sum.g += s.g || 0; sum.a += s.a || 0; sum.y += s.y ? 1 : 0; sum.r += s.r ? 1 : 0; sum.sv += s.sv || 0; sum.cs += s.cs ? 1 : 0;
      const m = r.m.map(id => F.matches[id]).filter(m => m && (+m.h === +p.c || +m.a === +p.c)); if (m.length !== 1) continue;   // two-legged rounds count in the totals only
      const h = +m[0].h === +p.c; rounds.push({ name: rname(r, lang), o: F.clubs[h ? m[0].a : m[0].h]?.name || '?', sc: [h ? m[0].sh : m[0].sa, h ? m[0].sa : m[0].sh], m: s.m, g: s.g || 0, a: s.a || 0, y: s.y ? 1 : 0, r: s.r ? 1 : 0, p: p.r?.[r.id] || 0 });
    }
    const done = Object.values(F.matches).filter(m => ['FINISHED', 'AWARDED'].includes(m.s) && (+m.h === +p.c || +m.a === +p.c));
    return { pr: p.pr ?? null, tp: p.tp || 0, pos: p.pos, sum: sum.mp ? sum : null, rounds: rounds.reverse(), of: done.length, miss: done.filter(m => !F.ms[m.id]?.stats?.length).length };
  }
  return { assists, cardOf, joinLeague: (uid, code) => joinLeague(uid, code), leagueOwner: code => F.leagues[String(code).toUpperCase()]?.owner, TXT, tick, view, kitOf, hl, dailyLine, soon, EXTRA };
};
