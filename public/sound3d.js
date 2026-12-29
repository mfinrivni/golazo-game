// Golazo · the sounds of a match. They were made by our own script (no recordings, nobody else's rights) and lie one after another in one small file, /3d/p/sounds.mp3.
// A sound is only started here, never put together: the picture does not stop for it, not even for the loudest goal.
const FILE = '/3d/p/sounds.mp3', AT = { bed: [0.2801, 8], roar: [8.4801, 5.4], groan: [14.0001, 2.7], ooh: [16.8201, 2], rise: [18.9401, 1.7], chant: [20.7601, 6], whistle: [26.8801, 1.2], kick: [28.2001, 0.75], net: [29.0701, 0.75], post: [29.9401, 1.25], hands: [31.3101, 0.28], catch: [31.7101, 0.34], bounce: [32.1701, 0.22], board: [32.5101, 0.5] };   // seconds after the click at the start of the file, and how long
const LOUD = 0.72;   // all of them together, so that they fit the other sounds of the app
let all = null, coming = null;

async function fetchAll(ac) {
  const get = async url => { const r = await fetch(url); if (!r.ok) throw new Error('sounds ' + r.status); return r.arrayBuffer(); };
  const raw = await get((globalThis.GZ?.b || '') + FILE).catch(() => get(FILE + '?own=1')), b = await new Promise((ok, no) => { const p = ac.decodeAudioData(raw, ok, no); p?.catch?.(no); });
  const d = b.getChannelData(0), n = Math.min(d.length, Math.floor(b.sampleRate * 0.4)); let top = 0, at = 0; for (let i = 0; i < n; i++) { const v = Math.abs(d[i]); if (v > top) { top = v; at = i; } }   // phones start such a file up to 1/20 of a second apart: the click shows where it really begins
  return { b, zero: top > 0.15 ? at / b.sampleRate : 0.1 };
}
const load = ac => { coming ||= fetchAll(ac).then(x => (all = x)).catch(e => { coming = null; throw e; }); return coming; };

// ac(): the page's sound machine (it may only start after a tap), out(): where effects go (its volume is the one from Settings), on(): are effects switched on, other: the simple sounds, if this file cannot be had
export function match({ ac, out, on, other = {} }) {
  let C = null, amb = null, want = false, plain = false, chantT = 0, rising = null; const rnd = (a, b) => a + Math.random() * (b - a);
  const ready = () => { if (!on()) return false; try { C = ac(); return !!C && !!all; } catch { return false; } };
  function play(k, vol, { rate = 1, pan = 0, when = 0, from = 0, a = 0, loop = false } = {}) {
    vol *= LOUD; const s = C.createBufferSource(), g = C.createGain(), t = C.currentTime + when, at = all.zero + AT[k][0]; s.buffer = all.b; s.playbackRate.value = rate; if (a) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); } else g.gain.value = vol;
    s.connect(g); let end = g; if (pan && C.createStereoPanner) { end = C.createStereoPanner(); end.pan.value = Math.max(-0.7, Math.min(0.7, pan)); g.connect(end); } end.connect(out());
    if (loop) { s.loop = true; s.loopStart = at; s.loopEnd = at + AT[k][1]; s.start(t, at + rnd(0, AT[k][1] - 1)); } else s.start(t, at + from, AT[k][1] - from); return { s, g };
  }
  const level = (v, tc) => { if (amb) { amb.g.gain.cancelScheduledValues(C.currentTime); amb.g.gain.setTargetAtTime(v * 0.2 * LOUD, C.currentTime, tc); } };
  const calm = () => { if (!rising) return; const r = rising; rising = null; try { r.g.gain.cancelScheduledValues(C.currentTime); r.g.gain.setTargetAtTime(0.0001, C.currentTime + 0.05, 0.1); r.s.stop(C.currentTime + 0.8); } catch {} };
  const say = (name, fn) => (...x) => { if (plain) return other[name]?.(...x); if (ready()) fn(...x); };
  function fetch1() { if (all || plain || !on()) return; try { load(ac()).then(crowd, () => { plain = true; if (want) other.ambience?.(true); }); } catch { plain = true; } }   // (nothing is started while the sound is off: the music of another app goes on)
  function crowd() { fetch1(); if (amb || !want || !ready()) return; amb = play('bed', 0.2, { loop: true, a: 1.4 }); const sing = () => { chantT = setTimeout(sing, rnd(13e3, 21e3)); if (amb && !rising && ready()) play('chant', 0.24); }; clearTimeout(chantT); chantT = setTimeout(sing, 2600); }
  fetch1();
  return {
    ambience(v) {
      want = v; if (plain) return other.ambience?.(v); if (v) return crowd();
      clearTimeout(chantT); calm(); const x = amb; amb = null; if (x) { x.g.gain.cancelScheduledValues(C.currentTime); x.g.gain.setTargetAtTime(0.0001, C.currentTime, 0.25); x.s.stop(C.currentTime + 1.6); }
    },
    whistle: say('whistle', () => play('whistle', 0.13)),
    runup: say('runup', (sec = 0) => { level(0.45, 0.25); calm(); if (sec > 0.3) { const L = AT.rise[1]; rising = play('rise', 0.4, { when: Math.max(0, sec - L), from: Math.max(0, L - sec), a: 0.15 }); } }),   // the stands hold their breath and the noise climbs until he strikes
    kick: say('kick', (power = 0.7, pan = 0) => { calm(); play('kick', 0.42 + 0.4 * power, { rate: 1.08 - 0.16 * power, pan }); }),
    net: say('net', (v = 15, pan = 0) => play('net', Math.min(0.9, 0.3 + v * 0.028), { rate: rnd(0.94, 1.05), pan })),
    post: say('post', (v = 15, pan = 0) => play('post', Math.min(0.7, 0.16 + v * 0.026), { rate: rnd(0.95, 1.06), pan })),
    save: say('save', (held, pan = 0) => play(held ? 'catch' : 'hands', held ? 0.8 : 0.65, { rate: rnd(0.94, 1.06), pan })),
    bounce: say('bounce', (v, pan = 0) => play('bounce', Math.min(0.5, v * 0.07), { rate: rnd(0.92, 1.1), pan })),
    board: say('board', (v, pan = 0) => play('board', Math.min(0.7, 0.15 + v * 0.04), { rate: rnd(0.93, 1.07), pan })),
    goal: say('goal', (k = 1) => { calm(); play('roar', 0.62 * k + 0.12, { rate: rnd(0.96, 1.05) }); level(1.7, 0.3); setTimeout(() => level(1, 1.5), 4200); }),
    nogoal: say('nogoal', why => { calm(); play(why === 'post' ? 'ooh' : 'groan', why === 'post' ? 0.75 : 0.6, { rate: rnd(0.95, 1.05) }); level(1, 0.8); }),
    lead: () => { const l = !plain && on() ? C?.outputLatency : 0; return l > 0 && l < 0.4 ? Math.min(0.18, l) : 0; },   // so many seconds pass until this phone's speaker plays a sound: the kick is started that much earlier
  };
}
