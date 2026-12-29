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
    const dur = (table.length - 1) * dt, c = bake(key, dur, fn), side = left ? 'Left' : 'Right', [a, b, end] = place(fn(hit), [side + 'Foot', side + 'ToeBase', side + 'Toe_End']), ankle = a.clone();
    return (kicks[key] = { clip: c, name: key, hit, dur, side, ankle, tip: end || b.clone(), foot: a.clone().add(b).multiplyScalar(.5), hip0: fn(0).h.setY(0), left, style });
  }

  // ---- a run that can go on for ever (for celebrations), with the arms as you like ----
  const aim = (p, name, child, dir, k) => { const [a, b] = place(p, [name, child]); const d = b.sub(a).normalize(), r = Q().setFromUnitVectors(d, dir.clone().normalize()), ang = 2 * Math.acos(Math.min(1, Math.abs(r.w))), ax = V(r.x, r.y, r.z).multiplyScalar(Math.sign(r.w) || 1).normalize(); if (ang > 1e-3) bend(p, name, ax, ang * k); };
  const STEP2 = (B0 - A0) * 2;   // seconds for two steps
  function runPose(arms) {
    const L = B0 - A0, step = (m, t) => { let p = pose('kick', t); if (m) p = turn(mirror(p), SWING); p = turn(p, -SWING / 2); return p; }, y = t => pose('kick', t).h.y;
    const flat = p => { p.h.x = 0; p.h.z = 0; return p; };
    return t => {
      const i = t >= L ? 1 : 0, u = t - i * L; let p = flat(step(!!i, A0 + u)); if (u > L - .06) p = mixPose(p, flat(step(!i, A0 + u - L)), ss(L - .06, L + .06, u)); else if (u < .06) p = mixPose(p, flat(step(!i, B0 + u)), 1 - ss(-.06, .06, u));
      bend(p, 'Spine', X, -.12);
      if (arms === 'plane') { const w = .12 * Math.sin(t / (2 * L) * 6.283); aim(p, 'LeftArm', 'LeftForeArm', V(1, .12 + w, -.1), .95); aim(p, 'LeftForeArm', 'LeftHand', V(1, .1 + w, 0), .9); aim(p, 'RightArm', 'RightForeArm', V(-1, .12 - w, -.1), .95); aim(p, 'RightForeArm', 'RightHand', V(-1, .1 - w, 0), .9); }
      if (arms === 'point') { aim(p, 'RightArm', 'RightForeArm', V(-.25, 1, .25), .95); aim(p, 'RightForeArm', 'RightHand', V(-.1, 1, .15), .95); bend(p, 'Head', X, -.25); }
      if (arms === 'fists') { const s = .3 * Math.sin(t / (2 * L) * 12.566); for (const [a, k] of [['Left', 1], ['Right', -1]]) { aim(p, a + 'Arm', a + 'ForeArm', V(k * .7, .55 + s, .5), .9); aim(p, a + 'ForeArm', a + 'Hand', V(-k * .1, 1, .25), .9); } }
      return p;
    };
  }
  const run = arms => (made['run_' + arms] ||= bake('run_' + arms, STEP2, runPose(arms), 60));
  const RUN_V = pose('kick', B0).h.setY(0).distanceTo(pose('kick', A0).h.setY(0)) / (B0 - A0);   // metres a second at normal speed

  // ---- three celebrations of Golazo Premium: a slide on the knees, a somersault backwards, the archer ----
  // Each one is a single clip that starts running (or standing) and ends in a pose. still: he stays where he is (for the preview on "My player")
  const leg = (p, side, thigh, shin, toes) => { aim(p, side + 'UpLeg', side + 'Leg', thigh, 1); aim(p, side + 'Leg', side + 'Foot', shin, 1); aim(p, side + 'Foot', side + 'ToeBase', toes, 1); };
  const arm = (p, side, up, fore, k = 1) => { aim(p, side + 'Arm', side + 'ForeArm', up, k); aim(p, side + 'ForeArm', side + 'Hand', fore, k); };
  const TWO = [['Left', 1], ['Right', -1]], GROUND = ['LeftLeg', 'RightLeg', 'LeftFoot', 'RightFoot', 'LeftToeBase', 'RightToeBase'];
  const low = p => Math.min(...place(p, GROUND).map((v, i) => v.y - [.062, .062, .085, .085, .02, .02][i])), settle = p => { p.h.y -= low(p); return p; };   // the lowest point of the legs stands on the grass
  const stand = t => { const p = pose('idle', .34 + .1 * Math.sin(t * 1.4)); p.h.x = 0; p.h.z = 0; return p; };   // breathing, looking straight ahead
  function kneel(t) {   // on both knees, leaning back, arms wide, looking up
    const p = stand(t * .6), w = .05 * Math.sin(t * 5); for (const [a, k] of TWO) leg(p, a, V(k * .26, -.86, .5), V(k * .06, -.03, -1), V(k * .05, -.12, -1));
    bend(p, 'Spine', X, -.2); bend(p, 'Spine1', X, -.16); bend(p, 'Spine2', X, -.1); for (const [a, k] of TWO) arm(p, a, V(k, .28 + w, .12), V(k * .85, .62 + w, .22), .97); bend(p, 'Head', X, -.3); return settle(p);
  }
  function squat(k, back = 1) {   // k 0–1: how deep. The arms swing back before the jump
    const p = stand(0); for (const [a, s] of TWO) leg(p, a, V(s * .16, -1 + .45 * k, .85 * k), V(s * .05, -1, -.62 * k), V(s * .18, -.35, 1)); bend(p, 'Spine', X, .55 * k); bend(p, 'Head', X, -.4 * k); for (const [a, s] of TWO) arm(p, a, V(s * .3, -1, -.95 * k * back), V(s * .2, -1, -.5 * k * back), .9); return settle(p);
  }
  function tuck() { const p = stand(0); for (const [a, s] of TWO) { leg(p, a, V(s * .17, .1, 1), V(s * .08, -.9, -.42), V(s * .05, -.75, .65)); arm(p, a, V(s * .42, -.75, .5), V(-s * .12, -.35, .93), .97); } bend(p, 'Spine', X, .5); bend(p, 'Spine1', X, .22); bend(p, 'Head', X, .3); return p; }
  function hero(t) { const p = stand(t), w = .04 * Math.sin(t * 6); for (const [a, s] of TWO) { leg(p, a, V(s * .2, -1, s * .04), V(s * .1, -1, -.03), V(s * .3, -.32, 1)); arm(p, a, V(s * .62, .78 + w, .1), V(s * .4, 1, .12), .97); } bend(p, 'Spine', X, -.1); bend(p, 'Head', X, -.18); return settle(p); }
  function bow(draw, t, loose = 0) {   // side on, the left arm holds the bow, the right one pulls (draw 0–1). loose: the arrow has gone
    const p = stand(t * .5); for (const [a, s] of TWO) leg(p, a, V(s * .36, -1, s * -.02), V(s * .16, -1, -.03), V(s * .75, -.3, .8)); bend(p, 'Spine1', Z, -.05); bend(p, 'Spine', X, -.05);
    arm(p, 'Left', V(1, .1 + .03 * loose, .12), V(1, .13 + .06 * loose, .06), .98); const o = 1 - draw; arm(p, 'Right', V(-.95 + 1.35 * o - .1 * loose, .06, .3 + .72 * o - .25 * loose), V(1 - 1.7 * loose, .12 + .3 * loose, .22 + .1 * o), .98); bend(p, 'Head', UP, .95); return settle(p);
  }
  const lerpTo = (list, t) => {   // list: [seconds, pose at that time] …: goes from one to the next
    let i = 0; while (i < list.length - 1 && t >= list[i + 1][0]) i++; if (i === list.length - 1) return list[i][1](t); const [a, f] = list[i], [b, g] = list[i + 1], fade = list[i + 1][2] ?? .2, k = ss(b - fade, b, t); return k <= 0 ? f(t) : mixPose(f(t), g(t), k); };
  const FEST = {
    slide() {
      const rp = runPose('fists'), T0 = 1.1, T1 = 1.35, V0 = RUN_V * 1.15, run1 = t => rp((t * 1.15) % STEP2), stop = 1.25, way = t => (t < T1 ? V0 * t : V0 * T1 + V0 * stop / 2 * (1 - (1 - Math.min(1, (t - T1) / stop)) ** 2));
      return { dur: 3.8, way, fn: t => { const p = lerpTo([[0, run1], [T1, kneel, T1 - T0]], t); if (t > T0 && t < T1) p.h.y -= Math.max(-.02, low(p)) * ss(T0, T0 + .1, t); bend(p, 'Spine', X, -.16 * bump(t, T1 - .05, T1 + .15, T1 + .5, T1 + 1.2)); return p; } };
    },
    flip() {
      const rp = runPose('fists'), T0 = .9, J = 1.36, AIR = .84, E = J + AIR, V0 = RUN_V * .95, way = t => V0 * (t < T0 ? t : T0 + .2 * (1 - (1 - Math.min(1, (t - T0) / .4)) ** 2)) - .55 * ss(J, E, t), H0 = hero(0).h.y;
      return { dur: 3.8, way, fn: t => {
        if (t < J) { const p = lerpTo([[0, u => rp(u % STEP2)], [T0 + .22, () => squat(1)], [J, () => hero(0), .13]], t); return t > T0 ? settle(p) : p; }
        if (t < E) { const u = (t - J) / AIR, p = u < .3 ? mixPose(hero(0), tuck(), ss(0, .3, u)) : u < .62 ? tuck() : mixPose(tuck(), squat(.55, -.2), ss(.62, .96, u)); p.h.y = H0 + 2.9 * u * (1 - u) * 1.02 - .1 * u; p.q[0].premultiply(Q().setFromAxisAngle(X, -6.2832 * (.04 * u + .96 * ss(.02, .95, u)))); return p; }
        const p = lerpTo([[E, () => squat(.55, -.2)], [E + .12, () => squat(.8, -.1), .12], [E + .62, u => hero(u), .42]], t); return settle(p);
      } };
    },
    archer() {
      const R = 2.2; return { dur: 3.8, way: () => 0, fn: t => { const p = lerpTo([[0, stand], [.95, () => bow(0, t), .55], [1.7, () => bow(1, t), .65], [R, () => bow(1, t), .01], [R + .1, () => bow(1, t, 1), .1], [R + .85, () => hero(t), .45]], t); return t > .1 ? settle(p) : p; } };
    },
  };
  function fest(kind, still = false) {
    const key = `fest_${kind}${still ? '_s' : ''}`; if (made[key]) return made[key]; const f = FEST[kind](); return (made[key] = bake(key, f.dur, t => { const p = f.fn(t); if (!still) p.h.z += f.way(t); return p; }, 40));
  }
  return { clip, at, kick, run, fest, RUN_V };
}

// ---------- steering hands and feet (every frame, after the recorded move has been set) ----------
// These run many times in every picture, so they only use the helpers below and make no new objects.
const _a = V(), _b = V(), _c = V(), _d = V(), _n = V(), _q = Q(), _r = Q(), _s = Q(), _t = Q(), _qu = Q(), _ql = Q(), _ab = V(), _ax = V(), _e = V(), _g = V(), _p = V(), _x = V();
const NAMES = { Left: { arm: 'LeftArm', fore: 'LeftForeArm', hand: 'LeftHand', up: 'LeftUpLeg', leg: 'LeftLeg', foot: 'LeftFoot' }, Right: { arm: 'RightArm', fore: 'RightForeArm', hand: 'RightHand', up: 'RightUpLeg', leg: 'RightLeg', foot: 'RightFoot' } };
export const posOf = (o, v = V()) => v.setFromMatrixPosition(o.matrixWorld);
// The mixer only writes a bone when its own value changes, so what we bent must be put back before the next frame.
export function undo(P) { if (P.bent) { for (let i = 0; i < P.bentN; i++) P.bent[i].quaternion.copy(P.bent[i].userData.q0); P.bentN = 0; } if (P.hipY != null) { P.bones.Hips.position.y = P.hipY; P.hipY = null; } }
function keep(P, b) { if (!P.bent) { P.bent = []; P.bentN = 0; } for (let i = 0; i < P.bentN; i++) if (P.bent[i] === b) return; P.bent[P.bentN++] = b; (b.userData.q0 ||= Q()).copy(b.quaternion); }
function rotW(b, r) { b.parent.getWorldQuaternion(_s); b.quaternion.premultiply(_t.copy(_s).invert().multiply(r).multiply(_s)); b.updateMatrixWorld(true); }
export function bendW(P, name, axis, ang) { const b = P.bones[name]; keep(P, b); rotW(b, _r.setFromAxisAngle(axis, ang)); }
// Puts the end of a limb on a point in the world. w 0–1: how much. pole: which way the elbow or knee should point (optional)
export function limb(P, upN, loN, enN, target, w = 1, pole = null) {
  if (w <= .001) return; const up = P.bones[upN], lo = P.bones[loN], en = P.bones[enN]; keep(P, up); keep(P, lo); _qu.copy(up.quaternion); _ql.copy(lo.quaternion);
  posOf(up, _a); posOf(lo, _b); posOf(en, _c); const a = _a.distanceTo(_b), b = _b.distanceTo(_c), d = Math.max(Math.abs(a - b) + .02, Math.min((a + b) * .997, _a.distanceTo(target)));
  _ab.subVectors(_b, _a).normalize(); _n.subVectors(_c, _b).normalize(); const cur = Math.acos(Math.max(-1, Math.min(1, _ab.dot(_n)))); _ax.crossVectors(_ab, _n);
  if (_ax.lengthSq() < 1e-4) _ax.crossVectors(_ab, pole || UP).negate(); if (_ax.lengthSq() < 1e-6) _ax.set(1, 0, 0); _ax.normalize();
  const want = Math.PI - Math.acos(Math.max(-1, Math.min(1, (a * a + b * b - d * d) / (2 * a * b))));
  rotW(lo, _r.setFromAxisAngle(_ax, want - cur)); posOf(en, _c);
  rotW(up, _r.setFromUnitVectors(_c.sub(_a).normalize(), _d.subVectors(target, _a).normalize()));
  if (pole) {
    posOf(lo, _b); _e.subVectors(_b, _a); _e.addScaledVector(_d, -_e.dot(_d)); _g.copy(pole).addScaledVector(_d, -pole.dot(_d));
    if (_e.lengthSq() > 1e-5 && _g.lengthSq() > 1e-5) { _e.normalize(); _g.normalize(); const c = _e.dot(_g); rotW(up, _r.setFromAxisAngle(_d, Math.atan2(_e.cross(_g).dot(_d), c))); }
  }
  if (w < 1) { up.quaternion.copy(_qu.slerp(up.quaternion, w)); lo.quaternion.copy(_ql.slerp(lo.quaternion, w)); up.updateMatrixWorld(true); }
}
export const hand = (P, side, target, w, pole) => limb(P, NAMES[side].arm, NAMES[side].fore, NAMES[side].hand, target, w, pole);
export const foot = (P, side, target, w, pole) => limb(P, NAMES[side].up, NAMES[side].leg, NAMES[side].foot, target, w, pole);
export function stretch(P, side, target, w) {   // the shoulder and back give a little more reach when the arm alone is too short
  const n = NAMES[side]; posOf(P.bones[n.arm], _a); posOf(P.bones[n.fore], _b); posOf(P.bones[n.hand], _c); const need = _a.distanceTo(target) - _a.distanceTo(_b) - _b.distanceTo(_c) + .02; if (need <= 0 || w <= 0) return;
  posOf(P.bones.Spine1, _p); _a.sub(_p).normalize(); _b.subVectors(target, _p).normalize(); _x.crossVectors(_a, _b); if (_x.lengthSq() < 1e-5) return; bendW(P, 'Spine1', _x.normalize(), Math.min(.5, need * 2.2, _a.angleTo(_b)) * w);
}
const FEET = [{ s: 'Left', p: V(), q: Q() }, { s: 'Right', p: V(), q: Q() }];
export function crouch(P, c, spread = 0) {   // bends the knees: the hips go down, the feet stay where they are
  if (Math.abs(c) < .003 && !spread) return; const B = P.bones; for (let i = 0; i < 2; i++) { const f = B[NAMES[FEET[i].s].foot]; posOf(f, FEET[i].p); f.getWorldQuaternion(FEET[i].q); }
  P.hipY ??= B.Hips.position.y; B.Hips.position.y -= c / P.root.scale.y; B.Hips.updateMatrixWorld(true);
  for (let i = 0; i < 2; i++) { const x = FEET[i], b = B[NAMES[x.s].foot]; foot(P, x.s, x.p, 1); keep(P, b); b.parent.getWorldQuaternion(_q); b.quaternion.copy(_q.invert().multiply(x.q)); b.updateMatrixWorld(true); }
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
