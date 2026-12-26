// Makes public/app/ from public/index.html: a tiny page, and the game itself (what is on the page and its code), styles and texts as separate files that phones keep.
//   npm i --no-save terser esbuild acorn && node tools/build.js
// index.html stays the source. When it (or art.js, or a list of players) is changed without a new build, the server notices and sends index.html itself.
const fs = require('fs'), path = require('path'), crypto = require('crypto'), vm = require('vm'), { execFileSync } = require('child_process');
const { minify } = require('terser'), esbuild = require('esbuild'), acorn = require('acorn');
const ROOT = path.join(__dirname, '..'), read = f => fs.readFileSync(path.join(ROOT, f), 'utf8'), sha = (s, a = 'sha1', e = 'hex') => crypto.createHash(a).update(s).digest(e);
const SRC = ['public/index.html', 'public/art.js', 'public/card.js', 'tools/shell.js', 'players.json', 'gridplayers.json', 'careers.json', 'whoami.json', 'names.js', 'gridpool.js'], LANGS = ['en', 'ru', 'uz'];
const TERSER = { ecma: 2020, compress: { ecma: 2020, passes: 2 }, mangle: true, format: { ecma: 2020, comments: false } };   // names outside functions stay as they are
// After a Sync, Cloudflare has the new version some minutes before Render. So public/ always has the last synced version too: the code's files stand in app/ and app/b/ by turns,
// and a new version goes to the place that the last one doesn't use. The last one comes from git, or from the folder in PREV.
const before = f => { try { return process.env.PREV ? fs.readFileSync(path.join(process.env.PREV, f)) : execFileSync('git', ['show', 'HEAD:' + f], { cwd: ROOT, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'ignore'] }); } catch { return null; } };
const kb = s => (Buffer.byteLength(s) / 1024).toFixed(0) + ' KB';
(async () => {
  const html = read('public/index.html'), OUT = path.join(ROOT, 'public/app'); fs.mkdirSync(OUT, { recursive: true });
  // ---------- the parts of index.html ----------
  const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)], scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)];
  if (styles.length !== 2 || scripts.length !== 1) throw new Error(`index.html has ${styles.length} styles and ${scripts.length} scripts, expected 2 and 1`);
  // ---------- the texts: every "I18N…" line outside functions, worked out here, one file for each language ----------
  const js = scripts[0][1], ast = acorn.parse(js, { ecmaVersion: 2022 }), cut = [];
  for (const st of ast.body) {
    const s = js.slice(st.start, st.end);
    if (/^const I18N = /.test(s)) { if (st.declarations.length !== 1) throw new Error('I18N shares its line'); cut.push([st.start, st.end, s, 'const I18N = window.GZ.I18N;']); }
    else if (/^(Object\.assign\(I18N\.(en|ru|uz),|I18N\.(en|ru|uz)\b[^;]*=)/.test(s)) cut.push([st.start, st.end, s, '']);
    else if (/\bI18N\b/.test(s)) { const inside = [...s.matchAll(/\bI18N\b\.?(\[\w+\]|\w+)?(\.\w+|\[)?\s*=[^=]/g)]; if (inside.length) throw new Error('a text is set inside other code: ' + s.slice(0, 120)); }
  }
  const box = { out: null }; vm.runInNewContext(cut.map(c => c[2]).join('\n') + '\nout = I18N;', box); const T = JSON.parse(JSON.stringify(box.out, (k, v) => { if (typeof v === 'function') throw new Error('a text is a function: ' + k); return v; }));
  const fill = (to, from) => { let n = 0; for (const [k, v] of Object.entries(from)) if (!(k in to)) { to[k] = v; n++; } else if (v && typeof v === 'object' && !Array.isArray(v)) n += fill(to[k], v); return n; };
  for (const l of ['ru', 'uz']) { const n = fill(T[l], T.en); if (n) console.log(`${l}: ${n} texts are missing, the English ones are used`); }
  let code = js; for (const [a, b, , by] of cut.reverse()) code = code.slice(0, a) + by + code.slice(b);
  if (!/SRC\.boot \? SRC\.boot\(boot\) : boot\(\);\s*$/.test(code)) throw new Error('the last line of the script must start the game');
  // ---------- code, styles, page ----------
  const squeeze = s => s.replace(/\n\s+/g, '\n').replace(/\n{2,}/g, '\n').trim(), at = html.indexOf('<body>'), end = html.lastIndexOf('</body>'); if (at < 0 || end < at) throw new Error('index.html has no body');
  const inside = squeeze(html.slice(at + 6, end).replace(scripts[0][0], '')); if (/<(script|style)\b/.test(inside)) throw new Error('there is another script or style in the body');
  const files = {}, app = await minify({ 'page.js': `document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(inside)});`, 'art.js': read('public/art.js'), 'app.js': code }, TERSER);
  files['app.js'] = app.code;
  files['card.js'] = (await minify(read('public/card.js'), TERSER)).code;   // loaded when something is shared
  files['app.css'] = esbuild.transformSync(styles.map(x => x[1]).join('\n'), { loader: 'css', minify: true, charset: 'utf8', target: 'safari14' }).code;
  for (const l of LANGS) files[l + '.js'] = `GZ.I18N.${l}=${JSON.stringify(T[l]).replace(/"([A-Za-z_]\w*)":/g, '$1:')}`;
  for (const l of LANGS) { const b = { GZ: { I18N: {} } }; vm.runInNewContext(files[l + '.js'], b); if (JSON.stringify(b.GZ.I18N[l]) !== JSON.stringify(T[l])) throw new Error('texts changed on the way: ' + l); }
  // the names a player can choose from while typing: made by the server's own code (see /names/base.json)
  const PLAYERS = require('../players.json'), CAREERS = require('../careers.json'), grid = require('../gridpool')({ PLAYERS, db: {}, save() {} }).names(false);
  files['names.json'] = JSON.stringify(require('../names')({ PLAYERS, CAREERS, LIST: require('../whoami.json'), grid }));
  const N = Object.keys(files), was = (() => { const j = before('public/app/build.json'); if (!j) return null; const dir = JSON.parse(j).dir || 'app', L = N.map(n => [n, before(`public/${dir}/${n}`)]); return L.every(x => x[1]) ? { dir, L } : null; })();
  const same = was && was.L.every(([n, x]) => x.equals(Buffer.from(files[n]))), now = (() => { try { return JSON.parse(read('public/app/build.json')).dir; } catch {} })();
  const DIR = !was ? now || 'app' : same ? was.dir : was.dir === 'app' ? 'app/b' : 'app';
  const pics = walk(path.join(ROOT, 'public')).filter(f => /^(art|faces|golo|stickers)\//.test(f)).sort().map(f => sha(fs.readFileSync(path.join(ROOT, 'public', f)))).join('');
  const F = { ...Object.fromEntries(Object.entries(files).map(([n, s]) => [n, [sha(s, 'sha1', 'base64url').slice(0, 10), 'sha384-' + sha(s, 'sha384', 'base64')]])), pics: sha(pics, 'sha1', 'base64url').slice(0, 8) };
  const shell = (await minify(read('tools/shell.js').replace('__FILES__', JSON.stringify(F)).replace('__DIR__', DIR), { ...TERSER, compress: { ...TERSER.compress, evaluate: false } })).code; if ((shell.match(/__CDN__/g) || []).length !== 1 || (shell.match(/__PICS__/g) || []).length !== 1 || /__(FILES|DIR)__/.test(shell)) throw new Error('the page must have one place for the file host');
  let page = html.slice(0, at).replace(styles[0][0] + '\n', '').replace(/<script src="https:\/\/telegram\.org[^>]*><\/script>\n/, '').replace(/<script src="\/art\.js"><\/script>\n/, '')
    .replace(/<link href="(https:\/\/fonts\.googleapis\.com[^"]*)" rel="stylesheet">/, (_, u) => `<link href="${u}" rel="stylesheet" media="print" onload="this.media='all'">`)
    .replace(styles[1][0], () => `<style>html{background:#1d5c36}html:not(.gzok) body{visibility:hidden}#gzw{position:fixed;inset:0;display:grid;place-content:center;gap:14px;text-align:center;visibility:visible;color:#f4f7f2;font:700 18px system-ui,sans-serif}.gzok #gzw{display:none}#gzw i{width:46px;height:46px;border-radius:50%;background:#ffd23f;animation:gzb .55s cubic-bezier(.3,0,.7,.4) infinite alternate-reverse}@keyframes gzb{to{transform:translateY(-34px)}}#gzw button{padding:12px 22px;border:0;border-radius:10px;background:#ffd23f;color:#10261a;font:inherit}</style>`);
  page = `${squeeze(page)}\n<body>\n<div id="gzw"><i></i></div>\n<script>${shell}</script>\n</body>\n</html>\n`;
  for (const [what, ok] of [['telegram', !/telegram-web-app\.js"><\/script>/.test(page)], ['art.js', !page.includes('/art.js')], ['style', !page.includes('--pitch:')], ['font', page.includes("this.media='all'")], ['shell', page.includes('window.GZ') || page.includes('.GZ=')], ['importmap', page.includes('importmap')]]) if (!ok) throw new Error('the page was not put together right: ' + what);
  // ---------- write, and the lists of files ----------
  const put = (dir, L) => { fs.mkdirSync(path.join(ROOT, 'public', dir), { recursive: true }); for (const [n, s] of L) fs.writeFileSync(path.join(ROOT, 'public', dir, n), s); };
  put(DIR, Object.entries(files)); if (was && !same) put(was.dir, was.L); put('app', [['page.html', page]]);
  fs.writeFileSync(path.join(OUT, 'build.json'), JSON.stringify({ dir: DIR, src: Object.fromEntries(SRC.map(f => [f, sha(fs.readFileSync(path.join(ROOT, f)))])) }, null, 1) + '\n');
  const NOT = require('../files.js').NOT, all = walk(path.join(ROOT, 'public')).filter(f => !NOT.test(f)).sort();
  fs.writeFileSync(path.join(ROOT, 'public/files.json'), JSON.stringify(Object.fromEntries(all.map(f => [f, sha(fs.readFileSync(path.join(ROOT, 'public', f)))])), null, 0).replace(/,/g, ',\n') + '\n');
  console.log(`index.html ${kb(html)} → page ${kb(page)}, code ${kb(files['app.js'])}, styles ${kb(files['app.css'])}, texts ${LANGS.map(l => kb(files[l + '.js'])).join(' / ')}, share pictures ${kb(files['card.js'])}, names ${kb(files['names.json'])}; ${all.length} files for the file host. The code is in ${DIR}/${was ? same ? ' (the same as the last version)' : `, the last version stays in ${was.dir}/` : ': the last version is not known (no git, no PREV)'}`);
})().catch(e => { console.error('Build failed:', e.message); process.exit(1); });
function walk(d, p = '') { return fs.readdirSync(d, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? walk(path.join(d, e.name), p + e.name + '/') : [p + e.name])); }
