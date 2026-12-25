// Start script: open the database first (on a new server with an empty disk it restores everything from the
// Turso backup, if TURSO_URL is set), then run the game.
require('dotenv').config({ override: true });   // .env always wins over old values a terminal may still hold
const store = require('./store');
// On a host like Render the old version still runs while this one starts: ask it to save everything first (see handOver in store.js)
async function askOld() {
  const url = String(process.env.RENDER_EXTERNAL_URL || process.env.WEBAPP_URL || '').replace(/\/$/, ''); if (!process.env.TURSO_URL || !process.env.BOT_TOKEN || !/^(https:|http:\/\/localhost)/.test(url)) return;
  try {
    if (!(await fetch(url + '/health', { signal: AbortSignal.timeout(2000) })).ok) return;
    const r = await fetch(url + '/handover', { method: 'POST', headers: { 'x-handover': store.handKey() }, signal: AbortSignal.timeout(12e3) }); if (r.ok) console.log('The old version has saved everything');
  } catch {}   // nobody there: a normal start
}
(async () => {
  await askOld();
  await store.open();
  require('./server.js');
})().catch(e => { console.error('Startup stopped (not starting with empty data):', e.message); process.exit(1); });
