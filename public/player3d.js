// Golazo · 3D players put together from parts: six faces, 12 hairstyles, beards, any skin tone, club kits with name and number, boots, gloves…
// One file (/3d/p/men.glb: Mixamo characters Bryce and Adam, cut into parts on one skeleton, with all 13 moves) and a few shared textures.
// A look is a small object of numbers (see LOOKS); the same look always gives the same player.
import * as THREE from '/vendor/three/three.module.min.js';
import { GLTFLoader } from '/vendor/three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from '/vendor/three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from '/vendor/three/addons/utils/SkeletonUtils.js';

export const SKIN = ['#f2c9a9', '#e6b18b', '#d59a72', '#bf8259', '#a46a44', '#865136', '#693d27', '#4b2b1d'];
export const HAIRC = ['#14100e', '#2c1d14', '#4a3020', '#74492a', '#a87840', '#d9b36c', '#a8431f', '#9a9a9a', '#e9e4da', '#3b7be0', '#d8456b', '#35a56a'];
export const BOOTS = ['#f5f5f2', '#16181b', '#e8362e', '#1f6fe5', '#ffd23f', '#ff7a1a', '#25c26b', '#ff4fa0', '#7a4be0', '#26d0d8', '#c9a227'];
export const HAIR = ['bald', 'buzz', 'fade', 'crop', 'fringe', 'waves', 'afro', 'hightop', 'mohawk', 'rows', 'dreads', 'bun'];
export const BEARD = ['none', 'stubble', 'tache', 'goatee', 'short', 'full'];
// Golazo Premium: shining gold boots (o: 11), three shirts (u) and three celebrations (e). The server lets only Premium players have them (premium.js).
export const GOLD = BOOTS.length, SHIRTS = [null, { a: '#0f1113', b: '#e2ad36', p: 10, s: '#0f1113', k: '#0f1113' }, { a: '#2a1a66', b: '#ffd23f', p: 11, s: '#141245', k: '#2a1a66' }, { a: '#cfeef8', b: '#17395c', p: 12, s: '#f4fbfe', k: '#17395c' }];
export const FESTS = [null, 'slide', 'flip', 'archer'];
export const wear = (look, kit) => SHIRTS[look?.u] || kit;   // his own special shirt instead of the club's
// key → how many choices. f face, s skin, h hair, c hair colour, b beard, w build, t height, o boots, v sleeves, k low socks, j keeper's long trousers, x extras (bits), l kicks with the left foot, g gloves
export const LOOKS = { f: 6, s: SKIN.length, h: HAIR.length, c: HAIRC.length, b: BEARD.length, w: 3, t: 5, o: BOOTS.length + 1, v: 2, k: 2, j: 2, x: 32, g: 6, l: 2, u: 4, e: 4 };
export const EXTRA = { band: 1, tattoo: 2, warm: 4, captain: 8, tights: 16 };
export const GLOVES = ['#f5f5f2', '#16181b', '#e8362e', '#ffd23f', '#25c26b', '#ff7a1a'];
const cl = (v, n) => Math.max(0, Math.min(n - 1, v | 0));
export const cleanLook = l => Object.fromEntries(Object.entries(LOOKS).map(([k, n]) => [k, cl(l?.[k] ?? DEFAULT[k], n)]));
export const DEFAULT = { f: 0, s: 1, h: 4, c: 1, b: 0, w: 1, t: 2, o: 0, v: 0, k: 0, j: 0, x: 0, g: 0, l: 0, u: 0, e: 0 };
function rng(seed) { let x = 2166136261; for (const c of String(seed)) x = Math.imul(x ^ c.charCodeAt(0), 16777619) >>> 0; return () => { x = (x + 0x6d2b79f5) >>> 0; let t = x; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
export function randomLook(seed) {   // a believable player for everyone who has not made their own: natural hair colours, not too many extras
  const r = rng('look:' + seed), p = (list, w) => { let t = r() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < list.length; i++) if ((t -= w[i]) < 0) return list[i]; return list[0]; };
  const s = p([0, 1, 2, 3, 4, 5, 6, 7], [10, 16, 16, 14, 13, 12, 11, 8]), dark = s > 3;
  const h = p([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11], dark ? [7, 13, 18, 8, 0, 4, 10, 9, 3, 10, 12, 6] : [5, 9, 16, 18, 16, 16, 2, 2, 4, 1, 1, 10]);
  const c = dark ? p([0, 1, 5, 8], [80, 14, 4, 2]) : p([0, 1, 2, 3, 4, 5, 6, 7], [24, 24, 20, 13, 7, 6, 4, 2]);
  const x = (r() < .1 ? 1 : 0) | (r() < .22 ? 2 : 0) | (r() < .1 ? 4 : 0) | (r() < .08 ? 16 : 0);
  return { f: Math.floor(r() * 6), s, h, c, b: p([0, 1, 2, 3, 4, 5], [38, 22, 4, 9, 16, 11]), w: p([0, 1, 2], [3, 5, 3]), t: p([0, 1, 2, 3, 4], [2, 5, 7, 5, 2]), o: Math.floor(r() * BOOTS.length), v: r() < .2 ? 1 : 0, k: r() < .85 ? 0 : 1, j: r() < .5 ? 1 : 0, x, g: Math.floor(r() * GLOVES.length), l: r() < .25 ? 1 : 0 };
}

// the same man as on his card: skin, hair and beard follow the drawn face (traits come from art.js)
export function lookFromFace(tr, seed) {
  const l = randomLook(seed); if (!tr) return l; const code = tr.code || '';
  const dye = !code && tr.skin > 3 && tr.hair > 1 ? tr.hair % 2 : tr.hair;   // dark skin: black or dark brown hair
  const h = { buzz: 1, crop: 3, side: 2, quiff: 5, afro: 6, curls: 3, long: 4, bun: 11, bald: 0, mohawk: 8, rows: 9, fringe: 4 }[tr.style] ?? 3, own = { d: 10, h: 7 }[code[2]];
  return cleanLook({ ...l, s: tr.skin, h: own ?? h, c: dye, b: ({ none: 0, stubble: 1, beard: 4, goatee: 3, tache: 2 }[tr.beard] ?? 0) + (code[3] === 'f' ? 1 : 0), x: (l.x & ~1) | (tr.band ? 1 : 0) });
}

// ---------- loading (once, shared by every game) ----------
let A = null, LOADING = null;
const VER = '?v=2', DIR = '/3d/p/', host = () => globalThis.GZ?.b || '';   // host: the file host itself, when the page came from there
export function loadPlayers(onProgress) {
  if (A) { onProgress?.(1); return Promise.resolve(A); }
  return (LOADING ||= load(onProgress).catch(e => { LOADING = null; throw e; }));
}
// The files may come from a file host (see FILES_URL on the server). If it is blocked or stands still on this phone, they are taken from the game's own server.
const ownFirst = () => { try { return +localStorage.getItem('golazo.own') > Date.now(); } catch { return false; } };
async function load(onProgress) {
  if (!(host() || globalThis.GZ_CDN) || ownFirst()) return loadFrom(ownFirst() ? '&own=1' : '', onProgress);
  try { return await loadFrom('', onProgress, await fetchMoving(host() + DIR + 'men.glb' + VER, onProgress)); }
  catch { try { localStorage.setItem('golazo.own', String(Date.now() + 7 * 864e5)); } catch {} return loadFrom('&own=1', onProgress); }
}
async function fetchMoving(url, onProgress) {   // the big file first: given up (and its connection freed) when nothing arrives for 7 seconds
  const stop = new AbortController(); let last = performance.now(); const timer = setInterval(() => { if (performance.now() - last > 7000) stop.abort(); }, 500);
  try {
    const r = await fetch(url, { signal: stop.signal }); if (!r.ok) throw new Error(r.status);
    const rd = r.body.getReader(), parts = []; let n = 0; for (;;) { const { done, value } = await rd.read(); if (done) break; last = performance.now(); parts.push(value); n += value.length; onProgress?.(Math.min(.74, n / 1.52e6)); }
    return URL.createObjectURL(new Blob(parts));
  } finally { clearInterval(timer); }
}
async function loadFrom(own, onProgress, glbUrl) {
  const V = VER + own, at = (own ? '' : host()) + DIR, total = 1.52e6, got = {}, up = () => onProgress?.(Math.min(1, Object.values(got).reduce((a, b) => a + b, 0) / total));
  const tex = async (n, srgb, size) => { const t = await new THREE.TextureLoader().loadAsync(at + n + '.webp' + V); t.flipY = false; t.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace; t.anisotropy = 4; try { await t.image.decode?.(); } catch {} got[n] = size; up(); return t; };
  const glb = new Promise((res, rej) => new GLTFLoader().setMeshoptDecoder(MeshoptDecoder).load(glbUrl || at + 'men.glb' + V, x => { if (glbUrl) URL.revokeObjectURL(glbUrl); res(x); }, e => { got.glb = e.loaded; up(); }, rej));
  const [g, heads, masks, headsN, body, bodyN, pants, pantsN, hairA, hairB] = await Promise.all([glb, tex('heads', 1, 51e3), tex('masks', 0, 23e3), tex('heads_n', 0, 86e3), tex('body', 0, 38e3), tex('body_n', 0, 56e3), tex('pants', 0, 12e3), tex('pants_n', 0, 13e3), tex('hair_a', 0, 223e3), tex('hair_b', 0, 186e3)]);
  const parts = {}; g.scene.updateMatrixWorld(true); g.scene.traverse(o => { if (o.isSkinnedMesh) { parts[o.name] = o; o.geometry.setDrawRange(...ranges(o.geometry)[0]); } });
  // each mesh stores its points in its own small box: B brings them back to metres in the T-pose (feet at 0, arms along x, facing z)
  const any = parts.Shirt, hipI = any.skeleton.bones.findIndex(b => b.name === 'Hips'), inv = new THREE.Matrix4().fromArray(g.scene.userData.hip).invert();
  const bind = new Map(); for (const [n, m] of Object.entries(parts)) { const i = m.skeleton.bones.findIndex(b => b.name === 'Hips'); bind.set(n, inv.clone().multiply(m.skeleton.boneInverses[i < 0 ? hipI : i])); }
  const c = document.createElement('canvas'); c.width = 512; c.height = 768; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(masks.image, 0, 0, 512, 768);
  try { await Promise.race([Promise.all([document.fonts.load('800 46px "Barlow Condensed"', 'A1')]), new Promise(r => setTimeout(r, 1200))]); } catch {}   // names and numbers use the app's own letters
  if (A) return A;   // the other try was faster
  A = { gltf: g, parts, bind, headInv: new THREE.Matrix4().fromArray(g.scene.userData.head), tex: { heads, masks, headsN, body, bodyN, pants, pantsN, hairA, hairB }, mask: x.getImageData(0, 0, 512, 768).data, clips: Object.fromEntries(g.animations.map(a => [a.name, a])), shells: new Map(), shade: new Map() };
  got.glb = total; up(); return A;
}

// Every mesh carries shorter lists of its triangles behind the full one: [full, half, quarter, shadow]. Which one is drawn is chosen by the player's lod.
function ranges(g) {
  if (!g.userData.at) { let from = 0; g.userData.at = (g.userData.r || [g.index.count]).map(n => { const q = [from, n]; from += n; return q; }); }
  return g.userData.at;
}
function useLod(m, lod, key) {
  const at = ranges(m.geometry); if (at.length < 2) return;
  m.onBeforeRender = (r, s, c, g) => { const q = at[Math.min(lod[key], 2)]; g.setDrawRange(q[0], q[1]); }; m.onAfterRender = (r, s, c, g) => g.setDrawRange(at[0][0], at[0][1]);
}
// The body that throws the shadow: all parts in one simple mesh (no hair, no picture), so a shadow costs one draw instead of nine
function shadeGeo(names) {
  const key = names.join(); if (A.shade.has(key)) return A.shade.get(key);
  const N = ['position', 'skinIndex', 'skinWeight'], src = names.map(n => A.parts[n].geometry), out = {}, ix = []; let base = 0;
  const used = src.map(g => { const [a, n] = ranges(g)[3] || ranges(g)[0], by = new Map(); for (let i = a; i < a + n; i++) { const v = g.index.getX(i); if (!by.has(v)) by.set(v, base++); ix.push(by.get(v)); } return by; });
  for (const k of N) { const a = src[0].attributes[k], T = k === 'position' ? Float32Array : k === 'skinIndex' ? Uint16Array : Float32Array, o = out[k] = new T(base * a.itemSize); src.forEach((g, i) => { const q = g.attributes[k]; for (const [v, w] of used[i]) for (let c = 0; c < a.itemSize; c++) o[w * a.itemSize + c] = q.getComponent(v, c); }); }
  const g = new THREE.BufferGeometry(); for (const k of N) g.setAttribute(k, new THREE.BufferAttribute(out[k], src[0].attributes[k].itemSize)); g.setIndex(ix); A.shade.set(key, g); return g;
}

// one more picture from the same place (the grass), with the same way out when the file host does not answer
export async function picture(name) { const get = own => new THREE.ImageLoader().loadAsync((own ? '' : host()) + DIR + name + VER + (own ? '&own=1' : '')), own = ownFirst() || !host(); try { return await get(own); } catch (e) { if (own) throw e; return get(true); } }

// Lets the screen draw between two heavy steps, so the page never stands still for a second
export const breath = () => new Promise(r => { const c = new MessageChannel(); c.port1.onmessage = () => r(); if (document.hidden) c.port2.postMessage(0); else requestAnimationFrame(() => c.port2.postMessage(0)); });
export async function warmPlayers(renderer) { if (A) for (const t of Object.values(A.tex)) { renderer.initTexture(t); await breath(); } }   // pictures go to the graphics chip one at a time
export const rigOf = () => ({ scene: A.gltf.scene, clips: A.clips });   // for moves3d.js
// give the graphics memory back when a game closes (the files stay in memory, so the next game starts at once)
export function releasePlayers() { if (!A) return; Object.values(A.tex).forEach(t => t.dispose()); Object.values(A.parts).forEach(m => m.geometry.dispose()); A.shells.forEach(g => g.dispose?.()); A.shade.forEach(g => g.dispose()); [NECK, BUN, BAND, STRAND].forEach(g => g?.dispose()); }

// ---------- materials: ordinary ones with a few lines added, so every player shares the same textures ----------
const HEADV = 'varying vec3 vP; varying vec3 vNo; uniform mat4 uBind;\n';
function patch(mat, bind, uniforms, head, main, key, rough, last) {
  const face = !!uniforms.uSh;
  mat.onBeforeCompile = s => {
    Object.assign(s.uniforms, uniforms, { uBind: { value: bind } });
    s.vertexShader = HEADV + (face ? DEFORM : '') + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vP = (uBind * vec4(position, 1.)).xyz; vNo = normal;' + (face ? MOVE : ''));
    s.fragmentShader = 'varying vec3 vP; varying vec3 vNo;\n' + head + '\nfloat h3(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}\n' + s.fragmentShader.replace('#include <map_fragment>', '#include <map_fragment>\n' + main);
    if (rough) s.fragmentShader = s.fragmentShader.replace('#include <roughnessmap_fragment>', '#include <roughnessmap_fragment>\n' + rough);
    if (last) s.fragmentShader = s.fragmentShader.replace('#include <opaque_fragment>', last + '\n#include <opaque_fragment>');
  };
  mat.customProgramCacheKey = () => key; mat.userData.u = uniforms; return mat;
}
// Six faces from two heads: the jaw, cheeks, nose, chin and lips are moved a little (metres in the T-pose). The beard moves with them.
const SHAPE = [[0, 0, 0, 0, 0, 0], [.13, .05, .34, -.003, .001, .0045], [-.1, -.07, -.1, .006, .009, -.0015]];
// uEx: a smile (0–1) and the brows (minus: angry, plus: raised), see P.mood
const DEFORM = `uniform vec4 uSh; uniform vec2 uSh2; uniform vec2 uEx;
vec3 faceMove(vec3 p){ vec3 d = vec3(0.); float y = p.y, z = p.z;
  float j = smoothstep(1.625, 1.585, y) * smoothstep(1.49, 1.525, y) * smoothstep(-.01, .045, z), c = smoothstep(1.585, 1.61, y) * smoothstep(1.648, 1.628, y) * smoothstep(.03, .07, z);
  vec3 q = (p - vec3(0., 1.613, .13)) / vec3(.022, .02, .03); float n = exp(-dot(q, q) * 1.2); vec3 l = (p - vec3(0., 1.582, .13)) / vec3(.028, .009, .02);
  d.x = p.x * (uSh.x * j + uSh.y * c + uSh.z * n); d.z = uSh.w * n + uSh2.y * exp(-dot(l, l)); d.y = -uSh2.x * smoothstep(1.58, 1.54, y) * smoothstep(1.48, 1.52, y) * smoothstep(.03, .08, z);
  if (uEx.x != 0. || uEx.y != 0.) { float ax = abs(p.x), f = smoothstep(.05, .085, z); vec2 m = vec2((ax - .027) / .017, (y - 1.583) / .016), k = vec2((ax - .042) / .02, (y - 1.612) / .02), b = vec2((ax - .03) / .03, (y - 1.676) / .017);
    float c1 = exp(-dot(m, m)) * f, c2 = exp(-dot(k, k)) * f, c3 = exp(-dot(b, b)) * f, inner = smoothstep(.045, .012, ax);
    d.y += uEx.x * (.0062 * c1 + .0036 * c2) + uEx.y * c3 * (uEx.y < 0. ? .0065 * inner : .005); d.x += sign(p.x) * uEx.x * .0045 * c1; d.z += uEx.x * (.0028 * c2 - .002 * c1); }
  return d; }
`;
const shapeOf = () => ({ uSh: { value: new THREE.Vector4() }, uSh2: { value: new THREE.Vector2() }, uEx: { value: new THREE.Vector2() } });
const setShape = (u, i) => { const a = SHAPE[i] || SHAPE[0]; u.uSh.value.set(a[0], a[1], a[2], a[3]); u.uSh2.value.set(a[4], a[5]); };
const MOVE = '\n transformed += inverse(mat3(uBind)) * faceMove((uBind * vec4(position, 1.)).xyz);';
const U = v => ({ value: v }), C = c => new THREE.Color(c);
function skinHead(bind) {
  return patch(new THREE.MeshStandardMaterial({ map: A.tex.heads, normalMap: A.tex.headsN, roughness: .58 }), bind,
    { uMask: U(A.tex.masks), uTone: U(C('#fff')), uHair: U(C('#000')), uScalp: U(1), uBeard: U(new THREE.Vector4()), ...shapeOf() },
    'uniform sampler2D uMask; uniform vec3 uTone, uHair; uniform float uScalp; uniform vec4 uBeard; float hairy = 0.;', `
    { vec3 rt = pow(diffuseColor.rgb * 2., vec3(.92)), col = rt * uTone, m = texture2D(uMask, vMapUv).rgb; float ax = abs(vP.x);
      bool brow = vP.z > .055 && vP.y < 1.7 && ax < .06;
      float grain = .78 + .44 * h3(floor(vP * 900.));
      float goat = smoothstep(.034, .026, ax), full = m.g * mix(goat, 1., uBeard.y) * smoothstep(1.50, 1.535, vP.y), b = max(full * uBeard.x, m.b * uBeard.z) * uBeard.w;
      if (!brow) col = mix(col, uTone * vec3(1.08, 1.2, 1.18), m.r * (1. - uScalp) * .85);
      vec3 hp = uHair * .62 * grain; hairy = max(b, brow ? m.r : m.r * uScalp);
      col = mix(col, hp, clamp(b * grain, 0., .97));
      col = mix(col, brow ? uHair * .5 : hp, m.r * (brow ? .88 : uScalp * grain));
      diffuseColor.rgb = col; }`, 'gz-head', 'roughnessFactor = mix(roughnessFactor, .95, hairy);');
}
function skinBody(bind) {
  return patch(new THREE.MeshStandardMaterial({ map: A.tex.body, normalMap: A.tex.bodyN, roughness: .6 }), bind,
    { uTone: U(C('#fff')), uTat: U(0), uSleeve: U(C('#fff')), uLong: U(0), uGlove: U(C('#fff')), uGl: U(0), uSock: U(C('#fff')), uSock2: U(C('#fff')), uSockY: U(.47), uTight: U(C('#000')), uTi: U(0) },
    'uniform vec3 uTone, uSleeve, uGlove, uSock, uSock2, uTight; uniform float uTat, uLong, uGl, uSockY, uTi; float cloth = 0.;', `
    { vec3 b = diffuseColor.rgb * 2.; float l = mix(b.r, b.g, uTat); vec3 col = uTone * pow(max(l, .02), mix(.9, .7, uTat)); float ax = abs(vP.x);
      if (vP.y > 1.) {
        if (uLong > .5 && ax < .662) { col = uSleeve * (.9 + .1 * b.r); cloth = 1.; if (ax > .635) col *= .82; }
        if (uGl > .5 && ax > .652) { float seam = smoothstep(.0015, .0035, abs(ax - .69)); col = mix(uGlove * .55, uGlove, seam) * (ax > .74 ? .92 : 1.); if (ax < .682) col = uGlove * .35 + .05; cloth = 1.; }
      } else {
        if (uTi > .5 && vP.y > .4) { col = uTight; cloth = 1.; }
        if (vP.y < uSockY) { float d = uSockY - vP.y; col = uSock * (.93 + .07 * step(.5, fract(vP.y * 160.))); if (uSockY > .3 && ((d > .025 && d < .04) || (d > .052 && d < .067))) col = uSock2; if (d < .008) col *= .8; cloth = 1.; }
      }
      diffuseColor.rgb = col; }`, 'gz-body', 'roughnessFactor = mix(roughnessFactor, .92, cloth);');
}
function shirtMat(bind, map) {   // the picture is laid on from the front and from the back, in T-pose metres
  return patch(new THREE.MeshStandardMaterial({ normalMap: A.tex.bodyN, roughness: .82, side: THREE.DoubleSide }), bind, { uKit: U(map) }, 'uniform sampler2D uKit;', `
    { float v = (1.55 - vP.y) / .72; vec4 f = texture2D(uKit, vec2((.5 + vP.x / .72) * .5, 1. - v)), k = texture2D(uKit, vec2(.5 + (.5 - vP.x / .72) * .5, 1. - v));
      diffuseColor.rgb = mix(k.rgb, f.rgb, step(0., vNo.z)); }`, 'gz-shirt');
}
function plainMat(bind, pants) {
  return patch(new THREE.MeshStandardMaterial({ map: pants ? A.tex.pants : null, normalMap: pants ? A.tex.pantsN : A.tex.bodyN, roughness: .85, side: THREE.DoubleSide }), bind, { uA: U(C('#fff')), uB: U(C('#fff')) }, 'uniform vec3 uA, uB;',
    pants ? '{ float l = diffuseColor.r; diffuseColor.rgb = l < .3 ? uB : uA * (.72 + .3 * l); }' : '{ float ax = abs(vP.x - 0.), s = smoothstep(.004, .001, abs(ax - (.176 + (.97 - vP.y) * .035)) - .007); diffuseColor.rgb = mix(uA, uB, vP.y < .535 ? 1. : s * step(vP.y, .95)); }', pants ? 'gz-pants' : 'gz-shorts');
}
function bootMat(bind) {
  return patch(new THREE.MeshStandardMaterial({ map: A.tex.body, normalMap: A.tex.bodyN, roughness: .42 }), bind, { uA: U(C('#fff')), uB: U(C('#fff')), uGold: U(0) }, 'uniform vec3 uA, uB; uniform float uGold;', `
    { float l = diffuseColor.b; vec3 c = uA * (.45 + .6 * l); if (vP.y < .028) c = uB; else if (vP.z > .0 && vP.z < .075) { float s = abs(fract((vP.z + vP.y * .6) * 30.) - .5); if (abs(vP.x) > .19 && vP.y < .075 && s < .2) c = uB; } diffuseColor.rgb = c; }`, 'gz-boot', '',
    // gold: the light of an imagined stadium in polished metal, worked out from the angle alone, so it costs a phone nothing
    `if (uGold > .5 && vP.y > .02) { vec3 n = normalize(mix(normalize(vNormal), normal, .35)), rf = reflect(-normalize(vViewPosition), n); float h = rf.y * .5 + .5, sd = abs(rf.x), seam = fract((vP.z * .8 + vP.y * .7) * 26.);
      vec3 g = mix(vec3(.12, .05, .004), vec3(.78, .40, .045), smoothstep(.12, .62, h)); g += vec3(1.25, .86, .36) * smoothstep(.56, .66, h) * (1. - smoothstep(.74, .86, h)); g += vec3(1.1, .95, .62) * smoothstep(.62, .74, sd) * (1. - smoothstep(.8, .92, sd)) * smoothstep(.25, .6, h) * .8;
      g += vec3(.5, .28, .05) * pow(1. - abs(dot(n, normalize(vViewPosition))), 3.); if (abs(vP.x) > .15 && vP.z > -.01 && vP.z < .07 && vP.y > .035 && seam < .1) g *= .5; outgoingLight = g * (.72 + .28 * min(1., dot(outgoingLight, vec3(.6)) * 1.6)); }`);
}
const cardMat = map => { const m = new THREE.MeshStandardMaterial({ map, alphaTest: .32, roughness: .62, side: THREE.DoubleSide }); return m; };

// ---------- drawn hair: thin layers over the scalp, each a little further out, cut into strands ----------
// h height in metres, side: how much is left at the sides, shape: extra height per direction, cell: strands per metre, curl: how much they twist
const STY = {
  buzz: { h: .005, side: .8, n: 6, cell: 700, curl: 0 },
  fade: { h: .03, side: .1, n: 14, cell: 420, curl: .15 },
  crop: { h: .036, side: .3, n: 14, cell: 380, curl: .3, sweep: .5 },
  afro: { h: .075, side: .95, n: 20, cell: 330, curl: 1.6, round: 1, full: .8 },
  hightop: { h: .1, side: .05, n: 20, cell: 340, curl: 1.4, flat: 1, full: .86 },
  mohawk: { h: .07, side: .03, n: 18, cell: 380, curl: .2, strip: .024 },
  rows: { h: .012, side: .9, n: 8, cell: 520, curl: .2, rows: 1 },
  dreads: { h: .012, side: .9, n: 6, cell: 420, curl: .2 },
  bun: { h: .011, side: .85, n: 7, cell: 520, curl: 0, slick: 1 },
};
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
function scalp(face, lite) {   // the hair-covered triangles of a head, in T-pose metres, cut finer (lite: not cut)
  const key = 'scalp' + face + (lite ? 'l' : ''); if (A.shells.has(key)) return A.shells.get(key);
  const m = A.parts[face ? 'HeadB' : 'HeadA'], g = m.geometry, B = A.bind.get(m.name), P = [], v = new THREE.Vector3(), pos = g.attributes.position, uv = g.attributes.uv, idx = g.index;
  const mk = (u, w) => A.mask[(Math.max(0, Math.min(767, Math.floor(w * 768))) * 512 + Math.max(0, Math.min(511, Math.floor(u * 512)))) * 4] / 255;
  const pt = i => { v.fromBufferAttribute(pos, i).applyMatrix4(B); const face3 = v.z > .055 && v.y < 1.7; return { p: v.clone(), k: face3 ? 0 : mk(uv.getX(i), uv.getY(i)) }; };
  const mid = (a, b) => ({ p: a.p.clone().add(b.p).multiplyScalar(.5), k: (a.k + b.k) / 2 });
  for (let i = 0; i < ranges(g)[0][1]; i += 3) { const a = pt(idx.getX(i)), b = pt(idx.getX(i + 1)), c = pt(idx.getX(i + 2)); if (Math.max(a.k, b.k, c.k) < .12) continue; if (lite) { P.push(a, b, c); continue; } const d = mid(a, b), e = mid(b, c), f = mid(c, a); P.push(a, d, f, d, b, e, f, e, c, d, e, f); }
  const by = new Map(), V3 = [], K = [], I = []; for (const q of P) { const s = `${q.p.x.toFixed(4)},${q.p.y.toFixed(4)},${q.p.z.toFixed(4)}`; let j = by.get(s); if (j == null) { by.set(s, j = V3.length); V3.push(q.p); K.push(q.k); } else K[j] = Math.max(K[j], q.k); I.push(j); }
  const N = V3.map(() => new THREE.Vector3()), t1 = new THREE.Vector3(), t2 = new THREE.Vector3(); for (let i = 0; i < I.length; i += 3) { const [a, b, c] = [V3[I[i]], V3[I[i + 1]], V3[I[i + 2]]]; t1.subVectors(b, a); t2.subVectors(c, a); t1.cross(t2); for (let k = 0; k < 3; k++) N[I[i + k]].add(t1); } N.forEach(n => n.normalize());
  const r = { P: V3, N, K, I }; A.shells.set(key, r); return r;
}
const HC = new THREE.Vector3(0, 1.675, .012);   // the middle of the head
function shellGeo(face, name, few, lite) {   // lite: fewer triangles, and shorter lists with fewer layers for far away (see ranges)
  const key = `${name}${face}${few ? 'f' : ''}${lite ? 'l' : ''}`; if (A.shells.has(key)) return A.shells.get(key);
  const S = STY[name], { P, N, K, I } = scalp(face, lite), n = few ? Math.max(4, Math.round(S.n * .55)) : S.n, pos = [], nor = [], ro = [], la = [], ix = [], d = new THREE.Vector3(), o = new THREE.Vector3();
  const H = P.map((p, i) => { d.subVectors(p, HC).normalize(); const top = ss(.15, .72, d.y + .12 * Math.max(0, -d.z)); let h = S.h * (S.side + (1 - S.side) * top) * ss(.1, .75, K[i]);
    if (S.strip) h = Math.max(.0035, h * ss(S.strip + .012, S.strip, Math.abs(p.x))) * ss(.1, .75, K[i]); if (S.flat) { const up = ss(.2, .5, d.y); h = up > .01 ? Math.max(.003, (1.822 - p.y) * up) * ss(.1, .6, K[i]) : .003 * ss(.1, .75, K[i]); } if (S.round) h *= .75 + .25 * ss(-.4, .5, d.y); if (S.rows) h *= .35 + .65 * Math.pow(Math.abs(Math.sin(p.x * 210)), .6); return h; });
  for (let l = 0; l < n; l++) { const k = l / (n - 1), base = pos.length / 3; P.forEach((p, i) => { const h = H[i]; d.subVectors(p, HC).normalize(); o.copy(N[i]); if (S.round) o.lerp(d, .7).normalize(); if (S.flat) o.lerp(new THREE.Vector3(d.x * .12, 1, d.z * .12), ss(.02, .05, h)).normalize(); if (S.strip) o.lerp(new THREE.Vector3(0, 1, -.08), Math.min(.9, h / S.h)).normalize(); if (S.sweep) o.add(new THREE.Vector3(.25, 0, .55 * ss(0, .1, p.z)).multiplyScalar(S.sweep * k)).normalize();
      const hh = h * k + .0008;
      pos.push(p.x + o.x * hh, p.y + o.y * hh, p.z + o.z * hh); nor.push(...o.toArray()); ro.push(p.x, p.y, p.z); la.push(h < .002 ? 1.2 : k); }); if (!lite) for (const i of I) ix.push(base + i); }
  const r = lite && [1, .62, .4].map(q => { const m = Math.max(3, Math.round(n * q)); for (let j = 0; j < m; j++) { const b = Math.round(j * (n - 1) / (m - 1)) * P.length; for (const i of I) ix.push(b + i); } return m * I.length; });
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('aRoot', new THREE.Float32BufferAttribute(ro, 3)); g.setAttribute('aK', new THREE.Float32BufferAttribute(la, 1)); g.setIndex(ix); if (r) { g.userData.r = r; g.setDrawRange(...ranges(g)[0]); } A.shells.set(key, g); return g;
}
function shellMat(style, color) {
  const S = STY[style] || STY.crop, u = { uCell: U(S.cell), uCurl: U(S.curl), uFull: U(S.full ?? .35) }, m = new THREE.MeshStandardMaterial({ color, roughness: .78 });
  m.onBeforeCompile = s => {
    Object.assign(s.uniforms, u);
    s.vertexShader = 'attribute vec3 aRoot; attribute float aK; varying vec3 vR; varying float vK;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vR = aRoot; vK = aK;');
    s.fragmentShader = 'varying vec3 vR; varying float vK; uniform float uCell, uCurl, uFull;\nfloat h3(vec3 p){return fract(sin(dot(p,vec3(12.9898,78.233,37.719)))*43758.5453);}\n' + s.fragmentShader.replace('#include <map_fragment>', `
      vec3 q = vR * uCell + uCurl * 1.6 * vec3(sin(vK * 7. + vR.y * 260.), cos(vK * 6. + vR.x * 240.), sin(vK * 8. + vR.z * 250.)); vec3 c = floor(q); float r1 = h3(c), r2 = h3(c + 7.3);
      if (vK > 1.05 || (vK > .02 && vK > uFull + (1. - uFull) * r1)) discard;
      if (vK > max(.02, uFull - .15) && length(fract(q) - .5) > .8 - .42 * vK) discard;
      diffuseColor.rgb *= (.34 + .8 * vK) * (.75 + .5 * r2);`);
  };
  m.customProgramCacheKey = () => 'gz-shell'; return m;
}
function dreadGeo(face) {
  const key = 'dreadG' + face; if (A.shells.has(key)) return A.shells.get(key);
  const { P, N, K } = scalp(face), r = rng('dr' + face), roots = [], pos = [], nor = [], uvs = [], ix = [];
  for (let t = 0; t < 4000 && roots.length < 84; t++) { const i = Math.floor(r() * P.length); if (K[i] < .75 || P[i].y < 1.66 && P[i].z > -.02) continue; if (roots.every(j => P[j].distanceTo(P[i]) > .0165)) roots.push(i); }
  const RAD = 5, SEG = 6, up = new THREE.Vector3(0, 1, 0);
  for (const i of roots) { const p = P[i], n = N[i], back = p.z < .02, L = (.085 + r() * .035) * (p.z > .06 ? .8 : 1), pts = []; const dir = n.clone().add(new THREE.Vector3((r() - .5) * .3 + Math.sign(p.x) * .35, -.35, p.z > .03 ? -.35 : -.1)).normalize(); let q = p.clone(), v = dir.clone().multiplyScalar(L / SEG);
    for (let s = 0; s <= SEG; s++) { pts.push(q.clone()); q.add(v); v.y -= L / SEG * .6; v.setLength(L / SEG); d3.subVectors(q, HC); const R = .098 + (back ? .004 : 0); if (d3.length() < R && q.y > 1.6) q.copy(HC).addScaledVector(d3.normalize(), R); if (q.y < 1.6 && q.z > -.075) q.z = Math.min(q.z, -.05); }
    const curve = new THREE.CatmullRomCurve3(pts), tg = new THREE.TubeGeometry(curve, SEG, .0062 + r() * .0018, RAD), base = pos.length / 3; const a = tg.attributes; for (let j = 0; j < a.position.count; j++) { pos.push(a.position.getX(j), a.position.getY(j), a.position.getZ(j)); nor.push(a.normal.getX(j), a.normal.getY(j), a.normal.getZ(j)); uvs.push(a.uv.getY(j), a.uv.getX(j) * .8); } for (let j = 0; j < tg.index.count; j++) ix.push(base + tg.index.getX(j)); tg.dispose(); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2)); g.setIndex(ix); A.shells.set(key, g); return g;
}
const d3 = new THREE.Vector3();
let STRAND = null;   // fine streaks for the bun and the dreadlocks
const strands = () => (STRAND ||= (() => { const c = document.createElement('canvas'); c.width = c.height = 128; const x = c.getContext('2d'), r = rng('st'); x.fillStyle = '#9a9a9a'; x.fillRect(0, 0, 128, 128); for (let i = 0; i < 420; i++) { x.strokeStyle = `rgba(${r() < .5 ? '0,0,0' : '255,255,255'},${.12 + r() * .3})`; const y = r() * 128; x.beginPath(); x.moveTo(0, y); x.bezierCurveTo(40, y + r() * 16 - 8, 90, y + r() * 16 - 8, 128, y); x.stroke(); } const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace; return t; })());

// ---------- the shirt picture: colours and pattern of the club's kit, a badge, number and name ----------
const light = h => { const c = new THREE.Color(h).getHSL({}); return c.l > .6; };
export function kitCanvas(k, { name = '', num = '', badge = null, captain = false, size = 1024 } = {}) {
  const W = size, H = size / 2, c = document.createElement('canvas'); c.width = W; c.height = H; const x = c.getContext('2d'), S = H / 512, ink = light(k.a) ? '#15181c' : '#ffffff';
  if (k.p > 9) return special(c, x, H, k.p - 9, { name, num, badge, captain });
  for (const side of [0, 1]) {
    x.save(); x.beginPath(); x.rect(side * H, 0, H, H); x.clip(); x.translate(side * H, 0); x.scale(S, S);   // 512 × 512 = 0.72 m; the body is about 135–377 wide, 20–470 high
    x.fillStyle = k.a; x.fillRect(0, 0, 512, 512); x.fillStyle = k.b;
    if (k.p === 1) for (let i = -3; i <= 3; i++) x.fillRect(256 + i * 58 - 14, 0, 28, 512);
    else if (k.p === 2) for (let y = 78; y < 512; y += 92) x.fillRect(112, y, 288, 40);
    else if (k.p === 3) x.fillRect(side ? 0 : 256, 0, 256, 512);
    else if (k.p === 4) { x.save(); x.translate(256, 240); x.rotate(side ? .62 : -.62); x.fillRect(-420, -34, 840, 68); x.restore(); }
    else if (k.p === 5) { x.fillRect(0, 0, 122, 512); x.fillRect(390, 0, 122, 512); }
    x.fillStyle = k.p === 5 ? k.a : k.b; x.fillRect(0, 0, 25, 512); x.fillRect(487, 0, 25, 512);   // cuffs
    if (k.b === k.a) { x.fillStyle = 'rgba(0,0,0,.25)'; x.fillRect(0, 0, 25, 512); x.fillRect(487, 0, 25, 512); }
    x.fillStyle = 'rgba(0,0,0,.18)'; x.fillRect(100, 452, 312, 4);
    const txt = (s, px, y, w, max) => { x.font = `800 ${px}px "Barlow Condensed", "Arial Narrow", sans-serif`; let m = x.measureText(s).width; if (m > max) { x.font = `800 ${px * max / m}px "Barlow Condensed", "Arial Narrow", sans-serif`; } x.textAlign = 'center'; x.lineJoin = 'round'; x.lineWidth = w; x.strokeStyle = ink === '#ffffff' ? '#10151a' : '#ffffff'; if (k.p && k.p < 5) x.strokeText(s, 256, y); x.fillStyle = ink; x.fillText(s, 256, y); };
    if (side) { if (name) txt(String(name).toUpperCase().slice(0, 14), 46, 122, 10, 215); if (num !== '') txt(String(num), 190, 296, 16, 220); }
    else {
      if (num !== '') { x.save(); x.translate(-52, 0); txt(String(num), 44, 168, 8, 60); x.restore(); }
      if (badge) { try { x.drawImage(badge, 292, 116, 46, 53); } catch {} } else { x.fillStyle = k.b === k.a ? ink : k.b; x.beginPath(); x.moveTo(296, 122); x.lineTo(332, 122); x.lineTo(332, 146); x.quadraticCurveTo(328, 162, 314, 170); x.quadraticCurveTo(300, 162, 296, 146); x.closePath(); x.fill(); x.strokeStyle = ink; x.lineWidth = 3; x.stroke(); }
    }
    if (captain) { const cx = side ? 0 : 512, s = side ? 1 : -1; x.fillStyle = light(k.a) ? '#e8362e' : '#ffd23f'; x.fillRect(cx + s * 44 - (side ? 0 : 34), 0, 34, 512); }
    x.restore();
  }
  return c;
}

// The three Premium shirts, painted: 1 black and gold, 2 night sky, 3 ice. The same places for front and back as above
function special(c, x, H, d, { name, num, captain }) {
  const S = H / 512, r = rng('shirt' + d), star = (cx, cy, R, n = 5, k = .45) => { x.beginPath(); for (let i = 0; i < n * 2; i++) { const a = -Math.PI / 2 + i * Math.PI / n, q = i % 2 ? R * k : R; x.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q); } x.closePath(); x.fill(); };
  const gold = (x0, y0, x1, y1) => { const g = x.createLinearGradient(x0, y0, x1, y1); [[0, '#a8741a'], [.25, '#f6d56b'], [.45, '#fff3bf'], [.6, '#e2ad36'], [.8, '#b8831f'], [1, '#f3cf62']].forEach(([a, b]) => g.addColorStop(a, b)); return g; };
  for (const side of [0, 1]) {
    x.save(); x.beginPath(); x.rect(side * H, 0, H, H); x.clip(); x.translate(side * H, 0); x.scale(S, S); let ink = '#fff';
    if (d === 1) { x.fillStyle = '#0f1113'; x.fillRect(0, 0, 512, 512); x.fillStyle = gold(0, 60, 0, 470); for (let i = -4; i <= 4; i++) x.fillRect(256 + i * 32 - 1.7, 0, 3.4, 512); x.fillStyle = gold(0, 0, 512, 0); x.fillRect(0, 0, 26, 512); x.fillRect(486, 0, 26, 512); x.fillRect(100, 446, 312, 7); ink = gold(190, 100, 330, 320); }
    if (d === 2) {
      const g = x.createLinearGradient(0, 20, 0, 480); g.addColorStop(0, '#0d1140'); g.addColorStop(.5, '#3a1a78'); g.addColorStop(1, '#b13a8a'); x.fillStyle = g; x.fillRect(0, 0, 512, 512);
      for (let i = 0; i < 230; i++) { x.fillStyle = `rgba(255,255,255,${(.25 + r() * .7).toFixed(2)})`; x.beginPath(); x.arc(r() * 512, r() * 512, .6 + r() * 1.3, 0, 7); x.fill(); } x.fillStyle = '#ffe9a8'; for (let i = 0; i < 16; i++) star(60 + r() * 400, 40 + r() * 420, 3 + r() * 4, 4, .3); x.fillStyle = '#ffd23f'; x.fillRect(0, 0, 20, 512); x.fillRect(492, 0, 20, 512);
    }
    if (d === 3) {
      x.fillStyle = '#dff4fb'; x.fillRect(0, 0, 512, 512); const T = 46; x.lineWidth = .9; x.strokeStyle = 'rgba(255,255,255,.75)';
      for (let y = -1; y < 13; y++) for (let i = -1; i < 13; i++) for (const u of [0, 1]) { const l = .62 + r() * .38, a = i * T + (y % 2 ? T / 2 : 0), q = y * T * .87; x.fillStyle = `rgb(${Math.round(150 * l + 70 * l * l)},${Math.round(215 * l + 30)},${Math.round(236 * l + 18)})`; x.beginPath(); if (u) { x.moveTo(a, q); x.lineTo(a + T, q); x.lineTo(a + T / 2, q + T * .87); } else { x.moveTo(a + T, q); x.lineTo(a + T * 1.5, q + T * .87); x.lineTo(a + T / 2, q + T * .87); } x.closePath(); x.fill(); x.stroke(); }
      x.fillStyle = '#17395c'; x.fillRect(0, 0, 22, 512); x.fillRect(490, 0, 22, 512); ink = '#17395c';
    }
    x.textAlign = 'center'; x.lineJoin = 'round';
    const txt = (s, px, y, max, w) => { const F = '"Barlow Condensed", "Arial Narrow", sans-serif'; x.font = `800 ${px}px ${F}`; const m = x.measureText(s).width; if (m > max) x.font = `800 ${px * max / m}px ${F}`; x.strokeStyle = ['#0f1113', '#1a1140', '#fff'][d - 1]; x.lineWidth = w; x.strokeText(s, 256, y); x.fillStyle = ink; x.fillText(s, 256, y); };
    if (side) { if (name) txt(String(name).toUpperCase().slice(0, 14), 46, 122, 215, 12); if (num !== '') txt(String(num), 190, 296, 220, 18); }
    else {
      if (num !== '') { x.save(); x.translate(-52, 0); txt(String(num), 44, 168, 60, 8); x.restore(); }
      x.save(); x.translate(314, 142); x.fillStyle = gold(-22, -24, 22, 28); x.beginPath(); x.moveTo(-20, -22); x.lineTo(20, -22); x.lineTo(20, 4); x.quadraticCurveTo(16, 22, 0, 30); x.quadraticCurveTo(-16, 22, -20, 4); x.closePath(); x.fill(); x.fillStyle = '#1a1206'; star(0, 2, 13); x.restore();
    }
    if (captain) { const cx = side ? 0 : 512, q = side ? 1 : -1; x.fillStyle = d === 1 ? '#e8362e' : '#ffd23f'; x.fillRect(cx + q * 44 - (side ? 0 : 34), 0, 34, 512); }
    x.restore();
  }
  return c;
}

// ---------- one player ----------
// role 'gk': gloves and long sleeves. few: lighter hair for people far away.
// lite: for games that must run smoothly on every phone. The body can be drawn with fewer triangles (P.lod: 0 full, 1 half, 2 quarter), one simple mesh
// throws the shadow (P.shade: only visible while the shadows are drawn), and shirts and hair that were worn once are kept, so a change of clothes costs nothing.
export function makePlayer(look, kit, { role = 'field', name = '', num = '', badge = null, few = false, lite = false } = {}) {
  const root = cloneSkinned(A.gltf.scene), M = {}, bones = {}, own = []; root.position.set(0, 0, 0);
  root.traverse(o => { if (o.isBone) bones[o.name] = o; if (o.isSkinnedMesh) { M[o.name] = o; o.castShadow = true; o.frustumCulled = false; o.visible = false; } });
  const B = n => A.bind.get(n), keep = m => (own.push(m), m);
  const mat = { head: keep(skinHead(B('HeadA'))), headB: keep(skinHead(B('HeadB'))), arms: keep(skinBody(B('Arms'))), legs: keep(skinBody(B('Legs'))), shorts: keep(plainMat(B('Shorts'))), pants: keep(plainMat(B('Pants'), 1)), boots: keep(bootMat(B('Boots'))), eyes: keep(new THREE.MeshStandardMaterial({ map: A.tex.heads, roughness: .12 })), ha: keep(cardMat(A.tex.hairA)), hb: keep(cardMat(A.tex.hairB)), bd: keep(patch(cardMat(A.tex.hairB), B('BeardB'), shapeOf(), '', '', 'gz-beard')), neck: keep(new THREE.MeshStandardMaterial({ roughness: .6 })), band: keep(new THREE.MeshStandardMaterial({ roughness: .8 })) };
  const kt = keep(new THREE.CanvasTexture(document.createElement('canvas'))); kt.colorSpace = THREE.SRGBColorSpace; kt.anisotropy = 8; mat.shirt = keep(shirtMat(B('Shirt'), kt));
  Object.assign(M.HeadA, { material: mat.head }); M.HeadB.material = mat.headB; M.Eyes.material = mat.eyes; M.Arms.material = mat.arms; M.Legs.material = mat.legs; M.Shirt.material = mat.shirt; M.Shorts.material = mat.shorts; M.Pants.material = mat.pants; M.Boots.material = mat.boots; M.HairA.material = mat.ha; M.HairB.material = mat.hb; M.BeardB.material = mat.bd;
  const lod = { body: 0, hair: 0 }, shirts = new Map(), hairs = new Map(); let shade = null;
  if (lite) { const sk = M.Shirt.skeleton; for (const m of Object.values(M)) { if (m.skeleton.boneInverses.every((x, i) => x.equals(sk.boneInverses[i]))) m.skeleton = sk; m.castShadow = false; useLod(m, lod, 'body'); }
    shade = new THREE.SkinnedMesh(new THREE.BufferGeometry(), keep(new THREE.MeshBasicMaterial())); shade.frustumCulled = shade.visible = false; shade.castShadow = true; M.Shirt.parent.add(shade); shade.bind(sk, M.Shirt.bindMatrix); }
  for (const n of ['Arms', 'Legs', 'Shirt', 'Boots']) M[n].visible = true; M.EyesB.material = mat.eyes; M.Eyes.castShadow = M.EyesB.castShadow = false;
  // things that sit on the head move with the Head bone: their points are in T-pose metres
  const cap = new THREE.Group(); A.headInv.decompose(cap.position, cap.quaternion, cap.scale); bones.Head.add(cap);
  const neck = new THREE.Mesh(NECK, mat.neck), ng = new THREE.Group(), ni = M.Shirt.skeleton; { const i = ni.bones.findIndex(b => b.name === 'Neck'); ni.boneInverses[i].clone().multiply(A.bind.get('Shirt').clone().invert()).decompose(ng.position, ng.quaternion, ng.scale); } neck.position.set(0, 1.487, -.012); neck.castShadow = !lite; ng.add(neck); bones.Neck.add(ng);
  const band = new THREE.Mesh(BAND, mat.band); band.position.set(0, 1.706, .017); band.rotation.x = -.17; band.scale.set(.085, .02, .107); cap.add(band);
  let hair = [], K = kit, L = null, N = { name, num, badge };
  const P = { root, bones, look: null, kit: null, clips: A.clips, mixer: new THREE.AnimationMixer(root), lod, shade, own: { shirts, hairs, cap } };
  P.setLook = l => {
    L = P.look = cleanLook(l); const tone = C(SKIN[L.s]), hc = C(HAIRC[L.c]), st = HAIR[L.h], bd = BEARD[L.b], F = L.f % 2, x = L.x; for (const m of [mat.head, mat.headB, mat.bd]) setShape(m.userData.u, L.f >> 1);
    M.HeadA.visible = !F; M.HeadB.visible = !!F; M.Eyes.visible = !F; M.EyesB.visible = !!F;
    for (const m of [mat.head, mat.headB]) { const u = m.userData.u; u.uTone.value.copy(tone); u.uHair.value.copy(hc); u.uScalp.value = st === 'bald' ? 0 : st === 'fade' || st === 'hightop' || st === 'mohawk' ? .82 : .97; u.uBeard.value.set(bd === 'none' || bd === 'tache' ? 0 : 1, bd === 'goatee' ? 0 : 1, ['tache', 'goatee', 'short', 'full'].includes(bd) ? 1 : bd === 'stubble' ? .8 : 0, bd === 'stubble' ? .42 : bd === 'short' ? .8 : 1); }
    for (const m of [mat.arms, mat.legs]) { m.userData.u.uTone.value.copy(tone); m.userData.u.uTat.value = x & 2 ? 1 : 0; } mat.neck.color.copy(tone);
    if (lite) hair.forEach(h => (h.visible = false)); else hair.forEach(h => { h.removeFromParent(); h.material.dispose(); }); hair = [];
    M.HairA.visible = st === 'fringe'; M.HairB.visible = st === 'waves'; M.BeardB.visible = bd === 'full';
    const lift = hc.clone().multiplyScalar(2.6); mat.ha.color.copy(lift); mat.hb.color.copy(lift); mat.bd.color.copy(lift);
    const hk = `${F} ${st} ${L.c}`; if (lite && hairs.has(hk)) { hair = hairs.get(hk); hair.forEach(h => (h.visible = true)); } else {
    if (STY[st]) { const m = new THREE.Mesh(shellGeo(F, st, few, lite), shellMat(st, hc)); if (lite) useLod(m, lod, 'hair'); m.receiveShadow = false; cap.add(m); hair.push(m); }
    if (st === 'dreads') { const m = new THREE.Mesh(dreadGeo(F), new THREE.MeshStandardMaterial({ map: strands(), color: hc.clone().multiplyScalar(1.8), roughness: .95 })); m.castShadow = true; cap.add(m); hair.push(m); }
    if (st === 'bun') { const m = new THREE.Mesh(BUN, new THREE.MeshStandardMaterial({ map: strands(), color: hc.clone().multiplyScalar(1.7), roughness: .85 })); m.position.set(0, 1.782, -.062); m.castShadow = true; cap.add(m); hair.push(m); }
    if (lite) { hair.forEach(h => (h.castShadow = false)); hairs.set(hk, hair); } }
    band.visible = !!(x & 1);
    const h = [.945, .972, 1, 1.025, 1.05][L.t], w = [.95, 1, 1.075][L.w]; root.scale.set(h * w, h, h * w);
    P.setKit(K, N);
  };
  P.setKit = (k, o) => {
    K = P.kit = k = { a: '#2f7de1', b: '#f4f7f2', p: 0, s: '#f4f7f2', k: '#2f7de1', ...k }; if (o) N = { ...N, ...o }; const x = L.x, gk = role === 'gk', b2 = k.b === k.a ? (light(k.a) ? '#15181c' : '#f4f7f2') : k.b;
    if (!lite) { kt.image = kitCanvas(k, { ...N, captain: !!(x & 8), size: few ? 512 : 1024 }); kt.needsUpdate = true; } else {
      const sk = JSON.stringify([k, N.name, N.num, x & 8]); let tx = shirts.get(sk);
      if (!tx) { tx = new THREE.CanvasTexture(kitCanvas(k, { ...N, captain: !!(x & 8), size: 1024 })); tx.colorSpace = THREE.SRGBColorSpace; tx.anisotropy = 8; shirts.set(sk, tx); }
      mat.shirt.userData.u.uKit.value = tx;
    }
    const ua = mat.arms.userData.u, ul = mat.legs.userData.u; ua.uLong.value = gk || L.v ? 1 : 0; ua.uSleeve.value.set(gk ? k.a : k.p === 5 ? k.b : k.a).multiplyScalar(gk ? 1 : .8);
    ua.uGl.value = gk || x & 4 ? 1 : 0; ua.uGlove.value.set(gk ? GLOVES[L.g] : '#1b1d21');
    ul.uSock.value.set(k.k); ul.uSock2.value.set(k.k === k.a ? b2 : k.a); ul.uSockY.value = L.k ? .2 : .47; ul.uTi.value = x & 16 ? 1 : 0; ul.uTight.value.set(k.s).multiplyScalar(.55);
    const long = !!(gk && L.j); M.Shorts.visible = !long; M.Pants.visible = long; M.Legs.visible = !long; if (shade) shade.geometry = shadeGeo([L.f % 2 ? 'HeadB' : 'HeadA', 'Arms', 'Shirt', 'Boots', ...(long ? ['Pants'] : ['Legs', 'Shorts'])]); for (const m of [mat.shorts, mat.pants]) { m.userData.u.uA.value.set(k.s); m.userData.u.uB.value.set(k.s === k.a ? b2 : k.a); }
    { const u = mat.boots.userData.u, c = BOOTS[L.o] || '#e2ad36'; u.uGold.value = L.o === GOLD ? 1 : 0; u.uA.value.set(c); u.uB.value.set(L.o === GOLD ? '#fff1bd' : light(c) ? '#1a1c20' : '#f5f5f2'); } mat.band.color.set(k.a === '#f4f7f2' ? '#15181c' : k.a);
  };
  P.mood = (smile = 0, brows = 0) => { for (const m of [mat.head, mat.headB, mat.bd]) m.userData.u.uEx.value.set(smile, brows); };
  P.dress = (l, k, o) => { K = k; N = { ...N, ...o }; P.setLook(l); };
  P.dispose = () => { root.removeFromParent(); hair.forEach(h => h.material.dispose()); hairs.forEach(l => l.forEach(h => h.material.dispose())); shirts.forEach(t => t.dispose()); kt.dispose(); own.forEach(m => m.dispose()); P.mixer.stopAllAction(); P.mixer.uncacheRoot(root); };
  P.setLook(look); return P;
}
const NECK = new THREE.CylinderGeometry(.056, .07, .1, 18, 1, true), BUN = new THREE.SphereGeometry(.036, 18, 14), BAND = new THREE.CylinderGeometry(1, 1, 1, 40, 1, true);
