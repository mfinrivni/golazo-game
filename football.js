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
      j.ok(await r.json());
    } catch (e) { j.no(e); }
  }
  busy = false;
}
// path → the answer. first: before the others in the same line
const ask = (path, line = 1, first = false) => new Promise((ok, no) => { LINES[line][first ? 'unshift' : 'push']({ path, ok, no }); pump(); });
module.exports = { ask, KEY, waiting: () => LINES[2].length };
