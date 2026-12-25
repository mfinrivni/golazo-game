// Golazo · how the 3D players move. The recorded moves are cut, mirrored, joined and bent into many different ones:
// kicks with either foot, short and long run-ups, five ways to strike the ball, mirrored dives, and hands and feet that are
// steered to where the ball really is. Also the flight of the ball (gravity, air, spin).
import * as THREE from '/vendor/three/three.module.min.js';

const V = (x = 0, y = 0, z = 0) => new THREE.Vector3(x, y, z), Q = () => new THREE.Quaternion(), UP = V(0, 1, 0);
const ss = (a, b, x) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
const bump = (x, a, b, c, d) => ss(a, b, x) * (1 - ss(c, d, x));   // 0 → 1 → 0
export { ss, bump };

// ---------- making new clips ----------
// Everything here is in the player's own space: he looks along +z, his right side is −x, metres.
export function makeMoves({ scene, clips }) {
  const B = [], ix = {}; scene.updateMatrixWorld(true);
  const hipsNode = scene.getObjectByName('Hips');
  hipsNode.traverse(o => { if (!o.isMesh) { ix[o.name] = B.length; B.push({ name: o.name, par: o === hipsNode ? -1 : ix[o.parent.name], pos: o.position.clone(), q: o.quaternion.clone() }); } });
  const n = B.length, partner = B.map(b => ix[b.name.startsWith('Left') ? 'Right' + b.name.slice(4) : b.name.startsWith('Right') ? 'Left' + b.name.slice(5) : b.name]);
  const world = p => { const W = []; for (let i = 0; i < n; i++) W.push(B[i].par < 0 ? p.q[i].clone() : W[B[i].par].clone().multiply(p.q[i])); return W; };
  const rest = { q: B.map(b => b.q.clone()), h: B[0].pos.clone() }, restW = world(rest), restInv = restW.map(q => q.clone().invert());
  const place = (p, names) => {   // where these bones are
    const W = world(p), P = []; for (let i = 0; i < n; i++) P.push(B[i].par < 0 ? p.h.clone() : B[i].pos.clone().applyQuaternion(W[B[i].par]).add(P[B[i].par])); return names.map(x => P[ix[x]]);
  };
  const ev = {};   // quick look-up of a recorded move at any moment
  const evalOf = name => (ev[name] ||= clips[name].tracks.map(t => { const [b, k] = t.name.split('.'); return ix[b] == null ? null : { i: ix[b], pos: k === 'position', it: t.createInterpolant(new Float32Array(t.getValueSize())) }; }).filter(Boolean));
  function pose(name, t) { const p = { q: B.map(b => b.q.clone()), h: B[0].pos.clone() }, d = clips[name].duration; t = Math.max(0, Math.min(d - 1e-4, t)); for (const e of evalOf(name)) { const v = e.it.evaluate(t); if (e.pos) { if (e.i === 0) p.h.fromArray(v); } else p.q[e.i].fromArray(v).normalize(); } return p; }
  function mirror(p) {   // left becomes right
    const W = world(p), M = new Array(n);
    for (let i = 0; i < n; i++) { const d = W[i].clone().multiply(restInv[i]); d.set(d.x, -d.y, -d.z, d.w); M[partner[i]] = d.multiply(restW[partner[i]]); }
    return { q: M.map((w, i) => (B[i].par < 0 ? w : M[B[i].par].clone().invert().multiply(w))), h: V(-p.h.x, p.h.y, p.h.z) };
  }
  function turn(p, a) { const r = Q().setFromAxisAngle(UP, a); p.q[0].premultiply(r); p.h.applyQuaternion(r); return p; }
  const mixPose = (a, b, k) => { a.q.forEach((q, i) => q.slerp(b.q[i], k)); a.h.lerp(b.h, k); return a; };
  function bend(p, name, axis, ang) {   // turn one bone (and all that hangs on it) round a direction of the player's own space
    if (Math.abs(ang) < 1e-4) return; const i = ix[name]; let w = Q(); for (let j = B[i].par, c = []; ; j = B[j].par) { if (j < 0) { while (c.length) w.multiply(p.q[c.pop()]); break; } c.push(j); }
    p.q[i].premultiply(w.clone().invert().multiply(Q().setFromAxisAngle(axis, ang)).multiply(w));
  }
  const X = V(1, 0, 0), Z = V(0, 0, 1), moving = [...new Set(evalOf('idle').map(e => e.i))];
  function bake(name, dur, fn, fps = 40) {
    const N = Math.max(2, Math.ceil(dur * fps) + 1), T = new Float32Array(N), qs = moving.map(() => new Float32Array(N * 4)), hs = new Float32Array(N * 3);
    for (let k = 0; k < N; k++) { const t = T[k] = dur * k / (N - 1), p = fn(t); moving.forEach((i, j) => p.q[i].toArray(qs[j], k * 4)); p.h.toArray(hs, k * 3); }
    return new THREE.AnimationClip(name, dur, [new THREE.VectorKeyframeTrack('Hips.position', T, hs), ...moving.map((i, j) => new THREE.QuaternionKeyframeTrack(B[i].name + '.quaternion', T, qs[j]))]);
  }
  const made = {};
  const clip = name => clips[name] || (made[name] ||= name.endsWith('_m') ? bake(name, clips[name.slice(0, -2)].duration, t => mirror(pose(name.slice(0, -2), t)), 30) : null);
  const poseOf = (name, t) => (clips[name] ? pose(name, t) : name.endsWith('_m') ? mirror(pose(name.slice(0, -2), t)) : null);
  const at = (name, t, bones) => place(poseOf(name, t), bones);

  // ---- the kick: the recorded run and strike, taken apart ----
  // The recording: he pushes off (0), right foot down (0.40), left foot down beside the ball (0.65), strike (about 0.75), follow-through.
  let tc = .75; { let best = 0, last = null; for (let t = .62; t < .9; t += .01) { const [a, b] = at('kick', t, ['RightFoot', 'RightToeBase']), m = a.add(b).multiplyScalar(.5); if (last) { const s = m.z - last.z; if (s > best) { best = s; tc = t; } } last = m; } }
  const A0 = .12, B0 = .4, FADE = .05, SWING = -.65;   // one running step; a mirrored step must be turned to keep running straight on
  function runner(steps) {   // steps: extra running steps before the recorded ones
    const segs = []; for (let i = steps; i >= 0; i--) segs.push({ m: i % 2 === 1, a: i === steps ? 0 : A0, b: i ? B0 : clips.kick.duration, off: V() });
    const raw = (s, t) => { let p = pose('kick', t); if (s.m) p = turn(mirror(p), SWING); return p; };
    let T = 0; segs.forEach((s, i) => { s.t = T; T += s.b - s.a; if (i) { const q = segs[i - 1]; s.off.copy(q.off).add(raw(q, q.b).h).sub(raw(s, s.a).h).setY(0); } });
    const one = (s, u) => { const p = raw(s, s.a + u - s.t); p.h.add(s.off); return p; };
    return { dur: T, hit: segs[segs.length - 1].t + tc - segs[segs.length - 1].a, pose(u) { let i = segs.length - 1; while (i && u < segs[i].t - FADE) i--; const s = segs[i]; if (i && u < s.t + FADE) return mixPose(one(segs[i - 1], u), one(s, u), ss(-FADE, FADE, u - s.t)); return one(s, u); } };
  }
  // style: how the ball is struck. x = seconds from the strike (minus = before)
  const STYLE = {
    normal(p, x) { bend(p, 'Spine', X, .1 * bump(x, -.15, 0, .15, .5)); },
    power(p, x) {   // a big backswing, the body over the ball, the leg goes through high
      bend(p, 'RightUpLeg', X, .42 * bump(x, -.34, -.16, -.12, -.01)); bend(p, 'RightLeg', X, .55 * bump(x, -.32, -.14, -.1, -.005)); bend(p, 'RightUpLeg', X, -.5 * bump(x, .03, .2, .3, .62));
      bend(p, 'Spine', X, .3 * bump(x, -.2, .02, .12, .5)); bend(p, 'Spine1', UP, .22 * bump(x, -.3, -.1, -.05, .12) - .3 * bump(x, 0, .18, .3, .7)); bend(p, 'LeftArm', Z, .35 * bump(x, -.35, -.1, .1, .5));
    },
    placed(p, x) {   // inside of the foot: hip opened, a short calm swing
      const k = bump(x, -.24, -.04, .22, .5); bend(p, 'RightUpLeg', UP, -.95 * k); bend(p, 'RightLeg', X, .12 * k); bend(p, 'RightUpLeg', X, .3 * bump(x, .04, .16, .3, .6)); bend(p, 'Spine1', UP, .22 * k); bend(p, 'Head', X, .22 * bump(x, -.5, -.2, .06, .3));
    },
    curl(p, x) {   // leans away and wraps the foot round the ball
      const k = bump(x, -.24, -.03, .08, .4); bend(p, 'RightUpLeg', UP, -.6 * k); bend(p, 'Spine', Z, -.26 * bump(x, -.3, -.02, .15, .55)); bend(p, 'RightUpLeg', Z, .42 * bump(x, .02, .2, .32, .65)); bend(p, 'Spine1', UP, .3 * bump(x, .02, .2, .35, .75)); bend(p, 'LeftArm', Z, .5 * bump(x, -.35, -.05, .2, .6));
    },
    outside(p, x) {   // outside of the foot: toes turned in
      const k = bump(x, -.24, -.03, .1, .4); bend(p, 'RightUpLeg', UP, .55 * k); bend(p, 'RightUpLeg', Z, -.3 * bump(x, .02, .2, .3, .6)); bend(p, 'Spine', Z, .12 * k); bend(p, 'Spine1', UP, -.25 * bump(x, 0, .2, .3, .7));
    },
    chip(p, x) {   // stabs under the ball and stops: no follow-through, leaning back
      bend(p, 'Spine', X, -.2 * bump(x, -.12, .04, .3, .7)); bend(p, 'RightUpLeg', X, .5 * bump(x, .01, .1, .4, .7)); bend(p, 'RightLeg', X, .35 * bump(x, .01, .1, .3, .6)); bend(p, 'RightFoot', X, -.35 * bump(x, -.1, -.01, .15, .35));
    },
    knuckle(p, x) {   // hard and straight, the foot stops at once so the ball does not spin
      bend(p, 'RightUpLeg', X, .3 * bump(x, -.3, -.14, -.1, -.01)); bend(p, 'RightLeg', X, .3 * bump(x, -.3, -.14, -.1, -.005)); bend(p, 'RightUpLeg', X, .38 * bump(x, .03, .13, .4, .7)); bend(p, 'Spine', X, .22 * bump(x, -.2, 0, .2, .6)); bend(p, 'RightFoot', X, .3 * bump(x, -.2, -.04, .1, .3));
    },
  };
  const RATE = { normal: 1, power: 1.12, placed: .95, curl: 1, outside: 1.02, chip: .92, knuckle: 1.08 };
  const kicks = {};
  // { left, steps 0–4, style, stutter } → the clip, the moment of the strike and where the foot and hips are, at normal size
  function kick({ left = false, steps = 1, style = 'normal', stutter = false } = {}) {
    const key = `kick${left ? 'L' : 'R'}${steps}${style}${stutter ? 's' : ''}`; if (kicks[key]) return kicks[key];
    const R = runner(steps), S = STYLE[style] || STYLE.normal, table = [], dt = 1 / 120; let u = 0, hit = 0;
    while (u < R.dur) { const x = u - R.hit; table.push(u); let r = x < .1 ? RATE[style] || 1 : 1; if (stutter) r *= 1 - .68 * bump(x, -.62, -.5, -.42, -.3); if (style === 'chip') r *= 1 - .3 * bump(x, -.7, -.5, -.25, -.12); if (x < 0 && x + r * dt >= 0) hit = table.length * dt; u += r * dt; }
    const fn = t => { const i = Math.min(table.length - 1, t / dt), f = Math.floor(i), uu = f + 1 < table.length ? table[f] + (table[f + 1] - table[f]) * (i - f) : table[f]; let p = R.pose(uu); S(p, uu - R.hit); return left ? mirror(p) : p; };
    const dur = (table.length - 1) * dt, c = bake(key, dur, fn), side = left ? 'Left' : 'Right', [a, b] = place(fn(hit), [side + 'Foot', side + 'ToeBase']);
    return (kicks[key] = { clip: c, name: key, hit, dur, side, foot: a.clone().add(b).multiplyScalar(.5), hip0: fn(0).h.setY(0), left, style });
  }

  // ---- a run that can go on for ever (for celebrations), with the arms as you like ----
  const aim = (p, name, child, dir, k) => { const [a, b] = place(p, [name, child]); const d = b.sub(a).normalize(), r = Q().setFromUnitVectors(d, dir.clone().normalize()), ang = 2 * Math.acos(Math.min(1, Math.abs(r.w))), ax = V(r.x, r.y, r.z).multiplyScalar(Math.sign(r.w) || 1).normalize(); if (ang > 1e-3) bend(p, name, ax, ang * k); };
  function run(arms) {
    const key = 'run_' + arms; if (made[key]) return made[key];
    const L = B0 - A0, step = (m, t) => { let p = pose('kick', t); if (m) p = turn(mirror(p), SWING); p = turn(p, -SWING / 2); return p; }, y = t => pose('kick', t).h.y;
    const flat = p => { p.h.x = 0; p.h.z = 0; return p; };
    return (made[key] = bake(key, L * 2, t => {
      const i = t >= L ? 1 : 0, u = t - i * L; let p = flat(step(!!i, A0 + u)); if (u > L - .06) p = mixPose(p, flat(step(!i, A0 + u - L)), ss(L - .06, L + .06, u)); else if (u < .06) p = mixPose(p, flat(step(!i, B0 + u)), 1 - ss(-.06, .06, u));
      bend(p, 'Spine', X, -.12);
      if (arms === 'plane') { const w = .12 * Math.sin(t / (2 * L) * 6.283); aim(p, 'LeftArm', 'LeftForeArm', V(1, .12 + w, -.1), .95); aim(p, 'LeftForeArm', 'LeftHand', V(1, .1 + w, 0), .9); aim(p, 'RightArm', 'RightForeArm', V(-1, .12 - w, -.1), .95); aim(p, 'RightForeArm', 'RightHand', V(-1, .1 - w, 0), .9); }
      if (arms === 'point') { aim(p, 'RightArm', 'RightForeArm', V(-.25, 1, .25), .95); aim(p, 'RightForeArm', 'RightHand', V(-.1, 1, .15), .95); bend(p, 'Head', X, -.25); }
      if (arms === 'fists') { const s = .3 * Math.sin(t / (2 * L) * 12.566); for (const [a, k] of [['Left', 1], ['Right', -1]]) { aim(p, a + 'Arm', a + 'ForeArm', V(k * .7, .55 + s, .5), .9); aim(p, a + 'ForeArm', a + 'Hand', V(-k * .1, 1, .25), .9); } }
      return p;
    }, 60));
  }
  const RUN_V = pose('kick', B0).h.setY(0).distanceTo(pose('kick', A0).h.setY(0)) / (B0 - A0);   // metres a second at normal speed
  return { clip, at, kick, run, RUN_V };
}

// ---------- steering hands and feet (every frame, after the recorded move has been set) ----------
const _a = V(), _b = V(), _c = V(), _d = V(), _n = V(), _q = Q(), _r = Q(), _s = Q();
export const posOf = (o, v = V()) => v.setFromMatrixPosition(o.matrixWorld);
// The mixer only writes a bone when its own value changes, so what we bent must be put back before the next frame.
export function undo(P) { if (P.bent) { for (const [b, q] of P.bent) b.quaternion.copy(q); P.bent.clear(); } if (P.hipY != null) { P.bones.Hips.position.y = P.hipY; P.hipY = null; } }
const keep = (P, b) => { P.bent ||= new Map(); if (!P.bent.has(b)) P.bent.set(b, b.quaternion.clone()); };
function rotW(b, r) { b.parent.getWorldQuaternion(_s); b.quaternion.premultiply(_s.clone().invert().multiply(r).multiply(_s)); b.updateMatrixWorld(true); }
export function bendW(P, name, axis, ang) { const b = P.bones[name]; keep(P, b); rotW(b, _r.setFromAxisAngle(axis, ang)); }
// Puts the end of a limb on a point in the world. w 0–1: how much. pole: which way the elbow or knee should point (optional)
export function limb(P, upN, loN, enN, target, w = 1, pole = null) {
  if (w <= .001) return; const up = P.bones[upN], lo = P.bones[loN], en = P.bones[enN]; keep(P, up); keep(P, lo); const qu = up.quaternion.clone(), ql = lo.quaternion.clone();
  posOf(up, _a); posOf(lo, _b); posOf(en, _c); const a = _a.distanceTo(_b), b = _b.distanceTo(_c), d = Math.max(Math.abs(a - b) + .02, Math.min((a + b) * .997, _a.distanceTo(target)));
  _d.subVectors(_b, _a); _n.subVectors(_c, _b); const ab = _d.clone().normalize(), bc = _n.clone().normalize(), cur = Math.acos(Math.max(-1, Math.min(1, ab.dot(bc)))), ax = ab.clone().cross(bc);
  if (ax.lengthSq() < 1e-4) ax.copy(ab).cross(pole || UP).negate(); if (ax.lengthSq() < 1e-6) ax.set(1, 0, 0); ax.normalize();
  const want = Math.PI - Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b))));
  rotW(lo, _r.setFromAxisAngle(ax, want - cur)); posOf(en, _c);
  rotW(up, _r.setFromUnitVectors(_c.sub(_a).normalize(), _d.subVectors(target, _a).normalize()));
  if (pole) { const t = _d.clone(); posOf(lo, _b); const e = _b.clone().sub(_a); e.addScaledVector(t, -e.dot(t)); const g = pole.clone().addScaledVector(t, -pole.dot(t)); if (e.lengthSq() > 1e-5 && g.lengthSq() > 1e-5) { e.normalize(); g.normalize(); const s = Math.atan2(e.clone().cross(g).dot(t), e.dot(g)); rotW(up, _r.setFromAxisAngle(t, s)); } }
  if (w < 1) { up.quaternion.copy(qu.slerp(up.quaternion, w)); lo.quaternion.copy(ql.slerp(lo.quaternion, w)); up.updateMatrixWorld(true); }
}
export const hand = (P, side, target, w, pole) => limb(P, side + 'Arm', side + 'ForeArm', side + 'Hand', target, w, pole);
export const foot = (P, side, target, w, pole) => limb(P, side + 'UpLeg', side + 'Leg', side + 'Foot', target, w, pole);
export function stretch(P, side, target, w) {   // the shoulder and back give a little more reach when the arm alone is too short
  const s = posOf(P.bones[side + 'Arm']), e = posOf(P.bones[side + 'ForeArm']), h = posOf(P.bones[side + 'Hand']), need = s.distanceTo(target) - s.distanceTo(e) - e.distanceTo(h) + .02; if (need <= 0 || w <= 0) return;
  const o = posOf(P.bones.Spine1), v1 = s.sub(o).normalize(), v2 = target.clone().sub(o).normalize(), ax = v1.clone().cross(v2); if (ax.lengthSq() < 1e-5) return; bendW(P, 'Spine1', ax.normalize(), Math.min(.5, need * 2.2, v1.angleTo(v2)) * w);
}
export function crouch(P, c, spread = 0) {   // bends the knees: the hips go down, the feet stay where they are
  if (Math.abs(c) < .003 && !spread) return; const B = P.bones, f = ['Left', 'Right'].map(s => ({ s, p: posOf(B[s + 'Foot']), q: B[s + 'Foot'].getWorldQuaternion(Q()) }));
  P.hipY ??= B.Hips.position.y; B.Hips.position.y -= c / P.root.scale.y; B.Hips.updateMatrixWorld(true);
  for (const x of f) { foot(P, x.s, x.p, 1); const b = B[x.s + 'Foot']; keep(P, b); b.parent.getWorldQuaternion(_q); b.quaternion.copy(_q.invert().multiply(x.q)); b.updateMatrixWorld(true); }
}

// ---------- the ball in the air: gravity, air resistance and spin, solved so that it arrives at T after `dur` seconds ----------
// side: pull to one side in m/s² (curl), dip: extra pull down (topspin), wobble: metres (a ball without spin), roll: it stays on the grass
export function flight(from, T, dur, { side = 0, dip = 0, wobble = 0, roll = false, bend: right = null } = {}) {
  const N = Math.max(12, Math.round(dur * 120)), h = dur / N, KD = .0105, p = V(), v = V(), P = new Float32Array((N + 1) * 3), v0 = T.clone().sub(from).divideScalar(dur);
  if (!roll) v0.y += (9.81 + dip) * dur / 2; const r = right || V(1, 0, 0), sim = save => { p.copy(from); v.copy(v0); for (let i = 0; i <= N; i++) { if (save) p.toArray(P, i * 3); const s = v.length(); v.addScaledVector(v, -KD * s * h); if (!roll) v.y -= (9.81 + dip) * h; v.addScaledVector(r, side * h); p.addScaledVector(v, h); } };
  for (let k = 0; k < 9; k++) { sim(true); v0.x += (T.x - P[N * 3]) / dur; v0.y += (T.y - P[N * 3 + 1]) / dur; v0.z += (T.z - P[N * 3 + 2]) / dur; } sim(true);
  for (let i = 0; i <= N; i++) { const s = i / N; if (wobble) { const w = wobble * Math.sin(s * 9.4) * Math.sin(Math.PI * s); P[i * 3] += r.x * w; P[i * 3 + 1] += w * .35; P[i * 3 + 2] += r.z * w; } if (roll) { const y0 = from.y; P[i * 3 + 1] = y0 + (T.y - y0) * s + .13 * Math.abs(Math.sin(s * Math.PI * 2.6)) * (1 - s); } }
  const pos = (t, o = V()) => { const x = Math.max(0, Math.min(N - 1e-6, t / h)), i = Math.floor(x), k = x - i; return o.set(P[i * 3] + (P[i * 3 + 3] - P[i * 3]) * k, P[i * 3 + 1] + (P[i * 3 + 4] - P[i * 3 + 1]) * k, P[i * 3 + 2] + (P[i * 3 + 5] - P[i * 3 + 2]) * k); };
  return { dur, pos, vel: t => { const a = Math.max(0, Math.min(dur - 2 * h, t - h)); return pos(a + 2 * h).sub(pos(a)).divideScalar(2 * h); }, whenZ: z => { for (let i = 1; i <= N; i++) if (P[i * 3 + 2] <= z) { const a = P[i * 3 - 1], b = P[i * 3 + 2]; return h * (i - 1 + (a - z) / Math.max(1e-6, a - b)); } return dur; } };
}
