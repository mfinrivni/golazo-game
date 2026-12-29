// Golazo · "My player": a live 3D preview of your own player while you choose his look.
import * as THREE from '/vendor/three/three.module.min.js';
import { loadPlayers, makePlayer, releasePlayers, warmPlayers, rigOf, breath, FESTS } from './player3d.js';
import { makeMoves } from './moves3d.js';

// host: the box to draw in. who: { look, kit, name, num, role }. Returns { set, view, cheer, picture, stop }.
export async function startLook(host, who, { onProgress, reduced = false } = {}) {
  const canvas = document.createElement('canvas'); let renderer;
  try { renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true }); } catch { throw new Error('webgl'); }
  Object.assign(canvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', display: 'block', touchAction: 'pan-y' });
  window.GZFPS?.(renderer, 'My player'); renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2)); renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.1; renderer.outputColorSpace = THREE.SRGBColorSpace; renderer.shadowMap.enabled = true; renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  const scene = new THREE.Scene(), cam = new THREE.PerspectiveCamera(26, 1, .1, 30);
  scene.add(new THREE.HemisphereLight(0xe6efff, 0x3a5a45, 1.5));
  const key = new THREE.DirectionalLight(0xfff4e2, 2.5); key.position.set(-1.8, 3.4, 3.6); key.castShadow = true; Object.assign(key.shadow.camera, { left: -1.4, right: 1.4, top: 2.4, bottom: -.6, near: .5, far: 9 }); key.shadow.mapSize.set(1024, 1024); key.shadow.bias = -.0006; key.shadow.normalBias = .012; scene.add(key);
  const rim = new THREE.DirectionalLight(0xbfe0ff, 1.7); rim.position.set(2.6, 2.6, -3); scene.add(rim);
  const floor = new THREE.Mesh(new THREE.CircleGeometry(.95, 48), new THREE.MeshStandardMaterial({ color: 0x2c8a4b, roughness: .95 })); floor.rotation.x = -Math.PI / 2; floor.receiveShadow = true; scene.add(floor);
  const ring = new THREE.Mesh(new THREE.RingGeometry(.86, .9, 64), new THREE.MeshBasicMaterial({ color: 0xf4f7f2, transparent: true, opacity: .75 })); ring.rotation.x = -Math.PI / 2; ring.position.y = .003; scene.add(ring);
  await breath(); await loadPlayers(onProgress); await breath(); await warmPlayers(renderer); host.prepend(canvas);
  let P = null, cur = null, role = '', view = 'body', dead = false, raf = 0, yaw = -.3, want = -.3, drag = null, t = 0, still = false;   // still: he looks straight ahead while you choose a face
  const turn = new THREE.Group(); scene.add(turn);
  let MOVES = null, fest = 0;   // fest: a Premium celebration is on, the camera stands a little further away
  const play = (name, once) => { fest = typeof name === 'string' ? 0 : 1; const a = P.mixer.clipAction(typeof name === 'string' ? P.clips[name] : name); a.reset(); a.setLoop(once ? THREE.LoopOnce : THREE.LoopRepeat, Infinity); a.clampWhenFinished = !!once; if (cur && cur !== a) a.crossFadeFrom(cur, .25, false); a.play(); cur = a; };
  function set(w) {
    who = { ...who, ...w };
    if (P && role === who.role) P.dress(who.look, who.kit, { name: who.name, num: who.num });
    else { P?.dispose(); role = who.role; P = makePlayer(who.look, who.kit, { role, name: who.name, num: who.num }); turn.add(P.root); cur = null; still = false; play(role === 'gk' ? 'gk_idle' : 'idle'); P.mixer.addEventListener('finished', () => { if (!dead) play(role === 'gk' ? 'gk_idle' : 'idle'); }); }
  }
  set({}); await breath(); try { await renderer.compileAsync(scene, cam); } catch {} await breath();   // the shaders are built while the loading bar still moves
  const V = (x, y, z) => new THREE.Vector3(x, y, z), at = V(0, .95, 0), pos = V(0, 1.15, 5);
  // where the camera stands: the whole player, his head, or his boots
  const goal = () => { const h = P.root.scale.y, a = cam.aspect, d = Math.max(1, .74 / a) * (fest ? 1.22 : 1); return view === 'head' ? { p: V(0, 1.69 * h + .02, 1.42 * Math.max(1, 1 / a)), l: V(0, 1.665 * h, 0) } : view === 'feet' ? { p: V(0, .75, 2.2 * Math.max(1, 1 / a)), l: V(0, .3, 0) } : { p: V(0, 1.25, 4.9 * d * Math.max(1, h)), l: V(0, .97 * h + .07, 0) }; };
  const size = () => { const w = host.clientWidth, h = host.clientHeight; if (!w || !h) return; renderer.setSize(w, h, false); cam.aspect = w / h; cam.updateProjectionMatrix(); };
  const ro = new ResizeObserver(size); ro.observe(host); size(); { const g = goal(); pos.copy(g.p); at.copy(g.l); }
  function step(dt) {
    t += dt; if (view === 'head' && !still) { P.mixer.stopAllAction(); const a = P.mixer.clipAction(P.clips.idle); a.reset().play(); P.mixer.setTime(.34 + Math.sin(t * 1.3) * .05); cur = a; still = true; } else if (view === 'head' && still) P.mixer.setTime(.34 + Math.sin(t * 1.3) * .05); else { if (still) { still = false; play(role === 'gk' ? 'gk_idle' : 'idle'); } P.mixer.update(dt); } const g = goal(), k = reduced ? 1 : 1 - Math.exp(-dt * 6); pos.lerp(g.p, k); at.lerp(g.l, k); cam.position.copy(pos); cam.lookAt(at);
    yaw += (want - yaw) * (reduced ? 1 : 1 - Math.exp(-dt * 12)); turn.rotation.y = yaw;
    if (view === 'head') { P.root.updateMatrixWorld(true); const hp = P.bones.Head.getWorldPosition(V(0, 0, 0)); turn.position.x -= hp.x * Math.min(1, dt * 6); turn.position.z += -hp.z * Math.min(1, dt * 6); } else turn.position.multiplyScalar(1 - Math.min(1, dt * 6));
  }
  let last = performance.now();
  const loop = now => { if (dead) return; const dt = Math.max(0, Math.min(.05, (now - last) / 1000)); last = now; step(dt); renderer.render(scene, cam); raf = requestAnimationFrame(loop); }; raf = requestAnimationFrame(loop);
  canvas.addEventListener('pointerdown', e => { drag = { x: e.clientX, y0: want, moved: 0 }; try { canvas.setPointerCapture(e.pointerId); } catch {} });
  canvas.addEventListener('pointermove', e => { if (!drag) return; const d = e.clientX - drag.x; drag.moved = Math.max(drag.moved, Math.abs(d)); want = drag.y0 + d * .012; });
  const cheer = () => { if (still) return; const f = FESTS[who.look?.e]; if (f) MOVES ||= makeMoves(rigOf()); play(f ? MOVES.fest(f, true) : role === 'gk' ? 'catch_high' : 'celebrate', true); };
  canvas.addEventListener('pointerup', () => { if (drag && drag.moved < 6) cheer(); drag = null; }); canvas.addEventListener('pointercancel', () => (drag = null));
  return {
    set, cheer, view(v) { view = v; if (v !== 'head' && v !== 'feet') return; want = Math.round(want / (Math.PI * 2)) * Math.PI * 2 - .3; }, spin(v) { want = v; },
    picture(px = 160) {   // a small portrait for the button on "My team"
      const pr = renderer.getPixelRatio(), v0 = view, y0 = yaw, tp = turn.position.clone(), c = cam.clone(); P.mixer.stopAllAction(); P.mixer.clipAction(P.clips.idle).reset().play(); P.mixer.setTime(.34); cur = null;
      renderer.setPixelRatio(1); renderer.setSize(px, px, false); turn.rotation.y = -.35; turn.position.set(0, 0, 0); turn.updateMatrixWorld(true); const hp = P.bones.Head.getWorldPosition(V(0, 0, 0)); c.aspect = 1; c.position.set(hp.x, hp.y + .03, hp.z + 1.6); c.lookAt(hp.x, hp.y + .03, hp.z); c.updateProjectionMatrix(); floor.visible = ring.visible = false; renderer.render(scene, c);
      let u = ''; try { u = canvas.toDataURL('image/webp', .85); } catch {} floor.visible = ring.visible = true; view = v0; yaw = y0; turn.position.copy(tp); renderer.setPixelRatio(pr); size(); renderer.render(scene, cam); return u;
    },
    frame(dt = .033, n = 1) { cancelAnimationFrame(raf); for (let i = 0; i < n; i++) step(dt); renderer.render(scene, cam); }, scene, cam, get player() { return P; },
    stop() { if (dead) return; dead = true; cancelAnimationFrame(raf); ro.disconnect(); P.dispose(); floor.geometry.dispose(); ring.geometry.dispose(); releasePlayers(); renderer.dispose(); renderer.forceContextLoss(); canvas.remove(); },
  };
}
