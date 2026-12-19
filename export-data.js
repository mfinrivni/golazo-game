// Writes the whole game database to one JSON file (a backup you can keep, or open to look at).
// Usage: node export-data.js [file]      (default: backup-YYYY-MM-DD.json)
// Stop the game first, or run it while the game runs: it reads the database without changing it.
const fs = require('fs'), path = require('path');
const out = process.argv[2] || `backup-${new Date().toISOString().slice(0, 10)}.json`;
const file = path.join(process.env.DATA_DIR || path.join(__dirname, 'data'), 'golazo.db');
if (!fs.existsSync(file)) { console.error('No database found at', file); process.exit(1); }
process.emitWarning = () => {};
let rows;
try { const { DatabaseSync } = require('node:sqlite'); rows = new DatabaseSync(file, { readOnly: true }).prepare('SELECT k, v FROM docs').all(); }
catch { const D = require('libsql'); rows = new D(file, { readonly: true }).prepare('SELECT k, v FROM docs').all(); }
const dec = decodeURIComponent, root = {};
const setPath = (segs, v) => { let o = root; for (let i = 0; i < segs.length - 1; i++) { if (o[segs[i]] == null || typeof o[segs[i]] !== 'object') o[segs[i]] = {}; o = o[segs[i]]; } o[segs[segs.length - 1]] = v; };
rows.filter(r => r.k.endsWith('/')).sort((a, b) => a.k.split('/').length - b.k.split('/').length).forEach(r => setPath(r.k.slice(0, -1).split('/').map(dec), JSON.parse(r.v) === 'a' ? [] : {}));
rows.filter(r => !r.k.endsWith('/')).forEach(r => setPath(r.k.split('/').map(dec), JSON.parse(r.v)));
fs.writeFileSync(out, JSON.stringify(root));
console.log(`Saved ${rows.length} rows to ${out}`);
