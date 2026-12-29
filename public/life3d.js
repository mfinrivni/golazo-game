// Golazo · what makes a player look alive: every change from one move to the next flows, feet stay where they stand, the eyes follow the ball,
// he breathes and shifts his weight. It works on top of the recorded moves (moves3d.js) and makes no new objects while the game runs.
// Every picture: begin(P) → the recorded move → keepMove(P) → the game puts him in his place → flow(P, dt) → plant(P, dt) → hands and feet that must reach something → gaze(P, dt)
import * as THREE from '/vendor/three/three.module.min.js';
import { foot, posOf, bendW } from './moves3d.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), UP = V(0, 1, 0);
const a = V(), b = V(), c = V(), d = V(), q = Q(), r = Q(), s = Q(), m = new THREE.Matrix4(), SIDE = ['Left', 'Right'];

// a turn as an arrow (its length: the angle) and back
function toArrow(k, out) { if (k.w < 0) k.set(-k.x, -k.y, -k.z, -k.w); const n = Math.hypot(k.x, k.y, k.z), g = n > 1e-6 ? 2 * Math.atan2(n, k.w) / n : 2; return out.set(k.x * g, k.y * g, k.z * g); }
function fromArrow(x, y, z, k) { const g = Math.hypot(x, y, z), n = g > 1e-6 ? Math.sin(g / 2) / g : 0.5; return k.set(x * n, y * n, z * n, Math.cos(g / 2)); }

export function giveLife(P, toe) {   // toe: height of the ball of the foot when he stands
  const list = Object.values(P.bones).filter(o => o !== P.bones.Hips), n = list.length;
  P.life = {
    list, n, toe0: toe, mix: new Float32Array(n * 4 + 7), kept: false,              // the recorded move of this picture, before anything was changed
    now: new Float32Array(n * 4), was: new Float32Array(n * 4), hq: Q(), hq0: Q(), hp: V(), hp0: V(), seen: 0, dt: 1 / 60,   // how he was drawn in the last two pictures
    off: new Float32Array(n * 3), vel: new Float32Array(n * 3), ho: V(), hv: V(), po: V(), pv: V(), change: 0, speed: 18, t: 1, tidy: true,   // the difference that melts away after a change
    toe: toe * P.root.scale.y, feet: SIDE.map(() => ({ on: false, at: V(), off: V(), from: V(), last: V(), seen: false, far: 0.24, use: true, go: 0, time: 0.2, high: 0, t: 0 })),
    look: V(0, 1, 5), lw: 0, beat: Math.random() * 9,
  };
}
export function begin(P) {   // back to the recorded move alone (the mixer only writes what changes)
  const L = P.life; if (!L.kept) return; const x = L.mix; for (let i = 0; i < L.n; i++) L.list[i].quaternion.fromArray(x, i * 4); const j = L.n * 4; P.bones.Hips.quaternion.fromArray(x, j); P.bones.Hips.position.fromArray(x, j + 4); P.bentN = 0; P.hipY = null;
}
export function keepMove(P) { const L = P.life, x = L.mix; for (let i = 0; i < L.n; i++) L.list[i].quaternion.toArray(x, i * 4); const j = L.n * 4; P.bones.Hips.quaternion.toArray(x, j); P.bones.Hips.position.toArray(x, j + 4); L.kept = true; }
export function changes(P, sec = 0.22) { P.life.change = 1; P.life.speed = 4.2 / sec; }   // another move starts now: melt the difference away in about sec seconds
export function cut(P) { const L = P.life; L.seen = 0; L.change = 0; L.t = 1; L.lw = 0; L.kept = false; L.toe = L.toe0 * P.root.scale.y; for (const f of L.feet) { f.on = f.seen = false; f.off.set(0, 0, 0); f.go = f.t = 0; f.use = true; f.far = 0.24; } }   // a new picture altogether (the next kick): nothing to melt

// Whatever happens to the recorded move or to his place, what is drawn goes on from where it was, with the speed it had, and joins the new move softly
export function flow(P, dt) {
  const L = P.life, H = P.bones.Hips, w = L.speed; P.root.updateMatrixWorld(true); H.matrixWorld.decompose(a, q, b);   // a, q: where the hips should be
  if (L.change && L.seen > 1) {
    const h = Math.max(1 / 240, L.dt); L.po.subVectors(L.hp, a); L.pv.subVectors(L.hp, L.hp0).divideScalar(h).clampLength(0, 9); toArrow(r.copy(L.hq).multiply(s.copy(q).invert()), L.ho); toArrow(r.copy(L.hq).multiply(s.copy(L.hq0).invert()), L.hv).divideScalar(h).clampLength(0, 12);
    for (let i = 0; i < L.n; i++) { r.fromArray(L.now, i * 4).multiply(s.copy(L.list[i].quaternion).invert()); toArrow(r, c).toArray(L.off, i * 3); r.fromArray(L.now, i * 4).multiply(s.fromArray(L.was, i * 4).invert()); toArrow(r, c).divideScalar(h).clampLength(0, 16).toArray(L.vel, i * 3); }
    L.t = 0;
  }
  L.change = 0;
  if (L.t < 1) {
    const t = (L.t += dt), e = Math.exp(-w * t), A = (1 + w * t) * e, B = t * e; if (A < 0.002) L.t = 1; else {   // the way back of a door with a soft closer: it never swings past
      a.addScaledVector(L.po, A).addScaledVector(L.pv, B); q.premultiply(fromArrow(L.ho.x * A + L.hv.x * B, L.ho.y * A + L.hv.y * B, L.ho.z * A + L.hv.z * B, r));
      for (let i = 0, j = 0; i < L.n; i++, j += 3) L.list[i].quaternion.premultiply(fromArrow(L.off[j] * A + L.vel[j] * B, L.off[j + 1] * A + L.vel[j + 1] * B, L.off[j + 2] * A + L.vel[j + 2] * B, r));
      m.copy(H.parent.matrixWorld).invert(); H.position.copy(a).applyMatrix4(m); H.parent.getWorldQuaternion(s); H.quaternion.copy(s.invert().multiply(q)); P.root.updateMatrixWorld(true);
    }
  }
  L.hp0.copy(L.hp); L.hp.copy(a); L.hq0.copy(L.hq); L.hq.copy(q); L.was.set(L.now); for (let i = 0; i < L.n; i++) L.list[i].quaternion.toArray(L.now, i * 4); L.seen++; L.dt = dt || L.dt;
}

// A foot that stands on the grass stays on its spot. When the body has gone too far, or he would stand crooked, the foot takes a small step to its right place.
// on: it stands at F.at. go: a step is under way (seconds). otherwise it moves as in the recorded move, and what is left of the difference melts away
export function plant(P, dt) {
  const L = P.life; if (dt <= 0) return;
  for (let i = 0; i < 2; i++) {
    const F = L.feet[i], O = L.feet[1 - i], side = SIDE[i], B = P.bones[side + 'Foot'], toe = posOf(P.bones[side + 'ToeBase'], a), h = toe.y - L.toe, v = F.seen ? Math.hypot(toe.x - F.last.x, toe.z - F.last.z) / dt : 9, still = h < 0.03 && v < 0.9; F.last.copy(toe); F.seen = true; let lift = 0;
    if (!F.use) { F.on = false; F.go = 0; F.off.multiplyScalar(Math.exp(-14 * dt)); }
    else if (F.go) { F.go += dt; const u = Math.min(1, F.go / F.time), k = 1 - u * u * (3 - 2 * u); F.off.copy(F.from).multiplyScalar(k); lift = Math.sin(Math.PI * u) * F.high; if (u >= 1 || !still && h > 0.075) F.go = 0; }
    else if (F.on) {
      F.off.set(F.at.x - toe.x, 0, F.at.z - toe.z); F.t += dt; const far = Math.hypot(F.off.x, F.off.z);
      if (h > 0.075) F.on = false; else if (far > F.far || L.tidy && still && far > 0.07 && F.t > 0.3 && !O.go) { F.on = false; if (still && L.tidy) { F.go = 1e-4; F.from.copy(F.off); F.time = 0.2 + Math.min(0.12, far * 0.3); F.high = Math.min(0.08, 0.02 + far * 0.3); } }
    } else if (still) { F.on = true; F.t = 0; F.at.copy(toe).add(F.off); } else F.off.multiplyScalar(Math.exp(-14 * dt));
    if (F.use) { if (!F.on && !F.go) lift = Math.min(1, v / 1.5) * Math.min(0.09, Math.max(0, 0.04 - h)); lift = Math.max(lift, -h - 0.004); }   // a foot on its way is held a little above the grass, and never goes into it
    if (Math.hypot(F.off.x, F.off.z) < 0.003 && lift < 0.003) continue;
    B.getWorldQuaternion(s); posOf(B, b).add(F.off); b.y += lift; foot(P, side, b, 1); B.parent.getWorldQuaternion(r); B.quaternion.copy(r.invert().multiply(s)); B.updateMatrixWorld(true);
  }
}

// moves the whole body by v (in the world), everything hanging on the hips goes along
export function shift(P, v) { const H = P.bones.Hips; m.copy(H.parent.matrixWorld).invert(); H.position.copy(posOf(H, a).add(v).applyMatrix4(m)); H.updateMatrixWorld(true); }

// He breathes, and his weight goes slowly from one leg to the other (k: how much of it shows now)
export function breathe(P, now, k) {
  if (k < 0.01) return; const L = P.life, t = now + L.beat, yaw = P.root.rotation.y, H = P.bones.Hips; P.root.updateMatrixWorld(true); c.set(Math.cos(yaw), 0, -Math.sin(yaw)); d.set(Math.sin(yaw), 0, Math.cos(yaw));
  const lean = (Math.sin(t * 0.62) + 0.4 * Math.sin(t * 1.13 + 2)) * 0.024 * k; m.copy(H.parent.matrixWorld).invert(); posOf(H, a).addScaledVector(c, lean); a.y -= Math.abs(lean) * 0.22; H.position.copy(a.applyMatrix4(m)); H.updateMatrixWorld(true);
  bendW(P, 'Hips', d, -lean * 1.1); bendW(P, 'Spine', d, lean * 1.9); const air = Math.sin(t * 1.75); bendW(P, 'Spine2', c, -0.022 * air * k); bendW(P, 'LeftShoulder', d, 0.03 * air * k); bendW(P, 'RightShoulder', d, -0.03 * air * k);
}

// The head turns to what he watches (never further than a neck can turn), softly
export function gaze(P, dt, target, want = 1) {
  const L = P.life, cap = P.own.cap; L.lw += ((target ? want : 0) - L.lw) * (1 - Math.exp(-dt * 6)); if (target) L.look.lerp(target, 1 - Math.exp(-dt * 11)); if (L.lw < 0.01) return;
  P.bones.Head.updateWorldMatrix(true, true); a.setFromMatrixColumn(cap.matrixWorld, 2).normalize(); posOf(P.bones.Head, b); b.y += 0.08; c.subVectors(L.look, b).normalize();
  const yaw = P.root.rotation.y; d.set(Math.sin(yaw), 0, Math.cos(yaw)); posOf(P.bones.LeftArm, b).sub(posOf(P.bones.RightArm, d)); d.crossVectors(b, UP).normalize(); const front = Math.max(-1, Math.min(1, c.dot(d))), far = Math.acos(front); if (far > 1.25) c.lerp(d, Math.min(1, (far - 1.25) / Math.max(0.01, far))).normalize();   // d: where his chest looks
  b.crossVectors(a, c); const g = Math.atan2(b.length(), a.dot(c)) * L.lw; if (g < 0.01 || b.lengthSq() < 1e-8) return; b.normalize(); bendW(P, 'Neck', b, g * 0.4); bendW(P, 'Head', b, g * 0.6);
}
