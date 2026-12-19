// A pretend Champions League, shaped like the football-data.org answers, so Golazo Fantasy can be built and tested
// without the real feed. Only used in DEV_MODE without a key (or with FANTASY_FAKE=1). Time can be moved forward.
'use strict';
module.exports = ({ F, now, PLAYERS }) => {
  const CLUBS = ['Real Madrid|RMA', 'FC Barcelona|BAR', 'Bayern München|FCB', 'Arsenal|ARS', 'Liverpool|LIV', 'Paris|PSG', 'Manchester City|MCI', 'Inter|INT',
    'Atlético Madrid|ATM', 'Borussia Dortmund|BVB', 'Bayer Leverkusen|B04', 'Chelsea|CHE', 'Juventus|JUV', 'Napoli|NAP', 'Benfica|BEN', 'Sporting CP|SCP',
    'PSV|PSV', 'Club Brugge|CLU', 'Aston Villa|AVL', 'Atalanta|ATA', 'Newcastle|NEW', 'Galatasaray|GAL', 'Monaco|ASM', 'Marseille|OM',
    'Porto|FCP', 'Feyenoord|FEY', 'Celtic|CEL', 'Bodø/Glimt|BOD', 'Fenerbahçe|FEN', 'Shakhtar|SHA', 'Slavia Praha|SLA', 'Olympiacos|OLY',
    'Union SG|USG', 'Copenhagen|FCK', 'Qarabağ|QAR', 'Kairat|KAI'].map((s, i) => { const [name, tla] = s.split('|'); return { id: 5000 + i, name, shortName: name, tla }; });
  const rng = seed => { let s = (seed >>> 0) || 1; return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296); };
  const FILL = ['Silva', 'Costa', 'Novak', 'Müller', 'Rossi', 'Dupont', 'Jensen', 'Kovač', 'Yılmaz', 'Petrov', 'Andersen', 'Moreau', 'Bianchi', 'Santos', 'Weber', 'Horvat'];
  const FIRST = ['Luca', 'Mateo', 'Jonas', 'Emil', 'Ivan', 'Rafa', 'Tomás', 'Nico', 'Hugo', 'Leo', 'Adam', 'Milan'];
  const POSN = { GK: 'Goalkeeper', DEF: 'Centre-Back', MID: 'Central Midfield', FWD: 'Centre-Forward' };
  // squads: 2 keepers, 6 defenders, 6 midfielders, 4 forwards; real names first, made-up ones after
  const pool = { GK: [], DEF: [], MID: [], FWD: [] };
  PLAYERS.filter(p => !p.legend).sort((a, b) => b.cap - a.cap).forEach(p => pool[p.pos]?.push(p));
  const NEED = { GK: 2, DEF: 6, MID: 6, FWD: 4 };
  const squads = new Map();
  CLUBS.forEach((c, ci) => {
    const r = rng(ci + 7), sq = [];
    for (const [pos, n] of Object.entries(NEED)) for (let k = 0; k < n; k++) {
      const real = pool[pos][k * CLUBS.length + ci];
      const name = real ? real.name : `${FIRST[Math.floor(r() * FIRST.length)]} ${FILL[Math.floor(r() * FILL.length)]}`;
      sq.push({ id: 900000 + ci * 100 + sq.length, name, position: POSN[pos], nationality: real?.nat || '', pos });
    }
    squads.set(c.id, sq);
  });
  // the calendar: six matchdays already played, then the rest of the season one week apart, starting tomorrow
  const t0 = F.fake.t0, day = 864e5, base = Math.floor(t0 / day) * day + day + 17.75 * 3600e3;
  const fixtures = [];
  let mid = 700000;
  const pairUp = (ids, r) => { const a = [...ids]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } const out = []; for (let i = 0; i < a.length; i += 2) out.push([a[i], a[i + 1]]); return out; };
  const add = (stage, md, ko, h, a) => fixtures.push({ id: mid++, stage, matchday: md, utcDate: new Date(ko).toISOString(), h, a });
  for (let md = 1; md <= 8; md++) {
    const ko = md <= 6 ? base - (7 - md) * 7 * day : md === 7 ? base : base + 8 * day;
    pairUp(CLUBS.map(c => c.id), rng(md * 31)).forEach(([h, a], i) => add('LEAGUE_STAGE', md, ko + (md !== 8 && i >= 9 ? day : 0), h, a));
  }
  const ids = CLUBS.map(c => c.id);
  const ko2 = (stage, at, pairs) => { pairs.forEach(([h, a], i) => add(stage, null, at + (i >= pairs.length / 2 && pairs.length > 1 ? day : 0), h, a)); pairs.forEach(([h, a], i) => add(stage, null, at + 7 * day + (i >= pairs.length / 2 && pairs.length > 1 ? day : 0), a, h)); };
  const po = Array.from({ length: 8 }, (_, i) => [ids[8 + i], ids[23 - i]]);
  ko2('PLAYOFFS', base + 28 * day, po);
  const r16 = Array.from({ length: 8 }, (_, i) => [ids[i], ids[15 - i]]);
  ko2('LAST_16', base + 49 * day, r16);
  ko2('QUARTER_FINALS', base + 70 * day, [[ids[0], ids[7]], [ids[1], ids[6]], [ids[2], ids[5]], [ids[3], ids[4]]]);
  ko2('SEMI_FINALS', base + 91 * day, [[ids[0], ids[3]], [ids[1], ids[2]]]);
  add('FINAL', null, base + 126 * day, ids[0], ids[1]);

  // results, made up from the match id so they never change
  const club = id => CLUBS.find(c => c.id === id);
  function detail(f) {
    const r = rng(f.id), side = cid => {
      const sq = squads.get(cid), by = p => sq.filter(x => x.pos === p);
      const lineup = [by('GK')[0], ...by('DEF').slice(0, 4), ...by('MID').slice(0, 4), ...by('FWD').slice(0, 2)];
      return { id: cid, name: club(cid).name, lineup: lineup.map(p => ({ id: p.id, name: p.name, position: p.position })), bench: sq.filter(p => !lineup.includes(p)).map(p => ({ id: p.id, name: p.name, position: p.position })), _sq: sq, _on: lineup };
    };
    const H = side(f.h), A = side(f.a), subs = [], goals = [], bookings = [];
    for (const S of [H, A]) for (let k = 0; k < 3; k++) {
      const out = S._on[6 + k * 2] || S._on[6], inn = S._sq.find(p => p.pos === out.pos && !S._on.includes(p) && !subs.some(s => s.playerIn.id === p.id));
      if (inn) { const m = 58 + Math.floor(r() * 30); subs.push({ minute: m, team: { id: S.id }, playerOut: { id: out.id }, playerIn: { id: inn.id } }); }
    }
    const onAt = (S, min) => S._on.filter(p => !subs.some(s => s.playerOut.id === p.id && s.minute < min)).concat(S._sq.filter(p => subs.some(s => s.playerIn.id === p.id && s.minute < min)));
    const ng = [Math.floor(r() * r() * 5), Math.floor(r() * r() * 4)];
    [H, A].forEach((S, si) => { for (let k = 0; k < ng[si]; k++) {
      const min = 1 + Math.floor(r() * 90), on = onAt(S, min), x = r();
      const want = x < 0.5 ? 'FWD' : x < 0.85 ? 'MID' : 'DEF', cands = on.filter(p => p.pos === want);
      const sc = (cands.length ? cands : on)[Math.floor(r() * (cands.length || on.length))];
      if (r() < 0.04) { const O = si ? H : A, oo = onAt(O, min).filter(p => p.pos === 'DEF'); goals.push({ minute: min, type: 'OWN', team: { id: S.id }, scorer: { id: oo[0]?.id }, assist: null }); continue; }
      const others = on.filter(p => p !== sc), as = r() < 0.7 ? others[Math.floor(r() * others.length)] : null;
      goals.push({ minute: min, type: r() < 0.1 ? 'PENALTY' : 'REGULAR', team: { id: S.id }, scorer: { id: sc.id, name: sc.name }, assist: as ? { id: as.id, name: as.name } : null });
    } });
    goals.sort((a, b) => a.minute - b.minute);
    for (const S of [H, A]) { const n = Math.floor(r() * 3); for (let k = 0; k < n; k++) { const p = S._on[1 + Math.floor(r() * 10)]; if (!bookings.some(b => b.player.id === p.id)) bookings.push({ minute: 10 + Math.floor(r() * 80), team: { id: S.id }, player: { id: p.id }, card: r() < 0.05 ? 'RED' : 'YELLOW' }); } }
    const sh = goals.filter(g => g.team.id === H.id).length, sa = goals.length - sh;
    const strip = S => ({ id: S.id, name: S.name, lineup: S.lineup, bench: S.bench });
    return { id: f.id, status: 'FINISHED', score: { duration: 'REGULAR', fullTime: { home: sh, away: sa } }, homeTeam: strip(H), awayTeam: strip(A), goals, bookings, substitutions: subs };
  }
  const status = f => { const ko = Date.parse(f.utcDate), t = now(); return t < ko ? 'TIMED' : t < ko + 2 * 3600e3 ? 'IN_PLAY' : 'FINISHED'; };
  const asMatch = f => { const s = status(f), d = s === 'FINISHED' ? detail(f) : null; return { id: f.id, utcDate: f.utcDate, status: s, matchday: f.matchday, stage: f.stage, homeTeam: { id: f.h }, awayTeam: { id: f.a }, score: { fullTime: d ? d.score.fullTime : { home: null, away: null } } }; };
  return {
    teams: async () => CLUBS.map(c => ({ ...c, squad: squads.get(c.id).map(({ pos, ...p }) => p) })),
    matches: async () => fixtures.map(asMatch),
    match: async id => { const f = fixtures.find(x => x.id === +id); if (!f || status(f) !== 'FINISHED') throw new Error('not finished'); return detail(f); },
    scorers: async () => {
      const t = new Map();
      for (const f of fixtures) if (status(f) === 'FINISHED') for (const g of detail(f).goals) {
        if (g.type === 'OWN') continue;
        for (const [k, who] of [['goals', g.scorer], ['assists', g.assist]]) if (who?.id) { const e = t.get(who.id) || t.set(who.id, { player: { id: who.id }, team: g.team, goals: 0, assists: 0 }).get(who.id); e[k]++; }
      }
      return [...t.values()].sort((a, b) => b.goals - a.goals).slice(0, 200);
    },
    standings: async () => CLUBS.map((c, i) => ({ position: i + 1, team: { id: c.id } })),
  };
};
