// Golazo · the sounds of a match. Real recordings, all CC0 (free for any use, also commercial), cut and joined into one small file, /3d/p/match.mp3:
// ball kicked and ball rebounds by Joseph Sardin (bigsoundbank.com 1044, 1045); goal and two "oehh" in Cambuur Stadium by Sandermotions (freesound.org 494352, 494362, 494361);
// reaction to a goal by D.jones (freesound.org 528799); soft hits by Kenney (kenney.nl). The whistle, the net and the post are made by our own script.
// A sound is only started here, never put together: the picture does not stop for it, not even for the loudest goal.
const FILE = '/3d/p/match.mp3', AT = { kick: [0.2001, 0.65], kick2: [0.9701, 0.65], kick3: [1.7401, 0.63], bounce: [2.4901, 0.24], bounce2: [2.8501, 0.24], board: [3.2101, 0.707], hands: [4.0373, 0.446], catch: [4.6037, 0.39], roar: [5.1141, 5.6], groan: [10.8341, 2.7], ooh: [13.6541, 1.89], rise: [15.6641, 1.8], bed: [17.6641, 11], whistle: [28.8641, 1.2], net: [30.1841, 0.75], post: [31.0541, 1.25] };   // seconds after the click at the start of the file, and how long
const LOUD = 0.72;   // all of them together, so that they fit the other sounds of the app
let all = null, coming = null;

async function fetchAll(ac) {
  const get = async url => { const r = await fetch(url); if (!r.ok) throw new Error('sounds ' + r.status); return r.arrayBuffer(); };
  const raw = await get((globalThis.GZ?.b || '') + FILE).catch(() => get(FILE + '?own=1')), b = await new Promise((ok, no) => { const p = ac.decodeAudioData(raw, ok, no); p?.catch?.(no); });
  const d = b.getChannelData(0), n = Math.min(d.length, Math.floor(b.sampleRate * 0.24)); let top = 0, at = 0; for (let i = 0; i < n; i++) { const v = Math.abs(d[i]); if (v > top) { top = v; at = i; } }   // phones start such a file up to 1/20 of a second apart: the click shows where it really begins
  return { b, zero: top > 0.15 ? at / b.sampleRate : 0.1 };
}
const load = ac => { coming ||= fetchAll(ac).then(x => (all = x)).catch(e => { coming = null; throw e; }); return coming; };

// ac(): the page's sound machine (it may only start after a tap), out(): where effects go (its volume is the one from Settings), on(): are effects switched on, other: the simple sounds, if this file cannot be had
export function match({ ac, out, on, other = {} }) {
  let C = null, amb = null, want = false, plain = false, moodT = 0, calmAt = 0, rising = null; const rnd = (a, b) => a + Math.random() * (b - a);
  const ready = () => { if (!on()) return false; try { C = ac(); return !!C && !!all; } catch { return false; } };
  function play(k, vol, { rate = 1, pan = 0, when = 0, from = 0, a = 0, loop = false } = {}) {
    vol *= LOUD; const s = C.createBufferSource(), g = C.createGain(), t = C.currentTime + when, at = all.zero + AT[k][0]; s.buffer = all.b; s.playbackRate.value = rate; if (a) { g.gain.setValueAtTime(0.0001, t); g.gain.linearRampToValueAtTime(vol, t + a); } else g.gain.value = vol;
    s.connect(g); let end = g; if (pan && C.createStereoPanner) { end = C.createStereoPanner(); end.pan.value = Math.max(-0.7, Math.min(0.7, pan)); g.connect(end); } end.connect(out());
    if (loop) { s.loop = true; s.loopStart = at; s.loopEnd = at + AT[k][1]; s.start(t, at + rnd(0, AT[k][1] - 1)); } else s.start(t, at + from, AT[k][1] - from); return { s, g };
  }
  const level = (v, tc) => { if (amb) { amb.g.gain.cancelScheduledValues(C.currentTime); amb.g.gain.setTargetAtTime(v * 0.2 * LOUD, C.currentTime, tc); } };
  const calm = () => { if (!rising) return; const r = rising; rising = null; try { r.g.gain.cancelScheduledValues(C.currentTime); r.g.gain.setTargetAtTime(0.0001, C.currentTime + 0.05, 0.1); r.s.stop(C.currentTime + 0.8); } catch {} };
  const say = (name, fn) => (...x) => { if (plain) return other[name]?.(...x); if (!ready()) return false; fn(...x); return true; }, one = (...l) => l[Math.floor(Math.random() * l.length)];
  function fetch1() { if (all || plain || !on()) return; try { load(ac()).then(crowd, () => { plain = true; if (want) other.ambience?.(true); }); } catch { plain = true; } }   // (nothing is started while the sound is off: the music of another app goes on)
  function crowd() { fetch1(); if (amb || !want || !ready()) return; amb = play('bed', 0.2, { loop: true, a: 1.4 }); const stir = () => { moodT = setTimeout(stir, rnd(6e3, 12e3)); if (amb && !rising && ready() && Date.now() > calmAt) { level(rnd(1.2, 1.6), 0.9); setTimeout(() => { if (!rising && Date.now() > calmAt) level(1, 1.4); }, 2200); } }; clearTimeout(moodT); moodT = setTimeout(stir, 5000); }   // (the stands are never equally loud for long)
  fetch1();
  return {
    ambience(v) {
      want = v; if (plain) return other.ambience?.(v); if (v) return crowd();
      clearTimeout(moodT); calm(); const x = amb; amb = null; if (x) { x.g.gain.cancelScheduledValues(C.currentTime); x.g.gain.setTargetAtTime(0.0001, C.currentTime, 0.25); x.s.stop(C.currentTime + 1.6); }
    },
    whistle: say('whistle', () => play('whistle', 0.13)),
    runup: say('runup', (sec = 0) => { level(0.45, 0.25); calm(); if (sec > 0.3) { const L = AT.rise[1]; rising = play('rise', 0.4, { when: Math.max(0, sec - L), from: Math.max(0, L - sec), a: 0.15 }); } }),   // the stands hold their breath and the noise climbs until he strikes
    kick: say('kick', (power = 0.7, pan = 0) => { calm(); play(power > 0.68 ? one('kick', 'kick2') : 'kick3', 0.62 + 0.58 * power, { rate: rnd(0.95, 1.05), pan }); }),
    net: say('net', (v = 15, pan = 0) => play('net', Math.min(0.9, 0.3 + v * 0.028), { rate: rnd(0.94, 1.05), pan })),
    post: say('post', (v = 15, pan = 0) => play('post', Math.min(0.7, 0.16 + v * 0.026), { rate: rnd(0.95, 1.06), pan })),
    save: say('save', (held, pan = 0) => play(held ? 'catch' : 'hands', held ? 0.6 : 0.85, { rate: rnd(0.94, 1.06), pan })),
    bounce: say('bounce', (v, pan = 0) => play(one('bounce', 'bounce2'), Math.min(0.6, v * 0.085), { rate: rnd(0.92, 1.08), pan })),
    touch: say('touch', (k = 1) => play(one('kick3', 'kick2'), 0.66 * k, { rate: rnd(1.12, 1.26) })),   // juggling: a light touch with the boot
    board: say('board', (v, pan = 0) => play('board', Math.min(0.7, 0.15 + v * 0.04), { rate: rnd(0.93, 1.07), pan })),
    goal: say('goal', (k = 1) => { calm(); play('roar', 0.62 * k + 0.12, { rate: rnd(0.97, 1.04) }); calmAt = Date.now() + 6e3; level(1.8, 0.3); setTimeout(() => level(1, 1.5), 4200); }),
    nogoal: say('nogoal', why => { calm(); play(why === 'post' || why === 'miss' ? 'ooh' : 'groan', 0.75, { rate: rnd(0.95, 1.05) }); level(1, 0.8); calmAt = Date.now() + 3e3; }),
    lead: () => { const l = !plain && on() ? C?.outputLatency : 0; return l > 0 && l < 0.4 ? Math.min(0.18, l) : 0; },   // so many seconds pass until this phone's speaker plays a sound: the kick is started that much earlier
  };
}
