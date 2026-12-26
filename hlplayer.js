'use strict';
// Career totals of a player with assists, his market value and the end of his contract, from Highlightly (the same key as the live matches).
// It takes 2 to 5 requests to meet a player and 1 or 2 to look again. Live matches and Fantasy go first: on the free plan (100 requests a day)
// only what they leave is used, most of it late in the evening. Players who were opened wait in a line until there is something left.
module.exports = function ({ db, save, hl, P, top }) {   // top(): the players of our leagues, the best known first
  const DAY = 864e5, RICH = (+process.env.HIGHLIGHTLY_DAILY || 90) >= 1000, MAX = RICH ? 2500 : 45, FRESH = (RICH ? 2 : 14) * DAY, PROFILE = (RICH ? 7 : 45) * DAY;
  db.wiki ||= {};   // h…: { i: his number there, g: games, o: goals, a: assists, c: clean sheets, mv, cu, at, pat } or { no: 1, at }
  const WANT = new Map(), N = { met: 0, none: 0, again: 0, used: 0, day: '', err: null, bad: 0 }; let run = false, off = 0, now = null;   // now: the player being asked about
  const today = () => new Date().toISOString().slice(0, 10), one = r => (Array.isArray(r) ? r[0] : Array.isArray(r?.data) ? r.data[0] : r?.data || r) || {};
  const spare = () => { if (N.day !== today()) { N.day = today(); N.used = 0; } const h = new Date().getUTCHours(), keep = RICH ? 1500 : h >= 22 ? 6 : h >= 21 ? 20 : 55; return !!hl && Date.now() > off && N.used < MAX && hl.left() > keep; };
  const ask = async path => { N.used++; return hl.get(path); };
  const pad = n => String(n).padStart(2, '0'), MON = 'jan feb mar apr may jun jul aug sep oct nov dec'.split(' ');
  function dates(s) {   // "02/01/1989" can be read in two ways, so both are returned; also "28.07.1993", "1993-07-28", "Jul 28, 1993"
    s = String(s || ''); let m = /(\d{4})-(\d{2})-(\d{2})/.exec(s); if (m) return [m[0]];
    m = /(\d{1,2})[./](\d{1,2})[./](\d{4})/.exec(s); if (m) return [`${m[3]}-${pad(m[2])}-${pad(m[1])}`, `${m[3]}-${pad(m[1])}-${pad(m[2])}`];
    m = /([A-Za-z]{3})[a-z]*\.? (\d{1,2}),? (\d{4})/.exec(s); const k = m ? MON.indexOf(m[1].toLowerCase()) : -1; return k >= 0 ? [`${m[3]}-${pad(k + 1)}-${pad(m[2])}`] : [];
  }
  function profile(s) {   // his newest market value (euros only) and the month his contract ends
    const v = (s.marketValue || []).filter(x => x && +x.value > 0 && /€|eur/i.test(x.currency || '€')).map(x => [dates(x.recordedDate)[0] || '', +x.value]).sort((a, b) => (a[0] < b[0] ? -1 : 1)).at(-1), c = dates(s.profile?.club?.contractExpiry)[0];
    return { ...(v ? { mv: v[1] } : {}), ...(c && c >= today() ? { cu: c.slice(0, 7) } : {}), pat: Date.now() };
  }
  const YOUTH = /\b(U-?\d\d|under-?\d\d|youth|yth|primavera|juvenil|junior|academy|reserves?|jgd)\b/i;
  function totals(s) {
    const L = (s.perClub || []).filter(x => x && !YOUTH.test(x.club || '')), sum = k => L.reduce((a, x) => a + (+x[k] || 0), 0); if (!L.length || !sum('gamesPlayed')) return null;
    return { g: sum('gamesPlayed'), o: sum('goals'), a: sum('assists'), c: sum('cleanSheets') };
  }
  async function meet(w) {
    for (const q of [...new Set([w.title, w.name].map(x => String(x || '').replace(/ \(.*/, '').trim()).filter(Boolean))]) {
      const mine = P.fold(q).split(' '), L = ((await ask(`/players?name=${encodeURIComponent(q)}&limit=10`)).data || []).map(x => { const T = P.fold(`${x.name} ${x.fullName || ''}`).split(' '); return { x, hit: mine.filter(k => T.includes(k)).length / mine.length }; }).filter(x => x.hit >= 0.5).sort((a, b) => b.hit - a.hit).slice(0, 3);
      for (const { x, hit } of L) { const s = one(await ask('/players/' + x.id)), b = dates(s.profile?.birthDate); if (w.born && b.length ? b.includes(w.born) : hit === 1 && L.length === 1 && mine.length > 1) return { i: x.id, ...profile(s) }; }
    }
    return null;
  }
  async function work() {
    if (run) return; run = true;
    try {
      while (WANT.size && spare()) {
        const [id, w] = WANT.entries().next().value; WANT.delete(id); now = id; const k = 'h' + id, old = db.wiki[k];
        try {
          let r = old && !old.no ? { ...old } : await meet(w);
          if (!r) { db.wiki[k] = { no: 1, at: Date.now() }; N.none++; save(); continue; }
          if (old && !old.no) { N.again++; if (Date.now() - (r.pat || 0) > PROFILE) { const p = profile(one(await ask('/players/' + r.i))); delete r.mv; delete r.cu; r = { ...r, ...p }; } } else N.met++;
          const t = totals(one(await ask(`/players/${r.i}/statistics`))); if (t) Object.assign(r, t); r.at = Date.now(); db.wiki[k] = r; save(); N.bad = 0;
        } catch (e) { N.err = e.message.slice(0, 160); if (/limit|429/i.test(N.err)) off = Date.now() + 3600e3; else if (++N.bad >= 5) { off = Date.now() + DAY / 2; N.bad = 0; } console.log('Players (Highlightly):', N.err); }
      }
    } finally { run = false; now = null; }
  }
  // when nobody waits, the best known players who are still missing are asked for: on the free plan late in the evening with what is left of the day, on a paid plan at any time
  const KNOWN = new Set();
  function fill() {
    if (WANT.size || run || !top || !spare() || (RICH ? N.used > 2000 : new Date().getUTCHours() < 21)) return; let n = 0;
    for (const p of top()) { if (KNOWN.has(p.id)) continue; if (db.wiki['h' + p.id]) { KNOWN.add(p.id); continue; } const { id, ...w } = p; WANT.set(id, w); KNOWN.add(id); if (++n >= (RICH ? 25 : 3)) break; }
  }
  if (hl) setInterval(() => { fill(); if (WANT.size) work(); }, +process.env.HLP_TICK || 60e3).unref?.();
  return {
    get(id, name, born, title) {   // what we have now; when it is missing or old, he gets into the line
      const r = db.wiki['h' + id], fresh = r && Date.now() - r.at < (r.no ? 20 * DAY : FRESH);
      if (hl && !fresh && id !== now && !WANT.has(id) && WANT.size < 400) { WANT.set(id, { name, born, title }); work(); }
      return { d: r && !r.no ? r : null, wait: !r && (id === now || (run && WANT.has(id) && spare())) };
    },
    health: () => ({ ...N, waiting: WANT.size, spare: spare(), plan: RICH ? 'paid' : 'free' }),
  };
};
