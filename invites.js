'use strict';
// Friends who come by a player's link, and challenges ("I got 5 of 5, can you?").
//  - every link counts: a duel, a room, a clan, a league, a shared picture. The link carries who sent it (…-<his number>); an older link counts for the owner of the room, clan or league.
//  - after the friend's first whole game both get a free pack. After 3 days of playing the inviter gets the coins, and cards and Premium days for 3 and 10 such friends.
//  - a challenge is only a link: the game, the result, the day and the player, signed, so nobody can write his own numbers. What waits for the friend is in his profile (p.bt), so nothing has to be kept for links nobody opens.
const crypto = require('crypto'), { say, list } = require('./say');
module.exports = function (D) {
  const { app, auth, db, save, profile, wallet, tell, today, who, track, send, WEBAPP_URL, PREM, owner, score, count } = D, S = String;
  const COINS = 100, DAYS = 3, STEPS = [{ n: 3, rar: 'elite', pm: 3 }, { n: 10, rar: 'legend', pm: 30 }], PACKS_DAY = 10, KEEP = 30, NOW_DAY = 3;
  const lang = uid => db.profile[uid]?.lang || 'en', sayTo = (uid, k, v) => say(lang(uid), k, v), nameOf = uid => db.profile[uid]?.name || sayTo(uid, 'player');
  const pop = (uid, x) => { const p = profile(uid); p.pop = [...(p.pop || []), x].slice(-4); };   // small windows the game shows once

  // ---------- who sent the link ----------
  const signed = (link, uid) => (uid == null ? link : `${link}-${uid}`);
  function split(m) { const x = /^((?:rm|imp|clan|fl|league)_\w+?)-(\w{1,20})$/.exec(m); return x ? [x[1], x[2]] : [m, S(owner(m) ?? '')]; }   // → [the link without him, the sender or '']
  function brought(uid, rid) {   // a new player came by rid's link. rid is rewarded later, so empty accounts bring nothing
    uid = S(uid); rid = S(rid || ''); if (!/^\w{1,20}$/.test(rid) || rid === uid || !db.profile[rid]) return false;
    const p = profile(uid), r = db.profile[rid]; p.ref = rid; p.refWait = true; wallet(uid).coins += 25; r.invd = [...(r.invd || []).filter(x => x !== uid), uid].slice(-60); save(); return true;
  }
  function played(uid, whole) {   // he has played. whole: a game to its end
    const p = db.profile[uid]; if (!p?.refWait) return; const rid = p.ref, r = db.profile[rid];
    if (p.rday !== today()) { p.rdays = (p.rdays ?? Math.max(0, (p.days || 0) - (p.last === today() ? 1 : 0))) + 1; p.rday = today(); }
    if ((whole || p.rdays >= DAYS) && !p.refPack) {
      p.refPack = 1; p.fp = (p.fp || 0) + 1; pop(uid, { k: 'gift', n: r?.name || '' });
      if (r) { const c = (r.fpd = r.fpd?.d === today() ? r.fpd : { d: today(), n: 0 }); if (c.n < PACKS_DAY) { c.n++; r.fp = (r.fp || 0) + 1; tell(rid, 'fr', sayTo(rid, 'inv_gift', { n: p.name || sayTo(rid, 'friend') }), gift(rid)); } }
    }
    if (p.rdays >= DAYS) {
      delete p.refWait; delete p.rday; delete p.rdays; delete p.refPack;
      if (r) {
        r.invites = (r.invites || 0) + 1; track(rid, 'invite'); wallet(rid).coins += COINS; const s = STEPS.find(x => x.n === r.invites); premium(rid);
        tell(rid, 'fr', sayTo(rid, 'inv_days', { n: p.name || sayTo(rid, 'friend'), c: COINS }) + (s ? '\n\n' + sayTo(rid, s.n === 3 ? 'inv_3' : 'inv_10') : ''), s ? gift(rid) : {});
      }
    }
    save();
  }
  const gift = uid => ({ btn: sayTo(uid, 'b_gift'), url: WEBAPP_URL + '?invite=1' });
  function premium(uid) {   // the Premium days of the steps he has reached and not got yet
    const p = db.profile[uid]; if (!p) return; for (const s of STEPS) if ((p.invites || 0) >= s.n && !p.invPm?.[s.n]) { (p.invPm ||= {})[s.n] = 1; PREM.gift(uid, s.pm); pop(uid, { k: 'pm', d: s.pm }); }
  }

  // ---------- challenges ----------
  // the games one can be challenged in: a letter for the link, the page's name of the game, how the result is written
  const G = {
    pen: { c: 'p', v: d => d.goals, w: s => `${s}/5`, m: 5 }, fk: { c: 'f', v: d => d.goals, w: s => `${s}/5`, m: 5 }, gk: { c: 'g', v: d => d.saves, w: s => `${s}/5`, m: 5 }, keepy: { c: 'j', v: d => d.score, w: S },
    daily: { c: 'd', v: d => d.total, w: S, day: 1 }, who: { c: 'h', v: d => d.total, w: S, day: 1 }, grid: { c: 'r', v: d => d.cells.filter(Boolean).length, w: s => `${s}/9`, m: 9, day: 1 },
    wordle: { c: 'w', v: d => (d.won ? 7 - d.rows.length : 0), w: s => (s ? `${7 - s}/6` : 'X/6'), m: 6, day: 1 },   // fewer tries are better: 6 points for one try … 1 for six
  };
  const GAME = { pen3d: 'pen', fk3d: 'fk', gk3d: 'gk' }, of = kind => (G[GAME[kind] || kind] ? GAME[kind] || kind : null), BY = Object.fromEntries(Object.entries(G).map(([g, x]) => [x.c, g]));
  const dayNo = () => Math.floor(Date.now() / 864e5), sig = s => crypto.createHmac('sha256', 'challenge:' + D.secret).update(s).digest('hex').slice(0, 8);
  const token = (g, s, uid) => { const x = `${G[g].c}-${s}-${dayNo().toString(36)}-${uid}`; return `${x}-${sig(x)}`; };
  function read(tok) {   // → { g, s, by, old } or null
    const m = /^(([a-z])-(\d{1,6})-([0-9a-z]{1,6})-(\w{1,20}))-([0-9a-f]{8})$/.exec(S(tok || '')); if (!m || !BY[m[2]] || sig(m[1]) !== m[6] || !db.profile[m[5]]) return null;
    return { g: BY[m[2]], s: +m[3], by: m[5], old: dayNo() - parseInt(m[4], 36) > KEEP };
  }
  function share(uid, kind, I) { const g = of(kind), s = g ? G[g].v(I.d) | 0 : 0; return s > 0 ? `bm_${token(g, s, uid)}` : null; }   // the link of a shared result, or null: nothing to beat
  const title = (l, g) => list(l, 'bt_g')[g];

  // The bot's answer to a challenge link
  function open(uid, tok) { const c = read(tok); if (!c || c.old || c.by === S(uid)) return null; const l = lang(uid), n = nameOf(c.by); return { text: say(l, 'bt_in', { n, g: title(l, c.g), s: G[c.g].w(c.s) }), btn: say(l, 'bt_btn', { n: n.slice(0, 20) }), q: '?beat=' + tok }; }

  function settle(uid, g, s, kind) {   // he has a result in the game of his challenge: p.bt[g] = { by, s: the result to beat, t: the link, w: 1 when he has tried and is still behind }
    const p = profile(uid), c = p.bt[g], x = G[g], win = s > c.s, draw = s === c.s; if (c.w && !win) return;   // only a win is news now
    if (!c.w) count('btp'); if (win || x.day || (draw && s === x.m)) { delete p.bt[g]; if (!Object.keys(p.bt).length) delete p.bt; p.btd = [...(p.btd || []), c.t.slice(-8)].slice(-20); } else c.w = 1;
    const o = db.profile[c.by]; if (!o) return save();
    pop(uid, { k: 'beat', g, r: win ? 1 : draw ? 0 : -1, kind, me: x.w(s), them: x.w(c.s), mine: card(uid), his: card(c.by) });
    const v = { n: p.name || sayTo(c.by, 'friend'), g: title(lang(c.by), g), a: x.w(s), b: x.w(c.s) }, back = win && !x.day;
    now(c.by, sayTo(c.by, win ? 'bt_lost' : draw ? 'bt_draw' : 'bt_held', v), sayTo(c.by, back ? 'bt_rev' : 'b_open'), back ? `${WEBAPP_URL}?beat=${token(g, s, uid)}` : WEBAPP_URL);
    save();
  }
  const card = id => ({ name: nameOf(id), ...who(id) });
  function ended(uid, kind, d) {   // a finished game, whatever it was
    played(uid, true);
    const g = of(kind); if (g && db.profile[uid]?.bt?.[g]) settle(S(uid), g, G[g].v(d) | 0, kind);
  }
  function now(uid, text, btn, url) {   // he waits for this result, so the first ones of a day are sent at once, the rest come with the one message a day
    const p = db.profile[uid]; if (!p) return; const c = (p.btm = p.btm?.d === today() ? p.btm : { d: today(), n: 0 });
    if (c.n >= NOW_DAY || !p.chat || p.noRemind || p.banned || p.off?.fr) return void tell(uid, 'fr', text, url === WEBAPP_URL ? {} : { btn, url }); c.n++;   // (that message has a button to the game itself)
    const h = (((Math.floor((Date.now() / 6e4 + (Number.isFinite(p.tz) ? p.tz : 300)) / 60)) % 24) + 24) % 24;
    send(uid, text, { disable_notification: h >= 23 || h < 8, reply_markup: { inline_keyboard: [[{ text: btn, web_app: { url } }]] } });
  }
  app.post('/api/beat', (req, res) => {   // the game was opened from a challenge
    const u = auth(req, res); if (!u) return; const uid = S(u.id), tok = S(req.body.id || ''), c = read(tok), p = profile(uid); if (!c || c.old) return res.json({ error: 'gone' });
    if (c.by === uid) return res.json({ error: 'own' });
    const v = { g: c.g, s: G[c.g].w(c.s), ...card(c.by) }; if ((p.btd || []).includes(tok.slice(-8))) return res.json({ ...v, over: 1 });
    const bt = (p.bt ||= {}); if (bt[c.g]?.t !== tok) { bt[c.g] = { by: c.by, s: c.s, t: tok }; count('bto'); }
    if (G[c.g].day) { const d = score(uid, c.g); if (d) settle(uid, c.g, G[c.g].v(d) | 0, c.g); }   // today's game is played already
    save(); res.json({ ...v, pop: take(uid) });
  });
  const take = uid => { const p = db.profile[uid]; if (!p?.pop?.length) return undefined; const l = p.pop; delete p.pop; save(); return l; };
  app.post('/api/pop', (req, res) => { const u = auth(req, res); if (u) res.json({ pop: take(u.id) || [], wait: waits(u.id) }); });
  const waits = uid => { const p = db.profile[uid]; return p && ((p.refWait && !p.refPack) || Object.keys(p.bt || {}).length) ? 1 : undefined; };   // the page asks after a game only when something can come
  const inGame = (uid, g) => !!db.profile[uid]?.bt?.[g];
  return { COINS, DAYS, STEPS, signed, split, brought, played, ended, premium, share, open, take, waits, inGame, days: p => Math.min(DAYS, p.rdays ?? p.days ?? 0) };
};
