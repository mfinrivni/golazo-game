'use strict';
// The game of the week: every Saturday at 21:00, on the player's own clock, the bot (notify.js) invites to one game with friends, each week to the next one.
// Its button opens a new room at once (?new=…, index.html). Only players of the last 14 days get it, and it can be turned off in /settings with "Friends".
// A Saturday begins at 05:00 in Tashkent (days are in UTC). For another game: add its key to ORDER and its text below.
const START = '2027-01-02', ORDER = ['auc', 'imp', 'los', 'pen'];
const T = {
  auc: {
    en: ['🔨 Play an Auction with a friend today!\n\nEach of you has 100 million. Buy 5 players: whose team will be stronger?', '🔨 Open a room'],
    ru: ['🔨 Сыграй сегодня с другом в Аукцион!\n\nУ каждого из вас 100 миллионов. Купите по 5 игроков: чья команда будет сильнее?', '🔨 Открыть комнату'],
    uz: ['🔨 Bugun do‘stingiz bilan Auksion o‘ynang!\n\nHar biringizda 100 million bor. 5 tadan futbolchi sotib oling: kimning jamoasi kuchliroq bo‘ladi?', '🔨 Xona ochish'],
  },
  imp: {
    en: ['🕵️ Play Imposter with your friends today!\n\nEveryone gets the same secret footballer, only one of you doesn’t. Give clues and find him. You need 3 to 6 people.', '🕵️ Open a room'],
    ru: ['🕵️ Сыграйте сегодня с друзьями в «Самозванца»!\n\nВсе получают одного секретного футболиста, и только один из вас нет. Давайте подсказки и найдите его. Нужно от 3 до 6 человек.', '🕵️ Открыть комнату'],
    uz: ['🕵️ Bugun do‘stlaringiz bilan «Josus» o‘ynang!\n\nHammaga bir xil yashirin futbolchi beriladi, faqat bittangizga berilmaydi. Ishoralar bering va uni toping. 3–6 kishi kerak.', '🕵️ Xona ochish'],
  },
  los: {
    en: ['🏆 Who knows football best among your friends?\n\nPlay Last one standing today: one question, many answers, 20 seconds each. A wrong answer costs a life. 2 to 8 people.', '🏆 Open a room'],
    ru: ['🏆 Кто из друзей знает футбол лучше всех?\n\nСыграйте сегодня в «Последнего героя»: один вопрос, много ответов, по 20 секунд. Ошибка отнимает жизнь. От 2 до 8 человек.', '🏆 Открыть комнату'],
    uz: ['🏆 Do‘stlaringiz orasida futbolni kim eng yaxshi biladi?\n\nBugun «Oxirgi qahramon» o‘ynang: bitta savol, ko‘p javob, har biriga 20 soniya. Xato javob bitta jonni oladi. 2–8 kishi.', '🏆 Xona ochish'],
  },
  pen: {
    en: ['⚽ Challenge a friend to a live penalty duel today!\n\nOne shoots, the other saves that very shot. Then you swap.', '⚽ Open a room'],
    ru: ['⚽ Вызови сегодня друга на дуэль пенальти вживую!\n\nОдин бьёт, другой отбивает этот же удар. Потом меняетесь.', '⚽ Открыть комнату'],
    uz: ['⚽ Bugun do‘stingizni jonli penalti dueliga chaqiring!\n\nBiringiz zarba berasiz, ikkinchingiz shu zarbani qaytarasiz. Keyin almashasiz.', '⚽ Xona ochish'],
  },
};
module.exports = function ({ today, WEBAPP_URL }) {
  const of = d => { const k = Math.round((Date.parse(d) - Date.parse(START)) / 864e5); return k >= 0 && k % 7 === 0 ? ORDER[k / 7 % ORDER.length] : null; };   // the game of this day, or null
  const line = p => { const d = today(), g = of(d); if (!g || p.since >= d) return null; const [t, b] = T[g][p.lang] || T[g].en; return { g, t, b, u: `${WEBAPP_URL}?new=${g}` }; };
  return { of, line };
};
