// "Imposter" inside a Telegram group. Everyone gets the same secret footballer or club, one player does not.
// The secret word is shown in a pop-up that only the person who taps the button can see, so nobody has to open the bot first
// and it needs no admin rights. Clues are replies to the bot, votes are buttons. groupgame.js owns the sign-up and the messages.
module.exports = function ({ GAMES, tr, h, nm, tag, say, edit, btns, group, save, count, clean, today, openUrl, IMPO }) {
  const S = String, MIN = 3, MAX = 10, MS = { look: 30000, turn: 45000, away: 20000, vote: 75000, guess: 40000, again: 3000 };
  const P = (r, id) => r.players.find(p => p.id === S(id)), live = r => r.order.map(id => P(r, id)).filter(Boolean);
  const after = (r, ms, fn) => { clearTimeout(r.timer); r.timer = setTimeout(() => { r.timer = null; if (!r.dead) fn(); }, ms); };
  const stop = r => { r.dead = true; clearTimeout(r.timer); clearTimeout(r.vt); };
  const reply = l => ({ reply_markup: { force_reply: true, selective: true, input_field_placeholder: tr(l, 'i_ph') } });
  const wordRow = l => [{ text: tr(l, 'i_b_word'), callback_data: 'g:w' }];
  const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

  function begin(g) {
    g.r = { g: 'imp', players: g.players, order: g.players.map(p => p.id), spoilt: 0, seen: (group(g.chat).iw || []).slice(-25) };
    count('gimp'); deal(g);
  }
  function deal(g) {   // a new secret and a new imposter
    const r = g.r, l = g.lang; for (let i = 0; i < 30; i++) { r.secret = IMPO.secret(); if (!r.seen.includes(r.secret.text)) break; }
    r.seen.push(r.secret.text); group(g.chat).iw = r.seen.slice(-25); save();
    shuffle(r.order); r.imp = r.order[Math.floor(Math.random() * r.order.length)]; if (r.order[0] === r.imp) r.order.push(r.order.shift());   // he never has to speak first
    Object.assign(r, { state: 'look', looked: new Set(), clues: [], votes: {}, round: 1, rounds: r.order.length > 5 ? 1 : 2, at: -1, turn: null, warned: {}, guess: null });
    after(r, MS.look + 8000, () => turn(g));
    say(g, tr(l, 'i_deal', { l: live(r).map(tag).join(', '), s: MS.look / 1000 }), { reply_markup: btns(wordRow(l)) }).then(m => { if (m && !r.dead && r.state === 'look') after(r, r.looked.size >= r.order.length ? 500 : MS.look, () => turn(g)); });
  }
  function word(g, uid) {   // → the pop-up, for his eyes only
    const r = g.r, l = g.lang; if (!r || !P(r, uid) || !r.order.includes(uid)) return tr(l, 'i_notin');
    const kind = tr(l, r.secret.kind === 'club' ? 'i_club' : 'i_player');
    if (r.state === 'look' && !r.looked.has(uid)) { r.looked.add(uid); if (r.looked.size >= r.order.length) after(r, 2500, () => turn(g)); }
    return uid === r.imp ? tr(l, 'i_imp', { k: kind }) : tr(l, 'i_word', { w: r.secret.text, k: kind });
  }
  const said = r => r.clues.filter(c => c.text).map(c => `• <b>${h(clean(P(r, c.id)?.name || c.name))}</b>: ${h(c.text)}`).join('\n');
  function turn(g) {
    const r = g.r, l = g.lang; r.state = 'clues'; r.at++;
    if (r.at >= r.order.length) {
      if (!r.clues.some(c => c.round === r.round && c.text)) return end(g, null, 'idle');
      r.at = 0; r.round++;
    }
    if (r.round > r.rounds) return vote(g);
    const id = r.turn = r.order[r.at], p = P(r, id), last = r.clues.filter(c => c.id === id).at(-1), ms = last && !last.text ? MS.away : MS.turn, n = r.clues.length, out = [];
    if (r.at === 0) out.push(tr(l, 'i_round', { n: r.round, m: r.rounds }), ''); if (said(r)) out.push(said(r), '');
    out.push(tr(l, 'i_turn', { p: tag(p), s: ms / 1000 }));
    const late = () => { r.clues.push({ id, name: p.name, round: r.round, text: '' }); say(g, tr(l, 'i_time', { p: nm(p) })); turn(g); };
    after(r, ms + 15000, late);
    say(g, out.join('\n'), reply(l)).then(m => { if (m && !r.dead && r.state === 'clues' && r.turn === id && r.clues.length === n) after(r, ms, late); });
  }
  function text(g, from, raw) {   // a reply to the bot (or /a): a clue, or the caught imposter's guess
    const r = g.r, l = g.lang, uid = S(from.id), t = S(raw || '').trim().replace(/\s+/g, ' ').slice(0, 60); if (!r || t.length < 2) return;
    if (r.state === 'guess' && uid === r.imp) { r.guess = clean(t); const ok = IMPO.guess(r.secret, t); return end(g, ok ? 'imp' : 'crew', ok ? 'stole' : 'caught'); }
    if (r.state !== 'clues' || r.turn !== uid) return; const p = P(r, uid);
    if (clean(t) !== t) { if (!r.warned[uid]) { r.warned[uid] = 1; say(g, tr(l, 'i_rude', { p: tag(p) }), reply(l)); } return; }
    if (uid !== r.imp && IMPO.gives(r.secret, t)) return spoil(g, p);   // the imposter may say it by luck: then the others know what to think
    r.clues.push({ id: uid, name: p.name, round: r.round, text: t }); turn(g);
  }
  function spoil(g, p) {   // someone wrote the secret itself: everybody has read it, so a new one is dealt
    const r = g.r, l = g.lang; r.state = 'spoilt'; clearTimeout(r.timer); r.spoilt++; p.sp = (p.sp || 0) + 1; const w = r.secret.text, off = p.sp > 1; if (off) r.order = r.order.filter(id => id !== p.id);
    say(g, tr(l, 'i_spoil', { p: nm(p), w: h(w) }) + (off ? '\n' + tr(l, 'i_off', { p: nm(p) }) : ''));
    if (r.spoilt > 3 || r.order.length < MIN) return end(g, null, r.order.length < MIN ? 'few' : 'idle');
    after(r, MS.again, () => deal(g));
  }
  // ---------- the vote ----------
  const voteText = g => { const r = g.r, n = Object.keys(r.votes).length; return `${said(r)}\n\n${tr(g.lang, 'i_vote', { s: MS.vote / 1000 })}\n${tr(g.lang, 'i_voted', { n, m: r.order.length })}`; };
  const voteKb = g => { const b = live(g.r).map(p => ({ text: clean(p.name).slice(0, 24), callback_data: 'g:v:' + p.id })), rows = []; while (b.length) rows.push(b.splice(0, 2)); return btns(...rows, wordRow(g.lang)); };
  function vote(g) {
    const r = g.r; r.state = 'vote'; r.closing = false; r.votes = {}; r.turn = null; after(r, MS.vote + 15000, () => tally(g));
    say(g, voteText(g), { reply_markup: voteKb(g) }).then(m => { if (!m || r.dead || r.state !== 'vote') return; r.vm = m.message_id; after(r, MS.vote, () => tally(g)); });
  }
  function choose(g, uid, target) {   // → what the pop-up says
    const r = g.r, l = g.lang; if (r?.state !== 'vote') return tr(l, 'i_noVote'); if (!r.order.includes(uid)) return tr(l, 'i_notin');
    if (uid === target) return tr(l, 'i_self'); const p = r.order.includes(target) && P(r, target); if (!p) return tr(l, 'i_noVote');
    r.votes[uid] = target;
    if (r.closing || Object.keys(r.votes).length >= r.order.length) { if (!r.closing) { r.closing = true; after(r, 900, () => tally(g)); } }   // all in: a moment to change your mind, then it closes
    else if (!r.vt) r.vt = setTimeout(() => { r.vt = null; if (!r.dead && r.state === 'vote' && r.vm) edit({ ...g, msg: r.vm }, voteText(g), voteKb(g)); }, 3500);   // several votes → one edit
    return tr(l, 'i_chose', { p: clean(p.name) });
  }
  function tally(g) {
    const r = g.r, l = g.lang, by = {}; for (const [a, b] of Object.entries(r.votes)) (by[b] ||= []).push(a);
    const top = Object.entries(by).sort((a, b) => b[1].length - a[1].length), tie = top.length > 1 && top[0][1].length === top[1][1].length;
    r.state = 'count'; clearTimeout(r.vt); r.res = top.map(([id, v]) => `${h(clean(P(r, id).name))} ← ${v.map(x => h(clean(P(r, x)?.name || '…'))).join(', ')}`).join('\n');
    if (r.vm) edit({ ...g, msg: r.vm }, voteText(g));
    if (!top.length) return end(g, null, 'idle'); if (tie) return end(g, 'imp', 'tie'); if (top[0][0] !== r.imp) return end(g, 'imp', 'wrong', top[0][0]);
    r.state = 'guess'; const p = P(r, r.imp), late = () => end(g, 'crew', 'caught'); after(r, MS.guess + 15000, late);
    say(g, `${tr(l, 'i_votes')}\n${r.res}\n\n${tr(l, 'i_caught', { p: tag(p), k: tr(l, r.secret.kind === 'club' ? 'i_club' : 'i_player'), s: MS.guess / 1000 })}`, reply(l)).then(m => { if (m && !r.dead && r.state === 'guess') after(r, MS.guess, late); });
  }
  function end(g, win, why, who) {   // win: 'crew', 'imp' or null (nobody)
    const r = g.r, l = g.lang; stop(r); r.state = 'end'; r.win = win; r.why = why; if (GAMES.get(g.chat) === g) GAMES.delete(g.chat);
    const imp = P(r, r.imp), out = [], fair = win && r.clues.filter(c => c.text).length >= Math.min(r.order.length, 3) && Object.keys(r.votes).length >= 2, won = id => (win === 'imp' ? id === r.imp : id !== r.imp);
    if (r.res && why !== 'caught' && why !== 'stole') out.push(tr(l, 'i_votes'), r.res, '');
    out.push(tr(l, 'i_e_' + why, { p: who ? nm(P(r, who)) : imp ? nm(imp) : '…', g: h(r.guess || '') }));
    if (r.guess && why === 'caught') out.push(tr(l, 'i_guess', { g: h(r.guess) }));
    out.push('', win ? tr(l, win === 'imp' ? 'i_w_imp' : 'i_w_crew') : tr(l, 'nowin'), tr(l, 'i_was', { p: imp ? nm(imp) : '…', w: h(r.secret.text) }));
    r.coins = {}; if (fair) {
      const t = (group(g.chat).t ||= {}), names = [];
      for (const id of r.order) { const p = P(r, id), x = (t[id] ||= { n: '', w: 0, g: 0 }); x.n = clean(p.name); x.g++; if (won(id)) { x.w++; const c = IMPO.pay(id, win === 'imp'); if (c) r.coins[id] = c; names.push(`${h(clean(p.name))}${c ? ` +${c} 🪙` : ''}`); } }
      out.push('', '🏅 ' + names.join(' · ')); if (Object.keys(r.coins).length) out.push('', tr(l, 'coins')); save();
    }
    say(g, out.join('\n'), { reply_markup: btns([{ text: tr(l, 'b_again'), callback_data: 'g:new:imp' }, { text: tr(l, 'b_los'), callback_data: 'g:new' }], [{ text: tr(l, 'b_open'), url: openUrl }]) });
  }
  function leave(g, uid) {
    const r = g.r, i = r.order.indexOf(uid); if (i < 0) return; say(g, tr(g.lang, 'bye', { p: nm(P(r, uid)) }));
    if (uid === r.imp) return end(g, null, 'left'); r.order.splice(i, 1); if (r.order.length < MIN) return end(g, null, 'few');
    delete r.votes[uid]; for (const [a, b] of Object.entries(r.votes)) if (b === uid) delete r.votes[a];
    r.looked.delete(uid); if (r.state === 'look' && r.looked.size >= r.order.length) after(r, 1500, () => turn(g));
    if (r.state === 'clues') { if (i < r.at) r.at--; else if (i === r.at) { r.at--; turn(g); } }
    if (r.state === 'vote' && !r.closing) { if (Object.keys(r.votes).length >= r.order.length) { r.closing = true; after(r, 500, () => tally(g)); } else if (r.vm) edit({ ...g, msg: r.vm }, voteText(g), voteKb(g)); }
  }

  const T = {
    en: { pick: '⚽ <b>What shall we play?</b>\n\n🏆 <b>Last one standing</b>: take turns naming players, clubs or countries. 2 to 10 people.\n\n🕵️ <b>Imposter</b>: everyone knows the secret footballer, except one of you. Find him! 3 to 10 people.', b_los: '🏆 Last one standing', b_imp: '🕵️ Imposter',
      i_lob: '🕵️ <b>Imposter</b>\n\n1. Everyone gets the same secret footballer or club. One of you doesn’t: he is the imposter.\n2. On your turn, <b>reply to the bot’s message</b> with one short clue, without saying the name.\n3. Then everyone votes for the imposter.\n4. If you catch him, he can still steal the win by guessing the secret.\n\n<b>Players ({n}/{m}):</b> {l}', i_few: '🕵️ <b>Imposter</b>\n\nNot enough players this time: at least 3 people have to join.', i_need: 'At least 3 players have to join first.',
      i_b_word: '👁 See my word', i_deal: '🕵️ <b>The words are ready!</b>\n\n{l}\n\nTap the button below. Only you will see your word, nobody else can. The first clue is in {s} seconds.', i_player: 'footballer', i_club: 'club', i_word: '🤫 The secret {k}:\n\n{w}\n\nOne player doesn’t know it. Give a clue that shows you do, but don’t make it too easy for him.', i_imp: '🕵️ You are the IMPOSTER!\n\nThe others know a secret {k}. Listen to their clues, blend in and don’t get caught.', i_notin: 'You’re not in this game. Join the next one!',
      i_ph: 'One short clue…', i_round: '💬 <b>Round {n} of {m}</b>', i_turn: '👉 {p}, <b>reply to this message</b> with one short clue. Don’t say the name! ({s} s)', i_time: '⏰ {p} said nothing.', i_rude: '🙏 {p}, please keep it clean and send another clue.', i_spoil: '🙈 {p} gave the secret away! It was <b>{w}</b>. Everyone gets a new word…', i_off: '{p} did it twice and is out of this game.',
      i_vote: '🗳 <b>Who is the imposter?</b>\nTap a name. You can change your mind until everyone has voted ({s} s).', i_voted: '✅ Voted: {n} of {m}', i_chose: 'Your vote: {p}', i_self: 'You can’t vote for yourself.', i_noVote: 'There is no vote right now.', i_votes: '🗳 <b>The votes</b>',
      i_caught: '🎯 {p}, they caught you! One last chance: <b>reply to this message</b> with the secret {k} and you win anyway ({s} s).', i_guess: 'His guess: {g}', i_was: '🕵️ The imposter was {p}. The secret was <b>{w}</b>.', i_w_imp: '🕵️ <b>The imposter wins!</b>', i_w_crew: '🎉 <b>The team wins!</b>',
      i_e_caught: '🎯 {p} was caught and couldn’t name the secret.', i_e_stole: '😱 {p} was caught, but guessed the secret: {g}!', i_e_tie: '🤷 The votes were level, so the imposter gets away.', i_e_wrong: '🙃 You picked {p}, but it wasn’t him!', i_e_idle: '😴 Nobody is playing, so the game is over.', i_e_left: '👋 The imposter left the game.', i_e_few: '👋 Too few players are left.' },
    ru: { pick: '⚽ <b>Во что сыграем?</b>\n\n🏆 <b>Последний герой</b>: по очереди называйте игроков, клубы или страны. От 2 до 10 человек.\n\n🕵️ <b>Самозванец</b>: все знают секретного футболиста, кроме одного из вас. Найдите его! От 3 до 10 человек.', b_los: '🏆 Последний герой', b_imp: '🕵️ Самозванец',
      i_lob: '🕵️ <b>Самозванец</b>\n\n1. Все получают одного и того же секретного футболиста или клуб. Кроме одного: он самозванец.\n2. В свой ход <b>ответь на сообщение бота</b> одной короткой подсказкой, не называя имя.\n3. Потом все голосуют, кто самозванец.\n4. Если его поймали, он ещё может украсть победу, угадав секрет.\n\n<b>Игроки ({n}/{m}):</b> {l}', i_few: '🕵️ <b>Самозванец</b>\n\nНе хватило игроков: нужно хотя бы 3.', i_need: 'Сначала должны вступить хотя бы 3 игрока.',
      i_b_word: '👁 Моё слово', i_deal: '🕵️ <b>Слова готовы!</b>\n\n{l}\n\nНажмите кнопку ниже. Своё слово увидишь только ты, больше никто. Первая подсказка через {s} секунд.', i_player: 'футболист', i_club: 'клуб', i_word: '🤫 Секретный {k}:\n\n{w}\n\nОдин игрок его не знает. Дай подсказку, чтобы было видно, что ты знаешь, но не слишком лёгкую.', i_imp: '🕵️ Ты САМОЗВАНЕЦ!\n\nОстальные знают секрет, это {k}. Слушай подсказки, не выделяйся и не попадись.', i_notin: 'Ты не в этой игре. Заходи в следующую!',
      i_ph: 'Короткая подсказка…', i_round: '💬 <b>Раунд {n} из {m}</b>', i_turn: '👉 {p}, <b>ответь на это сообщение</b> одной короткой подсказкой. Имя не называй! ({s} с)', i_time: '⏰ {p}: подсказки нет.', i_rude: '🙏 {p}, без грубостей, пожалуйста. Пришли другую подсказку.', i_spoil: '🙈 {p} выдаёт секрет! Это был <b>{w}</b>. Все получают новое слово…', i_off: '{p} делает это второй раз и выбывает из игры.',
      i_vote: '🗳 <b>Кто самозванец?</b>\nНажми на имя. Выбор можно менять, пока не проголосуют все ({s} с).', i_voted: '✅ Проголосовали: {n} из {m}', i_chose: 'Твой голос: {p}', i_self: 'За себя голосовать нельзя.', i_noVote: 'Сейчас нет голосования.', i_votes: '🗳 <b>Голоса</b>',
      i_caught: '🎯 {p}, тебя поймали! Последний шанс: <b>ответь на это сообщение</b>, назови секрет ({k}), и победа твоя ({s} с).', i_guess: 'Его ответ: {g}', i_was: '🕵️ Самозванцем был(а) {p}. Секрет: <b>{w}</b>.', i_w_imp: '🕵️ <b>Самозванец победил!</b>', i_w_crew: '🎉 <b>Команда победила!</b>',
      i_e_caught: '🎯 {p}: пойман, и секрет назвать не удалось.', i_e_stole: '😱 {p}: пойман, но секрет угадан: {g}!', i_e_tie: '🤷 Голоса разделились поровну, самозванец ушёл.', i_e_wrong: '🙃 Вы выбрали {p}, но это не самозванец!', i_e_idle: '😴 Никто не играет, поэтому игра окончена.', i_e_left: '👋 Самозванец вышел из игры.', i_e_few: '👋 Осталось слишком мало игроков.' },
    uz: { pick: '⚽ <b>Nima o‘ynaymiz?</b>\n\n🏆 <b>Oxirgi qahramon</b>: navbat bilan futbolchi, klub yoki davlat nomini ayting. 2 dan 10 kishigacha.\n\n🕵️ <b>Josus</b>: yashirin futbolchini hamma biladi, faqat bittangiz bilmaydi. Uni toping! 3 dan 10 kishigacha.', b_los: '🏆 Oxirgi qahramon', b_imp: '🕵️ Josus',
      i_lob: '🕵️ <b>Josus</b>\n\n1. Hammaga bir xil yashirin futbolchi yoki klub beriladi. Faqat bittangizga berilmaydi: u josus.\n2. Navbatingizda <b>bot xabariga javob (reply) yozing</b>: ismni aytmasdan bitta qisqa ishora.\n3. Keyin hamma josus kimligiga ovoz beradi.\n4. Josus topilsa ham, sirni topib g‘alabani o‘g‘irlashi mumkin.\n\n<b>O‘yinchilar ({n}/{m}):</b> {l}', i_few: '🕵️ <b>Josus</b>\n\nO‘yinchilar yetmadi: kamida 3 kishi kerak.', i_need: 'Avval kamida 3 o‘yinchi qo‘shilishi kerak.',
      i_b_word: '👁 So‘zimni ko‘rish', i_deal: '🕵️ <b>So‘zlar tayyor!</b>\n\n{l}\n\nPastdagi tugmani bosing. So‘zingizni faqat o‘zingiz ko‘rasiz, boshqa hech kim. Birinchi ishora {s} soniyadan keyin.', i_player: 'futbolchi', i_club: 'klub', i_word: '🤫 Yashirin {k}:\n\n{w}\n\nBir o‘yinchi buni bilmaydi. Bilishingizni ko‘rsatadigan ishora bering, lekin juda oson bo‘lmasin.', i_imp: '🕵️ Siz JOSUSSIZ!\n\nQolganlar yashirin {k} kimligini biladi. Ishoralarni tinglang, o‘zingizni sezdirmang.', i_notin: 'Siz bu o‘yinda emassiz. Keyingisiga qo‘shiling!',
      i_ph: 'Bitta qisqa ishora…', i_round: '💬 <b>{n}-raund ({m} tadan)</b>', i_turn: '👉 {p}, <b>shu xabarga javob yozing</b>: bitta qisqa ishora. Ismni aytmang! ({s} s)', i_time: '⏰ {p} hech narsa yozmadi.', i_rude: '🙏 {p}, iltimos, odobli bo‘ling va boshqa ishora yuboring.', i_spoil: '🙈 {p} sirni aytib qo‘ydi! Bu <b>{w}</b> edi. Hammaga yangi so‘z beriladi…', i_off: '{p} buni ikkinchi marta qildi va o‘yindan chiqdi.',
      i_vote: '🗳 <b>Josus kim?</b>\nIsmni bosing. Hamma ovoz bermaguncha fikringizni o‘zgartirishingiz mumkin ({s} s).', i_voted: '✅ Ovoz berdi: {n} / {m}', i_chose: 'Ovozingiz: {p}', i_self: 'O‘zingizga ovoz bera olmaysiz.', i_noVote: 'Hozir ovoz berish yo‘q.', i_votes: '🗳 <b>Ovozlar</b>',
      i_caught: '🎯 {p}, sizni topishdi! Oxirgi imkoniyat: <b>shu xabarga javob yozing</b>, yashirin {k} nomini toping va baribir yutasiz ({s} s).', i_guess: 'Uning javobi: {g}', i_was: '🕵️ Josus {p} edi. Sir: <b>{w}</b>.', i_w_imp: '🕵️ <b>Josus yutdi!</b>', i_w_crew: '🎉 <b>Jamoa yutdi!</b>',
      i_e_caught: '🎯 {p} topildi va sirni ayta olmadi.', i_e_stole: '😱 {p} topildi, lekin sirni topdi: {g}!', i_e_tie: '🤷 Ovozlar teng bo‘ldi, josus qutulib qoldi.', i_e_wrong: '🙃 Siz {p}ni tanladingiz, lekin u josus emas edi!', i_e_idle: '😴 Hech kim o‘ynamayapti, shuning uchun o‘yin tugadi.', i_e_left: '👋 Josus o‘yindan chiqdi.', i_e_few: '👋 Juda kam o‘yinchi qoldi.' },
  };
  return { T, MIN, MAX, MS, begin, word, text, choose, leave, stop };
};
