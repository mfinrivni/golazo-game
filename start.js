// Start script: open the database first (on a new server with an empty disk it restores everything from the
// Turso backup, if TURSO_URL is set), then run the game.
require('dotenv').config({ override: true });   // .env always wins over old values a terminal may still hold
const store = require('./store');
(async () => {
  await store.open();
  require('./server.js');
})().catch(e => { console.error('Startup stopped (not starting with empty data):', e.message); process.exit(1); });
