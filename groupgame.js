// Games inside a Telegram group: "Last one standing" (here) and "Imposter" (groupimp.js). /play (or a button) opens the sign-up, people tap Join, and the bot runs the game in the chat.
// The player whose turn it is answers by REPLYING to the bot: replies reach a bot in every group, so it needs no admin rights.
// Rules and questions come from rooms.js (ROOM.engine). Running games live in memory; the group's language and winners' table are saved in db.groups.
module.exports = function ({ bot, db, save, profile, ROOM, ANS, tgLang, username, today, TRIVIA = [], wallet, count = () => {}, IMPO }) {
  const E = ROOM.engine, S = String, GAMES = new Map(), MIN = 2, MAX = 10, WAIT = 90e3, GAP = 3100;   // Telegram allows about 20 messages a minute in a group
  const MS = { turn: 30000, first: 40000, pause: 7000 };
  db.groups ||= {};

  const T = {
    en: { q_t: '⚡ <b>Question of the day</b>\n\n{q}', q_how: '\n\nEveryone has one try. The first right answer gets {a} coins, the others {b}.', q_first: '🥇 First: {p}', q_n: '✅ {r} right · ❌ {w} wrong', q_yes1: 'Right, and you were the first! +{c} coins 🥇', q_yes: 'Right! +{c} coins ✅', q_no: 'Not this time. You’ll see the answer tomorrow.', q_dup: 'You’ve already answered today.', q_old: 'This question is closed.', q_ans: '\n\n💡 Answer: <b>{a}</b>', q_none: 'Nobody got it.',
      gs: '⚙️ <b>Settings for this group</b>\n\nOnly group admins can change them.', gs_on: '✅ Question of the day', gs_off: '⬜️ Question of the day', gs_no: 'Only group admins can change this.', gs_ok: 'Saved', hi2: '\n\n⚡ I’ll also post one football question a day. An admin can turn it off with /settings.',
      hi: '⚽ Hi! I’m <b>Golazo Daily</b>. Let’s play football games right here in the group.\n\n🏆 <b>Last one standing</b>: take turns naming players, clubs or countries. A wrong answer or no answer costs a life. The last one left wins!',
      b_new: '▶ Start a game', b_join: '✋ Join', b_go: '▶ Start now', b_again: '🔁 Play again', b_open: '⚽ Open Golazo', b_group: '➕ Add to a group',
      lob: '🏆 <b>Last one standing</b>\n\n1. The bot asks one question, like “Name a World Cup winner”.\n2. On your turn, <b>reply to the bot’s message</b> with a new answer. You have {s} seconds.\n3. A wrong answer or no answer costs a life. Everyone has 2.\n4. The last one left wins coins in Golazo.\n\n<b>Players ({n}/{m}):</b> {l}', none: 'nobody yet', starts: '\n\n⏳ Starts in 90 seconds, or when {h} taps Start.', starts0: '\n\n⏳ Starts in 90 seconds, or when someone taps Start.',
      on: '\n\n✅ The game has started!', few: '🏆 <b>Last one standing</b>\n\nNot enough players this time: at least 2 people have to join.', off: '🏆 The game was stopped.',
      q: '❓ <b>Question {n}</b>', said: '🗒 Said: {l}', turn: '👉 {p}, your turn! <b>Reply to this message</b> ({s} s)', ph: 'Your answer…', ok: '✅ {p}: <b>{a}</b>',
      wrong: '❌ {p}: “{t}” is wrong.', time: '⏰ {p} ran out of time.', life: '❤️ {n} life left.', out: '💀 {p} is out!', could: '💡 Could have said: {l}', all: '👏 You named {n} of them! Next question…', next: 'Next question in a moment…',
      spell: '🤔 {p}, I don’t know “{t}”. Check the spelling and reply again, the clock is running!', used: '♻️ {p}, “{t}” was already said. Reply with another one!',
      win: '🏆 {p} <b>wins!</b>', nowin: '🏁 The game is over.', left: 'Everyone else left.', ans: '{n} right', coins: '🪙 Coins are waiting for you in the game: open Golazo to spend them on packs and your club.',
      a_in: 'You’re in! ⚽', a_dup: 'You’re already in. Waiting for the others…', a_full: 'This game is full.', a_late: 'This game has already started.', a_gone: 'That game is over. Send /play to start a new one.', a_host: 'Only the person who opened the game can do that.', a_need: 'At least 2 players have to join first.', a_ban: 'You can’t play.',
      running: '🏆 A game is already on in this group. Finish it first, or send /stopgame.', stopno: 'Only the person who started the game or a group admin can stop it.', nogame: 'No game is on. Send /play to start one.', bye: '👋 {p} left the game.',
      top: '🏆 <b>Best in this group</b>', top0: 'Nobody has won here yet. Send /play!', wins: 'wins: {w} · games: {g}', priv: 'This works in groups. Add me to your group with the button, and send /play there.' },
    ru: { q_t: '⚡ <b>Вопрос дня</b>\n\n{q}', q_how: '\n\nУ каждого одна попытка. Первый верный ответ: {a} монет, остальные: {b}.', q_first: '🥇 Первый ответ: {p}', q_n: '✅ верно: {r} · ❌ мимо: {w}', q_yes1: 'Верно, и ты первый! +{c} монет 🥇', q_yes: 'Верно! +{c} монет ✅', q_no: 'В этот раз мимо. Ответ узнаешь завтра.', q_dup: 'Ты уже отвечал сегодня.', q_old: 'Этот вопрос уже закрыт.', q_ans: '\n\n💡 Ответ: <b>{a}</b>', q_none: 'Никто не угадал.',
      gs: '⚙️ <b>Настройки группы</b>\n\nИх могут менять только админы группы.', gs_on: '✅ Вопрос дня', gs_off: '⬜️ Вопрос дня', gs_no: 'Это могут менять только админы группы.', gs_ok: 'Сохранено', hi2: '\n\n⚡ Ещё я буду присылать один футбольный вопрос в день. Админ может отключить его в /settings.',
      hi: '⚽ Привет! Я <b>Golazo Daily</b>. Давайте играть в футбольные игры прямо в группе.\n\n🏆 <b>Последний герой</b>: по очереди называйте игроков, клубы или страны. Ошибка или молчание стоит жизни. Побеждает последний оставшийся!',
      b_new: '▶ Начать игру', b_join: '✋ Играю', b_go: '▶ Начать сейчас', b_again: '🔁 Ещё раз', b_open: '⚽ Открыть Golazo', b_group: '➕ Добавить в группу',
      lob: '🏆 <b>Последний герой</b>\n\n1. Бот задаёт один вопрос, например «Назови чемпиона мира».\n2. В свой ход <b>ответь на сообщение бота</b> новым ответом. У тебя {s} секунд.\n3. Ошибка или молчание стоит жизни. У каждого их 2.\n4. Последний оставшийся получает монеты в Golazo.\n\n<b>Игроки ({n}/{m}):</b> {l}', none: 'пока никого', starts: '\n\n⏳ Начало через 90 секунд или когда {h} нажмёт «Начать».', starts0: '\n\n⏳ Начало через 90 секунд или когда кто-нибудь нажмёт «Начать».',
      on: '\n\n✅ Игра началась!', few: '🏆 <b>Последний герой</b>\n\nНе хватило игроков: нужно хотя бы 2.', off: '🏆 Игра остановлена.',
      q: '❓ <b>Вопрос {n}</b>', said: '🗒 Уже назвали: {l}', turn: '👉 {p}, твой ход! <b>Ответь на это сообщение</b> ({s} с)', ph: 'Твой ответ…', ok: '✅ {p}: <b>{a}</b>',
      wrong: '❌ {p}: «{t}» неверно.', time: '⏰ {p}: время вышло.', life: '❤️ Осталась {n} жизнь.', out: '💀 {p} выбывает!', could: '💡 Можно было назвать: {l}', all: '👏 Вы назвали {n}! Следующий вопрос…', next: 'Скоро следующий вопрос…',
      spell: '🤔 {p}, не знаю «{t}». Проверь написание и ответь ещё раз, время идёт!', used: '♻️ {p}, «{t}» уже называли. Ответь по-другому!',
      win: '🏆 <b>Победа:</b> {p}!', nowin: '🏁 Игра окончена.', left: 'Остальные вышли.', ans: 'верных: {n}', coins: '🪙 Монеты ждут вас в игре: откройте Golazo и потратьте их на паки и свой клуб.',
      a_in: 'Ты в игре! ⚽', a_dup: 'Ты уже в игре. Ждём остальных…', a_full: 'Мест больше нет.', a_late: 'Игра уже началась.', a_gone: 'Эта игра закончилась. Отправь /play, чтобы начать новую.', a_host: 'Это может только тот, кто открыл игру.', a_need: 'Сначала должны вступить хотя бы 2 игрока.', a_ban: 'Тебе нельзя играть.',
      running: '🏆 В группе уже идёт игра. Сначала закончите её или отправьте /stopgame.', stopno: 'Остановить игру может тот, кто её начал, или админ группы.', nogame: 'Сейчас игры нет. Отправь /play, чтобы начать.', bye: '👋 {p} выходит из игры.',
      top: '🏆 <b>Лучшие в этой группе</b>', top0: 'Здесь ещё никто не побеждал. Отправь /play!', wins: 'побед: {w} · игр: {g}', priv: 'Это работает в группах. Добавь меня в свою группу кнопкой и отправь там /play.' },
    uz: { q_t: '⚡ <b>Kun savoli</b>\n\n{q}', q_how: '\n\nHar kimda bitta urinish. Birinchi to‘g‘ri javobga {a} tanga, qolganlarga {b}.', q_first: '🥇 Birinchi: {p}', q_n: '✅ to‘g‘ri: {r} · ❌ xato: {w}', q_yes1: 'To‘g‘ri, va siz birinchisiz! +{c} tanga 🥇', q_yes: 'To‘g‘ri! +{c} tanga ✅', q_no: 'Bu safar emas. Javobni ertaga bilib olasiz.', q_dup: 'Bugun javob bergansiz.', q_old: 'Bu savol yopilgan.', q_ans: '\n\n💡 Javob: <b>{a}</b>', q_none: 'Hech kim topa olmadi.',
      gs: '⚙️ <b>Guruh sozlamalari</b>\n\nUlarni faqat guruh adminlari o‘zgartira oladi.', gs_on: '✅ Kun savoli', gs_off: '⬜️ Kun savoli', gs_no: 'Buni faqat guruh adminlari o‘zgartira oladi.', gs_ok: 'Saqlandi', hi2: '\n\n⚡ Yana har kuni bitta futbol savoli yuboraman. Admin uni /settings orqali o‘chirishi mumkin.',
      hi: '⚽ Salom! Men <b>Golazo Daily</b>. Keling, futbol o‘yinlarini shu guruhning o‘zida o‘ynaymiz.\n\n🏆 <b>Oxirgi qahramon</b>: navbat bilan futbolchi, klub yoki davlat nomini ayting. Xato javob yoki javobsizlik bitta jon oladi. Oxirgi qolgan yutadi!',
      b_new: '▶ O‘yinni boshlash', b_join: '✋ O‘ynayman', b_go: '▶ Hozir boshlash', b_again: '🔁 Yana o‘ynash', b_open: '⚽ Golazo’ni ochish', b_group: '➕ Guruhga qo‘shish',
      lob: '🏆 <b>Oxirgi qahramon</b>\n\n1. Bot bitta savol beradi, masalan «Jahon chempionini ayting».\n2. Navbatingizda <b>bot xabariga javob (reply) yozing</b>. Sizda {s} soniya bor.\n3. Xato javob yoki javobsizlik bitta jon oladi. Har kimda 2 ta.\n4. Oxirgi qolgan Golazo’da tanga yutadi.\n\n<b>O‘yinchilar ({n}/{m}):</b> {l}', none: 'hozircha hech kim', starts: '\n\n⏳ 90 soniyadan keyin yoki {h} «Boshlash»ni bosganda boshlanadi.', starts0: '\n\n⏳ 90 soniyadan keyin yoki kimdir «Boshlash»ni bosganda boshlanadi.',
      on: '\n\n✅ O‘yin boshlandi!', few: '🏆 <b>Oxirgi qahramon</b>\n\nO‘yinchilar yetmadi: kamida 2 kishi kerak.', off: '🏆 O‘yin to‘xtatildi.',
      q: '❓ <b>{n}-savol</b>', said: '🗒 Aytilgan: {l}', turn: '👉 {p}, navbat sizda! <b>Shu xabarga javob yozing</b> ({s} s)', ph: 'Javobingiz…', ok: '✅ {p}: <b>{a}</b>',
      wrong: '❌ {p}: «{t}» noto‘g‘ri.', time: '⏰ {p}: vaqt tugadi.', life: '❤️ {n} ta jon qoldi.', out: '💀 {p} o‘yindan chiqdi!', could: '💡 Aytish mumkin edi: {l}', all: '👏 {n} tasini topdingiz! Keyingi savol…', next: 'Hozir keyingi savol…',
      spell: '🤔 {p}, «{t}»ni bilmayman. Yozilishini tekshirib, yana javob bering, vaqt ketyapti!', used: '♻️ {p}, «{t}» aytilgan. Boshqasini yozing!',
      win: '🏆 {p} <b>yutdi!</b>', nowin: '🏁 O‘yin tugadi.', left: 'Qolganlar chiqib ketdi.', ans: 'to‘g‘ri: {n}', coins: '🪙 Tangalar o‘yinda sizni kutmoqda: Golazo’ni oching va ularni paketlar hamda klubingizga sarflang.',
      a_in: 'Siz o‘yindasiz! ⚽', a_dup: 'Siz allaqachon o‘yindasiz. Qolganlarni kutyapmiz…', a_full: 'Joy qolmadi.', a_late: 'O‘yin allaqachon boshlangan.', a_gone: 'Bu o‘yin tugagan. Yangisi uchun /play yuboring.', a_host: 'Buni faqat o‘yinni ochgan odam qila oladi.', a_need: 'Avval kamida 2 o‘yinchi qo‘shilishi kerak.', a_ban: 'Siz o‘ynay olmaysiz.',
      running: '🏆 Guruhda o‘yin ketyapti. Avval uni tugating yoki /stopgame yuboring.', stopno: 'O‘yinni uni boshlagan odam yoki guruh admini to‘xtata oladi.', nogame: 'Hozir o‘yin yo‘q. Boshlash uchun /play yuboring.', bye: '👋 {p} o‘yindan chiqdi.',
      top: '🏆 <b>Guruhning eng yaxshilari</b>', top0: 'Bu yerda hali hech kim yutmagan. /play yuboring!', wins: 'g‘alaba: {w} · o‘yin: {g}', priv: 'Bu guruhlarda ishlaydi. Meni tugma orqali guruhingizga qo‘shing va u yerda /play yuboring.' },
  };
  const HI2 = { en: ['Let’s play football games right here in the group.', '🏆 <b>Last one standing</b>: take turns naming players, clubs or countries. The last one left wins!\n🕵️ <b>Imposter</b>: everyone knows the secret footballer, except one of you. Find him!'], ru: ['Давайте играть в футбольные игры прямо в группе.', '🏆 <b>Последний герой</b>: по очереди называйте игроков, клубы или страны. Побеждает последний оставшийся!\n🕵️ <b>Самозванец</b>: все знают секретного футболиста, кроме одного из вас. Найдите его!'], uz: ['Keling, futbol o‘yinlarini shu guruhning o‘zida o‘ynaymiz.', '🏆 <b>Oxirgi qahramon</b>: navbat bilan futbolchi, klub yoki davlat nomini ayting. Oxirgi qolgan yutadi!\n🕵️ <b>Josus</b>: yashirin futbolchini hamma biladi, faqat bittangiz bilmaydi. Uni toping!'] };
  for (const l of Object.keys(T)) T[l].hi = `${T[l].hi.split('</b>.')[0]}</b>. ${HI2[l].join('\n\n')}`;
  const tr = (l, k, v = {}) => (T[l]?.[k] ?? T.en[k]).replace(/\{(\w+)\}/g, (m, x) => (x in v ? v[x] ?? '' : m));
  const h = s => S(s).replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  const nm = p => `<b>${h(E.clean(p.name))}</b>`, tag = p => (p.un ? `@${h(p.un)}` : `<a href="tg://user?id=${p.id}">${h(E.clean(p.name))}</a>`);   // tag: Telegram notifies them and opens the reply box
  const group = id => (db.groups[id] ||= { lang: null, games: 0, since: today(), t: {} });
  const langFor = (chat, from) => db.groups[chat]?.lang || (from && !from.is_bot && db.profile[from.id]?.lang) || tgLang(from?.language_code);
  const openUrl = `https://t.me/${username}?start=grp`, addUrl = `https://t.me/${username}?startgroup=play`;
  const btns = (...rows) => ({ inline_keyboard: rows });

  // ---------- sending: one queue per group, about 3 seconds apart, waiting when Telegram asks us to ----------
  const QS = new Map();
  function queue(chat, job) {
    const q = QS.get(chat) || { p: Promise.resolve(), next: 0 }; QS.set(chat, q);
    return (q.p = q.p.then(async () => {
      const w = q.next - Date.now(); if (w > 0) await new Promise(r => setTimeout(r, w));
      for (let k = 0; ; k++) {
        q.next = Date.now() + GAP;
        try { return await job(); } catch (e) {
          const s = e?.parameters?.retry_after, to = e?.parameters?.migrate_to_chat_id;
          if (to) { moved(chat, to); return null; }
          if (s && s <= 60 && k < 2) { await new Promise(r => setTimeout(r, s * 1000 + 300)); continue; }
          if (/kicked|not a member|not enough rights|chat not found|CHAT_WRITE_FORBIDDEN|have no rights/i.test(e?.message || '')) drop(chat);   // the bot can't write here any more
          else if (!/not modified/i.test(e?.message || '')) console.error('Group message:', e?.description || e?.message);
          return null;
        }
      }
    }));
  }
  const say = (g, text, extra = {}) => queue(g.chat, () => bot.api.sendMessage(g.chat, text, { parse_mode: 'HTML', link_preview_options: { is_disabled: true }, ...(g.thread ? { message_thread_id: g.thread } : {}), ...extra }));
  const edit = (g, text, markup) => g.msg && queue(g.chat, () => bot.api.editMessageText(g.chat, g.msg, text, { parse_mode: 'HTML', ...(markup ? { reply_markup: markup } : {}) }));
  function drop(chat) { const g = GAMES.get(chat); if (!g) return; clearTimeout(g.timer); clearTimeout(g.et); if (g.r && g.kind === 'imp') IG.stop(g.r); else if (g.r) { g.r.hook = null; E.stop(g.r); } GAMES.delete(chat); }
  function moved(from, to) { from = S(from); to = S(to); drop(from); if (db.groups[from]) { db.groups[to] ||= db.groups[from]; delete db.groups[from]; save(); } }

  const IG = require('./groupimp')({ GAMES, tr, h, nm, tag, say, edit, btns, group, save, count, clean: E.clean, today, openUrl, IMPO });
  for (const l of Object.keys(T)) Object.assign(T[l], IG.T[l]);
  const isImp = g => g.kind === 'imp', minOf = g => (isImp(g) ? IG.MIN : MIN);

  // ---------- sign-up ----------
  const lobbyText = g => tr(g.lang, isImp(g) ? 'i_lob' : 'lob', { s: MS.turn / 1000, n: g.players.length, m: MAX, l: g.players.map(nm).join(', ') || tr(g.lang, 'none') });
  const lobbyBtns = g => btns([{ text: `${tr(g.lang, 'b_join')} (${g.players.length})`, callback_data: 'g:join' }, { text: tr(g.lang, 'b_go'), callback_data: 'g:go' }],
    ['en', 'ru', 'uz'].map(l => ({ text: (l === g.lang ? '• ' : '') + { en: 'English', ru: 'Русский', uz: 'O‘zbek' }[l], callback_data: 'g:l:' + l })));
  const hostLine = g => { const p = g.players.find(x => x.id === g.host); return p ? tr(g.lang, 'starts', { h: nm(p) }) : tr(g.lang, 'starts0'); };
  function refresh(g) { if (g.et) return; g.et = setTimeout(() => { g.et = null; if (GAMES.get(g.chat) === g && !g.r) edit(g, lobbyText(g) + hostLine(g), lobbyBtns(g)); }, 1500); }   // several joins → one edit
  const person = u => { const isNew = !db.profile[u.id], p = profile(u.id); if (isNew) { p.lang = tgLang(u.language_code); p.grp = true; p.src = 'grp'; } if (!p.name) p.name = S(u.first_name || 'Player').slice(0, 32); return { ...E.seat(u), un: u.username || '' }; };
  function open(chat, from, thread, kind = 'los') {
    chat = S(chat); const old = GAMES.get(chat); if (old) return old.r ? 'on' : 'lobby';
    const g = { chat, thread, kind, lang: langFor(chat, from), players: [], host: null, state: 'lobby' }; GAMES.set(chat, g);
    if (from && !from.is_bot && !db.profile[from.id]?.banned) { g.players.push(person(from)); g.host = S(from.id); }
    g.timer = setTimeout(() => begin(g), WAIT); save();
    say(g, lobbyText(g) + hostLine(g), { reply_markup: lobbyBtns(g) }).then(m => { if (m) g.msg = m.message_id; else if (GAMES.get(chat) === g && !g.r) drop(chat); });
    return null;
  }
  function begin(g) {
    if (GAMES.get(g.chat) !== g || g.r) return; clearTimeout(g.timer); clearTimeout(g.et); g.et = null;
    if (g.players.length < minOf(g)) { GAMES.delete(g.chat); return edit(g, tr(g.lang, isImp(g) ? 'i_few' : 'few'), btns([{ text: tr(g.lang, 'b_again'), callback_data: isImp(g) ? 'g:new:imp' : 'g:new' }])); }
    edit(g, lobbyText(g) + tr(g.lang, 'on'));
    const G = group(g.chat); G.lang = g.lang; G.games++; G.last = today(); delete G.idle; if (g.thread) G.thread = g.thread; count('ggame'); count('gplay', g.players.length); save();
    if (isImp(g)) return IG.begin(g);
    g.qn = 0; g.shown = 0;
    g.r = { g: 'los', code: 'group' + g.chat, players: g.players, host: g.host, state: 'lobby', v: 0, ms: { turn: 12e4, first: 12e4, pause: MS.pause }, clock: MS, easy: true, seen: (SEEN.get(g.chat) || []).slice(-12), hook: r => show(g, r) };
    E.start(g.r);
  }
  const SEEN = new Map();   // the questions a group had lately

  // ---------- the game, as messages ----------
  function show(g, r) {
    const l = g.lang, d = n => h(ROOM.country(n, l)), P = id => E.P(r, id), L = r.last, out = [];
    if (r.state === 'play') {
      g.warn = 0;
      if (g.qn !== r.qn) { g.qn = r.qn; g.shown = 0; out.push(tr(l, 'q', { n: r.qn }), h(r.q['q_' + l] || r.q.q), '', r.order.filter(id => P(id)?.lives > 0).map(id => `${h(E.clean(P(id).name))} ${'❤️'.repeat(P(id).lives)}`).join(' · ')); }
      else {
        const x = r.used[r.used.length - 1]; if (r.used.length > g.shown && x) out.push(tr(l, 'ok', { p: P(x.id) ? nm(P(x.id)) : '…', a: d(x.n) }), '');
        g.shown = r.used.length; out.push('❓ ' + h(r.q['q_' + l] || r.q.q)); if (r.used.length) out.push(tr(l, 'said', { l: r.used.map(y => d(y.n)).join(', ') }));
      }
      const p = P(r.turn), v = r.v; out.push('', tr(l, 'turn', { p: tag(p), s: (r.used.length ? MS.turn : MS.first) / 1000 }));
      return say(g, out.join('\n'), { reply_markup: { force_reply: true, selective: true, input_field_placeholder: tr(l, 'ph') } }).then(m => { if (m) E.retime(r, v); });
    }
    const miss = () => {
      if (!L || !['wrong', 'time'].includes(L.why)) return; const p = P(L.id); if (!p) return;
      out.push(tr(l, L.why, { p: nm(p), t: h(L.text) }), L.out ? tr(l, 'out', { p: nm(p) }) : tr(l, 'life', { n: p.lives })); if (L.could?.length) out.push(tr(l, 'could', { l: L.could.map(d).join(', ') }));
    };
    if (r.state === 'pause') { if (L?.why === 'all') { const x = r.used[r.used.length - 1]; out.push(tr(l, 'ok', { p: P(x.id) ? nm(P(x.id)) : '…', a: d(x.n) }), tr(l, 'all', { n: r.used.length })); } else { miss(); out.push('', tr(l, 'next')); } return say(g, out.join('\n')); }
    if (r.state !== 'end') return;
    GAMES.delete(g.chat); SEEN.set(g.chat, r.seen); if (r.why !== 'left') miss(); if (out.length) out.push('');
    const w = P(r.winner), rows = [...r.players].sort((a, b) => (a.place || 99) - (b.place || 99));
    out.push(w ? tr(l, 'win', { p: nm(w) }) : tr(l, 'nowin')); if (r.why === 'left') out.push(tr(l, 'left'));
    out.push('', ...rows.map((p, i) => `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} ${h(E.clean(p.name))} · ${tr(l, 'ans', { n: p.n || 0 })}${r.coins[p.id] ? ` · +${r.coins[p.id]} 🪙` : ''}`));
    if (Object.keys(r.coins).length) out.push('', tr(l, 'coins'));
    if (r.why !== 'left' && r.turns >= r.order.length * 2) {   // the group's own table: finished games only
      const t = (group(g.chat).t ||= {}); for (const p of r.players) { const x = (t[p.id] ||= { n: '', w: 0, g: 0 }); x.n = E.clean(p.name); x.g++; if (p === w) x.w++; }
      const ids = Object.keys(t); if (ids.length > 200) for (const id of ids.sort((a, b) => t[a].w - t[b].w || t[a].g - t[b].g).slice(0, ids.length - 200)) delete t[id];
      save();
    }
    say(g, out.join('\n'), { reply_markup: btns([{ text: tr(l, 'b_again'), callback_data: 'g:new' }, { text: tr(l, 'b_imp'), callback_data: 'g:new:imp' }], [{ text: tr(l, 'b_open'), url: openUrl }]) });
  }
  function answered(g, from, text, asked) {   // asked: they replied to the bot or used /a, so tell them when something is off
    if (isImp(g)) return asked ? IG.text(g, from, text) : undefined;
    const r = g.r, uid = S(from.id); if (!r || r.state !== 'play' || r.turn !== uid) return;
    text = S(text || '').trim().replace(/^[«"“'(]+|[»"”').!?]+$/g, '').slice(0, 40);
    if (!asked && !ANS.known(text) && !ANS.find(r.q, text).length) return;   // ordinary chat, not an answer
    const e = E.answer(r, uid, text); if (!asked || !['spell', 'used', 'short'].includes(e) || (g.warn = (g.warn || 0) + 1) > 2) return;
    say(g, tr(g.lang, e === 'used' ? 'used' : 'spell', { p: tag(E.P(r, uid)), t: h(E.clean(text)) }), { reply_markup: { force_reply: true, selective: true, input_field_placeholder: tr(g.lang, 'ph') } });
  }

  // ---------- question of the day: one a day in every group, four buttons, one try each ----------
  // The same question for everyone, no repeats until the whole list is used. It pauses after 3 days without a single answer and wakes up with the next game.
  const QH = Number(process.env.GROUP_Q_HOUR_UTC ?? 13), QC = [30, 10], QED = new Map();   // 13 UTC = 18:00 in Tashkent
  const QORD = (() => { let s = 77; const r = () => (s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32; return TRIVIA.map((q, i) => [r(), i]).filter(x => TRIVIA[x[1]].d !== 3).sort((a, b) => a[0] - b[0]).map(x => x[1]); })();   // not the hard ones (d: 3)
  const qFor = d => { const n = Math.round(Date.parse(d) / 864e5), i = QORD[n % QORD.length], sh = [0, 1, 2, 3].map(k => [(n * 7919 + k * 104729 + i * 31) % 1009, k]).sort((a, b) => a[0] - b[0]).map(x => x[1]); return { i, sh }; };
  const qOpts = (q, l) => q['o_' + l] || q.o;
  function qText(G, l, closed) {
    const x = G.qd, q = TRIVIA[x.i]; if (!q) return ''; const n = x.ok + x.bad;
    return tr(l, 'q_t', { q: h(q['q_' + l] || q.q) }) + (closed ? tr(l, 'q_ans', { a: h(qOpts(q, l)[q.a]) }) + '\n' : tr(l, 'q_how', { a: QC[0], b: QC[1] })) + (n ? `\n\n${x.first ? tr(l, 'q_first', { p: `<b>${h(x.first)}</b>` }) + '\n' : closed ? tr(l, 'q_none') + '\n' : ''}${tr(l, 'q_n', { r: x.ok, w: x.bad })}` : '');
  }
  const qKb = (G, l) => { const q = TRIVIA[G.qd.i], o = qOpts(q, l), { sh } = qFor(G.qd.d), b = sh.map(k => ({ text: o[k], callback_data: `q:${G.qd.d}:${k}` })); return b.some(x => x.text.length > 18) ? btns(...b.map(x => [x])) : btns(b.slice(0, 2), b.slice(2)); };
  const qEdit = (chat, closed) => { const G = db.groups[chat], x = G?.qd; if (!x?.m) return; const l = G.lang || 'en', text = qText(G, l, closed), kb = closed ? undefined : qKb(G, l), m = x.m; return queue(chat, () => bot.api.editMessageText(chat, m, text, { parse_mode: 'HTML', ...(kb ? { reply_markup: kb } : {}) })); };
  async function quiz(ctx, chat, from, data) {
    const [, d, k] = data.split(':'), G = db.groups[chat], x = G?.qd, l = G?.lang || langFor(chat, from), uid = S(from.id), toast = (key, v) => ctx.answerCallbackQuery({ text: tr(l, key, v), show_alert: key !== 'q_old' }).catch(() => {});
    if (!x || x.d !== d || !TRIVIA[x.i]) return toast('q_old'); if (db.profile[uid]?.banned) return toast('a_ban'); if (x.u[uid]) return toast('q_dup');
    if (Object.keys(x.u).length >= 2000) return toast('q_old');
    const p = person(from), right = +k === TRIVIA[x.i].a, first = right && !x.first; x.u[uid] = 1; x[right ? 'ok' : 'bad']++; count('gq');
    if (right) { wallet(uid).coins += QC[first ? 0 : 1]; }
    if (first) { x.first = E.clean(p.name); const t = (G.t ||= {}), r = (t[uid] ||= { n: '', w: 0, g: 0 }); r.n = x.first; r.q = (r.q || 0) + 1; }
    save(); if (!QED.has(chat)) QED.set(chat, setTimeout(() => { QED.delete(chat); if (db.groups[chat]?.qd?.d === d) qEdit(chat); }, first ? 400 : 4000));   // many taps → one edit
    return right ? toast(first ? 'q_yes1' : 'q_yes', { c: QC[first ? 0 : 1] }) : toast('q_no');
  }
  let asking = false;
  async function askAll(force) {
    if (asking || !TRIVIA.length) return 0; asking = true; const d = today(); let n = 0;
    try {
      for (const [chat, G] of Object.entries(db.groups)) {
        if (G.out || G.qoff || G.qd?.d === d || GAMES.has(chat)) continue;   // never in the middle of a game: tried again a few minutes later
        if (G.qd) { if (!(G.qd.ok + G.qd.bad)) G.idle = (G.idle || 0) + 1; else delete G.idle; await qEdit(chat, true); }
        if (G.idle >= 3) { delete G.qd; G.idle = 3; if (!force) { save(); continue; } }
        const l = G.lang || 'en'; G.qd = { d, i: qFor(d).i, ok: 0, bad: 0, u: {} };
        const m = await say({ chat, thread: G.thread }, qText(G, l), { reply_markup: qKb(G, l) }); if (m) { G.qd.m = m.message_id; n++; } save();
      }
    } finally { asking = false; }
    if (n) console.log(`Question of the day: ${n} groups`); return n;
  }
  setInterval(() => { const u = new Date().getUTCHours(); if (u >= QH && u < QH + 3) askAll().catch(e => console.error('Question of the day:', e.message)); }, 4 * 60e3).unref?.();
  function setPanel(chat) {
    const G = group(chat), l = G.lang || 'en';
    return [tr(l, 'gs'), { parse_mode: 'HTML', reply_markup: btns([{ text: tr(l, G.qoff ? 'gs_off' : 'gs_on'), callback_data: 'gs:q' }], ['en', 'ru', 'uz'].map(x => ({ text: (x === l ? '• ' : '') + { en: 'English', ru: 'Русский', uz: 'O‘zbek' }[x], callback_data: 'gs:' + x }))) }];
  }

  // ---------- everything that happens in a group ----------
  const HI = new Map();
  function greet(chat, from, thread) {
    chat = S(chat); if (Date.now() - (HI.get(chat) || 0) < 20e3) return; HI.set(chat, Date.now());   // being added and "/start" arrive together
    const l = langFor(chat, from); const G = group(chat); delete G.out; delete G.oc; delete G.om; G.lang ||= l; if (thread) G.thread = thread; save(); say({ chat, thread }, tr(l, 'hi') + (G.qoff ? '' : tr(l, 'hi2')), { reply_markup: pickKb(l) });
  }
  const pickKb = l => btns([{ text: tr(l, 'b_los'), callback_data: 'g:new' }], [{ text: tr(l, 'b_imp'), callback_data: 'g:new:imp' }]);
  const isBoss = async (g, id, as) => S(id) === g.host || S(as) === g.chat ||   // as: an admin who writes in the group's name
    ['creator', 'administrator'].includes((await bot.api.getChatMember(g.chat, +id).catch(() => null))?.status);
  async function button(ctx) {
    const chat = S(ctx.chat.id), data = ctx.callbackQuery.data || '', from = ctx.from, uid = S(from.id), g = GAMES.get(chat), l = g?.lang || langFor(chat, from), toast = (k, alert) => ctx.answerCallbackQuery({ text: tr(l, k), show_alert: !!alert }).catch(() => {});
    if (g?.r && isImp(g) && (data === 'g:w' || data.startsWith('g:v:'))) return ctx.answerCallbackQuery({ text: data === 'g:w' ? IG.word(g, uid) : IG.choose(g, uid, data.slice(4)), show_alert: data === 'g:w' }).catch(() => {});
    if (data === 'g:w' || data.startsWith('g:v:')) return toast('a_gone', true);
    if (data === 'g:new' || data === 'g:new:imp') {
      if (db.profile[uid]?.banned) return toast('a_ban'); if (g?.r) return toast('a_late');
      if (g) return join(g, from, toast);   // someone was faster: just join theirs
      open(chat, from, ctx.callbackQuery.message?.message_thread_id && ctx.callbackQuery.message.is_topic_message ? ctx.callbackQuery.message.message_thread_id : undefined, data === 'g:new:imp' ? 'imp' : 'los'); return toast('a_in');
    }
    if (data.startsWith('q:')) return quiz(ctx, chat, from, data);
    if (data.startsWith('gs:')) {
      if (!(await isBoss({ chat, host: null }, from.id))) return toast('gs_no', true);
      const G = group(chat), k = data.slice(3); if (k === 'q') { if (G.qoff) { delete G.qoff; delete G.idle; } else G.qoff = 1; } else if (T[k]) { G.lang = k; if (g && !g.r) { g.lang = k; refresh(g); } }
      save(); ctx.answerCallbackQuery({ text: tr(G.lang, 'gs_ok') }).catch(() => {}); queue(chat, () => ctx.editMessageText(...setPanel(chat))); return;
    }
    if (!data.startsWith('g:')) return ctx.answerCallbackQuery().catch(() => {});
    if (!g) return toast('a_gone', true); if (g.r) return toast('a_late');
    if (data === 'g:join') return join(g, from, toast);
    if (g.host && uid !== g.host) return toast('a_host');
    if (data === 'g:go') { if (g.players.length < minOf(g)) return toast(isImp(g) ? 'i_need' : 'a_need'); ctx.answerCallbackQuery().catch(() => {}); return begin(g); }
    const nl = data.slice(4); if (T[nl] && data.startsWith('g:l:') && nl !== g.lang) { g.lang = nl; group(chat).lang = nl; save(); refresh(g); }
    return ctx.answerCallbackQuery().catch(() => {});
  }
  function join(g, from, toast) {
    const uid = S(from.id); if (db.profile[uid]?.banned) return toast('a_ban'); if (g.players.some(p => p.id === uid)) return toast('a_dup'); if (g.players.length >= MAX) return toast('a_full');
    g.players.push(person(from)); g.host ||= uid; save(); refresh(g); if (g.players.length >= MAX) begin(g); return toast('a_in');
  }
  async function message(ctx) {
    const m = ctx.message, chat = S(ctx.chat.id), from = ctx.from, text = m.text || '', g = GAMES.get(chat), thread = m.is_topic_message ? m.message_thread_id : undefined;
    if (m.migrate_to_chat_id) return moved(chat, m.migrate_to_chat_id);
    if (!text || !from) return;
    const c = text.match(/^\/(\w+)(?:@(\w+))?\s*([\s\S]*)$/);
    if (!c) { if (g?.r) answered(g, from, text, m.reply_to_message?.from?.id === bot.botInfo?.id); return; }
    if (c[2] && c[2].toLowerCase() !== username.toLowerCase()) return;   // meant for another bot
    const cmd = c[1].toLowerCase(), l = g?.lang || langFor(chat, from), at = { chat, thread };
    if (cmd === 'start' && /^imp/.test(c[3]) && !g && !db.profile[from.id]?.banned) { greet(chat, from, thread); open(chat, from, thread, 'imp'); return; }   // added from the Imposter screen of the app
    if (cmd === 'start' || cmd === 'help') return greet(chat, from, thread);
    if (cmd === 'settings') { group(chat).lang ||= l; save(); const [t, o] = setPanel(chat); return say(at, t, o); }
    if ((cmd === 'play' || cmd === 'game') && !g) return db.profile[from.id]?.banned ? undefined : say(at, tr(l, 'pick'), { reply_markup: pickKb(l) });
    if (['play', 'game', 'imposter', 'last'].includes(cmd)) { if (db.profile[from.id]?.banned) return; const e = open(chat, from, thread, cmd === 'imposter' ? 'imp' : 'los'); if (e === 'on') say(at, tr(l, 'running')); else if (e === 'lobby') join(g, from, () => {}); return; }
    if (cmd === 'a') { if (g?.r) answered(g, from, c[3], true); return; }
    if (cmd === 'top') {
      const t = Object.values(db.groups[chat]?.t || {}).sort((a, b) => b.w - a.w || (b.q || 0) - (a.q || 0) || a.g - b.g).slice(0, 10);
      return say(at, t.length ? tr(l, 'top') + '\n\n' + t.map((x, i) => `${['🥇', '🥈', '🥉'][i] || `${i + 1}.`} ${h(x.n)} · ${tr(l, 'wins', { w: x.w, g: x.g })}${x.q ? ` · ⚡ ${x.q}` : ''}`).join('\n') : tr(l, 'top0'), { reply_markup: pickKb(l) });
    }
    if (cmd === 'stopgame' || cmd === 'stop') { if (!g) return say(at, tr(l, 'nogame')); if (!(await isBoss(g, from.id, m.sender_chat?.id))) return say(at, tr(l, 'stopno')); if (GAMES.get(chat) !== g) return; drop(chat); return say(at, tr(l, 'off'), { reply_markup: pickKb(l) }); }
    if (cmd === 'leave' && g) {
      const uid = S(from.id), p = g.players.find(x => x.id === uid) || (g.r && !isImp(g) && E.P(g.r, uid)); if (!p) return;
      if (!g.r) { g.players = g.players.filter(x => x !== p); if (g.host === uid) g.host = g.players[0]?.id || null; return refresh(g); }
      if (isImp(g)) return IG.leave(g, uid);
      if (p.lives > 0) { say(g, tr(l, 'bye', { p: nm(p) })); E.leave(g.r, uid); }
    }
  }
  // Must be registered before every other bot handler: in groups only this file answers (Mini App buttons are not allowed there)
  bot.use(async (ctx, next) => {
    if (!ctx.chat || ctx.chat.type === 'private') return next();
    if (!['group', 'supergroup'].includes(ctx.chat.type)) return;
    if (ctx.callbackQuery) return button(ctx);
    if (ctx.message) return message(ctx);
    const mc = ctx.myChatMember; if (!mc) return;
    const was = ['member', 'administrator'].includes(mc.old_chat_member.status), is = ['member', 'administrator'].includes(mc.new_chat_member.status);
    const id = S(ctx.chat.id);
    if (!is) { drop(id); if (db.groups[id]) { db.groups[id].out = today(); save(); } } else if (!was) { count('gnew'); greet(ctx.chat.id, ctx.from); }
  });
  // the same commands in a private chat: show how to add the bot to a group
  bot.command(['play', 'game', 'group', 'imposter', 'last'], ctx => { const l = db.profile[ctx.from.id]?.lang || tgLang(ctx.from.language_code); return ctx.reply(tr(l, 'priv'), { reply_markup: btns([{ text: tr(l, 'b_group'), url: addUrl }]) }); });

  const CMD = { en: ['Start a game in this group', 'Play Imposter', 'Best players in this group', 'Stop the game', 'Leave the game', 'Question of the day, language'], ru: ['Начать игру в группе', 'Играть в «Самозванца»', 'Лучшие игроки группы', 'Остановить игру', 'Выйти из игры', 'Вопрос дня и язык'], uz: ['Guruhda o‘yin boshlash', '«Josus» o‘ynash', 'Guruhning eng yaxshi o‘yinchilari', 'O‘yinni to‘xtatish', 'O‘yindan chiqish', 'Kun savoli va til'] };
  const setCommands = (left = 3) => Promise.all(Object.entries(CMD).map(([l, d]) => bot.api.setMyCommands(['play', 'imposter', 'top', 'stopgame', 'leave', 'settings'].map((c, i) => ({ command: c, description: d[i] })), { scope: { type: 'all_group_chats' }, ...(l === 'en' ? {} : { language_code: l }) }))).catch(e => { console.error('Group commands:', e.message); if (left > 0) setTimeout(setCommands, 60e3, left - 1).unref(); });
  const purge = uid => { for (const G of Object.values(db.groups)) { if (G.t) delete G.t[uid]; if (G.qd?.u) delete G.qd.u[uid]; } };
  return { setCommands, purge, askAll, GAMES, T, addUrl, IG };
};
