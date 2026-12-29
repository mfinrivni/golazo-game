// Golazo · the 3D stadium: full pitch, stands built row by row, a crowd that reacts, roof, floodlights and LED boards.
// Penalty 3D plays in the full stadium; the Stadium screen shows the player's own ground, which grows with its level (1-8).
// Everything is drawn in code (no image files), so it loads fast and costs nothing to host.
import * as THREE from '/vendor/three/three.module.min.js';
import { mergeGeometries } from '/vendor/three/addons/utils/BufferGeometryUtils.js';

// The pitch runs from our goal line (z = 0) to the far one (z = 105), touchlines at x = ±34.
export const PITCH = { L: 105, W: 68 };
const R0 = 12, IN_X = 40, IN_N = -7, IN_S = 112, CX = IN_X - R0, CN = IN_N + R0, CS = IN_S - R0;   // where the stands start
const CENTER = new THREE.Vector3(0, 0, PITCH.L / 2);

// What each stadium level has (seats grow 5,000 → 85,000 on the Stadium screen)
const PLAN = [
  { lower: 7, corners: false, upper: 0, roof: '', towers: true },
  { lower: 10, corners: false, upper: 0, roof: '', towers: true },
  { lower: 13, corners: false, upper: 0, roof: '', towers: true },
  { lower: 16, corners: true, upper: 0, roof: '', towers: true },
  { lower: 19, corners: true, upper: 0, roof: 'sides', towers: true },
  { lower: 21, corners: true, upper: 10, roof: 'straight', towers: true, screen: true },
  { lower: 23, corners: true, upper: 15, roof: 'all', screen: true },
  { lower: 24, corners: true, upper: 20, roof: 'all', screen: true, ribbon: true },
];
const SEGS = [
  { id: 'N', line: true, a: [-CX, IN_N], b: [CX, IN_N], n: [0, -1] },
  { id: 'NE', c: [CX, CN], a0: -Math.PI / 2, a1: 0 },
  { id: 'E', line: true, a: [IN_X, CN], b: [IN_X, CS], n: [1, 0], side: true },
  { id: 'SE', c: [CX, CS], a0: 0, a1: Math.PI / 2 },
  { id: 'S', line: true, a: [CX, IN_S], b: [-CX, IN_S], n: [0, 1] },
  { id: 'SW', c: [-CX, CS], a0: Math.PI / 2, a1: Math.PI },
  { id: 'W', line: true, a: [-IN_X, CS], b: [-IN_X, CN], n: [-1, 0], side: true },
  { id: 'NW', c: [-CX, CN], a0: Math.PI, a1: Math.PI * 1.5 },
];
const at = (s, u, t) => s.line
  ? [s.a[0] + (s.b[0] - s.a[0]) * u + s.n[0] * t, s.a[1] + (s.b[1] - s.a[1]) * u + s.n[1] * t]
  : [s.c[0] + Math.cos(s.a0 + (s.a1 - s.a0) * u) * (R0 + t), s.c[1] + Math.sin(s.a0 + (s.a1 - s.a0) * u) * (R0 + t)];
const segLen = (s, t) => (s.line ? Math.hypot(s.b[0] - s.a[0], s.b[1] - s.a[1]) : Math.abs(s.a1 - s.a0) * (R0 + t));

export function seeded(k) { let x = k >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
export function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
const hex = c => '#' + new THREE.Color(c).getHexString();
const mix = (a, b, k) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();
export const glowTexture = () => canvasTex(128, 128, g => { const gr = g.createRadialGradient(64, 64, 2, 64, 64, 64); gr.addColorStop(0, 'rgba(255,251,230,1)'); gr.addColorStop(0.18, 'rgba(255,247,215,.55)'); gr.addColorStop(1, 'rgba(255,247,215,0)'); g.fillStyle = gr; g.fillRect(0, 0, 128, 128); });

// ---------- pitch ----------
// Real grass (opts.turf: a picture of blades, 1.4 m wide): mown in stripes that look light or dark depending on where you stand, a little worn on the spot and in the goal mouth.
// The white lines are paint on the same blades.
function turfMat(turf, paint) {
  const m = new THREE.MeshStandardMaterial({ map: turf, roughness: paint ? 0.85 : 0.96, ...(paint ? { polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 } : {}) });
  m.onBeforeCompile = s => {
    s.vertexShader = 'varying vec3 vW;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n vW = (modelMatrix * vec4(position, 1.)).xyz;');
    s.fragmentShader = 'varying vec3 vW;\n' + s.fragmentShader.replace('#include <map_fragment>', `
      { vec2 g = vW.xz; vec3 a = texture2D(map, g / 1.4).rgb, b = texture2D(map, g / 11.3 + .37).rgb; float l = dot(a, vec3(.3, .6, .1)) / .145, big = dot(b, vec3(.3, .6, .1)) / .145, away = distance(cameraPosition, vW);
        ${paint ? 'diffuseColor.rgb = vec3(.86, .88, .84) * mix(.62 + .38 * clamp(l, 0., 1.5), 1., smoothstep(6., 22., away));' : `
        float band = sin(g.y * 3.14159 / 5.5) + (l - 1.) * .1, s = smoothstep(-.05, .05, band) * 2. - 1.; vec3 v = normalize(cameraPosition - vW);
        vec3 c = a * (.8 + .2 * big) * (1. + s * .2 * clamp(v.z * 1.5, -1., 1.));
        float w = exp(-dot(g - vec2(0., 11.), g - vec2(0., 11.)) * 1.6) * .5 + exp(-pow(g.x / 2.6, 2.) - pow((g.y - .5) / .8, 2.)) * .55; w *= smoothstep(.55, 1.5, 2.1 - l * .75 + (big - 1.) * 1.5);
        c = mix(c, vec3(.24, .185, .085) * (.55 + .45 * l), clamp(w, 0., .7)); diffuseColor.rgb = c;`} }`);
  };
  m.customProgramCacheKey = () => (paint ? 'gz-paint' : 'gz-turf'); return m;
}
function buildPitch(group, team, turf) {
  const grass = turf ? null : canvasTex(256, 512, (g, w, h) => {
    g.fillStyle = '#2f8f4c'; g.fillRect(0, 0, w, h / 2); g.fillStyle = '#287f43'; g.fillRect(0, h / 2, w, h / 2);
    const r = seeded(3); for (let i = 0; i < 7000; i++) { g.fillStyle = `rgba(${r() < 0.5 ? '0,0,0' : '255,255,255'},${(r() * 0.06).toFixed(3)})`; g.fillRect(r() * w, r() * h, 2, 2); }
  }, [80 / 8, 119 / 10.5]);
  if (grass) grass.anisotropy = 8;
  const pitch = new THREE.Mesh(new THREE.PlaneGeometry(80, 119), turf ? turfMat(turf) : new THREE.MeshStandardMaterial({ map: grass, roughness: 0.95 }));
  pitch.rotation.x = -Math.PI / 2; pitch.position.set(0, 0, (IN_N + IN_S) / 2); pitch.receiveShadow = true; group.add(pitch);
  const outer = new THREE.Mesh(new THREE.PlaneGeometry(700, 700), new THREE.MeshStandardMaterial({ color: 0x141b1f, roughness: 1 }));
  outer.rotation.x = -Math.PI / 2; outer.position.set(0, -0.02, CENTER.z); group.add(outer);
  // white lines as real geometry, so they stay sharp at any distance
  const W = 0.12, parts = [];
  const line = (x1, z1, x2, z2) => { const l = Math.hypot(x2 - x1, z2 - z1), g = new THREE.PlaneGeometry(l + W, W); g.rotateX(-Math.PI / 2); g.rotateY(-Math.atan2(z2 - z1, x2 - x1)); g.translate((x1 + x2) / 2, 0, (z1 + z2) / 2); parts.push(g); };
  const arc = (x, z, r, a0, a1) => { const g = new THREE.RingGeometry(r - W / 2, r + W / 2, 48, 1, a0, a1 - a0); g.rotateX(-Math.PI / 2); g.translate(x, 0, z); parts.push(g); };   // angle a: point (cos a, -sin a) in x/z
  const spot = (x, z, r = 0.15) => { const g = new THREE.CircleGeometry(r, 20); g.rotateX(-Math.PI / 2); g.translate(x, 0, z); parts.push(g); };
  const hw = PITCH.W / 2, L = PITCH.L;
  line(-hw, 0, hw, 0); line(-hw, L, hw, L); line(-hw, 0, -hw, L); line(hw, 0, hw, L); line(-hw, L / 2, hw, L / 2);
  arc(0, L / 2, 9.15, 0, Math.PI * 2); spot(0, L / 2, 0.2);
  for (const [z0, dir] of [[0, 1], [L, -1]]) {
    const z = d => z0 + dir * d;
    line(-20.16, z(0), -20.16, z(16.5)); line(20.16, z(0), 20.16, z(16.5)); line(-20.16, z(16.5), 20.16, z(16.5));
    line(-9.16, z(0), -9.16, z(5.5)); line(9.16, z(0), 9.16, z(5.5)); line(-9.16, z(5.5), 9.16, z(5.5));
    spot(0, z(11)); const a = Math.acos(5.5 / 9.15);   // the "D": the part of the circle round the spot outside the box
    if (dir > 0) arc(0, z(11), 9.15, -Math.PI / 2 - a, -Math.PI / 2 + a); else arc(0, z(11), 9.15, Math.PI / 2 - a, Math.PI / 2 + a);
    for (const s of [-1, 1]) { const st = dir > 0 ? (s > 0 ? Math.PI : -Math.PI / 2) : (s > 0 ? Math.PI / 2 : 0); arc(s * hw, z0, 1, st, st + Math.PI / 2); }
  }
  const lines = new THREE.Mesh(mergeGeometries(parts), turf ? turfMat(turf, true) : new THREE.MeshStandardMaterial({ color: 0xf4f6f2, roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -4 }));
  lines.position.y = 0.004; lines.receiveShadow = true; group.add(lines);
  // corner flags
  const poleM = new THREE.MeshStandardMaterial({ color: 0xf2f2f2, roughness: 0.5 }), flagM = new THREE.MeshStandardMaterial({ color: team, roughness: 0.8, side: THREE.DoubleSide });
  for (const x of [-hw, hw]) for (const z of [0, L]) {
    const p = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 1.5, 6), poleM); p.position.set(x, 0.75, z); group.add(p);
    const f = new THREE.Mesh(new THREE.PlaneGeometry(0.36, 0.26), flagM); f.position.set(x + (x > 0 ? -0.18 : 0.18), 1.36, z); group.add(f);
  }
}

// A plain goal (posts, bar, net) for the far end; Penalty 3D builds its own moving net for the near goal.
function staticGoal(group, z0, dir) {
  const GW = 7.32, GH = 2.44, r = 0.06, white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 });
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GH + r, 10), white); p.position.set(s * (GW / 2 + r), (GH + r) / 2, z0); group.add(p); }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GW + 4 * r, 10), white); bar.rotation.z = Math.PI / 2; bar.position.set(0, GH + r, z0); group.add(bar);
  const pts = [], D = 2 * dir, hw = GW / 2;
  for (let i = 0; i <= 18; i++) { const x = -hw + i * GW / 18; pts.push(x, 0, z0 + D, x, GH * 0.8, z0 + D, x, GH * 0.8, z0 + D, x, GH, z0); }
  for (let j = 0; j <= 6; j++) { const y = j * GH * 0.8 / 6; pts.push(-hw, y, z0 + D, hw, y, z0 + D); }
  for (const s of [-1, 1]) for (let j = 0; j <= 5; j++) { const y = j * GH / 5; pts.push(s * hw, y, z0, s * hw, Math.min(y, GH * 0.8), z0 + D); }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
  group.add(new THREE.LineSegments(g, new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.5 })));
}

// ---------- crowd: thousands of fans as camera-facing cut-outs, animated on the GPU ----------
const VARS = 16, FRAMES = 3, CW = 48, CH = 136;   // 16 kinds of fan × (arms down, arms up, hands on head)
function fanAtlas(team, away) {
  const r = seeded(29), skins = ['#f1c7a5', '#d9a37f', '#b27a55', '#7a4a2e', '#5a3420'], hairs = ['#1d1612', '#3b2a1e', '#6b4a2b', '#b08a4a', '#2b2b2b'];
  const light = new THREE.Color(team).getHSL({}).l > 0.6, stripe2 = light ? '#1b2430' : '#ffffff';
  const looks = [];
  for (let v = 0; v < VARS; v++) {
    const shirt = v < 7 ? team : v < 9 ? 'stripes' : v < 11 ? '#f4f5f2' : v === 11 ? '#20252b' : v === 12 ? '#4b5560' : v === 13 ? '#27406b' : v === 14 ? away : '#8a2b2b';
    looks.push({ shirt, skin: skins[Math.floor(r() * skins.length)], hair: hairs[Math.floor(r() * hairs.length)], hat: v === 2 || v === 9 ? 'beanie' : v === 12 ? 'cap' : '', scarf: v === 1 || v === 4 || v === 8 || v === 15, legs: r() < 0.6 ? '#2b3a55' : '#25272b' });
  }
  return canvasTex(CW * 8, CH * 6, g => {
    for (let v = 0; v < VARS; v++) for (let f = 0; f < FRAMES; f++) {
      const k = v * FRAMES + f, ox = (k % 8) * CW, oy = Math.floor(k / 8) * CH, L = looks[v];
      g.save(); g.translate(ox, oy); g.lineCap = 'round'; g.lineJoin = 'round';
      const cloth = L.shirt === 'stripes' ? team : L.shirt;
      const arm = (pts, w = 6.5) => { g.strokeStyle = cloth; g.lineWidth = w; g.beginPath(); g.moveTo(...pts[0]); for (const p of pts.slice(1, -1)) g.lineTo(...p); g.stroke();
        g.strokeStyle = L.skin; g.lineWidth = w - 1.5; g.beginPath(); const a = pts[pts.length - 2], b = pts[pts.length - 1]; g.moveTo((a[0] + b[0]) / 2, (a[1] + b[1]) / 2); g.lineTo(...b); g.stroke();
        g.fillStyle = L.skin; g.beginPath(); g.arc(b[0], b[1], 3.2, 0, 7); g.fill(); };
      // legs and shoes
      g.fillStyle = L.legs; g.fillRect(14, 74, 9, 54); g.fillRect(25, 74, 9, 54); g.fillStyle = '#16181b'; g.fillRect(12, 126, 11, 8); g.fillRect(25, 126, 11, 8);
      // arms behind the body when down
      if (f === 0) { arm([[13, 31], [9, 52], [10, 72]]); arm([[35, 31], [39, 52], [38, 72]]); }
      // body
      g.fillStyle = cloth; g.beginPath(); g.roundRect(11, 25, 26, 52, [8, 8, 3, 3]); g.fill();
      if (L.shirt === 'stripes') { g.fillStyle = stripe2; for (const x of [15, 22, 29]) g.fillRect(x, 27, 3.5, 49); }
      const sh = g.createLinearGradient(0, 25, 0, 77); sh.addColorStop(0, 'rgba(255,255,255,.12)'); sh.addColorStop(1, 'rgba(0,0,0,.28)'); g.fillStyle = sh; g.beginPath(); g.roundRect(11, 25, 26, 52, [8, 8, 3, 3]); g.fill();
      // neck, head, hair, hat
      g.fillStyle = L.skin; g.fillRect(20.5, 19, 7, 8); g.beginPath(); g.arc(24, 14, 8.5, 0, 7); g.fill();
      g.fillStyle = L.hair; g.beginPath(); g.arc(24, 13, 8.7, Math.PI * 1.05, Math.PI * 1.95); g.fill();
      if (L.hat === 'beanie') { g.fillStyle = team; g.beginPath(); g.arc(24, 12, 9, Math.PI, 0); g.fill(); g.fillStyle = stripe2; g.fillRect(15, 10, 18, 3); }
      if (L.hat === 'cap') { g.fillStyle = '#1b1b1b'; g.beginPath(); g.arc(24, 12, 9, Math.PI, 0); g.fill(); g.fillRect(14, 10, 22, 3); }
      if (L.scarf && f !== 1) { g.fillStyle = team; g.fillRect(16, 25, 16, 5); g.fillStyle = stripe2; g.fillRect(20, 25, 3, 5); g.fillRect(26, 25, 3, 5); }
      // arms up / hands on head drawn over the body
      if (f === 1) {
        arm([[14, 31], [8, 16], [6, 3]]); arm([[34, 31], [40, 16], [42, 3]]);
        if (L.scarf) { g.fillStyle = team; g.fillRect(4, 0, 40, 6); g.fillStyle = stripe2; for (let x = 8; x < 42; x += 8) g.fillRect(x, 0, 3.5, 6); }
      }
      if (f === 2) { arm([[14, 31], [4, 22], [15, 8]]); arm([[34, 31], [44, 22], [33, 8]]); }
      g.restore();
    }
  });
}
const CROWD_VS = `
uniform float uT, uEx, uGroan, uWave, uWaveAmp; uniform vec3 uCam;
attribute vec4 aPos; attribute vec4 aD;
varying vec2 vUv; varying float vShade;
#include <common>
#include <fog_pars_vertex>
void main() {
  float ph = aD.x * 6.2831853;
  vec2 tc = uCam.xz - aPos.xz; vec2 f = tc / max(length(tc), 0.001);
  vec3 right = vec3(f.y, 0.0, -f.x);
  float hop = uEx * (0.1 + 0.22 * fract(aD.x * 7.13)) * max(0.0, sin(uT * (8.0 + 3.0 * fract(aD.x * 3.7)) + ph));
  float bob = 0.02 * sin(uT * 1.6 + ph);
  float wv = uWaveAmp * smoothstep(0.03, 0.0, abs(fract(aD.z - uWave + 0.5) - 0.5));
  float rnd = fract(sin(floor(uT * 0.35 + aD.x * 17.0) * 12.9898 + aD.x * 78.233) * 43758.5453);
  float up = max(step(0.5, uEx * (0.6 + 0.4 * sin(uT * 5.0 + ph * 3.0))), step(0.4, wv));
  up = max(up, step(0.982, rnd));
  float head = step(0.45, uGroan * fract(aD.x * 13.37 + 0.3) * 1.5) * (1.0 - up);
  float frame = up > 0.5 ? 1.0 : (head > 0.5 ? 2.0 : 0.0);
  vec3 p = aPos.xyz + right * (position.x * 0.6 * aPos.w) + vec3(0.0, position.y * 1.7 * aPos.w + hop + bob + wv * 0.55, 0.0);
  float cell = floor(aD.y + 0.5) * 3.0 + frame, col = mod(cell, 8.0), row = floor(cell / 8.0);
  vUv = vec2((col + uv.x) / 8.0, 1.0 - (row + 1.0 - uv.y) / 6.0);
  vShade = aD.w;
  vec4 mvPosition = viewMatrix * vec4(p, 1.0);
  gl_Position = projectionMatrix * mvPosition;
  #include <fog_vertex>
}`;
const CROWD_FS = `
uniform sampler2D uMap; uniform float uLight;
varying vec2 vUv; varying float vShade;
#include <common>
#include <fog_pars_fragment>
void main() {
  vec4 c = texture2D(uMap, vUv);
  if (c.a < 0.45) discard;
  gl_FragColor = vec4(c.rgb * vShade * uLight, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
  #include <fog_fragment>
}`;
const FLASH_VS = `
uniform float uT, uFlash, uPx; attribute float aPh; varying float vA;
void main() {
  float r = fract(sin(floor(uT * 12.0) * 3.17 + aPh * 91.7) * 43758.5453);
  vA = uFlash * step(0.93, r);
  gl_PointSize = vA > 0.0 ? 11.0 * uPx : 0.0;
  gl_Position = projectionMatrix * viewMatrix * vec4(position, 1.0);
}`;
const FLASH_FS = `varying float vA; void main() { vec2 d = gl_PointCoord - 0.5; float a = smoothstep(0.5, 0.0, length(d)) * vA; if (a < 0.02) discard; gl_FragColor = vec4(vec3(1.0, 0.98, 0.92) * a * 2.0, a); }`;

// ---------- the stadium ----------
export function buildStadium(scene, opts = {}) {
  const lvl = Math.max(1, Math.min(8, opts.level || 8)), P = PLAN[lvl - 1];
  const team = hex(opts.team || '#2f7de1'), seatCol = hex(opts.seats || opts.team || '#2f7de1'), away = opts.away || (new THREE.Color(team).getHSL({}).h > 0.5 && new THREE.Color(team).getHSL({}).h < 0.75 ? '#e8453c' : '#2f7de1');
  const density = opts.density ?? 1, rnd = seeded(opts.seed || 7), disposables = [];
  const group = new THREE.Group(); scene.add(group);
  if (opts.sky !== false) {
    scene.background = canvasTex(4, 256, (g, w, h) => { const gr = g.createLinearGradient(0, 0, 0, h); gr.addColorStop(0, '#02050b'); gr.addColorStop(0.55, '#081320'); gr.addColorStop(1, '#16262b'); g.fillStyle = gr; g.fillRect(0, 0, w, h); });
    scene.fog = opts.fog === false ? null : new THREE.Fog(0x0b141b, 90, 320);
    const sp = [], sr = seeded(5); for (let i = 0; i < 500; i++) { const a = sr() * Math.PI * 2, e = 0.12 + sr() * 1.35, R = 420; sp.push(Math.cos(a) * Math.cos(e) * R, Math.sin(e) * R, CENTER.z + Math.sin(a) * Math.cos(e) * R); }
    const sg = new THREE.BufferGeometry(); sg.setAttribute('position', new THREE.Float32BufferAttribute(sp, 3));
    group.add(new THREE.Points(sg, new THREE.PointsMaterial({ color: 0xffffff, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.65, fog: false })));
  }
  if (opts.pitch !== false) buildPitch(group, team, opts.turf);
  for (const g of opts.goals || []) staticGoal(group, g === 'N' ? 0 : PITCH.L, g === 'N' ? -1 : 1);

  // profile of one stand, measured outwards (t) and up (y) from the front wall
  const D1 = 0.85, H1 = 0.4, Y0 = 1.25, D2 = 0.8, H2 = 0.52;
  const lowTop = Y0 + P.lower * H1, lowBack = P.lower * D1;
  const U0t = lowBack - 2.5, gapY = lowTop + 0.9, U0y = lowTop + 3.4;
  const top = P.upper ? U0y + P.upper * H2 : lowTop, back = P.upper ? U0t + P.upper * D2 : lowBack;
  const roofY = top + 5.5, roofFront = back * 0.42;
  const rows = [];
  for (let i = 0; i < P.lower; i++) rows.push({ t: i * D1, y: Y0 + i * H1, d: D1, h: H1 });
  for (let i = 0; i < P.upper; i++) rows.push({ t: U0t + i * D2, y: U0y + i * H2, d: D2, h: H2, up: true });
  const roofOn = s => P.roof === 'all' || (P.roof === 'straight' && s.line) || (P.roof === 'sides' && s.side);
  const segOn = s => s.line || P.corners;

  // geometry is gathered per material, then built once
  const bins = {}; const bin = k => (bins[k] ||= { pos: [], uv: [], col: [] });
  const C = new THREE.Color();
  function ribbon(k, s, a, b, color, uvLen = 1, vSpan = 1) {   // a, b = [t, y]: a strip running the length of the segment
    const n = s.line ? 1 : 14, L = segLen(s, (a[0] + b[0]) / 2), B = bin(k); C.set(color || '#ffffff'); if (k === 'ribbon') { const one = uvLen / ribbonTex.userData.reps; uvLen = ribbonTex.userData.reps * L / Math.max(1, Math.round(L / one)); }   // whole names on every part of the stand: no name is cut where two parts meet
    for (let i = 0; i < n; i++) {
      const u0 = i / n, u1 = (i + 1) / n, A0 = at(s, u0, a[0]), A1 = at(s, u1, a[0]), B0 = at(s, u0, b[0]), B1 = at(s, u1, b[0]);
      const q = [[A0, a[1], u0, 0], [B0, b[1], u0, vSpan], [B1, b[1], u1, vSpan], [A0, a[1], u0, 0], [B1, b[1], u1, vSpan], [A1, a[1], u1, 0]];
      for (const [p, y, u, v] of q) { B.pos.push(p[0], y, p[1]); B.uv.push(u * L / uvLen, v); B.col.push(C.r, C.g, C.b); }
    }
  }
  function cap(s, u) {   // closes the end of a stand that has no corner next to it
    const B = bin('concrete'); C.set('#3b434a');
    const poly = [[0, 0], [0, Y0]]; for (const r of rows) if (!r.up) poly.push([r.t, r.y + r.h], [r.t + r.d, r.y + r.h]);
    poly.push([back, top + 1.2], [back, 0]);
    const P0 = poly[poly.length - 1];
    for (let i = 0; i < poly.length - 2; i++) for (const [t, y] of [P0, poly[i], poly[i + 1]]) { const p = at(s, u, t); B.pos.push(p[0], y, p[1]); B.uv.push(0, 0); B.col.push(C.r, C.g, C.b); }
  }
  const ribbonText = opts.ribbonText || 'GOLAZO DAILY';
  const ribbonTex = (() => {   // name ★ name ★ … drawn so the end joins the start without a cut
    const font = '800 40px "Barlow Condensed", Arial Narrow, sans-serif', m = document.createElement('canvas').getContext('2d'); m.font = font;
    const items = [ribbonText.toUpperCase(), '★'], gap = 30, cyc = items.reduce((a, x) => a + m.measureText(x).width + gap, 0), reps = Math.max(1, Math.round(1024 / cyc));
    const tx = canvasTex(Math.ceil(cyc * reps), 64, (g, w, h) => {
      g.fillStyle = '#05070a'; g.fillRect(0, 0, w, h); g.font = font; g.textBaseline = 'middle'; const cols = [team === '#ffffff' ? '#ffd23f' : team, '#f4f7f2'];
      let x = gap / 2, i = 0; for (let r = 0; r < reps; r++) for (const it of items) { g.fillStyle = it === '★' ? '#ffd23f' : cols[i++ % 2]; g.fillText(it, x, h / 2 + 2); x += m.measureText(it).width + gap; }
    });
    tx.wrapS = THREE.RepeatWrapping; tx.userData.len = tx.image.width / 64 * (U0y - gapY); tx.userData.reps = reps; return tx;
  })();
  const concrete = '#596168', riser = '#3c444b', dark = '#262c31', ribbonLen = ribbonTex.userData.len;
  for (const s of SEGS) {
    if (!segOn(s)) continue;
    ribbon('concrete', s, [0, 0], [0, Y0], mix(team, '#1b2328', 0.55));
    for (const r of rows) { ribbon('concrete', s, [r.t, r.y], [r.t, r.y + r.h], riser); ribbon('seats', s, [r.t, r.y + r.h], [r.t + r.d, r.y + r.h], null, 0.58); }
    if (P.upper) {
      ribbon('concrete', s, [lowBack, lowTop], [lowBack, gapY], dark);
      ribbon('concrete', s, [U0t, gapY], [lowBack, gapY], '#30373d');
      ribbon(P.ribbon ? 'ribbon' : 'concrete', s, [U0t, gapY], [U0t, U0y], P.ribbon ? null : mix(team, '#20272c', 0.35), ribbonLen);
    }
    ribbon('concrete', s, [back, top], [back, top + 1.2], concrete);
    ribbon('concrete', s, [back + 0.4, top + 1.2], [back + 0.4, 0], '#2d3439');
    if (roofOn(s)) {
      ribbon('concrete', s, [back, top + 1.2], [back + 0.6, roofY], '#2d3439');
      ribbon('roof', s, [back + 0.6, roofY], [roofFront, roofY + 2.2], null, 6);
      ribbon('fascia', s, [roofFront, roofY + 2.2], [roofFront, roofY + 0.6], null);
      ribbon('lamps', s, [roofFront - 0.05, roofY + 1.05], [roofFront - 0.05, roofY + 1.45], null);
    }
    if (s.line && !P.corners) { cap(s, 0); cap(s, 1); }
  }
  const seatTex = canvasTex(64, 64, (g, w, h) => {
    g.fillStyle = '#3a4147'; g.fillRect(0, 0, w, h);
    g.fillStyle = seatCol; g.beginPath(); g.roundRect(6, 4, 52, 20, 4); g.fill();       // seat back (rear of the step)
    g.fillStyle = mix(seatCol, '#000000', 0.25); g.beginPath(); g.roundRect(8, 24, 48, 16, 3); g.fill();   // seat
    g.fillStyle = 'rgba(255,255,255,.18)'; g.fillRect(8, 6, 48, 3);
  });
  seatTex.wrapS = THREE.RepeatWrapping;
  const roofTex = canvasTex(64, 64, (g, w, h) => { g.fillStyle = '#8f9aa2'; g.fillRect(0, 0, w, h); g.fillStyle = '#6d777e'; g.fillRect(0, 0, 4, h); g.fillRect(0, 30, w, 2); }); roofTex.wrapS = roofTex.wrapT = THREE.RepeatWrapping;
  const mats = {
    concrete: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide }),
    seats: new THREE.MeshStandardMaterial({ map: seatTex, roughness: 0.8, side: THREE.DoubleSide }),
    roof: new THREE.MeshStandardMaterial({ map: roofTex, roughness: 0.6, metalness: 0.15, side: THREE.DoubleSide, transparent: true, opacity: 0.62, depthWrite: false, forceSinglePass: true }),   // see-through panels, so the crowd shows from above
    fascia: new THREE.MeshStandardMaterial({ color: 0xd9dee1, roughness: 0.5, side: THREE.DoubleSide }),
    lamps: new THREE.MeshBasicMaterial({ color: 0xfff4d6, side: THREE.DoubleSide }),
    ribbon: new THREE.MeshBasicMaterial({ map: ribbonTex, side: THREE.DoubleSide }),
  };
  for (const [k, B] of Object.entries(bins)) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(B.pos, 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute(B.uv, 2));
    if (k === 'concrete') g.setAttribute('color', new THREE.Float32BufferAttribute(B.col, 3));
    g.computeVertexNormals(); const m = new THREE.Mesh(g, mats[k]); group.add(m);
  }

  // LED advertising boards round the pitch (they scroll)
  const adTex = canvasTex(2048, 64, (g, w, h) => {
    const blocks = [[team, '#ffffff', 'GOLAZO'], ['#ffd23f', '#10261a', 'GOLAZO DAILY'], ['#0d1117', '#ffd23f', '⚽ PLAY EVERY DAY'], ['#e8453c', '#ffffff', 'GOLAZO'], ['#f4f7f2', '#10261a', 'GOLAZO DAILY'], ['#2f7de1', '#ffffff', 'GOLAZO']];
    let x = 0; const bw = w / blocks.length; g.font = '800 40px "Barlow Condensed", Arial Narrow, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    for (const [bg, fg, s] of blocks) { g.fillStyle = bg; g.fillRect(x, 0, bw, h); g.fillStyle = fg; g.fillText(s, x + bw / 2, h / 2 + 2); x += bw; }
  }); adTex.wrapS = THREE.RepeatWrapping;
  const adBack = new THREE.MeshStandardMaterial({ color: 0x15191d, roughness: 0.8 });
  const boards = [[0, -4.2, 64, 0], [37.5, 52.5, 112, -Math.PI / 2], [-37.5, 52.5, 112, Math.PI / 2], [0, 109.2, 64, Math.PI]];
  const adMats = [];
  for (const [x, z, len, ry] of boards) {
    const tx = adTex.clone(); tx.needsUpdate = true; tx.repeat.set(len / 26, 1); adMats.push(tx);
    const face = new THREE.Mesh(new THREE.PlaneGeometry(len, 0.9), new THREE.MeshBasicMaterial({ map: tx, color: 0xdddddd }));
    face.position.set(x, 0.5, z); face.rotation.y = ry; group.add(face);
    const box = new THREE.Mesh(new THREE.BoxGeometry(len, 0.95, 0.12), adBack); box.position.set(x, 0.5, z); box.rotation.y = ry; box.translateZ(-0.07); group.add(box);
  }

  // floodlights: towers in the corners (smaller grounds), lamps along the roof edge (big ones)
  const glow = glowTexture(), sprites = [];
  const addGlow = (x, y, z, s, o = 1) => { const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, depthWrite: false, blending: THREE.AdditiveBlending, opacity: o, fog: false })); sp.position.set(x, y, z); sp.scale.set(s, s, 1); group.add(sp); sprites.push(sp); };
  if (P.towers) {
    const steel = new THREE.MeshStandardMaterial({ color: 0x7d8a91, roughness: 0.5, metalness: 0.4 });
    const lampFace = canvasTex(128, 80, (g, w, h) => { g.fillStyle = '#2a2f33'; g.fillRect(0, 0, w, h); for (let i = 0; i < 6; i++) for (let j = 0; j < 4; j++) { const gr = g.createRadialGradient(10 + i * 21.5, 10 + j * 20, 1, 10 + i * 21.5, 10 + j * 20, 9); gr.addColorStop(0, '#ffffff'); gr.addColorStop(1, '#fff2c0'); g.fillStyle = gr; g.beginPath(); g.arc(10 + i * 21.5, 10 + j * 20, 8, 0, 7); g.fill(); } });
    const headMats = [steel, steel, steel, steel, new THREE.MeshBasicMaterial({ map: lampFace }), steel];
    for (const s of SEGS.filter(s => !s.line)) {
      const m = (s.a0 + s.a1) / 2, d = R0 + back + 9, x = s.c[0] + Math.cos(m) * d, z = s.c[1] + Math.sin(m) * d, H = Math.max(30, top + 20);
      const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.45, 0.9, H, 8), steel); pole.position.set(x, H / 2, z); group.add(pole);
      const head = new THREE.Mesh(new THREE.BoxGeometry(7, 4.4, 0.7), headMats); head.position.set(x, H + 1.5, z); head.lookAt(CENTER.x, 0, CENTER.z); group.add(head);
      const f = new THREE.Vector3(0, 0, 1).applyQuaternion(head.quaternion).multiplyScalar(0.8);
      addGlow(x + f.x, H + 1.5 + f.y, z + f.z, 22, 0.95);
    }
  }
  if (P.roof) for (const s of SEGS) {
    if (!segOn(s) || !roofOn(s)) continue;
    const L = segLen(s, roofFront), n = Math.max(2, Math.round(L / 11));
    for (let i = 0; i < n; i++) { const p = at(s, (i + 0.5) / n, roofFront - 0.4); addGlow(p[0], roofY + 1.25, p[1], 9, 0.85); }
  }

  // big screen over the far end
  let screen = null, screenTex = null;
  if (P.screen) {
    const c = document.createElement('canvas'); c.width = 512; c.height = 224; screenTex = new THREE.CanvasTexture(c); screenTex.colorSpace = THREE.SRGBColorSpace;
    const y = (roofOn(SEGS[4]) ? roofY - 2.5 : top + 6), z = IN_S + (roofOn(SEGS[4]) ? roofFront + 1 : back + 1);
    screen = new THREE.Mesh(new THREE.PlaneGeometry(16, 7), new THREE.MeshBasicMaterial({ map: screenTex })); screen.position.set(0, y, z); screen.rotation.y = Math.PI; group.add(screen);
    const frame = new THREE.Mesh(new THREE.BoxGeometry(16.8, 7.8, 0.6), new THREE.MeshStandardMaterial({ color: 0x1a1e22, roughness: 0.6 })); frame.position.set(0, y, z + 0.35); group.add(frame);
    if (!roofOn(SEGS[4])) { const leg = new THREE.Mesh(new THREE.BoxGeometry(0.6, y, 0.6), frame.material); leg.position.set(0, y / 2, z + 0.4); group.add(leg); }
  }
  function setScreen(big, small = '') {
    if (!screenTex) return; const g = screenTex.image.getContext('2d'), w = 512, h = 224;
    g.fillStyle = '#04070a'; g.fillRect(0, 0, w, h); g.fillStyle = team; g.fillRect(0, 0, w, 10); g.fillRect(0, h - 10, w, 10);
    g.textAlign = 'center'; g.textBaseline = 'middle'; g.fillStyle = '#ffffff';
    g.font = `800 ${big.length > 12 ? 58 : 86}px "Barlow Condensed", Arial Narrow, sans-serif`; g.fillText(big, w / 2, small ? 92 : h / 2 + 4, w - 30);
    if (small) { g.fillStyle = '#ffd23f'; g.font = '700 46px "Barlow Condensed", Arial Narrow, sans-serif'; g.fillText(small, w / 2, 165, w - 30); }
    screenTex.needsUpdate = true;
  }
  setScreen(opts.screenText || 'GOLAZO', opts.screenSmall || '');

  // the crowd
  const pos = [], dat = [], flashes = [], weights = [3, 3, 2, 3, 2, 3, 3, 2, 2, 2, 2, 2, 2, 2, 2, 1];
  const wsum = weights.reduce((a, b) => a + b, 0), pick = () => { let x = rnd() * wsum; for (let v = 0; v < VARS; v++) { x -= weights[v]; if (x <= 0) return v; } return 0; };
  for (const s of SEGS) {
    if (!segOn(s)) continue;
    for (const r of rows) {
      const tm = r.t + r.d * 0.45, L = segLen(s, tm), sp = 0.58, aisle = s.line ? 19 : 13;
      for (let x = rnd() * sp; x < L; x += sp) {
        if (x % aisle < 1.2) continue;
        const u = x / L, p = at(s, u, tm + (rnd() - 0.5) * 0.1);
        const far = opts.cheapFar && p[1] > 70 ? 0.55 : 1;
        if (rnd() > 0.93 * density * far) continue;
        const seated = rnd() < 0.3, sc = 0.92 + rnd() * 0.16;
        const under = roofOn(s) && tm > roofFront + 1 ? 0.72 : 1, ht = 1 - 0.22 * ((r.y + r.h) / Math.max(12, top));
        pos.push(p[0], r.y + r.h - (seated ? 0.5 : 0.02), p[1], sc);
        dat.push(rnd(), pick(), (Math.atan2(p[1] - CENTER.z, p[0]) / (Math.PI * 2) + 1) % 1, (0.82 + rnd() * 0.18) * under * ht);
        if (rnd() < 0.035) flashes.push(p[0], r.y + r.h + 1.5, p[1]);
      }
    }
  }
  const quad = new THREE.PlaneGeometry(1, 1); quad.translate(0, 0.5, 0);
  // opts.sectors: the crowd in that many slices round the pitch, so the phone only works on the fans the camera can see. Inside a slice they stand in
  // mixed order: a weak phone may leave some out (crowdSize) without an empty block of seats.
  const parts = [], nf = pos.length / 4, crowdGeo = list => {
    const cg = new THREE.InstancedBufferGeometry(), n = list ? list.length : nf; cg.index = quad.index; cg.setAttribute('position', quad.getAttribute('position')); cg.setAttribute('uv', quad.getAttribute('uv'));
    let P = new Float32Array(pos), D = new Float32Array(dat); if (list) { P = new Float32Array(n * 4); D = new Float32Array(n * 4); list.forEach((q, i) => { for (let c = 0; c < 4; c++) { P[i * 4 + c] = pos[q * 4 + c]; D[i * 4 + c] = dat[q * 4 + c]; } }); }
    cg.setAttribute('aPos', new THREE.InstancedBufferAttribute(P, 4)); cg.setAttribute('aD', new THREE.InstancedBufferAttribute(D, 4)); cg.instanceCount = cg.userData.n = n;
    if (list) { const box = new THREE.Box3(), v = new THREE.Vector3(); for (let i = 0; i < n; i++) box.expandByPoint(v.set(P[i * 4], P[i * 4 + 1], P[i * 4 + 2])); cg.boundingSphere = box.expandByScalar(3).getBoundingSphere(new THREE.Sphere()); }
    parts.push(cg); return cg;
  };
  if (opts.sectors) {
    const S = Array.from({ length: opts.sectors }, () => []), mix = seeded(11); for (let i = 0; i < nf; i++) S[Math.min(opts.sectors - 1, Math.floor(dat[i * 4 + 2] * opts.sectors))].push(i);
    for (const l of S) { for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(mix() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } if (l.length) crowdGeo(l); }
  } else crowdGeo(null);
  const atlas = fanAtlas(team, away);
  const cu = THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uT: { value: 0 }, uEx: { value: 0 }, uGroan: { value: 0 }, uWave: { value: 0 }, uWaveAmp: { value: 0 }, uCam: { value: new THREE.Vector3() }, uMap: { value: null }, uLight: { value: opts.light ?? 0.95 } }]);
  cu.uMap.value = atlas;
  const crowdMat = new THREE.ShaderMaterial({ uniforms: cu, vertexShader: CROWD_VS, fragmentShader: CROWD_FS, fog: true, side: THREE.DoubleSide });
  for (const cg of parts) { const crowd = new THREE.Mesh(cg, crowdMat); crowd.frustumCulled = !!opts.sectors; group.add(crowd); }
  const fg = new THREE.BufferGeometry(); fg.setAttribute('position', new THREE.Float32BufferAttribute(flashes, 3));
  fg.setAttribute('aPh', new THREE.Float32BufferAttribute(flashes.filter((_, i) => i % 3 === 0).map(() => rnd()), 1));
  const fu = { uT: { value: 0 }, uFlash: { value: 0 }, uPx: { value: opts.pixelRatio || 1 } };
  const flash = new THREE.Points(fg, new THREE.ShaderMaterial({ uniforms: fu, vertexShader: FLASH_VS, fragmentShader: FLASH_FS, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
  flash.frustumCulled = false; group.add(flash);

  let ex = 0, groan = 0, fl = 0, waveOn = !!opts.wave;
  return {
    group, top, back, roofY, fans: nf, level: lvl,
    crowdSize(k) { for (const g of parts) g.instanceCount = Math.ceil(g.userData.n * k); },
    update(dt, camera) {
      cu.uT.value += dt; fu.uT.value = cu.uT.value; cu.uCam.value.copy(camera.position);
      ex = Math.max(0, ex - dt * 0.22); groan = Math.max(0, groan - dt * 0.35); fl = Math.max(0, fl - dt * 0.5);
      cu.uEx.value = Math.min(1, ex); cu.uGroan.value = Math.min(1, groan); fu.uFlash.value = Math.min(1, fl);
      cu.uWave.value = (cu.uWave.value + dt * 0.07) % 1; cu.uWaveAmp.value += ((waveOn ? 1 : 0) - cu.uWaveAmp.value) * Math.min(1, dt * 1.5);
      for (const t of adMats) t.offset.x = (t.offset.x + dt * 0.035) % 1;
      ribbonTex.offset.x = (ribbonTex.offset.x - dt * 0.02) % 1;
    },
    cheer(k = 1) { ex = Math.max(ex, 1.2 * k); fl = Math.max(fl, 1.4 * k); groan = 0; },
    groan(k = 1) { groan = Math.max(groan, 1.3 * k); ex = Math.min(ex, 0.1); },
    flash(k = 0.6) { fl = Math.max(fl, k); },
    wave(on) { waveOn = on; },
    setScreen,
    dispose() {
      group.traverse(o => { o.geometry?.dispose?.(); const m = o.material; for (const x of Array.isArray(m) ? m : m ? [m] : []) { for (const v of Object.values(x)) if (v?.isTexture) v.dispose(); x.dispose(); } });
      for (const t of [atlas, ...adMats, ribbonTex, seatTex, roofTex, glow, screenTex]) t?.dispose?.(); group.removeFromParent();
    },
  };
}

// ---------- the Stadium screen: your ground from the air, slowly circling (drag to turn it) ----------
export function view(host, o = {}) {
  const canvas = document.createElement('canvas'); canvas.className = 'st3cv'; host.innerHTML = ''; host.appendChild(canvas);
  Object.assign(canvas.style, { width: '100%', height: '100%', display: 'block', touchAction: 'pan-y' });
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true }); } catch { canvas.remove(); throw new Error('webgl'); }
  window.GZFPS?.(renderer, 'Stadium'); const px = Math.min(devicePixelRatio || 1, 2); renderer.setPixelRatio(px);
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1;
  const scene = new THREE.Scene(), camera = new THREE.PerspectiveCamera(38, 16 / 10, 1, 900);
  scene.add(new THREE.HemisphereLight(0xdfe8ff, 0x1e3d2b, 1.25));
  const key = new THREE.DirectionalLight(0xfff6e0, 2.2); key.position.set(-60, 120, 40); scene.add(key);
  let st = null, lvl = o.level || 1, ang = o.angle ?? 0.8, spin = 0.06, grow = 0, drag = null, dead = false, raf = 0, last = performance.now();
  function build(level, grew) {
    st?.dispose(); lvl = level;
    st = buildStadium(scene, { level, team: o.team, seats: o.seats, goals: ['N', 'S'], density: 0.55, pixelRatio: px, fog: false, ribbonText: o.name, screenText: (o.name || 'GOLAZO').toUpperCase(), screenSmall: o.cap || '', wave: true, light: 1.05 });
    if (grew) { grow = 1; st.cheer(1); }
  }
  build(lvl);
  const resize = () => { const w = host.clientWidth || 320, h = host.clientHeight || 200; renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix(); };
  const ro = new ResizeObserver(resize); ro.observe(host); resize();
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, a: ang }; });
  addEventListener('pointermove', mv); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  function mv(e) { if (drag) { ang = drag.a - (e.clientX - drag.x) * 0.008; spin = 0; } }
  function up() { if (drag) { drag = null; spin = 0.06; } }
  function frame(dt) {
    ang += dt * spin; grow = Math.max(0, grow - dt * 0.8);
    // fit the whole ground in the frame, a bit lower for the big bowls so you can see inside
    const half = Math.hypot((IN_S - IN_N) / 2 + st.back + 4, IN_X + st.back + 4) * (1 - lvl * 0.018), fx = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
    const d = half / (Math.min(fx, 0.75) * 0.95) * (1 + grow * 0.3), el = THREE.MathUtils.degToRad(36 - lvl * 1.2);
    camera.position.set(CENTER.x + Math.sin(ang) * Math.cos(el) * d, Math.sin(el) * d, CENTER.z + Math.cos(ang) * Math.cos(el) * d); camera.lookAt(CENTER.x, st.top * 0.25, CENTER.z);
    st.group.scale.y = 1 - 0.25 * grow * grow; st.update(dt, camera);
    renderer.render(scene, camera);
  }
  const loop = now => {
    if (dead) return; raf = requestAnimationFrame(loop);
    const dt = Math.min(0.05, (now - last) / 1000); last = now;
    if (!canvas.isConnected || canvas.offsetParent === null || document.hidden) return;   // off screen: don't draw
    frame(dt);
  };
  raf = requestAnimationFrame(loop);
  return {
    set(level, extra = {}) { Object.assign(o, extra); build(level, level > lvl || extra.grew); },
    stop() { dead = true; cancelAnimationFrame(raf); ro.disconnect(); removeEventListener('pointermove', mv); removeEventListener('pointerup', up); removeEventListener('pointercancel', up); st?.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); },
    debug: { scene, camera, renderer, get st() { return st; }, frame },
  };
}
