'use strict';
// Past daily games (Premium): the daily games of the last 30 days, played whenever the player likes. The answers look like those of today's games, so the page draws them with the same code
// (it sends the same question to /api/past/… with the day). Nothing here counts: no coins, no table, no streak, no missions, and the answers of these games change nobody's numbers.
// db.past[uid] = { '2026-12-20': { match, who, career, trivia, wordle, grid } }
module.exports = function ({ app, auth, save, db, store, PREM, profile, today, FIRST, BOT, D }) {
  const { PROMPTS, qOf, match, rateOf, ANS, matchPts, WHO, CAREERS, CAR_LEN, HINT_COST, carPoints, carView, TRIVIA, TRIVIA_LEN, TRIVIA_MS, triviaQ, wordleOf, wordleScore, WORDLE_TRIES,
    makeGrid, gridFits, gridAnswers, gridHint, GRID_GUESSES, GRID_HINTS, GPOOL, CLUB_NAMES } = D;
  const KEEP = 30, S = String, iso = ms => new Date(ms).toISOString().slice(0, 10), sum = a => a.reduce((x, y) => x + y, 0);
  db.past ||= {};
  const days = () => { const out = []; for (let i = 1; i <= KEEP; i++) { const d = iso(Date.parse(today()) - i * 864e5); if (d < FIRST) break; out.push(d); } return out; };
  const seeded = str => { let s = [...str].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7); return () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32; };
  const mix = (list, r) => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  // ---------- which day, and who may play ----------
  function at(req, res, g, make) {
    const u = auth(req, res); if (!u) return {}; const d = S(req.body.day || ''); if (!PREM.on(u.id)) { res.json({ error: 'prem' }); return {}; }
    if (!days().includes(d)) { res.status(400).json({ error: 'day' }); return {}; }
    const mine = (db.past[u.id] ||= {}); for (const k of Object.keys(mine)) if (k < days().at(-1)) delete mine[k];
    const day = mine[d] || (mine[d] = {}); if (!day[g] && make) day[g] = make(d);
    return { u, d, me: day[g], day, l: profile(u.id).lang || 'en' };
  }
  const STATE = {
    match: m => [Object.keys(m.answered).length >= 7 ? 2 : 1, m.total], who: m => [m.i >= 3 ? 2 : 1, sum(m.r)], career: s => [s.idx >= CAR_LEN ? 2 : 1, s.total],
    trivia: s => [s.i >= TRIVIA_LEN ? 2 : 1, s.right], wordle: m => [m.done ? 2 : 1, m.won ? m.g.length : 0], grid: m => [m.done ? 2 : 1, m.cells.filter(Boolean).length],
  };
  app.post('/api/past', (req, res) => {   // the list of days. g: how far he is with each game (1 started, 2 finished) · was: what he got on that day itself
    const u = auth(req, res); if (!u) return; const mine = db.past[u.id] || {};
    res.json({ on: PREM.on(u.id), days: days().map(d => {
      const g = {}, x = store.peek('scores', d, S(u.id)), was = {}; for (const [k, f] of Object.entries(STATE)) if (mine[d]?.[k]) g[k] = f(mine[d][k]);
      if (x) for (const [k, n] of [['match', matchPts(x)], ['who', x.g?.who], ['wordle', x.g?.wordle], ['grid', x.g?.grid]]) if (n) was[k] = n;
      return { d, g, was };
    }) });
  });

  // ---------- the daily match ----------
  const promptsOf = d => { const got = db.dailySet?.[d]?.map(id => PROMPTS.find(p => p.id === id)).filter(Boolean); if (got?.length === 7) return got.map(p => p.id);
    return mix(PROMPTS.filter(p => !S(p.id).startsWith('ai-') && p.pack !== 'niche'), seeded('match' + d)).slice(0, 7).map(p => p.id); };
  const newMatch = d => ({ ids: promptsOf(d), answered: {}, asked: {}, given: {}, total: 0 }), prompt = (me, id) => (me.ids.includes(id) ? PROMPTS.find(p => p.id === id) : null);
  app.post('/api/past/daily', (req, res) => { const { d, me } = at(req, res, 'match', newMatch); if (!me) return; save(); res.json({ date: d, prompts: me.ids.map(id => ({ id })), answered: Object.keys(me.answered), total: me.total, day: 0, bot: BOT }); });
  app.post('/api/past/daily/ask', (req, res) => {
    const { me, l } = at(req, res, 'match', newMatch); if (!me) return; const p = prompt(me, req.body.id); if (!p) return res.status(400).json({ error: 'unknown prompt' });
    if (me.answered[p.id]) return res.status(409).json({ error: 'already answered' }); me.asked[p.id] ||= Date.now(); save();
    res.json({ id: p.id, q: qOf(p, l), left: Math.max(0, Math.ceil((25000 - (Date.now() - me.asked[p.id])) / 1000)) });
  });
  app.post('/api/past/answer', (req, res) => {
    const { me, l } = at(req, res, 'match', newMatch); if (!me) return; const p = prompt(me, req.body.id); if (!p) return res.status(400).json({ error: 'unknown prompt' });
    if (me.answered[p.id]) return res.status(409).json({ error: 'already answered', total: me.total }); if (!me.asked[p.id]) return res.status(400).json({ error: 'ask first' });
    const ago = Date.now() - me.asked[p.id], late = ago > 32000, typed = late ? '' : S(req.body.answer || '').trim(), ans = typed ? match(p, typed) : null, left = Math.ceil((25000 - ago) / 1000);
    if (typed && !ans && left >= 3 && !ANS.known(typed) && ((me.sp ||= {})[p.id] || 0) < 2) { me.sp[p.id] = (me.sp[p.id] || 0) + 1; save(); return res.json({ retry: true, left }); }
    const r = ans ? { ...rateOf(p, ans, db.counts[p.id] || {}), answer: ANS.country(ans, l) } : { points: 0, label: late ? 'Too slow' : typed ? 'Miss' : 'Skipped', answer: null };
    me.answered[p.id] = 1; me.given[p.id] = { a: ans || typed.slice(0, 40), p: r.points }; me.total += r.points; save(); res.json({ ...r, total: me.total });
  });
  app.post('/api/past/daily/review', (req, res) => {
    const { me, l } = at(req, res, 'match', newMatch); if (!me) return; const nm = a => ANS.country(a, l);
    res.json({ list: me.ids.map(id => prompt(me, id)).filter(p => p && me.answered[p.id]).map(p => {
      const c = db.counts[p.id] || {}, g = me.given[p.id], by = p.answers.map(a => [a[0], rateOf(p, a[0], c).points]).sort((x, y) => y[1] - x[1]);
      return { q: qOf(p, l), a: g?.a ? (g.p ? nm(g.a) : g.a) : '', pts: g?.p || 0, rare: by.slice(0, 3).map(x => nm(x[0])), easy: by.slice(3).slice(-2).map(x => nm(x[0])).reverse() };
    }) });
  });

  // ---------- Who am I? ----------
  const PTS = [100, 80, 60, 40, 20, 10], newWho = () => ({ i: 0, k: 1, r: [] });
  function whoView(d, m, extra) {
    const set = WHO.setOf(d), done = m.i >= 3, v = { n: 3, i: m.i, res: m.r, total: sum(m.r), done, pts: PTS, ...extra };
    if (done) { v.answers = set.map((x, i) => ({ name: x.n, nat: x.c, pts: m.r[i] || 0 })); v.friends = []; v.coins = 0; } else { v.clues = WHO.clues(set[m.i]).slice(0, m.k); v.k = m.k; v.now = PTS[m.k - 1]; }
    return v;
  }
  const whoAt = (req, res) => { const a = at(req, res, 'who', newWho); if (!a.me) return {}; if (a.me.i >= 3 || Number(req.body.i) !== a.me.i) { res.json(whoView(a.d, a.me)); return {}; } return { ...a, x: WHO.setOf(a.d)[a.me.i] }; };
  const whoEnd = (m, x, pts) => { m.r.push(pts); m.i++; m.k = 1; save(); return { was: { name: x.n, nat: x.c, pts } }; };
  app.post('/api/past/who', (req, res) => { const { d, me } = at(req, res, 'who', newWho); if (!me) return; save(); res.json(whoView(d, me)); });
  app.post('/api/past/who/next', (req, res) => { const { d, me, x } = whoAt(req, res); if (!me) return; if (me.k < PTS.length) { me.k++; save(); return res.json(whoView(d, me)); } const e = whoEnd(me, x, 0); res.json(whoView(d, me, e)); });
  app.post('/api/past/who/guess', (req, res) => {
    const { d, me, x } = whoAt(req, res); if (!me) return; const text = S(req.body.text || '').trim().slice(0, 40); if (text.length < 2) return res.json({ error: 'short' });
    if (ANS.find({ answers: [WHO.answers(x)], people: true }, text).length) { const e = whoEnd(me, x, PTS[me.k - 1]); return res.json(whoView(d, me, { right: true, ...e })); }
    if (!ANS.known(text)) return res.json({ error: 'spell' }); if (me.k < PTS.length) { me.k++; save(); return res.json(whoView(d, me, { wrong: true })); }
    const e = whoEnd(me, x, 0); res.json(whoView(d, me, { wrong: true, ...e }));
  });

  // ---------- Career path: three players for each day ----------
  const newCar = d => { const r = seeded('career' + d); return { list: mix(CAREERS, r).slice(0, CAR_LEN).sort((a, b) => a.level - b.level).map(c => c.id), idx: 0, revealed: 2, wrong: 0, total: 0, results: [], hints: {}, names: [] }; };
  const carAt = (req, res) => { const a = at(req, res, 'career', newCar); if (!a.me) return {}; const p = CAREERS.find(c => c.id === a.me.list[a.me.idx]); if (!p) { res.status(400).json({ error: 'no game' }); return {}; } return { s: a.me, p }; };
  function carNext(s, pts, p) {
    s.total += pts; s.results.push(pts > 0); s.names.push({ name: p.names[0], ok: pts > 0, pts }); s.idx++; s.revealed = 2; s.wrong = 0; s.hints = {}; s.choices = null; save();
    const show = { answer: p.names[0], nat: p.nat || null, pos: p.pos || null, clubs: p.clubs, results: s.results };
    return s.idx >= s.list.length ? { done: true, left: 0, total: s.total, coins: 0, ...show } : { done: false, ...show, next: carView(s) };
  }
  app.post('/api/past/career/start', (req, res) => {
    const { day, me: s } = at(req, res, 'career', newCar); if (!s) return;
    if (s.idx >= s.list.length) return res.json({ locked: true, last: { total: s.total, coins: 0, names: s.names } });
    if (!s.list.every(id => CAREERS.some(c => c.id === id))) { delete day.career; save(); return res.status(400).json({ error: 'no game' }); }
    save(); res.json({ ...carView(s), results: s.results, done: s.names, left: 0 });
  });
  app.post('/api/past/career/reveal', (req, res) => { const { s, p } = carAt(req, res); if (!s) return; if (s.revealed < p.clubs.length) s.revealed++; save(); res.json(carView(s)); });
  app.post('/api/past/career/hint', (req, res) => { const { s, p } = carAt(req, res); if (!s) return; const k = req.body.kind; if (!HINT_COST[k] || (k === 'nat' && !p.nat) || (k === 'pos' && !p.pos)) return res.status(400).json({ error: 'hint' }); s.hints[k] = true; const v = carView(s); save(); res.json(v); });
  app.post('/api/past/career/guess', (req, res) => {
    const { s, p } = carAt(req, res); if (!s) return; const typed = S(req.body.answer || '').slice(0, 40);
    if (typed && match({ answers: [p.names], people: true }, typed)) { const earned = carPoints(s, p); return res.json({ correct: true, earned, ...carNext(s, earned, p) }); }
    s.wrong++; if (s.wrong >= 3 || s.hints.choices) return res.json({ correct: false, failed: true, earned: 0, ...carNext(s, 0, p) });
    save(); res.json({ correct: false, triesLeft: 3 - s.wrong, view: carView(s) });
  });
  app.post('/api/past/career/skip', (req, res) => { const { s, p } = carAt(req, res); if (!s) return; res.json({ correct: false, skipped: true, earned: 0, ...carNext(s, 0, p) }); });

  // ---------- Trivia: seven questions for each day ----------
  function newTrivia(d) {
    const kinds = {}, all = mix(TRIVIA.map((_, i) => i), seeded('trivia' + d)), qs = all.filter(i => { const k = TRIVIA[i].k; return !k || (kinds[k] = (kinds[k] || 0) + 1) <= 2; }).slice(0, TRIVIA_LEN);
    return { qs, i: 0, right: 0, streak: 0, best: 0, fifty: true, skip: true, res: [] };
  }
  const trivAt = (req, res) => { const a = at(req, res, 'trivia', newTrivia); if (!a.me) return {}; if (a.me.i >= a.me.qs.length || !a.me.at) { res.status(400).json({ error: 'nogame' }); return {}; } return a; };
  const trivFin = s => ({ right: s.right, res: s.res, best: s.best, stars: s.right >= 7 ? 3 : s.right >= 5 ? 2 : s.right >= 3 ? 1 : 0, left: 0 });
  const trivNext = (s, extra) => { s.i++; const out = { ...extra, right: s.right, res: s.res, streak: s.streak }; const r = s.i < s.qs.length ? { ...out, next: triviaQ(s) } : { ...out, ...trivFin(s), done: true }; save(); return r; };
  app.post('/api/past/trivia/start', (req, res) => {
    const { me: s, l } = at(req, res, 'trivia', newTrivia); if (!s) return; s.lang = l; if (s.i >= s.qs.length) return res.json({ locked: true, last: trivFin(s) });
    const back = q => ({ ...q, res: s.res, streak: s.streak, left: 0 }); if (!s.at) { const q = triviaQ(s); save(); return res.json(back(q)); }
    if (Date.now() - s.at < TRIVIA_MS - 1500) return res.json(back(triviaQ(s, true)));
    s.streak = 0; s.res.push(0); const r = trivNext(s, {}); res.json(r.done ? { locked: true, last: trivFin(s) } : back(r.next));   // he left in the middle and the time of that question ran out
  });
  app.post('/api/past/trivia/answer', (req, res) => {
    const { me: s } = trivAt(req, res); if (!s) return; const correct = s.order.indexOf(TRIVIA[s.qs[s.i]].a), late = Date.now() - s.at > TRIVIA_MS + 7000, ok = !late && parseInt(req.body.pick) === correct;
    if (ok) { s.right++; s.streak++; s.best = Math.max(s.best, s.streak); } else s.streak = 0; s.res.push(ok ? 1 : 0); res.json(trivNext(s, { ok, correct, late }));
  });
  app.post('/api/past/trivia/skip', (req, res) => { const { me: s } = trivAt(req, res); if (!s) return; if (!s.skip) return res.status(400).json({ error: 'used' }); s.skip = false; s.res.push(null); res.json(trivNext(s, { skipped: true, correct: s.order.indexOf(TRIVIA[s.qs[s.i]].a) })); });
  app.post('/api/past/trivia/fifty', (req, res) => { const { me: s } = trivAt(req, res); if (!s) return; if (!s.fifty) return res.status(400).json({ error: 'used' }); s.fifty = false; const c = s.order.indexOf(TRIVIA[s.qs[s.i]].a); save(); res.json({ hide: [0, 1, 2, 3].filter(k => k !== c).sort(() => Math.random() - 0.5).slice(0, 2) }); });

  // ---------- Wordle ----------
  const newWordle = () => ({ g: [], done: false, won: false });
  function wordleView(d, me) {
    const x = wordleOf(d), v = { no: x.no, len: x.w.length, tries: WORDLE_TRIES, guesses: me.g.map(w => ({ w, r: wordleScore(w, x.w) })), done: me.done, won: me.won, earned: 0, streak: 0 }, c = x.p;
    if (me.g.length >= 3 || me.done) v.hint = { nat: c.nat, pos: c.pos };
    if (me.done) v.card = { pid: c.id, name: c.name, short: c.short, pos: c.pos, nat: c.nat, cap: c.cap, rating: c.cap, rar: D.rarityOf(c.cap), legend: !!c.legend }, v.answer = x.w; return v;
  }
  app.post('/api/past/wordle', (req, res) => { const { d, me } = at(req, res, 'wordle', newWordle); if (!me) return; save(); res.json(wordleView(d, me)); });
  app.post('/api/past/wordle/guess', (req, res) => {
    const { d, me } = at(req, res, 'wordle', newWordle); if (!me) return; const x = wordleOf(d), w = D.deaccent(req.body.w || '').toUpperCase().replace(/[^A-Z]/g, '');
    if (me.done) return res.status(409).json({ error: 'done' }); if (w.length !== x.w.length) return res.status(400).json({ error: 'len' });
    me.g.push(w); if (w === x.w || me.g.length >= WORDLE_TRIES) { me.done = true; me.won = w === x.w; } save(); res.json(wordleView(d, me));
  });

  // ---------- Football Grid (its squares are kept with the game: the players in the pool change now and then) ----------
  const newGrid = d => { const g = db.gridDef?.[d] || makeGrid(d); return { g: { rows: g.rows, cols: g.cols }, left: GRID_GUESSES, cells: Array(9).fill(null) }; };
  const cat = c => ({ t: c.t, v: c.v, name: c.t === 'club' ? CLUB_NAMES[c.v] : c.v }), rowOf = (me, i) => [me.g.rows[Math.floor(i / 3)], me.g.cols[i % 3]];
  function gridView(d, me) {
    const cells = me.cells.map((pid, i) => {
      const [r, c] = rowOf(me, i), out = { n: gridAnswers(r, c).length }, p = pid && GPOOL.get(pid), h = me.hints?.[i] && GPOOL.get(me.hints[i]);
      if (pid) Object.assign(out, { pid, name: p?.name || '✓', short: p?.short, nat: p?.nat }); else if (me.done) out.examples = gridAnswers(r, c).sort((a, b) => b.cap - a.cap).slice(0, 2).map(q => q.short || q.name); else if (h) out.hint = gridHint(h);
      return out;
    });
    return { no: D.gridNo(d), rows: me.g.rows.map(cat), cols: me.g.cols.map(cat), cells, left: me.left, total: GRID_GUESSES, hints: GRID_HINTS - Object.keys(me.hints || {}).length, done: !!me.done, earned: 0, coins: 0, bonus: 0 };
  }
  app.post('/api/past/grid', (req, res) => { const { d, me } = at(req, res, 'grid', newGrid); if (!me) return; save(); res.json(gridView(d, me)); });
  app.post('/api/past/grid/guess', (req, res) => {
    const { d, me } = at(req, res, 'grid', newGrid); if (!me) return; const i = parseInt(req.body.cell), p = GPOOL.get(req.body.pid); if (me.done || me.left <= 0) return res.status(409).json({ error: 'done' });
    if (!(i >= 0 && i < 9) || me.cells[i] || !p) return res.status(400).json({ error: 'cell' }); me.left--;
    const [r, c] = rowOf(me, i), fr = gridFits(p, r), fc = gridFits(p, c), ok = fr && fc; if (ok) me.cells[i] = p.id; if (me.cells.every(Boolean) || me.left <= 0) me.done = true; save();
    res.json({ ok, got: 0, miss: ok ? null : { row: !fr, col: !fc }, ...gridView(d, me) });
  });
  app.post('/api/past/grid/hint', (req, res) => {
    const { d, me } = at(req, res, 'grid', newGrid); if (!me) return; const i = parseInt(req.body.cell); if (me.done) return res.status(409).json({ error: 'done' }); if (!(i >= 0 && i < 9) || me.cells[i]) return res.status(400).json({ error: 'cell' });
    me.hints ||= {}; if (!me.hints[i]) {
      if (Object.keys(me.hints).length >= GRID_HINTS) return res.status(409).json({ error: 'nohints' }); const taken = new Set([...me.cells.filter(Boolean), ...Object.values(me.hints)]), pool = gridAnswers(...rowOf(me, i)).sort((a, b) => b.cap - a.cap);
      const p = pool.find(x => !taken.has(x.id)) || pool[0]; if (!p) return res.status(400).json({ error: 'cell' }); me.hints[i] = p.id; save();
    }
    res.json(gridView(d, me));
  });
};
