// Golazo · the database layer.
//
// The game code keeps working with one object, `db`, exactly as before. Behind it:
//  - Every player's records (club, profile, wallet…) and every shared item (a league, a clan, a day of scores…)
//    is its own row in a SQLite database file (DATA_DIR/golazo.db), not one big file.
//  - Only rows that really changed are written, about a second after the change.
//  - Per-player collections are read from the file when needed and dropped from memory when the player goes quiet,
//    so memory stays flat however many players sign up.
//  - If TURSO_URL is set, every change is also copied to Turso (an online SQLite) as a live backup, and a server
//    that starts with an empty disk restores everything from it.
'use strict';
const fs = require('fs'), path = require('path'), zlib = require('zlib'), crypto = require('crypto');

// Collections keyed by player id that are loaded on demand
const LAZY = ['profile', 'teams', 'wallet', 'premium', 'free', 'seen', 'plays', 'trivia', 'seenCar', 'draft', 'fteam', 'wiki', 'past'];   // (wiki: careers of footballers, by their number)
// Containers whose entries are stored as separate rows (everything else is stored as one row)
const SPLIT = ['scores', 'scores/*', 'wordle', 'wordle/*', 'grid', 'grid/*', 'grid/*/users', 'cup', 'cup/r', 'cup/r/*', 'cup/w', 'cup/w/*',   // (cup/reg and cup/cups: before 25 Dec 2026, one row a week)
  'cup/reg', 'cup/cups',
  'pred', 'pred/picks', 'pred/matches', 'keepy', 'keepy/best', 'counts', 'leagues', 'clans', 'challenges', 'dailySet', 'ai',
  'gridDef', 'weekPaid', 'clanPaid', 'redeemed', 'payments', 'codes', 'ads', 'duels', 'seasons', 'seasons/*',
  'groups', 'stat', 'tables', 'mt', 'mt/m', 'mt/x', 'mt/sent',   // (tables and mt: before 26 Dec 2026, one row each)
  'mtc', 'mtc/sq', 'mtc/m', 'mtc/sc', 'lv', 'fdone', 'fan', 'fan/players', 'fan/leagues', 'fan/ms'];
const KEEP_DAYS = +process.env.KEEP_SCORE_DAYS || 1;           // today's and yesterday's scores are complete in memory. Of older days only each player's points are kept (eachTotal); the rest stays in the file (score)
const SMALL = (() => { const m = +process.env.MEMORY_MB * 1048576 || process.constrainedMemory?.() || 0; return m > 64e6 && m < 1e9; })();   // a server with less than 1 GB of memory
const CACHE_MAX = +process.env.CACHE_PLAYERS || (SMALL ? 2500 : 6000);   // per collection: player records kept in memory at most
const BIG = 256 * 1024, BIG_EVERY = 20e3; // rows bigger than 256 KB are checked at most every 20 s
// How often changes go to Turso. With a real disk (a mounted one, like Render's paid disk) nothing is lost in a crash, so once a minute is enough
// and costs far fewer writes. Without one (the free plan) every 10 seconds. BACKUP_EVERY_SEC in the settings always wins.
const realDisk = () => { try { return !!process.env.DATA_DIR && fs.statSync(process.env.DATA_DIR).dev !== fs.statSync(__dirname).dev; } catch { return false; } };
const remoteEvery = () => +process.env.BACKUP_EVERY_SEC * 1000 || (realDisk() ? 60e3 : 10e3);

// Every byte sent to Turso counts as traffic, so rows wait a little when that is safe. When the server stops or a new version starts, everything is sent.
// Rows the server can fetch again by itself, or that only count something: [row, at most once in … minutes]
const LATER = [['mtc/*/*', 360], ['tables/*', 180], ['mt/teams', 360], ['mt/m/*', 30], ['mt/x/*', 60], ['mt/mAt', 60], ['mt/xAt', 60], ['fan/meta', 30], ['pred/fetched', 60], ['counts/*', 30], ['alive', 30], ['traffic', 30], ['stat/*', 5], ['ads/*', 5], ['wiki/*', 10]].map(([k, m]) => [k.split('/'), m * 60e3]);
// A player's own rows change with every tap: they go when he has stopped for 40 seconds, or every 3 minutes while he keeps playing.
// Everything else (what was paid for, leagues, clans, duels…) goes within 10 seconds.
const SPEED = +process.env.BACKUP_SPEED || 1, QUIET = 40e3 / SPEED, LONGEST = 180e3 / SPEED, TOGETHER = 30e3 / SPEED;   // (SPEED: only for tests)
const OWN = ['profile/*', 'teams/*', 'wallet/*', 'free/*', 'seen/*', 'plays/*', 'trivia/*', 'seenCar/*', 'draft/*', 'past/*', 'scores/*/*', 'wordle/*/*', 'grid/*/users/*', 'pred/picks/*', 'keepy/best/*', 'dailySet/*', 'seasons/*/*'].map(k => k.split('/'));
const fits = (q, p) => q.length === p.length && q.every((x, i) => x === '*' || x === p[i]);
const waitOf = k => { const p = k.split('/'); return LATER.find(([q]) => fits(q, p))?.[1] || (OWN.some(q => fits(q, p)) ? -1 : 0); };   // 0: now · -1: when the player stops · else: at most once in so many ms

// Rows travel to Turso packed, 3 to 10 times smaller: '~1' and then brotli in base64. A value without that mark is plain JSON, as older versions wrote it.
// (Versions before 26 Dec 2026 can't read packed rows. Before going back to one, start once with BACKUP_PLAIN=1 in the settings: the whole copy is then written plainly again.)
const PLAIN = process.env.BACKUP_PLAIN === '1', Z = zlib.constants;
const unpack = v => (v.startsWith('~1') ? zlib.brotliDecompressSync(Buffer.from(v.slice(2), 'base64')).toString() : v);
function pack(s) {
  if (PLAIN || s.length < 160) return s;
  const b = Buffer.from(s), p = '~1' + zlib.brotliCompressSync(b, { params: { [Z.BROTLI_PARAM_QUALITY]: b.length > 50e3 ? 5 : 9, [Z.BROTLI_PARAM_MODE]: Z.BROTLI_MODE_TEXT, [Z.BROTLI_PARAM_SIZE_HINT]: b.length } }).toString('base64');
  return p.length < s.length && unpack(p) === s ? p : s;
}

const LAZYSET = new Set(LAZY);
const PAT = SPLIT.map(s => s.split('/'));
const enc = s => encodeURIComponent(String(s));
const dec = s => decodeURIComponent(s);
const keyOf = p => p.map(enc).join('/');
const isSplit = p => p.length === 0 || (p.length === 1 && LAZYSET.has(p[0])) || PAT.some(q => q.length === p.length && q.every((x, i) => x === '*' || x === p[i]));
const own = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
function h53(s) {   // fast 53-bit hash, to tell whether a row changed
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0, c; i < s.length; i++) { c = s.charCodeAt(i); h1 = Math.imul(h1 ^ c, 2654435761); h2 = Math.imul(h2 ^ c, 1597334677); }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507); h1 ^= Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507); h2 ^= Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return 4294967296 * (2097151 & h2) + (h1 >>> 0);
}
const dayCut = () => new Date(Date.now() - KEEP_DAYS * 864e5).toISOString().slice(0, 10);
const isOldScoreKey = (k, cut) => k.startsWith('scores/') && /^scores\/\d{4}-\d\d-\d\d/.test(k) && k.slice(7, 17) < cut;

// ---------- SQLite: Node's built-in module, or the libsql package that comes with @libsql/client ----------
function openSqlite(file) {
  const emit = process.emitWarning;   // node:sqlite prints an "experimental" warning; it is stable enough for this
  process.emitWarning = (w, ...a) => (/SQLite/i.test(String(w && w.message || w)) ? undefined : emit.call(process, w, ...a));
  let raw, kind;
  try { if (process.env.SQLITE_LIB === 'libsql') throw 0; const { DatabaseSync } = require('node:sqlite'); raw = new DatabaseSync(file); kind = 'node:sqlite'; }
  catch { try { const D = require('libsql'); raw = new D(file); kind = 'libsql'; } catch { return null; } }
  const cache = new Map(), prep = sql => { let s = cache.get(sql); if (!s) cache.set(sql, (s = raw.prepare(sql))); return s; };
  return { kind, exec: sql => raw.exec(sql), get: (sql, ...a) => prep(sql).get(...a), all: (sql, ...a) => prep(sql).all(...a), run: (sql, ...a) => prep(sql).run(...a), close: () => raw.close() };
}

const S = {
  sql: null, engine: 'none', file: '', root: {}, db: null, ready: false,
  hashes: new Map(),     // row key → hash of what is in the file (shared data)
  touched: new Map(),    // row key → path, read or written since the last save
  recent: new Map(),     // row key → {p, t}: re-checked for a while, in case code kept a reference
  subs: new Map(),       // container key → path: rewrite this whole part
  wide: new Map(),       // container key → path: read as a whole (leaderboards…), so check all its entries
  dels: new Set(),       // keys to delete (with everything under them)
  bigAt: new Map(),      // big row key → when it was last checked
  lazy: {},              // per-player collections
  indexes: {},           // col → { fn, map }
  cut: '',               // scores of days before this one are not in memory
  totals: new Map(),     // and of those days only the points: day → player → points
  remote: null, outbox: new Map(), sentAt: new Map(), outSql: [], resync: false, pushing: null, lastPush: 0, handed: 0,
  timer: null, stats: { writes: 0, flushes: 0, lastMs: 0, remoteWrites: 0, remoteBytes: 0, remoteErr: '' },
};
const NONE = { none: true, t: 0 };
const DEL = Symbol('del');

// ---------- proxies that notice which rows the game reads and writes ----------
const PROXY = new WeakMap(), RAW = new WeakMap(), ITER = new Set();
const endIter = () => ITER.clear();
const unwrap = v => (v && typeof v === 'object' && RAW.get(v)) || v;
function touch(p) { const k = keyOf(p); S.touched.set(k, p); }
function markSub(p) { const k = keyOf(p); S.subs.set(k, p); S.recent.set('/' + k, { p, t: Date.now(), sub: true }); }
function markDel(p) { const k = keyOf(p); S.dels.add(k); S.touched.delete(k); S.subs.delete(k); }
function wrap(t, p) {
  let px = PROXY.get(t); if (px) return px;
  px = new Proxy(t, {
    get(o, k, r) {
      if (p.length === 0 && LAZYSET.has(k)) return lazyCol(k).proxy;
      if (typeof k === 'symbol' || !own(o, k) || (k === 'length' && Array.isArray(o))) return Reflect.get(o, k, r);
      const v = o[k];
      if (ITER.has(o)) { if (v && typeof v === 'object' && isSplit(p.concat(k))) return wrap(v, p.concat(k)); return v; }   // whole container noted already
      const q = p.concat(k);
      if (v && typeof v === 'object' && isSplit(q)) return wrap(v, q);
      touch(q); return v;
    },
    set(o, k, v) {
      if (typeof k === 'symbol') { o[k] = v; return true; }
      v = unwrap(v);
      if (Array.isArray(o) && k === 'length') { const n = o.length; o.length = v; for (let i = v; i < n; i++) markDel(p.concat(String(i))); return true; }
      if (p.length === 0 && LAZYSET.has(k)) { lazyReplace(k, v); return true; }
      o[k] = v; const q = p.concat(String(k));
      if (isSplit(q)) markSub(q); else touch(q);
      return true;
    },
    has(o, k) { return (p.length === 0 && LAZYSET.has(k)) || Reflect.has(o, k); },
    ownKeys(o) { if (p.length) { if (!ITER.size) queueMicrotask(endIter); ITER.add(o); S.wide.set(keyOf(p), p); } return Reflect.ownKeys(o); },
    deleteProperty(o, k) { if (typeof k !== 'symbol' && own(o, k)) markDel(p.concat(k)); return delete o[k]; },
    defineProperty(o, k, d) { if (typeof k !== 'symbol' && 'value' in d) { d = { ...d, value: unwrap(d.value) }; Reflect.defineProperty(o, k, d); const q = p.concat(String(k)); if (isSplit(q)) markSub(q); else touch(q); return true; } return Reflect.defineProperty(o, k, d); },
  });
  PROXY.set(t, px); RAW.set(px, t); return px;
}

// ---------- per-player collections: read from the file on first use, dropped from memory when idle ----------
function lazyCol(col) {
  if (S.lazy[col]) return S.lazy[col];
  const pre = enc(col) + '/', end = enc(col) + '0';
  const L = S.lazy[col] = { col, pre, end, cache: new Map(), touched: new Set(), dels: new Set() };
  const entry = id => {
    let e = L.cache.get(id);
    if (e === undefined) {
      const r = S.sql ? S.sql.get('SELECT v FROM docs WHERE k = ?', pre + enc(id)) : null;
      e = r ? { v: JSON.parse(r.v), h: h53(r.v), n: r.v.length, t: 0 } : { ...NONE };
      L.cache.set(id, e);
    }
    e.t = Date.now(); return e;
  };
  L.get = id => { const e = entry(id); if (e.none) return undefined; L.touched.add(id); return e.v; };
  L.set = (id, v) => { v = unwrap(v); L.cache.set(id, { v, h: 0, n: 0, t: Date.now() }); L.dels.delete(id); L.touched.add(id); };
  L.del = id => { L.cache.set(id, { ...NONE, t: Date.now() }); L.touched.delete(id); L.dels.add(id); };
  L.has = id => !entry(id).none;
  L.keys = () => { flush(false, true); return S.sql.all('SELECT k FROM docs WHERE k > ? AND k < ?', pre, end).map(r => dec(r.k.slice(pre.length))); };
  L.proxy = new Proxy({}, {
    get(o, k) { if (typeof k === 'symbol' || k === 'toJSON' || k === 'then' || k === '__proto__') return undefined; return L.get(k); },
    set(o, k, v) { if (typeof k !== 'symbol') L.set(k, v); return true; },
    deleteProperty(o, k) { if (typeof k !== 'symbol') L.del(k); return true; },
    has(o, k) { return typeof k !== 'symbol' && L.has(k); },
    ownKeys() { return L.keys(); },
    getOwnPropertyDescriptor(o, k) { if (typeof k === 'symbol') return undefined; const e = entry(k); return e.none ? undefined : { value: e.v, writable: true, enumerable: true, configurable: true }; },
    defineProperty(o, k, d) { if ('value' in d) L.set(k, d.value); return true; },
  });
  return L;
}
function lazyReplace(col, obj) {   // db.teams = {...}: replace the whole collection
  const L = lazyCol(col); for (const id of L.keys()) L.del(id);
  for (const [id, v] of Object.entries(unwrap(obj) || {})) L.set(id, v);
}

// ---------- turning data into rows ----------
function flatten(v, p, out) {
  if (v && typeof v === 'object' && isSplit(p)) {
    if (p.length) out.push([keyOf(p) + '/', Array.isArray(v) ? '"a"' : '"o"']);
    const ks = Array.isArray(v) ? v.map((_, i) => String(i)) : Object.keys(v);
    for (const k of ks) {
      if (p.length === 0 && LAZYSET.has(k)) { for (const [id, x] of Object.entries(v[k] || {})) { const s = JSON.stringify(x); if (s !== undefined) out.push([enc(k) + '/' + enc(id), s]); } continue; }
      flatten(v[k], p.concat(k), out);
    }
  } else if (v !== undefined) { const s = JSON.stringify(v); if (s !== undefined) out.push([keyOf(p), s]); }
  return out;
}
function resolve(p) { let o = S.root; for (const k of p) { if (o == null || typeof o !== 'object' || !own(o, k)) return undefined; o = o[k]; } return o; }
function setPath(root, segs, v) {
  let o = root;
  for (let i = 0; i < segs.length - 1; i++) { const k = segs[i]; if (o[k] == null || typeof o[k] !== 'object') o[k] = {}; o = o[k]; }
  o[segs[segs.length - 1]] = v;
}
function build(rows, cut) {   // rows: [k, v] in any order → the shared (non per-player) data
  const root = {};
  const conts = rows.filter(([k]) => k.endsWith('/')).sort((a, b) => a[0].split('/').length - b[0].split('/').length);
  for (const [k, v] of conts) { if (cut && isOldScoreKey(k, cut)) continue; const segs = k.slice(0, -1).split('/').map(dec); if (LAZYSET.has(segs[0])) continue; setPath(root, segs, JSON.parse(v) === 'a' ? [] : {}); }
  for (const [k, v] of rows) {
    if (k.endsWith('/') || (cut && isOldScoreKey(k, cut))) continue;
    const segs = k.split('/').map(dec); if (LAZYSET.has(segs[0]) && segs.length > 1) continue;
    setPath(root, segs, JSON.parse(v)); S.hashes.set(k, h53(v));
  }
  return root;
}

// ---------- saving ----------
const UPSERT = 'INSERT INTO docs (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v';
function delRange(k) { S.sql.run('DELETE FROM docs WHERE k = ? OR (k >= ? AND k < ?)', k, k + '/', k + '0'); }
function forgetHashes(k) { S.hashes.delete(k); const a = k + '/'; for (const x of S.hashes.keys()) if (x.startsWith(a)) S.hashes.delete(x); }
function flush(all = false, keep = false) {   // keep: a save in the middle of a request (scan/index/count): write, but leave the change marks so rows the request edits next are still saved
  clearTimeout(S.timer); S.timer = null;
  if (!S.sql) return 0;
  const t0 = Date.now(), W = [], D = [], idx = [], closed = k => isOldScoreKey(k + '/', S.cut);   // closed: a day of scores that has left memory, so nothing may write over it
  const put = (k, s) => { const h = h53(s); if (S.hashes.get(k) === h) return; S.hashes.set(k, h); W.push([k, s]); };
  // shared data: deletions, rewritten parts, touched rows
  for (const k of S.dels) { D.push(k); forgetHashes(k); }
  S.dels.clear();
  for (const [k, p] of S.subs) {
    const v = resolve(p); if (v === undefined || closed(k)) continue;
    const rows = flatten(v, p, []), keep = new Set(rows.map(r => r[0]));
    for (const r of S.sql.all('SELECT k FROM docs WHERE k = ? OR (k >= ? AND k < ?)', k, k + '/', k + '0')) if (!keep.has(r.k)) { D.push(r.k); S.hashes.delete(r.k); }
    for (const [rk, s] of rows) put(rk, s);
  }
  if (!keep) S.subs.clear();
  const now = Date.now();
  for (const [k, p] of S.wide) {
    if (!keep) S.wide.delete(k); S.recent.set('*' + k, { p, t: now, wide: true });
    const c = resolve(p); if (!c || typeof c !== 'object') continue;
    for (const ck of (Array.isArray(c) ? c.map((_, i) => String(i)) : Object.keys(c))) {
      const v = c[ck]; if (v && typeof v === 'object' && isSplit(p.concat(ck))) continue;
      const q = p.concat(ck); S.touched.set(keyOf(q), q);
    }
  }
  for (const [k, p] of S.touched) {
    if (!all && S.bigAt.has(k) && now - S.bigAt.get(k) < BIG_EVERY) continue;   // big row checked recently: later
    if (!keep) S.touched.delete(k); if (!S.recent.has('*' + keyOf(p.slice(0, -1)))) S.recent.set(k, { p, t: now });
    if (closed(k)) continue;
    const v = resolve(p);
    if (v === undefined) { if (S.hashes.has(k)) { D.push(k); S.hashes.delete(k); } continue; }
    if (v && typeof v === 'object' && isSplit(p)) continue;   // a container: its rows are handled on their own
    const s = JSON.stringify(v); if (s === undefined) continue;
    if (s.length > BIG) S.bigAt.set(k, now); else S.bigAt.delete(k);
    put(k, s);
  }
  // per-player data
  for (const L of Object.values(S.lazy)) {
    for (const id of L.dels) { D.push(L.pre + enc(id)); if (S.indexes[L.col]) { S.indexes[L.col].map.delete(id); idx.push([L.col, id, null]); } }
    L.dels.clear();
    for (const id of L.touched) {
      const e = L.cache.get(id); if (!e || e.none) continue;
      const s = JSON.stringify(e.v); if (s === undefined) continue;
      const h = h53(s); if (h === e.h) continue;
      e.h = h; e.n = s.length; W.push([L.pre + enc(id), s]);
      const I = S.indexes[L.col]; if (I) { const sm = JSON.stringify(I.fn(e.v) ?? null); I.map.set(id, JSON.parse(sm)); idx.push([L.col, id, sm]); }
    }
    if (!keep) L.touched.clear();
  }
  if (!W.length && !D.length) return 0;
  S.sql.exec('BEGIN');
  try {
    for (const k of D) delRange(k);
    for (const [k, s] of W) S.sql.run(UPSERT, k, s);
    for (const [c, id, sm] of idx) sm == null ? S.sql.run('DELETE FROM idx WHERE c = ? AND id = ?', c, id) : S.sql.run('INSERT INTO idx (c, id, v) VALUES (?, ?, ?) ON CONFLICT(c, id) DO UPDATE SET v = excluded.v', c, id, sm);
    S.sql.exec('COMMIT');
  } catch (e) { try { S.sql.exec('ROLLBACK'); } catch {} console.error('Save failed:', e.message); S.hashes.clear(); for (const L of Object.values(S.lazy)) for (const e of L.cache.values()) e.h = 0; throw e; }
  if (S.remote) {   // outbox: row → { s: value, a: waiting since, z: last change, w: how it waits }
    if (D.length) { const gone = new Set(D); for (const k of S.outbox.keys()) for (let i = k.indexOf('/'); i > 0; i = k.indexOf('/', i + 1)) if (gone.has(k.slice(0, i))) { S.outbox.delete(k); break; } }   // rows under something that was deleted now
    for (const k of D) S.outbox.set(k, { s: DEL, w: 0 });
    const t = Date.now(); for (const [k, s] of W) { const o = S.outbox.get(k); if (o && o.s !== DEL) { o.s = s; o.z = t; } else S.outbox.set(k, { s, a: t, z: t, w: waitOf(k) }); }
    if (S.outbox.size > 50000) { S.outbox.clear(); S.resync = true; }
  }
  S.stats.writes += W.length + D.length; S.stats.flushes++; S.stats.lastMs = Date.now() - t0;
  return W.length + D.length;
}
function save() { if (!S.timer && S.sql) S.timer = setTimeout(() => { try { flush(); } catch {} }, 800); }

// Every 30 s: look again at rows touched in the last minutes (code may have kept a reference), drop idle players from memory
function sweep() {
  const now = Date.now();
  for (const [k, r] of S.recent) {
    if (now - r.t > 10 * 60e3) { S.recent.delete(k); continue; }
    if (r.sub) S.subs.set(k.slice(1), r.p); else if (r.wide) S.wide.set(k.slice(1), r.p); else if (!S.touched.has(k)) S.touched.set(k, r.p);
  }
  for (const L of Object.values(S.lazy)) for (const [id, e] of L.cache) if (!e.none && now - e.t < 5 * 60e3) L.touched.add(id);
  try { flush(); } catch {}
  for (const L of Object.values(S.lazy)) {
    if (L.cache.size <= CACHE_MAX) { for (const [id, e] of L.cache) if (e.none && now - e.t > 60e3) L.cache.delete(id); continue; }
    const old = [...L.cache].filter(([, e]) => now - e.t > (e.none ? 60e3 : 5.5 * 60e3)).sort((a, b) => a[1].t - b[1].t);
    for (const [id] of old.slice(0, L.cache.size - Math.floor(CACHE_MAX * 0.8))) L.cache.delete(id);
  }
  const cut = S.cut = dayCut(), sc = S.root.scores;   // older days of scores leave memory, only the points stay
  if (sc) for (const d of Object.keys(sc)) if (d < cut) { const t = new Map(); for (const id in sc[d]) t.set(id, sc[d][id].total || 0); S.totals.set(d, t); delete sc[d]; const p = 'scores/' + enc(d); forgetHashes(p); }
}

// ---------- live backup to Turso ----------
const handing = () => Date.now() - S.handed < 5 * 60e3;   // a new version has just taken over: what still changes here is sent at once
const due = (k, o, now) => !o.w || (o.w < 0 ? handing() || now - o.z >= QUIET || now - o.a >= LONGEST : now - (S.sentAt.get(k) || 0) > o.w);
async function pushRemote(all = false) {   // all: the rows that can wait too (the server is about to stop)
  if (!S.remote) return; if (S.pushing) { if (!all) return S.pushing; await S.pushing; }
  S.pushing = (async () => {
    await null;   // let S.pushing be set before this can finish
    try {
      if (S.resync) { await fullUpload(); S.resync = false; }
      while (S.outbox.size || S.outSql.length) {
        const now = Date.now(), dels = [], puts = []; for (const [k, o] of S.outbox) if (o.s === DEL) dels.push([k, o, DEL]); else if (puts.length < 300 && (all ? o.w <= 0 || !handing() : due(k, o, now))) puts.push([k, o, o.s]);
        const part = dels.length > 300 ? dels.slice(0, 300) : [...dels, ...puts];   // deletions always go first
        if (!all && !S.outSql.length && !handing() && part.length < 100 && now - S.lastPush < TOGETHER && part.every(x => x[1].w)) break;   // only rows that can wait: together with others a little later, because every request costs about 1 KB by itself
        const sqls = S.outSql.splice(0, 50); if (!part.length && !sqls.length) break;
        const stmts = [...sqls], rows = []; for (const [k, , s] of part) if (s === DEL) stmts.push({ sql: 'DELETE FROM docs WHERE k = ? OR (k >= ? AND k < ?)', args: [k, k + '/', k + '0'] }); else rows.push(k, pack(s));
        for (let i = 0; i < rows.length; i += 120) { const a = rows.slice(i, i + 120); stmts.push({ sql: `INSERT INTO docs (k, v) VALUES ${Array(a.length / 2).fill('(?, ?)').join(', ')} ON CONFLICT(k) DO UPDATE SET v = excluded.v`, args: a }); }
        try { await S.remote.batch(stmts, 'write'); }
        catch (e) { S.outSql.unshift(...sqls); throw e; }
        for (const [k, o, s] of part) { if (S.outbox.get(k) === o) { if (o.s === s) S.outbox.delete(k); else o.a = o.z; } if (o.w > 0) S.sentAt.set(k, now); }   // changed again meanwhile: it waits for the next time
        S.lastPush = now; S.stats.remoteBytes += 700 + stmts.reduce((n, q) => n + 250 + (q.args || []).reduce((m, x) => m + x.length * 1.06 + 27, 0), 0); S.stats.remoteWrites += part.length + sqls.length; S.stats.remoteErr = '';
      }
    } catch (e) { S.stats.remoteErr = e.message; console.error('Backup to Turso failed (will retry):', e.message); }
    finally { S.pushing = null; }
  })();
  return S.pushing;
}
async function fullUpload() {   // copy the whole local file to Turso (first time, or after Turso was unreachable for long)
  console.log('Copying the whole database to Turso…'); S.outbox.clear();
  await S.remote.batch(['DROP TABLE IF EXISTS docs_new', 'CREATE TABLE docs_new (k TEXT PRIMARY KEY, v TEXT NOT NULL)'], 'write');
  let last = '', n = 0;
  for (;;) {
    const rows = S.sql.all('SELECT k, v FROM docs WHERE k > ? ORDER BY k LIMIT 400', last); if (!rows.length) break;
    const packed = rows.map(r => [r.k, pack(r.v)]); S.stats.remoteBytes += packed.reduce((n, [k, v]) => n + 300 + k.length + v.length * 1.06, 700);
    await S.remote.batch(packed.map(args => ({ sql: 'INSERT INTO docs_new (k, v) VALUES (?, ?)', args })), 'write');
    last = rows[rows.length - 1].k; n += rows.length;
  }
  await S.remote.batch(['DROP TABLE IF EXISTS docs', 'ALTER TABLE docs_new RENAME TO docs'], 'write');
  console.log(`Copied ${n} rows to Turso.`);
}

// ---------- opening ----------
function openLocal() {
  const dir = process.env.DATA_DIR || path.join(__dirname, 'data');
  fs.mkdirSync(dir, { recursive: true });
  S.file = path.join(dir, 'golazo.db');
  S.sql = openSqlite(S.file);
  if (!S.sql) return false;
  S.engine = S.sql.kind;
  S.sql.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA busy_timeout = 3000;');
  S.sql.exec('CREATE TABLE IF NOT EXISTS docs (k TEXT PRIMARY KEY, v TEXT NOT NULL) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS idx (c TEXT NOT NULL, id TEXT NOT NULL, v TEXT NOT NULL, PRIMARY KEY (c, id)) WITHOUT ROWID; CREATE TABLE IF NOT EXISTS meta (k TEXT PRIMARY KEY, v TEXT)');
  return true;
}
const localEmpty = () => !S.sql.get('SELECT k FROM docs LIMIT 1');
function importObject(obj, from) {   // a whole old-style database (data.json or the old Turso copy) → rows
  const rows = flatten(obj, [], []);
  S.sql.exec('BEGIN'); for (const [k, s] of rows) S.sql.run(UPSERT, k, s); S.sql.exec('COMMIT');
  S.sql.run('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', 'imported', `${from} ${new Date().toISOString()}`);
  console.log(`Moved ${rows.length} rows from ${from} into the database.`);
}
function loadShared() {
  const cut = S.cut = dayCut(), rows = [];
  const skip = LAZY.map(c => `NOT (k > '${enc(c)}/' AND k < '${enc(c)}0')`).join(' AND ');
  for (const r of S.sql.all(`SELECT k, v FROM docs WHERE (k NOT LIKE 'scores/_%' OR k >= ?) AND ${skip}`, 'scores/' + cut)) rows.push([r.k, r.v]);
  S.root = build(rows, cut);
  S.db = wrap(S.root, []);
  for (const [k] of rows) {   // saved as one row by an older version: from now on each part has a row of its own
    if (k.endsWith('/')) continue; const p = k.split('/').map(dec); if (LAZYSET.has(p[0]) || !isSplit(p)) continue;
    forgetHashes(k); S.subs.set(k, p); save();
  }
  S.ready = true;
}
function finishOpen() {
  loadShared();
  setInterval(sweep, 30e3).unref();
  if (S.remote) setInterval(() => pushRemote(), remoteEvery()).unref();
  const bye = sig => { try { flush(true); } catch (e) { console.error(e.message); } Promise.race([S.remote ? pushRemote(true) : null, new Promise(r => setTimeout(r, 20e3))]).finally(() => process.exit(sig === 'SIGINT' ? 130 : 0)); };
  process.once('SIGTERM', () => bye('SIGTERM')); process.once('SIGINT', () => bye('SIGINT'));
  console.log(`Database: ${S.file} (${S.engine})${S.remote ? `, live backup to Turso every ${remoteEvery() / 1000} s` : ''}`);
  return S.db;
}
function legacyJson() { const f = path.join(__dirname, 'data.json'); return fs.existsSync(f) ? JSON.parse(fs.readFileSync(f, 'utf8')) : null; }

// Without Turso: everything is local and can open straight away
function openSync() {
  if (S.ready) return S.db;
  if (process.env.TURSO_URL) throw new Error('With TURSO_URL set, start the game with npm start (start.js)');
  if (!openLocal()) return openJsonOnly();
  if (localEmpty()) { const old = legacyJson(); if (old) importObject(old, 'data.json'); }
  return finishOpen();
}
// With Turso: restore from it if this disk is empty, then keep it updated
// While starting, one missed answer from Turso must not stop the whole game: up to 6 tries over about half a minute.
async function patient(q) {
  for (let k = 0; ; k++) {
    try { return await S.remote.execute(q); } catch (e) {
      if (k >= 5 || /UNAUTHORIZED|401|403|SQL_PARSE|SQLITE_ERROR/i.test(`${e.code || ''} ${e.message}`)) throw e;   // a wrong key or a real mistake: waiting would not help
      console.log(`Turso did not answer (${String(e.message).slice(0, 80)}), trying again…`); await new Promise(r => setTimeout(r, Math.min(10e3, 1000 * 2 ** k)));
    }
  }
}
async function open() {
  if (S.ready) return S.db;
  const url = process.env.TURSO_URL;
  if (!url) return openSync();
  if (!openLocal()) throw new Error('No SQLite available: use Node 22.13 or newer');
  const lib = /^file:/.test(url) ? '@libsql/client' : '@libsql/client/web';
  S.remote = require(lib).createClient({ url, authToken: process.env.TURSO_TOKEN });
  await patient('CREATE TABLE IF NOT EXISTS docs (k TEXT PRIMARY KEY, v TEXT NOT NULL)');
  const remoteRows = Number((await patient('SELECT COUNT(*) AS n FROM docs')).rows[0].n);
  if (localEmpty()) {
    if (remoteRows) {
      console.log(`Restoring ${remoteRows} rows from Turso…`);
      let last = '';
      for (;;) {
        const r = await patient({ sql: 'SELECT k, v FROM docs WHERE k > ? ORDER BY k LIMIT 2000', args: [last] });
        if (!r.rows.length) break;
        S.sql.exec('BEGIN'); for (const x of r.rows) S.sql.run(UPSERT, String(x.k), unpack(String(x.v))); S.sql.exec('COMMIT');
        last = String(r.rows[r.rows.length - 1].k);
      }
    } else {
      // the old version kept everything as one value in a table called kv
      let old = null;
      try { const r = await S.remote.execute({ sql: 'SELECT v FROM kv WHERE k = ?', args: ['db'] }); if (r.rows.length) old = JSON.parse(String(r.rows[0].v)); } catch {}
      if (old) importObject(old, 'the old Turso copy'); else { const j = legacyJson(); if (j) importObject(j, 'data.json'); }
      if (!localEmpty()) S.resync = true;
    }
  } else if (!remoteRows) S.resync = true;
  if (PLAIN && remoteRows && (await patient("SELECT k FROM docs WHERE v LIKE '~1%' LIMIT 1")).rows.length) S.resync = true;
  finishOpen();
  if (S.resync) await pushRemote();
  return S.db;
}

// Fallback when no SQLite is available (old Node without libsql): the old single-file way, saved in the background
function openJsonOnly() {
  const f = path.join(__dirname, 'data.json');
  S.root = legacyJson() || {}; S.db = S.root; S.engine = 'json'; S.ready = true; S.file = f;
  let t = null; const write = () => { t = null; fs.writeFile(f + '.tmp', JSON.stringify(S.root), e => { if (!e) fs.rename(f + '.tmp', f, () => {}); }); };
  module.exports.save = () => { if (!t) t = setTimeout(write, 1000); };
  const bye = () => { try { fs.writeFileSync(f, JSON.stringify(S.root)); } catch {} process.exit(0); };
  process.once('SIGTERM', bye); process.once('SIGINT', bye);
  console.log('Database: data.json (no SQLite found; update Node to 22.13 or newer for the faster database)');
  return S.db;
}

// ---------- helpers for code that needs every player ----------
function scan(col, fn, noFlush) {   // read every record of a per-player collection without keeping them in memory
  if (!S.sql) { for (const [id, v] of Object.entries(S.root[col] || {})) fn(id, v); return; }
  if (!noFlush) flush(false, true); const L = lazyCol(col);
  let last = L.pre;
  for (;;) {
    const rows = S.sql.all('SELECT k, v FROM docs WHERE k > ? AND k < ? ORDER BY k LIMIT 2000', last, L.end); if (!rows.length) break;
    for (const r of rows) { const id = dec(r.k.slice(L.pre.length)), e = L.cache.get(id); fn(id, e && !e.none ? e.v : JSON.parse(r.v)); }
    last = rows[rows.length - 1].k;
  }
}
async function scanSlow(col, fn, page = 1000) {   // the same, but players' requests get their turn between two pages
  if (!S.sql) { for (const [id, v] of Object.entries(S.root[col] || {})) fn(id, v); return; }
  flush(false, true); const L = lazyCol(col); let last = L.pre;
  for (;;) {
    const rows = S.sql.all('SELECT k, v FROM docs WHERE k > ? AND k < ? ORDER BY k LIMIT ?', last, L.end, page); if (!rows.length) break;
    for (const r of rows) { const id = dec(r.k.slice(L.pre.length)), e = L.cache.get(id); if (e?.none) continue; fn(id, e ? e.v : JSON.parse(r.v)); }
    last = rows[rows.length - 1].k; await new Promise(r => setTimeout(r, 5));
  }
}
// Points of every player on one day: fn(id, points). Only for reading
function eachTotal(day, fn) {
  const o = S.root.scores?.[day]; if (o) { for (const id in o) fn(id, o[id].total || 0); return; }
  let t = S.totals.get(day);
  if (!t && S.sql && day < S.cut) {
    const a = 'scores/' + enc(day) + '/'; t = new Map();
    for (const r of S.sql.all("SELECT substr(k, ?) AS id, json_extract(v, '$.total') AS n FROM docs WHERE k > ? AND k < ?", a.length + 1, a, a.slice(0, -1) + '0')) t.set(dec(r.id), r.n || 0);
    S.totals.set(day, t); const old = new Date(Date.now() - 16 * 864e5).toISOString().slice(0, 10); for (const d of S.totals.keys()) if (d < old) S.totals.delete(d);
  }
  if (t) for (const [id, n] of t) fn(id, n);
}
// One player's whole day, also an old one. Only for reading
function score(day, id) {
  const o = S.root.scores?.[day]; if (o || !S.sql || day >= S.cut) return o?.[id];
  const r = S.sql.get('SELECT v FROM docs WHERE k = ?', 'scores/' + enc(day) + '/' + enc(id)); return r ? JSON.parse(r.v) : undefined;
}
function count(col) { if (!S.sql) return Object.keys(S.root[col] || {}).length; flush(false, true); const L = lazyCol(col); return S.sql.get('SELECT COUNT(*) AS n FROM docs WHERE k > ? AND k < ?', L.pre, L.end).n; }
function index(col, fn, version = '') {   // a small summary of every record (e.g. club ratings), kept in memory for searching
  const I = S.indexes[col] = { fn, map: new Map() };
  if (!S.sql) { for (const [id, v] of Object.entries(S.root[col] || {})) I.map.set(id, fn(v) ?? null); return I.map; }
  flush(false, true); const fp = version + ':' + h53(String(fn)), have = S.sql.get("SELECT v FROM meta WHERE k = 'idx:' || ?", col);
  if (have && have.v === fp && S.sql.get('SELECT COUNT(*) AS n FROM idx WHERE c = ?', col).n === count(col)) {
    for (const r of S.sql.all('SELECT id, v FROM idx WHERE c = ?', col)) I.map.set(r.id, JSON.parse(r.v));
  } else {   // build it once by reading every record
    S.sql.exec('BEGIN'); S.sql.run('DELETE FROM idx WHERE c = ?', col);
    scan(col, (id, v) => { const sm = JSON.stringify(fn(v) ?? null); I.map.set(id, JSON.parse(sm)); S.sql.run('INSERT INTO idx (c, id, v) VALUES (?, ?, ?)', col, id, sm); }, true);
    S.sql.run('INSERT OR REPLACE INTO meta (k, v) VALUES (?, ?)', 'idx:' + col, fp); S.sql.exec('COMMIT');
  }
  return I.map;
}
function purgeUser(uid) {   // /deleteme: also remove old score days that are not in memory
  for (const t of S.totals.values()) t.delete(String(uid));
  if (!S.sql) return;
  const pat = '%/' + enc(uid).replace(/[\\%_]/g, c => '\\' + c), sql = "DELETE FROM docs WHERE k LIKE 'scores/%' AND k LIKE ? ESCAPE '\\'";
  S.sql.run(sql, pat); if (S.remote) S.outSql.push({ sql, args: [pat] });
}
function stats() {
  const mem = process.memoryUsage(), cached = {};
  for (const [c, L] of Object.entries(S.lazy)) cached[c] = L.cache.size;
  return { engine: S.engine, file: S.file, rows: S.sql ? S.sql.get('SELECT COUNT(*) AS n FROM docs').n : null, sizeMB: S.file && fs.existsSync(S.file) ? +(fs.statSync(S.file).size / 1e6).toFixed(1) : null,
    memoryMB: Math.round(mem.rss / 1e6), heapMB: Math.round(mem.heapUsed / 1e6), cached, writes: S.stats.writes, lastSaveMs: S.stats.lastMs,
    backup: S.remote ? { waiting: [...S.outbox].filter(([k, o]) => due(k, o, Date.now())).length, sent: S.stats.remoteWrites, error: S.stats.remoteErr || null } : null };
}

// Test helper: save what was noticed, then compare everything in memory with the file. Any difference = a change that was missed.
function verify() {
  if (!S.sql) return { ok: true, engine: S.engine };
  flush(true);
  const bad = [], cut = S.cut, dbRows = new Map();
  for (const r of S.sql.all('SELECT k, v FROM docs')) dbRows.set(r.k, r.v);
  const mem = flatten(S.root, [], []), seen = new Set();
  for (const [k, s] of mem) { seen.add(k); if (dbRows.get(k) !== s) bad.push({ k, mem: s.slice(0, 160), db: (dbRows.get(k) || "(missing)").slice(0, 160) }); }
  for (const k of dbRows.keys()) { const top = dec(k.split('/')[0]); if (seen.has(k) || (LAZYSET.has(top) && k.includes('/')) || isOldScoreKey(k, cut)) continue; bad.push({ k, mem: '(missing)', db: dbRows.get(k).slice(0, 160) }); }
  for (const L of Object.values(S.lazy)) for (const [id, e] of L.cache) { const k = L.pre + enc(id); if (e.none) { if (dbRows.has(k) && !L.dels.has(id)) bad.push({ k, mem: '(deleted)', db: dbRows.get(k).slice(0, 80) }); continue; } const s = JSON.stringify(e.v); if (dbRows.get(k) !== s) bad.push({ k, mem: String(s).slice(0, 160), db: (dbRows.get(k) || '(missing)').slice(0, 160) }); }
  return { ok: !bad.length, rows: dbRows.size, bad: bad.slice(0, 20), nbad: bad.length };
}

// A new version starts while the old one still runs. It asks the old one (POST /handover in server.js) to send everything first, so nothing is missing in the copy it reads.
// Until it stops, the old one then sends every change at once, so it can't put something old over what the new one has saved.
const handKey = () => crypto.createHash('sha256').update('handover:' + (process.env.BOT_TOKEN || '')).digest('hex');
let handTimer = null;
async function handOver() {
  flush(true); await pushRemote(true); S.handed = Date.now();
  handTimer ||= setInterval(() => { if (!handing()) { clearInterval(handTimer); handTimer = null; } else pushRemote(); }, 2000).unref();
}

module.exports = {
  verify, handKey, handOver, sent: () => S.stats.remoteBytes,   // sent: about how many bytes have gone to Turso since the start
  open, openSync, save, flush: () => flush(true), eachTotal, score, scan, scanSlow, count, index, purgeUser, stats, pushRemote,
  get db() { return S.db; }, get ready() { return S.ready; },
  // Only for reading (tables, rankings): the shared data as it is, without noting every row as maybe changed. Never write to what this returns.
  peek: (...p) => resolve(p),
  _S: S, _flatten: flatten,
};
