// The game's files and how they travel, so that one player uses as little of this server's traffic as possible.
//  - A player gets a small page from here. Its code, styles, texts, pictures and 3D files come from a free file host (Cloudflare, FILES_URL
//    in the settings), which has no traffic limit. The host's copy must be exactly the same as ours (public/files.json). If it isn't,
//    or the host doesn't answer, or it is blocked on a phone, players get the same files from here. After a Sync the host has the new version some
//    minutes before us, so public/ always has the last version's code too: in app/ and app/b/ by turns (dir in app/build.json).
//  - Everything we send ourselves is compressed, and phones keep what can't change.
// public/app/ is made from public/index.html by tools/build.js. When index.html was changed without a new build, the server notices and sends index.html itself.
const crypto = require('crypto'), zlib = require('zlib'), fs = require('fs'), path = require('path');
const C = zlib.constants, YEAR = 'public, max-age=31536000, immutable', CHECK = 'public, no-cache';
const pick = req => { const a = String(req.headers['accept-encoding'] || ''); return /\bbr\b/.test(a) ? 'br' : /\bgzip\b/.test(a) ? 'gzip' : ''; };
const br = (b, q) => zlib.brotliCompressSync(b, { params: { [C.BROTLI_PARAM_QUALITY]: q, [C.BROTLI_PARAM_SIZE_HINT]: b.length } });
const NOT = /^(index|terms|privacy)\.html$|^app\/(page\.html|build\.json)$|^files\.json$|^(art|card)\.js$|^_|(^|\/)\./;   // files of public/ that the file host doesn't need
const sha = (b, enc = 'hex') => crypto.createHash('sha1').update(b).digest(enc);

// Every answer of the game (res.json): 2 to 6 times smaller. Short ones go as they are. When the phone already has exactly this answer
// (X-Have: its check sum, see api() in index.html), the server only says so with an empty answer. The time (now) doesn't count as a change.
const sum = (s, a = 0xdeadbeef, b = 0x41c6ce57) => { for (let i = 0, c; i < s.length; i++) { c = s.charCodeAt(i); a = Math.imul(a ^ c, 2654435761); b = Math.imul(b ^ c, 1597334677); } a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909); b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909); return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36); };
function answers(app) {
  app.disable('x-powered-by'); app.set('etag', false);
  app.use((req, res, next) => {
    res.sendDate = false; res.removeHeader('Connection');   // lines that nobody reads
    res.json = body => {
      const s = JSON.stringify(body) ?? 'null', have = req.headers['x-have'], timed = typeof body?.now === 'number';
      if (have && res.statusCode === 200 && have === sum(timed ? JSON.stringify({ ...body, now: 0 }) : s)) { res.statusCode = 204; res.removeHeader('Cache-Control'); if (timed) res.setHeader('X-Now', body.now); res.end(); return res; }
      let b = Buffer.from(s); const how = b.length > 500 ? pick(req) : '';
      if (!res.getHeader('Content-Type')) res.setHeader('Content-Type', 'application/json');
      if (how) { b = how === 'br' ? br(b, b.length > 20000 ? 4 : 5) : zlib.gzipSync(b, { level: 6 }); res.setHeader('Content-Encoding', how); if (req.method === 'GET') res.setHeader('Vary', 'Accept-Encoding'); }
      res.setHeader('Content-Length', b.length); res.end(b); return res;
    };
    next();
  });
}

function files({ app, DEV }) {
  const PUB = path.join(__dirname, 'public'), read = f => fs.readFileSync(path.join(__dirname, f));
  const pack = (raw, tag) => ({ tag: tag || sha(raw, 'base64url').slice(0, 16), raw, get br() { return (this._b ||= br(raw, 9)); }, get gzip() { return (this._g ||= zlib.gzipSync(raw, { level: 9 })); } });
  function send(req, res, z, type, cache) {
    const how = pick(req), etag = `"${z.tag}${how ? '-' + how : ''}"`;
    res.setHeader('Content-Type', type); res.setHeader('Cache-Control', cache); res.setHeader('ETag', etag); res.setHeader('Vary', 'Accept-Encoding');
    if (String(req.headers['if-none-match'] || '').split(/\s*,\s*/).includes(etag)) return res.status(304).end();
    const b = how ? z[how] : z.raw; if (how) res.setHeader('Content-Encoding', how);
    res.setHeader('Content-Length', b.length); res.end(req.method === 'HEAD' ? undefined : b);
  }
  // Lists that are the same for everybody: made once, kept compressed, and kept by the phone. make() gives the list; version() changes when the list does.
  function list(url, version, make, cache) {
    let z = null, v = null;
    app.get(url, (req, res) => { const now = version(); if (!z || v !== now) { v = now; z = pack(Buffer.from(JSON.stringify(make()))); } send(req, res, z, 'application/json; charset=utf-8', typeof cache === 'function' ? cache(req) : cache); });
  }

  // ---------- the built page ----------
  let page = null;
  try {
    const j = JSON.parse(read('public/app/build.json')); for (const [f, h] of Object.entries(j.src)) if (sha(read(f)) !== h) throw new Error(`${f} was changed after the last build (tools/build.js)`);
    const html = read('public/app/page.html').toString(); const made = {}, dir = j.dir || 'app';
    page = { dir, get: (code, pics) => (made[code + '|' + pics] ||= pack(Buffer.from(html.replaceAll('__CDN__', code).replaceAll('__PICS__', pics)))) };
  } catch (e) { console.log(`The page comes from index.html: ${e.code === 'ENOENT' ? 'no build yet' : e.message}`); }

  // ---------- the file host ----------
  const env = (process.env.FILES_URL || '').trim().replace(/\/+$/, '');
  const CDN = { url: /^https:\/\/[a-z0-9.-]+$/i.test(env) || (DEV && env) ? env : '', on: false, pics: false, all: false, why: '', whyAll: '', first: true, since: Date.now() };   // on: the 3D files are right there · pics: everything but the game's code is · all: everything is
  let ours = null, right = '';   // right: the host's list when everything was right there. The same list again needs no more questions
  const walk = (d, p = '') => fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name), p + e.name + '/') : NOT.test(p + e.name) ? [] : [p + e.name]));
  const mine = () => (ours ||= Object.fromEntries(walk(PUB).sort().map(f => [f, sha(fs.readFileSync(path.join(PUB, f)))])));
  async function check() {
    const on = CDN.on, all = CDN.all, soon = ms => AbortSignal.timeout(ms); let why = '', whyAll = '', whyPics = '';
    try {
      const r = await fetch(CDN.url + '/files.json', { cache: 'no-store', signal: soon(8000) }), text = r.ok ? await r.text() : '', M = mine();
      if (!text) why = whyAll = whyPics = 'answer ' + r.status;
      else if (text !== right) {
        const their = JSON.parse(text);
        const wrong = Object.keys(M).filter(f => their[f] !== M[f] && (!f.startsWith('app/') || path.posix.dirname(f) === page?.dir) && !(f.startsWith('3d/p/') && their[f.slice(5)] === M[f]));   // (the first version of the host only had the 3D files, by their short names)
        if (wrong.some(f => f.startsWith('3d/p/') && f !== '3d/p/opts.webp')) why = 'its files are not the same as here: upload the new ones';
        if (wrong.some(f => !f.startsWith('app/'))) whyPics = 'different';
        if (wrong.length) whyAll = `${wrong.length} of ${Object.keys(M).length} files are missing or old there, for example ${wrong[0]}`;
        else { const g = await fetch(`${CDN.url}/${page?.dir || 'app'}/app.js`, { method: 'HEAD', signal: soon(8000) }); if (!g.ok) whyAll = 'app.js: ' + g.status; else if (g.headers.get('access-control-allow-origin') !== '*') whyAll = 'the _headers file is missing there'; }
        if (!why) { const g = await fetch(CDN.url + '/3d/p/players.glb', { method: 'HEAD', signal: soon(8000) }); if (!g.ok) why = 'players.glb: ' + g.status; else if (g.headers.get('access-control-allow-origin') !== '*') whyPics = 'no _headers'; }
        right = why || whyAll ? '' : text;
      }
    } catch (e) { why = whyAll = whyPics = e.name === 'TimeoutError' ? 'no answer' : e.cause?.code || e.message; }
    if (!page) whyAll = 'the page was not built';
    CDN.why = why; CDN.whyAll = whyAll; CDN.on = !why; CDN.pics = !why && !whyPics; CDN.all = !whyAll; if (CDN.all !== all || CDN.first) CDN.since = Date.now();
    if (CDN.on !== on || CDN.first) console.log(CDN.on ? `3D files come from ${CDN.url}` : `3D files come from this server (${CDN.url}: ${why})`);
    if (CDN.all !== all || CDN.first) console.log(CDN.all ? `The game's files come from ${CDN.url}` : `The game's files come from this server (${whyAll})`);
    CDN.first = false;
  }
  if (CDN.url) {   // looked at often right after a new version, because both places get it at about the same time
    const t0 = Date.now(), go = () => check().finally(() => setTimeout(go, !CDN.all && Date.now() - t0 < 15 * 60e3 ? 20e3 : 5 * 60e3).unref()); go();
  } else if (env) console.log('FILES_URL must look like https://name.workers.dev');

  app.get('/3d/p/:f', (req, res, next) => {
    if (!CDN.on || req.query.own || req.params.f === 'opts.webp' || !Object.hasOwn(mine(), '3d/p/' + req.params.f)) return next();
    res.setHeader('Cache-Control', 'public, max-age=3600'); res.redirect(302, `${CDN.url}/3d/p/${req.params.f}?v=${encodeURIComponent(String(req.query.v || 1))}`);
  });

  // ---------- our own files ----------
  const TEXT = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml', '.txt': 'text/plain; charset=utf-8' }, KEPT = new Map();
  const keep = (rel, v) => (/^\/(vendor|3d)\//.test(rel) || (v && /^\/(app|art|faces|golo|stickers|fonts)\//.test(rel)) ? YEAR : /^\/(art|faces|golo|stickers|fonts)\//.test(rel) ? 'public, max-age=86400' : CHECK);
  app.use((req, res, next) => {
    if ((req.method !== 'GET' && req.method !== 'HEAD') || /^\/(api|tg)\//.test(req.path)) return next();
    let rel; try { rel = decodeURIComponent(req.path); } catch { return next(); }
    if (rel.endsWith('/')) rel += 'index.html';
    if (rel === '/index.html' && page && !(DEV && req.query.src)) return send(req, res, page.get(CDN.all ? CDN.url : '', CDN.all || CDN.pics ? CDN.url : ''), TEXT['.html'], CHECK);
    const cache = keep(rel, req.query.v), type = TEXT[path.extname(rel)]; res.setHeader('Cache-Control', cache); if (!type) return next();   // pictures and 3D models: sent by express.static as they are
    const file = path.join(PUB, rel); if (!file.startsWith(PUB + path.sep)) return next();
    let st; try { st = fs.statSync(file); } catch { return next(); } if (!st.isFile()) return next();
    let z = KEPT.get(file); if (!z || z.mtime !== st.mtimeMs) KEPT.set(file, z = Object.assign(pack(fs.readFileSync(file)), { mtime: st.mtimeMs }));
    send(req, res, z, type, cache);
  });

  // for /status and the admin's warnings (watch.js)
  const state = () => (!CDN.url || CDN.first ? [] : [
    { key: 'cdn', bad: !CDN.on, text: `The 3D files don't come from Cloudflare now (${CDN.why}). Players get them from Render, which uses up its traffic.`, fine: 'The 3D files come from Cloudflare again.', line: `Game files: ${CDN.all ? 'Cloudflare' : CDN.on ? `code from Render, ${CDN.pics ? 'pictures and ' : ''}3D from Cloudflare` : 'Render'}` },
    ...(page ? [{ key: 'cdnall', every: 72 * 3600e3, bad: !CDN.all && CDN.on && Date.now() - CDN.since > 20 * 60e3, text: `Players get the game's code from Render, not from Cloudflare (${CDN.whyAll}). Everything works, but it uses much more of Render's traffic. Look at Cloudflare > Workers & Pages > your Worker > Deployments: did the last one work?`, fine: 'The game\'s code comes from Cloudflare now.' }] : [])]);
  return { CDN, state, list, built: () => !!page, check };
}
module.exports = { answers, files, NOT };
