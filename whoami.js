// Who am I? Three players a day, the same for everyone. Six clues for each, from hard to easy: the earlier you know him, the more points.
// Players and facts: whoami.json (n name, y born, p position, c country, a an early club, b another club, h an honour). Fix a wrong fact there and restart.
module.exports = function ({ app, auth, save, db, profile, wallet, who, today, track, addDaily, touchStreak, ended, ANS, NAMES, BOT, LIST }) {
  const PTS = [100, 80, 60, 40, 20, 10], PER_DAY = 3, S = String;
  const plain = s => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[øØ]/g, 'o').replace(/ı/g, 'i');
  const FIRST = { 'Son Heung-min': 'Son', 'Kim Min-jae': 'Kim', 'Park Ji-sung': 'Park', 'Ronaldo Nazário': 'Ronaldo', 'Luis Suárez': 'Suarez', 'Roberto Carlos': 'Roberto', 'Vinícius Júnior': 'Vinicius' };
  const answers = x => [plain(x.n), x.n, ...(FIRST[x.n] ? [FIRST[x.n]] : [])];
  const letter = x => plain(FIRST[x.n] || (/ (van|de|di|mac|del|der) /i.test(' ' + x.n) ? x.n.split(' ').slice(1).join(' ') : x.n.split(' ').at(-1)))[0].toUpperCase();
  // a fixed shuffle: every player comes once before anyone comes back
  const ORDER = LIST.map((_, i) => i); { let s = 20261223; const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32; for (let i = ORDER.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [ORDER[i], ORDER[j]] = [ORDER[j], ORDER[i]]; } }
  const setOf = d => { const n = Math.floor(Date.parse(d) / 864e5), k = Math.floor(LIST.length / PER_DAY); return [0, 1, 2].map(i => LIST[ORDER[(n % k) * PER_DAY + i]]); };
  const clues = x => [{ k: 'born', v: x.y }, { k: 'pos', v: x.p }, { k: 'early', v: x.a }, { k: 'club', v: x.b }, { k: 'hon', v: x.h }, { k: 'nat', v: x.c, l: letter(x) }];
  const names = [...new Set([...NAMES, ...LIST.map(x => x.n)])].sort();

  // p.who = { d, i: which player, k: clues open, r: points of each finished one }
  const mine = p => (p.who?.d === today() ? p.who : (p.who = { d: today(), i: 0, k: 1, r: [] }));
  const total = m => m.r.reduce((a, b) => a + b, 0);
  function friends(uid, p) {   // friends who have finished today
    return [uid, ...(p.friends || [])].map(id => ({ id: S(id), p: db.profile[id] })).filter(x => x.p?.who?.d === today() && x.p.who.r.length >= PER_DAY)
      .map(x => ({ name: x.p.name || 'Player', ...who(x.id), pts: total(x.p.who), me: x.id === S(uid) })).sort((a, b) => b.pts - a.pts).slice(0, 10);
  }
  function view(uid, extra) {
    const p = profile(uid), m = mine(p), set = setOf(today()), done = m.i >= PER_DAY;
    const v = { n: PER_DAY, i: m.i, res: m.r, total: total(m), done, pts: PTS, ...extra };
    if (done) { v.answers = set.map((x, i) => ({ name: x.n, nat: x.c, pts: m.r[i] || 0 })); v.friends = friends(uid, p); v.coins = m.c || 0; v.link = `https://t.me/${BOT}?start=ref_${uid}`; } else { v.clues = clues(set[m.i]).slice(0, m.k); v.k = m.k; v.now = PTS[m.k - 1]; }
    return v;
  }
  function finish(u, p, m, pts) {
    m.r.push(pts); m.i++; m.k = 1; if (pts) track(u.id, 'who_right');
    if (m.i >= PER_DAY) { const t = total(m); m.c = Math.round(t / 10); wallet(u.id).coins += m.c; addDaily(u.id, u.first_name, 'who', t); touchStreak(u.id); ended(u.id, { total: t }); }
  }
  const at = (req, res) => { const u = auth(req, res); if (!u) return {}; const p = profile(u.id), m = mine(p); if (m.i >= PER_DAY) { res.json(view(u.id)); return {}; } if (Number(req.body.i) !== m.i) { res.json(view(u.id)); return {}; } return { u, p, m, x: setOf(today())[m.i] }; };   // i: which player the screen shows, so a double tap can't skip one
  app.post('/api/who', (req, res) => { const u = auth(req, res); if (!u) return; const v = view(u.id); save(); res.json(req.body.n ? v : { ...v, names }); });   // n: the page has the names already
  app.post('/api/who/next', (req, res) => {
    const { u, p, m, x } = at(req, res); if (!u) return;
    if (m.k < PTS.length) { m.k++; save(); return res.json(view(u.id)); }
    finish(u, p, m, 0); save(); res.json(view(u.id, { was: { name: x.n, nat: x.c, pts: 0 } }));   // "I give up" on the last clue
  });
  app.post('/api/who/guess', (req, res) => {
    const { u, p, m, x } = at(req, res); if (!u) return;
    const text = S(req.body.text || '').trim().slice(0, 40); if (text.length < 2) return res.json({ error: 'short' });
    if (ANS.find({ answers: [answers(x)], people: true }, text).length) { const pts = PTS[m.k - 1]; finish(u, p, m, pts); save(); return res.json(view(u.id, { right: true, was: { name: x.n, nat: x.c, pts } })); }
    if (!ANS.known(text)) return res.json({ error: 'spell' });   // not a name we know: no clue is lost for a typing mistake
    if (m.k < PTS.length) { m.k++; save(); return res.json(view(u.id, { wrong: true })); }
    finish(u, p, m, 0); save(); res.json(view(u.id, { wrong: true, was: { name: x.n, nat: x.c, pts: 0 } }));
  });
  const home = uid => { const m = db.profile[uid]?.who; return m?.d === today() ? { i: m.i, done: m.i >= PER_DAY, pts: total(m) } : { i: 0, done: false, pts: 0 }; };
  const result = uid => { const m = db.profile[uid]?.who; return m?.d === today() && m.r.length >= PER_DAY ? { total: total(m), r: m.r.map(x => [x, PTS.indexOf(x) + 1]) } : null; };   // for the shared picture: points and how many clues, no names
  return { home, setOf, answers, clues, result };
};
