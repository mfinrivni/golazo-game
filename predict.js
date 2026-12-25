'use strict';
// Score predictor: real fixtures from football-data.org (free key in FOOTBALL_DATA_KEY).
// Exact score 5 points, right result and goal difference 3, right result 2. One match a day can count twice (×2). Each point pays 20 coins.
// The three best of the week (Monday to Sunday) win gems. Results and a reminder go out in the one daily message (notify.js).
module.exports = function ({ app, auth, db, save, isAdmin, wallet, track, nameOf, who, weekStart, weekKey, tell, DEV, X }) {
  // X: what other parts of the game add once they are ready: kitOf(name, id), club(id) → true when it has a page, help(home, away, competition)
  const KEY = (process.env.FOOTBALL_DATA_KEY || '').trim(), URL_ = (process.env.FOOTBALL_DATA_URL || 'https://api.football-data.org/v4').replace(/\/$/, '');
  const COMPS = ['CL', 'PL', 'PD', 'SA', 'BL1', 'FL1'], COIN = 20, PRIZES = [50, 30, 15];
  const DONE = ['FINISHED', 'AWARDED'], OPEN = ['SCHEDULED', 'TIMED'], OFF = ['POSTPONED', 'CANCELLED', 'SUSPENDED'], DAY = 864e5;
  db.pred ||= {}; db.pred.matches ||= {}; db.pred.picks ||= {}; db.pred.fetched ||= 0;   // always written through db.pred: the store sees changes only that way
  const T = {
    en: { res: '🔮 Your predictions: +{p} {u}, {c} coins', res0: '🔮 Your predictions: no points this time', line: '{h} {a}–{b} {w} · you said {x}–{y}: {r}', exact: 'exact! +{p}', pts: '+{p}', zero: '0', x2: ' (×2)', more: '…and {n} more', rem: ['🔮 A big match today and no prediction from you yet: {l}', '🔮 {n} big matches today without your prediction: {l}'], btn: '🔮 Predictions', prize: '🔮 You finished #{i} in last week’s predictions with {p} points. +{g} gems!', u: ['point', 'points'] },
    ru: { res: '🔮 Твои прогнозы: +{p} {u}, монет: {c}', res0: '🔮 Твои прогнозы: в этот раз без очков', line: '{h} {a}–{b} {w} · твой прогноз {x}–{y}: {r}', exact: 'точно! +{p}', pts: '+{p}', zero: '0', x2: ' (×2)', more: '…и ещё {n}', rem: ['🔮 Сегодня большой матч, а твоего прогноза ещё нет: {l}', '🔮 Больших матчей сегодня без твоего прогноза: {n}. {l}'], btn: '🔮 Прогнозы', prize: '🔮 Ты занял(а) #{i} место в прогнозах прошлой недели: {p} очк. +{g} кристаллов!', u: ['очко', 'очка', 'очков'] },
    uz: { res: '🔮 Bashoratlaringiz: +{p} ochko, {c} tanga', res0: '🔮 Bashoratlaringiz: bu safar ochko yo‘q', line: '{h} {a}–{b} {w} · siz {x}–{y} degandingiz: {r}', exact: 'aniq! +{p}', pts: '+{p}', zero: '0', x2: ' (×2)', more: '…va yana {n} ta', rem: ['🔮 Bugun katta o‘yin bor, bashoratingiz esa hali yo‘q: {l}', '🔮 Bugun {n} ta katta o‘yinda bashoratingiz yo‘q: {l}'], btn: '🔮 Bashoratlar', prize: '🔮 O‘tgan hafta bashoratlarida #{i} o‘rin: {p} ochko. +{g} kristall!', u: ['ochko'] },
  };
  const L = l => T[l] || T.en, fill = (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => o[k] ?? m);
  const plural = (f, n) => f.length < 3 ? f[n === 1 ? 0 : f.length - 1] : f[n % 10 === 1 && n % 100 !== 11 ? 0 : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 1 : 2];
  let off = 0; const now = () => Date.now() + (DEV ? off : 0), ymd = t => new Date(t).toISOString().slice(0, 10);

  function points(ph, pa, h, a) {
    if (ph === h && pa === a) return 5;
    const s = Math.sign; if (s(ph - pa) !== s(h - a)) return 0;
    return ph - pa === h - a ? 3 : 2;
  }
  const worth = p => (p.pts || 0) * (p.x ? 2 : 1);   // p.pts stays the plain result (5 = exact), ×2 is counted here
  function settle() {
    for (const m of Object.values(db.pred.matches)) {
      if (!DONE.includes(m.status) || m.settled || m.h == null || m.a == null) continue;
      m.settled = true;
      for (const [uid, picks] of Object.entries(db.pred.picks)) {
        const p = picks[m.id]; if (!p || p.pts != null) continue;
        p.pts = points(p.h, p.a, m.h, m.a); p.s = now();
        if (p.pts) { wallet(uid).coins += worth(p) * COIN; track(uid, 'pred_pts', worth(p)); }
        if (p.pts === 5) track(uid, 'pred_exact');
      }
    }
  }
  const live = m => m.ko < now() && m.ko > now() - 3.5 * 3600e3 && !DONE.includes(m.status) && !OFF.includes(m.status);
  let busy = false;
  async function refresh() {
    if (!KEY || busy) return; busy = true;
    try {
      const r = await fetch(`${URL_}/matches?competitions=${COMPS.join(',')}&dateFrom=${ymd(now() - 2 * DAY)}&dateTo=${ymd(now() + 7 * DAY)}`, { headers: { 'X-Auth-Token': KEY }, signal: AbortSignal.timeout(25000) });
      if (!r.ok) { console.log('⚠️  Fixtures feed answered', r.status, (await r.text()).slice(0, 160)); db.pred.fetched = Date.now() - 10 * 60e3; return; }
      apply((await r.json()).matches || []);
    } catch (e) { console.log('⚠️  Fixtures feed error:', e.message); db.pred.fetched = Date.now() - 10 * 60e3; }
    finally { busy = false; }
  }
  function apply(list) {   // also called by My team with every look at the scores, so both show the same and football-data is asked once
      for (const m of list) {
        const sc = m.score?.regularTime?.home != null ? m.score.regularTime : m.score?.fullTime || {};   // predictions are on the 90 minutes
        db.pred.matches[m.id] = { ...db.pred.matches[m.id], id: m.id, comp: m.competition?.code || '', ko: Date.parse(m.utcDate), status: m.status, min: m.minute ?? null,
          home: m.homeTeam?.shortName || m.homeTeam?.name || '?', away: m.awayTeam?.shortName || m.awayTeam?.name || '?', hf: m.homeTeam?.name || '', af: m.awayTeam?.name || '', hid: m.homeTeam?.id || 0, aid: m.awayTeam?.id || 0,
          htla: m.homeTeam?.tla || '', atla: m.awayTeam?.tla || '', h: sc.home ?? null, a: sc.away ?? null };
      }
      const cut = now() - 14 * DAY;   // two weeks of matches are kept
      for (const [id, m] of Object.entries(db.pred.matches)) if (m.ko < cut) { delete db.pred.matches[id]; for (const p of Object.values(db.pred.picks)) delete p[id]; }
      for (const [uid, p] of Object.entries(db.pred.picks)) if (!Object.keys(p).length) delete db.pred.picks[uid];
      db.pred.fetched = Date.now(); settle(); payWeek(); save();
  }
  // every 15 minutes; every 3 while a match is being played, so the score on the page is real
  if (KEY) { setTimeout(refresh, 4000); setInterval(() => { if (Date.now() - db.pred.fetched > (Object.values(db.pred.matches).some(live) ? 3 : 15) * 60e3 - 5e3) refresh(); }, 60e3).unref?.(); }

  // ---------- which matches are big: famous clubs, places in the table, the Champions League ----------
  const FAMOUS = /real madrid|barcelona|bar[çc]a|atl[eé]ti(co)? ?(de )?madrid|^atleti$|manchester (city|united)|man (city|united)|liverpool|arsenal|chelsea|tottenham|juventus|\bmilan\b|\binter\b|internazionale|napoli|bayern|borussia dortmund|^dortmund$|paris saint|\bpsg\b/i;
  const placeOf = (comp, id) => { const r = db.tables?.[comp]?.rows?.find(x => x[12] === id); return r && r[3] >= 3 ? r[0] : 99; };
  function size(m) {
    const one = (n, f, id) => { const p = placeOf(m.comp, id); return (FAMOUS.test(n) || FAMOUS.test(f || '') ? 2 : 0) + (p <= 3 ? 2 : p <= 6 ? 1 : 0); };
    return one(m.home, m.hf, m.hid) + one(m.away, m.af, m.aid) + (m.comp === 'CL' ? 1 : 0);
  }
  let bigC = { at: 0, ids: new Set() };
  function bigOnes() {   // the week's biggest matches: at most 12, at least 5 when there are enough
    if (Date.now() - bigC.at < 60e3 && !DEV) return bigC.ids;
    const L_ = Object.values(db.pred.matches).filter(m => m.ko > now() + 60e3 && m.ko < now() + 7 * DAY && OPEN.includes(m.status)).map(m => [size(m), m]).filter(x => x[0] >= 3).sort((a, b) => b[0] - a[0] || a[1].ko - b[1].ko);
    return (bigC = { at: Date.now(), ids: new Set(L_.filter((x, i) => i < 5 || (x[0] >= 5 && i < 12)).map(x => x[1].id)) }).ids;
  }

  // ---------- the week ----------
  function table(st) {
    const a = st.getTime(), b = a + 7 * DAY, by = new Map();
    for (const [id, picks] of Object.entries(db.pred.picks)) for (const [mid, p] of Object.entries(picks)) {
      const m = db.pred.matches[mid]; if (!m || m.ko < a || m.ko >= b) continue;
      const x = by.get(String(id)) || by.set(String(id), { id, pts: 0, picks: 0, exact: 0, right: 0, wrong: 0 }).get(String(id));
      x.picks++; x.pts += worth(p); if (p.pts === 5) x.exact++; else if (p.pts) x.right++; else if (p.pts === 0) x.wrong++;
    }
    return by;
  }
  const order = (x, y) => y.pts - x.pts || y.exact - x.exact || x.picks - y.picks || String(x.id).localeCompare(String(y.id));   // the same points: more exact scores, then fewer predictions
  function week(uid) {
    const st = weekStart(new Date(now())), by = table(st), me = by.get(String(uid)) || { id: uid, pts: 0, picks: 0, exact: 0, right: 0, wrong: 0 };
    const all = [...by.values()].filter(x => x.pts > 0).sort(order), rank = all.findIndex(x => String(x.id) === String(uid)) + 1;
    const row = (x, i) => ({ rank: i + 1, name: nameOf(x.id), ...who(x.id), points: x.pts, me: String(x.id) === String(uid) });
    const fr = (db.profile[uid]?.friends || []).map(String), F = [me, ...fr.map(f => by.get(f)).filter(Boolean)].sort(order).map(row);
    return { points: me.pts, rank, players: all.length, stats: { picks: me.picks, exact: me.exact, right: me.right, wrong: me.wrong }, ends: st.getTime() + 7 * DAY,
      top: all.slice(0, 20).map(row), mine: rank > 20 ? row(all[rank - 1], rank - 1) : null, friends: F.slice(0, 50), nfr: fr.length, prizes: PRIZES,
      last: db.pred.last ? db.pred.last.top.map((x, i) => ({ rank: i + 1, name: nameOf(x.id), points: x.pts, g: x.g })) : null };
  }
  function payWeek() {   // on Monday morning, before the daily message
    const st = weekStart(new Date(now())), prev = new Date(st.getTime() - 7 * DAY), key = weekKey(prev);
    if (db.pred.paid == null) { db.pred.paid = key; return; }   // prizes begin with the week in which this started
    if (db.pred.paid >= key || now() < st.getTime() + 7 * 3600e3) return;
    const late = Object.values(db.pred.matches).some(m => m.ko >= prev.getTime() && m.ko < st.getTime() && !DONE.includes(m.status) && !OFF.includes(m.status));
    if (late && now() < st.getTime() + 30 * 3600e3) return;   // a result is still on its way
    const top = [...table(prev).values()].filter(x => x.pts > 0).sort(order).slice(0, 3);
    top.forEach((x, i) => { wallet(x.id).gems += PRIZES[i]; const l = L(db.profile[x.id]?.lang); tell(x.id, 'res', fill(l.prize, { i: i + 1, p: x.pts, g: PRIZES[i] }), { key: 'predweek', btn: l.btn, url: `${X.url}?pred=1` }); });
    db.pred.paid = key; db.pred.last = { k: key, top: top.map((x, i) => ({ id: x.id, pts: x.pts, g: PRIZES[i] })) }; save();
  }

  // ---------- the app ----------
  const kit = (n, id) => { const k = X.kitOf?.(n, id); return k ? { a: k.a, b: k.b, p: k.p } : null; };
  const isOpen = m => m.ko > now() + 60e3 && OPEN.includes(m.status);
  app.post('/api/pred', (req, res) => {
    const u = auth(req, res); if (!u) return;
    const mine = db.pred.picks[u.id] || {}, t = now(), big = bigOnes(), fav = +db.profile[u.id]?.fav?.t || 0;
    const list = Object.values(db.pred.matches).filter(m => (m.ko > t - 2 * DAY || (mine[m.id] && m.ko > t - 7 * DAY)) && m.ko < t + 7 * DAY && !OFF.includes(m.status)).sort((a, b) => a.ko - b.ko || a.id - b.id)
      .map(m => { const p = mine[m.id], L_ = live(m), s = m.h != null;
        return { id: m.id, comp: m.comp, ko: m.ko, status: m.status, min: L_ ? m.min ?? null : null, live: L_ ? 1 : 0, home: m.home, away: m.away, htla: m.htla, atla: m.atla, hk: kit(m.hf || m.home, m.hid), ak: kit(m.af || m.away, m.aid), hid: X.club?.(m.hid) ? m.hid : 0, aid: X.club?.(m.aid) ? m.aid : 0,
          h: s && (L_ || DONE.includes(m.status)) ? m.h : null, a: s && (L_ || DONE.includes(m.status)) ? m.a : null, open: isOpen(m), big: big.has(m.id) ? 1 : 0, fav: fav && (m.hid === fav || m.aid === fav) ? 1 : 0,
          pick: p ? { h: p.h, a: p.a, x: p.x ? 1 : 0, pts: p.pts ?? null, w: p.pts == null ? (L_ && s ? points(p.h, p.a, m.h, m.a) * (p.x ? 2 : 1) : null) : worth(p) } : null }; });
    res.json({ enabled: !!KEY, admin: isAdmin(u), matches: list, week: week(u.id), coin: COIN, fetched: db.pred.fetched, now: t });
  });
  app.post('/api/pred/pick', (req, res) => {
    const u = auth(req, res); if (!u) return;
    const m = db.pred.matches[+req.body.id], h = parseInt(req.body.h), a = parseInt(req.body.a);
    if (!m) return res.status(400).json({ error: 'match' });
    if (!isOpen(m)) return res.status(409).json({ error: 'locked' });
    if (!(h >= 0 && h <= 15 && a >= 0 && a <= 15)) return res.status(400).json({ error: 'score' });
    const mine = (db.pred.picks[u.id] ||= {}), old = mine[m.id]; mine[m.id] = { h, a, at: Date.now(), ...(old?.x ? { x: 1 } : {}) }; save();
    res.json({ ok: true, pick: { h, a, x: old?.x ? 1 : 0, pts: null } });
  });
  app.post('/api/pred/double', (req, res) => {   // one match a day counts twice; it can move to another match until its own has started
    const u = auth(req, res); if (!u) return;
    const m = db.pred.matches[+req.body.id], mine = db.pred.picks[u.id] || {}, p = m && mine[m.id];
    if (!m || !p) return res.status(400).json({ error: 'match' });
    if (!isOpen(m)) return res.status(409).json({ error: 'locked' });
    if (p.x) { delete p.x; save(); return res.json({ ok: true, on: 0, off: [m.id] }); }
    const same = Object.keys(mine).filter(id => mine[id].x && db.pred.matches[id] && ymd(db.pred.matches[id].ko) === ymd(m.ko));
    if (same.some(id => !isOpen(db.pred.matches[id]))) return res.status(409).json({ error: 'used' });
    for (const id of same) delete mine[id].x;
    p.x = 1; save(); res.json({ ok: true, on: m.id, off: same.map(Number) });
  });
  app.post('/api/pred/help', (req, res) => {   // places, last games and top scorers of the two clubs
    const u = auth(req, res); if (!u) return;
    const m = db.pred.matches[+req.body.id]; if (!m) return res.status(400).json({ error: 'match' });
    res.json({ id: m.id, ...(X.help?.(m.hid, m.aid, m.comp) || { h: null, a: null }) });
  });

  // ---------- lines for the daily message ----------
  function lines(uid, p) {
    const mine = db.pred.picks[uid]; if (!mine || !Object.keys(mine).length) return null;
    const l = L(p.lang), t = now(), out = { b: l.btn, u: `${X.url}?pred=1` };
    const got = Object.entries(mine).map(([id, x]) => [db.pred.matches[id], x]).filter(([m, x]) => m && x.pts != null && x.s > Math.max(p.prT || 0, t - 3 * DAY)).sort((a, b) => worth(b[1]) - worth(a[1]) || a[0].ko - b[0].ko);
    if (got.length) {
      const sum = got.reduce((s, [, x]) => s + worth(x), 0);
      out.res = [sum ? fill(l.res, { p: sum, c: sum * COIN, u: plural(l.u, sum) }) : l.res0, ...got.slice(0, 4).map(([m, x]) => fill(l.line, { h: m.home, w: m.away, a: m.h, b: m.a, x: x.h, y: x.a, r: (x.pts === 5 ? fill(l.exact, { p: worth(x) }) : x.pts ? fill(l.pts, { p: worth(x) }) : l.zero) + (x.x ? l.x2 : '') })), got.length > 4 ? fill(l.more, { n: got.length - 4 }) : ''].filter(Boolean).join('\n');
    }
    const big = bigOnes(), next = Object.values(db.pred.matches).filter(m => big.has(m.id) && isOpen(m) && m.ko > t + 30 * 60e3 && m.ko < t + 18 * 3600e3 && !mine[m.id]).sort((a, b) => a.ko - b.ko);
    if (next.length) out.rem = fill(l.rem[next.length === 1 ? 0 : 1], { n: next.length, l: next.slice(0, 3).map(m => `${m.home} – ${m.away}`).join(', ') });
    return out.res || out.rem ? out : null;
  }
  function soon() {   // the first big match today, for players who predict and haven't picked it yet
    const big = bigOnes(), t = now(), L = Object.values(db.pred.matches).filter(m => big.has(m.id) && isOpen(m) && m.ko > t + 30 * 60e3 && m.ko < t + 24 * 3600e3).sort((a, b) => a.ko - b.ko).map(m => [m.id, m.ko]);
    return L.length ? (uid, p) => { if (p.off?.rem) return null; const mine = require('./store').peek('pred', 'picks', String(uid)); return mine && Object.keys(mine).length ? L.find(([id]) => !mine[id])?.[1] || null : null; } : () => null;
  }
  if (DEV) app.post('/api/pred/dev', async (req, res) => { const u = auth(req, res); if (!u) return; if (req.body.off != null) off = +req.body.off; if (req.body.pay) payWeek(); if (req.body.settle) settle(); if (req.body.fetch) await refresh(); save(); res.json({ now: now(), paid: db.pred.paid || null }); });
  return { apply, soon, lines, told: (uid, p) => { p.prT = now(); }, refresh, settle, payWeek, points, bigOnes, setOff: v => { off = v; } };
};
