'use strict';
// How hard the daily games are. Every player in careers.json has a "level", every question in trivia.json a "d": 1 easy, 2 medium, 3 hard (no number = medium).
// Career path: 2 easy players and 1 medium; on Sunday the last one is hard. The very first game has three easy ones.
// Trivia: 4 easy questions, 2 medium, 1 hard, in this order, at most two of the same type (k) in a game.
module.exports = function ({ CAREERS, TRIVIA, CAR_LEN = 3 }) {
  const mix = (list, r) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // the ones of a level that he hasn't had yet; when they are used up, the older half of this level (and only of this one) may come again
  function fresh(all, need, seen, r) {
    let left = all.filter(x => !seen.includes(x)); if (left.length >= need) return mix(left, r);
    const mine = new Set(all), old = seen.filter(x => mine.has(x)).slice(0, Math.ceil(all.length / 2)); for (const x of new Set(old)) for (let i; (i = seen.indexOf(x)) >= 0;) seen.splice(i, 1);
    left = all.filter(x => !seen.includes(x)); return mix(left, r);
  }
  // how many clubs are open at the start: three, or up to five until there is one that everybody knows (not for the hard players). At least one stays hidden
  const BIG = new Set(['Real Madrid', 'Barcelona', 'Atlético Madrid', 'Manchester United', 'Manchester City', 'Liverpool', 'Chelsea', 'Arsenal', 'Tottenham', 'Tottenham Hotspur', 'Juventus', 'Inter', 'AC Milan', 'Roma', 'Napoli', 'Bayern Munich', 'Borussia Dortmund', 'Paris Saint-Germain', 'Ajax', 'Pakhtakor', 'Bunyodkor']);
  const start = p => { let n = 3; if (p.level !== 3) while (n < 5 && !p.clubs.slice(0, n).some(c => BIG.has(c))) n++; return Math.max(2, Math.min(n, p.clubs.length - 1)); };
  function career(seen, date, r = Math.random, first = !seen.length) {   // → the ids of today's players; seen: the ids he has had (is changed)
    const want = first ? [1, 1, 1] : [1, 1, new Date(date + 'T00:00:00Z').getUTCDay() ? 2 : 3], out = [];
    for (const l of [1, 2, 3]) { const n = want.slice(0, CAR_LEN).filter(x => x === l).length; if (n) out.push(...fresh(CAREERS.filter(c => (c.level || 2) === l).map(c => c.id), n, seen, r).slice(0, n)); }
    seen.push(...out); return out;
  }
  function trivia(seen, r = Math.random, want = [[1, 4], [2, 2], [3, 1]]) {   // → the numbers of the questions
    const kinds = {}, out = [];
    for (const [l, n] of want) {
      const pool = fresh(TRIVIA.map((_, i) => i).filter(i => (TRIVIA[i].d || 2) === l), n * 3, seen, r), got = [];
      for (const i of pool) { if (got.length >= n) break; const k = TRIVIA[i].k; if (k && (kinds[k] || 0) >= 2) continue; if (k) kinds[k] = (kinds[k] || 0) + 1; got.push(i); }
      for (const i of pool) { if (got.length >= n) break; if (!got.includes(i)) got.push(i); }
      out.push(...got);
    }
    return out;
  }
  // the clubs of the player who is on now are laid out again. st: how many were open at the start (games begun before 30 Dec 2026 have none: 2)
  const open = s => { const p = CAREERS.find(c => c.id === s.list[s.idx]); s.st = s.revealed = p ? start(p) : 2; return s; };
  return { career, trivia, open, mix };
};
