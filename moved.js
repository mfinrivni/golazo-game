'use strict';
// The game has moved to a bot with a new name. The old bot (OLD_BOT_TOKEN) stays alive only to show the way:
//  - whatever somebody writes to it, presses in it or opens from it, it answers with a button to the new bot. What stood behind "?start=" goes along, so old invites and adverts keep working
//  - /moved (admin, in the new bot) writes once to everybody who used the old bot and hasn't opened the new one yet. Only the old bot can do that: a new bot may not write first
//  - payments and Premium started in the old bot still count, and Stars paid there can still be given back
// Without OLD_BOT_TOKEN nothing of this happens. Players, coins and clubs stay: a person has the same Telegram number in every bot.
const crypto = require('crypto');
const { Bot, InlineKeyboard, webhookCallback } = require('grammy');
const T = {
  en: { pm: '📣 <b>Golazo Daily has moved to a new bot!</b>\n\nYour coins, club and cards are all there, nothing is lost.\n\n👇 Open it and press Start: @{b}', open: '▶️ Open the new bot', short: 'We have moved to @{b}', gr: '📣 <b>Golazo Daily has moved to a new bot:</b> @{b}\n\nAdd it to this group and the games go on. The table of winners is kept.', add: '➕ Add to the group', about: '📣 Golazo Daily has moved to a new bot: @{b}', page: '📣 Golazo Daily has moved to a new bot!\n\nOpen @{b} and press Start. Your coins, club and cards are all there.' },
  ru: { pm: '📣 <b>Golazo Daily переехал в новый бот!</b>\n\nТвои монеты, клуб и карточки на месте, ничего не пропало.\n\n👇 Открой его и нажми Start: @{b}', open: '▶️ Открыть новый бот', short: 'Мы переехали: @{b}', gr: '📣 <b>Golazo Daily переехал в новый бот:</b> @{b}\n\nДобавьте его в группу, и игры продолжатся. Таблица победителей сохранится.', add: '➕ Добавить в группу', about: '📣 Golazo Daily переехал в новый бот: @{b}', page: '📣 Golazo Daily переехал в новый бот!\n\nОткрой @{b} и нажми Start. Твои монеты, клуб и карточки на месте.' },
  uz: { pm: '📣 <b>Golazo Daily yangi botga ko‘chdi!</b>\n\nTangalaringiz, klubingiz va kartalaringiz joyida, hech narsa yo‘qolmadi.\n\n👇 Uni oching va Start tugmasini bosing: @{b}', open: '▶️ Yangi botni ochish', short: 'Biz ko‘chdik: @{b}', gr: '📣 <b>Golazo Daily yangi botga ko‘chdi:</b> @{b}\n\nUni guruhga qo‘shing, o‘yinlar davom etadi. G‘oliblar jadvali saqlanadi.', add: '➕ Guruhga qo‘shish', about: '📣 Golazo Daily yangi botga ko‘chdi: @{b}', page: '📣 Golazo Daily yangi botga ko‘chdi!\n\n@{b} ni oching va Start tugmasini bosing. Tangalaringiz, klubingiz va kartalaringiz joyida.' },
};
const idOf = token => String(token || '').split(':')[0], AGAIN = 3;   // AGAIN: days before the same person may be told again
const signs = token => (token ? crypto.createHmac('sha256', 'WebAppData').update(token).digest() : null);

module.exports = function ({ bot, token, old: OLD, to, db, store, save, keepNow, isAdminId, tgLang, today, getNotify, hook, onPay, onCheckout }) {
  OLD = String(OLD || '').trim(); to = String(to || '');
  const now = idOf(token), was = db.botId || (OLD && idOf(OLD) !== now ? idOf(OLD) : now);
  if (was !== now) {   // the first start with the new bot: it can't write to anybody yet, and it doesn't know the pictures and stickers of the old one
    const ids = []; store.scan('profile', (id, p) => { if (p.chat) ids.push(id); });
    for (const id of ids) { const p = db.profile[id]; p.oc = 1; delete p.chat; }
    for (const G of Object.values(db.groups || {})) { if (!G.out) G.oc = 1; G.out = today(); delete G.qd; delete G.idle; }
    db.stickers = {}; db.wpic = {}; delete db.about; console.log(`New bot: ${ids.length} players and ${Object.values(db.groups || {}).filter(G => G.oc).length} groups are still with the old one`);
  }
  if (db.botId !== now) { db.botId = now; keepNow(); }
  if (!OLD || idOf(OLD) === now) return null;

  const old = new Bot(OLD), langOf = u => { const l = db.profile[u?.id]?.lang; return T[l] ? l : tgLang(u?.language_code); }, tx = (l, k) => T[l][k].replaceAll('{b}', to), S = String;
  const link = (m = '') => `https://t.me/${to}?start=${/^[\w-]{1,64}$/.test(m) ? m : 'moved'}`, kb = (l, m) => new InlineKeyboard().url(T[l].open, link(m)), H = { parse_mode: 'HTML', link_preview_options: { is_disabled: true } };
  const gkb = l => new InlineKeyboard().url(T[l].add, `https://t.me/${to}?startgroup=play`), said = new Map();

  // ---------- what the old bot still does ----------
  if (onCheckout) old.on('pre_checkout_query', onCheckout);
  if (onPay) old.on('message:successful_payment', onPay);   // Premium started in the old bot is paid there every month
  old.on('callback_query', async ctx => { const l = langOf(ctx.from); await ctx.answerCallbackQuery({ text: tx(l, 'short'), show_alert: true }).catch(() => {}); if (ctx.chat?.type === 'private') await ctx.reply(tx(l, 'pm'), { ...H, reply_markup: kb(l) }).catch(() => {}); });
  old.on('inline_query', ctx => { const l = langOf(ctx.from); return ctx.answerInlineQuery([{ type: 'article', id: 'moved', title: tx(l, 'short'), input_message_content: { message_text: tx(l, 'about') }, reply_markup: { inline_keyboard: [[{ text: T[l].open, url: link('ref_' + ctx.from.id) }]] } }], { cache_time: 300, is_personal: true }).catch(() => {}); });
  old.on('message', ctx => {
    const l = langOf(ctx.from), text = ctx.message.text || '';
    if (ctx.chat.type === 'private') { if (ctx.message.refunded_payment) return; const m = /^\/start(?:@\w+)?\s+(\S+)/.exec(text); return ctx.reply(tx(l, 'pm'), { ...H, reply_markup: kb(l, m?.[1]) }).catch(() => {}); }
    if (!text.startsWith('/')) return; const G = db.groups?.[ctx.chat.id]; if (G && !G.out) return old.api.leaveChat(ctx.chat.id).catch(() => {});   // the new bot is here already: two bots would answer every command
    if (Date.now() - (said.get(ctx.chat.id) || 0) < 36e5) return;   // in a group: only when a command was meant for us, once an hour
    said.set(ctx.chat.id, Date.now()); const gl = T[G?.lang] ? G.lang : l; return ctx.reply(tx(gl, 'gr'), { ...H, reply_markup: gkb(gl) }).catch(() => {});
  });
  old.catch(e => console.error('Old bot:', e.message));

  // Somebody opened the game with a button of the old bot: he can play, and gets the way to the new bot, once a day and 3 times at most
  function seen(user) {
    const p = db.profile[user.id]; if (!p || p.chat || p.on?.d === today() || (p.on?.n || 0) >= 3) return; p.on = { d: today(), n: (p.on?.n || 0) + 1 }; p.oc = 1; save();
    const l = langOf(user); old.api.sendMessage(user.id, tx(l, 'pm'), { ...H, reply_markup: kb(l) }).catch(() => {});
  }
  // Pressed Start in the new bot
  const came = p => { if (!p.oc && !p.on) return; delete p.oc; delete p.on; delete p.om; db.movedIn = (db.movedIn || 0) + 1; };

  // Stars paid in the old bot can only be given back (or the subscription stopped) by the old bot
  bot.api.config.use(async (prev, method, payload, signal) => {
    if (method !== 'refundStarPayment' && method !== 'editUserStarSubscription') return prev(method, payload, signal);
    const r = await prev(method, payload, signal); if (r.ok || /ALREADY/i.test(r.description || '')) return r;
    try { return { ok: true, result: await old.api.raw[method](payload) }; } catch (e) { return /ALREADY/i.test(e.description || '') ? { ok: false, error_code: e.error_code || 400, description: e.description } : r; }
  });

  // ---------- /moved ----------
  let busy = false; const day = 864e5, fresh = x => x && Date.now() - x < AGAIN * day;
  const waiting = () => { const ids = []; let later = 0; store.scan('profile', (id, p) => { if (!p.oc || p.chat || p.banned) return; if (fresh(p.om)) later++; else ids.push(id); }); const gr = Object.entries(db.groups || {}).filter(([, G]) => G.oc && G.out && !fresh(G.om)).map(([id]) => id); return { ids, gr, later }; };
  bot.command('moved', (ctx, next) => {
    if (!isAdminId(ctx.from.id) || ctx.chat.type !== 'private') return next();
    const w = waiting(), head = `📣 The game moved from the old bot to @${to}.\n\nCame to the new bot: ${db.movedIn || 0}\nStill with the old bot: ${w.ids.length + w.later} players, ${w.gr.length} groups`;
    if (busy) return ctx.reply(head + '\n\nI’m writing to them now.');
    if (!w.ids.length && !w.gr.length) return ctx.reply(head + (w.later ? `\n\n${w.later} of them were told in the last ${AGAIN} days. After that you can write again.` : ''));
    return ctx.reply(`${head}\n\nThe old bot can write “We moved” with a button to ${w.ids.length} players and ${w.gr.length} groups. Send it now?`, { reply_markup: new InlineKeyboard().text(`Yes, write to ${w.ids.length} players`, 'mv:y').row().text('No', 'mv:n') });
  });
  bot.callbackQuery(/^mv:([yn])$/, async ctx => {
    ctx.answerCallbackQuery().catch(() => {}); if (!isAdminId(ctx.from.id)) return; const show = t => ctx.editMessageText(t).catch(() => {});
    if (ctx.match[1] === 'n') return show('OK, nothing was sent. /moved shows this again.'); if (busy) return; busy = true;
    const w = waiting(), N = getNotify(); let ok = 0, gone = 0, g = 0; show(`Writing to ${w.ids.length} players and ${w.gr.length} groups…`);
    (async () => {
      await N.bulk(w.ids, async id => {
        const p = db.profile[id]; if (!p || p.chat) return; const l = T[p.lang] ? p.lang : 'en'; p.om = Date.now();
        try { await N.one(() => old.api.sendMessage(id, tx(l, 'pm'), { ...H, reply_markup: kb(l) })); ok++; } catch (e) { if (e.error_code === 403) { gone++; delete db.profile[id].oc; } else delete db.profile[id].om; }
      });
      for (const id of w.gr) { const G = db.groups[id]; if (!G) continue; const l = T[G.lang] ? G.lang : 'en'; G.om = Date.now(); try { await N.one(() => old.api.sendMessage(id, tx(l, 'gr'), { ...H, ...(G.thread ? { message_thread_id: G.thread } : {}), reply_markup: gkb(l) })); g++; } catch { delete G.oc; } }
      save(); bot.api.sendMessage(ctx.from.id, `✅ The old bot wrote to ${ok} players and ${g} groups.${gone ? ` ${gone} had blocked it.` : ''}`).catch(() => {});
    })().catch(e => console.error('Moved:', e.message)).finally(() => { busy = false; });
  });

  // ---------- start ----------
  async function page() {   // the old bot's own page says where we are, and its Play button goes away
    const v = to + ':1'; if (db.oldPage === v) return;
    for (const [c, l] of [['', 'en'], ['ru', 'ru'], ['be', 'ru'], ['uk', 'ru'], ['kk', 'ru'], ['ky', 'ru'], ['uz', 'uz']]) {
      const o = c ? { language_code: c } : {}; await old.api.setMyShortDescription(tx(l, 'about'), o); await old.api.setMyDescription(tx(l, 'page'), o);
      for (const scope of [undefined, { type: 'all_private_chats' }, { type: 'all_group_chats' }]) await old.api.deleteMyCommands({ ...(scope ? { scope } : {}), ...o });
    }
    await old.api.setChatMenuButton({ menu_button: { type: 'commands' } }); db.oldPage = v; save(); console.log('The old bot’s page points to @' + to);
  }
  const UP = ['message', 'pre_checkout_query', 'callback_query', 'inline_query'], bad = e => console.error('Old bot (OLD_BOT_TOKEN):', e.description || e.message), say = () => { console.log('The old bot shows the way to @' + to); page().catch(bad); };
  if (hook) { const at = '/tg/' + crypto.createHash('sha256').update(OLD).digest('hex').slice(0, 24), secret = crypto.createHash('sha256').update('hook:' + OLD).digest('hex').slice(0, 48); hook.app.post(at, webhookCallback(old, 'express', { secretToken: secret })); old.init().then(() => old.api.setWebhook(hook.base + at, { allowed_updates: UP, secret_token: secret })).then(say, bad); }
  else old.start({ allowed_updates: UP, onStart: say }).catch(bad);
  return { seen, came, old };
};
module.exports.signs = signs; module.exports.idOf = idOf;
