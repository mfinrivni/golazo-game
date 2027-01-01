'use strict';
// Which clubs and countries stand around the 3×3 board of Football Grid (one a day) and Football tic-tac-toe (a new one every game).
// Most lines are the big ones everybody knows; some are new, so the boards differ. A square normally has 5 answers or more. Sometimes one square has only
// one or two, and then a very well-known player is among them. In the daily game at most one square of a board is like that.
const BIG = { RMA: 'Real Madrid', BAR: 'Barcelona', ATM: 'Atlético Madrid', MUN: 'Man United', LIV: 'Liverpool', ARS: 'Arsenal', CHE: 'Chelsea', MCI: 'Man City', TOT: 'Tottenham', JUV: 'Juventus', MIL: 'AC Milan', INT: 'Inter', BAY: 'Bayern', BVB: 'Dortmund', PSG: 'PSG' };
const MORE = { ROM: 'Roma', NAP: 'Napoli', LAZ: 'Lazio', FIO: 'Fiorentina', NEW: 'Newcastle', AVL: 'Aston Villa', EVE: 'Everton', WHU: 'West Ham', SEV: 'Sevilla', VAL: 'Valencia', LEV: 'Leverkusen', OM: 'Marseille', LYO: 'Lyon', ASM: 'Monaco', AJA: 'Ajax', PSV: 'PSV', BEN: 'Benfica', FCP: 'Porto', GAL: 'Galatasaray', FEN: 'Fenerbahçe', RCL: 'Lens' };
const CLUB_NAMES = { ...BIG, ...MORE }, GRID_NATS = ['ENG', 'ESP', 'FRA', 'BRA', 'GER', 'ITA', 'NED', 'ARG', 'POR'];
const MORE_NATS = ['BEL', 'CRO', 'URU', 'COL', 'SRB', 'DEN', 'SWE', 'NOR', 'POL', 'TUR', 'SEN', 'NGA', 'CIV', 'CMR', 'GHA', 'MAR', 'ALG', 'EGY', 'MEX', 'USA', 'KOR', 'JPN', 'SUI', 'CZE', 'UKR', 'SCO', 'WAL', 'IRL', 'CHI', 'GRE', 'UZB'];
const HOME = new Set(['abdukodir-khusanov', 'eldor-shomurodov']);   // not world stars, but everybody here knows them
const club = v => ({ t: 'club', v }), nat = v => ({ t: 'nat', v });

module.exports = function ({ answers, version = () => 0 }) {
  const star = p => p.cap >= 84 || HOME.has(p.id), known = p => p.cap >= 79 || HOME.has(p.id);
  let memo = new Map(), ver = -1;
  function square(a, b) {   // 2: normal · 1: a little harder (3 or 4 answers, at least two of them known) · 0: rare, one or two answers with a star · -1: no use
    if (ver !== version()) { memo = new Map(); ver = version(); }
    const k = `${a.t}${a.v}|${b.t}${b.v}`; let q = memo.get(k); if (q !== undefined) return q;
    const L = answers(a, b), n = L.length, kn = L.filter(known).length;
    q = n >= 5 && kn >= 2 ? 2 : n >= 3 && kn >= 2 ? 1 : n && n <= 2 && L.some(star) ? 0 : -1; memo.set(k, q); return q;
  }
  const grade = (rows, cols) => { const q = rows.flatMap(r => cols.map(c => square(r, c))); return { bad: q.includes(-1), rare: q.filter(x => x === 0).length, hard: q.filter(x => x === 1).length }; };
  const shuffle = (a, rnd) => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // rnd: a number from 0 to 1 · fresh: how many of the six lines are not the big ones · rare: how many squares have only one or two answers · hard: how many a little harder ones at most
  function find(rnd, { fresh, rare, hard, tries = 4000 }) {
    for (let k = 0; k < tries; k++) {
      const nn = 1 + Math.floor(rnd() * 2), isNew = shuffle([1, 1, 1, 0, 0, 0].map((_, i) => i < fresh), rnd);
      const big = shuffle(Object.keys(BIG), rnd), more = shuffle(Object.keys(MORE), rnd), bn = shuffle(GRID_NATS, rnd), mn = shuffle(MORE_NATS, rnd);
      const rows = [0, 1, 2].map(i => club(isNew[i] ? more.pop() : big.pop())), cols = shuffle([0, 1, 2].map(i => (i < nn ? nat(isNew[3 + i] ? mn.pop() : bn.pop()) : club(isNew[3 + i] ? more.pop() : big.pop()))), rnd);
      const g = grade(rows, cols); if (!g.bad && g.rare === rare && g.hard <= hard) return { rows, cols };
    }
    return null;
  }
  const pickBy = (r, ps) => { let i = 0; for (const p of ps) { if (r < p) return i; r -= p; i++; } return ps.length - 1; };   // pickBy(0.5, [0.25, 0.45, 0.3]) → 1
  const safe = () => ({ rows: ['RMA', 'BAR', 'JUV'].map(club), cols: [nat('FRA'), nat('BRA'), club('MIL')] });
  // The daily board: 0 to 2 new lines; on about one day in three one rare square, never more.
  function daily(rnd) { const fresh = pickBy(rnd(), [0.25, 0.45, 0.3]), rare = rnd() < 0.35 ? 1 : 0; return find(rnd, { fresh, rare, hard: 1 }) || find(rnd, { fresh, rare: 0, hard: 2 }) || find(rnd, { fresh: 0, rare: 0, hard: 2 }) || safe(); }
  // Tic-tac-toe: 0 to 3 new lines; a rare square in about one game out of three. Now and then the board of our own players.
  function game(rnd = Math.random) {
    if (rnd() < 0.08) return ours(rnd);
    const fresh = pickBy(rnd(), [0.2, 0.35, 0.3, 0.15]), rare = rnd() < 0.3 ? 1 : 0; return find(rnd, { fresh, rare, hard: 2 }) || find(rnd, { fresh, rare: 0, hard: 2 }) || find(rnd, { fresh: 0, rare: 0, hard: 2 }) || safe();
  }
  const ours = rnd => ({ rows: shuffle(['ROM', 'MCI', 'RCL'], rnd).map(club), cols: shuffle(['ARG', 'UZB', 'FRA'], rnd).map(nat) });   // Khusanov (Man City, Lens) and Shomurodov (Roma)
  return { daily, game, ours, square, star, known };
};
Object.assign(module.exports, { CLUB_NAMES, GRID_NATS, MORE_NATS, BIG, MORE });
