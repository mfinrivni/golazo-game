// Live games with friends in a private room: "Last one standing" (los, 2–8 players) and "Football tic-tac-toe" (ttt, 2 players).
// Rooms live in memory, like Imposter: a server restart closes them. Only coins and the daily reward count are saved.
module.exports = function ({ app, auth, save, wallet, profile, who, bot, PLAYERS, PROMPTS, CLUB_NAMES, GRID_NATS, gridFits, gridAnswers, norm, lev, BLOCK, CODE_ABC, today }) {
  const crypto = require('crypto');
  const ROOMS = {}, REWARDED_PER_DAY = 5, rnd = n => crypto.randomInt(n);
  const shuffle = a => { a = [...a]; for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; };
  const G = { los: { min: 2, max: 8 }, ttt: { min: 2, max: 2 } };
  const LIVES = 2, TURN = 20000, TURN_FIRST = 27000, PAUSE = 5500, TTT_TURN = 45000, GRACE = 900;

  // ---------- question lists: only lists where EVERY right answer is known, because a wrong "no" costs a life ----------
  const COMPLETE = ['wc-winners', 'ucl-winners', 'ballon-dor', 'wc-hosts', 'euro-winners', 'pl-golden-boot', 'copa-america', 'europa-winners', 'bundesliga-winners',
    'ligue1-2000', 'zlatan-clubs', 'pl-managers', 'afcon-winners', 'asian-cup', 'libertadores', 'olympic-gold'];
  const LISTS = [...PROMPTS.filter(p => COMPLETE.includes(p.id)), ...require('./lists.json')];

  // ---------- answers in English, Russian or Uzbek ----------
  const ISO = { Argentina: 'AR', Brazil: 'BR', France: 'FR', Spain: 'ES', Germany: 'DE', Portugal: 'PT', Netherlands: 'NL', Uzbekistan: 'UZ', 'United States': 'US', Mexico: 'MX', Canada: 'CA', Belgium: 'BE', Croatia: 'HR', Uruguay: 'UY', Colombia: 'CO',
    Morocco: 'MA', Japan: 'JP', 'South Korea': 'KR', Senegal: 'SN', Switzerland: 'CH', Iran: 'IR', Australia: 'AU', Turkey: 'TR', Norway: 'NO', Sweden: 'SE', Austria: 'AT', Egypt: 'EG', Algeria: 'DZ', 'Ivory Coast': 'CI', Ghana: 'GH', Tunisia: 'TN', Ecuador: 'EC',
    Paraguay: 'PY', 'Saudi Arabia': 'SA', Qatar: 'QA', Iraq: 'IQ', Jordan: 'JO', 'Czech Republic': 'CZ', 'Bosnia and Herzegovina': 'BA', 'South Africa': 'ZA', 'DR Congo': 'CD', Congo: 'CG', 'Cape Verde': 'CV', Panama: 'PA', Haiti: 'HT', Curacao: 'CW', 'New Zealand': 'NZ',
    Italy: 'IT', Poland: 'PL', Cameroon: 'CM', Denmark: 'DK', Serbia: 'RS', 'Costa Rica': 'CR', Hungary: 'HU', Georgia: 'GE', Ukraine: 'UA', Romania: 'RO', Slovakia: 'SK', Slovenia: 'SI', Albania: 'AL', Greece: 'GR', Russia: 'RU', Chile: 'CL', Peru: 'PE', Bolivia: 'BO',
    Nigeria: 'NG', Zambia: 'ZM', Sudan: 'SD', Ethiopia: 'ET', Kuwait: 'KW', Israel: 'IL', 'Great Britain': 'GB' };
  // [Russian, Uzbek, other spellings…]
  const EXTRA = { England: ['Англия', 'Angliya'], Scotland: ['Шотландия', 'Shotlandiya'], Wales: ['Уэльс', 'Uels'], 'Soviet Union': ['СССР', 'SSSR', 'Советский Союз', 'Sovet Ittifoqi'], Czechoslovakia: ['Чехословакия', 'Chexoslovakiya'], Yugoslavia: ['Югославия', 'Yugoslaviya'],
    'East Germany': ['ГДР', 'GDR', 'Восточная Германия', 'Sharqiy Germaniya'], 'United States': ['США', 'AQSH', 'Америка', 'Amerika'], 'South Korea': ['Южная Корея', 'Janubiy Koreya', 'Корея', 'Koreya'], Netherlands: ['Нидерланды', 'Niderlandiya', 'Голландия', 'Gollandiya'],
    'DR Congo': ['ДР Конго', 'Kongo DR', 'Конго', 'Kongo', 'Заир', 'Zaire'], Congo: ['Конго', 'Kongo'], 'Ivory Coast': ['Кот-д’Ивуар', 'Kot-d’Ivuar', 'Берег Слоновой Кости'], 'Bosnia and Herzegovina': ['Босния и Герцеговина', 'Bosniya va Gersegovina', 'Босния', 'Bosniya'],
    'Czech Republic': ['Чехия', 'Chexiya'], 'Great Britain': ['Великобритания', 'Buyuk Britaniya', 'Британия', 'United Kingdom', 'UK'], 'South Africa': ['ЮАР', 'Janubiy Afrika', 'Южная Африка', 'JAR'], 'Cape Verde': ['Кабо-Верде', 'Kabo-Verde'], 'Saudi Arabia': ['Саудовская Аравия', 'Saudiya Arabistoni'] };
  const CLUB_ALT = { 'Bayern Munich': ['Бавария', 'Бавария Мюнхен', 'Bavariya'], 'Liverpool': ['Ливерпуль'], 'Chelsea': ['Челси'], 'Manchester United': ['Манчестер Юнайтед', 'МЮ', 'Ман Юнайтед', 'MU'], 'Manchester City': ['Манчестер Сити', 'Ман Сити', 'MC'], 'Paris Saint-Germain': ['ПСЖ', 'Пари Сен-Жермен', 'Париж', 'PSJ'], 'Juventus': ['Ювентус', 'Юве', 'Yuventus'],
    'Tottenham': ['Тоттенхэм', 'Тоттенхем'], 'Nottingham Forest': ['Ноттингем Форест', 'Ноттингем'], 'Aston Villa': ['Астон Вилла'], 'Hamburg': ['Гамбург', 'HSV', 'Gamburg'], 'PSV Eindhoven': ['ПСВ', 'ПСВ Эйндховен'], 'Red Star Belgrade': ['Црвена Звезда', 'Crvena Zvezda', 'Red Star', 'Звезда'], 'Steaua Bucharest': ['Стяуа', 'Стяуа Бухарест', 'Steaua', 'FCSB'], 'Marseille': ['Марсель', 'Marsel'],
    'Ajax': ['Аякс', 'Ayaks'], 'Porto': ['Порту'], 'Feyenoord': ['Фейеноорд', 'Фейенорд'], 'Celtic': ['Селтик', 'Seltik'], 'Benfica': ['Бенфика'], 'Real Madrid': ['Реал', 'Реал Мадрид', 'Real'], 'Barcelona': ['Барселона', 'Барса', 'Barselona'], 'Borussia Dortmund': ['Боруссия Дортмунд', 'Дортмунд', 'Боруссия Д', 'BVB'], 'Borussia Monchengladbach': ['Боруссия Мёнхенгладбах', 'Мёнхенгладбах', 'Gladbach'],
    'Bayer Leverkusen': ['Байер', 'Байер Леверкузен', 'Леверкузен', 'Bayer'], 'Eintracht Frankfurt': ['Айнтрахт', 'Айнтрахт Франкфурт', 'Франкфурт', 'Eintracht'], 'IFK Goteborg': ['Гётеборг', 'Gothenburg', 'Goteborg'], 'Shakhtar Donetsk': ['Шахтёр', 'Шахтер Донецк', 'Shaxtyor', 'Shakhtar'], 'Galatasaray': ['Галатасарай', 'Galatasaroy'], 'CSKA Moscow': ['ЦСКА', 'ЦСКА Москва'], 'Zenit': ['Зенит', 'Zenit Saint Petersburg'], 'Schalke 04': ['Шальке'], 'Ipswich Town': ['Ипсвич'],
    'Werder Bremen': ['Вердер', 'Вердер Бремен', 'Werder'], 'Cologne': ['Кёльн', 'Koln', 'FC Koln', 'Kyoln'], 'Stuttgart': ['Штутгарт', 'Shtutgart', 'VfB Stuttgart'], 'Wolfsburg': ['Вольфсбург', 'Volfsburg'], 'Kaiserslautern': ['Кайзерслаутерн'], 'Nuremberg': ['Нюрнберг', 'Nyurnberg'], '1860 Munich': ['Мюнхен 1860', '1860 Мюнхен'], 'Eintracht Braunschweig': ['Айнтрахт Брауншвейг', 'Брауншвейг'], 'Bordeaux': ['Бордо', 'Bordo'], 'Montpellier': ['Монпелье', 'Monpelye'], 'Lyon': ['Лион', 'Lion'], 'Lille': ['Лилль', 'Lill'], 'Nantes': ['Нант', 'Nant'], 'LA Galaxy': ['Лос-Анджелес Гэлакси', 'ЛА Гэлакси', 'Гэлакси', 'Galaxy'],
    'Malmo': ['Мальмё', 'Malmyo'], 'Newcastle': ['Ньюкасл', 'Nyukasl'], 'West Ham': ['Вест Хэм'], 'Everton': ['Эвертон'], 'Brighton': ['Брайтон', 'Brighton Hove Albion'], 'Crystal Palace': ['Кристал Пэлас'], 'Fulham': ['Фулхэм', 'Фулхем'], 'Leicester City': ['Лестер', 'Лестер Сити'], 'Brentford': ['Брентфорд'], 'Bournemouth': ['Борнмут', 'AFC Bournemouth', 'Bornmut'], 'Wolverhampton': ['Вулверхэмптон', 'Вулвз'], 'Southampton': ['Саутгемптон', 'Sautgempton'], 'Arsenal': ['Арсенал'],
    'Villarreal': ['Вильярреал', 'Вильяреал'], 'Real Betis': ['Бетис', 'Реал Бетис'], 'Real Sociedad': ['Реал Сосьедад', 'Сосьедад'], 'Athletic Bilbao': ['Атлетик', 'Атлетик Бильбао', 'Бильбао'], 'Girona': ['Жирона', 'Jirona'], 'Celta Vigo': ['Сельта', 'Сельта Виго'], 'Getafe': ['Хетафе', 'Xetafe'], 'Espanyol': ['Эспаньол'], 'Mallorca': ['Мальорка', 'Malyorka'], 'Rayo Vallecano': ['Райо Вальекано', 'Райо'], 'Las Palmas': ['Лас-Пальмас'], 'Leganes': ['Леганес'], 'Real Valladolid': ['Вальядолид', 'Реал Вальядолид'], 'Atletico Madrid': ['Атлетико', 'Атлетико Мадрид'], 'Sevilla': ['Севилья', 'Sevilya'],
    'Inter Milan': ['Интер', 'Интер Милан'], 'AC Milan': ['Милан'], 'Lazio': ['Лацио', 'Latsio'], 'Genoa': ['Дженоа', 'Djenoa'], 'Lecce': ['Лечче'], 'Hellas Verona': ['Верона', 'Эллас Верона'], 'Venezia': ['Венеция', 'Venetsiya'], 'RB Leipzig': ['РБ Лейпциг', 'Лейпциг', 'Leyptsig'], 'Mainz': ['Майнц', 'Maynts'], 'Freiburg': ['Фрайбург'], 'Hoffenheim': ['Хоффенхайм'], 'Heidenheim': ['Хайденхайм'], 'St Pauli': ['Санкт-Паули'], 'Holstein Kiel': ['Хольштайн Киль', 'Киль'], 'Union Berlin': ['Унион Берлин', 'Унион'],
    'Nice': ['Ницца', 'Nitsa'], 'Lens': ['Ланс'], 'Rennes': ['Ренн'], 'Strasbourg': ['Страсбург'], 'Toulouse': ['Тулуза', 'Tuluza'], 'Reims': ['Реймс'], 'Saint-Etienne': ['Сент-Этьен'], 'Auxerre': ['Осер'], 'Le Havre': ['Гавр'], 'Angers': ['Анже'], 'Boca Juniors': ['Бока Хуниорс', 'Бока'], 'River Plate': ['Ривер Плейт', 'Ривер'], 'Sao Paulo': ['Сан-Паулу', 'San-Paulu'], 'Penarol': ['Пеньяроль'], 'Nacional': ['Насьональ'], 'Independiente': ['Индепендьенте'], 'Cruzeiro': ['Крузейро'], 'Gremio': ['Гремио'], 'Racing Club': ['Расинг'], 'Corinthians': ['Коринтианс'] };
  const PLAYER_ALT = { 'Kaka': ['Кака'], 'Michael Owen': ['Оуэн'], 'Ousmane Dembele': ['Дембеле'], 'Luis Figo': ['Фигу'], 'Cristiano Ronaldo': ['Криштиану Роналду', 'Роналду'], 'Ronaldo Nazario': ['Роналдо'], 'Son Heung-min': ['Сон Хын Мин', 'Сон'], 'Erling Haaland': ['Холанд', 'Холанн', 'Xoland'], 'Jamie Vardy': ['Варди'], 'Thierry Henry': ['Анри', 'Тьерри Анри'], 'Harry Kane': ['Кейн', 'Гарри Кейн'], 'Robin van Persie': ['ван Перси'],
    'Pierre-Emerick Aubameyang': ['Обамеянг'], 'Nicolas Anelka': ['Анелька'], 'Jimmy Floyd Hasselbaink': ['Хассельбайнк'], 'Kevin Phillips': ['Филлипс'], 'Didier Drogba': ['Дрогба'], 'Ruud van Nistelrooy': ['ван Нистелрой', 'Нистелрой'], 'Pep Guardiola': ['Гвардиола', 'Пеп'], 'Jurgen Klopp': ['Клопп'], 'Arsene Wenger': ['Венгер'], 'Jose Mourinho': ['Моуринью', 'Моуриньо'], 'Alex Ferguson': ['Фергюсон'], 'Claudio Ranieri': ['Раньери'], 'Kenny Dalglish': ['Далглиш'], 'Manuel Pellegrini': ['Пеллегрини'], 'Alexis Mac Allister': ['Макаллистер', 'Мак Аллистер'], 'Papu Gomez': ['Папу Гомес', 'Гомес'],
    'Angel Di Maria': ['Ди Мария'], 'Guido Rodriguez': ['Родригес'], 'Lisandro Martinez': ['Лисандро'], 'Emiliano Martinez': ['Мартинес'], 'Lautaro Martinez': ['Лаутаро', 'Мартинес'], 'Julian Alvarez': ['Альварес'], 'Juan Foyth': ['Фойт'], 'Nahuel Molina': ['Молина'], 'Nicolas Tagliafico': ['Тальяфико'], 'German Pezzella': ['Песселья', 'Пеццелла'], 'Luis Suarez': ['Суарес'], 'Luka Modric': ['Модрич', 'Лука Модрич'], 'Roberto Mancini': ['Манчини'], 'Carlos Tevez': ['Тевес'] };
  const regions = {}; for (const l of ['en', 'ru', 'uz']) { try { regions[l] = new Intl.DisplayNames([l], { type: 'region' }); } catch {} }
  const country = (name, l) => { if (l !== 'en' && EXTRA[name]) return EXTRA[name][l === 'ru' ? 0 : 1]; const c = ISO[name]; try { return l !== 'en' && c && regions[l]?.of(c) || name; } catch { return name; } };
  const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'j', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'u', я: 'a', ў: 'o', қ: 'k', ғ: 'g', ҳ: 'h' };
  const isCyr = s => /[а-яёўқғҳ]/i.test(s);
  const latin = s => [...String(s).toLowerCase()].map(c => CYR[c] ?? c).join('');
  // a rough "how it sounds" key, so a name typed in Cyrillic can meet its Latin spelling
  const fold = s => norm(s).replace(/ph/g, 'f').replace(/sch/g, 'sh').replace(/ck|q/g, 'k').replace(/ou|oo/g, 'u').replace(/ee|ea/g, 'i').replace(/c(?=[eiy])/g, 's').replace(/c(?!h)/g, 'k').replace(/w/g, 'v').replace(/x/g, 'ks').replace(/z/g, 's').replace(/[yj]/g, 'i').replace(/(.)\1+/g, '$1');
  const KEYS = new Map();
  function keysOf(a) {   // every accepted spelling of one answer
    const n = a[0]; let k = KEYS.get(n); if (k) return k;
    const all = [n, ...a, ...LISTS.flatMap(q => q.answers.filter(b => b[0] === n).flat())];   // spellings from every list
    if (ISO[n] || EXTRA[n]) all.push(country(n, 'ru'), country(n, 'uz'), ...(EXTRA[n] || [])); if (ISO[n]) for (const l of ['ru', 'uz']) { const x = regions[l]?.of(ISO[n]); if (x) all.push(x); }
    all.push(...(CLUB_ALT[n] || []), ...(PLAYER_ALT[n] || []));
    k = { lat: [], cyr: [], fold: [] };
    for (const x of new Set(all)) { if (isCyr(x)) k.cyr.push(norm(latin(x))); else { k.lat.push(norm(x)); k.fold.push(fold(x)); } }
    KEYS.set(n, k); return k;
  }
  let KNOWN = null;
  const known = () => { if (!KNOWN) { KNOWN = new Set(); for (const a of [...LISTS.flatMap(q => q.answers), ...Object.keys(ISO).map(n => [n])]) { const k = keysOf(a); for (const x of [...k.lat, ...k.cyr]) KNOWN.add(x); } } return KNOWN; };
  const slack = n => (n <= 5 ? 0 : n <= 9 ? 1 : 2);
  // → every answer the typed text could mean, best kind of match first (exact spelling before near misses)
  function find(list, text) {
    const cyr = isCyr(text), x = norm(latin(text)), f = fold(latin(text)); if (x.length < 2) return [];
    const tests = cyr ? [k => k.cyr.includes(x) || k.lat.includes(x), k => k.fold.includes(f), k => k.cyr.some(y => lev(x, y) <= slack(y.length)), k => k.fold.some(y => y.length >= 4 && lev(f, y) <= (y.length <= 4 ? 0 : y.length <= 7 ? 1 : 2))]
      : [k => k.lat.includes(x), k => k.lat.some(y => lev(x, y) <= slack(y.length))];
    for (const [i, t] of tests.entries()) {
      if (i === tests.length - (cyr ? 2 : 1) && known().has(x)) return [];   // a real name that is simply not on this list (Austria is not a typo of Australia)
      const hit = list.answers.filter(a => t(keysOf(a))); if (hit.length) return hit.map(a => a[0]);
    }
    return [];
  }
  const clean = s => { const x = norm(latin(s)); return BLOCK.some(b => x.includes(b)) || /ху[йяеё]|пизд|[её]бан|бля/i.test(s) ? '***' : s; };

  // ---------- rooms ----------
  const S = String, bump = r => { r.v++; r.at = Date.now(); };
  const stop = r => { clearTimeout(r.timer); r.timer = null; r.deadline = 0; };
  function plan(r, ms, fn, grace = GRACE) { stop(r); r.deadline = Date.now() + ms; r.timer = setTimeout(() => { r.timer = null; fn(); }, ms + grace); }
  const P = (r, id) => r.players.find(p => S(p.id) === S(id));
  const seat = u => ({ id: S(u.id), name: S(u.first_name || 'Player').slice(0, 20), ...who(u.id) });
  function pay(r, coinsOf) {   // up to 5 rewarded games a day for each game
    r.coins = {};
    for (const p of r.players) {
      const c = coinsOf(p); if (!c) continue;
      const pr = profile(p.id), d = (pr.roomDay = pr.roomDay?.date === today() ? pr.roomDay : { date: today() });
      if ((d[r.g] || 0) >= REWARDED_PER_DAY) continue;
      d[r.g] = (d[r.g] || 0) + 1; wallet(p.id).coins += c; r.coins[p.id] = c;
    }
    save();
  }
  function start(r) {
    r.state = 'play'; r.last = null; r.coins = {}; r.winner = null; r.why = null; r.turns = 0; r.line = null;
    if (r.g === 'los') { for (const p of r.players) { p.lives = LIVES; p.n = 0; p.place = 0; } r.order = shuffle(r.players.map(p => p.id)); r.i = -1; r.qn = 0; question(r); } else tttStart(r);
  }

  // ---------- Last one standing ----------
  const alive = r => r.order.filter(id => P(r, id)?.lives > 0);
  function question(r) {
    r.seen ||= [];
    const need = Math.max(8, alive(r).length * 2);
    let pool = LISTS.filter(q => !r.seen.includes(q.id) && q.answers.length >= need);
    if (!pool.length) { r.seen = r.seen.slice(-1); pool = LISTS.filter(q => !r.seen.includes(q.id) && q.answers.length >= need); }
    r.q = pool[rnd(pool.length)]; r.seen.push(r.q.id); r.used = []; r.qn++; r.state = 'play'; r.last = null; turn(r, TURN_FIRST);
  }
  function turn(r, ms = TURN) {
    for (let k = 0; k < r.order.length; k++) { r.i = (r.i + 1) % r.order.length; if (P(r, r.order[r.i])?.lives > 0) break; }
    r.turn = r.order[r.i]; plan(r, ms, () => miss(r, 'time', '')); bump(r);
  }
  const rest = r => r.q.answers.map(a => a[0]).filter(n => !r.used.some(x => x.n === n));
  function miss(r, why, text) {
    const p = P(r, r.turn); if (!p) return; p.lives--; r.turns++;
    r.last = { why, id: p.id, text: clean(text), out: p.lives <= 0, could: rest(r).slice(0, 4) };
    if (p.lives <= 0) p.place = alive(r).length + 1;
    if (alive(r).length <= 1) return losEnd(r);
    r.state = 'pause'; plan(r, PAUSE, () => question(r), 0); bump(r);
  }
  function losEnd(r, left) {
    stop(r); const w = alive(r)[0] || null; r.state = 'end'; r.winner = w; r.why = left ? 'left' : null; r.turn = null; if (w) P(r, w).place = 1;
    const n = r.order.length;
    if (r.turns >= n * 2) pay(r, p => (p.id === w ? 40 + 10 * n : 15));
    bump(r);
  }
  function answer(r, uid, text) {
    if (r.state !== 'play' || r.turn !== uid) return 'turn';
    text = S(text || '').trim().replace(/\s+/g, ' ').slice(0, 40); if (norm(latin(text)).length < 2) return 'short';
    const hits = find(r.q, text), a = hits.find(n => !r.used.some(x => x.n === n));
    if (!hits.length) { miss(r, 'wrong', text); return; }
    if (!a) return 'used';
    r.used.push({ n: a, id: uid }); P(r, uid).n++; r.turns++;
    if (!rest(r).length || r.used.length >= 20) { r.last = { why: 'all', left: rest(r).length }; r.state = 'pause'; plan(r, PAUSE, () => question(r), 0); bump(r); } else turn(r);
  }

  // ---------- Football tic-tac-toe ----------
  const WIN = [[0, 1, 2], [3, 4, 5], [6, 7, 8], [0, 3, 6], [1, 4, 7], [2, 5, 8], [0, 4, 8], [2, 4, 6]];
  function board() {   // every square has at least 4 possible players
    const clubs = Object.keys(CLUB_NAMES);
    for (let k = 0; k < 5000; k++) {
      const c = shuffle(clubs), rows = c.slice(0, 3).map(v => ({ t: 'club', v })), nn = 1 + rnd(2);
      const cols = shuffle([...shuffle(GRID_NATS).slice(0, nn).map(v => ({ t: 'nat', v })), ...c.slice(3, 6 - nn).map(v => ({ t: 'club', v }))]);
      const n = rows.flatMap(a => cols.map(b => gridAnswers(a, b).length));
      if (n.every(x => x >= 4)) return { rows, cols, n };
    }
    const rows = ['RMA', 'BAR', 'JUV'].map(v => ({ t: 'club', v })), cols = [{ t: 'nat', v: 'FRA' }, { t: 'nat', v: 'BRA' }, { t: 'club', v: 'MIL' }];
    return { rows, cols, n: rows.flatMap(a => cols.map(b => gridAnswers(a, b).length)) };
  }
  function tttStart(r) {
    r.b = board(); r.cells = Array(9).fill(null); r.pids = []; r.idle = {};
    r.first = r.first && P(r, r.first) ? r.players.find(p => p.id !== r.first).id : r.players[rnd(2)].id;   // rematch: the other one starts
    r.turn = r.first; tttTurn(r);
  }
  const other = r => r.players.find(p => p.id !== r.turn)?.id;
  function tttTurn(r) { plan(r, TTT_TURN, () => { const id = r.turn; r.idle[id] = (r.idle[id] || 0) + 1; r.last = { why: 'time', id }; if (r.idle[id] >= 3) return tttEnd(r, other(r), 'idle'); r.turn = other(r); r.turns++; tttTurn(r); }); bump(r); }
  function tttEnd(r, w, why) {
    stop(r); r.state = 'end'; r.winner = w; r.why = why; r.turn = null;
    if (r.cells.filter(Boolean).length >= 3) pay(r, p => (!w ? 25 : p.id === w ? 50 : 10));
    bump(r);
  }
  function move(r, uid, i, pid) {
    if (r.state !== 'play' || r.turn !== uid) return 'turn';
    const p = PLAYERS.find(x => x.id === pid); if (!Number.isInteger(i) || i < 0 || i > 8 || r.cells[i] || !p) return 'cell';
    if (r.pids.includes(pid)) return 'used';
    const row = r.b.rows[Math.floor(i / 3)], col = r.b.cols[i % 3], fr = gridFits(p, row), fc = gridFits(p, col), nm = p.short || p.name;
    r.idle[uid] = 0; r.turns++;
    if (fr && fc) {
      r.cells[i] = { id: uid, name: nm, nat: p.nat }; r.pids.push(pid); r.last = { why: 'ok', id: uid, cell: i, name: nm };
      const line = WIN.find(l => l.every(c => r.cells[c]?.id === uid)); if (line) { r.line = line; return tttEnd(r, uid, 'line'); }
      if (!WIN.some(l => new Set(l.map(c => r.cells[c]?.id).filter(Boolean)).size < 2)) return tttEnd(r, null, 'draw');   // nobody can make a line any more
    } else r.last = { why: 'wrong', id: uid, cell: i, name: nm, miss: fr ? 'col' : fc ? 'row' : 'both' };
    r.turn = other(r); tttTurn(r);
  }

  // ---------- what one player sees ----------
  const cat = c => ({ t: c.t, v: c.v, name: c.t === 'club' ? CLUB_NAMES[c.v] : c.v });
  const link = r => `https://t.me/${bot}?start=rm_${r.code}`;
  function view(r, uid) {
    const l = profile(uid).lang || 'en', d = n => country(n, l), on = r.state !== 'lobby';
    const v = { g: r.g, code: r.code, link: link(r), v: r.v, now: Date.now(), state: r.state, host: r.host === uid, me: uid, min: G[r.g].min, max: G[r.g].max, turn: on ? r.turn : null, deadline: r.deadline,
      players: r.players.map(p => ({ id: p.id, name: p.name, ph: p.ph, k: p.k, host: p.id === r.host, me: p.id === uid, lives: p.lives, n: p.n, place: p.place })), last: on ? r.last : null };
    if (on && r.g === 'los') {
      Object.assign(v, { lives: LIVES, qn: r.qn, q: r.q['q_' + l] || r.q.q, total: r.q.answers.length, used: r.used.map(x => ({ n: d(x.n), id: x.id })), order: r.order.filter(id => P(r, id)) });
      if (r.last?.could) v.last = { ...r.last, could: r.last.could.map(d) };
    }
    if (on && r.g === 'ttt') Object.assign(v, { rows: r.b.rows.map(cat), cols: r.b.cols.map(cat), n: r.b.n, cells: r.cells, first: r.first, line: r.line, pids: r.pids });
    if (r.state === 'end') v.result = { winner: r.winner, name: P(r, r.winner)?.name || null, why: r.why, coins: r.coins?.[uid] || 0 };
    return v;
  }

  // ---------- routes ----------
  const room = (req, res) => {
    const u = auth(req, res); if (!u) return {};
    const r = ROOMS[S(req.body.code || '').toUpperCase()]; if (!r) { res.status(404).json({ error: 'room' }); return {}; }
    return { uid: S(u.id), u, r, me: P(r, u.id) };
  };
  function close(r) { stop(r); delete ROOMS[r.code]; }
  function leave(r, uid) {
    const me = P(r, uid); if (!me) return;
    const mine = r.turn === uid; r.players = r.players.filter(p => p !== me);
    if (!r.players.length) return close(r);
    if (r.host === uid) r.host = r.players[0].id;
    if (['play', 'pause'].includes(r.state)) {
      if (r.g === 'ttt') return tttEnd(r, r.players[0].id, 'left');
      if (alive(r).length <= 1) return losEnd(r, true);
      if (mine && r.state === 'play') return turn(r);
    }
    bump(r);
  }
  app.post('/api/room/create', (req, res) => {
    const u = auth(req, res); if (!u) return; const g = req.body.g; if (!Object.hasOwn(G, g)) return res.status(400).json({ error: 'game' });
    for (const r of Object.values(ROOMS)) if (P(r, u.id)) leave(r, S(u.id));   // one room at a time
    let code; do code = Array.from({ length: 5 }, () => CODE_ABC[rnd(CODE_ABC.length)]).join(''); while (ROOMS[code]);
    const r = ROOMS[code] = { g, code, host: S(u.id), players: [seat(u)], state: 'lobby', v: 1, at: Date.now(), deadline: 0 };
    res.json(view(r, S(u.id)));
  });
  app.post('/api/room/join', (req, res) => {   // back: only return to a room this player is already in
    const { u, uid, r, me } = room(req, res); if (!r) return;
    if (!me) {
      if (req.body.back) return res.status(404).json({ error: 'room' });
      if (r.players.length >= G[r.g].max) return res.status(409).json({ error: 'full' });
      if (['play', 'pause'].includes(r.state) || (r.state === 'end' && r.g === 'los')) return res.status(409).json({ error: 'started' });
      for (const x of Object.values(ROOMS)) if (x !== r && P(x, uid)) leave(x, uid);
      if (r.state === 'end') r.state = 'lobby';
      r.players.push(seat(u)); bump(r);
    }
    res.json(view(r, uid));
  });
  app.post('/api/room/state', (req, res) => {
    const { uid, r, me } = room(req, res); if (!r) return; if (!me) return res.status(403).json({ error: 'notin' });
    res.json(Number(req.body.v) === r.v ? { same: true, v: r.v, now: Date.now() } : view(r, uid));
  });
  app.post('/api/room/start', (req, res) => {   // the first game, or a new one after full time
    const { uid, r, me } = room(req, res); if (!r) return; if (!me || r.host !== uid) return res.status(403).json({ error: 'host' });
    if (!['lobby', 'end'].includes(r.state)) return res.status(409).json({ error: 'started' });
    if (r.players.length < G[r.g].min) return res.status(400).json({ error: 'players' });
    start(r); res.json(view(r, uid));
  });
  app.post('/api/room/act', (req, res) => {
    const { uid, r, me } = room(req, res); if (!r) return; if (!me) return res.status(403).json({ error: 'notin' });
    const error = r.g === 'los' ? answer(r, uid, req.body.text) : move(r, uid, req.body.cell, S(req.body.pid || ''));
    if (error) return res.status(400).json({ error });
    res.json(view(r, uid));
  });
  app.post('/api/room/lobby', (req, res) => {   // back to the lobby, so more friends can join
    const { uid, r, me } = room(req, res); if (!r) return; if (!me || r.host !== uid || r.state !== 'end') return res.status(400).json({ error: 'host' });
    r.state = 'lobby'; r.last = null; bump(r); res.json(view(r, uid));
  });
  app.post('/api/room/leave', (req, res) => { const { uid, r } = room(req, res); if (!r) return; leave(r, uid); res.json({ ok: true }); });
  app.post('/api/room/names', (req, res) => { const u = auth(req, res); if (!u) return; res.json({ names: PLAYERS.map(p => [p.id, p.name, p.nat, p.short || '']) }); });
  setInterval(() => { const cut = Date.now() - 30 * 60e3; for (const r of Object.values(ROOMS)) if (r.at < cut) close(r); }, 60e3).unref?.();

  // the bot's answer when a friend opens the invite link
  const INV = { en: { los: '🏆 You’re invited to Last one standing! Join the room before it starts.', ttt: '⭕ You’re invited to Football tic-tac-toe! Join the room to play.', b: 'Join the room', no: 'That room is closed. Start a new one in the game: Home → With friends.', p: '▶ Open the game' },
    ru: { los: '🏆 Тебя зовут в игру «Последний герой»! Заходи в комнату до начала.', ttt: '⭕ Тебя зовут в футбольные крестики-нолики! Заходи в комнату.', b: 'Войти в комнату', no: 'Эта комната закрыта. Создай новую в игре: Главная → С друзьями.', p: '▶ Открыть игру' },
    uz: { los: '🏆 Sizni «Oxirgi qahramon» o‘yiniga taklif qilishdi! Boshlanishidan oldin xonaga kiring.', ttt: '⭕ Sizni futbol «X-O» o‘yiniga taklif qilishdi! Xonaga kiring.', b: 'Xonaga kirish', no: 'Bu xona yopilgan. O‘yinda yangisini oching: Bosh sahifa → Do‘stlar bilan.', p: '▶ O‘yinni ochish' } };
  const invite = (code, lang) => { const l = INV[lang] || INV.en, r = ROOMS[S(code).toUpperCase()]; return r ? { text: l[r.g], btn: l.b, q: `?room=${r.code}` } : { text: l.no, btn: l.p, q: '' }; };
  return { invite, find, LISTS, ROOMS, country };
};
