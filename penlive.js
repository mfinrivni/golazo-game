// Live penalty duel (pen), a room game for 2: both are on the pitch at the same time. One shoots, the other saves that very shot, then they swap.
// Five each, then sudden death (one each) up to ten. It stops as soon as one side cannot be caught, like a real shoot-out.
// rooms.js owns the rooms, clocks and pay; this file owns the kicks. The phones do not guess: every kick is decided here and both show the same one.
// Both see the kick at the same moment: when the keeper's phone has the shot, the server names the time of the strike (k.at), and both phones run up to it.
//   k = { by, to, st: 'aim' → 'shot' → 'done', x, y, pw, cu, ms, res: 'goal' | 'saved' | 'miss' | 'post', dive: { x, y, rt } | null }
module.exports = function ({ app, room, plan, bump, pay, stop, rnd, P, S, save, profile, D }) {
  const EACH = 5, MAX = 10, AIM = 15000, SHOW = 6500, GRACE = 3500, PICKUP = 13000, HOLD = 8000, LEAD = 1800, clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const STYLES = ['normal', 'placed', 'curl', 'outside', 'power', 'chip', 'knuckle'], PRIZE = { win: 60, draw: 30, loss: 15 };
  const goals = (r, id) => r.ks.filter(k => k.by === id && k.res === 'goal').length, taken = (r, id) => r.ks.filter(k => k.by === id && k.st === 'done').length;
  const cur = r => r.ks[r.ks.length - 1], otherOf = (r, id) => r.players.find(p => p.id !== id)?.id;

  // phones wait on an open request, so a kick reaches the other player at once instead of at the next poll
  function wake(r) { const w = r.wait || []; r.wait = []; for (const f of w) f(); }
  const waitFor = (r, ms) => new Promise(ok => { let t; const f = () => { clearTimeout(t); ok(); }; t = setTimeout(() => { r.wait = (r.wait || []).filter(x => x !== f); ok(); }, ms); (r.wait ||= []).push(f); });

  function start(r) {
    r.gid = (r.gid || 0) + 1; r.ks = []; r.idle = {}; r.again = {}; r.turn = null;
    r.first = r.first && P(r, r.first) ? otherOf(r, r.first) : r.players[rnd(2)].id;   // rematch: the other one shoots first
    next(r, 9000);   // the 3D stadium has to load
  }
  function next(r, extra = SHOW) {
    const n = r.ks.length, by = n % 2 ? otherOf(r, r.first) : r.first; r.ks.push({ by, to: otherOf(r, by), st: 'aim', until: Date.now() + extra + AIM });
    plan(r, extra + AIM, () => { idle(r, by) || shoot(r, 0.5, 0.82, 0.5, 0); }, GRACE);   // no kick in time: a weak one down the middle
    bump(r); wake(r); cpu(r);
  }
  function idle(r, id) { if (P(r, id)?.cpu) return false; r.idle[id] = (r.idle[id] || 0) + 1; if (r.idle[id] < 2) return false; end(r, otherOf(r, id), 'idle'); return true; }   // twice in a row nobody was there
  function shoot(r, x, y, pw, cu, style) {
    const k = cur(r), att = D.ratingOf(k.by) ?? (P(r, k.by).cpu ? r.lvl : 45), kr = P(r, k.to).cpu ? r.lvl : D.keeperOf(k.to).r;
    const o = D.shotXY(att, 55, x, y, { power: pw, dive: [-9, -9] });   // no keeper yet: only misses and posts are decided now
    const corner = clamp(Math.abs(o.bx - 0.5) * 2, 0, 1);
    Object.assign(k, { st: 'shot', x: o.bx, y: o.by, pw, cu, style: STYLES.includes(style) ? style : Math.abs(cu) >= 0.3 ? 'curl' : pw >= 0.86 ? 'power' : 'placed', res: null, out: o.result === 'goal' ? null : o.result, ms: Math.round(clamp(820 - (att - kr) * 6 - corner * 110 - (pw - 0.74) * 260, 450, 900)) });
    if (P(r, k.to).cpu) return cpuSave(r, k, kr);
    plan(r, r.ks.length === 1 ? PICKUP * 2 : PICKUP, () => { if (!idle(r, k.to)) done(r, null); }, 0); bump(r); wake(r);   // the keeper's phone never answered: nobody dives
  }
  function dive(r, uid, b) {
    const k = cur(r), x = clamp(+b.x || 0.5, 0, 1), y = clamp(+b.y || 0.5, 0, 1), rt = Number.isFinite(b.rt) ? clamp(Math.round(b.rt), 0, 9999) : 9999;
    r.idle[uid] = 0; done(r, rt > 5000 ? null : { x, y, rt }, clamp(0.15 + (D.keeperOf(uid).r - 60) * 0.0035, 0.13, 0.26) * 1.15);
  }
  function done(r, dv, reach = 0) {
    const k = cur(r); k.dive = dv; k.st = 'done';
    k.res = k.out || (dv && dv.rt <= k.ms + 80 && Math.hypot((dv.x - k.x) * 0.91, dv.y - k.y) <= reach ? 'saved' : 'goal');
    if (k.res === 'saved' && !P(r, k.to).cpu) D.track(k.to, 'gk_save');
    const [a, b] = r.players.map(p => p.id), ga = goals(r, a), gb = goals(r, b), ta = taken(r, a), tb = taken(r, b), la = Math.max(0, EACH - ta), lb = Math.max(0, EACH - tb);
    const over = ta < EACH || tb < EACH ? ga > gb + lb || gb > ga + la : ta === tb && (ga !== gb || ta >= MAX);
    k.last = over; if (over) return end(r, ga > gb ? a : gb > ga ? b : null, 'played');
    next(r);
  }
  function end(r, w, why) {
    if (r.state === 'end') return;
    stop(r); clearTimeout(r.ct); r.state = 'end'; r.winner = w; r.why = why; r.turn = null;
    const k = cur(r); if (k && k.st !== 'done') r.ks.pop();
    if (r.ks.length >= 4) {
      pay(r, p => (p.id === w ? PRIZE.win : w ? (why === 'played' ? PRIZE.loss : 0) : PRIZE.draw));
      if (!r.cpu) for (const p of r.players) {
        const o = r.players.find(q => q !== p), out = !w ? 'draw' : w === p.id ? 'win' : 'loss', rec = (profile(p.id).duel ||= { w: 0, d: 0, l: 0 }); rec[out[0]]++;
        if (out === 'win') D.track(p.id, 'duel_win'); if (r.coins[p.id]) D.albumGift(p.id);
        D.lastResult(p.id, 'duel', { faces: true, gm: goals(r, p.id), go: goals(r, o.id), pens: null, win: out === 'win' ? true : out === 'loss' ? false : null, me: { name: p.name, seed: D.seedOf(p.id) }, opp: { name: o.name, seed: D.seedOf(o.id) } });
      }
      save();
    }
    bump(r); wake(r);
  }
  // ---------- the computer ----------
  function cpu(r) {
    const k = cur(r); if (!P(r, k.by).cpu) return; clearTimeout(r.ct);
    r.ct = setTimeout(() => { if (r.state !== 'play' || cur(r) !== k || k.st !== 'aim') return; const sd = rnd(2) ? 1 : -1; shoot(r, 0.5 + sd * (0.1 + rnd(320) / 1000), rnd(2) ? 0.55 + rnd(38) / 100 : 0.15 + rnd(35) / 100, 0.66 + rnd(22) / 100, (rnd(100) - 50) / 80); }, (r.ks.length === 1 ? 4500 : SHOW - 1500) + 1400 + rnd(2200));
  }
  function cpuSave(r, k, kr) {   // he guesses the right side about two times in three, and is not always close enough
    const right = rnd(100) < 52, off = () => (rnd(200) - 100) / 1000 * 2.1, x = clamp((right ? k.x : 1 - k.x) + off(), 0.05, 0.95), y = clamp(k.y + off() * 1.3, 0.1, 0.95);
    done(r, { x, y, rt: Math.round(k.ms * (0.15 + rnd(35) / 100)) }, clamp(0.15 + (kr - 60) * 0.0035, 0.13, 0.26) * 1.15);
  }

  // ---------- what the phones see ----------
  const opp = (r, uid) => { const o = r.players.find(p => p.id !== uid); if (!o) return null; return o.cpu ? { id: 'cpu', cpu: true, color: 1 } : D.lookOf(o.id); };
  const view = (r, uid) => ({ gid: r.gid, first: r.first, opp: opp(r, uid), until: cur(r)?.until || 0, past: (r.ks || []).filter(k => k.st === 'done').map(k => k.res), again: r.state === 'end' ? { me: !!r.again?.[uid], opp: !!r.again?.[otherOf(r, uid)] } : undefined });
  const shotView = (r, k, n) => ({ ok: 1, n, x: k.x, y: k.y, pw: k.pw, cu: k.cu, ms: k.ms, out: k.out || null, at: k.at || 0, ...(k.st === 'done' ? { late: true, res: k.res, last: !!k.last } : {}), style: k.style });
  const resView = (r, k, n) => ({ ok: 1, n, res: k.res, x: k.x, y: k.y, pw: k.pw, cu: k.cu, ms: k.ms, dive: k.dive, at: k.at || 0, last: !!k.last });

  // want: 'shot' (the keeper waits for the kick) or 'res' (the shooter waits for what the keeper did). n: which kick, g: which game
  app.post('/api/pl/wait', async (req, res) => {
    const { uid, r, me } = room(req, res); if (!r) return; if (!me || r.g !== 'pen') return res.status(403).json({ error: 'notin' });
    const n = Number(req.body.n), g = Number(req.body.g), shot = req.body.want === 'shot'; if (!Number.isInteger(n) || n < 0 || n >= MAX * 2) return res.status(400).json({ error: 'n' });
    let gone = false; res.on('close', () => { gone = true; }); const till = Date.now() + HOLD;
    for (;;) {
      if (gone) return; if (r.gid !== g) return res.json({ over: true });
      const k = r.ks[n]; if (k && k.by !== uid && k.to !== uid) return res.json({ over: true });
      if (k && shot && k.st === 'shot' && !k.at) { k.at = Date.now() + LEAD; wake(r); }
      if (k && shot && k.st === 'shot' && k.out) done(r, { x: rnd(100) / 100, y: 0.5, rt: 90 });   // wide or onto the post anyway: nothing to wait for
      if (k && (k.st === 'done' || (shot && k.st === 'shot'))) return res.json(shot ? shotView(r, k, n) : resView(r, k, n));
      if (k && !shot && k.at && req.body.sync && !req.body.at) return res.json({ again: true, at: k.at });   // the shooter learns the time at once, the answer follows
      if (r.state === 'end') return res.json({ over: true, why: r.why });
      const left = till - Date.now(); if (left <= 0) return res.json({ again: true });
      await waitFor(r, left); me.seen = Date.now();
    }
  });
  app.post('/api/pl/time', (req, res) => res.json({ now: Date.now() }));   // so that a phone knows how far its clock is from this one
  app.post('/api/pl/kick', (req, res) => {
    const { uid, r, me } = room(req, res); if (!r) return; if (!me || r.g !== 'pen') return res.status(403).json({ error: 'notin' });
    const k = r.ks?.[r.ks.length - 1], { x, y, power, curl } = req.body;
    if (r.state !== 'play' || k.by !== uid || k.st !== 'aim' || Number(req.body.n) !== r.ks.length - 1 || Number(req.body.g) !== r.gid) return res.status(400).json({ error: 'turn' });
    if (!D.aimOk(x, y)) return res.status(400).json({ error: 'aim' });
    r.idle[uid] = 0; const pw = Number.isFinite(power) ? clamp(power, 0, 1) : 0.75, cu = Number.isFinite(curl) ? clamp(curl, -1, 1) : 0;
    shoot(r, x, y, pw, cu, req.body.style); res.json({ ok: 1, x: k.x, y: k.y, ms: k.ms, out: k.out || null });
  });
  app.post('/api/pl/dive', (req, res) => {
    const { uid, r, me } = room(req, res); if (!r) return; if (!me || r.g !== 'pen') return res.status(403).json({ error: 'notin' });
    const n = Number(req.body.n), k = r.ks?.[n]; if (!k || k.to !== uid || Number(req.body.g) !== r.gid) return res.status(400).json({ error: 'turn' });
    if (k.st === 'shot' && r.state === 'play') dive(r, uid, req.body);
    if (k.st !== 'done') return res.status(400).json({ error: 'turn' });
    res.json(resView(r, k, n));
  });
  app.post('/api/pl/call', (req, res) => {   // ask a friend to come: the bot writes to him at once
    const { u, uid, r, me } = room(req, res); if (!r) return; if (!me || r.g !== 'pen' || r.state !== 'lobby') return res.status(403).json({ error: 'notin' });
    const to = S(req.body.to || ''); if (to === uid || !D.areFriends(uid, to)) return res.status(400).json({ error: 'friend' });
    if ((r.called ||= {})[to]) return res.json({ st: r.called[to] });
    res.json({ st: (r.called[to] = D.call(u, to, r)) });
  });
  app.post('/api/pl/again', (req, res) => {   // both want a rematch: it starts by itself
    const { uid, r, me } = room(req, res); if (!r) return; if (!me || r.g !== 'pen') return res.status(403).json({ error: 'notin' });
    if (r.state === 'end' && !D.may(r)) return res.json({ error: 'limit' });
    if (r.state === 'end') { r.again[uid] = true; const o = r.players.find(p => p.id !== uid); if (o && (o.cpu || r.again[o.id])) D.begin(r); else bump(r); }
    res.json(D.view(r, uid));
  });
  return { start, end, view, wake, otherOf };
};
