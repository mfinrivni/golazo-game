// Golazo · the 3D football games: penalty, free kick, goalkeeper, duel turns and goal replays. Loaded only when needed.
// Characters and animations: Mixamo (Bryce takes the kicks, Adam keeps goal), converted to compressed GLB in /3d.
import * as THREE from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js';
import { buildStadium } from './stadium3d.js';
import { buildGolo } from './golo3d.js';

const GOAL_W = 7.32, GOAL_H = 2.44, SPOT_Z = 11, BALL_R = 0.11;
let ASSETS = null;   // loaded once, reused for every game

function canvasTex(w, h, draw, repeat) {
  const c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  return t;
}
function seeded(k) { let x = k >>> 0 || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

async function loadAssets(onProgress) {
  if (ASSETS) return ASSETS;
  const loader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder), got = {}, total = {};
  const one = url => new Promise((res, rej) => loader.load(url, res, e => { got[url] = e.loaded; total[url] = e.total || 1.7e6; const a = Object.values(got).reduce((x, y) => x + y, 0), b = Object.values(total).reduce((x, y) => x + y, 0); onProgress?.(Math.min(1, a / Math.max(b, 3.2e6))); }, rej));
  const [shooter, keeper] = await Promise.all([one('/3d/shooter.glb?v=1'), one('/3d/keeper.glb?v=1')]);
  return (ASSETS = { shooter, keeper });
}

function netGeometry(bulge) {
  // The net as lines: back wall at z = -2, sloping roof, two sides. bulge = {x, y, a} pushes it out where the ball hits.
  const pts = [], hw = GOAL_W / 2, D = 2, push = (x, y, z) => { if (!bulge) return [x, y, z]; const d = Math.hypot(x - bulge.x, y - bulge.y); return [x, y, z - bulge.a * Math.max(0, 1 - d / 1.3)]; };
  const seg = (a, b) => pts.push(...push(...a), ...push(...b));
  for (let i = 0; i <= 24; i++) { const x = -hw + i * GOAL_W / 24; seg([x, 0, -D], [x, GOAL_H * 0.8, -D]); seg([x, GOAL_H * 0.8, -D], [x, GOAL_H, 0]); }
  for (let j = 0; j <= 8; j++) { const y = j * GOAL_H * 0.8 / 8; seg([-hw, y, -D], [hw, y, -D]); }
  for (let j = 1; j <= 6; j++) { const k = j / 6, y = GOAL_H * 0.8 + k * GOAL_H * 0.2, z = -D + k * D; seg([-hw, y, z], [hw, y, z]); }
  for (const s of [-1, 1]) { for (let j = 0; j <= 8; j++) { const y = j * GOAL_H / 8, z = y > GOAL_H * 0.8 ? -D * (GOAL_H - y) / (GOAL_H * 0.2) : -D; seg([s * hw, y, 0], [s * hw, y, z]); }
    for (let i = 0; i <= 6; i++) { const z = -i * D / 6; seg([s * hw, 0, z], [s * hw, z > -D * 0.01 ? GOAL_H : GOAL_H * 0.8 + (z + D) / D * GOAL_H * 0.2, z]); } }
  const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3)); return g;
}
function buildGoal(scene) {
  const white = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.35 }), r = 0.06, hw = GOAL_W / 2 + r;
  for (const s of [-1, 1]) { const p = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL_H + r, 16), white); p.position.set(s * hw, (GOAL_H + r) / 2, 0); p.castShadow = true; scene.add(p); }
  const bar = new THREE.Mesh(new THREE.CylinderGeometry(r, r, GOAL_W + 4 * r, 16), white); bar.rotation.z = Math.PI / 2; bar.position.set(0, GOAL_H + r, 0); bar.castShadow = true; scene.add(bar);
  const net = new THREE.LineSegments(netGeometry(null), new THREE.LineBasicMaterial({ color: 0xffffff, transparent: true, opacity: 0.55 })); scene.add(net);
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

function prepChar(gltf, recolor, root = gltf.scene) {
  const bones = {}, mats = {};
  root.traverse(o => {
    if (o.isMesh) { o.castShadow = true; o.frustumCulled = false; const rc = recolor?.(o.name); if (rc) { o.material = new THREE.MeshStandardMaterial({ color: rc, roughness: 0.75, normalMap: o.material.normalMap || null }); mats[o.name] = o.material; } }
    if (o.isBone) bones[o.name.replace(/^mixamorig\d*:?/, '')] = o;
  });
  const mixer = new THREE.AnimationMixer(root), clips = Object.fromEntries(gltf.animations.map(c => [c.name, c]));
  return { root, bones, mixer, clips, mats };
}
// Plays one clip on its own from time t and samples a bone's world position (used to line the animations up with the ball)
function sample(ch, clip, bone, n = 60) {
  const a = ch.mixer.clipAction(clip); ch.mixer.stopAllAction(); a.reset().play(); const out = [], v = new THREE.Vector3();
  for (let i = 0; i <= n; i++) { const t = clip.duration * i / n; ch.mixer.setTime(t); ch.root.updateMatrixWorld(true); ch.bones[bone].getWorldPosition(v); out.push({ t, p: v.clone() }); }
  a.stop(); ch.mixer.setTime(0); return out;
}

// mode: 'pen' (penalties), 'fk' (free kicks with a wall), 'gk' (you keep goal), 'duel' (turns given by opts.nextKind),
// 'replay' (goals played back by themselves from opts.script).
export async function start(host, opts) {
  const mode = opts.mode || 'pen';
  const { api, t, color = 0x2f7de1, sfx = {}, haptic = () => {}, onEnd, onProgress } = opts;
  const canvas = document.createElement('canvas'); canvas.className = 'p3cv'; host.prepend(canvas);
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block' });   // fit the screen on high-res (Retina) phones too
  let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' }); } catch { canvas.remove(); throw new Error('webgl'); }
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.05;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 300);
  const V = (x, y, z) => new THREE.Vector3(x, y, z), UP = V(0, 1, 0);
  scene.add(new THREE.HemisphereLight(0xdde8ff, 0x1e4d2b, 1.1));
  const sun = new THREE.DirectionalLight(0xfff6e0, 2.6); sun.position.set(-8, 18, 16); sun.castShadow = true;
  Object.assign(sun.shadow.camera, { left: -14, right: 14, top: 14, bottom: -4, near: 1, far: 70 }); sun.shadow.mapSize.set(1024, 1024); sun.shadow.bias = -0.0005; scene.add(sun);
  const title = opts.title || t('p3');
  const stad = buildStadium(scene, { level: 8, team: opts.stadiumColor || color, goals: ['S'], cheapFar: true, pixelRatio: renderer.getPixelRatio(), screenText: title.toUpperCase(), screenSmall: '' });
  const net = buildGoal(scene);
  const ball = new THREE.Mesh(new THREE.SphereGeometry(BALL_R, 32, 16), new THREE.MeshStandardMaterial({ map: ballTexture(), roughness: 0.45 })); ball.castShadow = true; scene.add(ball);
  // a soft white trail behind the flying ball, so the shot is easy to follow on a small screen
  const TN = 18, trailPts = [], trailGeo = new THREE.BufferGeometry();
  trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(TN * 2 * 3), 3));
  trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(TN * 2 * 4), 4));
  const idx = []; for (let i = 0; i < TN - 1; i++) { const a = i * 2; idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2); } trailGeo.setIndex(idx);
  const trail = new THREE.Mesh(trailGeo, new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
  trail.frustumCulled = false; trail.visible = false; scene.add(trail);
  function stepTrail(on) {
    if (on) { trailPts.unshift(ball.position.clone()); if (trailPts.length > TN) trailPts.pop(); } else if (trailPts.length) trailPts.pop();
    trail.visible = trailPts.length > 1; if (!trail.visible) return;
    const pos = trailGeo.attributes.position, col = trailGeo.attributes.color, view = V(0, 0, 0);
    for (let i = 0; i < TN; i++) {
      const pnt = trailPts[Math.min(i, trailPts.length - 1)], nxt = trailPts[Math.min(i + 1, trailPts.length - 1)];
      const dir = pnt.clone().sub(nxt); if (dir.lengthSq() < 1e-8) dir.set(0, 0, 1);
      view.copy(camera.position).sub(pnt); const side = dir.cross(view).normalize(), w = BALL_R * 0.9 * (1 - i / TN), a = i < trailPts.length ? 0.5 * (1 - i / TN) : 0;
      pos.setXYZ(i * 2, pnt.x + side.x * w, pnt.y + side.y * w, pnt.z + side.z * w); pos.setXYZ(i * 2 + 1, pnt.x - side.x * w, pnt.y - side.y * w, pnt.z - side.z * w);
      col.setXYZW(i * 2, 1, 1, 1, a); col.setXYZW(i * 2 + 1, 1, 1, 1, a);
    }
    pos.needsUpdate = true; col.needsUpdate = true;
  }

  const A = await loadAssets(onProgress);
  // fresh copies every game: the loaded players are shared, and a used one would still stand where the last game left him
  const fresh = gltf => { const r = cloneSkinned(gltf.scene); r.position.set(0, 0, 0); r.rotation.set(0, 0, 0); return r; };
  const S = prepChar(A.shooter, n => (/Shirt/.test(n) ? new THREE.Color(color) : /Shorts/.test(n) ? new THREE.Color(opts.shorts || 0xf2f2f2) : null), fresh(A.shooter));
  const K = prepChar(A.keeper, n => (/Hoodie/.test(n) ? new THREE.Color(opts.keeperColor || 0xff7a00) : /Pants/.test(n) ? new THREE.Color(0x1b1b1b) : null), fresh(A.keeper));
  scene.add(S.root, K.root);
  // Golo, the mascot, stands on the crossbar and reacts to every shot (one model per pose, only one shown)
  const GL = { root: new THREE.Group(), poses: {}, cur: '', t0: 0, back: 0, dodge: 0 };
  GL.root.position.set(2.45, GOAL_H + 0.12, 0.02); GL.root.scale.setScalar(0.44); GL.root.rotation.y = -0.15; scene.add(GL.root);
  for (const p of ['wave', 'golazo', 'sad', 'nooo']) { const g = buildGolo(THREE, { pose: p, lite: true, noShadow: true }); g.visible = false; GL.root.add(g); GL.poses[p] = g; }
  const goloPose = p => { for (const [k, g] of Object.entries(GL.poses)) g.visible = k === p; GL.cur = p; GL.t0 = clock.elapsedTime; };
  GL.poses.wave.visible = true; GL.cur = 'wave';   // (the game clock starts further down)
  const setKit = (ch, shirt, shorts) => { for (const [n, m] of Object.entries(ch.mats)) { if (/Shirt|Hoodie/.test(n) && shirt != null) m.color.set(shirt); if (/Shorts/.test(n) && shorts != null) m.color.set(shorts); } };
  S.root.rotation.y = Math.PI;   // faces the goal while we measure the animations
  // Line the kick up: find the moment the kicking foot moves fastest near the grass, and put the ball exactly there
  const feet = ['RightFoot', 'LeftFoot'].map(b => ({ b, s: sample(S, S.clips.kick, b) }));
  let kickT = 0.8, footAt = V(0, 0, 0), best = 0;
  for (const { s } of feet) for (let i = 1; i < s.length; i++) { const sp = s[i].p.distanceTo(s[i - 1].p) / (s[i].t - s[i - 1].t); if (s[i].p.y < 0.45 && s[i].p.z < s[i - 1].p.z && sp > best) { best = sp; kickT = s[i].t; footAt = s[i].p.clone(); } }
  footAt.y = 0;
  const hk = sample(S, S.clips.kick, 'Hips', 2)[0].p, hi = sample(S, S.clips.idle, 'Hips', 2)[0].p, idleOff = V(hk.x - hi.x, 0, hk.z - hi.z);
  // How far and how high each keeper move reaches, and when
  const reach = {};
  for (const name of ['dive_l', 'dive_r', 'block_l', 'block_r', 'catch_high', 'catch_mid', 'catch_low', 'miss']) {
    const L = sample(K, K.clips[name], 'LeftHand', 50), R = sample(K, K.clips[name], 'RightHand', 50);
    let bi = 0, bx = 0; L.forEach((l, i) => { const m = l.p.clone().add(R[i].p).multiplyScalar(0.5); const e = Math.abs(m.x) + Math.max(0, m.y - 1) * 0.6; if (e > bx) { bx = e; bi = i; } });
    const mid = L[bi].p.clone().add(R[bi].p).multiplyScalar(0.5); reach[name] = { t: L[bi].t, x: mid.x, y: mid.y };
  }
  const hipAt0 = {}; for (const n of ['celebrate', 'frustrated']) hipAt0[n] = sample(S, S.clips[n], 'Hips', 1)[0].p;   // where each reaction starts, relative to his feet
  const leftClip = reach.dive_l.x < 0 ? 'dive_l' : 'dive_r', rightClip = leftClip === 'dive_l' ? 'dive_r' : 'dive_l';   // world -x
  const lowL = reach.block_l.x < 0 ? 'block_l' : 'block_r', lowR = lowL === 'block_l' ? 'block_r' : 'block_l';
  const act = (ch, name, { loop = false, fade = 0.2, ts = 1 } = {}) => {
    const a = ch.mixer.clipAction(ch.clips[name]); a.reset(); a.setLoop(loop ? THREE.LoopRepeat : THREE.LoopOnce, Infinity); a.clampWhenFinished = !loop; a.timeScale = ts;
    if (ch.cur && ch.cur !== a) a.crossFadeFrom(ch.cur, fade, false); a.play(); ch.cur = a; return a;
  };

  // ---- the free-kick wall: four copies of the taker in the other team's colours ----
  const WALL = [];
  if (mode === 'fk' || mode === 'replay') for (let i = 0; i < 4; i++) {
    const w = prepChar(A.shooter, n => (/Shirt/.test(n) ? new THREE.Color(opts.wallColor || 0xe8e8e8) : /Shorts/.test(n) ? new THREE.Color(0x1b1b1b) : null), fresh(A.shooter));
    w.root.visible = false; scene.add(w.root); WALL.push(w);
  }

  // ---- where the ball is: a penalty spot or a free-kick spot; the taker stands where his run-up starts ----
  const G = { kicks: 0, goals: 0, busy: false, res: [], dead: false, spot: V(0, BALL_R, SPOT_Z), kind: 'pen', n: 0 };
  const dirOf = sp => V(-sp.x, 0, -sp.z).normalize(), perpOf = d => V(-d.z, 0, d.x);
  function placeShooter(sp) {
    const d = dirOf(sp), yaw = Math.atan2(d.x, d.z), dl = yaw - Math.PI;
    S.root.rotation.y = yaw;
    S.base = sp.clone().sub(footAt.clone().applyAxisAngle(UP, dl)).addScaledVector(d, -0.12); S.base.y = 0;
    S.idleAt = S.base.clone().add(idleOff.clone().applyAxisAngle(UP, dl));
  }
  function placeWall(sp, show) {
    WALL.forEach(w => (w.root.visible = show)); if (!show) return null;
    const aim = V(0, 0, 0), wd = aim.sub(V(sp.x, 0, sp.z)).normalize(), wc = V(sp.x, 0, sp.z).addScaledVector(wd, 9.15), pp = perpOf(wd);
    const yaw = Math.atan2(-wd.x, -wd.z);
    WALL.forEach((w, i) => { w.root.position.copy(wc).addScaledVector(pp, (i - 1.5) * 0.56); w.root.rotation.y = yaw; w.mixer.stopAllAction(); w.cur = null; act(w, 'idle', { loop: true }).time = i * 0.37; w.jump = 0; });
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
  function camMove(toFn, dur, arc = 0, around = null) {   // around: a function giving the point to circle round (the taker's hips): the camera orbits it and never loses him
    camTo = null; const c0 = around?.();
    camMv = { fp: camera.position.clone(), fl: camLook.clone(), toFn, t0: clock.elapsedTime, dur, arc, around, o0: c0 && camera.position.clone().sub(c0) };
  }
  function stepCam(dt) {
    if (!camMv) return;
    const m = camMv, k = Math.min(1, (clock.elapsedTime - m.t0) / m.dur), e = ease(k), to = m.toFn();
    if (k < 1 && m.around) {
      const c = m.around(), o1 = to.pos.clone().sub(c), r0 = Math.hypot(m.o0.x, m.o0.z), r1 = Math.hypot(o1.x, o1.z), a0 = Math.atan2(m.o0.x, m.o0.z);
      let da = Math.atan2(o1.x, o1.z) - a0; da = Math.atan2(Math.sin(da), Math.cos(da));   // the short way round
      const a = a0 + da * e, r = r0 + (r1 - r0) * e;
      camera.position.set(c.x + Math.sin(a) * r, m.fp.y + (to.pos.y - m.fp.y) * e + Math.sin(Math.PI * e) * m.arc, c.z + Math.cos(a) * r);
      camLook.lerpVectors(m.fl, to.look, ease(Math.min(1, k * 2.2)));   // the eyes get there first: he is in the middle of the picture all the way round
    } else if (k < 1) { camera.position.lerpVectors(m.fp, to.pos, e); camera.position.y += Math.sin(Math.PI * e) * m.arc; camLook.lerpVectors(m.fl, to.look, e); }
    else { camera.position.lerp(to.pos, 1 - Math.exp(-dt * 3)); camLook.lerp(to.look, 1 - Math.exp(-dt * 5)); }
  }
  const hipsNow = () => { S.root.updateMatrixWorld(true); return S.bones.Hips.getWorldPosition(V(0, 0, 0)); };
  function faceCam(side = -1) {   // in front of the taker, a little to one side, following him as he celebrates or sulks
    const d = dirOf(G.spot), pp = perpOf(d);
    return () => { const h = hipsNow(); return { pos: h.clone().addScaledVector(d, 4.3).addScaledVector(pp, 1.5 * side).setY(1.5), look: V(h.x, 1.05, h.z) }; };
  }
  const goalCam = T => { const s = Math.sign(T.x) || 1; return () => ({ pos: V(s * 6.4, 1.8, 5.6), look: V(T.x * 0.55, Math.max(0.45, Math.min(1.4, T.y * 0.6)), -1) }); };
  function camFor(kind) {
    if (kind === 'gk') return { pos: V(1.3, 2.7, 19.6), look: V(0, 1.05, 1) };   // raised, from behind the taker: the whole goal is in view on a tall phone
    if (kind === 'fk' || kind === 'auto') { const sp = G.spot, d = dirOf(sp), pp = perpOf(d); return { pos: sp.clone().addScaledVector(d, -7.4).addScaledVector(pp, -0.6).setY(2.7), look: V(0, 1.2, 0).lerp(sp, 0.2) }; }
    return { pos: V(-0.55, 1.72, 18.5), look: V(-0.2, 0.95, 2) };
  }
  const B = { fly: null };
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
  function resetTurn(kind) {
    G.kind = kind; G.shot = null; G.dived = false; G.diveRes = null; G.kickAt = 0; G.pending = null; G.plan = null; G.noSave = false; mark.visible = false;
    S.mixer.stopAllAction(); K.mixer.stopAllAction(); S.cur = K.cur = null;
    G.spot = kind === 'fk' ? fkSpot(G.n) : kind === 'auto' ? V(Math.sin(G.item.ang || 0) * (G.item.dist || SPOT_Z), BALL_R, Math.cos(G.item.ang || 0) * (G.item.dist || SPOT_Z)) : V(0, BALL_R, SPOT_Z);
    placeShooter(G.spot); S.root.position.copy(S.idleAt);
    wallAt = placeWall(G.spot, kind === 'fk' || (kind === 'auto' && G.item.wall));
    K.root.position.set(kind === 'fk' ? -Math.sign(G.spot.x) * 0.45 : 0, 0, 0.25); K.dive = null; K.move = null; S.fix = null; K.root.rotation.y = 0; G.moved = false; G.go = null;
    act(S, 'idle', { loop: true }); act(K, 'idle', { loop: true });
    ball.position.copy(G.spot); ball.rotation.set(0, 0, 0); ball.visible = true; B.fly = null; trailPts.length = 0; trail.visible = false;
    net.geometry.dispose(); net.geometry = netGeometry(null);
    const c = camFor(kind); camera.position.copy(c.pos); camLook.copy(c.look); camTo = null; camMv = null; G.slow = null;
    const turn = opts.turnInfo?.(kind, G) || {};
    if (turn.shooter) setKit(S, turn.shooter.shirt, turn.shooter.shorts);
    if (turn.keeper) setKit(K, turn.keeper.shirt, null);
    if (turn.wall) WALL.forEach(w => setKit(w, turn.wall.shirt, turn.wall.shorts));
    G.busy = kind === 'gk' || kind === 'auto';
    opts.onState?.({ kind, kicks: G.kicks, goals: G.goals, res: G.res, ready: !G.busy });
    stad.setScreen(title.toUpperCase(), opts.scoreText?.(G) ?? `${G.goals} / ${G.kicks}`);
    later(0.35, () => sfx.whistle?.());
    if (kind === 'gk') later(0.2, keeperTurn);
    if (kind === 'auto') later(1.1, autoShot);
  }

  // ---- the shot: path to the goal plane, then what happens after (net, save, post, wide, wall) ----
  const goalX = x => (x - 0.5) * GOAL_W, goalY = y => (1 - y) * GOAL_H;
  function keeperDive(kx, ky, arriveIn) {   // pick the move that ends nearest the spot, time it so the hands get there with the ball
    const high = ky < 0.6, name = kx < 0.36 ? (high ? leftClip : lowL) : kx > 0.64 ? (high ? rightClip : lowR) : high ? 'catch_high' : 'catch_low';
    const rc = reach[name], wantX = goalX(kx), delay = Math.max(0, arriveIn - rc.t) * 0.9, ts = THREE.MathUtils.clamp(rc.t / Math.max(0.2, arriveIn - delay), 0.8, 1.9);
    // slide and jump follow the animation's own clock (it may play faster), so he is back on the grass before he lies down
    const dv = K.dive = { name, rt: Math.max(0.2, rc.t), from: K.root.position.x, to: THREE.MathUtils.clamp(wantX - rc.x, -2.6, 2.6), lift: /dive|block/.test(name) ? THREE.MathUtils.clamp(goalY(ky) - rc.y - 0.15, 0, 0.7) : 0, act: null };
    K.move = name;
    later(delay, () => { if (K.dive === dv) dv.act = act(K, name, { fade: 0.08, ts }); });
  }
  function shooterReacts(name) {   // he stays where the kick took him: the reaction starts from his own feet, blending smoothly
    S.root.updateMatrixWorld(true); const h = S.bones.Hips.getWorldPosition(V(0, 0, 0)), dl = S.root.rotation.y - Math.PI;
    const oldOff = h.clone().sub(S.root.position), newOff = hipAt0[name].clone().applyAxisAngle(UP, dl);
    S.fix = { h, oldOff, newOff, t0: clock.elapsedTime, F: 0.35 };
    act(S, name, { fade: 0.35 });
  }
  function fly(r, power, curl, dur) {
    const from = G.spot.clone(), d = dirOf(from), pp = perpOf(d), dist = from.length();
    let T = V(goalX(r.bx), Math.max(BALL_R, goalY(Math.min(1, r.by))), 0);   // a low shot skims the grass, it never stops short
    if (r.result === 'post') {   // it meets the front of the post or the bar, then comes back out
      if (r.by < 0.05 && r.bx > 0.06 && r.bx < 0.94) T.set(goalX(r.bx), GOAL_H + 0.04, 0.16); else T.set(Math.sign(r.bx - 0.5) * (GOAL_W / 2 + 0.03), Math.min(GOAL_H - 0.2, T.y), 0.16);
    }
    if (r.result === 'wall' && wallAt) T = wallAt.c.clone().addScaledVector(wallAt.p, (Math.random() - 0.5) * 1.2).setY(1.15);
    dur ??= THREE.MathUtils.clamp(0.78 - power * 0.36, 0.38, 0.72) * Math.max(1, dist / 13);
    const ctrl = from.clone().lerp(T, 0.5).addScaledVector(pp, curl * (dist > 15 ? 3.2 : 1.6)).add(V(0, 0.25 + (1 - Math.min(1, r.by)) * 0.25, 0));
    if (wallAt && r.result !== 'wall') {   // over the wall: if the path crosses the wall, lift the curve so it clears the jumping wall
      const k = Math.min(0.75, 9.15 / dist), at = q(from, ctrl, T, k), side = Math.abs(at.clone().sub(wallAt.c).dot(wallAt.p));
      if (side < 1.5) { const need = 2.55, y = (1 - k) ** 2 * from.y + k * k * T.y; ctrl.y = Math.max(ctrl.y, (need - y) / (2 * k * (1 - k))); }
    }
    B.fly = { from, ctrl, T, dur, t0: clock.elapsedTime, r, after: null, power };
    const corner = Math.abs(T.x) > GOAL_W / 2 - 1.1 && T.y > GOAL_H - 0.9;
    if ((r.result === 'goal' && corner) || r.result === 'post' || (r.result === 'saved' && Math.abs(T.x) > 1.6)) G.slow = { from: clock.elapsedTime + dur - 0.16, to: clock.elapsedTime + dur + 0.22 };
    // Golo stands on the bar: if the ball is coming at his feet, he jumps over it
    if (Math.abs(T.x - GL.root.position.x) < 0.9 && T.y > GOAL_H - 0.45) GL.dodge = clock.elapsedTime + dur - 0.25;
    if (r.kx != null) keeperDive(r.kx, r.ky, dur);
    WALL.forEach((w, i) => { if (w.root.visible) w.jump = clock.elapsedTime + i * 0.03; });
  }
  function landShot() {
    const f = B.fly, r = f.r;
    opts.onSkippable?.(true);
    if (r.result === 'pending') {   // duel: on target, and the friend will try to save it later. Freeze the ball before the line
      f.after = { type: 'freeze', t0: clock.elapsedTime, dur: 1.4 };
      const word = t('du_ontarget'); opts.onResult?.('pending', word, true); sfx.runup?.(); haptic('medium'); stad.cheer(0.35);
      stad.setScreen(word.toUpperCase(), opts.scoreText?.(G) ?? ''); return;
    }
    const v0 = f.T.clone().sub(f.ctrl).multiplyScalar(2 / f.dur), sx = Math.sign(f.T.x) || 1, rnd = Math.random;   // the ball's speed as it arrives
    const P = { p: f.T.clone(), v: v0.clone(), net: false, hold: false };
    if (r.result === 'goal') { P.net = true; if (G.kind !== 'gk') camMove(goalCam(f.T), 0.75, 0.3); else camShake = 0.35; }
    else if (r.result === 'saved') {
      if (/catch/.test(K.move || '')) P.hold = true;   // a central save: he holds on to it
      else if (f.T.y > GOAL_H - 0.55) P.v.set(sx * (0.5 + rnd()), 4 + rnd(), -3);   // fingertips over the bar
      else P.v.set(sx * (2.5 + rnd() * 3), 1.2 + rnd() * 2.5, 4 + rnd() * 4);   // pushed away wide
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
    if (r.result === 'goal') { later(0.22, () => sfx.net?.()); if (good) { sfx.goal?.(); stad.cheer(1); } else { sfx.nogoal?.('goal'); stad.groan(0.7); } haptic(good ? 'success' : 'error'); }
    else { if (r.result === 'saved') sfx.save?.(); else if (r.result === 'post') sfx.post?.(); if (good) { sfx.goal?.(); stad.cheer(0.8); } else { sfx.nogoal?.(r.result); stad.groan(1); } haptic(good ? 'success' : 'error'); }
    stad.setScreen(word.toUpperCase(), opts.scoreText?.(G) ?? `${G.goals} / ${G.kicks}`);
    if (G.kind !== 'gk') {
      later(0.45, () => shooterReacts(r.result === 'goal' ? 'celebrate' : 'frustrated'));
      // then the camera swings round to the taker's face: over his head (or over the wall), never through anyone
      later(r.result === 'goal' ? 1.25 : 0.7, () => camMove(faceCam(-1), r.result === 'goal' ? 1.2 : 1.35, wallAt ? 2.2 : 0.5, hipsNow));
    } else if (G.kind === 'gk') later(0.45, () => shooterReacts(r.result === 'goal' ? 'celebrate' : 'frustrated'));
  }

  // ---- your shot (penalty, free kick, duel) ----
  const kickFn = opts.kickFn || (mode === 'fk' ? (x, y, power, style) => api('/api/fk3d/kick', { x, y, power, style }) : (x, y, power) => api('/api/pen3d/kick', { x, y, power }));
  async function shoot(x, y, power, curl) {
    if (G.busy || G.kind === 'gk' || G.kind === 'auto') return; G.busy = true; opts.onState?.({ kind: G.kind, kicks: G.kicks, goals: G.goals, res: G.res, ready: false });
    const style = Math.abs(curl) >= 0.3 ? 'curl' : power >= 0.86 ? 'power' : 'dip';
    const r = await kickFn(THREE.MathUtils.clamp(x, 0, 1), THREE.MathUtils.clamp(y, 0, 1), power, style);
    if (r.error) { G.busy = false; opts.onState?.({ kind: G.kind, kicks: G.kicks, goals: G.goals, res: G.res, ready: true }); opts.onError?.(r.error); return; }
    S.root.position.copy(S.base); act(S, 'kick', { fade: 0.05 }); sfx.runup?.();
    later(kickT, () => { sfx.kick?.(power); haptic('heavy'); stad.flash(0.5); fly(r, power, style === 'curl' ? curl : curl * 0.4); });
    G.kicks = r.kicks ?? G.kicks + 1; G.goals = r.goals ?? G.goals + (r.result === 'goal' ? 1 : 0); G.res.push(r.result === 'goal');
    G.pending = r;
  }

  // ---- you are the keeper: a real player shoots, you tap or swipe where to dive ----
  const shotFn = opts.shotFn || (() => api('/api/gk3d/shot')), diveFn = opts.diveFn || ((x, y, rt) => api('/api/gk3d/dive', { x, y, rt }));
  async function keeperTurn() {
    const s = await shotFn(); if (G.dead) return;
    if (s.error) { opts.onError?.(s.error); return; }
    G.shot = s; opts.onTaker?.(s.taker, s.n);
    if (s.decided) G.noSave = true;   // it is going wide or onto the post: nothing to save (he may still dive, for show)
    later(1.4, () => {
      S.root.position.copy(S.base); act(S, 'kick', { fade: 0.05 }); sfx.runup?.();
      opts.onState?.({ kind: 'gk', kicks: G.kicks, goals: G.goals, res: G.res, ready: true, diving: true, planned: !!G.plan });
      later(kickT, () => {
        sfx.kick?.(0.8); stad.flash(0.4); G.kickAt = clock.elapsedTime;
        const r = { result: s.decided ? s.result : null, bx: s.x, by: s.y, kx: null };
        fly(r, 0.8, (Math.random() - 0.5) * 0.4, s.ms / 1000);
        if (!s.decided) B.fly.waitFor = true;
        else { G.kicks = s.n ?? G.kicks + 1; G.res.push(true); G.pending = { ...s }; }
        if (G.plan && !G.dived) { const pl = G.plan; G.plan = null; later(0.06, () => { if (G.shot === s && !G.dived) commitDive(pl.x, pl.y, 0); }); }   // you chose before the kick: he goes now that it is struck
      });
    });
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
    const left = B.fly && !B.fly.after ? Math.max(0.12, B.fly.dur - (clock.elapsedTime - B.fly.t0)) : 0.4;
    keeperDive(x, y, left); haptic('medium');
    if (G.noSave) return;   // going wide or onto the post: the server already knows
    const r = await diveFn(x, y, rt); if (G.shot === shot) G.diveRes = r;
  }
  function settleKeeperShot() {   // the ball has arrived: what did the server say about your dive?
    const f = B.fly;
    if (!G.dived) { G.dived = true; const shot = G.shot; diveFn(0.5, 0.5, 9999).then(r => { if (G.shot === shot) G.diveRes = r; }); }
    if (!G.diveRes) return false;   // wait for the answer, the ball waits on the line
    const d = G.diveRes;
    if (d.error) { opts.onError?.(d.error); return true; }
    f.r = { ...f.r, result: d.saved ? 'saved' : 'goal' }; f.waitFor = false;
    G.kicks = d.n ?? G.kicks + 1; G.goals = d.saves ?? G.goals + (d.saved ? 1 : 0); G.res.push(!!d.saved); G.pending = { ...d, result: f.r.result };
    landShot(); return true;
  }

  // ---- replays: goals from a match, played back by themselves ----
  const script = opts.script || [];
  function autoShot() {
    const it = G.item; S.root.position.copy(S.base); act(S, 'kick', { fade: 0.05 }); sfx.runup?.();
    later(kickT, () => {
      sfx.kick?.(0.8); stad.flash(0.6);
      const kx = it.near ? THREE.MathUtils.clamp(it.x + (it.x < 0.5 ? 0.3 : -0.3), 0.1, 0.9) : it.x < 0.5 ? 0.78 : 0.22, r = { result: 'goal', bx: it.x, by: it.y, kx, ky: it.near ? it.y : 0.6 };   // beaten: the wrong way, or the right way but not far enough
      fly(r, 0.8, it.curl || 0);
      G.pending = r; G.kicks++; G.goals++;
    });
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
    const mid = s.pts[Math.floor(s.pts.length / 2)] || s.pts[0], chord = (mid[0] - (s.pts[0][0] + (e.clientX - rc.left)) / 2) / rc.width;
    opts.onPower?.(power);
    shoot(g.x, g.y, power, THREE.MathUtils.clamp(chord * 4, -1, 1));
  });

  // ---- loop ----
  const clock = new THREE.Clock();
  let timers = [];
  const later = (sec, fn) => timers.push({ t: clock.elapsedTime + sec, fn });
  function resize() { const w = host.clientWidth, h = host.clientHeight; renderer.setSize(w, h, false); camera.aspect = w / h; camera.fov = w / h < 0.7 ? 54 : 40; camera.updateProjectionMatrix(); }
  const ro = new ResizeObserver(resize); ro.observe(host); resize();
  const q = (a, b, c, k) => V(0, 0, 0).copy(a).multiplyScalar((1 - k) ** 2).addScaledVector(b, 2 * (1 - k) * k).addScaledVector(c, k * k);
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
  function ballPhysics(P, dt) {   // after the shot: gravity, bounces, the net, the boards behind the goal
    if (P.hold) { K.root.updateMatrixWorld(true); const a = K.bones.LeftHand.getWorldPosition(V(0, 0, 0)), c = K.bones.RightHand.getWorldPosition(V(0, 0, 0)); ball.position.lerp(a.add(c).multiplyScalar(0.5).add(V(0, 0, 0.12)), 1 - Math.exp(-dt * 25)); return; }
    const n = 4, h = dt / n, hw = GOAL_W / 2 - BALL_R;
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
    ball.position.copy(P.p);
    const sp = Math.hypot(P.v.x, P.v.z); ball.rotation.x -= sp * dt / BALL_R * 0.25 * Math.sign(-P.v.z || 1); ball.rotation.z += P.v.x * dt * 0.8;
    if (P.hit) { const a = P.hit.a * Math.exp(-(clock.elapsedTime - P.hit.t) * 4.5); if (a > 0.02 || !P.hitDone) { net.geometry.dispose(); net.geometry = netGeometry({ x: P.hit.x, y: P.hit.y, a: Math.max(0, a) }); P.hitDone = a <= 0.02; } }
  }
  function step(dt) {
    S.mixer.update(dt); K.mixer.update(dt); for (const w of WALL) if (w.root.visible) w.mixer.update(dt);
    stad.update(dt, camera);
    const now = clock.elapsedTime;
    if (timers.length) { const due = timers.filter(x => now >= x.t); if (due.length) { timers = timers.filter(x => now < x.t); for (const x of due) if (!G.dead) x.fn(); } }
    const kd = K.dive;
    if (kd?.act) {   // progress on the animation's own clock: 1 = hands at the ball
      const k = kd.act.time / kd.rt; K.root.position.x = kd.from + (kd.to - kd.from) * (1 - (1 - Math.min(1, k)) ** 2);
      K.root.position.y = kd.lift * (k < 1 ? Math.sin(k * Math.PI / 2) : Math.max(0, 1 - (k - 1) * 3));
      if (k > 1.6 || !kd.act.isRunning()) { K.root.position.y = 0; K.dive = null; }
    }
    if (S.fix) {   // while the kick blends into the reaction, keep his hips where they were
      const x = S.fix, s = Math.min(1, (now - x.t0) / x.F), off = x.oldOff.clone().multiplyScalar(1 - s).addScaledVector(x.newOff, s);
      S.root.position.set(x.h.x - off.x, 0, x.h.z - off.z); if (s >= 1) S.fix = null;
    }
    for (const w of WALL) if (w.jump && now >= w.jump) { const k = (now - w.jump) / 0.6; w.root.position.y = k < 1 ? Math.sin(k * Math.PI) * 0.45 : 0; if (k >= 1) w.jump = 0; }
    const f = B.fly;
    stepTrail(!!f && !f.after); stepMark(now);
    if (f && !f.after) {
      const endK = f.r.result === 'pending' ? 0.86 : 1, k = Math.min(endK, (now - f.t0) / f.dur); ball.position.copy(q(f.from, f.ctrl, f.T, k)); ball.rotation.x -= dt * 28; ball.rotation.y += dt * 6;
      if (k >= endK) { if (f.waitFor) settleKeeperShot(); else landShot(); }
    } else if (f?.after) {
      const a = f.after;
      if (a.P) ballPhysics(a.P, dt);
      if (now - a.t0 >= a.dur && !a.done) { a.done = true; afterTurn(); }
    }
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
    if (camShake > 0) { camShake = Math.max(0, camShake - dt); camera.position.x += (Math.random() - 0.5) * camShake * 0.25; camera.position.y += (Math.random() - 0.5) * camShake * 0.18; }
  }
  let raf = 0, last = performance.now();
  // slow phone? draw at a slightly lower resolution instead of stuttering
  const perf = { n: 0, sum: 0 };
  function tune(ms) {
    perf.n++; perf.sum += ms; if (perf.n < 90) return;
    const avg = perf.sum / perf.n; perf.n = perf.sum = 0; const pr = renderer.getPixelRatio();
    if (avg > 26 && pr > 1) { renderer.setPixelRatio(Math.max(1, pr - 0.25)); resize(); }
    else if (avg < 14 && pr < Math.min(devicePixelRatio || 1, 2)) { renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2, pr + 0.25)); resize(); }
  }
  const timeScale = () => (G.slow && clock.elapsedTime >= G.slow.from && clock.elapsedTime < G.slow.to ? 0.33 : 1);
  const loop = now => { if (G.dead) return; const ms = now - last, dt = Math.min(0.05, ms / 1000) * timeScale(); last = now; if (ms < 200) tune(ms); clock.elapsedTime += dt; step(dt); renderer.render(scene, camera); raf = requestAnimationFrame(loop); };
  clock.elapsedTime = 0;
  sfx.ambience?.(true);
  if (mode === 'replay') nextItem(); else resetTurn(opts.nextKind ? opts.nextKind(G) : mode === 'gk' ? 'gk' : mode === 'fk' ? 'fk' : 'pen');
  raf = requestAnimationFrame(loop);
  return {
    stop() { G.dead = true; cancelAnimationFrame(raf); ro.disconnect(); stad.dispose(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); sfx.ambience?.(false); WALL.forEach(w => w.root.removeFromParent()); },
    shoot, dive, skip,
    debug: { scene, camera, renderer, S, K, ball, reach, kickT, G, B, stad, WALL, kick(r, power = 0.75, curl = 0) { if (G.busy) return; G.busy = true; S.root.position.copy(S.base); act(S, 'kick', { fade: 0.05 }); later(kickT, () => fly(r, power, curl)); G.kicks++; G.res.push(r.result === 'goal'); G.pending = { ...r, kicks: G.kicks }; }, frame(dt = 1 / 30, n = 1) { cancelAnimationFrame(raf); for (let i = 0; i < n; i++) { const d = dt * timeScale(); clock.elapsedTime += d; step(d); } renderer.render(scene, camera); }, resume() { last = performance.now(); raf = requestAnimationFrame(loop); } },
  };
}
