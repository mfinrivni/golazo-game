'use strict';
// Adverts in channels. Every channel gets its own link, t.me/<bot>?start=ad_NAME, so /stats can say what each advert brought: how many new people pressed Start,
// opened the game, played, came back and paid. Only for the admin: /ad NAME [price] makes the link and sends the finished advert in three languages with that link in it
// (ad_NAME-uz, -ru, -en: a new player is then greeted in the language of the post he came from).
const fs = require('fs'), path = require('path'), { InputFile } = require('grammy');
const TEXT = {   // the pictures are assets/ad-uz.jpg, -ru, -en: a question with four answers. It is the first question a new player gets (FIRST_Q in server.js)
  uz: { btn: '⚽ Javobni tekshirish', cap: '⚽ <b>Javobni bilasizmi?</b>\n\nO‘zingizni Golazo Daily’da sinab ko‘ring. Bu Telegram ichidagi bepul futbol o‘yini:\n\n🧠 Har kuni 7 ta yangi savol va “Men kimman?”\n🥅 3D penaltilar va jarima zarbalari\n👕 O‘z klubingiz va do‘stlar bilan bellashuvlar\n🔴 Jonli natijalar, tarkiblar va jadvallar\n\nHech narsa yuklab olinmaydi. Tugmani bosing va javobni tekshiring 👇\n{link}' },
  ru: { btn: '⚽ Проверить ответ', cap: '⚽ <b>Знаешь ответ?</b>\n\nПроверь себя в Golazo Daily. Это бесплатная футбольная игра прямо в Telegram:\n\n🧠 Каждый день 7 новых вопросов и «Кто я?»\n🥅 3D-пенальти и штрафные\n👕 Свой клуб и битвы с друзьями\n🔴 Матчи онлайн, составы и таблицы\n\nНичего не нужно скачивать. Нажми кнопку и проверь ответ 👇\n{link}' },
  en: { btn: '⚽ Check your answer', cap: '⚽ <b>Do you know the answer?</b>\n\nTest yourself in Golazo Daily, a free football game inside Telegram:\n\n🧠 7 new questions every day and “Who am I?”\n🥅 3D penalties and free kicks\n👕 Your own club and battles with friends\n🔴 Live scores, line-ups and tables\n\nNothing to download. Tap the button and check your answer 👇\n{link}' },
};
const RU = 'а a б b в v г g д d е e ё yo ж j з z и i й y к k л l м m н n о o п p р r с s т t у u ф f х x ц ts ч ch ш sh щ sh ъ _ ы i ь _ э e ю yu я ya ў o қ q ғ g ҳ h'.split(' '), LAT = Object.fromEntries(RU.flatMap((c, i) => (i % 2 ? [] : [[c, RU[i + 1].replace('_', '')]])));
const codeOf = s => [...String(s).toLowerCase().replace(/^@|https?:\/\/t\.me\//g, '')].map(c => LAT[c] ?? c).join('').normalize('NFD').replace(/[\u0300-\u036f‘’ʻʼ'`]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 30).replace(/_+$/, '');
const num = n => String(Math.round(n)).replace(/\B(?=(\d{3})+$)/g, ' ');

module.exports = function ({ db, save, today, BOT }) {
  db.ads ||= {};   // NAME → { at, c: price, s: new people who pressed Start, x: people who had the bot already, d: { day: [opened the game for the first time, of them back the next day, back after a week] }, p: played, b: paid, st: Stars }
  const link = (c, l) => `https://t.me/${BOT}?start=ad_${c}${l ? '-' + l : ''}`, get = c => (Object.hasOwn(db.ads, c) ? db.ads[c] : null), of = p => (/^ad_/.test(p?.src || '') ? get(p.src.slice(3)) : null);
  const add = (a, k, n = 1) => { a[k] = (a[k] || 0) + n; save(); };

  // ---------- what somebody who came from an advert does (called from server.js and stats.js) ----------
  function start(m, p, isNew) {
    const [, c, l] = /^ad_([a-z0-9_]{1,30})(?:-(uz|ru|en))?$/.exec(m.toLowerCase()) || [], a = c && get(c); if (isNew && l) p.lang = l; if (!a) return;
    if (isNew) { p.src = 'ad_' + c; add(a, 's'); } else if (of(p) !== a) add(a, 'x');
  }
  function mark(p, i) {   // on the day he first opened the game: i 0 opened, 1 came back the next day, 2 came back after a week
    const a = of(p); if (!a || !p.first) return; const D = (a.d ||= {}); (D[p.first] ||= [0, 0, 0])[i]++;
    const K = Object.keys(D); if (K.length > 60) { const k = K.filter(x => x !== '0').sort()[0], o = (D['0'] ||= [0, 0, 0]); D[k].forEach((n, j) => { o[j] += n; }); delete D[k]; }   // the oldest days together, so the row stays small
    save();
  }
  const opened = p => mark(p, 0), back = (p, days) => mark(p, days === 1 ? 1 : 2);
  const played = p => { const a = of(p); if (a && !p.adp) { p.adp = 1; add(a, 'p'); } };
  const paid = (p, stars) => { const a = of(p); if (!a) return; if (stars > 0 && !p.adb) { p.adb = 1; add(a, 'b'); } add(a, 'st', stars); };   // less than 0: given back

  // ---------- the numbers ----------
  const ago = n => new Date(Date.parse(today()) - n * 864e5).toISOString().slice(0, 10);
  function report() {   // the newest first
    return Object.entries(db.ads).sort((a, b) => b[1].at - a[1].at).map(([name, a]) => {
      const D = Object.entries(a.d || {}), sum = (i, to) => D.reduce((s, [d, x]) => s + (d <= to ? x[i] : 0), 0), open = sum(0, '9'), rate = (i, days) => { const n = sum(0, ago(days)); return n ? { r: sum(i, ago(days)), n, pct: Math.round(sum(i, ago(days)) / n * 100) } : null; };   // "came back" is counted among those who have had the time to
      return { name, start: a.s || 0, had: a.x || 0, open, play: a.p || 0, d1: rate(1, 1), d7: rate(2, 7), buy: a.b || 0, stars: a.st || 0, cost: a.c || 0, each: a.c && open ? a.c / open : 0 };
    });
  }
  const pc = x => `${x.r} of ${x.n} (${x.pct}%)`;
  function lines(max = 6) {   // for /stats
    const R = report(); if (!R.length) return [];
    return ['📣 Adverts', ...R.slice(0, max).flatMap(r => [`• ${r.name}: ${r.start} new people pressed Start, ${r.open} opened the game, ${r.play} played${r.had ? ` (and ${r.had} had the bot already)` : ''}`,
      ...(r.d1 ? [`   Came back the next day: ${pc(r.d1)}${r.d7 ? `, after a week: ${pc(r.d7)}` : ''}`] : []), ...(r.cost ? [`   Price ${num(r.cost)}${r.each ? `: one new player cost ${num(r.each)}` : ''}`] : []), ...(r.buy || r.stars ? [`   Paid ${r.stars} ⭐ (${r.buy} ${r.buy === 1 ? 'player' : 'players'})`] : [])]),
      ...(R.length > max ? [`…and ${R.length - max} older`] : [])];
  }

  // ---------- /ad ----------
  function command(bot, isAdminId) {
    const plain = { link_preview_options: { is_disabled: true } };
    bot.command('ad', async (ctx, next) => {
      if (!isAdminId(ctx.from.id) || ctx.chat.type !== 'private') return next();
      const q = String(ctx.match || '').trim(), off = /\s+delete$/i.test(q), m = !off && /^(.+?)\s+\$?(\d[\d .,]*)\s*\$?$/.exec(q), c = codeOf(off ? q.replace(/\s+delete$/i, '') : m ? m[1] : q), price = m ? +m[2].replace(/[ .,]/g, '') : 0, all = report();
      if (!c) return ctx.reply(`📣 A link of its own for every advert\n\nWrite /ad and the name of the channel, for example:\n/ad futbol_uz\n\nIf you also write the price, I count what one new player costs:\n/ad futbol_uz 150000\n\nTo remove one: /ad futbol_uz delete\n\n${all.length ? `Your adverts:\n${all.slice(0, 25).map(x => `• ${x.name}: ${x.open} new players\n${link(x.name)}`).join('\n')}\n\n` : ''}All numbers: /stats`, plain);
      if (off) { const had = !!get(c); if (had) { delete db.ads[c]; save(); } return ctx.reply(had ? `Removed: ${c}` : `There is no advert with the name ${c}.`); }
      const had = get(c), a = had || { at: Date.now() }; if (price) a.c = price; if (!had) db.ads[c] = a; save();
      await ctx.reply(`📣 ${c}${a.c ? `, price ${num(a.c)}` : ''}\n\nThe link for this channel only:\n${link(c)}\n\n${had ? 'You had this link already, its numbers go on. ' : ''}Below is the finished advert in 3 languages, with this link inside. Forward the one you need to the channel’s admin.\n\nResults: /stats`, plain);
      for (const l of ['uz', 'ru', 'en']) {
        const T = TEXT[l], u = link(c, l), cap = T.cap.replace('{link}', u), more = { parse_mode: 'HTML', reply_markup: { inline_keyboard: [[{ text: T.btn, url: u }]] } }, f = path.join(__dirname, 'assets', `ad-${l}.jpg`);
        try { if (fs.existsSync(f)) await ctx.replyWithPhoto(new InputFile(f), { caption: cap, ...more }); else await ctx.reply(cap, more); } catch (e) { console.error('Advert:', e.description || e.message); }
      }
    });
  }
  return { start, opened, back, played, paid, report, lines, command, link, codeOf, TEXT };
};
