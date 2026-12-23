// Auction (auc), a room game for 2–6 friends: everyone has 100 million and buys 5 players (1 GK, 1 DEF, 1 MID, 2 FWD).
// A player nobody bids for is gone. There are only a few more players than places, and a place that stays empty gets a youth player (rated 70),
// so waiting for free players is a bad plan. rooms.js owns the rooms, clocks and pay; this file knows only the rules.
module.exports = function ({ PLAYERS, plan, bump, pay, stop, rnd, shuffle, P }) {
  const NEED = { GK: 1, DEF: 1, MID: 1, FWD: 2 }, SIZE = 5, MONEY = 100, FIRST = 10000, ALONE = 7000, MORE = 5500, SHOW = 2600, STEP = 10, YOUTH = 70;
  const TIERS = [[90, 99, 14], [85, 89, 30], [80, 84, 34], [74, 79, 22]];
  const free = p => SIZE - p.team.length, needs = (p, pos) => p.team.filter(x => x.pos === pos).length < NEED[pos];
  const maxBid = p => p.money - (free(p) - 1);   // 1 million stays for every other empty place
  const rivals = r => r.players.filter(p => needs(p, r.lot.p.pos));
  function lots(r) {
    const n = r.players.length, used = r.aucSeen ||= new Set(), out = []; if (used.size > 200) used.clear();
    for (const pos of Object.keys(NEED)) for (let i = 0, k = NEED[pos] * n + Math.ceil(NEED[pos] * n / 4); i < k; i++) {
      let x = rnd(100), t = TIERS.find(z => (x -= z[2]) < 0) || TIERS[1];
      const inn = z => PLAYERS.filter(p => p.pos === pos && p.cap >= z[0] && p.cap <= z[1] && !used.has(p.id));
      let pool = inn(t); if (!pool.length) pool = inn([74, 99]); if (!pool.length) pool = PLAYERS.filter(p => p.pos === pos && !out.includes(p));
      const p = pool[rnd(pool.length)]; used.add(p.id); out.push(p);
    }
    return shuffle(out);
  }
  function start(r) { for (const p of r.players) { p.money = MONEY; p.team = []; p.place = 0; } r.lots = lots(r); r.li = -1; next(r); }
  function next(r) {
    do { if (++r.li >= r.lots.length) return end(r); r.lot = { p: r.lots[r.li], price: 0, by: null, val: {} }; } while (!rivals(r).length);   // nobody needs this position any more
    r.last = null; r.state = 'play'; plan(r, rivals(r).length > 1 ? FIRST : ALONE, () => hammer(r)); bump(r);
  }
  function hammer(r) {
    const p = r.lot.by && P(r, r.lot.by), x = r.lot.p, price = r.lot.price;
    if (p) { p.money -= price; p.team.push({ id: x.id, name: x.name, short: x.short || x.name, pos: x.pos, nat: x.nat, cap: x.cap, price }); }
    r.last = { why: p ? 'sold' : 'none', id: p ? p.id : null, price }; r.state = 'pause'; plan(r, r.players.length > 4 ? 2100 : SHOW, () => next(r), 0); bump(r);
  }
  function bid(r, uid, to) {
    const p = P(r, uid), L = r.lot; if (r.state !== 'play' || !p) return 'turn';
    if (!needs(p, L.p.pos)) return 'have'; if (L.by === uid) return 'mine';
    if (!Number.isInteger(to) || to < 1) return 'bid'; if (to <= L.price) return 'late'; if (to > L.price + STEP) return 'late'; if (to > maxBid(p)) return 'money';
    L.price = to; L.by = uid; const left = r.deadline - Date.now();
    const more = rivals(r).some(x => x !== p && maxBid(x) > to);
    plan(r, more ? Math.max(left, r.players.length > 4 ? 4500 : MORE) : 1200, () => hammer(r), more ? undefined : 0); bump(r);   // nobody can pay more: sold at once
  }
  const bonus = p => Object.values((p.team || []).reduce((o, x) => { if (x.nat) o[x.nat] = (o[x.nat] || 0) + 1; return o; }, {})).reduce((s, n) => s + (n > 1 ? n : 0), 0);   // players from the same country: +1 each
  const total = p => (p.team || []).reduce((s, x) => s + x.cap, 0) + bonus(p);
  function end(r) {
    stop(r); r.state = 'end'; r.lot = null; r.last = null;
    for (const p of r.players) for (const pos of Object.keys(NEED)) while (needs(p, pos)) p.team.push({ id: null, youth: 1, name: '', short: '', pos, nat: null, cap: YOUTH, price: 0 });
    const list = [...r.players].sort((a, b) => total(b) - total(a) || b.money - a.money);
    list.forEach((p, i) => { const q = list[i - 1]; p.place = q && total(q) === total(p) && q.money === p.money ? q.place : i + 1; });
    const top = list.filter(p => p.place === 1), n = r.players.length; r.winner = top.length === 1 ? top[0].id : null; r.why = null;
    pay(r, p => (p.place === 1 ? 40 + 10 * n : 20)); bump(r);
  }
  // ---------- the computer: what is he worth to me? More for better players, and more when few places are left ----------
  function worth(r, p, L) {
    if (L.val[p.id] != null) return L.val[p.id];
    const q = Math.max(0, Math.min(1, (L.p.cap - 74) / 21)), per = p.money / free(p), pos = L.p.pos;
    const wanted = r.players.reduce((n, x) => n + NEED[pos] - Math.min(NEED[pos], x.team.filter(y => y.pos === pos).length), 0), more = r.lots.slice(r.li + 1).filter(x => x.pos === pos).length;
    let v = per * (0.3 + 1.9 * q ** 1.4) * (0.8 + rnd(45) / 100) * (more < wanted ? 1.35 : 1);   // he pays more when few players of this position are left
    if (free(p) === 1) v = Math.max(v, p.money * (0.45 + 0.55 * q));
    return L.val[p.id] = Math.max(1, Math.min(maxBid(p), Math.round(v)));
  }
  function cpu(r, alive) {
    if (r.state !== 'play') return; const L = r.lot, want = r.players.filter(p => p.cpu && p.id !== L.by && needs(p, L.p.pos) && worth(r, p, L) > L.price); if (!want.length) return;
    const v = r.v, p = want[rnd(want.length)]; clearTimeout(r.ct);
    r.ct = setTimeout(() => { if (r.v !== v || !alive() || r.state !== 'play') return; const gap = worth(r, p, L) - L.price; bid(r, p.id, L.price + (gap > 24 ? STEP : gap > 9 ? 5 : 1)); }, 900 + rnd(L.price ? 2600 : 3200));
  }
  const left = r => { const o = { GK: 0, DEF: 0, MID: 0, FWD: 0 }; for (const p of r.lots.slice(r.li + 1)) o[p.pos]++; return o; };
  const card = p => ({ id: p.id, name: p.name, short: p.short || p.name, pos: p.pos, nat: p.nat, cap: p.cap, legend: !!p.legend });
  function view(r, uid) {
    const me = P(r, uid), v = { need: NEED, teams: Object.fromEntries(r.players.map(p => [p.id, { money: p.money, team: p.team || [], total: total(p), bonus: bonus(p) }])) };
    if (r.lot) Object.assign(v, { lot: { ...card(r.lot.p), price: r.lot.price, by: r.lot.by }, no: r.li + 1, of: r.lots.length, left: left(r), can: r.state === 'play' && me && needs(me, r.lot.p.pos) ? maxBid(me) : 0 });
    return v;
  }
  return { start, bid, cpu, view, total, bonus, NEED, MONEY };
};
