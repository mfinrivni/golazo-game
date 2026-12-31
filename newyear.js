'use strict';
// The New Year post: at 00:00 on 1 January, on each player's own clock, a picture (pics/newyear-*.jpg) with a button that opens the New Year pack.
// The pack (PACKS.newyear in server.js) waits until the end of 7 January: also in the shop, and a window in the game shows it to those who didn't get the post.
// Everybody who was here before 2027 gets it once. Who hasn't got the 3 days of Premium yet (holiday.js) gets them in the same post.
// In the profile: nym = the post was sent, nyw = the window was shown, nyo = the pack was opened. After 8 January this file does nothing and can go.
const path = require('path'), { InputFile } = require('grammy');
const FROM = Date.UTC(2027, 0, 1), TO = Date.UTC(2027, 0, 8), M = 60e3, H = 3600e3, DAYS = 3;   // midnight in the player's own time: these moments minus his time zone
const T = {
  en: { t: '<b>🎄 Happy New Year!</b>\n\nMay 2027 bring you health, luck and a lot of goals ⚽\n\n🎁 Here is a New Year pack for you. Who is inside? Open it by 7\u00a0January and find out.', p: '👑 One more gift: 3 days of Golazo Premium. It is on now.', b: '🎁 Open the pack' },
  ru: { t: '<b>🎄 С Новым годом!</b>\n\nПусть 2027 год принесёт тебе здоровье, удачу и много голов ⚽\n\n🎁 Дарим тебе новогодний пак. Кто внутри? Открой его до 7\u00a0января и узнай.', p: '👑 И ещё подарок: 3 дня Golazo Premium. Он уже включён.', b: '🎁 Открыть пак' },
  uz: { t: '<b>🎄 Yangi yilingiz muborak!</b>\n\n2027-yil sizga sog‘lik, omad va ko‘p gol olib kelsin ⚽\n\n🎁 Sizga Yangi yil paketini sovg‘a qilamiz. Ichida kim bor? 7\u2011yanvargacha oching va bilib oling.', p: '👑 Yana bir sovg‘a: 3 kunlik Golazo Premium. U hozir yoqildi.', b: '🎁 Paketni ochish' },
};
module.exports = function ({ bot, db, store, save, NOTIFY, HOL, InlineKeyboard, WEBAPP_URL, isAdminId, count = () => {} }) {
  const tzOf = p => (Number.isFinite(p.tz) ? p.tz : Number.isFinite(p.fav?.z) ? p.fav.z : 300), local = p => Date.now() + tzOf(p) * M, langOf = p => (T[p.lang] ? p.lang : 'en');
  const mine = p => !!p && !p.banned && !p.nyo && !(p.since >= '2027-01-01');
  const ready = uid => { const p = db.profile[uid]; return mine(p) && local(p) >= FROM && local(p) < TO; };
  const state = uid => { const p = db.profile[uid]; return ready(uid) ? 1 : mine(p) && local(p) < FROM ? 2 : undefined; };   // for the page: 1 = it can be opened, 2 = not yet
  const opened = uid => { db.profile[uid].nyo = 1; count('nyo'); save(); };
  function home(uid) {   // the window in the game, once. A Premium gift of the same moment goes into the same window
    const p = db.profile[uid]; if (!ready(uid) || p.nyw) return; p.nyw = 1;
    const l = p.pop || [], h = l.find(x => x.k === 'hol'); p.pop = [...l.filter(x => x !== h), { k: 'ny', ...(h ? { d: h.d } : {}) }].slice(-4); save();
  }
  // ---------- the post ----------
  const PIC = {}, file = l => PIC[l] || new InputFile(path.join(__dirname, 'pics', `newyear-${l}.jpg`));   // the picture goes up once for each language, then Telegram has it
  async function send(uid, l, prem) {
    const x = T[l], text = x.t + (prem ? '\n\n' + x.p : ''), kb = new InlineKeyboard().webApp(x.b, `${WEBAPP_URL}?pack=ny`);
    try { const r = await bot.api.sendPhoto(uid, file(l), { caption: text, parse_mode: 'HTML', reply_markup: kb }); PIC[l] ||= r?.photo?.at(-1)?.file_id; return r; }
    catch (e) { if (e.error_code !== 400) throw e; console.warn('New Year picture:', e.description); return bot.api.sendMessage(uid, text, { parse_mode: 'HTML', reply_markup: kb }); }
  }
  const okHour = p => { const h = (local(p) - FROM) / H; return (h >= 0 && h < 2) || (h >= 9 && h < 22); };   // midnight; if the server was off then: until 2:00, or the next day from 9:00
  const wants = p => p?.chat && !p.noRemind && !p.nym && mine(p) && okHour(p);
  let last = 0, busy = false;
  async function tick() {
    const now = Date.now(), q = Math.floor(now / (15 * M)); if (busy || q === last || now < FROM - 14.1 * H || now > FROM + 36 * H) return 0;   // time zones begin at whole quarters of an hour
    busy = true; let n = 0;
    try {
      const L = {}; await store.scanSlow('profile', (id, p) => { if (wants(p)) (L[langOf(p)] ||= []).push(id); }); last = q;
      const post = async id => {
        const p = db.profile[id]; if (!wants(p)) return; const l = langOf(p);
        try { let prem; await NOTIFY.one(() => { const v = db.profile[id]; if (v) v.nym = 1; prem ??= HOL.give(id, true); save(); return send(id, l, prem); }, true); n++; count('nym'); }
        catch (e) { const v = db.profile[id]; if (v && e.error_code === 403) v.chat = false; else if (v && !e.error_code) delete v.nym; console.error('New Year post:', e.description || e.message); save(); }   // no network: again in a quarter of an hour
      };
      for (const l of Object.keys(L)) { let i = 0; while (i < L[l].length && !PIC[l]) await post(L[l][i++]); await NOTIFY.rush(L[l].slice(i), post); }
      if (n) console.log(`New Year post sent to ${n} players`);
    } finally { busy = false; } return n;
  }
  if (Date.now() < FROM + 36 * H) setInterval(() => tick().catch(e => console.error('New Year post:', e.message)), 5e3).unref?.();
  bot.command('newyear', (ctx, next) => (isAdminId(ctx.from.id) ? send(ctx.from.id, langOf(db.profile[ctx.from.id] || {})).catch(e => ctx.reply(e.description || e.message)) : next()));   // the admin sees the post before the others do
  return { ready, state, home, opened, tick };
};
