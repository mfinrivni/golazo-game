// League tables for the top five leagues, from football-data.org (the same free key as the score predictor).
// The free plan has no daily limit (10 calls a minute), so the five tables are refreshed every 30 minutes.
module.exports = function ({ app, auth, db, save, kitOf }) {
  const KEY = (process.env.FOOTBALL_DATA_KEY || '').trim();
  const URL_ = (process.env.FOOTBALL_DATA_URL || 'https://api.football-data.org/v4').replace(/\/$/, '');
  const EVERY = 30 * 60e3, GAP = 7000;
  // places: Champions League (incl. qualifying), Europa/Conference League, relegation play-off, relegation (from the bottom)
  const COMPS = {
    PL: { cl: 4, eu: 2, po: 0, rel: 3 }, PD: { cl: 4, eu: 2, po: 0, rel: 3 }, SA: { cl: 4, eu: 2, po: 0, rel: 3 },
    BL1: { cl: 4, eu: 2, po: 1, rel: 2 }, FL1: { cl: 4, eu: 2, po: 1, rel: 2 },
    CL: { cl: 8, eu: 16, po: 0, rel: 0 },   // the league phase table, used by My team messages
  };
  db.tables ||= {};
  const AT = {}, seen = c => Math.max(AT[c] || 0, db.tables[c]?.at || 0);   // AT: when a table was last looked at. It is not saved: a table is written (and sent to the backup) only when something in it changed
  let busy = false;
  async function fetchOne(code) {
    const r = await fetch(`${URL_}/competitions/${code}/standings`, { headers: { 'X-Auth-Token': KEY } });
    if (!r.ok) throw new Error(`football-data ${r.status} ${(await r.text()).slice(0, 120)}`);
    const j = await r.json();
    const tot = (j.standings || []).find(s => s.type === 'TOTAL') || (j.standings || [])[0];
    if (!tot?.table?.length) throw new Error('no table yet');
    const rows = tot.table.map(x => {
      const name = x.team?.shortName || x.team?.name || '?', k = kitOf(x.team?.name || name, x.team?.id);
      return [x.position, name, x.team?.tla || k.t || name.slice(0, 3).toUpperCase(), x.playedGames, x.won, x.draw, x.lost, x.goalsFor, x.goalsAgainst, x.points,
        typeof x.form === 'string' ? x.form.replace(/[^WDL]/g, '').slice(-5) : '', { a: k.a, b: k.b, p: k.p }, x.team?.id ?? null];
    });
    const old = db.tables[code], md = j.season?.currentMatchday ?? null; AT[code] = Date.now();
    if (!old || old.err || old.md !== md || JSON.stringify(old.rows) !== JSON.stringify(rows)) db.tables[code] = { at: Date.now(), md, rows, err: null };
  }
  async function refresh(force) {
    if (!KEY || busy) return; busy = true;
    try {
      for (const code of Object.keys(COMPS)) {
        const t = db.tables[code];
        if (!force && Date.now() - seen(code) < EVERY - 60e3) continue;
        try { await fetchOne(code); } catch (e) { db.tables[code] = { ...(t || {}), err: e.message }; console.log(`⚠️  Table ${code}:`, e.message); }
        save();
        await new Promise(r => setTimeout(r, GAP));
      }
    } finally { busy = false; }
  }
  if (KEY) { setTimeout(() => refresh(), 9000); setInterval(() => refresh(), EVERY).unref?.(); }

  app.post('/api/tables', (req, res) => {
    const a = auth(req, res); if (!a) return;
    const c = String(req.body.c || ''), t = db.tables[c];
    if (!COMPS[c]) return res.status(400).json({ error: 'comp' });
    res.json({ enabled: !!KEY, c, at: seen(c) || null, md: t?.md ?? null, rows: t?.rows || [], zones: COMPS[c], err: t?.rows ? null : t?.err || null });
  });
  // fetch one table now (after a match), at most once every 2 minutes
  async function refreshOne(code, minAge = 2 * 60e3) { const t = db.tables[code]; if (!KEY || !COMPS[code] || Date.now() - seen(code) < minAge) return t; try { await fetchOne(code); save(); } catch (e) { console.log(`⚠️  Table ${code}:`, e.message); } return db.tables[code]; }
  return { refresh, refreshOne, comps: Object.keys(COMPS) };
};
