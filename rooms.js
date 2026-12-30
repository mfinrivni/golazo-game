// Live games with friends in a private room: "Last one standing" (los, 2–8 players) and "Football tic-tac-toe" (ttt, 2 players).
// Also "Auction" (auc, 2–6 players): its rules are in auction.js. "Live penalty duel" (pen, 2 players): penlive.js.
// Three ways in: a private room by invite, a random opponent (open rooms), or the computer. Telegram groups (groupgame.js) use the same rules.
// Rooms live in memory, like Imposter: a server restart closes them. Only coins and the daily reward count are saved.
module.exports = function ({ app, auth, save, wallet, profile, who, bot, GPOOL, ANS, PROMPTS, CLUB_NAMES, GRID_NATS, gridFits, gridAnswers, norm, BLOCK, CODE_ABC, today, PLAYERS, PEND, prem = () => false, played = () => {}, count = () => {} }) {
  const crypto = require('crypto');
  const ROOMS = {}, REWARDED_PER_DAY = 5, PEN_FREE = 5, rnd = n => crypto.randomInt(n);
  const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const G = { los: { min: 2, max: 8 }, ttt: { min: 2, max: 2 }, auc: { min: 2, max: 6 }, pen: { min: 2, max: 2 } };
  const LIVES = 2, TURN = 20000, TURN_FIRST = 27000, PAUSE = 5500, TTT_TURN = 45000, GRACE = 900;

  // ---------- question lists: only lists where EVERY right answer is known, because a wrong "no" costs a life ----------
  const COMPLETE = ['wc-winners', 'ucl-winners', 'ballon-dor', 'wc-hosts', 'euro-winners', 'pl-golden-boot', 'copa-america', 'europa-winners', 'bundesliga-winners',
    'ligue1-2000', 'zlatan-clubs', 'pl-managers', 'afcon-winners', 'asian-cup', 'libertadores', 'olympic-gold'];
  const LISTS = [...PROMPTS.filter(p => COMPLETE.includes(p.id)), ...require('./lists.json').filter(q => !q.loose)];   // loose: a forgotten loan or caretaker is possible, so only for the daily match

  const { country, latin } = ANS, find = ANS.find;   // answers in English, Russian or Uzbek, with typing mistakes: answers.js
  const clean = s => { const x = norm(latin(s)); return BLOCK.some(b => x.includes(b)) || /ху[йяеё]|пизд|[её]бан|бля/i.test(s) ? '***' : s; };

  // ---------- rooms ----------
  const { wake, news } = require('./wait');
  const S = String, bump = r => { r.v++; r.at = Date.now(); r.hook?.(r); cpuTurn(r); wake(r); };
  const stop = r => { clearTimeout(r.timer); r.timer = null; r.deadline = 0; };
  function plan(r, ms, fn, grace = GRACE) { stop(r); r.deadline = Date.now() + ms; r.timer = setTimeout(() => { r.timer = null; fn(); }, ms + grace); }
  const P = (r, id) => r.players.find(p => S(p.id) === S(id));
  const seat = u => ({ seen: Date.now(), id: S(u.id), name: S(u.first_name || 'Player').slice(0, 20), ...who(u.id) });
  function pay(r, coinsOf) {   // up to 5 rewarded games a day for each game
    r.coins = {};
    for (const p of r.players) {
      if (!p.cpu && !p.left) played(p.id);
      const c = p.cpu ? 0 : Math.round(coinsOf(p) / (r.cpu ? 2 : 1)); if (!c) continue;   // half the coins against the computer
      const pr = profile(p.id), d = (pr.roomDay = pr.roomDay?.date === today() ? pr.roomDay : { date: today() });
      if ((d[r.g] || 0) >= REWARDED_PER_DAY) continue;
      d[r.g] = (d[r.g] || 0) + 1; wallet(p.id).coins += c; r.coins[p.id] = c;
    }
    save();
  }
  // Penalty duels with friends: a player can start 5 a day (the one whose room it is counts). No limit when one of the two has Premium
  const dayOf = id => { const pr = profile(id); return (pr.roomDay = pr.roomDay?.date === today() ? pr.roomDay : { date: today() }); };
  const penFree = r => r.g !== 'pen' || r.cpu || r.rnd || r.open || r.players.some(p => prem(p.id)), penOk = r => penFree(r) || (dayOf(r.host).ps || 0) < PEN_FREE;
  const AUC = require('./auction')({ PLAYERS, plan, bump, pay, stop, rnd, shuffle, P });
  // Auction only: a friend who leaves keeps his place, and the computer plays for him (left). away: he only lost the connection, so he gets it back
  const inn = (r, id) => { const p = P(r, id); return p && !p.left ? p : null; };
  function start(r) {
    r.players = r.players.filter(p => !p.left);
    if (r.open) { r.open = false; r.rnd = true; }
    if (!penFree(r)) { const d = dayOf(r.host); d.ps = (d.ps || 0) + 1; save(); }
    r.state = 'play'; r.last = null; r.coins = {}; r.winner = null; r.why = null; r.turns = 0; r.line = null;
    if (r.g === 'los') { for (const p of r.players) { p.lives = LIVES; p.n = 0; p.place = 0; } r.order = shuffle(r.players.map(p => p.id)); r.i = -1; r.qn = 0; question(r); } else r.g === 'auc' ? AUC.start(r) : r.g === 'pen' ? PEN.start(r) : tttStart(r);
  }

  // ---------- Last one standing ----------
  const alive = r => r.order.filter(id => P(r, id)?.lives > 0);
  function question(r) {
    r.seen ||= [];
    const need = Math.max(8, alive(r).length * 2);
    let pool = LISTS.filter(q => !r.seen.includes(q.id) && q.answers.length >= need);
    if (!pool.length) { r.seen = r.seen.slice(-1); pool = LISTS.filter(q => !r.seen.includes(q.id) && q.answers.length >= need); }
    if (r.easy) { const e = pool.filter(q => q.pack !== 'niche'); if (e.length) pool = e; }   // groups: well-known questions first
    r.q = pool[rnd(pool.length)]; r.seen.push(r.q.id); r.used = []; r.qn++; r.state = 'play'; r.last = null; turn(r, r.ms?.first || TURN_FIRST);
  }
  function turn(r, ms = r.ms?.turn || TURN) {
    for (let k = 0; k < r.order.length; k++) { r.i = (r.i + 1) % r.order.length; if (P(r, r.order[r.i])?.lives > 0) break; }
    r.turn = r.order[r.i]; plan(r, ms, () => miss(r, 'time', '')); bump(r);
  }
  const rest = r => r.q.answers.map(a => a[0]).filter(n => !r.used.some(x => x.n === n));
  function miss(r, why, text) {
    const p = P(r, r.turn); if (!p) return; p.lives--; r.turns++;
    r.last = { why, id: p.id, text: clean(text), out: p.lives <= 0, could: rest(r).slice(0, 4) };
    if (p.lives <= 0) p.place = alive(r).length + 1;
    if (alive(r).length <= 1) return losEnd(r);
    r.state = 'pause'; plan(r, r.ms?.pause || PAUSE, () => question(r), 0); bump(r);
  }
  function losEnd(r, left) {
    stop(r); const w = alive(r)[0] || null; r.state = 'end'; r.winner = w; r.why = left ? 'left' : null; r.turn = null; if (w) P(r, w).place = 1;
    const n = r.order.length;
    if (r.turns >= n * 2) pay(r, p => (p.id === w ? 40 + 10 * n : 15));
    bump(r);
  }
  function answer(r, uid, text) {
    if (r.state !== 'play' || r.turn !== uid) return 'turn';
    text = S(text || '').trim().replace(/\s+/g, ' ').slice(0, 40); if (norm(latin(text)).length < 2) return 'short';
    const hits = find(r.q, text), a = hits.find(n => !r.used.some(x => x.n === n));
    if (!hits.length) { if (!ANS.known(text)) return 'spell'; miss(r, 'wrong', text); return; }   // not a name we know: fix the spelling while the clock runs
    if (!a) return 'used';
    r.used.push({ n: a, id: uid }); P(r, uid).n++; r.turns++;
    if (!rest(r).length || r.used.length >= 20) { r.last = { why: 'all', left: rest(r).length }; r.state = 'pause'; plan(r, r.ms?.pause || PAUSE, () => question(r), 0); bump(r); } else turn(r);
  }

  // ---------- Football tic-tac-toe ----------
  const WIN = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  function board() {   // every square has at least 5 possible players
    const clubs = Object.keys(CLUB_NAMES);
    for (let k = 0; k < 5000; k++) {
      const c = shuffle(clubs), rows = c.slice(0, 3).map(v => ({ t: 'club', v })), nn = 1 + rnd(2);
      const cols = shuffle([...shuffle(GRID_NATS).slice(0, nn).map(v => ({ t: 'nat', v })), ...c.slice(3, 6 - nn).map(v => ({ t: 'club', v }))]);
      const n = rows.flatMap(a => cols.map(b => gridAnswers(a, b).length));
      if (n.every(x => x >= 5)) return { rows, cols, n };
    }
    const rows = ['RMA', 'BAR', 'JUV'].map(v => ({ t: 'club', v })), cols = [{ t: 'nat', v: 'FRA' }, { t: 'nat', v: 'BRA' }, { t: 'club', v: 'MIL' }];
    return { rows, cols, n: rows.flatMap(a => cols.map(b => gridAnswers(a, b).length)) };
  }
  function tttStart(r) {
    r.b = board(); r.cells = Array(9).fill(null); r.idle = {};
    r.first = r.first && P(r, r.first) ? r.players.find(p => p.id !== r.first).id : r.players[rnd(2)].id;   // rematch: the other one starts
    r.turn = r.first; tttTurn(r);
  }
  const other = r => r.players.find(p => p.id !== r.turn)?.id;
  function tttTurn(r) { plan(r, TTT_TURN, () => { const id = r.turn; r.idle[id] = (r.idle[id] || 0) + 1; r.last = { why: 'time', id }; if (r.idle[id] >= 3) return tttEnd(r, other(r), 'idle'); r.turn = other(r); r.turns++; tttTurn(r); }); bump(r); }
  function tttEnd(r, w, why) {
    stop(r); r.state = 'end'; r.winner = w; r.why = why; r.turn = null;
    if (r.cells.filter(Boolean).length >= 3) pay(r, p => (!w ? 25 : p.id === w ? 50 : 10));
    bump(r);
  }
  function move(r, uid, i, pid) {
    if (r.state !== 'play' || r.turn !== uid) return 'turn';
    const p = GPOOL.get(pid); if (!Number.isInteger(i) || i < 0 || i > 8 || r.cells[i] || !p) return 'cell';
    const row = r.b.rows[Math.floor(i / 3)], col = r.b.cols[i % 3], fr = gridFits(p, row), fc = gridFits(p, col), nm = p.short || p.name;
    r.idle[uid] = 0; r.turns++;
    if (fr && fc) {
      r.cells[i] = { id: uid, name: nm, nat: p.nat }; r.last = { why: 'ok', id: uid, cell: i, name: nm };
      const line = WIN.find(l => l.every(c => r.cells[c]?.id === uid)); if (line) { r.line = line; return tttEnd(r, uid, 'line'); }
      if (!WIN.some(l => new Set(l.map(c => r.cells[c]?.id).filter(Boolean)).size < 2)) return tttEnd(r, null, 'draw');   // nobody can make a line any more
    } else r.last = { why: 'wrong', id: uid, cell: i, name: nm, miss: fr ? 'col' : fc ? 'row' : 'both' };
    r.turn = other(r); tttTurn(r);
  }

  // ---------- the computer: plays when nobody else is looking for a game ----------
  const CPU = { en: 'Computer', ru: 'Компьютер', uz: 'Kompyuter' }, one = a => a[rnd(a.length)];
  function cpuTurn(r) {
    if (r.g === 'auc') return AUC.cpu(r, () => ROOMS[r.code] === r);
    if (!r.cpu || r.state !== 'play' || r.turn !== 'cpu') return;
    const v = r.v; clearTimeout(r.ct); r.ct = setTimeout(() => { if (r.v === v && ROOMS[r.code] === r) (r.g === 'los' ? cpuLos : cpuTtt)(r); }, 2500 + rnd(4500));
  }
  function cpuLos(r) {
    const left = rest(r), sure = Math.max(50, 94 - r.used.length * 5);
    if (left.length && rnd(100) < sure && !answer(r, 'cpu', left[Math.floor(left.length * (rnd(1000) / 1000) ** 2)])) return;   // the best known ones first
    if (r.state !== 'play' || r.turn !== 'cpu') return;
    const type = q => (ANS.isPeople(q) ? 'person' : q.answers.every(a => country(a[0], 'ru') !== a[0]) ? 'country' : /stadium|cities/.test(q.id) ? 'place' : 'club');   // a believable mistake: a wrong club for a club question
    const wrong = shuffle(LISTS.filter(q => q !== r.q && q.pack !== 'niche' && type(q) === type(r.q)).flatMap(q => q.answers.map(a => a[0]))).find(n => !find(r.q, n).length);
    miss(r, wrong ? 'wrong' : 'time', wrong ? country(wrong, profile(r.host).lang || 'en') : '');
  }
  function cpuTtt(r) {
    const free = r.cells.flatMap((c, i) => (c ? [] : [i])), two = id => WIN.map(l => [l.filter(i => r.cells[i]?.id === id).length, l.filter(i => !r.cells[i])]).filter(([n, e]) => n === 2 && e.length === 1).map(([, e]) => e[0]);
    const win = two('cpu'), block = two(r.host), i = win.length && rnd(10) < 9 ? one(win) : block.length && rnd(10) < 7 ? one(block) : !r.cells[4] && rnd(2) ? 4 : one(free);
    const row = r.b.rows[Math.floor(i / 3)], col = r.b.cols[i % 3];
    const pick = rnd(100) < 76 ? one(gridAnswers(row, col)) : one(gridAnswers(row, row).filter(p => !gridFits(p, col))) || one(gridAnswers(row, col));
    if (move(r, 'cpu', i, pick.id)) { r.turn = other(r); tttTurn(r); }
  }

  // ---------- what one player sees ----------
  const cat = c => ({ t: c.t, v: c.v, name: c.t === 'club' ? CLUB_NAMES[c.v] : c.v });
  const link = (r, uid) => `https://t.me/${bot}?start=rm_${r.code}-${uid}`;   // who sent it: a new friend counts for him
  function view(r, uid) {
    { const p = P(r, uid); if (p) p.got = r.v; }
    const l = profile(uid).lang || 'en', d = n => country(n, l), on = r.state !== 'lobby', nm = p => (p?.cpu && !p.left ? (p.no && l === 'ru' ? 'Комп' : CPU[l] || CPU.en) + (p.no ? ' ' + p.no : '') : p?.name);
    const v = { g: r.g, code: r.code, link: link(r, uid), v: r.v, now: Date.now(), state: r.state, host: r.host === uid, me: uid, min: G[r.g].min, max: G[r.g].max, turn: on ? r.turn : null, deadline: r.deadline, open: !!r.open, rnd: !!r.rnd, cpu: !!r.cpu,
      players: r.players.map(p => ({ id: p.id, name: nm(p), cpu: p.cpu, ph: p.ph, k: p.k, pm: p.pm, host: p.id === r.host, me: p.id === uid, lives: p.lives, n: p.n, place: p.place, left: p.left || undefined })), last: on ? r.last : null };
    if (on && r.g === 'los') {
      Object.assign(v, { lives: LIVES, qn: r.qn, q: r.q['q_' + l] || r.q.q, total: r.q.answers.length, used: r.used.map(x => ({ n: d(x.n), id: x.id })), order: r.order.filter(id => P(r, id)) });
      if (r.last?.could) v.last = { ...r.last, could: r.last.could.map(d) };
    }
    if (on && r.g === 'ttt') Object.assign(v, { rows: r.b.rows.map(cat), cols: r.b.cols.map(cat), n: r.b.n, cells: r.cells, first: r.first, line: r.line });
    if (on && r.g === 'auc') Object.assign(v, AUC.view(r, uid));
    if (on && r.g === 'pen') v.pen = PEN.view(r, uid);
    if (r.g === 'pen' && r.state === 'lobby' && !penOk(r)) v.limit = true;
    if (r.state === 'end') v.result = { winner: r.winner, name: nm(P(r, r.winner)) || null, why: r.why, coins: r.coins?.[uid] || 0 };
    return v;
  }

  // ---------- routes ----------
  const room = (req, res) => {
    const u = auth(req, res); if (!u) return {};
    const r = ROOMS[S(req.body.code || '').toUpperCase()]; if (!r) { res.status(404).json({ error: 'room' }); return {}; }
    let me = P(r, u.id); if (me) me.seen = Date.now();
    if (me?.left) { if (me.away || req.path.endsWith('/join')) { me.left = me.away = me.cpu = false; bump(r); } else me = null; }
    return { uid: S(u.id), u, r, me };
  };
  const PEN = require('./penlive')({ app, room, plan, bump, pay, stop, rnd, P, S, save, profile, D: { ...PEND, begin: r => start(r), may: r => penOk(r), view } });
  function close(r) { stop(r); clearTimeout(r.ct); delete ROOMS[r.code]; wake(r); if (r.g === 'pen') { r.state = 'end'; PEN.wake(r); } }
  function leave(r, uid) {
    const me = inn(r, uid); if (!me) return;
    if (r.g === 'auc' && ['play', 'pause'].includes(r.state)) {
      me.left = me.cpu = true; if (!r.players.some(p => !p.cpu)) return close(r);
      if (r.host === uid) r.host = r.players.find(p => !p.cpu).id; return bump(r);
    }
    if (r.g === 'pen' && r.state === 'play') PEN.end(r, PEN.otherOf(r, uid), 'left');
    const mine = r.turn === uid; r.players = r.players.filter(p => p !== me);
    if (!r.players.some(p => !p.cpu)) return close(r);
    if (r.open && r.players.length < 2) stop(r);   // keep searching
    if (r.host === uid) r.host = (r.players.find(p => !p.cpu) || r.players[0]).id;
    if (['play', 'pause'].includes(r.state)) {
      if (r.g === 'ttt') return tttEnd(r, r.players[0].id, 'left');
      if (alive(r).length <= 1) return losEnd(r, true);
      if (mine && r.state === 'play') return turn(r);
    }
    bump(r);
  }
  function make(u, g) {
    for (const r of Object.values(ROOMS)) if (inn(r, u.id)) leave(r, S(u.id));   // one room at a time
    let code; do code = Array.from({ length: 5 }, () => CODE_ABC[rnd(CODE_ABC.length)]).join(''); while (ROOMS[code]);
    return ROOMS[code] = { g, code, host: S(u.id), players: [seat(u)], state: 'lobby', v: 1, at: Date.now(), deadline: 0 };
  }
  const player = (req, res) => { const u = auth(req, res); if (!u) return {}; const g = req.body.g; if (!Object.hasOwn(G, g)) { res.status(400).json({ error: 'game' }); return {}; } return { u, g }; };
  app.post('/api/room/create', (req, res) => { const { u, g } = player(req, res); if (!u) return; if (g === 'pen' && !prem(u.id) && (dayOf(u.id).ps || 0) >= PEN_FREE) return res.json({ error: 'limit' }); if (req.body.m) count('wgo'); res.json(view(make(u, g), S(u.id))); });   // m: from the message about the game of the week

  // a random opponent: join someone who is searching now, or start searching. Tic-tac-toe starts at once; Last one standing waits a few seconds for up to 4 players
  const OPEN_MAX = { los: 4, ttt: 2, auc: 4, pen: 2 }, seenAt = p => (p.held ? Date.now() : p.seen), fresh = (r, ms = 9000) => r.players.every(p => p.cpu || Date.now() - seenAt(p) < ms);   // held: his phone is waiting for news right now
  const searching = (g, uid) => Object.values(ROOMS).filter(r => r.open && r.g === g && r.state === 'lobby' && r.players.length < OPEN_MAX[g] && !P(r, uid) && fresh(r));
  function joined(r) {
    if (!r.open || r.players.length < 2) return; const full = r.players.length >= OPEN_MAX[r.g];
    if (full || !r.timer) plan(r, full ? 2500 : 9000, () => { if (r.state === 'lobby' && r.players.length >= G[r.g].min) start(r); }, 0);
  }
  app.post('/api/room/random', (req, res) => {
    const { u, g } = player(req, res); if (!u) return; const uid = S(u.id);
    const r = searching(g, uid).sort((a, b) => b.players.length - a.players.length || a.at - b.at)[0];
    if (!r) { const x = make(u, g); x.open = true; return res.json(view(x, uid)); }
    for (const x of Object.values(ROOMS)) if (inn(x, uid)) leave(x, uid);
    r.players.push(seat(u)); joined(r); bump(r); res.json(view(r, uid));
  });
  app.post('/api/room/cpu', (req, res) => {
    const { u, g } = player(req, res); if (!u) return;
    const r = make(u, g); r.cpu = true; if (g === 'pen') r.lvl = Math.max(50, Math.min(85, PEND.ratingOf(S(u.id)) ?? 55)); for (let i = 0; i < (g === 'auc' ? 3 : 1); i++) r.players.push({ id: 'cpu' + (i || ''), no: g === 'auc' ? i + 1 : 0, cpu: true, name: CPU.en, ph: null, k: i + 'c0c0c0c0c' }); start(r); res.json(view(r, S(u.id)));
  });
  const looking = uid => ({ los: searching('los', uid).length, ttt: searching('ttt', uid).length, auc: searching('auc', uid).length, pen: searching('pen', uid).length });
  setInterval(() => {   // strangers who closed the game: free the seat, so nobody waits for them
    for (const r of Object.values(ROOMS)) if (r.open || (r.rnd && r.g !== 'auc' && r.g !== 'pen')) for (const p of [...r.players]) if (!p.cpu && Date.now() - seenAt(p) > (r.open ? 9000 : 30000)) leave(r, p.id);
    for (const r of Object.values(ROOMS)) if (r.g === 'pen' && !r.cpu) {   // two friends in the room and both looking at it: it starts by itself. Gone for 25 seconds during a duel: the other one wins
      if (r.state === 'play') { for (const p of [...r.players]) if (Date.now() - seenAt(p) > 25000 && ROOMS[r.code] && r.state === 'play') leave(r, p.id); }
      else if (r.state === 'lobby' && !r.open && r.players.length === 2 && !r.timer && penOk(r) && fresh(r, 5000)) { plan(r, 2500, () => { if (r.state === 'lobby' && r.players.length === 2 && fresh(r, 7000)) start(r); else { r.deadline = 0; bump(r); } }, 0); bump(r); }
    }
    for (const r of Object.values(ROOMS)) if (r.g === 'auc' && !r.cpu && ['play', 'pause'].includes(r.state)) for (const p of [...r.players]) if (!p.cpu && Date.now() - seenAt(p) > 25000 && ROOMS[r.code]) { p.away = true; leave(r, p.id); }   // lost the connection: the computer plays until he is back
  }, 3000).unref?.();
  app.post('/api/room/join', (req, res) => {   // back: only return to a room this player is already in
    const { u, uid, r, me } = room(req, res); if (!r) return;
    if (!me) {
      if (req.body.back) return res.status(404).json({ error: 'room' });
      if (r.players.length >= G[r.g].max) return res.status(409).json({ error: 'full' });
      if (['play', 'pause'].includes(r.state) || (r.state === 'end' && r.g === 'los')) return res.status(409).json({ error: 'started' });
      for (const x of Object.values(ROOMS)) if (x !== r && inn(x, uid)) leave(x, uid);
      if (r.state === 'end') r.state = 'lobby';
      r.players.push(seat(u)); joined(r); bump(r);
      if (r.g === 'pen' && !fresh({ players: r.players.filter(p => S(p.id) !== uid) }, 15000)) PEND.nudge(r.host, u, r);   // the friend who invited is not looking: tell him
    }
    res.json(view(r, uid));
  });
  app.post('/api/room/state', async (req, res) => {   // w: this phone can wait for news
    const { uid, r, me } = room(req, res); if (!r) return; if (!me) return res.status(403).json({ error: 'notin' });
    let same = Number(req.body.v) === r.v;
    if (same && req.body.w) {
      me.held = (me.held || 0) + 1; await news(r, res); me.held--; me.seen = Date.now(); if (res.destroyed) return;
      if (ROOMS[r.code] !== r || !P(r, uid)) return res.status(404).json({ error: 'room' }); same = Number(req.body.v) === r.v || me.got === r.v;   // got: his own move, he has already seen what it did
    }
    res.json(same ? { same: true, v: r.v, now: Date.now() } : view(r, uid));
  });
  app.post('/api/room/start', (req, res) => {   // the first game, or a new one after full time
    const { uid, r, me } = room(req, res); if (!r) return; if (!me || r.host !== uid) return res.status(403).json({ error: 'host' });
    if (!['lobby', 'end'].includes(r.state)) return res.status(409).json({ error: 'started' });
    if (r.players.length < G[r.g].min) return res.status(400).json({ error: 'players' });
    if (!penOk(r)) return res.json({ error: 'limit' });
    start(r); res.json(view(r, uid));
  });
  app.post('/api/room/act', (req, res) => {
    const { uid, r, me } = room(req, res); if (!r) return; if (!me) return res.status(403).json({ error: 'notin' });
    const error = r.g === 'auc' ? AUC.bid(r, uid, Number(req.body.to)) : r.g === 'los' ? answer(r, uid, req.body.text) : move(r, uid, req.body.cell, S(req.body.pid || ''));
    if (error) return res.status(400).json({ error, ...(r.g === 'auc' ? { view: view(r, uid) } : {}) });
    res.json(view(r, uid));
  });
  app.post('/api/room/lobby', (req, res) => {   // back to the lobby, so more friends can join
    const { uid, r, me } = room(req, res); if (!r) return; if (!me || r.host !== uid || r.state !== 'end') return res.status(400).json({ error: 'host' });
    r.state = 'lobby'; r.last = null; bump(r); res.json(view(r, uid));
  });
  app.post('/api/room/leave', (req, res) => { const { uid, r } = room(req, res); if (!r) return; leave(r, uid); res.json({ ok: true }); });
  app.post('/api/room/names', (req, res) => { const u = auth(req, res); if (!u) return; res.json({ names: [...GPOOL.names(false), ...GPOOL.names(true)] }); });   // for a page opened before the last update
  setInterval(() => { const cut = Date.now() - 30 * 60e3; for (const r of Object.values(ROOMS)) if (r.at < cut) close(r); }, 60e3).unref?.();

  // the bot's answer when a friend opens the invite link
  const INV = { en: { pen: '⚽ You’re invited to a live penalty duel! You shoot, they save, then you swap. Tap to play now.', auc: '🔨 You’re invited to an Auction! Everyone gets 100 million to buy 5 players. Join the room before it starts.', los: '🏆 You’re invited to Last one standing! Join the room before it starts.', ttt: '⭕ You’re invited to Football tic-tac-toe! Join the room to play.', b: 'Join the room', no: 'That room is closed. Start a new one in the game: Games → With friends.', p: '▶ Open the game' },
    ru: { pen: '⚽ Тебя зовут на дуэль пенальти вживую! Один бьёт, другой отбивает, потом меняетесь. Нажми и играй.', auc: '🔨 Тебя зовут на Аукцион! У каждого 100 миллионов на 5 игроков. Заходи в комнату до начала.', los: '🏆 Тебя зовут в игру «Последний герой»! Заходи в комнату до начала.', ttt: '⭕ Тебя зовут в футбольные крестики-нолики! Заходи в комнату.', b: 'Войти в комнату', no: 'Эта комната закрыта. Создай новую в игре: Игры → С друзьями.', p: '▶ Открыть игру' },
    uz: { pen: '⚽ Sizni jonli penalti dueliga chaqirishdi! Biringiz zarba berasiz, ikkinchingiz qaytarasiz, keyin almashasiz. Bosing va o‘ynang.', auc: '🔨 Sizni Auksionga taklif qilishdi! Har kimda 5 futbolchi uchun 100 million bor. Boshlanishidan oldin xonaga kiring.', los: '🏆 Sizni «Oxirgi qahramon» o‘yiniga taklif qilishdi! Boshlanishidan oldin xonaga kiring.', ttt: '⭕ Sizni futbol «X-O» o‘yiniga taklif qilishdi! Xonaga kiring.', b: 'Xonaga kirish', no: 'Bu xona yopilgan. O‘yinda yangisini oching: O‘yinlar → Do‘stlar bilan.', p: '▶ O‘yinni ochish' } };
  const invite = (code, lang) => { const l = INV[lang] || INV.en, r = ROOMS[S(code).toUpperCase()]; return r ? { text: l[r.g], btn: l.b, q: `?room=${r.code}` } : { text: l.no, btn: l.p, q: '' }; };
  // for games in Telegram groups (groupgame.js): the same rules, shown as chat messages. retime: the clock (r.clock) starts when the message has arrived
  const engine = { start, answer, leave, P, alive, rest, stop, clean, seat, retime: (r, v) => { if (r.v === v && r.state === 'play') plan(r, r.used.length ? r.clock.turn : r.clock.first, () => miss(r, 'time', '')); } };
  return { invite, find, LISTS, ROOMS, country, looking, engine, AUC };
};
