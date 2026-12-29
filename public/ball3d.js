// Golazo · the real ball: everything in metres, kilograms and seconds. Air drag, spin that bends the path, bounces and rolling on grass,
// the posts, the bar, the goalkeeper's body and a net that gives way.
// The server decides where a shot goes, how long it is on its way and how it ends. solve() finds the kick that does exactly that, so the picture is real and
// the result never changes. All chance comes from a number made of the shot itself: both phones of a duel show the same rebound.
import * as THREE from '/vendor/three/three.module.min.js';

export const R = 0.11, GOAL = { w: 7.32, h: 2.44, d: 2, back: 2.44 * 0.8, post: 0.06 };
const G = 9.81, AREA = Math.PI * R * R, MASS = 0.43, AIR = 0.5 * 1.2 * AREA / MASS, DRAG = AIR * 0.25;
const BEND = AIR * 2.7;   // how hard spin pulls the ball aside: 2.7 times as much as in life, or nobody would see it on a small screen
const H = 1 / 240;        // one small step
export const STEP = H, POST_X = GOAL.w / 2 + GOAL.post, BAR_Y = GOAL.h + GOAL.post, TOUCH = R + GOAL.post;   // the middle of a post, of the bar, and how near the ball's middle can come
const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), a = V(), b = V(), c = V(), n = V(), t = V();

export function shotRandom(...nums) {   // the same numbers on both phones
  let x = 2166136261; for (const v of nums) { const s = Math.round((Number(v) || 0) * 1e4); x = Math.imul(x ^ s, 16777619); x = Math.imul(x ^ (s >>> 13), 16777619); } x >>>= 0;
  const f = () => { x = (x + 0x6d2b79f5) >>> 0; let q = Math.imul(x ^ (x >>> 15), 1 | x); q = (q + Math.imul(q ^ (q >>> 7), 61 | q)) ^ q; return ((q ^ (q >>> 14)) >>> 0) / 4294967296; }; f(); f(); return f;
}

// ---------- in the air ----------
function air(p, v, w, h) {
  const s = v.length(); c.crossVectors(w, v); const cl = c.length(); v.multiplyScalar(1 - DRAG * s * h);
  if (cl > 1e-4 && s > 0.5) { const across = cl / s, pull = BEND * s * s / (2 + s / (across * R)); v.addScaledVector(c, pull * h / cl); }
  v.y -= G * h; w.multiplyScalar(1 - 0.12 * h); p.addScaledVector(v, h);
}
// ---------- on the grass: every bounce loses speed, spin and grass pull on each other, then it rolls to a stop ----------
function grass(p, v, w, h) {
  if (p.y > R) return false; p.y = R; const down = -v.y, slipX = v.x + w.z * R, slipZ = v.z - w.x * R, slip = Math.hypot(slipX, slipZ);
  let grip; if (down > 0.7) { v.y = down * Math.max(0.4, 0.68 - down * 0.02); grip = 0.45 * 1.5 * down; } else { v.y = 0; grip = 0.55 * G * h; }   // it jumps up again, or it stays on the ground
  if (slip > 1e-4) { const k = Math.min(0.4, grip / slip), dx = -slipX * k, dz = -slipZ * k; v.x += dx; v.z += dz; w.x -= 1.5 * dz / R; w.z += 1.5 * dx / R; }
  if (!v.y) { const s = Math.hypot(v.x, v.z), k = s > 1e-3 ? Math.max(0, 1 - (0.85 + 0.05 * s) * h / s) : 0; v.x *= k; v.z *= k; w.x *= k; w.z *= k; w.y *= 1 - 2.5 * h; }   // the blades slow it down
  return true;
}
function bounceOff(v, w, n, e, rub) {   // n: away from what was hit. e: how much speed comes back, rub: how much the surface grips
  const vn = v.dot(n); if (vn >= 0) return 0; t.copy(v).addScaledVector(n, -vn); v.copy(t).multiplyScalar(1 - rub).addScaledVector(n, -vn * e); w.multiplyScalar(1 - rub).addScaledVector(c.crossVectors(n, t), rub * 0.6 / R); return -vn;
}
// ---------- the posts and the bar ----------
export function frame(p, v, w) {   // → how hard it hit
  let hit = 0; if (p.y < BAR_Y + GOAL.post && Math.abs(p.z) < TOUCH) for (let s = -1; s < 2; s += 2) { const dx = p.x - s * POST_X, d = Math.hypot(dx, p.z); if (d < TOUCH && d > 1e-6) { n.set(dx / d, 0, p.z / d); p.x = s * POST_X + n.x * TOUCH; p.z = n.z * TOUCH; hit = Math.max(hit, bounceOff(v, w, n, 0.62, 0.12)); } }
  if (Math.abs(p.x) < POST_X + GOAL.post) { const dy = p.y - BAR_Y, d = Math.hypot(dy, p.z); if (d < TOUCH && d > 1e-6) { n.set(0, dy / d, p.z / d); p.y = BAR_Y + n.y * TOUCH; p.z = n.z * TOUCH; hit = Math.max(hit, bounceOff(v, w, n, 0.62, 0.12)); } }
  return hit;
}

// ---------- the kick that arrives at T after dur seconds with this spin ----------
// skim: a low shot that jumps over the grass once or twice. → pos(t), vel(t), spin(t), whenZ(z)
export function solve(from, T, dur, spin, { skim = false } = {}) {
  const N = Math.max(8, Math.round(dur / H)), h = dur / N, P = new Float64Array((N + 1) * 3), S = new Float64Array((N + 1) * 3), W = new Float64Array((N + 1) * 3), v0 = V(), p = V(), v = V(), w = V();
  const run = save => { p.copy(from); v.copy(v0); w.copy(spin); for (let i = 0; ; i++) { if (save) { p.toArray(P, i * 3); v.toArray(S, i * 3); w.toArray(W, i * 3); } if (i === N) return; air(p, v, w, h); if (skim) grass(p, v, w, h); } };
  const aim = (k, up) => { for (let i = 0; i < k; i++) { run(false); v0.x += (T.x - p.x) / dur; v0.z += (T.z - p.z) / dur; if (up) v0.y += (T.y - p.y) / dur; } };
  v0.subVectors(T, from).divideScalar(dur); let off = 0;
  if (skim) { let best = 1e9, by = 0.8; for (let y = 0.3; y < 1.6; y += 0.08) { v0.y = y; aim(2, false); run(false); const e = Math.abs(p.y - T.y); if (e < best || e < 0.05) { best = Math.min(e, best); by = y; } } v0.y = by; aim(5, false); run(true); off = T.y - p.y; }
  else { v0.y += G * dur / 2; aim(10, true); run(true); }
  if (off) for (let i = 0; i <= N; i++) P[i * 3 + 1] = Math.max(R, P[i * 3 + 1] + off * (i / N) ** 2);   // a centimetre or two
  const read = A => (s, o = V()) => { const x = Math.max(0, Math.min(N - 1e-9, s / h)), i = Math.floor(x), k = x - i, j = i * 3; return o.set(A[j] + (A[j + 3] - A[j]) * k, A[j + 1] + (A[j + 4] - A[j + 1]) * k, A[j + 2] + (A[j + 5] - A[j + 2]) * k); };
  return { dur, pos: read(P), vel: read(S), spin: read(W), whenZ: z => { for (let i = 1; i <= N; i++) if (P[i * 3 + 2] <= z) { const q = P[i * 3 - 1], r = P[i * 3 + 2]; return h * (i - 1 + (q - z) / Math.max(1e-9, q - r)); } return dur; } };
}

// ---------- where a shot is drawn: the server's point, but never half inside a post ----------
// res: 'goal', 'saved', 'miss', 'post' or null (not known yet: on target)
export function place(bx, by, res, rnd) {
  const x = (bx - 0.5) * GOAL.w, y = Math.max(R, (1 - Math.min(1, by)) * GOAL.h), T = V(x, y, 0), side = Math.sign(x) || 1, wide = POST_X + TOUCH + 0.02, high = BAR_Y + TOUCH + 0.02;
  if (res === 'post') {   // the ball touches the post in front, a little inside or outside of its middle: that decides where it flies
    if (by < 0.05 && bx > 0.06 && bx < 0.94) { const q = -0.42 + rnd() * 1.2; T.set(x, BAR_Y + Math.sin(q) * TOUCH, Math.cos(q) * TOUCH); T.bar = true; }
    else { const q = -0.46 + rnd() * 1.3; T.set(side * (POST_X + Math.sin(q) * TOUCH), Math.min(GOAL.h - 0.2, y), Math.cos(q) * TOUCH); }
  } else if (res === 'miss') {
    if (Math.abs(x) > GOAL.w / 2) { if (Math.abs(x) < wide && y < high) T.x = side * wide; } else if (y < high) T.y = high;
  } else { T.x = Math.max(-GOAL.w / 2 + R + 0.02, Math.min(GOAL.w / 2 - R - 0.02, x)); T.y = Math.min(GOAL.h - R - 0.02, y); }
  return T;
}

// ---------- the goalkeeper ----------
const LIMBS = [['Hips', 'Spine2', 0.15], ['Spine2', 'Neck', 0.15], ['Neck', 'HeadTop_End', 0.1], ['LeftArm', 'LeftForeArm', 0.055], ['LeftForeArm', 'LeftHand', 0.05], ['RightArm', 'RightForeArm', 0.055], ['RightForeArm', 'RightHand', 0.05],
  ['LeftUpLeg', 'LeftLeg', 0.08], ['LeftLeg', 'LeftFoot', 0.055], ['RightUpLeg', 'RightLeg', 0.08], ['RightLeg', 'RightFoot', 0.055], ['LeftFoot', 'LeftToeBase', 0.05], ['RightFoot', 'RightToeBase', 0.05]];
export const bodyOf = () => ({ n: 0, q: new Float32Array(LIMBS.length * 7) });
export function readBody(B, K) {   // where his body is now (once a picture)
  B.n = 0; for (let i = 0; i < LIMBS.length; i++) { const u = K.bones[LIMBS[i][0]], l = K.bones[LIMBS[i][1]]; if (!u || !l) continue; const U = u.matrixWorld.elements, L = l.matrixWorld.elements, j = B.n++ * 7; B.q[j] = U[12]; B.q[j + 1] = U[13]; B.q[j + 2] = U[14]; B.q[j + 3] = L[12]; B.q[j + 4] = L[13]; B.q[j + 5] = L[14]; B.q[j + 6] = LIMBS[i][2]; } return B;
}
function hitBody(B, p, v, w) {
  let hit = 0; const q = B.q;
  for (let i = 0; i < B.n; i++) {
    const j = i * 7; a.set(q[j], q[j + 1], q[j + 2]); b.set(q[j + 3], q[j + 4], q[j + 5]).sub(a); const k = Math.max(0, Math.min(1, t.subVectors(p, a).dot(b) / Math.max(1e-6, b.lengthSq()))); n.copy(p).sub(a).addScaledVector(b, -k);
    const d = n.length(), r = q[j + 6] + R; if (d >= r || d < 1e-5) continue; n.divideScalar(d); p.addScaledVector(n, r - d); hit = Math.max(hit, bounceOff(v, w, n, 0.35, 0.3));
  } return hit;
}
// A ball he does not save must not fly through him. How far must his body move in direction ux, uy so that the ball passes? The ball goes through x, y at depth z and drifts by sx, sy per metre
export function makeWay(B, x, y, z, sx, sy, ux, uy) { let m = 0; while (m < 0.9 && inTheWay(B, x, y, z, sx, sy, ux * m, uy * m)) m += 0.03; return m; }
function inTheWay(B, x, y, z, sx, sy, mx, my) {
  const q = B.q; for (let i = 0; i < B.n; i++) {
    const j = i * 7, dz = (q[j + 2] + q[j + 5]) / 2 - z, px = x + sx * dz, py = y + sy * dz, ax = q[j] + mx, ay = q[j + 1] + my, bx = q[j + 3] - q[j], by = q[j + 4] - q[j + 1], k = Math.max(0, Math.min(1, ((px - ax) * bx + (py - ay) * by) / Math.max(1e-6, bx * bx + by * by)));
    if (Math.hypot(ax + bx * k - px, ay + by * k - py) < q[j + 6] + R + 0.04) return true;
  } return false;
}

export function squeeze(B, p, out) {   // the ball is at p: how far must he move so that it does not touch him in this very picture?
  out.set(0, 0, 0); const q = B.q; for (let i = 0; i < B.n; i++) {
    const j = i * 7; a.set(q[j], q[j + 1], q[j + 2]); b.set(q[j + 3], q[j + 4], q[j + 5]).sub(a); const k = Math.max(0, Math.min(1, t.subVectors(p, a).dot(b) / Math.max(1e-6, b.lengthSq()))); n.copy(a).addScaledVector(b, k).sub(p).add(out);
    const d = n.length(), r = q[j + 6] + R + 0.01; if (d < r && d > 1e-4) { n.z *= 0.2; out.addScaledVector(n.normalize(), r - d); }
  } return out;
}

// ---------- the ball after it has arrived: P = { p, v, w, in: a goal, keep: it may not go into the goal, body, net, t } ----------
const FRONT = -7, SEAT = 1.25;   // the front wall of the stand behind the goal, and how high it is
export function tick(P, on) {   // 1/60 of a second. on(what, how hard): 'post', 'net', 'grass', 'body', 'board'
  const p = P.p, v = P.v, w = P.w; if (P.still) return;
  for (let i = 0; i < 4; i++) {
    const z0 = p.z; air(p, v, w, H); const fall = -v.y; if (grass(p, v, w, H) && fall > 1.2) on('grass', fall); P.t += H; const f = frame(p, v, w); if (f > 1.5) on('post', f);
    if (P.body && P.t > P.free) { const k = hitBody(P.body, p, v, w); if (k > 1.5) on('body', k); }
    if (P.in) { if (P.net) P.net.touch(p, v, w, H, P, on); if (p.z > -R - 0.02 && v.z > 0 && P.t > 0.05) { p.z = -R - 0.02; v.z *= -0.05; } continue; }   // a goal is a goal: it does not come out again
    if (p.z < 0 && z0 >= 0 && Math.abs(p.x) < POST_X && p.y < BAR_Y) { p.z = 0; v.z = Math.abs(v.z) * 0.4 + 0.6; }   // not a goal: it never crosses the line (the shot was chosen so that this does not happen)
    // the net from outside: sides, back and roof
    if (p.z < 0 && p.z > -GOAL.d - R && Math.abs(p.x) < GOAL.w / 2 + R) { const roof = GOAL.back + (p.z + GOAL.d) / GOAL.d * (GOAL.h - GOAL.back) + R; if (p.y < roof) { if (z0 <= -GOAL.d - R + 0.03) { p.z = -GOAL.d - R; v.z = -Math.abs(v.z) * 0.12; v.x *= 0.6; } else if (p.y > roof - 0.12) { p.y = roof; v.y = Math.abs(v.y) * 0.22; v.x *= 0.85; v.z *= 0.85; } else { const s = Math.sign(p.x) || 1; p.x = s * (GOAL.w / 2 + R); v.x = s * Math.abs(v.x) * 0.15; v.z *= 0.8; } } }
    if (p.y < 0.98 && p.z < -4.2 + R && z0 >= -4.2 + R - 0.01) { p.z = -4.2 + R; const k = -v.z; v.z = k * 0.4; v.x *= 0.8; if (k > 2) on('board', k); }   // the boards; over them it flies into the crowd
    if (p.z < FRONT + R) { if (p.y < SEAT) { p.z = FRONT + R; v.z = Math.abs(v.z) * 0.35; v.x *= 0.7; } else if (p.y < SEAT + 0.8 + (FRONT - p.z) * 0.47) { P.still = true; v.set(0, 0, 0); w.set(0, 0, 0); on('crowd', 1); return; } }
    if (v.y === 0 && Math.abs(v.x) + Math.abs(v.z) < 0.02) { v.set(0, 0, 0); w.set(0, 0, 0); }
  }
}
// ---------- a save: the ball leaves his hands or his boot. Several ways are tried; the first one that stays out of the goal is taken ----------
export function parry(P, kind, side, rnd) {
  const v0 = P.v.clone(), w0 = P.w.clone(), p0 = P.p.clone(), T = { p: V(), q: V(), v: V(), w: V(), t: 0, free: 9, in: false }, e = kind === 'punch' ? 0.6 : kind === 'foot' ? 0.45 : 0.28, no = () => {};
  for (let i = 0; i < 12; i++) {
    const far = Math.abs(p0.x) > 2.1 && rnd() < 0.7, q = i / 12;   // near the post: round it, if he can
    if (kind === 'tip') n.set(side * rnd() * 0.45, 1, 0.42 + rnd() * 0.3 - q * 0.2); else if (kind === 'punch') n.set(side * (rnd() * 0.8 - 0.15), 0.3 + rnd() * 0.35, 1); else if (kind === 'foot') n.set(side * (0.15 + rnd() * 0.9), 0.1 + rnd() * 0.4, 1);
    else if (far) n.set(side * (0.9 + rnd() * 0.5), 0.05 + rnd() * 0.3, 0.75); else n.set(side * (0.2 + rnd() * 0.8), rnd() * 0.45, 1);
    n.normalize(); P.v.copy(v0); P.w.copy(w0); a.copy(n); bounceOff(P.v, P.w, n, e, 0.35); if (kind === 'punch') P.v.addScaledVector(a, 3 + rnd() * 2.5); if (kind === 'tip') { P.v.y += 1.5 + q * 2; }
    T.p.copy(p0); T.v.copy(P.v); T.w.copy(P.w); T.t = 0; T.still = false; let ok = true;
    for (let k = 0; k < 110 && ok && !T.still; k++) { T.q.copy(T.p); const z = T.p.z; tick(T, no); if (T.p.z <= 0.001 && z > 0 && Math.abs(T.p.x) < POST_X && T.p.y < BAR_Y) ok = false; if (T.p.z < -0.2) break; }
    if (ok) return;
  }
  P.v.set(side * 3, 1.6, 5.5); P.w.set(20, 0, 0);
}

// ---------- the net: knots on strings. The ball pushes the knots near it, they pull their neighbours along, then everything swings back ----------
export function makeNet(material) {
  const hw = GOAL.w / 2, D = GOAL.d, at = new Map(), rest = [], free = [], edges = [], C = 24, RB = 8, RR = 6;
  const knot = (x, y, z) => { const k = `${x.toFixed(3)},${y.toFixed(3)},${z.toFixed(3)}`; if (!at.has(k)) { at.set(k, rest.length / 3); rest.push(x, y, z); free.push(z > -0.001 || y < 0.001 ? 0 : 1); } return at.get(k); }, seen = new Set(), tie = (i, j) => { const k = Math.min(i, j) * 5000 + Math.max(i, j); if (i !== j && !seen.has(k)) { seen.add(k); edges.push(i, j); } };
  const back = [], roof = [], sides = [];
  for (let j = 0; j <= RB; j++) back.push(Array.from({ length: C + 1 }, (_, i) => knot(-hw + i * GOAL.w / C, j * GOAL.back / RB, -D)));
  for (let j = 0; j <= RR; j++) roof.push(Array.from({ length: C + 1 }, (_, i) => knot(-hw + i * GOAL.w / C, GOAL.back + j / RR * (GOAL.h - GOAL.back), -D + j / RR * D)));
  for (const s of [-1, 1]) { const g = []; for (let i = 0; i <= RR; i++) { const top = GOAL.back + i / RR * (GOAL.h - GOAL.back); g.push(Array.from({ length: RB + 1 }, (_, j) => knot(s * hw, j * top / RB, -D + i / RR * D))); } sides.push(g); }
  for (const g of [back, roof, ...sides]) for (let j = 0; j < g.length; j++) for (let i = 0; i < g[j].length; i++) { if (i) tie(g[j][i - 1], g[j][i]); if (j) tie(g[j - 1][i], g[j][i]); }
  const N = rest.length / 3, home = new Float32Array(rest), d = new Float32Array(N * 3), u = new Float32Array(N * 3), pull = new Float32Array(N * 3), count = new Float32Array(N), E = new Uint16Array(edges), pos = new Float32Array(rest), geo = new THREE.BufferGeometry();
  for (const i of E) count[i]++; geo.setAttribute('position', new THREE.BufferAttribute(pos, 3)); geo.setIndex(new THREE.BufferAttribute(E, 1));
  const mesh = new THREE.LineSegments(geo, material); mesh.frustumCulled = false; let awake = false;
  // the four walls: outward direction and how far out they are
  const L = Math.hypot(D, GOAL.h - GOAL.back), WALLS = [[0, 0, -1, D], [0, D / L, -(GOAL.h - GOAL.back) / L, 0], [-1, 0, 0, hw], [1, 0, 0, hw]]; WALLS[1][3] = GOAL.back * WALLS[1][1] - D * WALLS[1][2];
  function push(p, nx, ny, nz, deep, speed) {   // the knots round the ball go at least as far out as the ball
    for (let i = 0; i < N; i++) {
      if (!free[i]) continue; const j = i * 3, x = home[j] - p.x, y = home[j + 1] - p.y, z = home[j + 2] - p.z, o = x * nx + y * ny + z * nz, r2 = x * x + y * y + z * z - o * o; if (r2 > 1.1 || Math.abs(o) > 1.2) continue;
      const k = Math.exp(-r2 / 0.26), want = (deep + 0.02) * k, is = d[j] * nx + d[j + 1] * ny + d[j + 2] * nz; if (is >= want) continue; const m = want - is; d[j] += nx * m; d[j + 1] += ny * m; d[j + 2] += nz * m;
      const go = speed * k, s = u[j] * nx + u[j + 1] * ny + u[j + 2] * nz; if (s < go) { u[j] += nx * (go - s); u[j + 1] += ny * (go - s); u[j + 2] += nz * (go - s); }
    }
  }
  return {
    mesh,
    touch(p, v, w, h, P, on) {
      for (let q = 0; q < 4; q++) {
        const W = WALLS[q], nx = W[0], ny = W[1], nz = W[2], far = W[3], deep = nx * p.x + ny * p.y + nz * p.z - far + R; if (deep <= 0) continue;
        const out = v.x * nx + v.y * ny + v.z * nz; if (out > 2 && !P.inNet) { P.inNet = true; on('net', out); }
        const pullBack = out > 0 ? 640 * deep + 19 * out : 9 * deep; v.x -= nx * pullBack * h; v.y -= ny * pullBack * h; v.z -= nz * pullBack * h;   // it gives way, stops the ball and hardly throws it back
        const o2 = v.x * nx + v.y * ny + v.z * nz, k = 1 - (0.5 + 0.012 * pullBack) * h; v.x = (v.x - nx * o2) * k + nx * o2; v.y = (v.y - ny * o2) * k + ny * o2; v.z = (v.z - nz * o2) * k + nz * o2; w.multiplyScalar(1 - 6 * h);
        awake = true; push(p, nx, ny, nz, deep, Math.max(0, o2));
      }
    },
    step(h) {   // 1/60 of a second, in two halves
      if (!awake) return; let live = 0;
      for (let k = 0; k < 2; k++) {
        const q = h / 2; pull.fill(0); for (let e = 0; e < E.length; e += 2) { const i = E[e] * 3, j = E[e + 1] * 3; for (let c = 0; c < 3; c++) { const x = d[j + c] - d[i + c]; pull[i + c] += x; pull[j + c] -= x; } }
        for (let i = 0; i < N; i++) { if (!free[i]) continue; const j = i * 3; for (let c = 0; c < 3; c++) { u[j + c] = (u[j + c] + (2600 / count[i] * pull[j + c] - 70 * d[j + c]) * q) * (1 - 4.2 * q); d[j + c] += u[j + c] * q; live = Math.max(live, Math.abs(d[j + c]), Math.abs(u[j + c]) * 0.1); } }
      }
      if (live < 0.004) { d.fill(0); u.fill(0); awake = false; } for (let i = 0; i < pos.length; i++) pos[i] = home[i] + d[i]; geo.attributes.position.needsUpdate = true;
    },
    rest() { d.fill(0); u.fill(0); pos.set(home); awake = false; geo.attributes.position.needsUpdate = true; },
    get moving() { return awake; }, get deepest() { let m = 0; for (const x of d) m = Math.max(m, Math.abs(x)); return m; },
  };
}
