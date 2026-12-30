// What the bot sends to players, kept short: usually ONE message a day, more only when there is a reason (line-ups, a deadline, the Saturday game).
// (Saturdays at 21:00 there is an invitation to a game with friends, weekgame.js. The daily message waits for it, unless a deadline or a match can't: then there are two.)
// Everything that can wait (cup and battle results, friend requests, duels, prizes, Fantasy) is collected with news() and goes out in
// one daily message, sent at the hour the player usually plays, together with the streak reminder, today's match of the club the player follows and the next Fantasy deadline.
// On Mondays it comes with a picture of last week. Only live scores and line-ups (myteam.js) are sent on their own, to players who turned them on.
// /settings: on/off for each part, and the language. /stop and /remind turn everything off and on.
const { InputFile } = require('grammy');
module.exports = function ({ bot, db, store, save, profile, InlineKeyboard, WEBAPP_URL, today, streakNow, tgLang, share, weekInput, valid, HOUR }) {
  const KINDS = ['rem', 'res', 'fr', 'fan', 'week'], KEEP = 8;
  const T = {
    en: { daily: '⚽ Today’s 7 football questions are waiting. Can you find the rare answers?', streak: '🔥 Day {m} of your streak is waiting! Play today to keep your {n}-day streak going.', head: '⚽ Golazo today', weekh: '📸 Your week in Golazo: {p} points!', club: '🏟 {h} vs {a} is today at {t} ({c}).', btn: '▶ Play today', set: '⚙️ Settings',
      off: '🔕 All messages are off. Send /remind to turn them back on.', on: '🔔 Messages are on. You’ll usually get one a day. Choose what it includes in /settings.',
      title: '⚙️ <b>Settings</b>\n\nI usually send you <b>one message a day</b>, at the time you play. On Saturdays at 21:00 there is also a game with friends. Tap to choose what it includes.', live: '\n\nThe line-ups with the live board come on their own, just before the match.', alloff: '⚙️ <b>Settings</b>\n\n🔕 All messages are off.',
      rem: 'Play reminder and streak', res: 'Results: cup, battles, prizes', fr: 'Friends: requests, duels, games', fan: 'Fantasy: deadlines and points', week: 'Weekly picture (Mondays)', n: 'My club: match today', f: 'My club: final score', l: 'My club: line-ups and live board', pick: '⭐ Follow a club', none: '🔕 Turn everything off', all: '🔔 Turn messages on', saved: 'Saved',
      c: ['Open the game', 'Messages and language', 'Help and payments', 'Play in a Telegram group'] },
    ru: { daily: '⚽ 7 футбольных вопросов дня ждут тебя. Найдёшь редкие ответы?', streak: '🔥 День {m} твоей серии ждёт! Сыграй сегодня, чтобы серия из {n} дн. не прервалась.', head: '⚽ Golazo сегодня', weekh: '📸 Твоя неделя в Golazo: {p} очк.!', club: '🏟 {h} – {a} сегодня в {t} ({c}).', btn: '▶ Играть', set: '⚙️ Настройки',
      off: '🔕 Все сообщения выключены. Чтобы включить, отправь /remind.', on: '🔔 Сообщения включены: обычно одно в день. Что в нём будет, выбирай в /settings.',
      title: '⚙️ <b>Настройки</b>\n\nОбычно я присылаю <b>одно сообщение в день</b>, в то время, когда ты играешь. По субботам в 21:00 ещё и игра с друзьями. Нажми, чтобы выбрать, что в нём будет.', live: '\n\nСоставы с кнопкой «Матч онлайн» приходят отдельно, прямо перед матчем.', alloff: '⚙️ <b>Настройки</b>\n\n🔕 Все сообщения выключены.',
      rem: 'Напоминание и серия', res: 'Итоги: кубок, битвы, призы', fr: 'Друзья: заявки, дуэли, игры', fan: 'Fantasy: дедлайны и очки', week: 'Картинка недели (по понедельникам)', n: 'Мой клуб: матч сегодня', f: 'Мой клуб: итог матча', l: 'Мой клуб: составы и матч онлайн', pick: '⭐ Следить за клубом', none: '🔕 Выключить всё', all: '🔔 Включить сообщения', saved: 'Сохранено',
      c: ['Открыть игру', 'Сообщения и язык', 'Помощь и оплата', 'Играть в группе Telegram'] },
    uz: { daily: '⚽ Bugungi 7 ta futbol savoli sizni kutmoqda. Noyob javoblarni topa olasizmi?', streak: '🔥 Seriyangizning {m}-kuni kutmoqda! {n} kunlik seriya uzilmasligi uchun bugun o‘ynang.', head: '⚽ Golazo bugun', weekh: '📸 Golazo’dagi haftangiz: {p} ochko!', club: '🏟 {h} – {a} bugun soat {t} da ({c}).', btn: '▶ O‘ynash', set: '⚙️ Sozlamalar',
      off: '🔕 Barcha xabarlar o‘chirildi. Yoqish uchun /remind yuboring.', on: '🔔 Xabarlar yoqildi: odatda kuniga bitta. Unda nima bo‘lishini /settings’da tanlang.',
      title: '⚙️ <b>Sozlamalar</b>\n\nOdatda <b>kuniga bitta xabar</b> yuboraman, siz o‘ynaydigan vaqtda. Shanba kuni soat 21:00 da do‘stlar bilan o‘yin ham bo‘ladi. Unda nima bo‘lishini tanlash uchun bosing.', live: '\n\nTarkiblar va jonli tablo o‘yindan oldin alohida keladi.', alloff: '⚙️ <b>Sozlamalar</b>\n\n🔕 Barcha xabarlar o‘chirilgan.',
      rem: 'Eslatma va seriya', res: 'Natijalar: kubok, janglar, sovrinlar', fr: 'Do‘stlar: so‘rov, duel, o‘yinlar', fan: 'Fantasy: muddat va ochkolar', week: 'Hafta rasmi (dushanba)', n: 'Klubim: bugungi o‘yin', f: 'Klubim: yakuniy hisob', l: 'Klubim: tarkiblar va jonli tablo', pick: '⭐ Klubni kuzatish', none: '🔕 Hammasini o‘chirish', all: '🔔 Xabarlarni yoqish', saved: 'Saqlandi',
      c: ['O‘yinni ochish', 'Xabarlar va til', 'Yordam va to‘lov', 'Telegram guruhida o‘ynash'] },
  };
  const L = l => T[l] || T.en, fill = (s, o) => s.replace(/\{(\w+)\}/g, (m, k) => (k in o ? o[k] ?? '' : m));
  const EXTRA = {};   // lines worked out when the message is sent: club(uid, p) from myteam.js, fan(uid, p) from fantasy.js, pred(uid, p) from predict.js; sent(uid, p) runs after it was sent

  // Something happened that can wait for the daily message. key: a newer item about the same thing replaces the old one
  function news(uid, kind, text, { btn, url, key } = {}) {
    const p = db.profile[uid]; if (!p?.chat || p.noRemind || p.banned || p.off?.[kind] || !text) return false;
    const list = (p.news || []).filter(x => !key || x.key !== key); list.push({ k: kind, t: String(text).slice(0, 400), ...(btn ? { b: btn, u: url } : {}), ...(key ? { key } : {}) });
    p.news = list.slice(-KEEP); save(); return true;
  }
  // the message for one player, or null when there is nothing to say
  // mode: 'day' = without the Saturday game, 'game' = nothing but the game, else everything together
  const gameOf = p => { const cut = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10); return !p.off?.fr && (p.seen || p.last || '') >= cut && !EXTRA.gift?.(p) && EXTRA.game?.(p) || null; };
  function compose(uid, p, mode) {
    if (mode === 'game') { const g = gameOf(p); return g && { text: g.t, kb: new InlineKeyboard().webApp(g.b, g.u), game: g }; }
    const l = L(p.lang), off = p.off || {}, d = today(), monday = new Date().getUTCDay() === 1;
    const items = (p.news || []).filter(x => !off[x.k] && valid(uid, x)), played = p.last === d || !!db.scores[d]?.[uid], cutoff = new Date(Date.now() - 14 * 864e5).toISOString().slice(0, 10), active = (p.seen || p.last || '') >= cutoff, st = streakNow(p);
    const lines = items.map(x => x.t); let club = null, fan = null;
    try { club = p.fav?.o?.n ? EXTRA.club?.(uid, p) : null; } catch {} try { fan = active && !off.fan ? EXTRA.fan?.(uid, p) : null; } catch {}
    let pred = null; try { pred = active ? EXTRA.pred?.(uid, p) : null; } catch (e) { console.error('Predictions line:', e.message); }
    if (pred?.res && !off.res) lines.push(pred.res); else if (pred) pred.res = null; if (pred?.rem && !off.rem) lines.push(pred.rem); else if (pred) pred.rem = null;
    if (club) lines.push(fill(l.club, club)); if (fan) lines.push(fan.t);
    const week = monday && !off.week && active ? weekInput(uid, true) : null, rem = !played && active && !off.rem;
    const gift = EXTRA.gift?.(p) || null;   // a holiday gift (holiday.js): it comes first, the usual reminder is left out unless a streak is at stake
    const game = mode === 'day' ? null : gameOf(p);   // with a button that opens a room
    if (!lines.length && !rem && !week && !gift && !game) return null;
    const top = rem ? (st >= 2 ? fill(l.streak, { n: st, m: st + 1 }) : gift || game ? null : l.daily) : week || gift || game ? null : l.head;
    const text = [gift, game?.t, week && fill(l.weekh, { p: week.d.total }), top, ...lines].filter(Boolean).join('\n\n');
    const kb = new InlineKeyboard(), seen = new Set(); if (game) kb.webApp(game.b, game.u).row(); kb.webApp(l.btn, WEBAPP_URL);
    for (const x of [...items, ...(pred?.res || pred?.rem ? [pred] : []), ...(fan?.u ? [{ b: fan.b, u: fan.u }] : [])]) if (x.b && x.u && !seen.has(x.u) && seen.size < 3) { seen.add(x.u); kb.row().webApp(x.b, x.u); }
    return { text, kb, week, gift, game };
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
  // Messages before a game (rush) go first: the daily ones wait until they are through.
  const GAP = 40; let slot = 0, hold = 0, rushing = 0;
  const wait = ms => new Promise(r => setTimeout(r, ms));
  async function turn(first) { for (;;) { if (rushing && !first) { await wait(250); continue; } const now = Date.now(); if (now < hold) { await wait(hold - now + 20); continue; } slot = Math.max(slot + GAP, now); if (slot > now) await wait(slot - now); if (Date.now() < hold) continue; return; } }
  async function one(fn, first) {   // tries until it is sent, or until it can't be (blocked the bot, wrong message)
    for (let k = 0, net = 0; ; k++) {
      await turn(first);
      try { return await fn(); } catch (e) {
        if (e.error_code === 429 && k < 8) { hold = Math.max(hold, Date.now() + ((e.parameters?.retry_after || 3) + .5) * 1000); continue; }
        if ((!e.error_code || e.error_code >= 500) && net++ < 2) { await wait(1500 * net); continue; }   // Telegram or the network hiccuped
        throw e;
      }
    }
  }
  async function rush(list, fn) { rushing++; try { await bulk(list, fn); } finally { rushing--; } }
  async function bulk(list, fn, lanes = 8) { let i = 0; await Promise.all(Array.from({ length: Math.min(lanes, list.length) }, async () => { while (i < list.length) { const x = list[i++]; await fn(x, i); } })); }

  // ---------- when: at the time each player usually plays ----------
  // p.hrs keeps the last 14 hours in which the player opened the game (hours since 1970, at most one entry an hour), p.tz the phone's time zone in minutes.
  // From 3 different days on we know the usual hour; before that it is HOUR (14:00 in Tashkent). Never between 22:00 and 9:00 on the player's own clock.
  // A Fantasy deadline, a match of the player's club or a big match to predict can't wait: then the message comes 2 hours before it.
  const DAYSTART = 9, DAYEND = 21, H1 = 3600e3;   // the message goes out in the hours 9..21, local time
  const tzOf = p => (Number.isFinite(p.tz) ? p.tz : Number.isFinite(p.fav?.z) ? p.fav.z : 300);
  const localHour = (h, tz) => ((Math.floor((h * 60 + tz) / 60) % 24) + 24) % 24, okHour = (h, tz) => { const l = localHour(h, tz); return l >= DAYSTART && l <= DAYEND; };
  function noteOpen(p, tz) {   // the player opened the game now
    if (Number.isInteger(tz) && Math.abs(tz) <= 840 && p.tz !== tz) p.tz = tz;
    const h = Math.floor(Date.now() / H1), l = p.hrs || []; if (l.at(-1) !== h) p.hrs = [...l, h].slice(-14);
    if (p.dga) { if (Date.now() - p.dga < 3 * H1) EXTRA.count?.('mopen'); delete p.dga; }   // came within 3 hours of the message
  }
  function usualHour(p) {   // UTC hour, or null when we don't know it yet
    const l = p.hrs || []; if (new Set(l.map(h => Math.floor(h / 24))).size < 3) return null;
    const w = Array(24).fill(0), near = Array(24).fill(0);
    l.forEach((h, i) => { const u = h % 24, x = 1 + i * .04; w[u] += 2 * x; w[(u + 1) % 24] += x; w[(u + 23) % 24] += x; for (const k of [u, (u + 1) % 24, (u + 23) % 24]) near[k]++; });
    const best = w.indexOf(Math.max(...w)); return near[best] >= 3 ? best : null;   // spread over the whole day: no usual hour
  }
  function slotOf(p, soon) {   // the UTC hour of today's message; soon: when something can't wait (ms), or null
    const tz = tzOf(p); let h = usualHour(p) ?? HOUR;
    if (!okHour(h, tz)) { const want = (x => (x >= 22 || x < 3 ? DAYEND : DAYSTART))(localHour(h, tz)); h = Array.from({ length: 24 }, (_, i) => i).find(i => localHour(i, tz) === want) ?? HOUR; }   // night owls get it at 21, early birds at 9
    if (soon) {
      const day0 = Date.parse(today() + 'T00:00:00Z');
      if (soon > day0 && soon < day0 + (h + 1.5) * H1) { let e = Math.floor((soon - 2 * H1 - day0) / H1); while (e < h && !okHour(e, tz)) e++; if (e >= 0 && e < h && day0 + e * H1 < soon - 20 * 60e3) h = e; }
    }
    return h;
  }

  const eveningOf = p => { const tz = tzOf(p); return Array.from({ length: 24 }, (_, i) => i).find(i => localHour(i, tz) === DAYEND) ?? 16; };   // 21:00 on the player's clock, as a UTC hour

  // ---------- the daily message ----------
  // p.dg = the day of the last message, noted the moment it leaves, so a restart neither repeats nor loses one.
  let sending = false, picsDay = '';
  async function sendTo(ids, byClock, evening) {   // evening: the Saturday game at 21:00
    const d = today(), t0 = Date.now(); let sent = 0, failed = 0; if (picsDay !== d) { picsDay = d; pics = 0; }
    await bulk(ids, async (id, i) => {
      if (i % 50 === 0) await wait(1);   // players' requests go first
      const p = db.profile[id]; if (!p || !p.chat || p.noRemind || p.banned || (evening ? p.wg : p.dg) === d || today() !== d) return;
      if (byClock && !okHour(new Date().getUTCHours(), tzOf(p))) return;   // it got late: not at night
      let m = null; try { m = compose(id, p, evening ? (p.dg === d ? 'game' : '') : byClock ? 'day' : ''); } catch (e) { console.error('Daily message:', e.message); }
      if (!m) { if (p.news?.length && !evening) { delete p.news; save(); } return; }
      try { await one(() => { const q = db.profile[id]; if (q) { q.dg = d; if (m.game) q.wg = d; q.dga = Date.now(); save(); } if (m.gift) EXTRA.given?.(id); return send(id, m); }); sent++; EXTRA.count?.('msent'); if (m.game) EXTRA.count?.('wgm'); const q = db.profile[id]; if (evening && !m.week && m.text === m.game?.t) return; if (q?.news) delete q.news; EXTRA.sent?.(id, q); }
      catch (e) { const q = db.profile[id]; if (q) delete q.dga; if (e.error_code === 403) { if (q) { q.chat = false; delete q.news; } } else { failed++; if (failed < 6) console.error('Daily message:', e.description || e.message); } }
      save();
    });
    if (sent || failed) console.log(`Daily messages sent: ${sent}/${ids.length} in ${Math.round((Date.now() - t0) / 1000)} s${failed ? `, ${failed} failed` : ''}`);
    EXTRA.done?.({ sent, failed, of: ids.length }); return sent;
  }
  async function sendDaily() {   // everybody now, whatever their hour (tests)
    const d = today(); if (sending || db.reminded === d) return 0; sending = true;
    try { const ids = []; store.scan('profile', (id, p) => { if (p.chat && !p.noRemind && !p.banned && p.dg !== d) ids.push(id); }); const n = await sendTo(ids); db.reminded = d; save(); return n; } finally { sending = false; }
  }
  // The day's plan: UTC hour → players, made once a day (and after a restart), read page by page so nobody waits
  let PLAN = null;
  async function makePlan() {
    const d = today(), hours = Array.from({ length: 24 }, () => []), evening = Array.from({ length: 24 }, () => []), day0 = Date.parse(d + 'T00:00:00Z'), S = await Promise.all((EXTRA.soon || []).map(async f => { try { return await f(); } catch (e) { console.error('Daily plan:', e.message); return () => null; } })); let n = 0;
    if (db.reminded !== d) await store.scanSlow('profile', (id, p) => {
      if (!p.chat || p.noRemind || p.banned) return; const gh = p.wg !== d && gameOf(p) ? eveningOf(p) : null; if (gh != null) { evening[gh].push(id); n++; } if (p.dg === d) return; let soon = null;
      for (const f of S) try { const x = f(id, p); if (x && (!soon || x < soon)) soon = x; } catch {}
      const h = slotOf(p, soon); if (gh != null && !(soon > Date.now() && soon < day0 + (gh + 1.5) * H1 && h < gh)) return;   // nothing that can't wait: one message, in the evening
      hours[h].push(id); if (gh == null) n++;
    });
    const list = H => H.map((l, h) => l.length && `${String(h).padStart(2, '0')}h ${l.length}`).filter(Boolean).join(', ');
    PLAN = { d, hours, evening }; if (n) console.log(`Daily messages planned for ${n} players: ${list(hours) || '-'} (UTC)${list(evening) ? `, Saturday game: ${list(evening)}` : ''}`);
    return PLAN;
  }
  async function clock() {
    if (sending) return 0; sending = true; let n = 0;
    try {
      if (PLAN?.d !== today()) await makePlan();
      for (let h = 0; h <= new Date().getUTCHours() && PLAN.d === today(); h++) { if (PLAN.hours[h].length) n += await sendTo(PLAN.hours[h].splice(0), true); if (PLAN.evening[h].length) n += await sendTo(PLAN.evening[h].splice(0), true, true); }   // earlier hours too: what was missed while the server was off
    } finally { sending = false; } return n;
  }
  setInterval(() => clock().catch(e => console.error('Daily messages:', e.message)), 60e3).unref?.();

  // ---------- /settings ----------
  function panel(p) {
    const l = L(p.lang), kb = new InlineKeyboard(), box = on => (on ? '✅ ' : '⬜️ ');
    if (!p.noRemind) {
      for (const k of KINDS) kb.text(box(!p.off?.[k]) + l[k], 's:' + k).row();
      if (p.fav?.t) for (const k of ['n', 'l', 'f']) kb.text(box(!!(p.fav.o?.[k] || (k === 'l' && p.fav.o?.v))) + l[k], 's:c' + k).row(); else kb.webApp(l.pick, `${WEBAPP_URL}?myteam=1`).row();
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
    else if (/^c[nflv]$/.test(k) && p.fav?.t) { const o = (p.fav.o ||= {}), x = k[1] === 'v' ? 'l' : k[1]; if ('v' in o) { if (o.v) o.l = true; delete o.v; } o[x] = !o[x]; EXTRA.fav?.(ctx.from.id); }   // v: an old button, from before the live board
    else if (/^l(en|ru|uz)$/.test(k)) p.lang = k.slice(1);
    save(); const v = panel(p); ctx.answerCallbackQuery({ text: L(p.lang).saved }).catch(() => {});
    return ctx.editMessageText(v.text, { parse_mode: 'HTML', reply_markup: v.kb }).catch(() => {});
  });
  bot.command('stop', ctx => { const p = mine(ctx); p.noRemind = true; save(); return ctx.reply(L(p.lang).off); });
  bot.command('remind', ctx => { const p = mine(ctx); p.noRemind = false; p.chat = true; save(); return ctx.reply(L(p.lang).on); });
  const setCommands = (left = 3) => Promise.all(Object.entries(T).map(([l, x]) => bot.api.setMyCommands(['start', 'settings', 'support', 'play'].map((c, i) => ({ command: c, description: x.c[i] })), { scope: { type: 'all_private_chats' }, ...(l === 'en' ? {} : { language_code: l }) }))).catch(e => { console.error('Commands:', e.message); if (left > 0) setTimeout(setCommands, 60e3, left - 1).unref(); });
  return { noteOpen, usualHour, slotOf, makePlan, clock, bulk, rush, one, mine, news, compose, send, sendDaily, panel, EXTRA, T, setCommands };
};
