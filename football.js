'use strict';
// Every question to football-data.org goes through this one line. The free plan allows 10 a minute for the whole game together (live scores, tables, predictions, clubs).
// Who goes first: 0 live scores, line-ups and results · 1 tables and predictions · 2 club pages and squads, when nobody else is waiting.
const KEY = (process.env.FOOTBALL_DATA_KEY || '').trim(), URL_ = (process.env.FOOTBALL_DATA_URL || 'https://api.football-data.org/v4').replace(/\/$/, '');
const GAP = +process.env.FOOTBALL_DATA_GAP || 6500;   // a paid plan allows more: FOOTBALL_DATA_GAP=3000 (milliseconds between two questions)
const LINES = [[], [], []], sleep = ms => new Promise(r => setTimeout(r, ms));
let busy = false, last = 0;
async function pump() {
  if (busy) return; busy = true;
  while (LINES.some(l => l.length)) {
    const wait = Math.min(GAP, last + GAP - Date.now()); if (wait > 0) await sleep(wait);
    const line = LINES.find(l => l.length), j = line.shift(); last = Date.now();
    try {
      const r = await fetch(URL_ + j.path, { headers: { 'X-Auth-Token': KEY }, signal: AbortSignal.timeout(25000) });
      if (r.status === 429 && (j.again = (j.again || 0) + 1) <= 3) {   // too many (an old and a new version side by side, for example): wait as long as the answer says, then ask the same again
        const s = +r.headers.get('x-requestcounter-reset') || +(/(\d+) sec/.exec(await r.text().catch(() => ''))?.[1] || 30);
        line.unshift(j); await sleep((Math.min(60, s) + 1) * 1000); continue;
      }
      if (!r.ok) throw new Error(`football-data ${r.status} ${(await r.text()).slice(0, 100)}`);
      j.ok(steady(await r.json()));
    } catch (e) { j.no(e); }
  }
  busy = false;
}
// path → the answer. first: before the others in the same line
const ask = (path, line = 1, first = false) => new Promise((ok, no) => { LINES[line][first ? 'unshift' : 'push']({ path, ok, no }); pump(); });

// ---------- a finished game stays finished ----------
// Some days football-data shows yesterday's games as "not played yet" again, without a score (28 Dec 2026). The last result it gave is used then,
// so the predictions, the Live page, the club pages and the weekly prizes don't lose a result they already had. A game with a new date, or one called off, is believed.
const DONE = ['FINISHED', 'AWARDED'], OFF = ['POSTPONED', 'CANCELLED', 'SUSPENDED'], DAY = 864e5; let FIN = null, keep = () => {}; const kept = new Map();
function remember(db, save) { db.fdone ||= {}; FIN = db.fdone; keep = save; }   // db.fdone: one small row a game { s: status, ko, r: the score }, for 10 days
function know(id, ko, r, s = 'FINISHED') { if (FIN && !FIN[id]) { FIN[id] = { s, ko, r }; keep(); } }
function steady(j) {
  if (!FIN || !Array.isArray(j?.matches)) return j; let ch = false; const t = Date.now();
  for (const m of j.matches) {
    const ft = m.score?.fullTime, has = ft?.home != null && ft?.away != null, fin = DONE.includes(m.status), ko = Date.parse(m.utcDate), o = FIN[m.id];
    if (fin && has) {
      kept.delete(m.id); if (!(t - ko < 10 * DAY)) continue; const { halfTime, ...r } = m.score;
      if (!o || o.s !== m.status || o.ko !== ko || JSON.stringify(o.r) !== JSON.stringify(r)) { FIN[m.id] = { s: m.status, ko, r }; ch = true; }
    } else if (o && Math.abs(ko - o.ko) < 5 * 60e3 && (fin || !OFF.includes(m.status) && (!has || m.status === 'TIMED' || m.status === 'SCHEDULED'))) { m.status = o.s; m.score = { ...o.r }; m.minute = null; kept.set(m.id, t); }
  }
  if (ch) { for (const [id, o] of Object.entries(FIN)) if (t - o.ko > 10 * DAY) delete FIN[id]; keep(); }
  return j;
}
module.exports = { ask, KEY, waiting: () => LINES[2].length, remember, know, steady, kept: () => { for (const [id, t] of kept) if (Date.now() - t > 36e5) kept.delete(id); return kept.size; } };
