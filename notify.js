// What the bot sends to players, kept short: at most ONE message a day.
// Everything that can wait (cup and battle results, friend requests, duels, prizes, Fantasy) is collected with news() and goes out in
// one daily message, together with the streak reminder, today's match of the club the player follows and the next Fantasy deadline.
// On Mondays it comes with a picture of last week. Only live scores and line-ups (myteam.js) are sent on their own, to players who turned them on.
// /settings: on/off for each part, and the language. /stop and /remind turn everything off and on.
const { InputFile } = require('grammy');
module.exports = function ({ bot, db, store, save, profile, InlineKeyboard, WEBAPP_URL, today, streakNow, tgLang, share, weekInput, valid, HOUR }) {
  const KINDS = ['rem', 'res', 'fr', 'fan', 'week'], KEEP = 8;
  const T = {
    en: { daily: '⚽ Today’s 7 football questions are waiting. Can you find the rare answers?', streak: '🔥 Day {m} of your streak is waiting! Play today to keep your {n}-day streak going.', head: '⚽ Golazo today', weekh: '📸 Your week in Golazo: {p} points!', club: '🏟 {h} vs {a} is today at {t} ({c}).', btn: '▶ Play today', set: '⚙️ Settings',
      off: '🔕 All messages are off. Send /remind to turn them back on.', on: '🔔 Messages are on. You’ll get at most one a day. Choose what it includes in /settings.',
      title: '⚙️ <b>Settings</b>\n\nI send you <b>at most one message a day</b>. Tap to choose what it includes.', live: '\n\nLine-ups and the live score come on their own, during the match.', alloff: '⚙️ <b>Settings</b>\n\n🔕 All messages are off.',
      rem: 'Play reminder and streak', res: 'Results: cup, battles, prizes', fr: 'Friends: requests, duels, swaps', fan: 'Fantasy: deadlines and points', week: 'Weekly picture (Mondays)', n: 'My club: match today', f: 'My club: final score', l: 'My club: line-ups', v: 'My club: live score', pick: '⭐ Follow a club', none: '🔕 Turn everything off', all: '🔔 Turn messages on', saved: 'Saved',
      c: ['Open the game', 'Messages and language', 'Help and payments', 'Play in a Telegram group'] },
    ru: { daily: '⚽ 7 футбольных вопросов дня ждут тебя. Найдёшь редкие ответы?', streak: '🔥 День {m} твоей серии ждёт! Сыграй сегодня, чтобы серия из {n} дн. не прервалась.', head: '⚽ Golazo сегодня', weekh: '📸 Твоя неделя в Golazo: {p} очк.!', club: '🏟 {h} – {a} сегодня в {t} ({c}).', btn: '▶ Играть', set: '⚙️ Настройки',
      off: '🔕 Все сообщения выключены. Чтобы включить, отправь /remind.', on: '🔔 Сообщения включены: не больше одного в день. Что в нём будет, выбирай в /settings.',
      title: '⚙️ <b>Настройки</b>\n\nЯ присылаю <b>не больше одного сообщения в день</b>. Нажми, чтобы выбрать, что в нём будет.', live: '\n\nСоставы и live-счёт приходят отдельно, во время матча.', alloff: '⚙️ <b>Настройки</b>\n\n🔕 Все сообщения выключены.',
      rem: 'Напоминание и серия', res: 'Итоги: кубок, битвы, призы', fr: 'Друзья: заявки, дуэли, обмены', fan: 'Fantasy: дедлайны и очки', week: 'Картинка недели (по понедельникам)', n: 'Мой клуб: матч сегодня', f: 'Мой клуб: итог матча', l: 'Мой клуб: составы', v: 'Мой клуб: live-счёт', pick: '⭐ Следить за клубом', none: '🔕 Выключить всё', all: '🔔 Включить сообщения', saved: 'Сохранено',
      c: ['Открыть игру', 'Сообщения и язык', 'Помощь и оплата', 'Играть в группе Telegram'] },
    uz: { daily: '⚽ Bugungi 7 ta futbol savoli sizni kutmoqda. Noyob javoblarni topa olasizmi?', streak: '🔥 Seriyangizning {m}-kuni kutmoqda! {n} kunlik seriya uzilmasligi uchun bugun o‘ynang.', head: '⚽ Golazo bugun', weekh: '📸 Golazo’dagi haftangiz: {p} ochko!', club: '🏟 {h} – {a} bugun soat {t} da ({c}).', btn: '▶ O‘ynash', set: '⚙️ Sozlamalar',
      off: '🔕 Barcha xabarlar o‘chirildi. Yoqish uchun /remind yuboring.', on: '🔔 Xabarlar yoqildi: kuniga ko‘pi bilan bitta. Unda nima bo‘lishini /settings’da tanlang.',
      title: '⚙️ <b>Sozlamalar</b>\n\nMen <b>kuniga ko‘pi bilan bitta xabar</b> yuboraman. Unda nima bo‘lishini tanlash uchun bosing.', live: '\n\nTarkiblar va jonli hisob o‘yin paytida alohida keladi.', alloff: '⚙️ <b>Sozlamalar</b>\n\n🔕 Barcha xabarlar o‘chirilgan.',
      rem: 'Eslatma va seriya', res: 'Natijalar: kubok, janglar, sovrinlar', fr: 'Do‘stlar: so‘rov, duel, almashuv', fan: 'Fantasy: muddat va ochkolar', week: 'Hafta rasmi (dushanba)', n: 'Klubim: bugungi o‘yin', f: 'Klubim: yakuniy hisob', l: 'Klubim: tarkiblar', v: 'Klubim: jonli hisob', pick: '⭐ Klubni kuzatish', none: '🔕 Hammasini o‘chirish', all: '🔔 Xabarlarni yoqish', saved: 'Saqlandi',
      c: ['O‘yinni ochish', 'Xabarlar va til', 'Yordam va to‘lov', 'Telegram guruhida o‘ynash'] },
  };
  const L = l => T[l] || T.en, fill = (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => o[k] ?? m);
  const EXTRA = {};   // lines worked out when the message is sent: club(uid, p) from myteam.js, fan(uid, p) from fantasy.js, pred(uid, p) from predict.js; sent(uid, p) runs after it was sent

  // Something happened that can wait for the daily message. key: a newer item about the same thing replaces the old one
  function news(uid, kind, text, { btn, url, key } = {}) {
    const p = db.profile[uid]; if (!p?.chat || p.noRemind || p.banned || p.off?.[kind] || !text) return false;
    const list = (p.news || []).filter(x => !key || x.key !== key); list.push({ k: kind, t: String(text).slice(0, 400), ...(btn ? { b: btn, u: url } : {}), ...(key ? { key } : {}) });
    p.news = list.slice(-KEEP); save(); return true;
  }
  // the message for one player, or null when there is nothing to say
  function compose(uid, p) {
    const l = L(p.lang), off = p.off || {}, d = today(), monday = new Date().getUTCDay() === 1;
    const items = (p.news || []).filter(x => !off[x.k] && valid(uid, x)), played = p.last === d || !!db.scores[d]?.[uid], cutoff = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10), active = (p.seen || p.last || '') >= cutoff, st = streakNow(p);
    const lines = items.map(x => x.t); let club = null, fan = null;
    try { club = p.fav?.o?.n ? EXTRA.club?.(uid, p) : null; } catch {} try { fan = active && !off.fan ? EXTRA.fan?.(uid, p) : null; } catch {}
    let pred = null; try { pred = active ? EXTRA.pred?.(uid, p) : null; } catch (e) { console.error('Predictions line:', e.message); }
    if (pred?.res && !off.res) lines.push(pred.res); else if (pred) pred.res = null; if (pred?.rem && !off.rem) lines.push(pred.rem); else if (pred) pred.rem = null;
    if (club) lines.push(fill(l.club, club)); if (fan) lines.push(fan.t);
    const week = monday && !off.week && active ? weekInput(uid, true) : null, rem = !played && active && !off.rem;
    if (!lines.length && !rem && !week) return null;
    const top = rem ? (st >= 2 ? fill(l.streak, { n: st, m: st + 1 }) : l.daily) : week ? null : l.head;
    const text = [week && fill(l.weekh, { p: week.d.total }), top, ...lines].filter(Boolean).join('\n\n');
    const kb = new InlineKeyboard().webApp(l.btn, WEBAPP_URL), seen = new Set();
    for (const x of [...items, ...(pred?.res || pred?.rem ? [pred] : []), ...(fan?.u ? [{ b: fan.b, u: fan.u }] : [])]) if (x.b && x.u && !seen.has(x.u) && seen.size < 3) { seen.add(x.u); kb.row().webApp(x.b, x.u); }
    return { text, kb, week };
  }
  let pics = 0;
  async function send(uid, m) {
    if (m.week && share.ok() && pics < 300) {
      try { pics++; const f = await share.fileFor((await share.make(m.week)) + '.jpg'); if (f) return await bot.api.sendPhoto(uid, new InputFile(f), { caption: m.text.slice(0, 1020), reply_markup: m.kb }); }
      catch (e) { if (e.error_code) throw e; console.warn('Weekly picture:', e.message); }
    }
    return bot.api.sendMessage(uid, m.text.slice(0, 4000), { reply_markup: m.kb, link_preview_options: { is_disabled: true } });
  }
  // ---------- sending to many players ----------
  // Telegram allows about 30 messages a second for the whole bot. Everything sent to many players goes through here: 25 a second at most,
  // several on their way at once, and when Telegram says "slow down" everybody waits and the message is sent again, not lost.
  const GAP = 40; let slot = 0, hold = 0;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function turn() { for (;;) { const now = Date.now(); if (now < hold) { await wait(hold - now + 20); continue; } slot = Math.max(slot + GAP, now); if (slot > now) await wait(slot - now); if (Date.now() < hold) continue; return; } }
  async function one(fn) {   // tries until it is sent, or until it can't be (blocked the bot, wrong message)
    for (let k = 0, net = 0; ; k++) {
      await turn();
      try { return await fn(); } catch (e) {
        if (e.error_code === 429 && k < 8) { hold = Math.max(hold, Date.now() + ((e.parameters?.retry_after || 3) + .5) * 1000); continue; }
        if ((!e.error_code || e.error_code >= 500) && net++ < 2) { await wait(1500 * net); continue; }   // Telegram or the network hiccuped
        throw e;
      }
    }
  }
  async function bulk(list, fn, lanes = 8) { let i = 0; await Promise.all(Array.from({ length: Math.min(lanes, list.length) }, async () => { while (i < list.length) { const x = list[i++]; await fn(x, i); } })); }

  // ---------- the daily message ----------
  // db.rem remembers how far today's round has come, so after a restart it goes on from there. It never runs into the night: it stops 8 hours after it began.
  let busy = false;
  async function sendDaily(byClock) {
    const d = today(); if (busy || db.reminded === d) return 0; busy = true; pics = 0; let sent = 0, failed = 0;
    try {
      if (db.rem?.d !== d) db.rem = { d, at: '', q: [] }; const from = db.rem.at, left = new Set(db.rem.q || []), ids = [], t0 = Date.now(), line = new Set(left);   // q: taken, but still waiting in line to be sent
      const note = at => { db.rem = { d, at: at > db.rem.at ? at : db.rem.at, q: [...line] }; };
      store.scan('profile', (id, p) => { if ((id > from || left.has(id)) && p.chat && !p.noRemind && !p.banned && p.dg !== d) ids.push(id); }); ids.sort();
      save(); if (ids.length) console.log(`Daily messages: ${ids.length} players${from ? ' left' : ''}`);
      let stop = false;
      await bulk(ids, async (id, i) => {
        if (stop || today() !== d || (byClock && new Date().getUTCHours() >= HOUR + 8)) { stop = true; return; }
        const p = db.profile[id]; if (!p) return;
        let m = null; try { m = compose(id, p); } catch (e) { console.error('Daily message:', e.message); }
        if (m) line.add(id); else line.delete(id); note(id);
        if (!m) { if (p.news?.length) { delete p.news; save(); } if (i % 200 === 0) await wait(0); return; }
        try { await one(() => { if (line.delete(id)) note(id); return send(id, m); }); sent++; const q = db.profile[id]; if (q?.news) delete q.news; EXTRA.sent?.(id, q); }
        catch (e) { if (e.error_code === 403) { const q = db.profile[id]; if (q) { q.chat = false; delete q.news; } } else { failed++; if (failed < 6) console.error('Daily message:', e.description || e.message); } }
        save();
      });
      if (!stop) db.reminded = d; save(); if (ids.length) console.log(`Daily messages sent: ${sent}/${ids.length} in ${Math.round((Date.now() - t0) / 1000)} s${failed ? `, ${failed} failed` : ''}`);
      EXTRA.done?.({ sent, failed, of: ids.length, sec: Math.round((Date.now() - t0) / 1000) });
    } finally { busy = false; }
    return sent;
  }
  const due = () => { const h = new Date().getUTCHours(); return h >= HOUR && h < HOUR + (db.rem?.d === today() ? 8 : 3); };
  setInterval(() => { if (due()) sendDaily(true).catch(e => console.error('Daily messages:', e.message)); }, 5 * 60 * 1000).unref?.();
  setTimeout(() => { if (due() && db.rem?.d === today()) sendDaily(true).catch(e => console.error('Daily messages:', e.message)); }, 20e3).unref?.();   // restarted in the middle: go on soon

  // ---------- /settings ----------
  function panel(p) {
    const l = L(p.lang), kb = new InlineKeyboard(), box = on => (on ? '✅ ' : '⬜️ ');
    if (!p.noRemind) {
      for (const k of KINDS) kb.text(box(!p.off?.[k]) + l[k], 's:' + k).row();
      if (p.fav?.t) for (const k of ['n', 'f', 'l', 'v']) kb.text(box(!!p.fav.o?.[k]) + l[k], 's:c' + k).row(); else kb.webApp(l.pick, `${WEBAPP_URL}?myteam=1`).row();
    }
    for (const [k, n] of [['en', 'English'], ['ru', 'Русский'], ['uz', 'O‘zbekcha']]) kb.text((p.lang === k ? '• ' : '') + n, 's:l' + k);
    kb.row().text(p.noRemind ? l.all : l.none, 's:all');
    return { text: p.noRemind ? l.alloff : l.title + (p.fav?.t ? l.live : ''), kb };
  }
  const mine = ctx => { const isNew = !db.profile[ctx.from.id], p = profile(ctx.from.id); if (isNew || !p.lang) p.lang = tgLang(ctx.from.language_code); return p; };   // a first contact answers in the phone's language
  bot.command('settings', ctx => { const p = mine(ctx); p.chat = true; save(); const v = panel(p); return ctx.reply(v.text, { parse_mode: 'HTML', reply_markup: v.kb }); });
  bot.callbackQuery(/^s:(\w+)$/, async ctx => {
    const p = profile(ctx.from.id), k = ctx.match[1];
    if (k === 'all') p.noRemind = !p.noRemind;
    else if (KINDS.includes(k)) { p.off ||= {}; if (p.off[k]) delete p.off[k]; else p.off[k] = 1; if (!Object.keys(p.off).length) delete p.off; }
    else if (/^c[nflv]$/.test(k) && p.fav?.t) (p.fav.o ||= {})[k[1]] = !p.fav.o[k[1]];
    else if (/^l(en|ru|uz)$/.test(k)) p.lang = k.slice(1);
    save(); const v = panel(p); ctx.answerCallbackQuery({ text: L(p.lang).saved }).catch(() => {});
    return ctx.editMessageText(v.text, { parse_mode: 'HTML', reply_markup: v.kb }).catch(() => {});
  });
  bot.command('stop', ctx => { const p = mine(ctx); p.noRemind = true; save(); return ctx.reply(L(p.lang).off); });
  bot.command('remind', ctx => { const p = mine(ctx); p.noRemind = false; p.chat = true; save(); return ctx.reply(L(p.lang).on); });
  const setCommands = () => Promise.all(Object.entries(T).map(([l, x]) => bot.api.setMyCommands(['start', 'settings', 'support', 'play'].map((c, i) => ({ command: c, description: x.c[i] })), { scope: { type: 'all_private_chats' }, ...(l === 'en' ? {} : { language_code: l }) }))).catch(e => console.error('Commands:', e.message));
  return { bulk, one, mine, news, compose, send, sendDaily, panel, EXTRA, T, setCommands };
};
