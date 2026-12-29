// Golo in 3D: the mascot as a real 3D model (a football with gloves and boots), built from simple shapes,
// so there is no model file to download. buildGolo(THREE, { pose }) returns a THREE.Group that stands on y = 0,
// faces +z and is about 3.4 units tall with arms down. Options: pose, lite (fewer triangles), noShadow, clean, faceY. The ball's panels are drawn by a small shader:
// 12 black pentagons and 20 white hexagons, exactly like a real football.

export const GOLO_POSES = ['wave', 'golazo', 'save', 'sad', 'thumbs', 'gg', 'think', 'sleep', 'trophy', 'nooo', 'laugh', 'love', 'fire', 'rematch'];

const PHI = (1 + Math.sqrt(5)) / 2;
const R5 = 2.3274, R6 = 2.2673;   // distances of the pentagon and hexagon faces of a truncated icosahedron (edge 1)

function panelCenters(THREE, clean = 2) {   // the 12 pentagon centres (icosahedron corners) and 20 hexagon centres (its face centres)
  const v = [];
  for (const a of [-1, 1]) for (const b of [-1, 1]) v.push(new THREE.Vector3(0, a, b * PHI), new THREE.Vector3(a, b * PHI, 0), new THREE.Vector3(b * PHI, 0, a));
  const hex = [];
  for (let i = 0; i < 12; i++) for (let j = i + 1; j < 12; j++) for (let k = j + 1; k < 12; k++) {
    const e = (p, q) => Math.abs(v[p].distanceTo(v[q]) - 2) < 1e-6;
    if (e(i, j) && e(j, k) && e(i, k)) hex.push(v[i].clone().add(v[j]).add(v[k]).normalize());
  }
  const pent = v.map(x => x.clone().normalize());
  // turn the ball so a white hexagon is in the middle of his face, with a black pentagon on top of his head
  const front = hex.reduce((best, h) => (h.z > best.z ? h : best));
  const q = new THREE.Quaternion().setFromUnitVectors(front, new THREE.Vector3(0, 0, 1));
  const near = pent.map(p => p.clone().applyQuaternion(q)).filter(p => p.z > 0.6), top = near.reduce((b, p) => (p.y > b.y ? p : b));
  q.premultiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.atan2(top.x, top.y)));   // one of them straight above the face
  const P = pent.map(p => p.applyQuaternion(q));
  // the three pentagons touching the face are left white, so his eyes, cheeks and brows are always on white
  return { pent: P, dark: P.map(p => (p.z > 0.6 && (clean >= 3 || (clean >= 2 && p.y < 0)) ? 0 : 1)), hex: hex.map(h => h.applyQuaternion(q)) };
}

function ballMaterial(THREE, clean) {
  const { pent, dark: pd, hex } = panelCenters(THREE, clean);
  const m = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.34, metalness: 0 });
  m.onBeforeCompile = sh => {
    sh.uniforms.uP = { value: pent }; sh.uniforms.uPd = { value: pd }; sh.uniforms.uH = { value: hex };
    sh.vertexShader = sh.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvLocal = position;');
    sh.fragmentShader = sh.fragmentShader.replace('#include <common>', '#include <common>\nvarying vec3 vLocal;\nuniform vec3 uP[12];\nuniform float uPd[12];\nuniform vec3 uH[20];')
      .replace('#include <color_fragment>', `#include <color_fragment>
      {
        vec3 n = normalize(vLocal); float t1 = 1e9, t2 = 1e9; float dark = 0.0;
        for (int i = 0; i < 12; i++) { float d = dot(n, uP[i]); if (d > 0.0) { float t = ${R5.toFixed(4)} / d; if (t < t1) { t2 = t1; t1 = t; dark = uPd[i]; } else if (t < t2) t2 = t; } }
        for (int i = 0; i < 20; i++) { float d = dot(n, uH[i]); if (d > 0.0) { float t = ${R6.toFixed(4)} / d; if (t < t1) { t2 = t1; t1 = t; dark = 0.0; } else if (t < t2) t2 = t; } }
        float x = (t2 - t1) / t1, w = fwidth(x) * 1.2;
        float seam = 1.0 - smoothstep(0.006 - w, 0.006 + w, x);
        vec3 col = mix(vec3(0.97, 0.975, 0.98), vec3(0.075, 0.085, 0.095), dark);
        col = mix(col, vec3(0.42, 0.45, 0.47), seam * (1.0 - dark) * 0.9);
        diffuseColor.rgb = col;
      }`);
  };
  return m;
}

// Poses: hand and foot positions, face, and how the whole body leans
const POSE = {
  wave: { hands: [[-1.35, -0.62, 0.35], [1.5, 1.05, 0.35]], feet: [[-0.42, -1.62, 0.2], [0.42, -1.62, 0.2]], eyes: 'open', look: [0.1, 0.05], brows: [0.08, -0.08], mouth: 'smile', tilt: -0.06, lift: 0, wave: 1 },
  golazo: { hands: [[-1.3, 1.25, 0.3], [1.3, 1.25, 0.3]], feet: [[-0.5, -1.5, -0.15], [0.42, -1.65, 0.3]], eyes: 'happy', look: [0, 0], brows: [0.12, -0.12], mouth: 'grin', tilt: 0, lift: 0.35 },
  save: { hands: [[1.25, 1.2, 0.5], [1.65, 0.45, 0.55]], feet: [[-0.55, -1.5, 0.1], [-0.05, -1.7, 0.25]], eyes: 'open', look: [0.35, 0.2], brows: [-0.28, 0.28], mouth: 'o', tilt: -0.42, lift: 0.25 },
  sad: { hands: [[-0.95, -0.95, 0.5], [0.95, -0.95, 0.5]], feet: [[-0.3, -1.62, 0.25], [0.3, -1.62, 0.25]], eyes: 'open', look: [0, -0.35], brows: [0.38, -0.38], mouth: 'frown', tilt: 0.05, lift: 0, tear: 1 },
  thumbs: { hands: [[-1.3, -0.6, 0.35], [1.05, 0.25, 0.85]], feet: [[-0.42, -1.62, 0.2], [0.42, -1.62, 0.2]], eyes: 'wink', look: [0.1, 0], brows: [0.05, -0.05], mouth: 'smile', tilt: 0.04, lift: 0, thumb: 1 },
  gg: { hands: [[-0.2, -0.78, 1.02], [0.22, -0.72, 1.02]], feet: [[-0.42, -1.62, 0.2], [0.42, -1.62, 0.2]], eyes: 'happy', look: [0, 0], brows: [0.08, -0.08], mouth: 'smile', tilt: 0, lift: 0 },
  sleep: { hands: [[-1.08, -0.75, 0.45], [1.08, -0.75, 0.45]], feet: [[-0.42, -0.92, 1.2], [0.42, -0.92, 1.2]], eyes: 'closed', look: [0, 0], brows: [0, 0], mouth: 'o', tilt: 0.1, lift: 0, sit: 1, zzz: 1 },
  trophy: { hands: [[-0.48, 1.3, 0.35], [0.48, 1.3, 0.35]], feet: [[-0.5, -1.5, -0.1], [0.45, -1.62, 0.25]], eyes: 'happy', look: [0, 0], brows: [0.12, -0.12], mouth: 'grin', tilt: 0, lift: 0.3, cup: 1 },
  nooo: { hands: [[-0.72, 0.95, 0.42], [0.72, 0.95, 0.42]], feet: [[-0.42, -1.62, 0.2], [0.42, -1.62, 0.2]], eyes: 'wide', look: [0, 0], brows: [0.4, -0.4], mouth: 'shout', tilt: 0, lift: 0 },
  laugh: { hands: [[-0.62, -0.82, 0.82], [0.62, -0.82, 0.82]], feet: [[-0.42, -1.62, 0.2], [0.42, -1.62, 0.2]], eyes: 'happy', look: [0, 0], brows: [0.12, -0.12], mouth: 'grin', tilt: -0.1, lift: 0, joy: 1 },
  love: { hands: [[-0.2, -0.82, 1.0], [0.2, -0.82, 1.0]], feet: [[-0.42, -1.62, 0.2], [0.42, -1.62, 0.2]], eyes: 'heart', look: [0, 0], brows: [0.15, -0.15], mouth: 'smile', tilt: 0.05, lift: 0, heart: 1 },
  fire: { hands: [[-1.55, 0.55, 0.3], [1.45, 0.75, 0.3]], feet: [[-0.42, -1.62, 0.15], [0.55, -1.2, 0.95]], eyes: 'open', look: [0, 0.1], brows: [-0.32, 0.32], mouth: 'grin', tilt: -0.05, lift: 0, flame: 1 },
  rematch: { hands: [[-1.3, -0.6, 0.35], [0.75, -0.05, 1.3]], feet: [[-0.42, -1.62, 0.2], [0.42, -1.62, 0.2]], eyes: 'open', look: [-0.45, 0], brows: [-0.32, 0.08], mouth: 'smirk', tilt: 0.06, lift: 0, point: 1 },
  think: { hands: [[-1.3, -0.6, 0.35], [0.62, -0.78, 0.95]], feet: [[-0.42, -1.62, 0.2], [0.42, -1.62, 0.2]], eyes: 'open', look: [0.3, 0.4], brows: [0.3, -0.02], mouth: 'flat', tilt: 0.08, lift: 0 },
};

export function buildGolo(THREE, o = {}) {
  const q = o.lite === 2 ? n => Math.max(4, Math.round(n * 0.5)) : n => n;   // lite 2: for a Golo far away, round parts with half the detail
  const P = POSE[o.pose] || POSE.wave, root = new THREE.Group(), body = new THREE.Group(), FY = o.faceY ?? 0.08;   // FY: height of the eyes on the ball
  const M = (color, rough = 0.45, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: rough, metalness: 0, ...extra });
  const mats = { limb: M(0xeef1ee, 0.5), glove: M(0x2fbf71, 0.42), cuff: M(0xffd23f, 0.4), boot: M(0xffd23f, 0.32), sole: M(0x1b1f22, 0.6), ink: M(0x16181a, 0.25), white: M(0xffffff, 0.15), mouth: M(0x7a1c25, 0.5), tongue: M(0xff6b81, 0.5), cheek: M(0xff8fa3, 0.7, { transparent: true, opacity: 0.55 }), tear: M(0x6fc3ff, 0.1, { transparent: true, opacity: 0.85 }), heart: M(0xff3d5f, 0.3), gold: new THREE.MeshStandardMaterial({ color: 0xf2c230, roughness: 0.25, metalness: 0.85 }), flame: M(0xff7a1a, 0.5, { emissive: 0xff5a00, emissiveIntensity: 0.35 }), flameIn: M(0xffd23f, 0.5, { emissive: 0xffb000, emissiveIntensity: 0.4 }), confR: M(0xff6b5f, 0.5), confB: M(0x4c8fe8, 0.5) };
  const heartGeo = k => { const h = new THREE.Shape(); h.moveTo(0, -0.9); h.bezierCurveTo(-0.9, -0.3, -1.1, 0.5, -0.5, 0.75); h.bezierCurveTo(-0.2, 0.88, 0, 0.6, 0, 0.42); h.bezierCurveTo(0, 0.6, 0.2, 0.88, 0.5, 0.75); h.bezierCurveTo(1.1, 0.5, 0.9, -0.3, 0, -0.9);
    const g = new THREE.ExtrudeGeometry(h, { depth: 0.25, bevelEnabled: true, bevelThickness: 0.12, bevelSize: 0.1, bevelSegments: 4, curveSegments: 20 }); g.center(); g.scale(k, k, k); return g; };
  const zGeo = k => { const w = 1, t = 0.28, h = 1, z = new THREE.Shape(); [[0, 0], [w, 0], [w, -t], [t * 1.2, -h + t], [w, -h + t], [w, -h], [0, -h], [0, -h + t], [w - t * 1.2, -t], [0, -t]].forEach(([x, y], i) => (i ? z.lineTo(x, y) : z.moveTo(x, y)));
    const g = new THREE.ExtrudeGeometry(z, { depth: 0.2, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.04, bevelSegments: 2 }); g.center(); g.scale(k, k, k); return g; };
  const flameGeo = k => { const f = new THREE.Shape(); f.moveTo(0, 0); f.bezierCurveTo(-0.55, 0.05, -0.65, 0.55, -0.35, 0.95); f.bezierCurveTo(-0.3, 0.7, -0.15, 0.65, -0.12, 0.8); f.bezierCurveTo(-0.15, 1.2, 0.05, 1.45, 0.1, 1.7); f.bezierCurveTo(0.2, 1.35, 0.45, 1.2, 0.38, 0.85); f.bezierCurveTo(0.5, 0.95, 0.55, 1.05, 0.55, 1.15); f.bezierCurveTo(0.75, 0.75, 0.6, 0.1, 0, 0);
    const g = new THREE.ExtrudeGeometry(f, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.05, bevelSegments: 3, curveSegments: 16 }); g.translate(-0.05, 0, -0.06); g.scale(k, k, k); return g; };
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const surf = (x, y, out = 0) => { const z = Math.sqrt(Math.max(0, 1 - x * x - y * y)); return V(x, y, z).multiplyScalar(1 + out); };
  const onBall = (obj, x, y, out = 0) => { obj.position.copy(surf(x, y, out)); obj.lookAt(obj.position.clone().multiplyScalar(2)); body.add(obj); return obj; };

  // the ball
  const ball = new THREE.Mesh(new THREE.SphereGeometry(1, o.lite ? q(48) : 96, o.lite ? q(32) : 64), ballMaterial(THREE, o.clean ?? 2));   // lite: fewer triangles, for live 3D on phones
  body.add(ball);

  // a flat shape laid onto the ball's surface (mouth, cheeks)
  const conform = (shape, cx, cy, mat, out = 0.004) => {
    const g = new THREE.ShapeGeometry(shape, q(24)), p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const v = surf(cx + p.getX(i), cy + p.getY(i), out); p.setXYZ(i, v.x, v.y, v.z); }
    g.computeVertexNormals(); const m = new THREE.Mesh(g, mat); body.add(m); return m;
  };

  // eyes
  for (const s of [-1, 1]) {
    const ex = s * 0.29, ey = FY;
    const closed = P.eyes === 'happy' || P.eyes === 'closed' || (P.eyes === 'wink' && s === 1);
    if (closed) {
      const arc = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.032, q(10), q(28), Math.PI), mats.ink);
      onBall(arc, ex, ey - 0.03, 0.01);
      if (P.eyes === 'closed') { arc.rotateZ(Math.PI); arc.position.copy(surf(ex, ey + 0.02, 0.01)); }
    } else if (P.eyes === 'heart') {
      const h = new THREE.Mesh(heartGeo(0.17), mats.heart); onBall(h, ex, ey, 0.01);
    } else {
      const eye = new THREE.Group(); onBall(eye, ex, ey, -0.02);
      const w = new THREE.Mesh(new THREE.SphereGeometry(0.19, q(32), q(20)), mats.white); w.scale.set(1, 1.28, 0.5); eye.add(w);
      const pu = new THREE.Mesh(new THREE.SphereGeometry(P.eyes === 'wide' ? 0.065 : 0.1, q(24), q(16)), mats.ink); pu.scale.set(1, 1.15, 0.5); pu.position.set(P.look[0] * 0.07, P.look[1] * 0.09 - 0.01, 0.075); eye.add(pu);
      const hi = new THREE.Mesh(new THREE.SphereGeometry(0.032, q(12), q(8)), mats.white); hi.position.set(P.look[0] * 0.07 + 0.035, P.look[1] * 0.09 + 0.045, 0.12); eye.add(hi);
    }
    // eyebrow
    const br = new THREE.Mesh(new THREE.CapsuleGeometry(0.026, 0.15, q(4), q(10)), mats.ink);
    br.rotation.z = Math.PI / 2;
    const bg = new THREE.Group(); bg.add(br); onBall(bg, ex, FY + 0.29 + (P.eyes === 'happy' ? 0.02 : 0), 0.01);
    bg.rotateZ(s === -1 ? P.brows[0] : P.brows[1]);   // positive left / negative right: inner ends up (worried); the other way: determined
  }
  // cheeks
  for (const s of [-1, 1]) { const sh = new THREE.Shape(); sh.absellipse(0, 0, 0.085, 0.06, 0, Math.PI * 2); conform(sh, s * 0.47, FY - 0.25, mats.cheek, 0.003); }
  // mouth
  const my = FY - 0.45;
  if (P.mouth === 'smile' || P.mouth === 'grin') {
    const w = P.mouth === 'grin' ? 0.25 : 0.19, h = P.mouth === 'grin' ? 0.22 : 0.16;
    const sh = new THREE.Shape(); sh.moveTo(-w, 0); sh.absellipse(0, 0, w, h, Math.PI, Math.PI * 2, false); sh.lineTo(-w, 0);
    conform(sh, 0, my + 0.05, mats.mouth, 0.004);
    const tg = new THREE.Shape(); tg.absellipse(0, 0, w * 0.55, h * 0.35, 0, Math.PI * 2); conform(tg, 0, my + 0.05 - h * 0.68, mats.tongue, 0.006);
    if (P.mouth === 'grin') { const te = new THREE.Shape(); te.moveTo(-w * 0.85, 0); te.lineTo(w * 0.85, 0); te.lineTo(w * 0.8, -0.05); te.lineTo(-w * 0.8, -0.05); te.lineTo(-w * 0.85, 0); conform(te, 0, my + 0.045, mats.white, 0.007); }
  } else if (P.mouth === 'frown') {
    const sh = new THREE.Shape(); sh.moveTo(-0.15, -0.03); sh.quadraticCurveTo(0, 0.1, 0.15, -0.03); sh.lineTo(0.15, -0.07); sh.quadraticCurveTo(0, 0.05, -0.15, -0.07); sh.lineTo(-0.15, -0.03);
    conform(sh, 0, my, mats.ink, 0.004);
  } else if (P.mouth === 'shout') {
    const sh = new THREE.Shape(); sh.absellipse(0, 0, 0.13, 0.17, 0, Math.PI * 2); conform(sh, 0, my - 0.02, mats.mouth, 0.004);
    const tg = new THREE.Shape(); tg.absellipse(0, 0, 0.08, 0.05, 0, Math.PI * 2); conform(tg, 0, my - 0.13, mats.tongue, 0.006);
  } else if (P.mouth === 'smirk') {
    const sh = new THREE.Shape(); sh.moveTo(-0.17, 0.02); sh.quadraticCurveTo(0.02, -0.1, 0.17, 0.08); sh.lineTo(0.15, 0.02); sh.quadraticCurveTo(0, -0.05, -0.17, -0.02); sh.lineTo(-0.17, 0.02);
    conform(sh, 0.02, my + 0.02, mats.ink, 0.004);
  } else if (P.mouth === 'o') {
    const sh = new THREE.Shape(); sh.absellipse(0, 0, 0.075, 0.1, 0, Math.PI * 2); conform(sh, 0.02, my, mats.mouth, 0.004);
  } else {
    const sh = new THREE.Shape(); sh.moveTo(-0.16, 0.01); sh.quadraticCurveTo(0, -0.02, 0.12, 0.05); sh.lineTo(0.12, 0.01); sh.quadraticCurveTo(0, -0.06, -0.16, -0.03); sh.lineTo(-0.16, 0.01); conform(sh, -0.06, my + 0.02, mats.ink, 0.004);
  }
  if (P.joy) for (const s of [-1, 1]) { const t = new THREE.Mesh(new THREE.SphereGeometry(0.05, q(16), q(12)), mats.tear); t.scale.set(1, 1.5, 0.6); onBall(t, s * 0.47, FY - 0.08, 0.03); }
  if (P.tear) { const t = new THREE.Mesh(new THREE.SphereGeometry(0.05, q(16), q(12)), mats.tear); t.scale.set(1, 1.5, 0.6); onBall(t, -0.35, FY - 0.2, 0.03); }

  // arms with gloves
  const limb = (a, b, bend, mat, r) => {
    const mid = a.clone().lerp(b, 0.5).add(bend);
    const curve = new THREE.CatmullRomCurve3([a, mid, b]);
    body.add(new THREE.Mesh(new THREE.TubeGeometry(curve, o.lite ? 12 : 24, r, o.lite ? 7 : 10), mat));
    return curve.getTangent(1);
  };
  P.hands.forEach(([hx, hy, hz], i) => {
    const s = i === 0 ? -1 : 1, sh = V(s * 0.9, 0.0, 0.3).normalize().multiplyScalar(0.97), hand = V(hx, hy, hz);
    const dir = limb(sh, hand, V(s * 0.12, -0.1, 0.05), mats.limb, 0.062);
    const g = new THREE.Group(); g.position.copy(hand);
    g.quaternion.setFromUnitVectors(V(0, 1, 0), dir.clone().normalize());
    const palm = new THREE.Mesh(new THREE.SphereGeometry(0.2, q(28), q(20)), mats.glove); palm.scale.set(1.0, 1.15, 0.78); palm.position.y = 0.1; g.add(palm);
    const thumb = new THREE.Mesh(new THREE.CapsuleGeometry(0.07, P.thumb && s === 1 ? 0.14 : 0.06, q(6), q(12)), mats.glove);
    if (P.thumb && s === 1) { thumb.position.set(-s * 0.02, 0.3, 0.05); }
    else if (P.point && s === 1) { thumb.position.set(0, 0.32, 0); thumb.scale.set(0.85, 1.5, 0.85); }
    else { thumb.position.set(-s * 0.17, 0.04, 0.07); thumb.rotation.z = s * 0.7; }
    g.add(thumb);
    const cuff = new THREE.Mesh(new THREE.CylinderGeometry(0.15, 0.16, 0.11, q(24)), mats.cuff); cuff.position.y = -0.1; g.add(cuff);
    body.add(g);
  });
  // legs with boots
  P.feet.forEach(([fx, fy, fz], i) => {
    const s = i === 0 ? -1 : 1, hip = V(s * 0.32, -0.9, 0.22), foot = V(fx, fy, fz);
    limb(hip, foot, V(s * 0.04, 0, 0.03), mats.limb, 0.065);
    const b = new THREE.Group(); b.position.copy(foot);
    const boot = new THREE.Mesh(new THREE.SphereGeometry(0.2, q(28), q(20)), mats.boot); boot.scale.set(1, 0.68, 1.45); boot.position.set(0, -0.05, 0.1); b.add(boot);
    const sole = new THREE.Mesh(new THREE.CylinderGeometry(0.19, 0.19, 0.05, q(24)), mats.sole); sole.scale.set(1, 1, 1.5); sole.position.set(0, -0.17, 0.1); b.add(sole);
    const stripe = new THREE.Mesh(new THREE.TorusGeometry(0.15, 0.022, q(8), q(24), Math.PI), mats.sole); stripe.rotation.set(-0.2, 0, 0); stripe.position.set(0, 0.03, 0.02); b.add(stripe);
    body.add(b);
  });

  // props
  if (P.cup) {   // a golden cup held over his head
    const pts = [[0, 0], [0.26, 0], [0.26, 0.04], [0.1, 0.07], [0.06, 0.2], [0.07, 0.3], [0.2, 0.38], [0.3, 0.55], [0.33, 0.78], [0.31, 0.8], [0.27, 0.6], [0.18, 0.45], [0, 0.42]].map(([x, y]) => new THREE.Vector2(x, y));
    const cup = new THREE.Group(); cup.add(new THREE.Mesh(new THREE.LatheGeometry(pts, 40), mats.gold));
    for (const s of [-1, 1]) { const h = new THREE.Mesh(new THREE.TorusGeometry(0.12, 0.03, 10, 24, Math.PI * 1.2), mats.gold); h.position.set(s * 0.32, 0.6, 0); h.rotation.z = s > 0 ? -Math.PI * 0.6 : Math.PI * 1.6; cup.add(h); }
    cup.position.set(0, 1.33, 0.35); cup.scale.setScalar(1.25); body.add(cup);
  }
  if (P.heart) { const h = new THREE.Mesh(heartGeo(0.3), mats.heart); h.position.set(1.05, 1.15, 0.3); h.rotation.z = -0.25; body.add(h); }
  if (P.zzz) [[0.85, 1.05, 0.16], [1.18, 1.38, 0.22], [1.55, 1.75, 0.28]].forEach(([x, y, k]) => { const z = new THREE.Mesh(zGeo(k), mats.ink); z.position.set(x, y, 0.2); z.rotation.z = -0.15; body.add(z); });
  if (P.flame) {   // he is on fire: flames on top of his head
    const f1 = new THREE.Mesh(flameGeo(0.55), mats.flame), f2 = new THREE.Mesh(flameGeo(0.32), mats.flameIn);
    f1.position.set(0.05, 0.78, -0.2); f2.position.set(0.05, 0.8, -0.08); body.add(f1, f2);
  }
  if (o.pose === 'golazo') {   // confetti
    const cols = [mats.cuff, mats.glove, mats.confR, mats.confB]; let seed = 7;
    const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 14; i++) {
      const c = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.14, 0.02), cols[i % 4]), a = rnd() * Math.PI * 2, r = 1.35 + rnd() * 0.6;
      c.position.set(Math.cos(a) * r, 0.5 + Math.abs(Math.sin(a)) * r * 0.8, -0.2 + rnd() * 0.6); c.rotation.set(rnd() * 3, rnd() * 3, rnd() * 3); body.add(c);
    }
  }

  body.rotation.z = P.tilt;
  const lowest = P.sit ? -1.0 : Math.min(...P.feet.map(f => f[1])) - 0.22;
  body.position.y = -lowest + P.lift;
  root.add(body);

  // soft shadow on the ground (left out where he stands on something else, like the crossbar)
  if (o.noShadow) { root.userData = { body, pose: o.pose || 'wave' }; return root; }
  const c = document.createElement('canvas'); c.width = c.height = 128;
  const x = c.getContext('2d'), gr = x.createRadialGradient(64, 64, 4, 64, 64, 62);
  gr.addColorStop(0, 'rgba(0,0,0,0.42)'); gr.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = gr; x.fillRect(0, 0, 128, 128);
  const tex = new THREE.CanvasTexture(c);
  const shadow = new THREE.Mesh(new THREE.PlaneGeometry(2.3, 1.1), new THREE.MeshBasicMaterial({ map: tex, transparent: true, depthWrite: false, opacity: P.lift ? 0.55 : 1 }));
  shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.002; root.add(shadow);
  root.userData = { body, pose: o.pose || 'wave' };
  return root;
}

// One pose as a few meshes instead of thirty: everything of one colour becomes one piece (the pose itself never changes, only the whole Golo moves)
export function mergeGolo(THREE, g) {
  g.updateMatrixWorld(true); const inv = g.matrixWorld.clone().invert(), by = new Map(), out = new THREE.Group(), v = new THREE.Vector3(), M = new THREE.Matrix4(), N = new THREE.Matrix3();
  g.traverse(o => { if (!o.isMesh) return; if (!by.has(o.material)) by.set(o.material, []); by.get(o.material).push(o); });
  for (const [mat, list] of by) {
    if (list.length === 1) { const o = list[0], m = new THREE.Mesh(o.geometry, mat); M.multiplyMatrices(inv, o.matrixWorld).decompose(m.position, m.quaternion, m.scale); out.add(m); continue; }
    const pos = [], nor = [], ix = []; for (const o of list) {
      const G = o.geometry, p = G.attributes.position, n = G.attributes.normal, base = pos.length / 3; M.multiplyMatrices(inv, o.matrixWorld); N.getNormalMatrix(M);
      for (let i = 0; i < p.count; i++) { v.fromBufferAttribute(p, i).applyMatrix4(M); pos.push(v.x, v.y, v.z); v.fromBufferAttribute(n, i).applyMatrix3(N).normalize(); nor.push(v.x, v.y, v.z); }
      if (G.index) for (let i = 0; i < G.index.count; i++) ix.push(base + G.index.getX(i)); else for (let i = 0; i < p.count; i++) ix.push(base + i); G.dispose();
    }
    const G = new THREE.BufferGeometry(); G.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); G.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3)); G.setIndex(ix); out.add(new THREE.Mesh(G, mat));
  }
  out.userData = g.userData; return out;
}
