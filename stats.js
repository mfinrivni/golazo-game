// Numbers for the admin, kept per day in db.stat (60 days): who opened the game, who is new, who came back the next day and a week later,
// how many different players used each game, and what happens in groups. No names, only counts.
module.exports = function ({ app, db, save, userFrom, profile, today, daysBetween, isAdminId, ADS, prem = () => null }) {
  db.stat ||= {};
  const day = (d = today()) => (db.stat[d] ||= { a: 0, n: 0, d1: 0, d7: 0, g: {}, c: {} });
  function count(k, n = 1) { const s = day(); s.c[k] = (s.c[k] || 0) + n; save(); }
  function opened(p) {   // called on the first opening of the day, before p.seen changes
    const d = today(), s = day(d); s.a++;
    if (!p.seen) { s.n++; p.first = d; const src = /^ad_/.test(p.src || '') ? 'ad' : p.src || (p.ref ? 'ref' : ''); if (src) s.c['n_' + src] = (s.c['n_' + src] || 0) + 1; ADS.opened(p); }
    else if (p.first) { const k = daysBetween(p.first, d); if (k === 1) s.d1++; else if (k === 7) s.d7++; else return; ADS.back(p, k); }
  }
  function played(uid, mode) {   // each player counts once a day for each game
    const p = profile(uid), d = today(); if (p.pl?.d !== d) p.pl = { d, m: {} };
    if (p.pl.m[mode]) return; p.pl.m[mode] = 1; const s = day(d); s.g[mode] = (s.g[mode] || 0) + 1; ADS.played(p); save();
  }
  const M = { '/daily/ask': 'match', '/trivia/start': 'trivia', '/career/start': 'career', '/who/guess': 'who', '/wordle/guess': 'wordle', '/grid/guess': 'grid', '/spin': 'spin', '/pen3d/kick': 'pen3d', '/fk3d/kick': 'fk3d', '/gk3d/start': 'gk3d', '/keepy/start': 'keepy', '/battle/match': 'battle', '/battle/start': 'battle', '/battle/shoot': 'battle',
    '/cup/join': 'cup', '/duel/kick': 'duel', '/duel/shot': 'duel', '/pl/kick': 'pen', '/album/open': 'album', '/stadium/collect': 'stadium', '/sbc/submit': 'sbc', '/pred/pick': 'pred', '/fan/save': 'fantasy', '/imp/clue': 'imposter', '/packs/open': 'packs', '/draft/start': 'draft' };
  const NAMES = { match: 'Daily match', trivia: 'Trivia', career: 'Career path', wordle: 'Wordle', grid: 'Football Grid', spin: 'Free spin', pen3d: 'Penalty 3D', fk3d: 'Free kick 3D', gk3d: 'Goalkeeper 3D', keepy: 'Keepie-uppie', battle: 'Battle', cup: 'Golazo Cup', pen: 'Live penalty duel', duel: 'Penalty duels (old)', album: 'Sticker album', stadium: 'Stadium', sbc: 'Squad challenges', pred: 'Score predictor', fantasy: 'Fantasy', imposter: 'Imposter', packs: 'Packs', draft: 'Draft', los: 'Last one standing', ttt: 'Football tic-tac-toe', auc: 'Auction', who: 'Who am I?' };
  app.use('/api', (req, res, next) => {   // counts only calls that worked
    const mode = M[req.path] || (req.path === '/room/act' ? 'room' : null); if (!mode || req.method !== 'POST') return next();
    const json = res.json.bind(res);
    res.json = b => { try { if (res.statusCode < 400 && b && !b.error && !b.locked) { const u = userFrom(req.body?.initData), g = mode === 'room' ? b.g : mode; if (u && NAMES[g]) played(u.id, g); } } catch {} return json(b); };
    next();
  });
  const dates = n => Array.from({ length: n }, (_, i) => new Date(Date.now() - i * 864e5).toISOString().slice(0, 10));
  function report() {
    const E = { a: 0, n: 0, d1: 0, d7: 0, g: {}, c: {} }, at = d => db.stat[d] || E, W = dates(7), sum = f => W.reduce((s, d) => s + (f(at(d)) || 0), 0);
    const back = (k, off, from) => { let nw = 0, r = 0; for (const d of dates(from).slice(0, -off)) { const b = new Date(Date.parse(d) - off * 864e5).toISOString().slice(0, 10); if (db.stat[b] && d !== today()) { nw += at(b).n; r += at(d)[k]; } } return nw ? { pct: Math.round(r / nw * 100), r, n: nw } : null; };
    const games = Object.keys(NAMES).map(k => ({ k, name: NAMES[k], today: at(W[0]).g[k] || 0, week: sum(s => s.g[k]) })).sort((a, b) => b.week - a.week);
    const G = Object.values(db.groups || {}), first = Object.keys(db.stat).sort()[0] || today();
    for (const d of Object.keys(db.stat)) if (d < dates(61).at(-1)) delete db.stat[d];
    return { since: first, days: W.map(d => ({ d, a: at(d).a, n: at(d).n, d1: at(d).d1, prev: at(new Date(Date.parse(d) - 864e5).toISOString().slice(0, 10)).n })), new7: sum(s => s.n), d1: back('d1', 1, 9), d7: back('d7', 7, 21), games,
      src: { group: sum(s => s.c.n_grp), friend: sum(s => s.c.n_ref), ad: sum(s => s.c.n_ad) }, ads: ADS.report().slice(0, 8), groups: { on: G.filter(g => !g.out).length, added: sum(s => s.c.gnew), games: sum(s => s.c.ggame), players: sum(s => s.c.gplay), answers: sum(s => s.c.gq) } };
  }
  function text() {
    const r = report(), used = r.games.filter(g => g.week), none = r.games.filter(g => !g.week), pc = x => (x ? `${x.pct}% (${x.r} of ${x.n})` : 'not enough days yet');
    return [`📊 Golazo, last 7 days${r.since > new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10) ? ` (counting since ${r.since})` : ''}`, '',
      ...r.days.filter(d => d.d >= r.since).map(d => `${d.d.slice(5)}: ${d.a} opened, ${d.n} new`), '', `New players: ${r.new7} (from groups ${r.src.group}, from friends ${r.src.friend}, from adverts ${r.src.ad})`, `Came back the next day: ${pc(r.d1)}`, `Came back after a week: ${pc(r.d7)}`, '', ...(AD => (AD.length ? [...AD, ''] : []))(ADS.lines()),
      '🎮 Games (players a day, added up)', ...(used.length ? used.map((g, i) => `${i + 1}. ${g.name}: ${g.week}`) : ['Nothing yet']), ...(none.length ? ['', `😴 Nobody played: ${none.map(g => g.name).join(', ')}`] : []), '',
      ...(prem()?.all ? [`👑 Premium now: ${prem().paid} paid, ${prem().tr} on the free days`] : []), ...(msgLine() ? [msgLine()] : []), ...(btLine() ? [btLine()] : []), ...(wgLine() ? [wgLine()] : []), ...(nyLine() ? [nyLine()] : []), ...(liveN() ? [`🔴 Live boards opened: ${liveN()}`] : []), `👥 Groups: ${r.groups.on} (${r.groups.added} new), ${r.groups.games} games, ${r.groups.answers} question answers`].join('\n');
  }
  function liveN() { return dates(7).reduce((n, d) => n + (db.stat[d]?.c?.live || 0), 0); }
  function nyLine() { const s = k => dates(7).reduce((n, d) => n + (db.stat[d]?.c?.[k] || 0), 0), m = s('nym'), o = s('nyo'); return m || o ? `🎄 New Year: ${m} posts, ${o} packs opened` : null; }
  function wgLine() { const s = k => dates(7).reduce((n, d) => n + (db.stat[d]?.c?.[k] || 0), 0), m = s('wgm'); return m ? `🎯 Saturday game: ${m} messages, ${s('wgo')} rooms opened from them` : null; }
  function btLine() { const W = dates(7), s = k => W.reduce((n, d) => n + (db.stat[d]?.c?.[k] || 0), 0), o = s('bto'); return o ? `🥊 “Beat me” challenges: ${o} opened, ${s('btp')} played` : null; }
  function msgLine() { const W = dates(7), s = k => W.reduce((n, d) => n + (db.stat[d]?.c?.[k] || 0), 0), n = s('msent'), o = s('mopen'); return n ? `📨 Daily messages: ${n} sent, ${o} came within 3 hours (${Math.round(o / n * 100)}%)` : null; }
  const command = bot => bot.command('stats', ctx => (isAdminId(ctx.from.id) ? ctx.reply(text().slice(0, 4000)) : undefined));
  return { command, opened, played, count, report, text };
};
