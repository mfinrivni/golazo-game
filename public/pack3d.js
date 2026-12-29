// Golazo · opening a pack in 3D: a tunnel of light, a foil pack that you tear with your finger, and a walk-out for the stars.
// Everything is drawn here (no video, no pictures of real players). The card itself is an ordinary part of the page, on top of this scene.
import * as THREE from '/vendor/three/three.module.min.js';
import { loadPlayers, makePlayer, releasePlayers, warmPlayers, rigOf, breath } from './player3d.js';
import { makeMoves } from './moves3d.js';
import { badgeOf } from './looks.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), C = c => new THREE.Color(c), cl = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x)), ss = (a, b, x) => { const t = cl((x - a) / (b - a)); return t * t * (3 - 2 * t); }, mix = (a, b, k) => a + (b - a) * k;
const back = t => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);   // a little too far and back
const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const FONT = '"Barlow Condensed","Fira Sans Extra Condensed","Arial Narrow",sans-serif';
const PW = .7, PH = 1.0, CUT = .86;   // the pack in metres, and where it is torn (0 bottom – 1 top)

// ---------- pictures made by code ----------
const glowTex = () => { const [c, x] = canvas(64, 64), g = x.createRadialGradient(32, 32, 0, 32, 32, 32); g.addColorStop(0, 'rgba(255,255,255,1)'); g.addColorStop(.25, 'rgba(255,255,255,.55)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 64, 64); return new THREE.CanvasTexture(c); };
function smokeTex() { const [c, x] = canvas(128, 128); let s = 5; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; for (let i = 0; i < 46; i++) { const a = r() * 6.28, d = r() * 34, R = 14 + r() * 24, X = 64 + Math.cos(a) * d, Y = 64 + Math.sin(a) * d, g = x.createRadialGradient(X, Y, 0, X, Y, R); g.addColorStop(0, 'rgba(255,255,255,.1)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 0, 128, 128); } return new THREE.CanvasTexture(c); }
const picture = src => new Promise(ok => { const i = new Image(); i.crossOrigin = 'anonymous'; i.onload = () => ok(i); i.onerror = () => ok(null); i.src = src; setTimeout(ok, 2500, null); });

function packTex([a, b, ink], name, sub, golo) {
  const W = 700, H = 1000, [c, x] = canvas(W, H); let s = 11 + name.length * 7; const r = () => (s = (s * 16807) % 2147483647) / 2147483647;
  let g = x.createRadialGradient(W / 2, 470, 30, W / 2, 500, 720); g.addColorStop(0, a); g.addColorStop(.55, C(a).lerp(C(b), .55).getStyle()); g.addColorStop(1, b); x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.save(); x.translate(W / 2, 470); let t = 0; for (let i = 0; i < 26; i++) { const w = (.5 + r()) * .24; x.beginPath(); x.moveTo(0, 0); x.lineTo(Math.cos(t) * 1000, Math.sin(t) * 1000); x.lineTo(Math.cos(t + w) * 1000, Math.sin(t + w) * 1000); x.fillStyle = r() > .5 ? 'rgba(255,255,255,.13)' : 'rgba(0,0,0,.13)'; x.fill(); t += w; } x.restore();
  x.strokeStyle = 'rgba(255,255,255,.13)'; x.lineWidth = 2.5; for (let y = -1; y < 16; y++) for (let i = -1; i < 10; i++) { const X = i * 84 + (y & 1 ? 42 : 0), Y = y * 72; x.beginPath(); for (let j = 0; j < 7; j++) { const q = Math.PI / 6 + j * Math.PI / 3; x[j ? 'lineTo' : 'moveTo'](X + Math.cos(q) * 47, Y + Math.sin(q) * 47); } x.stroke(); }
  g = x.createRadialGradient(W / 2, 480, 20, W / 2, 480, 300); g.addColorStop(0, 'rgba(255,255,255,.75)'); g.addColorStop(1, 'rgba(255,255,255,0)'); x.fillStyle = g; x.fillRect(0, 150, W, 660);
  if (golo) x.drawImage(golo, W / 2 - 245, 235, 490, 490);
  const text = (q, y, px, max, col, line) => { x.font = `800 ${px}px ${FONT}`; const m = x.measureText(q).width; if (m > max) x.font = `800 ${px * max / m}px ${FONT}`; x.textAlign = 'center'; x.lineJoin = 'round'; if (line) { x.lineWidth = 16; x.strokeStyle = line; x.strokeText(q, W / 2, y); } x.fillStyle = col; x.fillText(q, W / 2, y); };
  text('GOLAZO', 232, 118, 540, '#ffffff', 'rgba(0,0,0,.55)');
  x.fillStyle = 'rgba(0,0,0,.42)'; x.beginPath(); x.moveTo(0, 748); x.lineTo(W / 2, 722); x.lineTo(W, 748); x.lineTo(W, 894); x.lineTo(0, 894); x.fill(); text(name.toUpperCase(), 826, 78, 600, ink === '#3b2a00' ? '#ffe27a' : ink); x.font = `600 40px Barlow,${FONT}`; x.fillStyle = 'rgba(255,255,255,.85)'; x.fillText(sub, W / 2, 874);
  for (const [y, h] of [[0, 62], [H - 62, 62]]) { x.fillStyle = 'rgba(0,0,0,.22)'; x.fillRect(0, y, W, h); for (let i = 0; i < W; i += 14) { x.fillStyle = 'rgba(255,255,255,.16)'; x.fillRect(i, y, 5, h); } }
  x.globalCompositeOperation = 'destination-out'; for (const y of [0, H]) for (let i = 0; i < 28; i++) { x.beginPath(); x.moveTo(i * 25, y); x.lineTo(i * 25 + 25, y); x.lineTo(i * 25 + 12.5, y ? H - 15 : 15); x.fill(); }
  const T = new THREE.CanvasTexture(c); T.colorSpace = THREE.SRGBColorSpace; T.anisotropy = 8; return T;
}
function foilNormal() {   // folds in the foil: long ones from the two welded ends, small dents in the middle
  const K = .56, W = Math.round(256 * K), H = Math.round(366 * K), h = new Float32Array(W * H); let s = 3; const r = () => (s = (s * 16807) % 2147483647) / 2147483647; const F = Array.from({ length: 34 }, () => ({ x: r() * W, w: (3 + r() * 9) * K, k: (r() - .4) * 1.5 * K, l: (30 + r() * 80) * K, e: r() > .5, t: (r() - .5) * .35 })), N = Array.from({ length: 26 }, () => ({ x: r() * W, y: r() * H, a: r() * 3.14, l: (20 + r() * 50) * K, w: (5 + r() * 12) * K, k: (r() - .5) * .9 * K }));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { let v = 0; for (const f of F) { const d = f.e ? y : H - y; if (d > f.l) continue; const q = (x - f.x - d * f.t) / f.w; if (q * q < 9) v += f.k * Math.exp(-q * q) * (1 - d / f.l); } for (const n of N) { const dx = x - n.x, dy = y - n.y, u = dx * Math.cos(n.a) + dy * Math.sin(n.a), w = -dx * Math.sin(n.a) + dy * Math.cos(n.a), q = w / n.w, p = u / n.l; if (q * q < 9 && p * p < 4) v += n.k * Math.exp(-q * q - p * p * 2); } h[y * W + x] = v; }
  const [c, x] = canvas(W, H), I = x.createImageData(W, H); for (let y = 0; y < H; y++) for (let i = 0; i < W; i++) { const a = h[y * W + Math.max(0, i - 1)] - h[y * W + Math.min(W - 1, i + 1)], b = h[Math.max(0, y - 1) * W + i] - h[Math.min(H - 1, y + 1) * W + i], n = V(a * 1.4, -b * 1.4, 1).normalize(), o = (y * W + i) * 4; I.data[o] = n.x * 127 + 128; I.data[o + 1] = n.y * 127 + 128; I.data[o + 2] = n.z * 127 + 128; I.data[o + 3] = 255; } x.putImageData(I, 0, 0); return new THREE.CanvasTexture(c);
}

// ---------- the scene ----------
// opt: { colors, name, sub, golo: url, reduced }. Returns the steps of the opening, see the end.
let MOVES = null;
const PY = 1.36;   // the middle of the pack, metres above the floor
export async function startPack(host, opt) {
  const el = document.createElement('canvas'); let R;
  try { R = new THREE.WebGLRenderer({ canvas: el, antialias: true, alpha: !!opt.manual, powerPreference: 'high-performance' }); } catch { throw new Error('webgl'); }
  Object.assign(el.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', touchAction: 'none' });
  const weak = (navigator.hardwareConcurrency || 8) <= 4 || (navigator.deviceMemory || 8) <= 3; let dpr = Math.min(devicePixelRatio || 1, weak ? 1.5 : 2), lite = 0; R.setPixelRatio(dpr); R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.05; R.outputColorSpace = THREE.SRGBColorSpace; R.setClearColor(0x020806);
  if (!opt.manual) window.GZFPS?.(R, 'Pack');
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(40, 1, .05, 60), kept = [], keep = o => (kept.push(o), o), GL = keep(glowTex()), SM = keep(smokeTex()); scene.fog = new THREE.FogExp2(0x020806, .055);
  let dead = false, raf = 0, T = 0, tint = C('#8fe8bb'), want = C('#8fe8bb'), power = .5, powerTo = .5, shake = 0, jobs = [];
  const every = f => (jobs.push(f), () => (jobs = jobs.filter(x => x !== f)));   // f(dt, seconds) is called for every picture, until it returns true
  const run = (dur, f) => new Promise(ok => { let t = 0; if (opt.reduced) dur = Math.min(dur, .15); const stop = every(dt => { t += dt; f(cl(t / dur), t); if (t >= dur) { stop(); ok(); } }); });

  // light for the foil: soft boxes around it, seen only as reflections
  { const e = new THREE.Scene(), box = (c, k, w, h, x, y, z) => { const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ color: C(c).multiplyScalar(k), side: THREE.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); e.add(m); }; e.background = C('#0a1c14'); box('#ffffff', 9, 1.2, 6, -4, 1, 3); box('#cfe6ff', 5, .8, 6, 4.4, 0, 2); box('#ffffff', 4, 6, 1, 0, 5, 1); box('#ffe9b0', 3, 5, .8, 0, -4, 2); box('#ffffff', 6, .5, 5, 1.6, 0, 5); const p = new THREE.PMREMGenerator(R); scene.environment = keep(p.fromScene(e, .03).texture); p.dispose(); e.traverse(m => { m.geometry?.dispose(); m.material?.dispose(); }); }
  const key = new THREE.DirectionalLight(0xfff4e2, 1.6); key.position.set(-1.5, 3, 4); const hemi = new THREE.HemisphereLight(0xdfeaff, 0x16301f, .5), rimL = new THREE.SpotLight(0xffffff, 0, 14, .9, .6, 1.2), rimR = new THREE.SpotLight(0xffffff, 0, 14, .9, .6, 1.2), face = new THREE.SpotLight(0xfff0dc, 0, 12, .55, .7, 1.2);
  rimL.position.set(-2, 3.2, -5.4); rimR.position.set(2, 3.2, -5.4); face.position.set(-.9, 2.6, 4.2); for (const l of [rimL, rimR, face]) { l.target.position.set(0, 1.2, 0); scene.add(l, l.target); } scene.add(key, hemi);

  // the tunnel: frames of light, the same again below the floor as a reflection
  const tun = new THREE.Group(), frames = [], FW = 1.75, FH = 3.1, bar = keep(new THREE.BoxGeometry(1, 1, 1)); scene.add(tun);
  for (let i = 0; i < 9; i++) { const m = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, fog: true })), g = new THREE.Group(), mk = (w, h, x, y) => { const b = new THREE.Mesh(bar, m); b.scale.set(w, h, .05); b.position.set(x, y, 0); g.add(b); }; mk(.035, FH, -FW, FH / 2); mk(.035, FH, FW, FH / 2); mk(FW * 2, .035, 0, FH); g.position.z = .6 - i * 1.25; const f = g.clone(); f.scale.y = -1; tun.add(g, f); frames.push(m); }
  const floor = new THREE.Mesh(keep(new THREE.PlaneGeometry(14, 30)), keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, uniforms: { c: { value: tint } }, vertexShader: 'varying vec3 w; void main(){ vec4 p = modelMatrix * vec4(position, 1.); w = p.xyz; gl_Position = projectionMatrix * viewMatrix * p; }', fragmentShader: 'uniform vec3 c; varying vec3 w; void main(){ float d = clamp((1.5 - w.z) / 10., 0., 1.), l = exp(-w.x * w.x * .9) * (.03 + .1 * d); gl_FragColor = vec4(vec3(.004, .018, .011) + c * l, mix(.86, .0, smoothstep(.55, 1., d))); }' }))); floor.rotation.x = -Math.PI / 2; floor.position.z = -8; floor.renderOrder = -2; scene.add(floor);
  const add = (tex, o = {}) => keep(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, ...o }));
  const core = new THREE.Sprite(add(GL, { opacity: .5, fog: false, depthTest: false })); core.renderOrder = -3; core.position.set(0, 1.5, -9.5); core.scale.setScalar(7); scene.add(core);
  const halo = new THREE.Sprite(add(GL, { opacity: .25, fog: false })); halo.position.set(0, 1.25, -.4); halo.scale.setScalar(3.4); scene.add(halo);
  const smoke = Array.from({ length: 12 }, (_, i) => { const s = new THREE.Sprite(add(SM, { opacity: .12, rotation: i * 1.7, fog: false })); s.position.set((i % 4 - 1.5) * 1.1, .25 + (i % 3) * .3, .4 - i * .55); s.scale.setScalar(2 + (i % 3) * .7); s.userData = { x: s.position.x, k: .2 + (i % 5) * .08, p: i * 2.1 }; scene.add(s); return s; });
  // two rows of moving lights from above
  const beamG = keep(new THREE.CylinderGeometry(.03, .62, 5, 20, 1, true)); beamG.translate(0, -2.5, 0); const beamM = keep(new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, side: THREE.DoubleSide, uniforms: { c: { value: tint }, k: { value: .2 } }, vertexShader: 'varying float y; varying vec3 n, e; void main(){ y = uv.y; vec4 p = modelViewMatrix * vec4(position, 1.); n = normalize(normalMatrix * normal); e = normalize(-p.xyz); gl_Position = projectionMatrix * p; }', fragmentShader: 'uniform vec3 c; uniform float k; varying float y; varying vec3 n, e; void main(){ float f = pow(abs(dot(n, e)), 1.6); gl_FragColor = vec4(c * f * pow(y, 1.5) * k, 1.); }' }));
  const beams = Array.from({ length: 6 }, (_, i) => { const m = new THREE.Mesh(beamG, beamM); m.position.set((i % 2 ? 1 : -1) * (1.2 + (i >> 1) * .15), 3.6, -.8 - (i >> 1) * 2); scene.add(m); return m; });
  // dust in the air, sparks, and paper that falls after a good card
  const pts = (n, size, mat = {}) => { const g = keep(new THREE.BufferGeometry()), p = new Float32Array(n * 3).fill(-99); g.setAttribute('position', new THREE.BufferAttribute(p, 3)); const m = keep(new THREE.PointsMaterial({ size, map: GL, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, color: tint, ...mat })), o = new THREE.Points(g, m); o.frustumCulled = false; scene.add(o); return { p, m, a: g.attributes.position, v: new Float32Array(n * 3), n }; };
  const dust = pts(90, .022, { opacity: .7 }); for (let i = 0; i < dust.n; i++) dust.p.set([(Math.random() - .5) * 3, Math.random() * 3, 1.6 - Math.random() * 5], i * 3);
  const sp = pts(260, .05); let spLife = new Float32Array(sp.n), spI = 0;
  const spark = (x, y, z, vx, vy, vz, life) => { const i = spI = (spI + 1) % sp.n; sp.p.set([x, y, z], i * 3); sp.v.set([vx, vy, vz], i * 3); spLife[i] = life; };
  const burst = (n, x, y, z, f = 2.6) => { for (let i = 0; i < n; i++) { const a = Math.random() * 6.28, u = Math.random() * 2 - 1, q = Math.sqrt(1 - u * u), s = f * (.35 + Math.random()); spark(x, y, z, Math.cos(a) * q * s, u * s + .6, Math.sin(a) * q * s, .7 + Math.random() * .9); } };
  const N = 120, paperM = keep(new THREE.MeshStandardMaterial({ side: THREE.DoubleSide, roughness: .45, metalness: .25 })), paper = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(.045, .07)), paperM, N), PA = Array.from({ length: N }, () => ({ p: V(0, -9, 0), v: V(), r: V(), w: V() })), M4 = new THREE.Matrix4(), QQ = new THREE.Quaternion(), EE = new THREE.Euler(), ONE = V(1, 1, 1); paper.frustumCulled = false; paper.visible = false; scene.add(paper);
  let paperOn = 0; const confetti = cols => { PA.forEach((q, i) => { const s = i % 2 ? 1 : -1; q.p.set(s * (.75 + Math.random() * .2), .1, .9); q.v.set(-s * (.4 + Math.random() * 1.5), 3.2 + Math.random() * 2.6, (Math.random() - .5) * 1.2); q.r.set(Math.random() * 6, Math.random() * 6, 0); q.w.set(4 + Math.random() * 8, 3 + Math.random() * 6, 0); paper.setColorAt(i, C(cols[i % cols.length])); }); paper.instanceColor.needsUpdate = true; paper.visible = true; paperOn = 5; };

  // ---------- the pack ----------
  const pack = new THREE.Group(), NX = 40, NY = 56, uP = { value: 0 }, uFly = { value: 0 }; pack.position.set(0, PY, 1.35); scene.add(pack);
  const [golo] = await Promise.all([opt.golo ? picture(opt.golo) : null, Promise.race([document.fonts?.load(`800 40px "Barlow Condensed"`, 'GOLAZO ' + opt.name.toUpperCase()), new Promise(ok => setTimeout(ok, 700))]).catch(() => 0)]); if (dead) return null; const map = keep(packTex(opt.colors, opt.name, opt.sub, golo)), nor = keep(foilNormal()); await breath();
  const LINE = 'float cutAt(float u){ return ' + CUT.toFixed(3) + ' + .004 * sin(u * 61.) + .003 * sin(u * 143. + 1.7); }\n';
  const foil = (part, side) => { const m = keep(new THREE.MeshStandardMaterial({ map, normalMap: nor, normalScale: new THREE.Vector2(.9, .9), metalness: .72, roughness: .3, envMapIntensity: 1.15, alphaTest: .5, side: THREE.DoubleSide }));
    m.onBeforeCompile = s => { Object.assign(s.uniforms, { uP, uFly }); const U = side ? '(1. - uv.x)' : 'uv.x', curl = part ? `float pf = smoothstep(0., .34, uP * 1.36 - ${U}), an = ${side ? '' : '-'}pf * 2.1; vec3 o = vec3(0., ${((CUT - .5) * PH).toFixed(4)}, 0.); float ca = cos(an), sa = sin(an);` : '';
      s.vertexShader = 'uniform float uP, uFly; varying vec2 vQ;\n' + s.vertexShader.replace('#include <beginnormal_vertex>', '#include <beginnormal_vertex>\n vQ = vec2(' + U + ', uv.y);' + (part ? curl + ' objectNormal.yz = mat2(ca, sa, -sa, ca) * objectNormal.yz;' : '')).replace('#include <begin_vertex>', '#include <begin_vertex>\n' + (part ? 'transformed -= o; transformed.yz = mat2(ca, sa, -sa, ca) * transformed.yz; transformed.y += pf * .03; transformed += o;' : 'float op = smoothstep(.0, .3, uP * 1.3 - ' + U + ') * smoothstep(.55, .86, uv.y); transformed.z += op * .035;'));
      s.fragmentShader = 'varying vec2 vQ;\n' + LINE + s.fragmentShader.replace('#include <map_fragment>', `if (vQ.y ${part ? '<' : '>'} cutAt(vQ.x)) discard;\n #include <map_fragment>\n if (!gl_FrontFacing) diffuseColor.rgb = vec3(.75, .78, .8);`); };
    m.customProgramCacheKey = () => 'pk' + part + side; return m; };
  const shell = side => { const g = keep(new THREE.PlaneGeometry(PW, PH, NX, NY)), p = g.attributes.position; for (let i = 0; i < p.count; i++) { const u = p.getX(i) / PW * 2, v = p.getY(i) / PH * 2, e = ss(1, .86, Math.abs(v)), b = Math.pow(Math.max(0, 1 - Math.pow(Math.abs(u), 2.4)), .62) * e * (.72 + .28 * (1 - v * v)); p.setZ(i, .085 * b); p.setX(i, p.getX(i) * (1 - .035 * e * (1 - .3 * v * v))); } g.computeVertexNormals(); return g; };
  const FG = shell(0), strip = new THREE.Group(), body = new THREE.Group(); pack.add(strip, body);
  for (const part of [0, 1]) for (const side of [0, 1]) { const m = new THREE.Mesh(FG, foil(part, side)); if (side) m.rotation.y = Math.PI; (part ? strip : body).add(m); }
  // light that comes out of the tear
  const leakU = { p: uP, c: { value: tint }, k: { value: 0 }, t: { value: 0 } }, leak = new THREE.Mesh(keep(new THREE.PlaneGeometry(PW * 1.5, 1.5)), keep(new THREE.ShaderMaterial({ uniforms: leakU, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, vertexShader: 'varying vec2 q; void main(){ q = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.); }', fragmentShader: 'uniform vec3 c; uniform float p, k, t; varying vec2 q; float h(float x){ return fract(sin(x * 91.7) * 4375.5); } float n(float x){ float i = floor(x); return mix(h(i), h(i + 1.), smoothstep(0., 1., fract(x))); } void main(){ float x = (q.x - .5) * 1.5, y = q.y, u = (x / (1. + y * .55)) + .5, on = smoothstep(0., .06, u) * smoothstep(1., .94, u) * smoothstep(0., .12, p * 1.15 - u); float r = .35 + .65 * n(u * 13. + t * .9) * n(u * 29. - t * 1.3 + 4.); float a = on * k * smoothstep(0., .02, y) * (exp(-y * 26.) * 2.4 + r * pow(1. - y, 2.4) * .95); gl_FragColor = vec4(mix(c, vec3(1.), .55 * exp(-y * 14.)) * a, 1.); }' }))); leak.position.set(0, (CUT - .5) * PH + .74, .01); pack.add(leak);
  const edge = new THREE.Sprite(add(GL, { opacity: 0, fog: false })); edge.scale.setScalar(.34); pack.add(edge);

  // ---------- camera and the loop ----------
  const eye = V(0, 1.3, 4.05), at = V(0, 1.25, 0), eyeTo = eye.clone(), atTo = at.clone(); let camK = 3.2;
  const size = () => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; R.setSize(w, h, false); cam.aspect = w / h; cam.fov = w / h < .56 ? 2 * Math.atan(Math.tan(.349) * .56 / (w / h) * .96) * 57.3 : 40; cam.updateProjectionMatrix(); };
  const ro = new ResizeObserver(size);
  let sway = 1, lean = V(), leanTo = V(), pulse = 0;
  function step(dt) {
    T += dt; for (const f of [...jobs]) f(dt);
    tint.lerp(want, 1 - Math.exp(-dt * 7)); power += (powerTo - power) * (1 - Math.exp(-dt * 6)); pulse = Math.max(0, pulse - dt * 2.2);
    frames.forEach((m, i) => { const w = .5 + .5 * Math.sin(T * 3.1 + i * .85), k = (.16 + .9 * power * (.3 + .7 * w * w) + pulse * 1.6 * ss(1, 0, Math.abs(i / 9 - (1 - pulse)) * 2.2)); m.color.copy(tint).multiplyScalar(k); });
    core.material.color.copy(tint); core.material.opacity = .16 + .3 * power + pulse * .35; halo.material.color.copy(tint); beamM.uniforms.k.value = .08 + .26 * power + pulse * .22; dust.m.color.copy(tint);
    beams.forEach((b, i) => { b.rotation.z = (i % 2 ? -1 : 1) * (.32 + .22 * Math.sin(T * .9 + i)) * (1 + .3 * power); b.rotation.x = .16 * Math.sin(T * .7 + i * 2); });
    for (const s of smoke) { s.position.x = s.userData.x + Math.sin(T * .15 + s.userData.p) * .5; s.material.rotation += dt * .04; s.material.color.copy(tint); s.material.opacity = .03 + s.userData.k * .13 * (.4 + power); }
    for (let i = 0; i < dust.n; i++) { const j = i * 3; dust.p[j + 1] += dt * (.04 + (i % 5) * .02); dust.p[j] += Math.sin(T * .6 + i) * dt * .03; if (dust.p[j + 1] > 3) dust.p[j + 1] = 0; } dust.a.needsUpdate = true;
    let any = false; for (let i = 0; i < sp.n; i++) if (spLife[i] > 0) { any = true; const j = i * 3; spLife[i] -= dt; sp.v[j + 1] -= 3.4 * dt; const d = Math.exp(-dt * 1.3); for (let k = 0; k < 3; k++) { sp.v[j + k] *= d; sp.p[j + k] += sp.v[j + k] * dt; } if (sp.p[j + 1] < 0) { sp.p[j + 1] = .01; sp.v[j + 1] *= -.35; } if (spLife[i] <= 0) sp.p[j + 1] = -99; } if (any) sp.a.needsUpdate = true;
    if (paperOn > 0) { paperOn -= dt; PA.forEach((q, i) => { q.v.y -= 4.2 * dt; const d = Math.exp(-dt * (q.v.y < 0 ? 2.6 : .9)); q.v.multiplyScalar(d); q.p.addScaledVector(q.v, dt); q.p.x += Math.sin(T * 3 + i) * dt * .12; q.r.addScaledVector(q.w, dt); M4.compose(q.p, QQ.setFromEuler(EE.set(q.r.x, q.r.y, 0)), ONE); paper.setMatrixAt(i, M4); }); paper.instanceMatrix.needsUpdate = true; if (paperOn <= 0) paper.visible = false; }
    lean.lerp(leanTo, 1 - Math.exp(-dt * 9)); if (pack.visible && sway) { pack.rotation.y = Math.sin(T * .9) * .34 * sway + lean.x; pack.rotation.x = Math.sin(T * 1.3) * .06 * sway + lean.y; pack.rotation.z = Math.sin(T * .7) * .03 * sway; pack.position.y = PY + Math.sin(T * 1.7) * .018 * sway; }
    leakU.t.value = T; edge.material.color.copy(tint);
    const k = 1 - Math.exp(-dt * camK); eye.lerp(eyeTo, k); at.lerp(atTo, k); shake *= Math.exp(-dt * 6); cam.position.set(eye.x + (Math.random() - .5) * shake, eye.y + (Math.random() - .5) * shake, eye.z); cam.lookAt(at);
  }
  let last = 0, slow = 0, seen = 0; const loop = now => { if (dead) return; raf = requestAnimationFrame(loop); const ms = last ? now - last : 16; last = now; step(cl(ms / 1000, 0, .05)); R.render(scene, cam);
    if (ms < 400 && ++seen > 20) { slow = slow * .95 + ms * .05; if (slow > 30 && (dpr > 1 || lite < 2)) { if (dpr > 1) { dpr = Math.max(1, dpr - .5); R.setPixelRatio(dpr); size(); } else if (++lite) smoke.forEach((s, i) => { s.visible = lite < 2 && i % 3 === 0; }); slow = 16; seen = 0; } } };   // a slow phone gets a slightly softer picture instead of a jerky one

  // ---------- the star comes out ----------
  const men = {};
  const fetchMan = (id, look, kit, role, flag) => (men[id] ||= (() => { const m = { P: null }; m.wait = (async () => { try {
    await loadPlayers(); if (dead) return null; await breath(); await warmPlayers(R); const badge = flag ? await Promise.race([badgeOf(flag), new Promise(ok => setTimeout(ok, 800, null))]).catch(() => null) : null; if (dead) return null;
    const P = makePlayer(look, kit, { role, badge }); await breath(); MOVES ||= makeMoves(rigOf()); await breath(); P.jog = MOVES.run(role === 'gk' ? 'fists' : 'plane'); await breath();
    P.root.visible = true; scene.add(P.root); try { await R.compileAsync(scene, cam); } catch {} P.root.visible = false; if (dead) { P.dispose(); return null; } return (m.P = P);
  } catch (e) { if (opt.manual) console.error('man ' + e.stack); return null; } })(); return m; })()).wait;
  const label = (txt, px, col) => { const [c, x] = canvas(768, 384); x.font = `800 ${px}px ${FONT}`; const w = x.measureText(txt).width; if (w > 660) x.font = `800 ${px * 660 / w}px ${FONT}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.shadowColor = col; x.shadowBlur = 60; x.fillStyle = col; x.globalAlpha = .75; x.fillText(txt, 384, 200); x.fillText(txt, 384, 200); x.globalAlpha = 1; x.shadowBlur = 14; x.fillStyle = '#fff'; x.fillText(txt, 384, 200); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(1.5, .75), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false, fog: false })); m.userData.t = t; return m; };
  const drop = m => { m.removeFromParent(); m.geometry.dispose(); m.userData.t?.dispose(); m.material.map?.dispose(); m.material.dispose(); };
  async function flagMesh(svg) {
    const i = await picture('data:image/svg+xml;utf8,' + encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="600" height="400" viewBox="0 0 30 20" preserveAspectRatio="none">${svg}</svg>`)), [c, x] = canvas(600, 400); if (i) x.drawImage(i, 0, 0, 600, 400); const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace;
    const u = { t: { value: 0 }, map: { value: t }, o: { value: 1 } }, m = new THREE.Mesh(new THREE.PlaneGeometry(1.05, .7, 44, 28), new THREE.ShaderMaterial({ uniforms: u, side: THREE.DoubleSide, transparent: true, vertexShader: 'uniform float t; varying vec2 q; varying float s; float w(vec2 p){ return (.045 * sin(p.x * 7.5 - t * 5.2 + p.y * 2.) + .02 * sin(p.x * 14. - t * 7.4 + p.y * 5.)) * (.35 + .65 * p.x); } void main(){ q = uv; vec3 p = position; p.z += w(uv); float dx = (w(uv + vec2(.01, 0.)) - w(uv)) / .0105, dy = (w(uv + vec2(0., .01)) - w(uv)) / .007; vec3 n = normalize(vec3(-dx, -dy, 1.)); s = dot(n, normalize(vec3(-.55, .5, .75))); gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.); }', fragmentShader: 'uniform sampler2D map; uniform float o; varying vec2 q; varying float s; void main(){ vec3 c = texture2D(map, q).rgb; gl_FragColor = vec4(c * (.3 + .95 * s) + pow(max(s, 0.), 14.) * .22, o); }' })); m.userData = { t, u }; return m;
  }

  // ---------- from here on: what the page calls ----------
  let skipped = false; const waits = new Set(), skipNow = () => { skipped = true; for (const f of [...waits]) f(); }; const pause = s => skipped ? Promise.resolve() : new Promise(ok => { let t = 0; const done = () => { stop(); waits.delete(done); ok(); }, stop = every(dt => { if ((t += dt) >= s) done(); }); waits.add(done); });
  size(); ro.observe(host); step(.001); el.style.opacity = 0; el.style.transition = 'opacity .35s'; host.prepend(el);
  await breath(); try { await R.compileAsync(scene, cam); } catch {} if (dead) return null;
  R.render(scene, cam); el.style.opacity = 1; if (!opt.manual) raf = requestAnimationFrame(loop);
  const api = {
    // the pack flies in and waits. fx(what, value) lets the page play sounds and shake the phone
    async come() { pack.visible = true; const y0 = -.9; await run(.85, k => { const e = back(k); pack.scale.setScalar(mix(.35, 1, e)); pack.position.z = mix(-3.2, 1.35, e); pack.rotation.y = (1 - k) * 5.4; sway = 0; pack.position.y = PY + y0 * Math.pow(1 - k, 3); }); sway = 1; T = 0; },
    // he tears the top off with his finger, from either side; a tap (or the button) does it for him. Resolves when the pack is open
    tear(fx) {
      return new Promise(ok => {
        let p0 = null, best = 0, over = false; const W = () => host.clientWidth, put = v => { v = cl(v); if (v > best) { if (Math.floor(v * 16) > Math.floor(best * 16)) { fx?.('rip', v); const e = edge.position; pack.updateMatrixWorld(); const w = V(e.x, e.y, e.z).applyMatrix4(pack.matrixWorld); for (let i = 0; i < 5; i++) spark(w.x, w.y, w.z, (Math.random() - .5) * .9, .5 + Math.random() * 1.1, .4 + Math.random() * .6, .35 + Math.random() * .4); } best = v; } uP.value = best; leakU.k.value = .25 + best * 1.1; edge.position.set((best - .5) * PW * .96, (CUT - .5) * PH, .03); edge.material.opacity = best > 0 && best < 1 ? 1 : 0; powerTo = .4 + best * .55; shake = Math.max(shake, best * .008); };
        const auto = async () => { if (over) return; over = true; off(); const from = best; sway = .25; await run(.62 * (1 - from) + .08, k => put(mix(from, 1, k * k * (3 - 2 * k)))); finish(); };
        const finish = async () => { over = true; off(); edge.material.opacity = 0; leakU.k.value = 1.9; fx?.('open'); const v = V(.9, 1.7, 1.1), g = strip.position; run(.9, (k, t) => { g.set(v.x * t, v.y * t - 2.6 * t * t, v.z * t); strip.rotation.set(-t * 5, t * 3, t * 4); if (k === 1) strip.visible = false; }); shake = .05; await run(.34, k => { const e = 1 + k * k * .16; pack.scale.setScalar(e); leakU.k.value = 1.9 + k * 3; sway = 0; }); ok(); };
        const X = e => (e.touches?.[0] || e).clientX, down = e => { p0 = { x: X(e), b: best, m: 0 }; sway = .2; }, move = e => { if (!p0 || over) return; const d = X(e) - p0.x; p0.m = Math.max(p0.m, Math.abs(d)); leanTo.x = d / W() * .5; put(p0.b + Math.abs(d) / (W() * .52)); if (best >= .93) { put(1); finish(); } }, up = () => { if (!p0 || over) return; const m = p0.m; p0 = null; leanTo.set(0, 0, 0); if (m < 10 || best > .55) auto(); else { const b = best; best = 0; run(.3, k => { if (over || p0) return; const v = b * (1 - k); uP.value = v; leakU.k.value = v; edge.material.opacity = 0; }); powerTo = .5; sway = 1; } };
        const off = () => { host.removeEventListener('pointerdown', down); removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); leanTo.set(0, 0, 0); };
        host.addEventListener('pointerdown', down); addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up); api.auto = auto;
      });
    },
    // white light, the pack falls away
    async blast() { burst(110, 0, 1.55, 1.3, 3); pulse = 1; shake = .1; powerTo = 1; await run(.5, k => { const e = k * k; body.position.set(0, -2.6 * e, .2 * k); body.rotation.set(k * 1.3, k * .5, 0); leakU.k.value = 5 * ss(.45, 0, k); }); pack.visible = false; powerTo = .55; },
    // the colour of the next card; sparks and paper for the good ones
    glow(hex, k = .8, flash = true) { want.set(hex); powerTo = k; if (flash) { pulse = 1; shake = .05; burst(k > .8 ? 90 : 34, 0, 1.25, .7, k > .8 ? 3.4 : 2.2); } },
    calm() { want.set('#8fe8bb'); powerTo = .4; }, confetti,
    fetchMan,
    // flag, position, rating, then the man himself. Every step can be skipped with a tap
    async walkout({ id, flag, pos, rating, hex, pic, look, kit, role }, fx) {
      skipped = false; const man = look ? fetchMan(id, look, kit, role, flag) : null, made = []; want.set('#0b1f16'); powerTo = .04; halo.material.opacity = .05; fx?.('dark'); await pause(.4);
      const F = await flagMesh(flag); made.push(F); scene.add(F); F.position.set(0, 1.45, 1.1); const wave = every(dt => { F.userData.u.t.value += dt; }), hits = [];
      const slam = async (m, y, z, s) => { made.push(m); hits.push(m); scene.add(m); m.position.set(0, y, z); fx?.('hit'); shake = .05; pulse = .8; burst(20, 0, y, z - .1, 1.8); await run(.34, k => { const e = back(k); m.scale.setScalar(mix(3, s, e)); m.material.opacity = ss(0, .4, k); }); };
      want.set(hex); powerTo = .75; fx?.('flag'); pulse = 1; await Promise.race([run(.55, k => { const e = back(k); F.scale.set(mix(.2, 1, e), mix(.2, 1, e), 1); F.rotation.y = (1 - k) * -1.5; F.userData.u.o.value = ss(0, .3, k); }), pause(.55)]); await pause(.5);
      if (!skipped) { run(.4, k => { const e = ss(0, 1, k); F.position.y = mix(1.45, 1.86, e); F.scale.setScalar(mix(1, .56, e)); }); await pause(.12); await slam(label(pos, 250, hex), 1.4, 1.15, .95); await pause(.3); }
      if (!skipped) { await slam(label(String(rating), 330, hex), .92, 1.2, 1.12); await pause(.55); }
      if (!skipped) { powerTo = .1; want.set('#10271c'); fx?.('dark'); run(.35, k => { for (const m of hits) { m.material.opacity = 1 - k; m.scale.multiplyScalar(1 + k * .06); } F.userData.u.o.value = 1 - k; F.position.y += .01; }); await pause(.3); }
      const P = skipped ? null : man ? await Promise.race([man, pause(1.4).then(() => men[id].P)]) : null;
      if (!skipped) {
        const lit = (r, f) => { rimL.color.set(hex); rimR.color.set(hex); rimL.intensity = rimR.intensity = r; face.intensity = f * 3 * EX; key.intensity = 1.9 * f * EX; hemi.intensity = .02 + .2 * f * EX; }, EX = P ? [.8, .86, .92, .98, 1.05, 1.2, 1.4, 1.6][P.look.s] || 1 : 1; lit(170, 0); key.position.set(-2.4, 2.7, 2.1); core.material.opacity = 1;
        if (P) {   // he runs out of the light, dark at first, then the lamps in front go on and he celebrates
          const env = scene.environmentIntensity; scene.environmentIntensity = .015; P.root.visible = true; P.root.rotation.set(0, 0, 0); const a = P.mixer.clipAction(P.jog); a.reset().play(); a.timeScale = .72; const z0 = -4.1, z1 = .5, dur = (z1 - z0) / (MOVES.RUN_V * .72); camK = 2.2; eyeTo.set(.35, 1.12, 4.2); atTo.set(0, 1.18, 0); fx?.('steps'); let front = 0, turnY = 0; const lay = every(dt => { P.mixer.update(dt); P.root.updateMatrixWorld(true); const l = P.bones.LeftArm.getWorldPosition(V()), q = P.bones.RightArm.getWorldPosition(V()), h = P.bones.Hips.getWorldPosition(V());
            turnY -= Math.atan2(-(l.z - q.z), l.x - q.x) * front * (1 - Math.exp(-dt * 7)); P.root.rotation.y = turnY; P.root.position.x -= h.x * front * (1 - Math.exp(-dt * 6)); });   // whatever the move does, his chest and face stay towards us
          want.set(hex); powerTo = .5; await Promise.race([run(dur, k => { P.root.position.set(0, 0, mix(z0, z1, k)); if (Math.random() < .3) spark((Math.random() - .5) * 1.2, .02, P.root.position.z - .3, 0, .5, 0, .5); }), pause(dur)]);
          if (!skipped) { front = 1; P.root.position.z = z1; const b = P.mixer.clipAction(P.clips.celebrate); b.reset(); b.time = 1.05; b.timeScale = .85; b.setLoop(THREE.LoopOnce); b.clampWhenFinished = true; a.crossFadeTo(b, .28, false); b.play(); P.mood?.(1.1, .3); fx?.('light'); pulse = 1; shake = .08; powerTo = 1; eyeTo.set(-.16, 1.44, 2.95); atTo.set(0, 1.44, .4); camK = 3; run(.3, k => { lit(mix(170, 90, k), k); scene.environmentIntensity = mix(.015, env * .2, k); }); burst(60, 0, .3, .2, 3); fountains(1.6); await pause(1.9); }
          lay(); P.dispose(); delete men[id].P; scene.environmentIntensity = env;
        } else if (pic) {   // no time for the 3D man: his portrait comes out of the light instead
          const i = await picture(pic); if (i && !skipped) { const [cv, cx] = canvas(400, 400); cx.drawImage(i, 0, 0, 400, 400); cx.globalCompositeOperation = 'destination-out'; const gr = cx.createLinearGradient(0, 270, 0, 392); gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(1, '#000'); cx.fillStyle = gr; cx.fillRect(0, 270, 400, 130); const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; const m = new THREE.Mesh(new THREE.PlaneGeometry(1.25, 1.25), new THREE.MeshBasicMaterial({ map: t, transparent: true, color: 0, fog: false, toneMapped: false })); m.userData.t = t; made.push(m); scene.add(m); want.set(hex); powerTo = .8; fx?.('steps'); await Promise.race([run(1.2, k => { m.position.set(0, mix(1.1, 1.25, k), mix(-3, .9, ss(0, 1, k))); m.material.opacity = ss(0, .3, k); }), pause(1.2)]); if (!skipped) { fx?.('light'); pulse = 1; shake = .07; powerTo = 1; fountains(1.4); run(.35, k => m.material.color.setScalar(k)); await pause(1.3); } }
        }
        rimL.intensity = rimR.intensity = face.intensity = 0; key.position.set(-1.5, 3, 4); key.intensity = 1.6; hemi.intensity = .5;
      }
      wave(); made.forEach(drop); halo.material.opacity = .25; eyeTo.set(0, 1.3, 4.05); atTo.set(0, 1.25, 0); eye.copy(eyeTo); at.copy(atTo); camK = 3.2; want.set(hex); powerTo = .9;
    },
    skip: skipNow,
    hide() { pack.visible = false; },
    pack, frame(dt = .033, n = 1) { for (let i = 0; i < n; i++) step(dt); R.render(scene, cam); }, R, scene, cam,
    stop() { if (dead) return; dead = true; cancelAnimationFrame(raf); ro.disconnect(); skipNow(); for (const m of Object.values(men)) m.P?.dispose(); if (Object.keys(men).length) releasePlayers(); kept.forEach(o => o.dispose?.()); paper.dispose(); R.dispose(); R.forceContextLoss(); el.remove(); },
  };
  function fountains(sec) { let t = 0; const stop = every(dt => { t += dt; for (const s of [-1, 1]) for (let i = 0; i < 2; i++) spark(s * .85, .02, .3, (Math.random() - .5) * .5, 3.2 + Math.random() * 1.8, (Math.random() - .5) * .4, .7 + Math.random() * .3); if (t > sec) stop(); }); }
  pack.visible = false; return api;
}
