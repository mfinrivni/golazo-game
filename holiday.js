'use strict';
// Holiday gifts: free days of Premium for every player, once. They come with the one message of the day (notify.js) at the hour the player usually plays, in his language;
// who gets no messages, or opens the game first, finds the gift in the game. The free trial stays for later. New players of the same day get it the next day.
// from … to: days in UTC (a day begins at 05:00 in Tashkent). For the next holiday add a line with a new id. p.hol = the last gift he got
const GIFTS = [{ id: 'ny2027', from: '2026-12-31', to: '2027-01-03', days: 3 }];
const T = {
  en: '🎄 Happy New Year!\n\nHere is a gift for you: {n} days of Golazo Premium. It is on now 👑\n\n• Unlimited 3D games and penalty duels\n• Gold name and badge\n• Special look: 3 shirts, gold boots, celebrations\n\nYou pay nothing. It ends by itself.',
  ru: '🎄 С Новым годом!\n\nПодарок для тебя: {n} дня Golazo Premium. Он уже включён 👑\n\n• 3D-игры и дуэли пенальти без ограничений\n• Золотое имя и значок\n• Особый вид: 3 формы, золотые бутсы, празднования\n\nПлатить не нужно, он закончится сам.',
  uz: '🎄 Yangi yilingiz muborak!\n\nSizga sovg‘a: {n} kunlik Golazo Premium. U hozir yoqildi 👑\n\n• 3D o‘yinlar va penalti duellari cheklovsiz\n• Oltin ism va nishon\n• Maxsus ko‘rinish: 3 ta forma, oltin butsa, bayramlar\n\nHech narsa to‘lamaysiz, u o‘zi tugaydi.',
};
module.exports = function ({ db, save, today, PREM, count = () => {} }) {
  const now = () => { const d = today(); return GIFTS.find(g => d >= g.from && d <= g.to); };
  const waiting = (p, all) => { const g = now(); return g && p && !p.banned && p.hol !== g.id && (all || !(p.since >= today())) ? g : null; };
  function give(uid, told) {   // → true when he got it now. told: another message says it (newyear.js), so no window in the game, and new players of the same day get it too
    const p = db.profile[uid], g = waiting(p, told); if (!g) return false;
    p.hol = g.id; PREM.gift(uid, g.days); if (!told) p.pop = [...(p.pop || []), { k: 'hol', d: g.days }].slice(-4); count('hol'); save(); return true;
  }
  const line = p => { const g = waiting(p); return g ? (T[p.lang] || T.en).replace('{n}', g.days) : null; };   // for the message of the day
  return { give, line };
};
