// Golazo · the 3D football games: penalty, free kick, goalkeeper, duel turns and goal replays. Loaded only when needed.
// The players are put together in player3d.js: every one has his own look, kit, name and number.
import * as THREE from '/vendor/three/three.module.min.js';
import { loadPlayers, makePlayer, releasePlayers, picture, randomLook, cleanLook, rigOf, warmPlayers, breath, FESTS } from './player3d.js';
import { makeMoves, undo, hand, foot, stretch, crouch, bendW, posOf, flight, ss, bump } from './moves3d.js';
import { buildStadium } from './stadium3d.js';
import { buildGolo, mergeGolo } from './golo3d.js';
import { giveLife, begin, keepMove, changes, cut, flow, plant, breathe, gaze, shift } from './life3d.js';
import { solve, place, shotRandom, tick, frame, parry, makeNet, bodyOf, readBody, makeWay, squeeze } from './ball3d.js';

let MOVES = null;   // the moves, made once
const GOAL_W = 7.32, GOAL_H = 2.44, SPOT_Z = 11, BALL_R = 0.11;
const TICK = 1 / 60;   // the ball's bounces are worked out in steps of this length, whatever the speed of the phone

// ---- the quality levels: the game finds the right one by itself ----
// px: sharpness of the picture, sh: size of the shadow picture, every: a new shadow every n-th picture, fans: how much of the crowd, s and k: how light the taker and the keeper are
const LEVELS = [
  { px: 2, sh: 1024, every: 1, fans: 1, s: 1, k: 2 },
  { px: 1.5, sh: 1024, every: 1, fans: 0.8, s: 1, k: 2 },
  { px: 1.25, sh: 512, every: 2, fans: 0.55, s: 2, k: 2 },
  { px: 1, sh: 512, every: 3, fans: 0.35, s: 2, k: 2 },
];
// From light to colour in the duel: colours stay true, only very bright spots are held back. Like three.js's own "neutral" way, but black cloth keeps its folds and the grass does not glow.
THREE.ShaderChunk.tonemapping_pars_fragment = THREE.ShaderChunk.tonemapping_pars_fragment.replace('vec3 CustomToneMapping( vec3 color ) { return color; }', `vec3 CustomToneMapping( vec3 color ) {
  color *= toneMappingExposure; float x = min(color.r, min(color.g, color.b)); color -= x < .024 ? x - 20.8 * x * x : .012; float peak = max(color.r, max(color.g, color.b)); if (peak < .76) return color;
  float d = .24, top = 1. - d * d / (peak + d - .76), g = 1. - 1. / (.15 * (peak - top) + 1.); return mix(color * top / peak, vec3(top), g); }`);
// what this phone managed last time (kept for a few days: perhaps it was only hot or low on battery)
const savedLevel = () => { try { const [v, day] = (localStorage.getItem('golazo.q') || '').split(':').map(Number); return LEVELS[v] && day > Date.now() / 864e5 - 4 ? v : null; } catch { return null; } };
const saveLevel = v => { try { localStorage.setItem('golazo.q', `${v}:${Math.floor(Date.now() / 864e5)}`); } catch {} };
function guessLevel() {   // from what the phone says about itself (iPhones say little and are quick enough)
  const ram = navigator.deviceMemory || 8, cores = /iPhone|iPad|Mac/.test(navigator.userAgent) ? 8 : navigator.hardwareConcurrency || 8;
  return ram <= 2 ? 2 : ram <= 4 || cores <= 4 ? 1 : 0;
}

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
function seeded(k) { let x = k >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

function netGeometry() {
  // The net as lines: back wall at z = -2, sloping roof, two sides
  const pts = [], hw = GOAL_W / 2, D = 2, seg = (a, b) => pts.push(...a, ...b);
  for (let i = 0; i <= 24; i++) { const x = -hw + i * GOAL_W / 24; seg([x, 0, -D], [x, GOAL_H * 0.8, -D]); seg([x, GOAL_H * 0.8, -D], [x, GOAL_H, 0]); }
  for (let j = 0; j <= 8; j++) { const y = j * GOAL_H * 0.8 / 8; seg([-hw, y, -D], [hw, y, -D]); }
  for (let j = 1; j <= 6; j++) { const k = j / 6, y = GOAL_H * 0.8 + k * GOAL_H * 0.2, z = -D + k * D; seg([-hw, y, z], [hw, y, z]); }
  for (const s of [-1, 1]) { for (let j = 0; j <= 8; j++) { const y = j * GOAL_H / 8, z = y > GOAL_H * 0.8 ? -D * (GOAL_H - y) / (GOAL_H * 0.2) : -D; seg([s * hw, y, 0], [s * hw, y, z]); }
    for (let i = 0; i <= 6; i++) { const z = -i * D / 6; seg([s * hw, 0, z], [s * hw, z > -D * 0.01 ? GOAL_H : GOAL_H * 0.8 + (z + D) / D * GOAL_H * 0.2, z]); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); g.userData.rest = new Float32Array(pts); return g;
}
function pushNet(net, x, y, a) {   // the ball pushes the net out at x, y by a metres (0: at rest)
  const p = net.geometry.attributes.position, q = p.array, r = net.geometry.userData.rest;
  for (let i = 0; i < r.length; i += 3) { const dx = r[i] - x, dy = r[i + 1] - y; q[i + 2] = r[i + 2] - a * Math.max(0, 1 - Math.sqrt(dx * dx + dy * dy) / 1.3); } p.needsUpdate = true;
}
function buildGoal(scene) {
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }), r = 0.06, hw = GOAL_W / 2 + r;
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL_H + r, 16), white); p.position.set(s * hw, (GOAL_H + r) / 2, 0); p.castShadow = true; scene.add(p); }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL_W + 4 * r, 16), white); bar.rotation.z = Math.PI / 2; bar.position.set(0, GOAL_H + r, 0); bar.castShadow = true; scene.add(bar);
  const net = new THREE.LineSegments(netGeometry(), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })); net.frustumCulled = false; scene.add(net);
  return net;
}
function ballTexture() {
  // White ball with black pentagons at the 12 corners of an icosahedron, drawn in equirectangular space
  return canvasTex(1024, 512, (g, w, h) => {
    g.fillStyle = '#f6f7f4'; g.fillRect(0, 0, w, h);
    const t = (1 + Math.sqrt(5)) / 2, V = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]];
    g.fillStyle = '#111';
    for (const [x, y, z] of V) { const l = Math.hypot(x, y, z), lat = Math.asin(y / l), lon = Math.atan2(z, x);
      for (let k = 0; k < 2; k++) { const cx = (lon / (2 * Math.PI) + 0.5) * w + (k ? (lon > 0 ? -w : w) : 0), cy = (0.5 - lat / Math.PI) * h, rr = 0.17 * h / 2.2;
        g.beginPath(); for (let i = 0; i < 5; i++) { const a = i * 2 * Math.PI / 5 - Math.PI / 2; g.lineTo(cx + Math.cos(a) * rr / Math.max(0.25, Math.cos(lat)), cy + Math.sin(a) * rr); } g.closePath(); g.fill(); } }
  });
}

// mode: 'pen' (penalties), 'fk' (free kicks with a wall), 'gk' (you keep goal), 'duel' (turns given by opts.nextKind),
// 'live' (as 'duel', but both players are here now: see liveKick), 'replay' (goals played back by themselves from opts.script).
export async function start(host, opts) {
  const mode = opts.mode || 'pen', SMOOTH = mode === 'duel' || mode === 'live';   // SMOOTH: lighter players, everything prepared before the first picture, quality by itself, the real ball of ball3d.js, the living players of life3d.js (the penalty duel first, the other games follow)
  const { api, t, color = 0x2f7de1, sfx = {}, haptic = () => {}, onEnd } = opts, onProgress = SMOOTH ? k => opts.onProgress?.(k * 0.8) : opts.onProgress;
  const best = SMOOTH ? savedLevel() : 0, Q = { v: best ?? guessLevel(), best: best ?? 0, n: 0, ms: new Float32Array(45), skip: 30, fails: [], first: null, locked: false, all: 0, late: 0, pic: 0 };
  const canvas = document.createElement('canvas'); canvas.className = 'p3cv'; host.prepend(canvas);
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' });   // fit the screen on high-res (Retina) phones too
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); } catch { canvas.remove(); throw new Error('webgl'); }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, LEVELS[Q.v].px)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = SMOOTH ? THREE.CustomToneMapping : THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;   // (neutral: shirts and skin keep their true colours)
  window.GZFPS?.(renderer, { pen: 'Penalty', fk: 'Free kick', gk: 'Goalkeeper', duel: 'Duel', live: 'Live duel', replay: 'Replay' }[mode] || mode);
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
  const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0), XV = V(1, 0, 0), ZV = V(0, 0, 1);
  const v1 = V(0, 0, 0), v2 = V(0, 0, 0), v3 = V(0, 0, 0), v4 = V(0, 0, 0), v5 = V(0, 0, 0), v6 = V(0, 0, 0);   // helpers for the code that runs in every picture (it makes no new objects)
  scene.add(new THREE.HemisphereLight(0xdde8ff, SMOOTH ? 0x55704a : 0x1e4d2b, SMOOTH ? 1.7 : 1.1));   // the soft light: the sky and the light that comes back from the grass
  const sun = new THREE.DirectionalLight(0xfff6e0, 2.6); sun.position.set(-8, 18, 16); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -4, near: 1, far: 70 }); sun.shadow.mapSize.set(LEVELS[Q.v].sh, LEVELS[Q.v].sh); sun.shadow.bias = -0.0005; scene.add(sun);
  // The strong light: the floodlights on one side of the ground. Its shadow picture covers just the part of the pitch where something happens, so shadows are sharp:
  // from the goal to the taker, and later the man who celebrates.
  const LIGHT = V(-10, 16, 3.5).normalize(), sunX = V(0, 0, 0), sunY = V(0, 0, 0), SHADE = { x: 0, z: 6.4, w: 6.6, d: 10.4, now: '' };
  if (SMOOTH) { sun.color.set(0xfff3dd); sun.intensity = 2.5; sun.shadow.normalBias = 0.015; sunX.crossVectors(UP, LIGHT).normalize(); sunY.crossVectors(LIGHT, sunX).normalize(); scene.add(sun.target); }
  function lightAt(x, z, w, d) {   // the middle and the half size of that part, in metres
    const c = sun.shadow.camera, key = `${w} ${d}`; if (SHADE.now !== key) {   // how large it is, seen from the light
      SHADE.now = key; let X = 0, Y0 = 9, Y1 = -9; for (const sx of [-w, w]) for (const sz of [-d, d]) for (const y of [0, 2.7]) { v1.set(sx, y, sz); X = Math.max(X, Math.abs(v1.dot(sunX))); Y0 = Math.min(Y0, v1.dot(sunY)); Y1 = Math.max(Y1, v1.dot(sunY)); }
      Object.assign(c, { left: -X, right: X, top: Y1, bottom: Y0, near: 5, far: 60 }); c.updateProjectionMatrix();
    }
    const px = (c.right - c.left) / sun.shadow.mapSize.x, py = (c.top - c.bottom) / sun.shadow.mapSize.y; v1.set(x, 0, z); const a = v1.dot(sunX), b = v1.dot(sunY); v1.addScaledVector(sunX, Math.round(a / px) * px - a).addScaledVector(sunY, Math.round(b / py) * py - b);   // in whole points of the shadow picture: its edges do not shimmer
    sun.target.position.copy(v1); sun.position.copy(v1).addScaledVector(LIGHT, 30); sun.target.updateMatrixWorld(); sun.updateMatrixWorld();
  }
  const title = opts.title || t('p3'), turf = SMOOTH ? new THREE.Texture() : null; if (turf) { turf.wrapS = turf.wrapT = THREE.RepeatWrapping; turf.anisotropy = 8; turf.colorSpace = THREE.SRGBColorSpace; }
  const stad = buildStadium(scene, { level: 8, team: opts.stadiumColor || color, goals: ['S'], cheapFar: true, pixelRatio: renderer.getPixelRatio(), sectors: SMOOTH ? 16 : 0, turf, screenText: title.toUpperCase(), screenSmall: '' });
  const net = buildGoal(scene), web = SMOOTH ? makeNet(net.material) : null; if (web) { net.removeFromParent(); net.geometry.dispose(); scene.add(web.mesh); }
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 16), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.45 })); ball.castShadow = true; scene.add(ball);
  // a soft white trail behind the flying ball, so the shot is easy to follow on a small screen
  // (its points are 1/60 of a second apart, so it is equally long on a fast and on a slow phone)
  const TN = 18, trailPts = Array.from({ length: TN }, () => V(0, 0, 0)), TR = { n: 0, acc: 0, last: V(0, 0, 0) }, trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TN * 2 * 3), 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TN * 2 * 4), 4));
  const idx = []; for (let i = 0; i < TN - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } trailGeo.setIndex(idx);
  const trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide, forceSinglePass: true }));
  trail.frustumCulled = false; trail.visible = false; scene.add(trail);
  function clearTrail() { TR.n = 0; TR.acc = 0; TR.last.copy(ball.position); trail.visible = false; }
  function stepTrail(on, dt) {
    if (!on && !TR.n) { TR.last.copy(ball.position); return; }
    TR.acc += dt / TICK; const k = Math.min(TN, Math.floor(TR.acc)); TR.acc -= Math.floor(TR.acc);
    for (let j = 1; j <= k; j++) {
      if (!on) { TR.n = Math.max(0, TR.n - 1); continue; }
      const l = trailPts[TN - 1]; for (let i = TN - 1; i > 0; i--) trailPts[i] = trailPts[i - 1]; trailPts[0] = l.lerpVectors(TR.last, ball.position, j / k); TR.n = Math.min(TN, TR.n + 1);
    }
    if (k) TR.last.copy(ball.position); trail.visible = TR.n > 1; if (!trail.visible) return;
    const pos = trailGeo.attributes.position, col = trailGeo.attributes.color;
    for (let i = 0; i < TN; i++) {
      const pnt = trailPts[Math.min(i, TR.n - 1)], nxt = trailPts[Math.min(i + 1, TR.n - 1)];
      v1.subVectors(pnt, nxt); if (v1.lengthSq() < 1e-8) v1.copy(i ? v3 : ZV); v3.copy(v1);
      v2.subVectors(camera.position, pnt); const side = v1.cross(v2).normalize(), w = BALL_R * 0.9 * (1 - i / TN), a = i < TR.n ? 0.5 * (1 - i / TN) : 0;
      pos.setXYZ(i * 2, pnt.x + side.x * w, pnt.y + side.y * w, pnt.z + side.z * w); pos.setXYZ(i * 2 + 1, pnt.x - side.x * w, pnt.y - side.y * w, pnt.z - side.z * w);
      col.setXYZW(i * 2, 1, 1, 1, a); col.setXYZW(i * 2 + 1, 1, 1, 1, a);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
  }

  const blades = turf && picture('grass.webp').catch(() => { const c = document.createElement('canvas'); c.width = c.height = 4; const x = c.getContext('2d'); x.fillStyle = '#4b7d31'; x.fillRect(0, 0, 4, 4); return c; });
  await loadPlayers(onProgress); if (turf) { turf.image = await blades; turf.needsUpdate = true; } await breath(); await warmPlayers(renderer);
  // opts.cast(kind, G) says who is on the pitch this turn: { shooter, keeper, wall: { kit, seed } }, each { look, kit, name, num }
  const seed = opts.seed ?? 1, castOf = (kind, G) => opts.cast?.(kind, G) || {};
  const first = castOf(mode === 'gk' ? 'gk' : mode === 'fk' ? 'fk' : 'pen', { n: 0, item: opts.script?.[0], first: true });
  const hired = (c, role, id) => { const o = { look: cleanLook(c?.look || randomLook(id)), kit: c?.kit || {}, name: c?.name || '', num: c?.num ?? '' }, P = makePlayer(o.look, o.kit, { role, name: o.name, num: o.num, lite: SMOOTH }); P.worn = JSON.stringify(o); return P; };
  const dress = (P, c, id) => {   // a new look or kit only when something really changed
    if (!c) return; const o = { look: cleanLook(c.look || randomLook(id)), kit: c.kit || {}, name: c.name || '', num: c.num ?? '' }, w = JSON.stringify(o); if (P.worn === w) return; P.worn = w;
    P.kit = o.kit; P.dress(o.look, o.kit, { name: o.name, num: o.num });
  };
  const S = hired(first.shooter, 'field', `s${seed}`), K = hired(first.keeper, 'gk', `k${seed}`);
  scene.add(S.root, K.root);
  if (SMOOTH) {   // the simple shadow bodies are only there while the shadows are drawn
    const sm = renderer.shadowMap, draw = sm.render.bind(sm); sm.autoUpdate = false;
    sm.render = (a, b, c) => { S.shade.visible = K.shade.visible = true; draw(a, b, c); S.shade.visible = K.shade.visible = false; };
  }
  // Golo, the mascot, stands on the crossbar and reacts to every shot (one model per pose, only one shown)
  const GL = { root: new THREE.Group(), poses: {}, cur: '', t0: 0, back: 0, dodge: 0 };
  GL.root.position.set(2.45, GOAL_H + 0.12, 0.02); GL.root.scale.setScalar(0.44); GL.root.rotation.y = -0.15; scene.add(GL.root);
  for (const p of ['wave', 'golazo', 'sad', 'nooo']) { let g = buildGolo(THREE, { pose: p, lite: SMOOTH ? 2 : true, noShadow: true }); if (SMOOTH) g = mergeGolo(THREE, g); g.visible = false; GL.root.add(g); GL.poses[p] = g; }
  const goloPose = p => { for (const [k, g] of Object.entries(GL.poses)) g.visible = k === p; GL.cur = p; GL.t0 = clock.elapsedTime; };
  GL.poses.wave.visible = true; GL.cur = 'wave';   // (the game clock starts further down)
  MOVES ||= makeMoves(rigOf()); const M = MOVES;
  if (SMOOTH) for (const P of [S, K]) giveLife(P, Math.min(...M.at('idle', 0, ['LeftToeBase', 'RightToeBase']).map(p => p.y)));
  const wide = P => P.root.scale.x, rnd = Math.random, pickOne = l => l[Math.floor(rnd() * l.length)];
  const turned = (P, v, yaw = P.root.rotation.y) => V(v.x * wide(P), v.y * P.root.scale.y, v.z * wide(P)).applyAxisAngle(UP, yaw);   // from a player's own space to the pitch
  const act = (ch, name, { loop = false, fade = 0.2, ts = 1, from = 0 } = {}) => {
    const a = ch.mixer.clipAction(typeof name === 'string' ? M.clip(name) : name); a.reset(); a.time = from; a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.timeScale = ts;
    if (ch.life) { if (ch.cur && ch.cur !== a) { a.play(); ch.cur.stop(); } else a.play(); changes(ch, Math.max(0.2, fade * 1.1)); ch.fresh = true; } else { if (ch.cur && ch.cur !== a) a.crossFadeFrom(ch.cur, fade, false); a.play(); }
    ch.cur = a; return a;
  };

  // ---- the free-kick wall: four different players of the other team ----
  const WALL = [];
  if (mode === 'fk' || mode === 'replay') for (let i = 0; i < 4; i++) {
    const id = `w${seed}:${i}`, w = makePlayer(randomLook(id), first.wall?.kit || {}, { few: true, num: [4, 5, 6, 8][i] }); w.id = id; w.worn = JSON.stringify(first.wall?.kit || {});
    w.root.visible = false; scene.add(w.root); WALL.push(w);
  }

  // ---- where the ball is: a penalty spot or a free-kick spot; the taker stands where his run-up starts ----
  const G = { kicks: 0, goals: 0, busy: false, res: [], dead: false, spot: V(0, BALL_R, SPOT_Z), kind: 'pen', n: 0 };
  const dirOf = sp => V(-sp.x, 0, -sp.z).normalize(), perpOf = d => V(-d.z, 0, d.x);
  const idleHip = M.at('idle', 0, ['Hips'])[0].setY(0);
  // Where he must stand so that this kick meets the ball exactly: the middle of his boot, just behind it
  function kickSpot(k, sp) {
    if (SMOOTH) {   // the side of his boot touches the back of the ball in the picture in which it leaves
      const d = dirOf(sp), pp = perpOf(d), yaw = Math.atan2(d.x, d.z), A = turned(S, k.ankle, yaw), n = turned(S, k.tip, yaw).sub(A), q = A.clone().addScaledVector(n, 0.62), near = BALL_R + 0.045, up = THREE.MathUtils.clamp(q.y - sp.y, -near * 0.8, near * 0.8);
      return sp.clone().sub(q).addScaledVector(d, -Math.sqrt(near * near - up * up)).setY(0);   // (0.62: a little in front of the middle of the boot)
    }
    const d = dirOf(sp), yaw = Math.atan2(d.x, d.z); return sp.clone().sub(turned(S, k.foot, yaw)).addScaledVector(d, -0.13).setY(0);
  }
  function placeShooter(sp) {   // a new run-up every time: how many steps, from which side, sometimes with a little stop
    const d = dirOf(sp), yaw = Math.atan2(d.x, d.z), k = M.kick(G.run); S.root.rotation.y = yaw;
    S.idleAt = kickSpot(k, sp).add(turned(S, k.hip0, yaw)).sub(turned(S, idleHip, yaw));
  }
  function boot(power) { if (SMOOTH && G.thud) return; G.thud = true; sfx.kick?.(power); }   // the sound of the kick, once
  function runUp(style, inSec = 0) {   // starts the run and tells when the ball will be struck (inSec: it must be struck that many seconds from now)
    const k = M.kick({ ...G.run, style }), ts = inSec ? THREE.MathUtils.clamp(k.hit / inSec, 0.85, 1.6) : 1, hit = k.hit / ts, to = kickSpot(k, G.spot);
    if (SMOOTH) { const hip = turned(S, k.hip0).add(to); S.slip = { to, off: S.life.hp.clone().sub(hip).setY(0), t0: clock.elapsedTime, dur: hit * 0.75 }; if (S.life.seen < 1) S.slip.off.set(0, 0, 0); }   // he starts from where he stands and is in the right place well before the strike
    S.root.position.copy(to); if (S.slip) S.root.position.add(S.slip.off); act(S, k.clip, { fade: 0.12, ts }); sfx.runup?.(hit); G.tk = clock.elapsedTime + hit; G.lead = sfx.lead?.() || 0; return hit;
  }
  function placeWall(sp, show) {
    WALL.forEach(w => (w.root.visible = show)); if (!show) return null;
    const aim = V(0, 0, 0), wd = aim.sub(V(sp.x, 0, sp.z)).normalize(), wc = V(sp.x, 0, sp.z).addScaledVector(wd, 9.15), pp = perpOf(wd);
    const yaw = Math.atan2(-wd.x, -wd.z);
    WALL.forEach((w, i) => { w.root.position.copy(wc).addScaledVector(pp, (i - 1.5) * 0.56); w.root.rotation.y = yaw; w.mixer.stopAllAction(); w.cur = null; act(w, 'idle', { loop: true, from: i * 0.37 }); w.jump = 0; w.high = 0.3 + rnd() * 0.2; w.arms = pickOne(['front', 'front', 'front', 'face', 'none']); });
    return { c: wc, d: wd, p: pp };
  }
  function fkSpot(i) {   // a different free kick each time: 19-25 m out, from the left, middle or right
    const r = seeded(9173 + i * 31 + (opts.seed || 0)), dist = 19 + r() * 6, ang = (r() * 2 - 1) * 0.42;
    return V(Math.sin(ang) * dist, BALL_R, Math.cos(ang) * dist);
  }
  const camLook = V(0, 1, 0); let camTo = null, camShake = 0, camMv = null;
  // A camera move: eases from where the camera is to a target that may move (toFn is asked every frame), rising by arc
  // metres half-way so it goes over players and the wall instead of through them, then keeps following the target.
  const ease = k => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
  // toFn(out) writes the wanted place and view into out; around(v) writes the point to circle round into v (the taker's hips: the camera never loses him).
  const TO = { pos: V(0, 0, 0), look: V(0, 0, 0) };
  function camMove(toFn, dur, arc = 0, around = null) {
    camTo = null; const c0 = around?.(V(0, 0, 0));
    camMv = { fp: camera.position.clone(), fl: camLook.clone(), toFn, t0: clock.elapsedTime, dur, arc, around, o0: c0 && camera.position.clone().sub(c0), v: CAM.v.clone(), lv: CAM.lv.clone(), yaw: CAM.yaw, tilt: CAM.tilt, wy: CAM.wy, wt: CAM.wt, turn: 0, c0 };
  }
  // The duel's camera hangs on springs: it never jumps and never stops dead. It steps forward with the run-up, flies after the ball, looks where the ball goes,
  // stays with it in the net or on its way back, and only then turns to the man.
  const CAM = { p0: V(0, 0, 0), l0: V(0, 0, 0), v: V(0, 0, 0), lv: V(0, 0, 0), p: V(0, 0, 0), l: V(0, 0, 0), b: V(0, 0, 0), jolt: 0, yaw: 0, tilt: 0, wy: 0, wt: 0 }, round = a => Math.atan2(Math.sin(a), Math.cos(a));
  function spring(x, v, to, T, dt) { const w = 2 / T, e = Math.exp(-w * dt); for (let i = 0; i < 3; i++) { const k = i ? (i > 1 ? 'z' : 'y') : 'x', d = x[k] - to[k], q = (v[k] + w * d) * dt; v[k] = (v[k] - w * q) * e; x[k] = to[k] + (d + q) * e; } }
  function followCam(now, dt) {
    const f = B.fly, gk = G.kind === 'gk', p = CAM.p.copy(CAM.p0), l = CAM.l.copy(CAM.l0), run = G.tk ? ss(G.tk - 1.1, G.tk + 0.1, now) : 0; let T = 0.5, TL = 0.4; p.z -= (gk ? 0.4 : 0.7) * run;
    if (f) {
      const go = THREE.MathUtils.clamp((SPOT_Z - ball.position.z) / SPOT_Z, 0, 1.2), s = Math.sign(f.T.x) || 1, b = CAM.b.copy(ball.position); b.x = THREE.MathUtils.clamp(b.x, -4.6, 4.6); b.y = THREE.MathUtils.clamp(b.y, 0.5, 3); b.z = Math.max(-2, b.z);
      if (gk) { p.z -= (f.after ? 1.5 : 0.5) * go; l.lerp(b, f.after ? 0.34 : 0.14 * go); T = 0.5; TL = 0.35; }   // (you choose where to dive: the picture must stay calm)
      else if (!f.after) { p.z -= 3.2 * go; p.x += s * 1.1 * go; l.lerp(b, 0.6 * Math.min(1, go * 1.7)); T = 0.34; TL = 0.24; }
      else if (f.r.result === 'goal') { p.set(s * 3.3, 1.45, 8.6); l.set(b.x * 0.94, Math.max(0.7, b.y), -1); T = 0.55; TL = 0.26; }
      else { p.set(s * 1.5, 1.6, 12.4); l.lerp(b, 0.8); T = 0.5; TL = 0.3; }
      if (!gk) { posOf(S.bones.Hips, v1); const dx = p.x - v1.x, dz = p.z - v1.z, far = Math.hypot(dx, dz); if (far < 1.7) p.x = v1.x + Math.sign(dx || s) * Math.sqrt(Math.max(0, 1.7 ** 2 - dz * dz)); }   // never through him
    }
    spring(camera.position, CAM.v, p, T, dt); spring(camLook, CAM.lv, l, TL, dt);
  }
  const camWas = V(0, 0, 0), lookWas = V(0, 0, 0);
  function eye(dt) {   // which way it looks now and how fast it turns
    const x = camLook.x - camera.position.x, y = camLook.y - camera.position.y, z = camLook.z - camera.position.z, yaw = Math.atan2(x, z), tilt = Math.atan2(y, Math.hypot(x, z)); if (dt > 0) { CAM.wy = round(yaw - CAM.yaw) / dt; CAM.wt = (tilt - CAM.tilt) / dt; } CAM.yaw = yaw; CAM.tilt = tilt;
  }
  function stepCam(dt) {
    if (SMOOTH) {
      if (dt <= 0) return; const m = camMv, k = m ? (clock.elapsedTime - m.t0) / m.dur : 1; if (!m) followCam(clock.elapsedTime, dt);
      else if (k >= 1) { m.toFn(TO); spring(camera.position, CAM.v, TO.pos, 0.4, dt); spring(camLook, CAM.lv, TO.look, 0.25, dt); }
      else {   // round to his face: the way goes on with the speed it had, and the head turns evenly
        camWas.copy(camera.position); lookWas.copy(camLook); flyCam(dt); camera.position.addScaledVector(m.v, m.dur * k * (1 - k) ** 2);
        const u = Math.min(1, k * 1.2), e = ss(0, 1, u), go = m.dur / 1.2 * u * (1 - u) ** 2, x = TO.look.x - camera.position.x, y = TO.look.y - camera.position.y, z = TO.look.z - camera.position.z, flat = Math.hypot(x, z); m.turn += round(Math.atan2(x, z) - m.yaw - m.turn);
        const yaw = m.yaw + m.turn * e + m.wy * go, tilt = m.tilt + (Math.atan2(y, flat) - m.tilt) * e + m.wt * go, far = Math.hypot(flat, y), c = Math.cos(tilt) * far; camLook.set(camera.position.x + Math.sin(yaw) * c, camera.position.y + Math.sin(tilt) * far, camera.position.z + Math.cos(yaw) * c);
        if (m.on) { CAM.v.subVectors(camera.position, camWas).divideScalar(dt); CAM.lv.subVectors(camLook, lookWas).divideScalar(dt); } m.on = true;
      }
      eye(dt); return;
    }
    flyCam(dt);
  }
  function flyCam(dt) {
    if (!camMv) return;
    const m = camMv, k = Math.min(1, (clock.elapsedTime - m.t0) / m.dur), e = ease(k), to = TO; m.toFn(to);
    if (k < 1 && m.around) {
      const c = m.around(v1); if (SMOOTH) c.lerpVectors(m.c0, c, e); const o1 = v2.subVectors(to.pos, c), r0 = Math.hypot(m.o0.x, m.o0.z), r1 = Math.hypot(o1.x, o1.z), a0 = Math.atan2(m.o0.x, m.o0.z);
      let da = Math.atan2(o1.x, o1.z) - a0; da = Math.atan2(Math.sin(da), Math.cos(da));   // the short way round
      const a = a0 + da * e, r = r0 + (r1 - r0) * e;
      camera.position.set(c.x + Math.sin(a) * r, m.fp.y + (to.pos.y - m.fp.y) * e + Math.sin(Math.PI * e) * m.arc, c.z + Math.cos(a) * r);
      camLook.lerpVectors(m.fl, to.look, ease(Math.min(1, k * 2.2)));   // the eyes get there first: he is in the middle of the picture all the way round
    } else if (k < 1) { camera.position.lerpVectors(m.fp, to.pos, e); camera.position.y += Math.sin(Math.PI * e) * m.arc; camLook.lerpVectors(m.fl, to.look, e); }
    else { camera.position.lerp(to.pos, 1 - Math.exp(-dt * 3)); camLook.lerp(to.look, 1 - Math.exp(-dt * 5)); }
  }
  const hipsNow = v => { S.root.updateMatrixWorld(true); return S.bones.Hips.getWorldPosition(v); };
  function faceCam(side = -1) {   // in front of the taker, a little to one side, following him as he celebrates or sulks
    const d = dirOf(G.spot), pp = perpOf(d);
    return out => { const h = hipsNow(out.look); out.pos.copy(h).addScaledVector(d, 4.3).addScaledVector(pp, 1.5 * side).setY(1.5); h.y = 1.05; };
  }
  const goalCam = T => { const s = Math.sign(T.x) || 1, pos = V(s * 6.4, 1.8, 5.6), look = V(T.x * 0.55, Math.max(0.45, Math.min(1.4, T.y * 0.6)), -1); return out => { out.pos.copy(pos); out.look.copy(look); }; };
  function camFor(kind) {
    if (kind === 'gk') { const m = G.run?.left ? -1 : 1; return { pos: V(0.75 * m, 2.8, 20.9), look: V(-0.28 * m, 1.05, 1) }; }   // raised, from behind the taker: the whole goal is in view on a tall phone
    if (kind === 'fk' || kind === 'auto') { const sp = G.spot, d = dirOf(sp), pp = perpOf(d); return { pos: sp.clone().addScaledVector(d, -7.4).addScaledVector(pp, -0.6).setY(2.7), look: V(0, 1.2, 0).lerp(sp, 0.2) }; }
    return { pos: V(-0.55, 1.72, 18.5), look: V(-0.2, 0.95, 2) };
  }
  const isLeft = kind => !!(kind === 'gk' && opts.takerCast ? 0 : S.look?.l);   // his better foot is part of his look
  function openCam(kind) {   // the first picture of a turn: steps back until the whole taker is in it, however long his run-up is
    const c = camFor(kind), d = dirOf(G.spot), pp = perpOf(d), sd = Math.sign(S.idleAt.clone().sub(G.spot).dot(pp)) || 1, see = V(0, 0, 0);
    for (let i = 0; i < 24; i++) {
      camera.position.copy(c.pos); camera.lookAt(c.look); camera.updateMatrixWorld(true);
      if ([-0.5, 0.5].every(k => Math.abs(see.copy(S.idleAt).addScaledVector(pp, k).setY(1).project(camera).x) < 0.97)) break;
      c.pos.addScaledVector(d, -0.28).addScaledVector(pp, sd * 0.05); c.pos.y += 0.02; c.look.addScaledVector(pp, sd * 0.02);
    }
    camLook.copy(c.look); camTo = null; camMv = null; CAM.p0.copy(c.pos); CAM.l0.copy(c.look); CAM.v.set(0, 0, 0); CAM.lv.set(0, 0, 0); CAM.jolt = 0; eye(0); CAM.wy = CAM.wt = 0;
  }
  const B = { fly: null, w: V(0, 0, 0) };
  let wallAt = null;
  const mark = new THREE.Group(); mark.visible = false; mark.renderOrder = 5; scene.add(mark);
  { const m = new THREE.MeshBasicMaterial({ color: 0xffd23f, transparent: true, opacity: 0.95, depthTest: false, depthWrite: false });
    mark.add(new THREE.Mesh(new THREE.RingGeometry(0.2, 0.27, 40), m), new THREE.Mesh(new THREE.CircleGeometry(0.06, 20), m)); mark.mat = m; }
  function showMark(x, y) { mark.position.set(goalX(x), Math.max(0.3, goalY(y)), 0.12); mark.visible = true; mark.t0 = clock.elapsedTime; mark.out = 0; mark.mat.opacity = 0.95; }
  function stepMark(now) {
    if (!mark.visible) return;
    const s = now - mark.t0; mark.scale.setScalar(s < 0.18 ? 0.5 + s / 0.18 * 0.7 : 1.2 - Math.min(0.2, (s - 0.18) * 2) + Math.sin(s * 7) * 0.05);
    if (mark.out) { const k = (now - mark.out) / 0.35; mark.mat.opacity = 0.95 * Math.max(0, 1 - k); if (k >= 1) mark.visible = false; }
  }
  const STEPS = { live: { pen: [1, 2], gk: [1, 2] }, own: { pen: [0, 1, 1, 2], gk: [0, 1, 1] } };   // how many running steps a taker may take
  function resetTurn(kind) {
    calmLevel();
    G.kind = kind; G.shot = null; G.dived = false; G.diveRes = null; G.kickAt = 0; G.pending = null; G.plan = null; G.noSave = G.thud = false; mark.visible = false;
    for (const P of [S, K]) { if (P.life) begin(P); else undo(P); P.mixer.stopAllAction(); P.cur = P.fix = P.runTo = P.over = P.slip = null; }
    G.tk = 0; G.run = { left: isLeft(kind), steps: (mode === 'live' ? l => l[Math.floor(shotRandom(opts.seed, opts.kickNo?.() ?? G.n, 5)() * l.length)] : pickOne)(kind === 'fk' ? [1, 2, 2, 3] : kind === 'auto' ? [1, 2, 3] : STEPS[mode === 'live' ? 'live' : 'own'][kind === 'gk' ? 'gk' : 'pen']), stutter: kind !== 'fk' && mode !== 'live' && rnd() < 0.2 };
    if (SMOOTH && G.run.stutter) G.run.steps = 1;   // (that one is prepared)
    K.pre = pickOne(['still', 'bounce', 'shuffle', 'wide', 'wide']); K.home = null;
    const who = castOf(kind, G); if (!(kind === 'gk' && opts.takerCast)) dress(S, who.shooter, `s${seed}:${G.n}`); dress(K, who.keeper, `k${seed}`); S.root.visible = true; G.run.left = isLeft(kind);
    if (who.wall) for (const w of WALL) { const k = JSON.stringify(who.wall.kit); if (w.worn !== k) { w.worn = k; w.setKit(who.wall.kit); } }
    G.spot = kind === 'fk' ? fkSpot(G.n) : kind === 'auto' ? V(Math.sin(G.item.ang || 0) * (G.item.dist || SPOT_Z), BALL_R, Math.cos(G.item.ang || 0) * (G.item.dist || SPOT_Z)) : V(0, BALL_R, SPOT_Z);
    placeShooter(G.spot); S.root.position.copy(S.idleAt);
    wallAt = placeWall(G.spot, kind === 'fk' || (kind === 'auto' && G.item.wall));
    K.root.position.set(kind === 'fk' ? -Math.sign(G.spot.x) * 0.45 : 0, 0, 0.25); K.dive = null; K.root.rotation.y = 0; G.moved = false; G.go = null;
    act(S, 'idle', { loop: true }); act(K, 'gk_idle', { loop: true }); for (const P of [S, K, ...WALL]) P.mixer.update(0);   // in their poses at once, not one picture later
    if (SMOOTH) { cut(S); cut(K); }
    ball.position.copy(G.spot); ball.rotation.set(rnd() * 6, rnd() * 6, 0); B.w = V(0, 0, 0); ball.visible = true; B.fly = null; clearTrail(); if (web) web.rest(); else pushNet(net, 0, 0, 0);
    openCam(kind); G.slow = null;
    G.busy = kind === 'gk' || kind === 'auto';
    opts.onState?.({ kind, kicks: G.kicks, goals: G.goals, res: G.res, ready: !G.busy });
    stad.setScreen(title.toUpperCase(), opts.scoreText?.(G) ?? `${G.goals} / ${G.kicks}`);
    later(0.35, () => sfx.whistle?.());
    if (kind === 'gk') { if (opts.takerCast) S.root.visible = false; keeperTurn(); }   // he appears once we know who he is
    if (kind === 'auto') later(1.1, autoShot);
  }

  // ---- the shot: path to the goal plane, then what happens after (net, save, post, wide, wall) ----
  const goalX = x => (x - 0.5) * GOAL_W, goalY = y => (1 - y) * GOAL_H;
  const ZC = 0.75;   // a save happens a little in front of the line
  const CONTACT = { dive_l: 0.95, dive_r: 0.88, block_l: 0.85, block_r: 0.78, catch_high: 0.76, catch_mid: 0.38, catch_low: 0.76, miss: 0.8 };
  const recent = [], LOWEST = ['LeftToeBase', 'RightToeBase', 'LeftFoot', 'RightFoot', 'LeftHand', 'RightHand', 'LeftForeArm', 'RightForeArm', 'Hips', 'Head'];
  // Which save fits a ball at this place? Several do: take one that was not used just now. dx: metres from the keeper, y: height.
  function pickSave(dx, y, rnd = Math.random) {
    const pickOne = l => l[Math.floor(rnd() * l.length)], a = Math.abs(dx), sd = dx >= 0 ? 1 : -1, m = (n, own) => (own === sd ? n : n + '_m'), dive = () => pickOne([m('dive_l', 1), m('dive_r', -1)]), block = () => pickOne([m('block_l', 1), m('block_r', -1)]), any = n => (rnd() < 0.5 ? n : n + '_m');
    const top = sd > 0 ? 'Right' : 'Left', low = sd > 0 ? 'Left' : 'Right', L = [], add = (id, clip, hands, x = {}) => L.push({ id, clip, hands, ...x });
    const tip = () => { const mi = dx > 0; add('tip', mi ? 'miss_m' : 'miss', [mi ? 'Left' : 'Right'], { out: 'tip' }); };
    if (a < 0.6) {
      if (y > 1.95) { tip(); tip(); add('punch', any('catch_high'), ['Left', 'Right'], { out: 'punch' }); }
      else if (y > 1.45) { add('high', any('catch_high'), ['Left', 'Right'], { hold: 1 }); add('punch', any('catch_high'), ['Left', 'Right'], { out: 'punch' }); }
      else if (y > 0.75) { add('chest', any('catch_mid'), ['Left', 'Right'], { hold: 1 }); add('fists', any('catch_mid'), ['Left', 'Right'], { out: 'punch' }); }
      else { add('scoop', any('catch_low'), ['Left', 'Right'], { hold: 1 }); if (a > 0.15) add('foot', null, [], { foot: low, out: 'foot' }); add('fall', block(), ['Left', 'Right'], { hold: 1 }); }
    } else if (a < 1.4) {
      if (y < 0.6) { add('fall', block(), ['Left', 'Right'], { hold: rnd() < 0.5 }); add('foot', null, [], { foot: low, out: 'foot' }); add('low1', block(), [low]); }
      else if (y < 1.7) { add('hug', dive(), ['Left', 'Right'], { hold: 1 }); add('two', dive(), ['Left', 'Right']); add('top', dive(), [top]); if (y < 1) add('fall', block(), ['Left', 'Right']); }
      else { tip(); add('top', dive(), [top], { out: y > 2 ? 'tip' : '' }); }
    } else if (y < 0.6) { add('low2', block(), ['Left', 'Right'], { hold: rnd() < 0.4 }); add('low1', block(), [low]); add('skim', dive(), [low]); add('skim2', dive(), ['Left', 'Right']); }
    else if (y < 1.6) { add('two', dive(), ['Left', 'Right']); add('hug', dive(), ['Left', 'Right'], { hold: 1 }); add('top', dive(), [top]); add('strong', dive(), [low]); }
    else { add('top', dive(), [top], { out: y > 2 ? 'tip' : '' }); add('two', dive(), ['Left', 'Right'], { out: y > 2 ? 'tip' : '' }); }
    const fresh = L.filter(x => !recent.includes(x.id)), sv = pickOne(fresh.length ? fresh : L); recent.push(sv.id); if (recent.length > 2) recent.shift();
    return Object.assign(sv, { sd, c: sv.clip ? CONTACT[sv.clip.replace(/_m$/, '')] : 0 });
  }
  const spotIn = (x, y) => V(goalX(x), THREE.MathUtils.clamp(goalY(y), 0.12, 2.5), ZC);
  // f: the shot, D: where he goes, tk: when the ball is struck (null: it is on its way already)
  function keeperDive(f, D, tk) {
    const now = clock.elapsedTime, hitAt = (tk ?? f.t0 ?? now) + f.tHit, sv = f.rs ? pickSave(D.x - (K.home ?? 0), D.y, f.rs) : pickSave(D.x - K.root.position.x, D.y), dv = K.dive = { ...sv, f, D: D.clone(), hitAt, act: null, from: null, done: false };
    if (sv.clip) { const [l, r, hip] = M.at(sv.clip, sv.c, ['LeftHand', 'RightHand', 'Hips']); dv.hand = (sv.hands.length === 2 ? l.add(r).multiplyScalar(0.5) : sv.hands[0] === 'Left' ? l : r); dv.hip = hip; }
    // he pushes off so that his hands and the ball get there together; a late decision starts further into the move
    const lead = Math.min(sv.clip ? sv.c / 1.2 : 0.3, f.tHit + 0.13), wait = Math.max(0, hitAt - now - lead);
    later(wait, () => {
      if (K.dive !== dv) return; dv.from = K.root.position.clone(); dv.t0 = clock.elapsedTime; if (!sv.clip) { if (K.life) changes(K, 0.2); return; }
      const left = Math.max(0.12, dv.hitAt - clock.elapsedTime), s0 = THREE.MathUtils.clamp(sv.c - left * 1.2, 0, sv.c * 0.55); dv.s0 = s0;
      dv.act = act(K, sv.clip, { fade: 0.12, from: s0, ts: THREE.MathUtils.clamp((sv.c - s0) / left, 0.75, 2.6) });
    });
  }
  const fateOf = f => f.r.result ?? (G.diveRes && !G.diveRes.error ? (G.diveRes.saved ? 'saved' : 'goal') : null);
  const SOLES = ['LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'];
  function lowOf(P, names) { let m = 1e9; for (let i = 0; i < names.length; i++) m = Math.min(m, P.bones[names[i]].matrixWorld.elements[13]); return m; }   // height of the lowest of these
  const FLYS = /dive|block/, JUMPS = /high|miss/;
  function stepDive(now, dt) {   // the whole body: across, up and down, along the line
    const d = K.dive; if (!d?.from || K.fix) return;
    if (B.fly === d.f && !d.f.after) d.hitAt = d.f.t0 + d.f.tHit + (d.late || 0);
    if (SMOOTH && d.act && d.late == null && fateOf(d.f) === 'goal') {   // the right way, but a very good shot: his hands come a moment too late
      d.late = d.D.distanceTo(d.f.C) < 1.5 ? 0.22 : 0; if (d.late) { d.hitAt += d.late; const go = d.c - d.act.time; if (go > 0) d.act.timeScale = THREE.MathUtils.clamp(go / Math.max(0.08, d.hitAt - now), 0.6, 2.6); }
    }
    if (fateOf(d.f) === 'saved') d.D.lerp(d.f.C, 1 - Math.exp(-dt * 14));   // it will be saved: the hands go to the ball itself
    const w = wide(K), sy = K.root.scale.y;
    if (!d.act) {   // a save with the foot
      const k = ss(d.t0, d.hitAt, now); K.root.position.set(d.from.x + (d.D.x - d.sd * 0.6 * w - d.from.x) * k, 0, d.from.z); return;
    }
    const t = d.act.time, k = ss(d.s0, d.c, t), H = K.bones.Hips.position, flying = d.flying ??= FLYS.test(d.clip), jump = d.jump ??= JUMPS.test(d.clip);
    const toX = d.D.x - d.hand.x * w, toZ = ZC - 0.12 - d.hand.z * w; let y = 0;
    if (flying || jump) {
      const up = THREE.MathUtils.clamp(d.D.y - d.hand.y * sy, -d.hip.y + 0.3, 0.8), t1 = flying ? d.c - 0.38 : d.c - 0.3;
      if (up > 0) y = t < d.c ? up * ss(t1, d.c, t) : up * Math.max(0, 1 - ((t - d.c) / 0.3) ** 2);
      else { K.root.updateMatrixWorld(true); const low = lowOf(K, SOLES) - K.root.position.y - 0.05; y = Math.max(-Math.max(0, low), up * ss(t1, d.c, t) * (jump ? 1 - ss(d.c + 0.1, d.c + 0.5, t) : 1) * THREE.MathUtils.clamp((H.y - 0.17) / Math.max(0.05, d.hip.y - 0.17), 0, 1)); }
    }
    const over = t > d.c && flying ? (H.x - d.hip.x) * w * 0.35 : 0;   // he does not slide for ever
    if (flying && t > d.c - 0.4) { K.root.updateMatrixWorld(true); const lo = lowOf(K, LOWEST) - K.root.position.y; if (y + lo < -0.01) y = -0.01 - lo; }   // never into the grass
    K.root.position.set(d.from.x + (toX - d.from.x) * k - over, y, d.from.z + (toZ - d.from.z) * k);
    if (!d.act.isRunning() && !d.done && G.kind !== 'pen0') { d.done = true; if (B.fly?.after && B.fly.r.result !== 'pending' && !d.hold) { const res = B.fly.r.result, go = () => { if (K.dive === d) reacts(K, res === 'goal' ? 'sad' : 'happy', res); }; if (SMOOTH) later(0, go); else go(); } }
  }
  // Beaten: the ball passes him and never flies through him. From how he moves now follows where every part of him will be when the ball goes by; his body gives way in
  // time and only as far as it must: to one side, or up when he is in the air
  const him = bodyOf(), before = bodyOf(), then = bodyOf(), WAYS = [[1, 0], [-1, 0], [0, 1]]; let frameT = 1 / 60;
  function seeHim(dt) { if (dt <= 0) return; before.q.set(him.q); before.n = him.n; frameT = dt; K.root.updateMatrixWorld(true); readBody(him, K); const f = B.fly; if (f?.by && fateOf(f) === 'goal' && Math.abs(clock.elapsedTime - f.t0 - f.tHit) < 0.12 && squeeze(him, ball.position, v1).lengthSq() > 1e-6) shift(K, v1); }   // at the end of every picture
  function stepAside(now, dt) {
    const f = B.fly; if (!f?.by || K.fix || !before.n) return; const fate = fateOf(f), hit = f.t0 + f.tHit; if (!fate || fate === 'saved' || now < hit - 0.26 || now > hit + 0.6) { f.way = 0; return; }
    const { x, y, z } = f.by, sx = (f.C.x - f.T.x) / f.C.z, sy = (f.C.y - f.T.y) / f.C.z, vz = Math.max(6, f.C.z / Math.max(0.01, f.dur - f.tHit)), q = him.q, o = before.q, way = f.way || 0, w = f.dir || WAYS[0]; then.n = him.n;
    for (let i = 0; i < him.n; i++) {
      const j = i * 7, wait = hit + (f.C.z - (q[j + 2] + q[j + 5]) / 2) / vz - now, k = Math.max(0, Math.min(0.2, wait)) / frameT; for (let c = 0; c < 6; c++) then.q[j + c] = q[j + c] + (q[j + c] - o[j + c]) * k - (c % 3 < 2 ? w[c % 3] * way : 0); then.q[j + 6] = wait < -0.02 ? -1 : q[j + 6] + 0.02;   // (a part he has already passed does not count)
    }
    if (!f.dir || way < 0.02) { let best = 9; for (let i = 0; i < (K.dive?.act ? 3 : 2); i++) { const m = makeWay(then, x, y, z, sx, sy, WAYS[i][0], WAYS[i][1]); if (m < best) { best = m; f.dir = WAYS[i]; } } if (!best) { f.dir = null; f.way = way * 0.8; return; } }
    const want = Math.min(0.9, makeWay(then, x, y, z, sx, sy, f.dir[0], f.dir[1])); f.way = way + (want - way) * (1 - Math.exp(-dt * (want > way ? 32 : 6))); K.root.position.x += f.dir[0] * f.way; K.root.position.y += f.dir[1] * f.way;
  }
  const lat = V(0, 0, 0), HT = V(0, 0, 0), HS = V(0, 0, 0), DN = V(0, 0, 0);
  function armsOut(P, w) { bendW(P, 'LeftArm', ZV, w); bendW(P, 'RightArm', ZV, -w); }
  const turnQ = new THREE.Quaternion(), partQ = new THREE.Quaternion();
  function swing(P, h, T, w) {   // the hand goes to T in an arc round the shoulder, w: how far on the way (0–1)
    const s = posOf(P.bones[h === 'Left' ? 'LeftArm' : 'RightArm'], v3), c = posOf(P.bones[h === 'Left' ? 'LeftHand' : 'RightHand'], v4).sub(s), g = v5.subVectors(T, s), lc = c.length(), lg = g.length(); if (lc < 0.02 || lg < 0.02) return hand(P, h, T, w);
    turnQ.setFromUnitVectors(c.divideScalar(lc), g.divideScalar(lg)); partQ.identity().slerp(turnQ, w); hand(P, h, c.applyQuaternion(partQ).multiplyScalar(lc + (lg - lc) * w).add(s), 1);
  }
  function reachDive(now) {   // the hands (or the foot) meet the ball
    const d = K.dive; if (!d?.from || K.fix) return; K.root.updateMatrixWorld(true);
    const w = ss(d.hitAt - 0.22, d.hitAt - 0.02, now) * (1 - ss(d.hitAt + 0.05, d.hitAt + 0.32, now)), fate = fateOf(d.f), D = DN.copy(d.D); if (w <= 0) return;
    if (fate !== 'saved' && !d.late) { const g = v1.subVectors(D, d.f.C); g.z = 0; const l = g.length(); if (l < 0.36) D.add(g.lengthSq() > 1e-4 ? g.multiplyScalar(0.36 / l - 1) : g.set(-d.sd * 0.3, -0.2, 0)); }   // beaten: just out of reach
    if (d.foot) { crouch(K, 0.17 * w); bendW(K, 'Spine', ZV, d.sd * 0.3 * w); foot(K, d.foot, HT.set(D.x, Math.max(0.09, D.y - 0.03), D.z - 0.13), w); armsOut(K, 0.55 * w); return; }
    if (d.id === 'chest' || d.id === 'fists' || d.id === 'scoop') crouch(K, THREE.MathUtils.clamp((d.hand.y * K.root.scale.y - D.y) * 0.8, 0, 0.3) * w);
    if (d.out === 'punch') D.z += 0.3 * bump(now, d.hitAt - 0.06, d.hitAt + 0.05, d.hitAt + 0.1, d.hitAt + 0.3) - 0.05;
    posOf(K.bones.LeftHand, lat).sub(posOf(K.bones.RightHand, HS)); if (lat.lengthSq() < 1e-4) lat.set(1, 0, 0); lat.normalize().multiplyScalar(0.1);
    if (SMOOTH && (fate === 'saved' || d.late)) {   // the arms alone would be too short: his whole body stretches towards the ball
      HS.set(0, 0, 0); for (let i = 0; i < d.hands.length; i++) { const l = d.hands[i] === 'Left', s = posOf(K.bones[l ? 'LeftArm' : 'RightArm'], v1), e = posOf(K.bones[l ? 'LeftForeArm' : 'RightForeArm'], v2), arm = s.distanceTo(e) + e.distanceTo(posOf(K.bones[l ? 'LeftHand' : 'RightHand'], v3)); v4.copy(D).addScaledVector(lat, d.hands.length === 2 ? (l ? 1 : -1) : 0).sub(s); const need = v4.length() - arm * 0.94 - 0.06; if (need > 0) HS.addScaledVector(v4.normalize(), need / d.hands.length); }
      if (HS.lengthSq() > 1e-6) shift(K, HS.multiplyScalar(w));
    }
    for (let i = 0; i < d.hands.length; i++) {
      const h = d.hands[i], T = HT.copy(D); T.z -= 0.07; if (d.hands.length === 2) T.addScaledVector(lat, h === 'Left' ? 1 : -1);
      HS.subVectors(T, posOf(K.bones[h === 'Left' ? 'LeftArm' : 'RightArm'], HS)).normalize(); T.addScaledVector(HS, -0.08); stretch(K, h, T, w); if (SMOOTH) swing(K, h, T, w); else hand(K, h, T, w);
    }
  }
  function hug() {   // both hands stay on a ball he has caught
    K.root.updateMatrixWorld(true); const side = posOf(K.bones.LeftHand, v1).sub(posOf(K.bones.RightHand, v2)); if (side.lengthSq() < 1e-4) side.set(1, 0, 0); side.normalize().multiplyScalar(0.115);
    const back = posOf(K.bones.Spine2, v2).sub(ball.position).normalize().multiplyScalar(0.05);
    hand(K, 'Left', HT.copy(ball.position).add(side).add(back), 1); hand(K, 'Right', HT.copy(ball.position).sub(side).add(back), 1);
  }
  function heldAt(m) {   // where a caught ball is: between his hands, a little in front of the body
    K.root.updateMatrixWorld(true); posOf(K.bones.LeftHand, m).add(posOf(K.bones.RightHand, v1)).multiplyScalar(0.5); m.add(v1.subVectors(m, posOf(K.bones.Spine2, v2)).normalize().multiplyScalar(0.07)); m.y = Math.max(BALL_R, m.y); return m;
  }
  // waiting on his line: every keeper has his own habits, and all of them set their feet just before the strike
  function stepWait(now, dt) {
    if (K.dive?.from || K.fix) return; const k = G.tk ? 1 - ss(G.tk - 0.45, G.tk - 0.15, now) : 1, t = now * 1.0, s = G.kind === 'gk' ? 0.35 : 1; K.home ??= K.root.position.x;
    const sway = K.pre === 'shuffle' ? Math.sin(t * 2.6) * 0.32 : K.pre === 'bounce' ? Math.sin(t * 1.7) * 0.12 : Math.sin(t * 0.9) * 0.05, hop = K.pre === 'bounce' ? Math.abs(Math.sin(t * 6.5)) * 0.05 : K.pre === 'shuffle' ? Math.abs(Math.sin(t * 7)) * 0.03 : 0;
    const set = G.tk ? bump(now, G.tk - 0.3, G.tk - 0.17, G.tk - 0.16, G.tk - 0.03) * 0.09 : 0, load = G.tk ? bump(now, G.tk - 0.12, G.tk + 0.02, G.tk + 0.1, G.tk + 0.35) * 0.13 : 0;
    K.root.position.x += (K.home + sway * k * s - K.root.position.x) * (1 - Math.exp(-dt * 10)); K.root.position.y = hop * k + set; K.root.updateMatrixWorld(true);
    crouch(K, load + 0.05 * hop / 0.05 * k * 0.4);
    const arms = (K.pre === 'wide' ? 0.55 : 0) + load * 2; if (arms) armsOut(K, arms);
  }
  // What a player may do now ('' = a recorded reaction: arms in the air, or an angry one). The taker and the keeper, and every ending, have their own
  const FEEL = {
    S: { goal: [''], saved: ['hips', 'hips', '', 'head'], miss: ['sky', 'sky', 'head', ''], post: ['head', 'head', 'head', 'hips'] },
    K: { goal: ['hips', 'slump', 'slump', ''], saved: ['fist', 'fist', '', 'clap'], miss: ['clap', 'fist', 'calm'], post: ['fist', 'calm', 'clap'] },
  };
  // ---- how he feels about it: the reaction starts from his own feet, blending smoothly ----
  function reacts(P, mood, why = B.fly?.r.result) {
    P.root.updateMatrixWorld(true); const h = P.life?.seen ? P.life.hp.clone() : posOf(P.bones.Hips), yaw = P.root.rotation.y, now = clock.elapsedTime, F = 0.35; P.slip = null;
    const fest = mood === 'happy' && P === S && FESTS[P.look?.e];   // his own celebration (Golazo Premium)
    if (fest) {
      const c = M.fest(fest), at0 = V(0, 0, 0); P.fix = { h, oldOff: h.clone().sub(P.root.position), newOff: turned(P, at0, yaw), t0: now, F, y0: P.root.position.y }; P.dive = null; act(P, c, { fade: F }); if (P.life) { P.fix.oldOff.copy(P.fix.newOff); P.fix.y0 = 0; }
      P.runTo = { t0: now, y0: yaw, da: fest === 'archer' ? -.2 : (rnd() < 0.5 ? -1 : 1) * (wallAt ? 1.15 : .5), v: 0 }; return;
    }
    const run = mood === 'happy' && P === S && rnd() < 0.62 ? pickOne(['plane', 'point', 'fists']) : null, pose = SMOOTH && !run ? pickOne(FEEL[P === S ? 'S' : 'K'][why] || ['']) : '', head = SMOOTH ? !!pose : mood === 'sad' && rnd() < 0.45;
    const name = run ? M.run(run) : head ? 'idle' : mood === 'happy' ? pickOne(['celebrate', 'celebrate_m']) : pickOne(['frustrated', 'frustrated_m']), from = run ? 0 : head ? 0.2 : mood === 'happy' ? 1.25 : 1.05;
    const at0 = run ? V(0, 0, 0) : M.at(name, from, ['Hips'])[0]; at0.y = 0;
    P.fix = { h, oldOff: h.clone().sub(P.root.position), newOff: turned(P, at0, yaw), t0: now, F, y0: P.root.position.y }; P.dive = null;
    act(P, name, { fade: F, from, loop: !!run || head, ts: run ? 1.35 : 1 }); if (head) P.over = { t0: now, kind: pose || 'head', k: 0.85 + rnd() * 0.3 }; if (P.life) { P.fix.oldOff.copy(P.fix.newOff); P.fix.y0 = 0; }
    if (run) P.runTo = { t0: now, y0: yaw, da: (rnd() < 0.5 ? -1 : 1) * (wallAt ? 1.15 : 0.55 + rnd() * 0.35), v: M.RUN_V * 1.35 };
  }
  function stepReact(P, now, dt) {
    if (P.fix) {   // while one move blends into the other, keep his hips where they were
      const x = P.fix, s = Math.min(1, (now - x.t0) / x.F), off = v1.lerpVectors(x.oldOff, x.newOff, s);
      if (!P.runTo || s < 1) P.root.position.set(x.h.x - off.x, x.y0 * (1 - s), x.h.z - off.z); else P.root.position.y = 0;
    }
    if (P.runTo) { const r = P.runTo, k = ss(0.1, 0.9, now - r.t0); P.root.rotation.y = r.y0 + r.da * k; const v = r.v * ss(0, 0.5, now - r.t0) * dt; P.root.position.x += Math.sin(P.root.rotation.y) * v; P.root.position.z += Math.cos(P.root.rotation.y) * v; if (P.fix) { P.fix.h.x += Math.sin(P.root.rotation.y) * v; P.fix.h.z += Math.cos(P.root.rotation.y) * v; } }
    if (P.slip) { const x = P.slip, u = 1 - ss(0, 1, (now - x.t0) / x.dur); P.root.position.copy(x.to).addScaledVector(x.off, u); if (P.fix) P.slip = null; }
    if (P.over && P.over.kind !== 'head' && P.life) return stepPose(P, now);
    if (P.over) {   // hands on his head
      const w = ss(0.1, 0.55, now - P.over.t0), yaw = P.root.rotation.y; P.root.updateMatrixWorld(true); const sd = v1.copy(XV).applyAxisAngle(UP, yaw), fw = v2.copy(ZV).applyAxisAngle(UP, yaw); bendW(P, 'Head', sd, 0.35 * w); const c = posOf(P.bones.Head, v3);
      for (let k = 1; k > -2; k -= 2) { v4.copy(c).addScaledVector(sd, k * 0.1).addScaledVector(fw, 0.03); v4.y += 0.13; v5.copy(sd).multiplyScalar(k).addScaledVector(fw, 0.5); v5.y += 0.25; hand(P, k > 0 ? 'Left' : 'Right', v4, w, v5); }
    }
  }
  function stepPose(P, now) {   // standing: hands on the hips, a fist, clapping, a look at the sky… (v1: to his left, v2: forwards)
    const o = P.over, t = now - o.t0, w = ss(0.08, 0.5, t) * (o.kind === 'fist' || o.kind === 'clap' ? 1 - ss(2, 2.7, t) : 1), yaw = P.root.rotation.y, sd = v1.copy(XV).applyAxisAngle(UP, yaw), fw = v2.copy(ZV).applyAxisAngle(UP, yaw); P.root.updateMatrixWorld(true); breathe(P, now, w * 1.2);
    if (o.kind === 'slump') { bendW(P, 'Spine', sd, 0.2 * w); bendW(P, 'Neck', sd, 0.3 * w); bendW(P, 'Head', sd, 0.3 * w); bendW(P, 'Head', UP, Math.sin(t * 3.1) * 0.22 * w * Math.exp(-t * 0.5)); return; }
    if (o.kind === 'calm') return;
    if (o.kind === 'hips') {
      bendW(P, 'Neck', sd, 0.24 * w); bendW(P, 'Head', UP, Math.sin(t * 2.9) * 0.2 * w * Math.exp(-t * 0.55)); posOf(P.bones.Hips, v3);
      for (let k = 1; k > -2; k -= 2) { v4.copy(v3).addScaledVector(sd, k * 0.2).addScaledVector(fw, 0.03); v4.y += 0.1; v5.copy(sd).multiplyScalar(k).addScaledVector(fw, -0.35); hand(P, k > 0 ? 'Left' : 'Right', v4, w, v5); } return;
    }
    if (o.kind === 'sky') {
      bendW(P, 'Spine1', sd, -0.14 * w); bendW(P, 'Neck', sd, -0.25 * w); bendW(P, 'Head', sd, -0.3 * w); posOf(P.bones.Hips, v3);
      for (let k = 1; k > -2; k -= 2) { v4.copy(v3).addScaledVector(sd, k * 0.42).addScaledVector(fw, 0.12); v4.y += 0.12 + 0.05 * Math.sin(t * 2); v5.copy(sd).multiplyScalar(k * 0.4).addScaledVector(fw, -1); hand(P, k > 0 ? 'Left' : 'Right', v4, w, v5); } return;
    }
    posOf(P.bones.Spine2, v3);
    if (o.kind === 'clap') { const gap = 0.035 + 0.13 * Math.abs(Math.sin(t * 8 * o.k)); for (let k = 1; k > -2; k -= 2) { v4.copy(v3).addScaledVector(sd, k * gap).addScaledVector(fw, 0.34); v4.y -= 0.13; v5.copy(sd).multiplyScalar(k * 0.5).addScaledVector(UP, -1).addScaledVector(fw, -0.4); hand(P, k > 0 ? 'Left' : 'Right', v4, w, v5); } return; }
    const beat = Math.max(0, Math.sin(t * 9 * o.k)) * Math.exp(-t * 0.5); crouch(P, 0.06 * w * (1 - beat)); posOf(P.bones.Spine2, v3);   // the fist
    v4.copy(v3).addScaledVector(sd, -0.24).addScaledVector(fw, 0.26); v4.y += 0.02 + 0.26 * beat; v5.copy(sd).multiplyScalar(-0.6).addScaledVector(UP, -1); hand(P, 'Right', v4, w, v5); v4.copy(v3).addScaledVector(sd, 0.3).addScaledVector(fw, 0.2); v4.y -= 0.16 - 0.08 * beat; v5.copy(sd).addScaledVector(UP, -0.6); hand(P, 'Left', v4, w * 0.8, v5); bendW(P, 'Head', sd, -0.1 * w);
  }
  // ---- alive: what makes the two of them look like people (life3d.js) ----
  const eyes = V(0, 1, 0);
  function stepLife(now, dt) {
    const f = B.fly, wait = !f && !G.tk; S.calm = (S.calm || 0) + ((wait ? 1 : 0) - (S.calm || 0)) * (1 - Math.exp(-dt * 5)); K.calm = (K.calm || 0) + ((!f && !K.dive?.from ? 0.6 : 0) - (K.calm || 0)) * (1 - Math.exp(-dt * 5)); breathe(S, now, S.calm); breathe(K, now, K.calm);
    const d = K.dive, L = K.life.feet; L[0].use = L[1].use = true; L[0].far = L[1].far = 0.24;
    if (d?.from && !K.fix) { if (d.act) { const t = d.act.time, up = d.c - 0.1; if (t < up) { L[d.sd > 0 ? 0 : 1].far = 0.85; L[d.sd > 0 ? 1 : 0].far = 0.4; } else if (t < d.c + 0.8) L[0].use = L[1].use = false; } else if (d.foot) L[d.foot === 'Left' ? 0 : 1].use = false; }   // he pushes off from the grass, then he flies
    S.life.tidy = !G.tk || !!S.fix; K.life.tidy = !d?.from || !!K.fix; for (const F of S.life.feet) F.far = S.life.tidy ? 0.24 : 0.42; flow(S, dt); flow(K, dt); plant(S, dt); plant(K, dt);
  }
  function stepEyes(now, dt) {   // the taker looks at the ball and now and then at the goal; the keeper never lets the ball out of his sight
    const f = B.fly, over = f?.after ? now - f.after.t0 : 0, goal = !f && !G.tk && (now * 0.29 + S.life.beat) % 1 > 0.68; eyes.set(G.kind === 'gk' ? 0 : -0.6, 1.1, 0.2);
    gaze(S, dt, S.fix || S.over || over > 0.35 ? null : goal ? eyes : ball.position, 0.9); gaze(K, dt, K.over || K.fix || over > 1.2 || f?.after?.P?.hold ? null : ball.position, 0.85);
  }
  function stepWall(now) {
    for (const w of WALL) {
      if (!w.root.visible) continue; let load = 0;
      if (w.jump) { const k = (now - w.jump) / 0.62; w.root.position.y = k > 0 && k < 1 ? Math.sin(k * Math.PI) * w.high : 0; load = bump(now, w.jump - 0.16, w.jump - 0.04, w.jump - 0.02, w.jump + 0.08) * 0.14 + bump(now, w.jump + 0.56, w.jump + 0.68, w.jump + 0.7, w.jump + 0.95) * 0.12; if (k > 2) w.jump = 0; }
      w.root.updateMatrixWorld(true); crouch(w, load); if (w.arms === 'none') continue;
      const h = posOf(w.bones.Hips), yaw = w.root.rotation.y, fw = V(0, 0, 1).applyAxisAngle(UP, yaw), sd = V(1, 0, 0).applyAxisAngle(UP, yaw), face = w.arms === 'face' ? bump(now, w.jump ? w.jump - 0.1 : 1e9, w.jump ? w.jump + 0.12 : 1e9 + 1, w.jump + 0.45, w.jump + 0.8) : 0, c = posOf(w.bones.Head);
      for (const [a, k] of [['Left', 1], ['Right', -1]]) { const T = h.clone().addScaledVector(fw, 0.2).addScaledVector(sd, k * 0.045).add(V(0, -0.09, 0)); if (face) T.lerp(c.clone().addScaledVector(fw, 0.17).addScaledVector(sd, k * 0.05).add(V(0, 0.05, 0)), face); hand(w, a, T, 1, sd.clone().multiplyScalar(k).add(V(0, -0.3, 0))); }
    }
  }

  // ---- the ball: how it was struck decides how it flies ----
  function styleOf(x, y, power, curl) {   // your swipe
    if (Math.abs(curl) >= 0.3) return (curl > 0) !== !!G.run.left ? 'curl' : 'outside';
    if (power >= 0.86) return G.kind === 'fk' && rnd() < 0.5 ? 'knuckle' : 'power';
    if (G.kind === 'fk') return pickOne(['normal', 'curl', 'normal']);
    if (power < 0.6 && Math.abs(x - 0.5) < 0.24 && y < 0.85) return 'chip';
    return power < 0.7 ? 'placed' : pickOne(['normal', 'placed', 'normal', 'power']);
  }
  function rivalStyle(ms = 700, fk = false) { return fk ? pickOne(['curl', 'curl', 'normal', 'knuckle', 'power']) : ms < 610 ? pickOne(['power', 'power', 'normal', 'outside']) : ms > 760 ? pickOne(['placed', 'placed', 'curl', 'normal']) : pickOne(['normal', 'placed', 'curl', 'power', 'outside']); }
  // The real shot. Everything here comes from the shot itself (place, time, curve), so both phones of a duel see the same flight and the same rebound.
  // curl: how far the finger's path bent to the right (+) or to the left (−): the ball bends the same way
  function realShot(r, { style = 'normal', power = 0.75, curl = 0, dur } = {}) {
    dur ??= style === 'chip' ? 0.98 : THREE.MathUtils.clamp(0.78 - power * 0.36, 0.38, 0.72); const chance = k => shotRandom(r.bx, r.by, dur, k), q = chance(0), from = G.spot.clone(), T = place(r.bx, r.by, r.result, q), right = perpOf(dirOf(from));
    const skim = T.y < 0.3 && r.result !== 'post' && /placed|normal/.test(style) && q() < 0.6, bend = Math.abs(curl) < 0.1 ? (q() - 0.5) * 0.14 : THREE.MathUtils.clamp(curl, -1, 1);
    const back = skim ? -24 : { chip: 42, power: -14, placed: 14, curl: 12, outside: 12 }[style] ?? 10 + q() * 8, w = right.multiplyScalar(back).addScaledVector(UP, bend * 88);   // radians a second: backwards lifts it, sideways bends it
    const F = solve(from, T, dur, w, { skim }), tHit = F.whenZ(ZC); return { from, T, F, dur, r, power, style, w, tHit, C: F.pos(tHit), by: F.pos(F.whenZ(0.4)), after: null, t0: null, rs: chance(1), rl: chance(2), rg: chance(3), luck: chance(4) };
  }
  function makeShot(r, { style = 'normal', power = 0.75, curl = 0, dur } = {}) {
    if (SMOOTH) { G.pw = power; return realShot(r, { style, power, curl, dur }); }
    const from = G.spot.clone(), d = dirOf(from), pp = perpOf(d), dist = from.length(), far = dist > 15, ft = G.run.left ? -1 : 1;
    let T = V(goalX(r.bx), Math.max(BALL_R, goalY(Math.min(1, r.by))), 0);   // a low shot skims the grass, it never stops short
    if (r.result === 'post') {   // it meets the front of the post or the bar, then comes back out
      if (r.by < 0.05 && r.bx > 0.06 && r.bx < 0.94) T.set(goalX(r.bx), GOAL_H + 0.04, 0.16); else T.set(Math.sign(r.bx - 0.5) * (GOAL_W / 2 + 0.03), Math.min(GOAL_H - 0.2, T.y), 0.16);
    }
    if (r.result === 'wall' && wallAt) T = wallAt.c.clone().addScaledVector(wallAt.p, (rnd() - 0.5) * 1.2).setY(1.15);
    dur ??= style === 'chip' ? 0.98 : THREE.MathUtils.clamp(0.78 - power * 0.36, 0.38, 0.72) * Math.max(1, dist / 13) * (r.result === 'wall' ? 0.5 : 1);
    let bow = style === 'curl' ? ft * Math.max(0.3, Math.abs(curl)) : style === 'outside' ? -ft * Math.max(0.3, Math.abs(curl)) : style === 'placed' ? ft * 0.24 : style === 'knuckle' ? 0 : curl * 0.4 + (rnd() - 0.5) * 0.16;
    bow *= far ? 1.6 : 0.85; const side = THREE.MathUtils.clamp(-8 * bow / dur ** 2, -24, 24), low = T.y < 0.34 && !far && r.result !== 'post' && /placed|normal/.test(style) && rnd() < 0.6;
    let dip = style === 'chip' ? 0 : style === 'power' ? 1 : style === 'knuckle' ? 2 : far ? 4 : 1.5, F, over = 0;
    for (let i = 0; i < 16; i++) {   // over the wall: more dip (and so a higher path) until it clears the jumping men
      F = flight(from, T, dur, { side, dip, roll: low, wobble: style === 'knuckle' ? (far ? 0.17 : 0.07) : 0, bend: pp });
      if (!wallAt || r.result === 'wall') break; let t = 0; while (t < dur && F.pos(t).sub(from).dot(wallAt.d) < 9.15) t += dur / 60; const at = F.pos(t); if (Math.abs(at.clone().sub(wallAt.c).dot(wallAt.p)) > 1.5 || at.y > 2.6) break; dip += 3;
    }
    const top = UP.clone().cross(d), w = top.multiplyScalar(style === 'chip' ? -34 : style === 'knuckle' ? 1.5 : low ? 30 : 9 + dip * 1.6).addScaledVector(UP, THREE.MathUtils.clamp(-side * 2.2, -42, 42));
    const tHit = r.result === 'wall' ? dur : F.whenZ(ZC); return { from, T, F, dur, r, power, style, w, tHit, C: F.pos(tHit), after: null, t0: null };
  }
  function launch(f) {   // the ball leaves his foot
    const now = f.t0 = SMOOTH && Math.abs(clock.elapsedTime - G.tk) < 0.06 ? G.tk : clock.elapsedTime, r = f.r, T = f.T, dur = f.dur; B.fly = f; B.w.copy(f.w);
    const corner = Math.abs(T.x) > GOAL_W / 2 - 1.1 && T.y > GOAL_H - 0.9, at = r.result === 'saved' ? f.tHit : dur;
    if (!SMOOTH && ((r.result === 'goal' && corner) || r.result === 'post' || (r.result === 'saved' && (Math.abs(T.x) > 1.4 || (f.rg || rnd)() < 0.35)))) G.slow = { from: now + at - 0.16, to: now + at + 0.24 };
    // Golo stands on the bar: if the ball is coming at his feet, he jumps over it
    if (Math.abs(T.x - GL.root.position.x) < 0.9 && T.y > GOAL_H - 0.45) GL.dodge = now + dur - 0.25;
    if (wallAt) { const t = Math.max(0.04, dur * 9.15 / f.from.length() - 0.36); WALL.forEach(w => { if (w.root.visible) w.jump = now + t + rnd() * 0.09; }); }
  }
  // One whole shot: the run, the strike, the ball, and the keeper going where he has decided to go
  function playShot(r, how, onHit) {
    const f = makeShot(r, how), hit = runUp(f.style);
    if (r.kx != null && r.result !== 'wall') keeperDive(f, r.result === 'saved' ? f.C : spotIn(r.kx, r.ky), G.tk);
    later(hit, () => { launch(f); onHit?.(f); }); return f;
  }
  function realLanding(f, sv, over) {   // the ball as it arrives: its true speed and spin, then what it meets
    const res = f.r.result, at = res === 'saved' ? f.tHit : f.dur, p = f.F.pos(at);
    const P = { p, q: p.clone(), v: f.F.vel(at), w: f.F.spin(at), acc: Math.min(over, 0.1), t: 0, free: 0.12, in: res === 'goal', net: web, body: bodyOf(), hold: false };
    if (res === 'post') { P.p.addScaledVector(P.v, 0.001); frame(P.p, P.v, P.w); }
    if (res === 'saved') {
      if (sv?.hold) { P.hold = true; P.t0 = clock.elapsedTime; } else parry(P, sv?.out === 'tip' || P.p.y > GOAL_H - 0.35 ? 'tip' : sv?.out || 'hands', Math.sign(P.p.x - (K.home ?? 0)) || 1, f.rl);
    }
    return P;
  }
  const side3 = () => ball.position.x / 8;   // left or right in the speakers
  const heard = (what, v) => { if (what === 'post') sfx.post?.(v, side3()); else if (what === 'net') sfx.net?.(v, side3()); else if (what === 'grass') sfx.bounce?.(v, side3()); else if (what === 'board') sfx.board?.(v, side3()); };
  // Slow motion for a moment: some of the goals (the kick that decides the duel always), now and then a great save or the post. It is decided by the shot itself,
  // so both phones slow down for the same kicks and for the same time.
  function slowly(f) {
    const res = f.r.result, x = Math.abs(f.T.x), top = x > 2.3 && f.T.y > 1.4, last = !!G.pending?.done, want = last ? 1 : res === 'goal' ? (top ? 0.6 : /curl|chip|outside/.test(f.style) ? 0.4 : 0.2) : res === 'saved' ? (f.held ? 0 : x > 1.8 ? 0.25 : 0) : res === 'post' ? 0.3 : 0;
    if (f.luck() < want) { const now = clock.elapsedTime; G.slow = { from: now, to: now + (res === 'goal' ? 0.27 : 0.15), k: 0.3, soft: true }; }
  }
  function landShot(over = 0) {   // over: seconds since it really arrived (pictures are 1/60 of a second or more apart)
    const f = B.fly, r = f.r;
    opts.onSkippable?.(true);
    if (r.result === 'pending') {   // duel: on target, and the friend will try to save it later. Freeze the ball before the line
      f.after = { type: 'freeze', t0: clock.elapsedTime, dur: 1.4 };
      const word = t('du_ontarget'); opts.onResult?.('pending', word, true); sfx.runup?.(); haptic('medium'); stad.cheer(0.35);
      stad.setScreen(word.toUpperCase(), opts.scoreText?.(G) ?? ''); return;
    }
    const sv = K.dive, v0 = f.F.vel(clock.elapsedTime - f.t0), sx = Math.sign(ball.position.x - (sv?.from?.x || 0)) || 1;   // the ball's speed as it arrives
    const P = SMOOTH ? realLanding(f, sv, over) : { p: ball.position.clone(), q: ball.position.clone(), v: v0.clone(), acc: Math.min(over, 0.1), net: false, hold: false };
    if (SMOOTH) { f.held = P.hold; CAM.jolt = r.result === 'post' ? 0.9 : r.result === 'goal' ? 0.7 : r.result === 'saved' ? 0.4 : 0; }
    else if (r.result === 'goal') { P.net = true; if (G.kind !== 'gk') camMove(goalCam(f.T), 0.75, 0.3); else camShake = 0.35; }
    else if (r.result === 'saved') {
      const out = sv?.out; f.held = !!sv?.hold;
      if (sv?.hold) { P.hold = true; P.t0 = clock.elapsedTime; }   // he holds on to it
      else if (out === 'tip' || ball.position.y > GOAL_H - 0.35) P.v.set(sx * (0.4 + rnd() * 1.2), 3.9 + rnd() * 0.8, -3.6);   // fingertips over the bar
      else if (out === 'punch') P.v.set((rnd() - 0.5) * 6, 3 + rnd() * 2, 8 + rnd() * 4);   // punched away
      else if (out === 'foot') P.v.set(sx * (1.5 + rnd() * 4), 1 + rnd() * 3.5, 4 + rnd() * 4);   // off his boot
      else if (Math.abs(ball.position.x) > 2.2 && rnd() < 0.65) P.v.set(sx * (4.5 + rnd() * 2.5), 0.6 + rnd() * 1.6, 0.2 + rnd() * 1.5);   // turned round the post
      else P.v.set(sx * (2 + rnd() * 3), 0.8 + rnd() * 2.6, 3.5 + rnd() * 4.5);   // pushed away
      B.w.set((rnd() - 0.5) * 20, (rnd() - 0.5) * 20, (rnd() - 0.5) * 20);
    }
    else if (r.result === 'post') {
      if (f.T.y > GOAL_H - 0.05) P.v.set(v0.x * 0.4, -2.5 - rnd() * 2, Math.abs(v0.z) * 0.45);   // off the bar, down and out
      else P.v.set(sx * (1 + rnd() * 2.5), v0.y * 0.4 + 0.5, Math.abs(v0.z) * 0.35);   // off the post, back into play
    }
    else if (r.result === 'wall' && wallAt) { const n = wallAt.d.clone().negate(); P.v.addScaledVector(n, -2 * P.v.dot(n)).multiplyScalar(0.3).addScaledVector(wallAt.p, (rnd() - 0.5) * 4); P.v.y = 1.5 + rnd() * 2; }
    f.after = { type: r.result, t0: clock.elapsedTime, dur: { goal: 0.45, saved: 0.7, post: 0.75, wall: 0.8 }[r.result] ?? 0.9, P };
    const good = G.kind === 'gk' ? r.result !== 'goal' : G.kind === 'auto' ? G.item?.mine !== false : r.result === 'goal';   // good for the player (a replay: was it your club's goal?)
    const overBar = r.result === 'miss' && r.by < 0 && r.bx > -0.02 && r.bx < 1.02;
    const word = G.kind === 'gk' ? (r.result === 'saved' ? t('saved_you') : r.result === 'goal' ? t('goal_them') : r.result === 'post' ? (f.T.y > GOAL_H - 0.05 ? t('p3_bar') : t('p3_post')) : overBar ? t('p3_over') : t('p3_miss'))
      : { goal: t('goal2'), saved: t('saved2'), post: f.T.y > GOAL_H - 0.05 ? t('p3_bar') : t('p3_post'), miss: overBar ? t('p3_over') : t('p3_miss'), wall: t('p3_wall') }[r.result] || r.result;
    opts.onResult?.(r.result, word, good); opts.onState?.({ kind: G.kind, kicks: G.kicks, goals: G.goals, res: G.res, ready: false });
    later(0.15, () => { goloPose(good ? 'golazo' : r.result === 'post' ? 'nooo' : 'sad'); GL.back = clock.elapsedTime + 2.6; });
    if (SMOOTH) {   // a small buzz only for a goal, your save and the post
      if (r.result === 'saved') sfx.save?.(P.hold, side3()); if (good) { sfx.goal?.(r.result === 'goal' ? 1 : 0.65); stad.cheer(r.result === 'goal' ? 1 : 0.8); } else { sfx.nogoal?.(r.result); stad.groan(r.result === 'goal' ? 0.7 : 1); }
      if (r.result === 'goal' || (r.result === 'saved' && good)) haptic(good ? 'success' : 'medium'); else if (r.result === 'post') haptic('light'); slowly(f);
    }
    else if (r.result === 'goal') { later(0.22, () => sfx.net?.()); if (good) { sfx.goal?.(); stad.cheer(1); } else { sfx.nogoal?.('goal'); stad.groan(0.7); } haptic(good ? 'success' : 'error'); }
    else { if (r.result === 'saved') sfx.save?.(); else if (r.result === 'post') sfx.post?.(); if (good) { sfx.goal?.(); stad.cheer(0.8); } else { sfx.nogoal?.(r.result); stad.groan(1); } haptic(good ? 'success' : 'error'); }
    const board = () => stad.setScreen(word.toUpperCase(), opts.scoreText?.(G) ?? `${G.goals} / ${G.kicks}`); if (SMOOTH) later(0.1, board); else board();   // (not everything in the same picture)
    if (G.kind !== 'gk') {
      later(r.result === 'goal' ? 0.3 : 0.45, () => reacts(S, r.result === 'goal' ? 'happy' : 'sad'));
      if (SMOOTH) later(0.8, () => { if (!K.dive?.from && !K.fix) reacts(K, r.result === 'goal' ? 'sad' : 'happy'); });
      // then the camera swings round to the taker's face: over his head (or over the wall), never through anyone
      const fest = r.result === 'goal' && FESTS[S.look?.e];   // his own celebration: the camera is there in time
      later(fest ? 0.6 : r.result === 'goal' ? 1.25 : 0.7, () => camMove(faceCam(SMOOTH ? Math.sign(f.T.x) || 1 : -1), fest ? 1.05 : r.result === 'goal' ? 1.2 : 1.35, wallAt ? 2.2 : 0.5, hipsNow));
    } else if (G.kind === 'gk') later(r.result === 'goal' ? 0.3 : 0.45, () => reacts(S, r.result === 'goal' ? 'happy' : 'sad'));
  }

  const struck = () => { haptic(SMOOTH ? 'medium' : 'heavy'); stad.flash(0.5); if (SMOOTH) CAM.jolt = 0.35; };
  // ---- your shot (penalty, free kick, duel) ----
  const kickFn = opts.kickFn || (mode === 'fk' ? (x, y, power, style) => api('/api/fk3d/kick', { x, y, power, style }) : (x, y, power) => api('/api/pen3d/kick', { x, y, power }));
  async function shoot(x, y, power, curl) {
    if (G.busy || G.kind === 'gk' || G.kind === 'auto') return; G.busy = true; opts.onState?.({ kind: G.kind, kicks: G.kicks, goals: G.goals, res: G.res, ready: false });
    const style = Math.abs(curl) >= 0.3 ? 'curl' : power >= 0.86 ? 'power' : 'dip';
    const how = mode === 'live' ? styleOf(x, y, power, curl) : style, r = await kickFn(THREE.MathUtils.clamp(x, 0, 1), THREE.MathUtils.clamp(y, 0, 1), power, how, curl); if (G.dead) return;
    if (r.error) { G.busy = false; opts.onState?.({ kind: G.kind, kicks: G.kicks, goals: G.goals, res: G.res, ready: true }); opts.onError?.(r.error); return; }
    if (mode === 'live') return liveKick(r, how, power, curl);
    playShot(r, { style: styleOf(x, y, power, curl), power, curl }, () => { boot(power); struck(); });
    G.kicks = r.kicks ?? G.kicks + 1; G.goals = r.goals ?? G.goals + (r.result === 'goal' ? 1 : 0); G.res.push(r.result === 'goal');
    G.pending = r;
  }

  // Live duel: both phones strike the ball at the same moment, at: a time on the server's clock (0: not known, an older server or the computer). Then the ball is on its way on
  // both screens. Your friend dives at this very shot; what came of it reaches you a moment later. If the ball is almost there first, time slows down until the answer is here.
  function strikeAt(at, style, soon, strike) {
    const k = M.kick({ ...G.run, style }), left = () => (at - opts.serverNow()) / 1000; if (!at || !opts.serverNow || !(left() < 4)) { later(soon, () => later(runUp(style), strike)); return; }
    later(Math.max(0, left() - k.hit - 0.02), () => later(runUp(style, Math.max(0.3, left())), strike));
  }
  async function liveKick(r, style, power, curl) {
    const f = makeShot({ result: r.out || null, bx: r.x, by: r.y, kx: null }, { style, power, curl, dur: r.ms / 1000 }); let end = null;
    const answer = () => {
      if (end.over) { f.waitFor = false; opts.onOver?.(); return; } const res = end.res, dv = end.dive, now = clock.elapsedTime; f.r = { ...f.r, result: res }; f.waitFor = false;
      if (dv) { const left = f.t0 + f.tHit - now; if (left < 0.26 && left > 0) G.slow = { from: now, to: now + left, k: 0.6 }; later(Math.max(0, Math.min(f.tHit * 0.8, Math.max(0.17, dv.rt / 1000)) - (now - f.t0)), () => keeperDive(f, spotIn(dv.x, dv.y), null)); }   // (a late dive gets a little slow motion. A save: his hands find the ball by themselves, see stepDive)
      G.kicks++; if (res === 'goal') G.goals++; G.res.push(res === 'goal'); G.pending = { result: res, done: end.last }; opts.onDecided?.(end);
    };
    r.final.then(d => { end = d; if (f.t0 != null && !G.dead) answer(); });
    const at = r.at ? await r.at : 0; if (G.dead) return;
    strikeAt(at, style, end ? 0.4 : 1.2, () => { if (end?.over) { opts.onOver?.(); return; } f.mine = true; launch(f); boot(power); struck(); if (end) answer(); else f.waitFor = true; });
  }

  // ---- you are the keeper: a real player shoots, you tap or swipe where to dive ----
  const shotFn = opts.shotFn || (() => api('/api/gk3d/shot')), diveFn = opts.diveFn || ((x, y, rt) => api('/api/gk3d/dive', { x, y, rt }));
  async function keeperTurn() {
    const s = await shotFn(); if (G.dead) return; if (s.over) { opts.onOver?.(); return; }
    if (s.error) { opts.onError?.(s.error); return; }
    G.shot = s; opts.onTaker?.(s.taker, s.n);
    if (opts.takerCast) { dress(S, opts.takerCast(s), `t${s.taker?.name}`); G.run.left = !!S.look?.l; placeShooter(G.spot); S.root.position.copy(S.idleAt); openCam('gk'); } S.root.visible = true;
    if (s.decided) G.noSave = true;   // it is going wide or onto the post: nothing to save (he may still dive, for show)
    {
      const r = { result: s.decided ? s.result : null, bx: s.x, by: s.y, kx: null }, style = s.style || rivalStyle(s.ms);
      const f = makeShot(r, { style, power: s.pw ?? 0.8, curl: s.cu ?? (rnd() - 0.5) * 0.4, dur: s.ms / 1000 }), ready = () => opts.onState?.({ kind: 'gk', kicks: G.kicks, goals: G.goals, res: G.res, ready: true, diving: true, planned: !!G.plan });
      const strike = () => {
        boot(SMOOTH ? s.pw ?? 0.8 : 0.8); stad.flash(0.4); launch(f); G.kickAt = f.t0; if (SMOOTH) { haptic('light'); CAM.jolt = 0.25; }
        if (!s.decided) B.fly.waitFor = true;
        else { G.kicks = s.n ?? G.kicks + 1; G.res.push(true); G.pending = { ...s }; opts.onDecided?.(s); }
        if (G.plan && !G.dived) { const pl = G.plan; G.plan = null; later(SMOOTH ? 0.17 : 0.06, () => { if (G.shot === s && !G.dived) commitDive(pl.x, pl.y, 0); }); }   // you chose before the kick: he goes now that it is struck
      };
      if (mode === 'live') { strikeAt(s.at, style, 0.5, strike); later(0.3, ready); } else later(1.6, () => { const hit = runUp(style); ready(); later(hit, strike); });
    }
  }
  // A keeper never goes before the ball is struck. Tap early and he only learns where to go: a ring marks it, you may
  // tap again to change it, and he dives the moment the taker hits the ball. Tap after the kick and he dives at once.
  function dive(x, y) {
    if (G.kind !== 'gk' || G.dived || !G.shot) return;
    x = THREE.MathUtils.clamp(x, 0, 1); y = THREE.MathUtils.clamp(y, 0, 1);
    if (!G.kickAt) { G.plan = { x, y }; showMark(x, y); haptic('light'); opts.onPlan?.(); return; }
    commitDive(x, y, Math.round((clock.elapsedTime - G.kickAt) * 1000));
  }
  async function commitDive(x, y, rt) {
    G.dived = true; const shot = G.shot;
    if (mark.visible) mark.out = clock.elapsedTime + 0.15;
    if (B.fly) keeperDive(B.fly, spotIn(x, y), null); haptic('medium');
    if (G.noSave) return;   // going wide or onto the post: the server already knows
    const r = await diveFn(x, y, rt); if (G.shot === shot) G.diveRes = r;
  }
  function settleKeeperShot() {   // the ball has arrived: what did the server say about your dive?
    const f = B.fly;
    if (!G.dived) { G.dived = true; const shot = G.shot; diveFn(0.5, 0.5, 9999).then(r => { if (G.shot === shot) G.diveRes = r; }); }
    if (!G.diveRes) return false;   // wait for the answer, the ball waits on the line
    const d = G.diveRes;
    f.waitFor = false;
    if (d.error) { opts.onError?.(d.error); f.r = { ...f.r, result: 'goal' }; return true; }
    f.r = { ...f.r, result: d.saved ? 'saved' : 'goal' };
    G.kicks = d.n ?? G.kicks + 1; G.goals = d.saves ?? G.goals + (d.saved ? 1 : 0); G.res.push(!!d.saved); G.pending = { ...d, result: f.r.result };
    return true;
  }

  // ---- replays: goals from a match, played back by themselves ----
  const script = opts.script || [];
  function autoShot() {
    const it = G.item, near = it.near;
    const kx = near ? THREE.MathUtils.clamp(it.x + (it.x < 0.5 ? 0.12 : -0.12), 0.1, 0.9) : it.x < 0.5 ? 0.78 : 0.22, r = { result: 'goal', bx: it.x, by: it.y, kx, ky: near ? Math.min(0.92, it.y + 0.05) : 0.6 };   // beaten: the wrong way, or the right way but not far enough
    playShot(r, { style: rivalStyle(700, it.wall), power: 0.8, curl: it.curl || 0 }, () => { sfx.kick?.(0.8); stad.flash(0.6); G.pending = r; G.kicks++; G.goals++; });
  }
  function nextItem() {
    if (G.n >= script.length) { G.busy = true; onEnd?.({ done: true }); return; }
    G.item = script[G.n]; opts.onItem?.(G.item, G.n); resetTurn('auto');
  }

  // ---- input: swipe to shoot; tap or swipe to dive ----
  const ray = new THREE.Raycaster(), plane = new THREE.Plane(V(0, 0, 1), 0), hit = V(0, 0, 0);
  const toGoal = (cx, cy) => { const rc = canvas.getBoundingClientRect(); ray.setFromCamera(new THREE.Vector2((cx - rc.left) / rc.width * 2 - 1, -((cy - rc.top) / rc.height) * 2 + 1), camera); return ray.ray.intersectPlane(plane, hit) ? { x: hit.x / GOAL_W + 0.5, y: 1 - hit.y / GOAL_H } : null; };
  let sw = null;
  canvas.addEventListener('pointerdown', e => {
    if (B.fly?.after && !G.moved && clock.elapsedTime - B.fly.after.t0 > 0.4) { skip(); return; }   // a tap during the celebration skips it
    if (G.kind === 'gk') { if (G.shot && !G.dived && !B.fly?.after) { const g = toGoal(e.clientX, e.clientY); if (g) { opts.onTrail?.(null); dive(g.x, g.y); } } return; }
    if (G.busy) return; const rc = canvas.getBoundingClientRect(); sw = { x0: e.clientX, y0: e.clientY, t0: performance.now(), pts: [[e.clientX - rc.left, e.clientY - rc.top]] }; canvas.setPointerCapture?.(e.pointerId);
  });
  canvas.addEventListener('pointermove', e => { if (!sw) return; const rc = canvas.getBoundingClientRect(); sw.pts.push([e.clientX - rc.left, e.clientY - rc.top]); opts.onTrail?.(sw.pts); });
  canvas.addEventListener('pointerup', e => {
    if (!sw) return; const s = sw; sw = null; opts.onTrail?.(null);
    const rc = canvas.getBoundingClientRect(), dx = e.clientX - s.x0, dy = e.clientY - s.y0, len = Math.hypot(dx, dy), dt = Math.max(16, performance.now() - s.t0);
    if (dy > -rc.height * 0.08 || len < 40) { opts.onHint?.(); return; }
    const g = toGoal(e.clientX, e.clientY); if (!g) return;
    const speed = (len / rc.height) / (dt / 1000), power = THREE.MathUtils.clamp(0.45 + speed * 0.11, 0, 1);   // a normal flick lands in the good zone
    const mid = s.pts[Math.floor(s.pts.length / 2)] || s.pts[0]; let chord = (mid[0] - (s.pts[0][0] + (e.clientX - rc.left)) / 2) / rc.width;
    if (SMOOTH) { let far = 0; const [x0, y0] = s.pts[0]; for (const [x, y] of s.pts) { const o = ((x - x0) * -dy + (y - y0) * dx) / len; if (Math.abs(o) > Math.abs(far)) far = o; } chord = far / rc.width; }   // the widest point of the finger's curve, away from the straight line
    opts.onPower?.(power);
    shoot(g.x, g.y, power, THREE.MathUtils.clamp(chord * 4, -1, 1));
  });

  // ---- loop ----
  const clock = new THREE.Clock();
  let timers = [];
  const later = (sec, fn) => timers.push({ t: clock.elapsedTime + sec, fn });
  function resize() { const w = host.clientWidth || innerWidth, h = host.clientHeight || innerHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 0.7 ? 54 : 40; camera.updateProjectionMatrix(); }
  const ro = new ResizeObserver(resize); ro.observe(host); resize();
  function afterTurn() {
    const r = G.pending;
    const go = G.go = () => {
      if (G.moved || G.dead) return; G.moved = true; opts.onSkippable?.(false);
      if (G.kind === 'auto') { G.n++; nextItem(); return; }
      if (r?.done) { G.busy = true; onEnd?.(r); } else { G.n++; resetTurn(opts.nextKind ? opts.nextKind(G) : G.kind); }
    };
    later(G.kind === 'auto' ? 2.9 : r?.result === 'goal' ? 3.2 : r?.result === 'pending' ? 0.5 : G.kind === 'gk' ? 2.4 : 2.9, go);
  }
  function skip() {   // jump past the celebration to the next kick (or the end)
    const f = B.fly; if (!f?.after || G.moved || G.dead) return false;
    G.slow = null;
    timers = [];
    if (!f.after.done) { f.after.done = true; afterTurn(); timers = []; }
    G.go?.(); return true;
  }
  // After the shot: gravity, bounces, the net, the boards behind the goal. Always in the same steps of 1/60 s, so a shot rebounds in the same way at 30 and at
  // 60 pictures a second; between two steps the ball is drawn on the line from one to the other.
  function ballPhysics(P, dt) {
    if (P.hold) { const k = ss(0.02, 0.3, clock.elapsedTime - P.t0); ball.position.lerp(heldAt(v3), k < 1 ? 1 - (1 - Math.min(1, 0.12 + k)) ** (dt / TICK) : 1); B.w.multiplyScalar(0.7 ** (dt / TICK)); hug(); return; }
    if (SMOOTH) {
      if (P.p.distanceToSquared(K.root.position) < 9) readBody(P.body, K); else P.body.n = 0;
      P.acc += dt; while (P.acc >= TICK) { P.q.copy(P.p); tick(P, heard); web.step(TICK); P.acc -= TICK; } ball.position.lerpVectors(P.q, P.p, P.acc / TICK); B.w.copy(P.w); return;
    }
    P.acc += dt; while (P.acc >= TICK) { P.q.copy(P.p); ballTick(P); P.acc -= TICK; }
    ball.position.lerpVectors(P.q, P.p, P.acc / TICK);
    if (P.p.y < BALL_R + 0.02) B.w.lerp(v1.crossVectors(UP, P.v).divideScalar(BALL_R), 1 - Math.exp(-dt * 12)); else if (P.hit) B.w.multiplyScalar(Math.exp(-dt * 4));   // on the grass it rolls the way it goes
    if (P.hit && !P.hitDone) { const a = P.hit.a * Math.exp(-(clock.elapsedTime - P.hit.t) * 4.5); P.hitDone = a <= 0.02; pushNet(net, P.hit.x, P.hit.y, P.hitDone ? 0 : a); }
  }
  function ballTick(P) {
    const n = 4, h = TICK / n, hw = GOAL_W / 2 - BALL_R;
    for (let i = 0; i < n; i++) {
      P.v.y -= 9.81 * h; P.p.addScaledVector(P.v, h);
      if (P.p.y < BALL_R) { P.p.y = BALL_R; if (P.v.y < -0.9) { P.v.y = -P.v.y * 0.5; P.v.x *= 0.85; P.v.z *= 0.85; } else P.v.y = 0; }
      if (P.p.y <= BALL_R + 1e-3) { const fr = Math.exp(-1.5 * h); P.v.x *= fr; P.v.z *= fr; }   // rolling slows down
      if (P.net) {   // in the goal: the net catches it and it drops
        const back = -2 + BALL_R, roof = GOAL_H * 0.8 + (P.p.z + 2) / 2 * GOAL_H * 0.2 - BALL_R;
        if (P.p.z < back) { P.p.z = back; if (P.v.z < 0) { P.hit ??= { x: P.p.x, y: P.p.y, t: clock.elapsedTime, a: THREE.MathUtils.clamp(-P.v.z * 0.04, 0.2, 0.75) }; P.v.z = -P.v.z * 0.03; P.v.x *= 0.3; P.v.y *= 0.3; } }
        if (Math.abs(P.p.x) > hw) { P.p.x = Math.sign(P.p.x) * hw; P.v.x = -P.v.x * 0.15; }
        if (P.p.y > roof) { P.p.y = roof; P.v.y = -Math.abs(P.v.y) * 0.2; }
        if (P.p.z > -BALL_R) { P.p.z = -BALL_R; P.v.z = Math.min(0, P.v.z); }
        if (P.hit) { const dr = Math.exp(-2.5 * h); P.v.x *= dr; P.v.z *= dr; }   // the net and the grass in the goal soak it up
      } else {
        if (P.p.z < -6.8) { P.p.z = -6.8; P.v.z = -P.v.z * 0.3; P.v.x *= 0.5; }   // the boards behind the goal
        const out = GOAL_W / 2 + BALL_R, roofAt = z => GOAL_H * 0.8 + (z + 2) / 2 * GOAL_H * 0.2 + BALL_R;
        if (P.p.z < 0 && P.p.z > -2 - BALL_R && Math.abs(P.p.x) < out && P.p.y < roofAt(Math.max(-2, P.p.z))) {   // inside the net from outside: push it back out the way it came
          const pz = P.p.z - P.v.z * h, px = P.p.x - P.v.x * h;
          if (pz <= -2 - BALL_R + 1e-3 || P.v.z > 0 && P.p.z < -1.6) { P.p.z = -2 - BALL_R; P.v.z = -Math.abs(P.v.z) * 0.12; P.v.x *= 0.5; }   // the back of the net
          else if (Math.abs(px) >= out - 1e-3) { P.p.x = Math.sign(px) * out; P.v.x = -P.v.x * 0.15; }   // the side netting
          else { P.p.y = roofAt(Math.max(-2, P.p.z)); P.v.y = Math.abs(P.v.y) * 0.25; P.v.x *= 0.8; P.v.z *= 0.8; }   // the roof
        }
      }
    }
  }
  function due(now) {   // what was planned for this moment
    let ready = false; for (let i = 0; i < timers.length; i++) if (now >= timers[i].t) ready = true; if (!ready) return;
    const list = timers.filter(x => now >= x.t); timers = timers.filter(x => now < x.t); for (const x of list) if (!G.dead) x.fn();
  }
  function step(dt) {
    const now = clock.elapsedTime; if (SMOOTH) { begin(S); begin(K); due(now); S.mixer.update(S.fresh ? 0 : dt); K.mixer.update(K.fresh ? 0 : dt); S.fresh = K.fresh = false; keepMove(S); keepMove(K); } else { undo(S); undo(K); S.mixer.update(dt); K.mixer.update(dt); } for (const w of WALL) if (w.root.visible) { undo(w); w.mixer.update(dt); }
    stad.update(dt, camera); if (!SMOOTH) due(now); else if (G.tk && !G.thud && !B.fly && now >= G.tk - G.lead) boot(G.pw ?? 0.75);   // (a little earlier on a phone whose speaker is late)
    stepWait(now, dt); stepDive(now, dt); stepReact(S, now, dt); stepReact(K, now, dt); if (SMOOTH) { stepAside(now, dt); stepLife(now, dt); } reachDive(now); stepWall(now);
    const f = B.fly;
    stepMark(now);
    if (f && !f.after) {
      let tt = now - f.t0;
      if (SMOOTH && f.waitFor && !f.mine && G.dived && G.diveRes) settleKeeperShot();   // the answer is here before the ball: no need to wait at his hands
      if (f.waitFor && tt >= f.tHit && (f.mine || !settleKeeperShot())) { f.t0 += tt - f.tHit; tt = f.tHit; }   // the answer is still on its way: the moment stands still at his hands
      const end = f.waitFor ? f.tHit : f.r.result === 'saved' ? f.tHit : f.r.result === 'pending' ? f.tHit * 0.93 : f.dur;
      if (SMOOTH && !f.rang && !f.waitFor && f.r.result === 'post' && tt >= end - G.lead) { f.rang = true; sfx.post?.(f.F.vel(end, v1).length(), side3()); }
      f.F.pos(Math.min(end, tt), ball.position); if (f.F.spin) f.F.spin(Math.min(end, tt), B.w); if (tt >= end && !f.waitFor) landShot(tt - end);
    } else if (f?.after) {
      const a = f.after;
      if (a.P) ballPhysics(a.P, dt);
      if (now - a.t0 >= a.dur && !a.done) { a.done = true; afterTurn(); }
    }
    stepTrail(!!B.fly && !B.fly.after, dt); if (SMOOTH) { stepEyes(now, dt); seeHim(dt); }
    if (B.w.lengthSq() > 1e-3 && !(f?.after && f.after.type === 'freeze')) { const a = B.w.length(); ball.quaternion.premultiply(spinQ.setFromAxisAngle(spinA.copy(B.w).divideScalar(a), a * dt)); }
    {   // Golo: bounces when happy, droops when not, sways while he waits
      const t = now - GL.t0, b = GL.root.children.length ? GL.poses[GL.cur] : null;
      if (GL.back && now >= GL.back) { GL.back = 0; goloPose('wave'); }
      if (b) {
        const dj = GL.dodge ? now - GL.dodge : -1; if (dj > 0.9) GL.dodge = 0;
        b.position.y = dj >= 0 && dj < 0.9 ? Math.sin(dj / 0.9 * Math.PI) * 2.4 : GL.cur === 'golazo' ? Math.abs(Math.sin(t * 7.5)) * 1.1 * Math.exp(-t * 0.6) : GL.cur === 'nooo' ? Math.sin(t * 30) * 0.04 * Math.exp(-t * 2) : Math.sin(now * 2.2) * 0.06;
        b.rotation.z = GL.cur === 'wave' ? Math.sin(now * 1.6) * 0.06 : GL.cur === 'sad' ? -0.08 * Math.min(1, t * 2) : 0;
      }
    }
    stepCam(dt);
    if (camTo) { camera.position.lerp(camTo.pos, 1 - Math.exp(-dt * 2.2)); camLook.lerp(camTo.look, 1 - Math.exp(-dt * 4)); }
    camera.lookAt(camLook);
    if (CAM.jolt > 0.01) { const j = CAM.jolt *= Math.exp(-dt * 7); camera.rotateX(Math.sin(now * 55) * j * 0.006); camera.rotateY(Math.sin(now * 43 + 1) * j * 0.005); }   // a short knock
    if (camShake > 0) { camShake = Math.max(0, camShake - dt); camera.position.x += (Math.random() - 0.5) * camShake * 0.25; camera.position.y += (Math.random() - 0.5) * camShake * 0.18; }
  }
  const spinQ = new THREE.Quaternion(), spinA = V(0, 0, 0);
  let raf = 0, last = performance.now(), tickAt = last, beat = 16.7;
  // slow phone? draw at a slightly lower resolution instead of stuttering
  const perf = { n: 0, sum: 0 };
  function tune(ms) {
    perf.n++; perf.sum += ms; if (perf.n < 90) return;
    const avg = perf.sum / perf.n; perf.n = perf.sum = 0; const pr = renderer.getPixelRatio();
    if (avg > 26 && pr > 1) { renderer.setPixelRatio(Math.max(1, pr - 0.25)); resize(); }
    else if (avg < 14 && pr < Math.min(devicePixelRatio || 1, 2)) { renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2, pr + 0.25)); resize(); }
  }
  // The duel: whole quality levels. Too slow for 45 pictures in a row → one level down at once. Back up only between two kicks, and never to a level that was too slow.
  function setLevel(v) {
    const L = LEVELS[Q.v = v], px = Math.min(devicePixelRatio || 1, L.px); if (renderer.getPixelRatio() !== px) { renderer.setPixelRatio(px); resize(); }
    if (sun.shadow.mapSize.x !== L.sh) { sun.shadow.mapSize.set(L.sh, L.sh); sun.shadow.map?.dispose(); sun.shadow.map = null; Q.pic = 0; }
    stad.crowdSize(L.fans); S.lod.body = S.lod.hair = L.s; K.lod.body = K.lod.hair = L.k; renderer.gzq = LEVELS.length - v; Q.n = Q.all = Q.late = 0; Q.skip = 30;
  }
  function watch(ms) {
    if (Q.skip) { Q.skip--; return; } Q.all++; if (ms > 19.5) Q.late++;
    Q.ms[Q.n++] = ms; if (Q.n < Q.ms.length) return; Q.n = 0; Q.ms.sort(); const mid = Q.ms[22]; if (mid < 21 || Q.locked) return;
    const low = Q.v === LEVELS.length - 1; Q.first ??= { v: Q.v, mid };
    if ((low || Q.v - Q.first.v >= 2) && mid > Q.first.mid * 0.9) { const v = Q.first.v; if (v !== Q.v) setLevel(v); Q.locked = true; return; }   // nothing helps: the phone itself holds the speed down (battery saving), so keep the better picture
    if (!low) { Q.fails.push(Q.v); setLevel(Q.v + 1); }
  }
  function calmLevel() {
    if (!SMOOTH || Q.locked) return; if (Q.v > Q.best && !Q.fails.includes(Q.v - 1) && Q.all > 150 && Q.late < Q.all * 0.03) { Q.up = true; setLevel(Q.v - 1); } Q.all = Q.late = 0;
  }
  function timeScale() {
    const f = B.fly, now = clock.elapsedTime;
    if (SMOOTH && f?.waitFor && (f.mine || G.dived)) { const left = f.t0 + f.tHit - now; if (left < 0.16) return Math.max(0.08, left / 0.16); }   // the answer is still on its way: the ball slows down just before the hands
    const s = G.slow; if (!s || now < s.from || now >= s.to) return 1; const k = s.k ?? 0.33;
    return s.soft ? 1 - (1 - k) * Math.min(1, 0.35 + ss(s.from, s.from + 0.03, now)) * (1 - ss(s.to - 0.07, s.to, now)) : k;   // soft: it slides into slow motion and out of it
  }
  const loop = now => {
    if (G.dead) return; raf = requestAnimationFrame(loop);
    const ms = now - last; if (SMOOTH) { const gap = now - tickAt; tickAt = now; if (gap < 100) beat += (gap - beat) * 0.05; if (beat < 11.5 && ms < 9.5) return; }   // a 120 Hz screen: every second picture is enough, and the phone stays cool
    const dt = Math.max(0, Math.min(SMOOTH ? 0.1 : 0.05, ms / 1000)) * timeScale(); last = now; if (ms < 200) SMOOTH ? watch(ms) : tune(ms);
    clock.elapsedTime += dt; const w0 = performance.now(); step(dt); draw(); renderer.gzms = performance.now() - w0;
  };
  // soft dark spots where feet, bodies and the ball are near the grass: they tie everything to the ground, also between two shadow pictures of a slow phone
  const SPOTS = 7, dark = SMOOTH ? (() => {
    const tx = canvasTex(64, 64, (g, w) => { const r = g.createRadialGradient(w / 2, w / 2, 1, w / 2, w / 2, w / 2); r.addColorStop(0, 'rgba(0,0,0,.62)'); r.addColorStop(0.45, 'rgba(0,0,0,.3)'); r.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = r; g.fillRect(0, 0, w, w); });
    const geo = new THREE.PlaneGeometry(1, 1); geo.rotateX(-Math.PI / 2); const m = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ map: tx, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -8, toneMapped: false }), SPOTS); m.frustumCulled = false; m.renderOrder = 1; scene.add(m); return m;
  })() : null, spotM = new THREE.Matrix4();
  function spot(i, p, size, high) {   // p: what is above the grass, high: from this height on nothing is seen
    const k = Math.max(0, 1 - Math.max(0, p.y) / high), s = size * (0.55 + 0.45 * k) * (k > 0.02 ? Math.min(1, k * 2.2) : 0); spotM.makeScale(s, 1, s); spotM.setPosition(p.x, 0.008 + i * 0.0004, p.z); dark.setMatrixAt(i, spotM);
  }
  function stepSpots() {
    let i = 0; for (let n = 0; n < 2; n++) { const P = n ? K : S; if (!P.root.visible) { v1.set(0, 9, 0); spot(i++, v1, 0, 1); spot(i++, v1, 0, 1); spot(i++, v1, 0, 1); continue; }
      for (let k = 0; k < 2; k++) { posOf(P.bones[k ? 'LeftFoot' : 'RightFoot'], v1); posOf(P.bones[k ? 'LeftToeBase' : 'RightToeBase'], v2); v1.lerp(v2, 0.45); v1.y -= 0.06; spot(i++, v1, 0.42, 0.45); } posOf(P.bones.Hips, v1); v1.y -= 0.12; spot(i++, v1, 1.15, 1.25); }
    v1.copy(ball.position); v1.y -= BALL_R; spot(i, v1, 0.5, 1.1); dark.instanceMatrix.needsUpdate = true;
  }
  function stepLight(dt) {   // the light follows the man who celebrates once the camera has turned to him
    const m = camMv, him = m?.around && clock.elapsedTime - m.t0 > m.dur * 0.3; if (him) { posOf(S.bones.Hips, v2); lightAt(v2.x, v2.z, 3.2, 3.2); } else lightAt(SHADE.x, SHADE.z, SHADE.w, SHADE.d);
  }
  function draw() { if (SMOOTH) { stepSpots(); stepLight(); } if (SMOOTH && Q.pic++ % LEVELS[Q.v].every === 0) renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); }
  // nothing is worked out or drawn while the game cannot be seen
  const tgApp = globalThis.Telegram?.WebApp, phone = /ios|android/.test(tgApp?.platform || ''); let away = false;
  const pause = () => { if (document.hidden || away) { cancelAnimationFrame(raf); raf = 0; } else if (!raf && !G.dead) { last = performance.now(); raf = requestAnimationFrame(loop); } };
  const goAway = () => { away = phone; pause(); }, comeBack = () => { away = false; pause(); };
  // Behind the loading bar: all moves of this duel, both shirts and hair of both players, every picture and every drawing recipe go to the phone's graphics chip,
  // so that nothing has to be prepared when the ball is struck.
  async function warm() {
    const jobs = [], say = k => opts.onProgress?.(0.8 + k * 0.2), own = mode === 'live' ? 'live' : 'own';
    for (const kind of ['pen', 'gk']) {
      const who = castOf(kind, G), l = cleanLook(who.shooter?.look || S.look); jobs.push(() => dress(S, who.shooter, `s${seed}:0`), () => dress(K, who.keeper, `k${seed}`));
      for (const style of ['normal', 'placed', 'power', 'curl', 'outside', 'chip']) { for (const steps of new Set(STEPS[own][kind])) jobs.push(() => M.kick({ left: !!l.l, steps, style })); if (own === 'own') jobs.push(() => M.kick({ left: !!l.l, steps: 1, style, stutter: true })); }
      if (FESTS[l.e]) jobs.push(() => M.fest(FESTS[l.e]));
    }
    for (const n of ['celebrate', 'frustrated', ...Object.keys(CONTACT)]) jobs.push(() => M.clip(n + '_m')); for (const r of ['plane', 'point', 'fists']) jobs.push(() => M.run(r));
    jobs.push(() => { const f = makeShot({ bx: 0.2, by: 0.95, result: null }, { style: 'normal', curl: 0.4 }), P = realLanding({ ...f, r: { result: 'saved' } }, null, 0); for (let i = 0; i < 30; i++) tick(P, () => {}); });   // the ball's sums once, so the first real kick is not the first time
    let t0 = performance.now(); const rest = async k => { if (performance.now() - t0 < 10) return; say(k); await breath(); t0 = performance.now(); };
    for (let i = 0; i < jobs.length; i++) { jobs[i](); await rest(i / jobs.length * 0.6); }
    const was = [], pics = new Set(), add = v => { if (v?.isTexture) pics.add(v); };
    scene.traverse(o => { if (o.isLight || o === S.shade || o === K.shade) return; was.push([o, o.visible, o.frustumCulled]); o.visible = true; o.frustumCulled = false; const m = o.material; if (m) { Object.values(m).forEach(add); for (const u of [m.uniforms, m.userData.u]) if (u) Object.values(u).forEach(x => add(x?.value)); } });
    for (const P of [S, K]) P.own.shirts.forEach(add);
    try { await renderer.compileAsync(scene, camera); } catch {} say(0.8); t0 = performance.now(); let i = 0; for (const x of pics) { if (x.image) renderer.initTexture(x); await rest(0.8 + 0.15 * ++i / pics.size); }
    const gl = renderer.getContext(); renderer.setViewport(0, 0, 8, 8); renderer.gzwarm = renderer.shadowMap.needsUpdate = true; renderer.render(scene, camera); renderer.gzwarm = false; gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));   // one tiny picture with everything in it
    for (const [o, v, f] of was) { o.visible = v; o.frustumCulled = f; } resize(); say(1);
  }
  if (SMOOTH) { await warm(); setLevel(Q.v); }
  clock.elapsedTime = 0;
  sfx.ambience?.(true);
  if (mode === 'replay') nextItem(); else resetTurn(opts.nextKind ? opts.nextKind(G) : mode === 'gk' ? 'gk' : mode === 'fk' ? 'fk' : 'pen');
  if (SMOOTH) { step(0); draw(); }   // the first picture is there before the loading bar goes away
  document.addEventListener('visibilitychange', pause); tgApp?.onEvent?.('deactivated', goAway); tgApp?.onEvent?.('activated', comeBack);
  last = performance.now(); raf = requestAnimationFrame(loop);
  return {
    stop() {   // everything goes back: the loop, the listeners and all the memory of the graphics chip
      if (G.dead) return; G.dead = true; cancelAnimationFrame(raf); ro.disconnect(); document.removeEventListener('visibilitychange', pause); tgApp?.offEvent?.('deactivated', goAway); tgApp?.offEvent?.('activated', comeBack);
      if (SMOOTH && !Q.locked && (Q.fails.length || Q.up)) saveLevel(Q.v);
      stad.dispose(); [S, K, ...WALL].forEach(p => p.dispose()); releasePlayers();
      scene.traverse(o => { o.geometry?.dispose(); const m = o.material; if (m) { for (const x of Object.values(m)) if (x?.isTexture) x.dispose(); m.dispose(); } }); sun.shadow.map?.dispose(); scene.clear();
      renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); sfx.ambience?.(false);
    },
    shoot, dive, skip,
    debug: { shootAs: async k => { G.busy = true; liveKick(await kickFn(k.x, k.y), k.style, k.pw, k.cu); }, Q, setLevel, watch, calmLevel, clock, scene, camera, renderer, S, K, ball, G, B, M, stad, WALL, kick(r, power = 0.75, curl = 0, style = null) { if (G.busy) return; G.busy = true; playShot(r, { style: style || styleOf(r.bx, r.by, power, curl), power, curl }); G.kicks++; G.res.push(r.result === 'goal'); G.pending = { ...r, kicks: G.kicks }; }, frame(dt = 1 / 30, n = 1) { cancelAnimationFrame(raf); for (let i = 0; i < n; i++) { const d = dt * timeScale(); clock.elapsedTime += d; step(d); } draw(); }, resume() { last = performance.now(); raf = requestAnimationFrame(loop); } },
  };
}
