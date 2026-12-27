'use strict';
// Giving Stars back. Only for the admin: /refund shows the last payments, each with a button; then the bot asks once more. The gems of that payment are taken back,
// as far as the player still has them, and he gets a message.
const { InlineKeyboard } = require('grammy');
module.exports = function ({ bot, db, nameOf, isAdminId, keepNow, gemsOf, tell, onBack }) {
  const when = t => new Date(t + 5 * 3600e3).toISOString().slice(5, 16).replace(/(\d\d)-(\d\d)T/, '$2.$1 '), find = at => db.payments.find(x => String(x.at) === String(at)), busy = new Set();
  function list() {
    const P = db.payments.slice(-10).reverse(), kb = new InlineKeyboard(); if (!P.length) return { text: 'Nobody has paid with Stars yet.' };
    const can = P.filter(x => !x.back); for (const x of can) kb.text(`↩️ ${x.stars} ⭐ ${nameOf(x.uid).slice(0, 20)}, ${when(x.at)}`, `rf:${x.at}`).row();
    return { text: `The last payments (Tashkent time):\n\n${P.map(x => `${when(x.at)}  ${nameOf(x.uid)}: ${x.stars} ⭐ for ${what(x)}${x.back ? ' (given back)' : ''}`).join('\n')}${can.length ? '\n\nTap one to give the Stars back. I’ll ask once more before I do it.' : ''}`, kb: can.length ? kb : null };
  }
  const what = x => (x.pack === 'prem' ? 'a month of Premium' : gemsOf(x.pack) + ' gems');
  const left = x => Math.min(gemsOf(x.pack), Math.max(0, db.wallet[x.uid]?.gems || 0));   // of the gems he bought, how many he still has
  function done(x) {   // the payment is marked and the gems are taken back. Also when Telegram itself says so (refunded_payment)
    if (x.back) return x.took; const took = left(x); if (took) db.wallet[x.uid].gems -= took; db.payments[db.payments.indexOf(x)] = { ...x, back: Date.now(), took };
    onBack(x); keepNow(); tell(x.uid, x.stars, x.pack); return took;
  }
  bot.command('refund', (ctx, next) => { if (!isAdminId(ctx.from.id) || ctx.chat.type !== 'private') return next(); const v = list(); return ctx.reply(v.text, v.kb ? { reply_markup: v.kb } : {}); });
  bot.callbackQuery(/^rf([yn]?):(\d+)$/, async ctx => {
    ctx.answerCallbackQuery().catch(() => {}); if (!isAdminId(ctx.from.id)) return;
    const [, k, at] = ctx.match, x = find(at), show = (t, kb) => ctx.editMessageText(t, kb ? { reply_markup: kb } : {}).catch(() => {});
    if (k === 'n') { const v = list(); return show(v.text, v.kb); }
    if (!x) return show('I can’t find this payment any more.'); if (x.back) return show(`These ${x.stars} ⭐ were given back already.`);
    const who = `${nameOf(x.uid)} (ID ${x.uid})`, all = gemsOf(x.pack), n = left(x);
    if (!k) return show(`Give ${x.stars} ⭐ back to ${who}?\n\nPaid ${when(x.at)} for ${what(x)}.${x.pack === 'prem' ? ' Premium stops now and Telegram won’t take Stars for it again.' : ''} I take ${n} gems back${n < all ? ', he has spent the rest' : ''}.\nThis can’t be undone.`, new InlineKeyboard().text(`Yes, give ${x.stars} ⭐ back`, `rfy:${at}`).row().text('No', `rfn:${at}`));
    if (busy.has(at)) return; busy.add(at);
    try { await bot.api.refundStarPayment(Number(x.uid), x.charge); const g = done(find(at)); return show(`✅ ${x.stars} ⭐ went back to ${who}. ${g} gems were taken back.`); }
    catch (e) {
      const why = e.description || e.message; if (/ALREADY_REFUNDED/i.test(why)) { done(find(at)); return show(`These ${x.stars} ⭐ were given back already.`); }
      console.error('Refund:', why); return show(`❌ It didn’t work. Telegram says: ${String(why).slice(0, 200)}`);
    } finally { busy.delete(at); }
  });
  bot.on('message:refunded_payment', ctx => { const id = ctx.message.refunded_payment.telegram_payment_charge_id, x = db.payments.find(p => p.charge === id); if (x) done(x); });
};
