'use strict';
// Golazo Premium: 50 Stars a month. Telegram takes the Stars by itself every 30 days and sends a new payment each time. It does not tell us when a player stops it there,
// so Premium simply ends when no new payment has come.
// db.premium[uid] = { u: works until (ms, with some patience for a late payment), e: the date the player sees, c: the payment that started it, l: the last payment, n: how many payments, off: he stopped it in the game, t: when his free days began,
// g: days won by inviting friends (ms) that a paying player has in reserve: they begin when his last paid month is over }
module.exports = function ({ app, bot, db, store, auth, profile, wallet, sayTo, keepNow, onPaid, DEV }) {
  const STARS = 50, MONTH = 30 * 864e5, GEMS = 100, SAVERS = 2, TRY_DAYS = 3, PATIENCE = 12 * 3600e3, S = String;
  db.premium ||= {};
  const UNTIL = store.index('premium', x => x?.u || 0, 'v1');   // player → until when, always in memory: asked for every name in every table
  const on = uid => (UNTIL.get(S(uid)) || 0) > Date.now(), rec = uid => db.premium[S(uid)] || {};
  const put = (uid, x) => { uid = S(uid); const r = db.premium[uid] = { ...rec(uid), ...x }; for (const k of Object.keys(r)) if (r[k] === undefined) delete r[k]; UNTIL.set(uid, r.u || 0); return r; };
  const free = r => !r.n || Date.now() > (r.e || 0) + PATIENCE;   // on, but not from a payment: the free days, or days won by inviting friends
  function gift(uid, days) {   // days won by inviting friends: everything but the gems and the streak savers
    const r = rec(uid), now = Date.now(), ms = days * 864e5;
    if (!on(uid) || free(r)) { const e = Math.max(now, r.u || 0) + ms; put(uid, r.n ? { u: e, g: ms + (on(uid) ? r.g || 0 : 0) } : { e, u: e, g: ms + (on(uid) ? r.g || 0 : 0) }); } else put(uid, { u: r.u + ms, g: (r.g || 0) + ms });
    keepNow();
  }
  const reserve = r => (r.g ? Math.max(0, Math.min(r.g, (r.u || 0) - Math.max(Date.now(), r.n ? (r.e || 0) + PATIENCE : 0))) : 0);   // what is left of them
  const date = (ms, l) => new Date(ms).toLocaleDateString({ ru: 'ru-RU', uz: 'uz-UZ' }[l] || 'en-GB', { day: 'numeric', month: 'long', timeZone: 'Asia/Tashkent' });

  function view(uid) {
    const r = rec(uid), is = on(uid), p = profile(uid);
    return { on: is, until: !is ? 0 : free(r) ? r.u : r.off ? r.e + reserve(r) : r.e, free: is && free(r), off: is && !free(r) && !!r.off, canTry: !r.t && !r.n, stars: STARS, days: TRY_DAYS, gems: GEMS, savers: SAVERS, freeze: p.freeze || 0, name: p.name || '' };
  }
  app.post('/api/premium', (req, res) => { const u = auth(req, res); if (u) res.json(view(u.id)); });
  app.post('/api/premium/try', (req, res) => {   // three free days, once for each player: everything but the gems and the streak savers
    const u = auth(req, res); if (!u) return; const r = rec(u.id); if (r.t || r.n) return res.json({ error: 'used' });
    const e = Math.max(Date.now(), r.u || 0) + TRY_DAYS * 864e5; put(u.id, { t: Date.now(), e, u: e }); keepNow(); res.json(view(u.id));
  });
  app.post('/api/premium/buy', async (req, res) => {
    const u = auth(req, res); if (!u) return; const r = rec(u.id); if (on(u.id) && !free(r)) return res.json({ error: 'on' });   // one subscription at a time
    try { res.json({ link: await bot.api.createInvoiceLink('Golazo Premium', sayTo(u.id, 'pm_inv'), `prem:month:${u.id}`, '', 'XTR', [{ label: 'Golazo Premium', amount: STARS }], { subscription_period: MONTH / 1000 }) }); }
    catch (e) { console.error('Invoice error:', e.message); res.status(500).json({ error: 'invoice' }); }
  });
  async function cancel(uid, r = rec(uid)) {   // tells Telegram not to take the Stars again. Which payment it wants is not always the same, so both are tried
    let why = null; for (const c of [...new Set([r.c, r.l])].filter(Boolean)) try { await bot.api.editUserStarSubscription(Number(uid), c, true); return null; } catch (e) { why = e.description || e.message; } return why || 'nothing to stop';
  }
  app.post('/api/premium/stop', async (req, res) => {
    const u = auth(req, res); if (!u) return; const r = rec(u.id); if (!on(u.id) || free(r) || r.off) return res.json(view(u.id));
    const why = await cancel(u.id, r); if (why) { console.error('Stop Premium:', why); return res.json({ error: 'tg' }); }
    put(u.id, { off: 1 }); keepNow(); res.json(view(u.id));
  });
  // An old link must not start a second subscription. (Telegram's own monthly payment comes on the last day, so it is never stopped here.)
  const refuse = uid => { const r = rec(uid); return on(uid) && !free(r) && !r.off && r.e - Date.now() > 3 * 864e5; };
  function paid(uid, pay) {   // the first payment and every month after it
    const charge = pay.telegram_payment_charge_id; if (db.payments.some(x => x.charge === charge)) return null;
    const r = rec(uid), now = Date.now(), first = !r.c || !pay.is_recurring || !!pay.is_first_recurring, e = Math.max(pay.subscription_expiration_date ? pay.subscription_expiration_date * 1000 : now + MONTH, r.n ? r.e || 0 : 0), g = reserve(r);
    put(uid, { e, u: e + PATIENCE + g, g: g || undefined, c: first ? charge : r.c, l: charge, n: (r.n || 0) + 1, off: undefined });
    wallet(uid).gems += GEMS; const p = profile(uid); p.freeze = (p.freeze || 0) + SAVERS;
    db.payments.push({ uid: S(uid), pack: 'prem', stars: pay.total_amount, charge, at: now }); onPaid(p, pay.total_amount); keepNow();
    return sayTo(uid, first ? 'pm_on' : 'pm_more', { d: date(e, p.lang), g: GEMS, n: SAVERS });
  }
  function back(x) {   // his Stars were given back (refund.js): this month ends and Telegram takes nothing more
    const uid = S(x.uid), r = rec(uid), p = db.profile[uid]; if (p) p.freeze = Math.max(0, (p.freeze || 0) - SAVERS);
    if (r.l && r.l !== x.charge) return;   // an older month: this one stays
    cancel(uid, r).then(why => why && console.error('Stop Premium:', why)); const g = reserve(r); put(uid, { u: g ? Date.now() + g : 0, e: 0, off: 1 });
  }
  function drop(uid) { const r = rec(uid); if (on(uid) && !free(r) && !r.off) cancel(uid, r); delete db.premium[S(uid)]; UNTIL.delete(S(uid)); }   // the account is deleted
  const count = () => { let all = 0, tr = 0; for (const [id, u] of UNTIL) if (u > Date.now()) { all++; if (free(rec(id))) tr++; } return { all, paid: all - tr, tr }; };

  // The special look (My player): the values only Premium has. What a player chose is kept when Premium ends, and works again when it comes back.
  const BOOTS = 11, plain = l => l && ((l.o | 0) >= BOOTS || l.u || l.e) ? { ...l, o: (l.o | 0) >= BOOTS ? 4 : l.o, u: 0, e: 0 } : l;
  const look = uid => { const l = db.profile[uid]?.look || null; return on(uid) ? l : plain(l); };
  const keepLook = (uid, was, l) => (on(uid) ? l : { ...plain(l), u: was?.u || 0, e: was?.e || 0 });

  if (DEV) app.post('/api/dev/premium', (req, res) => {   // tests only
    const u = auth(req, res); if (!u) return; const b = req.body, uid = S(u.id);
    if (b.clear) { delete db.premium[uid]; UNTIL.delete(uid); } if (b.days != null) { const e = Date.now() + b.days * 864e5; put(uid, { e, u: e, n: b.n ?? 1, c: 'dev', l: 'dev' }); }
    if (b.pay) return res.json({ text: paid(uid, b.pay), ...view(uid) }); res.json(view(uid));
  });
  return { on, view, gift, paid, refuse, back, drop, count, look, keepLook, GEMS, STARS };
};
