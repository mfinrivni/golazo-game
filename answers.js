// Checks typed answers for the daily match, Career path, Imposter and Last one standing.
// Accepts English, Russian and Uzbek spellings, surnames, swapped or short first names ("L. Messi") and typing mistakes.
// A real name that is simply not an answer is never "corrected" into one (Austria is not a typo of Australia).
module.exports = function ({ PROMPTS, LISTS, GPOOL, CAREERS, MORE = [], norm }) {
  const ISO = { Argentina: 'AR', Brazil: 'BR', France: 'FR', Spain: 'ES', Germany: 'DE', Portugal: 'PT', Netherlands: 'NL', Uzbekistan: 'UZ', 'United States': 'US', Mexico: 'MX', Canada: 'CA', Belgium: 'BE', Croatia: 'HR', Uruguay: 'UY', Colombia: 'CO',
    Morocco: 'MA', Japan: 'JP', 'South Korea': 'KR', Senegal: 'SN', Switzerland: 'CH', Iran: 'IR', Australia: 'AU', Turkey: 'TR', Norway: 'NO', Sweden: 'SE', Austria: 'AT', Egypt: 'EG', Algeria: 'DZ', 'Ivory Coast': 'CI', Ghana: 'GH', Tunisia: 'TN', Ecuador: 'EC',
    Paraguay: 'PY', 'Saudi Arabia': 'SA', Qatar: 'QA', Iraq: 'IQ', Jordan: 'JO', 'Czech Republic': 'CZ', 'Bosnia and Herzegovina': 'BA', 'South Africa': 'ZA', 'DR Congo': 'CD', Congo: 'CG', 'Cape Verde': 'CV', Panama: 'PA', Haiti: 'HT', Curacao: 'CW', 'New Zealand': 'NZ',
    Italy: 'IT', Poland: 'PL', Cameroon: 'CM', Denmark: 'DK', Serbia: 'RS', 'Costa Rica': 'CR', Hungary: 'HU', Georgia: 'GE', Ukraine: 'UA', Romania: 'RO', Slovakia: 'SK', Slovenia: 'SI', Albania: 'AL', Greece: 'GR', Russia: 'RU', Chile: 'CL', Peru: 'PE', Bolivia: 'BO',
    Nigeria: 'NG', Zambia: 'ZM', Sudan: 'SD', Ethiopia: 'ET', Kuwait: 'KW', Israel: 'IL', 'Great Britain': 'GB',
    Iceland: 'IS', Honduras: 'HN', 'North Korea': 'KP', 'Trinidad and Tobago': 'TT', Angola: 'AO', Togo: 'TG', Ireland: 'IE', China: 'CN', Finland: 'FI', 'North Macedonia': 'MK', Bulgaria: 'BG', Venezuela: 'VE', Jamaica: 'JM', 'United Arab Emirates': 'AE', Latvia: 'LV', Mali: 'ML', Guinea: 'GN', 'Burkina Faso': 'BF', 'Equatorial Guinea': 'GQ', 'Guinea-Bissau': 'GW', Gambia: 'GM', Mozambique: 'MZ', Mauritania: 'MR', Namibia: 'NA', Tanzania: 'TZ', Gabon: 'GA', Benin: 'BJ', Uganda: 'UG', Zimbabwe: 'ZW', Comoros: 'KM', Botswana: 'BW',
    Tajikistan: 'TJ', Kyrgyzstan: 'KG', Thailand: 'TH', Syria: 'SY', Palestine: 'PS', Indonesia: 'ID', Oman: 'OM', Bahrain: 'BH', Lebanon: 'LB', India: 'IN', Vietnam: 'VN', Malaysia: 'MY', 'Hong Kong': 'HK', Liberia: 'LR' };
  // [Russian, Uzbek, other spellings…]
  const EXTRA = { 'United Arab Emirates': ['ОАЭ', 'BAA', 'Эмираты', 'Amirliklar'], Palestine: ['Палестина', 'Falastin'], 'Hong Kong': ['Гонконг', 'Gonkong'], 'North Korea': ['КНДР', 'KXDR', 'Северная Корея', 'Shimoliy Koreya'], 'Trinidad and Tobago': ['Тринидад и Тобаго', 'Trinidad va Tobago', 'Тринидад', 'Trinidad'], 'Serbia and Montenegro': ['Сербия и Черногория', 'Serbiya va Chernogoriya', 'Сербия', 'Serbiya'], 'Northern Ireland': ['Северная Ирландия', 'Shimoliy Irlandiya'],
    'North Macedonia': ['Северная Македония', 'Shimoliy Makedoniya', 'Македония', 'Makedoniya'], Ireland: ['Ирландия', 'Irlandiya'], England: ['Англия', 'Angliya'], Scotland: ['Шотландия', 'Shotlandiya'], Wales: ['Уэльс', 'Uels'], 'Soviet Union': ['СССР', 'SSSR', 'Советский Союз', 'Sovet Ittifoqi'], Czechoslovakia: ['Чехословакия', 'Chexoslovakiya'], Yugoslavia: ['Югославия', 'Yugoslaviya'],
    'East Germany': ['ГДР', 'GDR', 'Восточная Германия', 'Sharqiy Germaniya'], 'United States': ['США', 'AQSH', 'Америка', 'Amerika'], 'South Korea': ['Южная Корея', 'Janubiy Koreya', 'Корея', 'Koreya'], Netherlands: ['Нидерланды', 'Niderlandiya', 'Голландия', 'Gollandiya'],
    'DR Congo': ['ДР Конго', 'Kongo DR', 'Конго', 'Kongo', 'Заир', 'Zaire'], Congo: ['Конго', 'Kongo'], 'Ivory Coast': ['Кот-д’Ивуар', 'Kot-d’Ivuar', 'Берег Слоновой Кости'], 'Bosnia and Herzegovina': ['Босния и Герцеговина', 'Bosniya va Gersegovina', 'Босния', 'Bosniya'],
    'Czech Republic': ['Чехия', 'Chexiya'], 'Great Britain': ['Великобритания', 'Buyuk Britaniya', 'Британия', 'United Kingdom', 'UK'], 'South Africa': ['ЮАР', 'Janubiy Afrika', 'Южная Африка', 'JAR'], 'Cape Verde': ['Кабо-Верде', 'Kabo-Verde'], 'Saudi Arabia': ['Саудовская Аравия', 'Saudiya Arabistoni'] };
  const CLUB_ALT = { 
    "Valencia": ["Валенсия"], "Osasuna": ["Осасуна"], "Alaves": ["Алавес"], "Napoli": ["Наполи"], "Roma": ["Рома"], "Atalanta": ["Аталанта"], "Fiorentina": ["Фиорентина"], "Bologna": ["Болонья", "Bolonya"],
    "Torino": ["Торино"], "Udinese": ["Удинезе", "Udineze"], "Como": ["Комо", "Komo"], "Parma": ["Парма"], "Cagliari": ["Кальяри", "Kalyari"], "Monza": ["Монца", "Montsa"], "Empoli": ["Эмполи"], "Augsburg": ["Аугсбург"],
    "Bochum": ["Бохум", "Boxum"], "Monaco": ["Монако", "Monako"], "Brest": ["Брест"], "Real Zaragoza": ["Сарагоса", "Реал Сарагоса", "Saragosa"], "Sampdoria": ["Сампдория"], "Sporting CP": ["Спортинг", "Спортинг Лиссабон"], "Dynamo Kyiv": ["Динамо Киев", "Dinamo Kiyev"], "Anderlecht": ["Андерлехт", "Anderlext"],
    "Aberdeen": ["Абердин", "Aberdin"], "Rangers": ["Рейнджерс", "Reynjers"], "Mechelen": ["Мехелен", "Mexelen"], "Dinamo Tbilisi": ["Динамо Тбилиси"], "Magdeburg": ["Магдебург"], "Slovan Bratislava": ["Слован", "Слован Братислава"], "Wigan Athletic": ["Уиган", "Uigan"], "Portsmouth": ["Портсмут", "Portsmut"],
    "Blackburn Rovers": ["Блэкберн", "Blekbern"], "Middlesbrough": ["Мидлсбро", "Midlsbro"], "Birmingham City": ["Бирмингем", "Birmingem"], "Swansea City": ["Суонси", "Suonsi"], "Deportivo La Coruna": ["Депортиво", "Депортиво Ла-Корунья"], "Guingamp": ["Генгам", "Gengam"], "Sochaux": ["Сошо", "Sosho"], "Lorient": ["Лорьян", "Loryan"],
    "Internacional": ["Интернасьонал", "Internasyonal"], "Leeds United": ["Лидс", "Лидс Юнайтед", "Lids"], "Derby County": ["Дерби Каунти", "Дерби"], "Sunderland": ["Сандерленд", "Sanderlend"], "Sheffield Wednesday": ["Шеффилд Уэнсдей", "Sheffild Uensdey"], "Sheffield United": ["Шеффилд Юнайтед", "Sheffild Yunayted"], "Burnley": ["Бернли", "Bernli"], "Huddersfield Town": ["Хаддерсфилд", "Haddersfild"],
    "Preston North End": ["Престон", "Престон Норт Энд"], "West Bromwich Albion": ["Вест Бромвич", "Вест Бром", "Vest Bromvich"], "Pro Vercelli": ["Про Верчелли"], "Casale": ["Казале"], "Novese": ["Новезе"], "AZ Alkmaar": ["АЗ", "АЗ Алкмаар"], "Twente": ["Твенте", "Tvente"], "Boavista": ["Боавишта"],
    "Belenenses": ["Белененсеш"], "Fenerbahce": ["Фенербахче", "Fenerbaxche"], "Besiktas": ["Бешикташ", "Beshiktash"], "Trabzonspor": ["Трабзонспор"], "Bursaspor": ["Бурсаспор"], "Istanbul Basaksehir": ["Башакшехир", "Истанбул Башакшехир", "Bashakshehir"], "Spartak Moscow": ["Спартак", "Спартак Москва", "Spartak Moskva"], "Lokomotiv Moscow": ["Локомотив", "Локомотив Москва", "Lokomotiv Moskva"],
    "Rubin Kazan": ["Рубин", "Рубин Казань", "Rubin Qozon"], "Krasnodar": ["Краснодар"], "Alania Vladikavkaz": ["Алания", "Алания Владикавказ", "Alaniya"], "Pakhtakor": ["Пахтакор"], "Bunyodkor": ["Бунёдкор", "Буниодкор"], "Neftchi": ["Нефтчи", "Neftchi Farg‘ona"], "Nasaf": ["Насаф"], "Lokomotiv Tashkent": ["Локомотив", "Локомотив Ташкент", "Lokomotiv Toshkent"],
    "Navbahor": ["Навбахор"], "Dustlik": ["Дустлик", "Дўстлик"], "MHSK": ["МХСК", "MXSK"], "LAFC": ["Лос-Анджелес", "ЛАФК"], "Seattle Sounders": ["Сиэтл", "Сиэтл Саундерс"], "DC United": ["Ди Си Юнайтед"], "Atlanta United": ["Атланта Юнайтед", "Атланта"], "Toronto FC": ["Торонто"],
    "New York City FC": ["Нью-Йорк Сити", "Nyu-York Siti"], "Columbus Crew": ["Коламбус Крю", "Коламбус"], "Portland Timbers": ["Портленд", "Портленд Тимберс"], "Chicago Fire": ["Чикаго Файр", "Чикаго", "Chikago"], "Houston Dynamo": ["Хьюстон Динамо", "Хьюстон"], "Sporting Kansas City": ["Спортинг Канзас-Сити", "Канзас-Сити"], "San Jose Earthquakes": ["Сан-Хосе Эртквейкс", "Сан-Хосе"], "Real Salt Lake": ["Реал Солт-Лейк", "Солт-Лейк"],
    "Colorado Rapids": ["Колорадо Рэпидз", "Колорадо"], "Luton Town": ["Лутон", "Лутон Таун", "Luton"], "Levante": ["Леванте"], "Elche": ["Эльче"], "Real Oviedo": ["Реал Овьедо", "Овьедо"], "Sassuolo": ["Сассуоло"], "Cremonese": ["Кремонезе", "Kremoneze"], "Pisa": ["Пиза", "Piza"],
    "Uniao de Leiria": ["Униан Лейрия", "Лейрия"], "Reggiana": ["Реджана", "Реджиана"], "Anzhi Makhachkala": ["Анжи", "Анжи Махачкала"], "Antalyaspor": ["Антальяспор"], "Konyaspor": ["Коньяспор"], "Qatar SC": ["Катар СК", "Катар"], "Flamengo": ["Фламенго"], "Atletico Mineiro": ["Атлетико Минейро"],
    "Queretaro": ["Керетаро", "Keretaro"], "Fluminense": ["Флуминенсе"], "Shanghai Shenhua": ["Шанхай Шэньхуа", "Шанхай"], "Montreal Impact": ["Монреаль Импакт", "Монреаль"], "Phoenix Rising": ["Финикс Райзинг", "Финикс"], "Le Mans": ["Ле-Ман"], "Bolton Wanderers": ["Болтон", "Болтон Уондерерс"], "Mumbai City": ["Мумбаи Сити", "Мумбаи"],
    "Inter Miami": ["Интер Майами", "Inter Mayami"], "Groningen": ["Гронинген"], "Sporting Gijon": ["Спортинг Хихон", "Хихон"], "Vissel Kobe": ["Виссел Кобе", "Кобе"], "Melbourne City": ["Мельбурн Сити", "Мельбурн"], "New York Red Bulls": ["Нью-Йорк Ред Буллз", "Ред Буллз"], "Rosario Central": ["Росарио Сентраль", "Росарио"], "Dinamo Zagreb": ["Динамо Загреб", "Загреб"],
    "Zrinjski Mostar": ["Зриньски", "Зриньски Мостар"], "Inter Zapresic": ["Интер Запрешич"], "Brescia": ["Брешиа", "Брешия", "Breshia"], "Reggina": ["Реджина"], "Adana Demirspor": ["Адана Демирспор"], "Sion": ["Сьон", "Syon"], "Lumezzane": ["Лумеццане"], "Millonarios": ["Мильонариос"],
    "Lanceros Boyaca": ["Лансерос Бояка", "Лансерос"],
    'Bayern Munich': ['Бавария', 'Бавария Мюнхен', 'Bavariya'], 'Liverpool': ['Ливерпуль'], 'Chelsea': ['Челси'], 'Manchester United': ['Манчестер Юнайтед', 'МЮ', 'Ман Юнайтед', 'MU'], 'Manchester City': ['Манчестер Сити', 'Ман Сити', 'MC'], 'Paris Saint-Germain': ['ПСЖ', 'Пари Сен-Жермен', 'Париж', 'PSJ'], 'Juventus': ['Ювентус', 'Юве', 'Yuventus'],
    'Tottenham': ['Тоттенхэм', 'Тоттенхем'], 'Nottingham Forest': ['Ноттингем Форест', 'Ноттингем'], 'Aston Villa': ['Астон Вилла'], 'Hamburg': ['Гамбург', 'HSV', 'Gamburg'], 'PSV Eindhoven': ['ПСВ', 'ПСВ Эйндховен'], 'Red Star Belgrade': ['Црвена Звезда', 'Crvena Zvezda', 'Red Star', 'Звезда'], 'Steaua Bucharest': ['Стяуа', 'Стяуа Бухарест', 'Steaua', 'FCSB'], 'Marseille': ['Марсель', 'Marsel'],
    'Ajax': ['Аякс', 'Ayaks'], 'Porto': ['Порту'], 'Feyenoord': ['Фейеноорд', 'Фейенорд'], 'Celtic': ['Селтик', 'Seltik'], 'Benfica': ['Бенфика'], 'Real Madrid': ['Реал', 'Реал Мадрид', 'Real'], 'Barcelona': ['Барселона', 'Барса', 'Barselona'], 'Borussia Dortmund': ['Боруссия Дортмунд', 'Дортмунд', 'Боруссия Д', 'BVB'], 'Borussia Monchengladbach': ['Боруссия Мёнхенгладбах', 'Мёнхенгладбах', 'Gladbach'],
    'Bayer Leverkusen': ['Байер', 'Байер Леверкузен', 'Леверкузен', 'Bayer'], 'Eintracht Frankfurt': ['Айнтрахт', 'Айнтрахт Франкфурт', 'Франкфурт', 'Eintracht'], 'IFK Goteborg': ['Гётеборг', 'Gothenburg', 'Goteborg'], 'Shakhtar Donetsk': ['Шахтёр', 'Шахтер Донецк', 'Shaxtyor', 'Shakhtar'], 'Galatasaray': ['Галатасарай', 'Galatasaroy'], 'CSKA Moscow': ['ЦСКА', 'ЦСКА Москва'], 'Zenit': ['Зенит', 'Zenit Saint Petersburg'], 'Schalke 04': ['Шальке'], 'Ipswich Town': ['Ипсвич'],
    'Werder Bremen': ['Вердер', 'Вердер Бремен', 'Werder'], 'Cologne': ['Кёльн', 'Koln', 'FC Koln', 'Kyoln'], 'Stuttgart': ['Штутгарт', 'Shtutgart', 'VfB Stuttgart'], 'Wolfsburg': ['Вольфсбург', 'Volfsburg'], 'Kaiserslautern': ['Кайзерслаутерн'], 'Nuremberg': ['Нюрнберг', 'Nyurnberg'], '1860 Munich': ['Мюнхен 1860', '1860 Мюнхен'], 'Eintracht Braunschweig': ['Айнтрахт Брауншвейг', 'Брауншвейг'], 'Bordeaux': ['Бордо', 'Bordo'], 'Montpellier': ['Монпелье', 'Monpelye'], 'Lyon': ['Лион', 'Lion'], 'Lille': ['Лилль', 'Lill'], 'Nantes': ['Нант', 'Nant'], 'LA Galaxy': ['Лос-Анджелес Гэлакси', 'ЛА Гэлакси', 'Гэлакси', 'Galaxy'],
    'Malmo': ['Мальмё', 'Malmyo'], 'Newcastle': ['Ньюкасл', 'Nyukasl'], 'West Ham': ['Вест Хэм'], 'Everton': ['Эвертон'], 'Brighton': ['Брайтон', 'Brighton Hove Albion'], 'Crystal Palace': ['Кристал Пэлас'], 'Fulham': ['Фулхэм', 'Фулхем'], 'Leicester City': ['Лестер', 'Лестер Сити'], 'Brentford': ['Брентфорд'], 'Bournemouth': ['Борнмут', 'AFC Bournemouth', 'Bornmut'], 'Wolverhampton': ['Вулверхэмптон', 'Вулвз'], 'Southampton': ['Саутгемптон', 'Sautgempton'], 'Arsenal': ['Арсенал'],
    'Villarreal': ['Вильярреал', 'Вильяреал'], 'Real Betis': ['Бетис', 'Реал Бетис'], 'Real Sociedad': ['Реал Сосьедад', 'Сосьедад'], 'Athletic Bilbao': ['Атлетик', 'Атлетик Бильбао', 'Бильбао'], 'Girona': ['Жирона', 'Jirona'], 'Celta Vigo': ['Сельта', 'Сельта Виго'], 'Getafe': ['Хетафе', 'Xetafe'], 'Espanyol': ['Эспаньол'], 'Mallorca': ['Мальорка', 'Malyorka'], 'Rayo Vallecano': ['Райо Вальекано', 'Райо'], 'Las Palmas': ['Лас-Пальмас'], 'Leganes': ['Леганес'], 'Real Valladolid': ['Вальядолид', 'Реал Вальядолид'], 'Atletico Madrid': ['Атлетико', 'Атлетико Мадрид'], 'Sevilla': ['Севилья', 'Sevilya'],
    'Inter Milan': ['Интер', 'Интер Милан'], 'AC Milan': ['Милан'], 'Lazio': ['Лацио', 'Latsio'], 'Genoa': ['Дженоа', 'Djenoa'], 'Lecce': ['Лечче'], 'Hellas Verona': ['Верона', 'Эллас Верона'], 'Venezia': ['Венеция', 'Venetsiya'], 'RB Leipzig': ['РБ Лейпциг', 'Лейпциг', 'Leyptsig'], 'Mainz': ['Майнц', 'Maynts'], 'Freiburg': ['Фрайбург'], 'Hoffenheim': ['Хоффенхайм'], 'Heidenheim': ['Хайденхайм'], 'St Pauli': ['Санкт-Паули'], 'Holstein Kiel': ['Хольштайн Киль', 'Киль'], 'Union Berlin': ['Унион Берлин', 'Унион'],
    'Nice': ['Ницца', 'Nitsa'], 'Lens': ['Ланс'], 'Rennes': ['Ренн'], 'Strasbourg': ['Страсбург'], 'Toulouse': ['Тулуза', 'Tuluza'], 'Reims': ['Реймс'], 'Saint-Etienne': ['Сент-Этьен'], 'Auxerre': ['Осер'], 'Le Havre': ['Гавр'], 'Angers': ['Анже'], 'Boca Juniors': ['Бока Хуниорс', 'Бока'], 'River Plate': ['Ривер Плейт', 'Ривер'], 'Sao Paulo': ['Сан-Паулу', 'San-Paulu'], 'Penarol': ['Пеньяроль'], 'Nacional': ['Насьональ'], 'Independiente': ['Индепендьенте'], 'Cruzeiro': ['Крузейро'], 'Gremio': ['Гремио'], 'Racing Club': ['Расинг'], 'Corinthians': ['Коринтианс'] };
  const PLAYER_ALT = { 
    "Thomas Muller": ["Мюллер", "Томас Мюллер", "Myuller"], "Mario Gotze": ["Гётце"], "Mesut Ozil": ["Озил", "Özil", "O‘zil"], "Philipp Lahm": ["Лам", "Филипп Лам"], "Bastian Schweinsteiger": ["Швайнштайгер"], "Mats Hummels": ["Хуммельс", "Xummels"], "Jerome Boateng": ["Боатенг"], "Sami Khedira": ["Хедира", "Xedira"],
    "Andre Schurrle": ["Шюррле"], "Per Mertesacker": ["Мертезакер"], "Benedikt Howedes": ["Хёведес"], "Julian Draxler": ["Дракслер"], "Kevin Grosskreutz": ["Гросскройц"], "Roman Weidenfeller": ["Вайденфеллер"], "Ron-Robert Zieler": ["Цилер"], "N’Golo Kante": ["Канте", "Нголо Канте", "Kante"],
    "Olivier Giroud": ["Жиру", "Jiru"], "Hugo Lloris": ["Льорис"], "Raphael Varane": ["Варан"], "Samuel Umtiti": ["Юмтити", "Умтити"], "Lucas Hernandez": ["Эрнандес", "Лукас Эрнандес"], "Benjamin Mendy": ["Менди"], "Djibril Sidibe": ["Сидибе"], "Thomas Lemar": ["Лемар"],
    "Florian Thauvin": ["Товен"], "Steven Nzonzi": ["Нзонзи"], "Presnel Kimpembe": ["Кимпембе"], "Paul Pogba": ["Погба"], "Xavi": ["Хави", "Xavi Ernandes"], "Gerard Pique": ["Пике", "Pike"], "Carles Puyol": ["Пуйоль"], "Cesc Fabregas": ["Фабрегас"],
    "Jesus Navas": ["Навас", "Хесус Навас"], "Joan Capdevila": ["Капдевила"], "Victor Valdes": ["Вальдес"], "Pepe Reina": ["Рейна"], "Raul Albiol": ["Альбиоль"], "Alvaro Arbeloa": ["Арбелоа"], "Javi Martinez": ["Хави Мартинес"], "Fernando Llorente": ["Льоренте"],
    "Xabi Alonso": ["Хаби Алонсо", "Алонсо"], "Juan Mata": ["Мата", "Хуан Мата"], "Sergio Busquets": ["Бускетс"], "David Villa": ["Вилья", "Давид Вилья"], "Gianluigi Buffon": ["Буффон"], "Francesco Totti": ["Тотти"], "Alessandro Del Piero": ["Дель Пьеро"], "Gennaro Gattuso": ["Гаттузо"],
    "Filippo Inzaghi": ["Индзаги"], "Alberto Gilardino": ["Джилардино"], "Mauro Camoranesi": ["Каморанези"], "Vincenzo Iaquinta": ["Якуинта"], "Cristian Zaccardo": ["Дзаккардо"], "Angelo Peruzzi": ["Перуцци"], "Gianluca Zambrotta": ["Дзамбротта", "Замбротта"], "Andrea Barzagli": ["Барцальи"],
    "Ronaldinho": ["Роналдиньо", "Рональдиньо", "Ronaldinyo"], "Cafu": ["Кафу", "Kafu"], "Lucio": ["Лусио", "Lusio"], "Juninho Paulista": ["Жуниньо"], "Junior": ["Жуниор"], "Roque Junior": ["Роке Жуниор"], "Rogerio Ceni": ["Рожерио Сени", "Сени"], "Luizao": ["Луизао", "Луизан"],
    "Kleberson": ["Клеберсон"], "Ricardinho": ["Рикардиньо"], "Joao Moutinho": ["Моутинью"], "Joao Mario": ["Жоау Мариу", "Жуан Мариу"], "Raphael Guerreiro": ["Геррейру"], "Jose Fonte": ["Фонте", "Жозе Фонте"], "William Carvalho": ["Уильям Карвалью"], "Ricardo Carvalho": ["Рикарду Карвалью"],
    "Vieirinha": ["Виейринья"], "Eliseu": ["Элизеу"], "Rui Patricio": ["Руй Патрисиу", "Патрисиу"], "Ricardo Quaresma": ["Куарежма", "Кваресма"], "Renato Sanches": ["Ренату Саншеш", "Саншеш"], "Bruno Alves": ["Бруну Алвеш"], "Cedric Soares": ["Седрик", "Соареш"], "Danilo Pereira": ["Данилу"],
    "Zinedine Zidane": ["Зидан", "Zidan"], "Didier Deschamps": ["Дешам", "Desham"], "Fabien Barthez": ["Бартез"], "Lilian Thuram": ["Тюрам"], "Marcel Desailly": ["Десайи"], "Laurent Blanc": ["Блан"], "Bixente Lizarazu": ["Лизаразю"], "Youri Djorkaeff": ["Джоркаефф"],
    "David Trezeguet": ["Трезеге", "Trezege"], "Robert Pires": ["Пирес"], "Christian Karembeu": ["Карембё"], "Frank Leboeuf": ["Лебёф"], "Christophe Dugarry": ["Дюгарри"], "Stephane Guivarch": ["Гиварш"], "Alain Boghossian": ["Богосян"], "James Rodriguez": ["Хамес", "Хамес Родригес"],
    "Wesley Sneijder": ["Снейдер"], "Hristo Stoichkov": ["Стоичков"], "Salvatore Schillaci": ["Скиллачи"], "Gary Lineker": ["Линекер"], "Romario": ["Ромарио"], "Diego Maradona": ["Марадона"], "Mohamed Salah": ["Салах", "Salax"], "Kevin De Bruyne": ["Де Брёйне", "Де Брюйне"],
    "Virgil van Dijk": ["Ван Дейк", "Van Deyk"], "Eden Hazard": ["Азар", "Hazar"], "Gareth Bale": ["Бэйл", "Бейл"], "Wayne Rooney": ["Руни"], "Riyad Mahrez": ["Марез"], "Steven Gerrard": ["Джеррард", "Jerrard"], "Ryan Giggs": ["Гиггз", "Гиггс"], "Roy Keane": ["Рой Кин", "Кин"],
    "Teddy Sheringham": ["Шерингем"], "Samuel Eto’o": ["Это’о", "Это о", "Eto o"], "Roy Makaay": ["Макай"], "Dani Guiza": ["Гуиса"], "Zlatan Ibrahimovic": ["Ибрагимович", "Златан"], "Gonzalo Higuain": ["Игуаин"], "Edin Dzeko": ["Джеко", "Jeko"], "Antonio Di Natale": ["Ди Натале"],
    "Christian Vieri": ["Вьери"], "Fabio Quagliarella": ["Квальярелла"], "Mateo Retegui": ["Ретеги"], "Dario Hubner": ["Хюбнер"], "Klaas-Jan Huntelaar": ["Хунтелар"], "Niclas Fullkrug": ["Фюллькруг"], "Stefan Kiessling": ["Кисслинг"], "Alexander Meier": ["Майер"],
    "Jude Bellingham": ["Беллингем"], "Joao Felix": ["Жоау Феликс", "Феликс"], "Matthijs de Ligt": ["Де Лигт"], "Raheem Sterling": ["Стерлинг"], "Sergio Aguero": ["Агуэро"], "Desire Doue": ["Дуэ"], "Anthony Martial": ["Марсьяль"], "Alexandre Pato": ["Пато"],
    "Rafael van der Vaart": ["Ван дер Варт"], "Jorginho": ["Жоржиньо"], "Franck Ribery": ["Рибери"], "Alan Shearer": ["Ширер"], "Frank Lampard": ["Лэмпард"], "Jermain Defoe": ["Дефо"], "Thomas Tuchel": ["Тухель"], "Jupp Heynckes": ["Хайнкес"],
    "Frank Rijkaard": ["Райкард"], "Roberto Di Matteo": ["Ди Маттео"], "Vicente del Bosque": ["Дель Боске"], "Ottmar Hitzfeld": ["Хитцфельд"], "Joachim Low": ["Лёв", "Йоахим Лёв"], "Marcello Lippi": ["Липпи"], "Luiz Felipe Scolari": ["Сколари"], "Aime Jacquet": ["Жаке"],
    "Carlos Alberto Parreira": ["Паррейра"], "Franz Beckenbauer": ["Беккенбауэр"], "Enzo Bearzot": ["Беарзот"], "Helmut Schon": ["Шён"], "Mario Zagallo": ["Загалло"], "Alf Ramsey": ["Рамсей", "Рэмси"], "Kylian Mbappe": ["Мбаппе"], "Antoine Griezmann": ["Гризманн"],
    "Miroslav Klose": ["Клозе"], "Robert Lewandowski": ["Левандовски"], "Karim Benzema": ["Бензема"], "Andriy Shevchenko": ["Шевченко"], "Iker Casillas": ["Касильяс"], "Hansi Flick": ["Флик"], "Phil Foden": ["Фоден"], "Lamine Yamal": ["Ямаль", "Yamal"],
    "Cesar Luis Menotti": ["Менотти"], "Lusail": ["Лусаил", "Лусайл"], "Al Bayt": ["Аль-Байт"], "Khalifa": ["Халифа"], "Education City": ["Эдьюкейшн Сити"], "Stadium 974": ["Стадион 974", "974"], "Al Janoub": ["Аль-Джануб"], "Al Thumama": ["Аль-Тумама"],
    "Ahmad bin Ali": ["Ахмед бин Али", "Ахмад бин Али"],
    'Kaka': ['Кака'], 'Michael Owen': ['Оуэн'], 'Ousmane Dembele': ['Дембеле'], 'Luis Figo': ['Фигу'], 'Cristiano Ronaldo': ['Криштиану Роналду', 'Роналду'], 'Ronaldo Nazario': ['Роналдо'], 'Son Heung-min': ['Сон Хын Мин', 'Сон'], 'Erling Haaland': ['Холанд', 'Холанн', 'Xoland'], 'Jamie Vardy': ['Варди'], 'Thierry Henry': ['Анри', 'Тьерри Анри'], 'Harry Kane': ['Кейн', 'Гарри Кейн'], 'Robin van Persie': ['ван Перси'],
    'Pierre-Emerick Aubameyang': ['Обамеянг'], 'Nicolas Anelka': ['Анелька'], 'Jimmy Floyd Hasselbaink': ['Хассельбайнк'], 'Kevin Phillips': ['Филлипс'], 'Didier Drogba': ['Дрогба'], 'Ruud van Nistelrooy': ['ван Нистелрой', 'Нистелрой'], 'Pep Guardiola': ['Гвардиола', 'Пеп'], 'Jurgen Klopp': ['Клопп'], 'Arsene Wenger': ['Венгер'], 'Jose Mourinho': ['Моуринью', 'Моуриньо'], 'Alex Ferguson': ['Фергюсон'], 'Claudio Ranieri': ['Раньери'], 'Kenny Dalglish': ['Далглиш'], 'Manuel Pellegrini': ['Пеллегрини'], 'Alexis Mac Allister': ['Макаллистер', 'Мак Аллистер'], 'Papu Gomez': ['Папу Гомес', 'Гомес'],
    'Thibaut Courtois': ['Куртуа', 'Kurtua'], 'Ferenc Puskas': ['Пушкаш'], 'Manuel Neuer': ['Нойер', 'Noyer'], 'Dino Zoff': ['Дзофф', 'Зофф'], 'Denis Law': ['Лоу'], 'Andy Cole': ['Коул'], 'Angel Di Maria': ['Ди Мария'], 'Guido Rodriguez': ['Родригес'], 'Lisandro Martinez': ['Лисандро'], 'Emiliano Martinez': ['Мартинес'], 'Lautaro Martinez': ['Лаутаро', 'Мартинес'], 'Julian Alvarez': ['Альварес'], 'Juan Foyth': ['Фойт'], 'Nahuel Molina': ['Молина'], 'Nicolas Tagliafico': ['Тальяфико'], 'German Pezzella': ['Песселья', 'Пеццелла'], 'Luis Suarez': ['Суарес'], 'Luka Modric': ['Модрич', 'Лука Модрич'], 'Roberto Mancini': ['Манчини'], 'Carlos Tevez': ['Тевес'] };
  for (const [n, a] of Object.entries(require('./altnames.json'))) CLUB_ALT[n] = [...new Set([...(CLUB_ALT[n] || []), ...a])];   // Russian and Uzbek spellings for the newer questions
  const regions = {}; for (const l of ['en', 'ru', 'uz']) { try { regions[l] = new Intl.DisplayNames([l], { type: 'region' }); } catch {} }
  const country = (name, l) => { if (l !== 'en' && EXTRA[name]) return EXTRA[name][l === 'ru' ? 0 : 1]; const c = ISO[name]; try { return l !== 'en' && c && regions[l]?.of(c) || name; } catch { return name; } };
  const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'j', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 's', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'u', я: 'a', ў: 'o', қ: 'k', ғ: 'g', ҳ: 'h' };
  const isCyr = s => /[а-яёўқғҳ]/i.test(s);
  const latin = s => [...String(s).toLowerCase()].map(c => CYR[c] ?? c).join('');
  // a rough "how it sounds" key, so a name typed in Cyrillic can meet its Latin spelling
  const fold = s => norm(s).replace(/ph/g, 'f').replace(/sch/g, 'sh').replace(/ck|q/g, 'k').replace(/ou|oo/g, 'u').replace(/ee|ea/g, 'i').replace(/c(?=[eiy])/g, 's').replace(/c(?!h)/g, 'k').replace(/w/g, 'v').replace(/x/g, 'ks').replace(/z/g, 's').replace(/[yj]/g, 'i').replace(/(.)\1+/g, '$1');
  const CLUBS = 'Pakhtakor,Nasaf,Bunyodkor,Navbahor,Neftchi,Andijon,AGMK,Surkhon,Lokomotiv Tashkent,Sogdiana,Al-Nassr,Al-Hilal,Al-Ittihad,Al-Ahli,Al Sadd,Persepolis,Esteghlal,Inter Miami,LA Galaxy,LAFC,New York City,Fenerbahce,Besiktas,Trabzonspor,Spartak Moscow,Dynamo Moscow,Lokomotiv Moscow,Krasnodar,Dynamo Kyiv,Sporting,Sporting CP,Braga,Club Brugge,Anderlecht,Genk,Rangers,Hearts,Olympiacos,Panathinaikos,AEK Athens,PAOK,Basel,Young Boys,Salzburg,Rapid Vienna,Sparta Prague,Slavia Prague,Copenhagen,Brondby,Malmo,Bodo/Glimt,Rosenborg,Legia Warsaw,Lech Poznan,Dinamo Zagreb,Hajduk Split,Partizan,Red Star,Ferencvaros,Steaua,Leeds United,Sunderland,Burnley,Sheffield United,Norwich,Watford,Blackburn,Derby County,Huddersfield,Deportivo La Coruna,Levante,Elche,Real Zaragoza,Malaga,Cadiz,Almeria,Granada,Eibar,Sampdoria,Sassuolo,Cremonese,Palermo,Bari,Hertha Berlin,Hannover,Schalke,Hamburg,Koln,Dusseldorf,Paris FC,Lorient,Metz,Guingamp,Caen,Dijon,Cruz Azul,Club America,Chivas,Monterrey,Tigres,Vasco da Gama,Bahia,Internacional,Penarol,Nacional,Alianza Lima,Universitario'.split(',');
  const COACHES = "Alex Ferguson,Pep Guardiola,Arsene Wenger,Jose Mourinho,Jurgen Klopp,Carlo Ancelotti,Antonio Conte,Manuel Pellegrini,Roberto Mancini,Claudio Ranieri,Arne Slot,Kenny Dalglish,Mikel Arteta,Unai Emery,Thomas Tuchel,Hansi Flick,Luis Enrique,Diego Simeone,Zinedine Zidane,Xabi Alonso,Ruben Amorim,Erik ten Hag,Ole Gunnar Solskjaer,David Moyes,Louis van Gaal,Mauricio Pochettino,Ange Postecoglou,Enzo Maresca,Graham Potter,Frank Lampard,Maurizio Sarri,Rafael Benitez,Roberto Di Matteo,Guus Hiddink,Luiz Felipe Scolari,Andre Villas-Boas,Brendan Rodgers,Roy Hodgson,Gerard Houllier,Harry Redknapp,Sam Allardyce,Sean Dyche,Eddie Howe,Thomas Frank,Marco Silva,Andoni Iraola,Oliver Glasner,Roberto De Zerbi,Fabian Hurzeler,Nuno Espirito Santo,Julen Lopetegui,Gareth Southgate,Fabio Capello,Sven-Goran Eriksson,Bobby Robson,Terry Venables,Kevin Keegan,Brian Clough,Bill Shankly,Bob Paisley,Matt Busby,George Graham,Lionel Scaloni,Didier Deschamps,Luis de la Fuente,Luciano Spalletti,Julian Nagelsmann,Joachim Low,Vicente del Bosque,Marcello Lippi,Arrigo Sacchi,Giovanni Trapattoni,Simone Inzaghi,Filippo Inzaghi,Massimiliano Allegri,Stefano Pioli,Gian Piero Gasperini,Cristian Chivu,Igor Tudor,Thiago Motta,Vincent Kompany,Niko Kovac,Edin Terzic,Ottmar Hitzfeld,Jupp Heynckes,Ralf Rangnick,Xavi Hernandez,Ronald Koeman,Johan Cruyff,Rinus Michels,Frank Rijkaard,Ernesto Valverde,Quique Setien,Tata Martino,Jorge Sampaoli,Marcelo Bielsa,Tite,Dorival Junior,Laurent Blanc,Christophe Galtier,Leonardo Jardim,Fernando Santos,Roberto Martinez,Srecko Katanec,Timur Kapadze,Hector Cuper,Mirjalol Qosimov,Fabio Cannavaro,Vadim Abramov,Valeri Lobanovskyi,Oleg Romantsev,Stanislav Cherchesov".split(',');
  const words = s => latin(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/['’‘`]/g, '').split(/[^a-z0-9]+/).filter(Boolean);
  // edit distance; two swapped letters count as one mistake
  function dist(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return 99;
    let p2 = null, p1 = Array.from({ length: b.length + 1 }, (_, j) => j);
    for (let i = 1; i <= a.length; i++) {
      const c = [i]; let low = i;
      for (let j = 1; j <= b.length; j++) {
        c[j] = Math.min(p1[j] + 1, c[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], p2[j - 2] + 1);
        low = Math.min(low, c[j]);
      }
      if (low > max) return 99; p2 = p1; p1 = c;
    }
    return p1[b.length];
  }
  const slack = n => (n < 4 ? 0 : n < 7 ? 1 : n < 12 ? 2 : 3);
  const near = (x, y) => { const m = slack(y.length), d = dist(x, y, m); return d <= m && (y.length > 5 || x[0] === y[0]) ? d : 99; };
  const nearF = (x, y) => { const m = y.length < 4 ? 0 : y.length < 8 ? 1 : 2, d = dist(x, y, m); return d <= m && (y.length > 4 || x[0] === y[0]) ? d : 99; };

  const KEYS = new Map(), SPELL = new Map();   // every spelling of a name used in any list
  for (const q of LISTS) for (const a of q.answers) SPELL.set(a[0], [...(SPELL.get(a[0]) || []), ...a]);
  function keysOf(a) {   // every accepted spelling of one answer
    const id = a.join('|'); let k = KEYS.get(id); if (k) return k;
    const n = a[0], all = [...a, ...(SPELL.get(n) || [])];
    if (ISO[n] || EXTRA[n]) all.push(country(n, 'ru'), country(n, 'uz'), ...(EXTRA[n] || [])); if (ISO[n]) for (const l of ['ru', 'uz']) { const x = regions[l]?.of(ISO[n]); if (x) all.push(x); }
    all.push(...(CLUB_ALT[n] || []), ...(PLAYER_ALT[n] || []));
    k = { lat: [], cyr: [], fold: [], w: [], fw: [] };
    for (const x of new Set(all)) {
      if (isCyr(x)) k.cyr.push(norm(latin(x))); else { k.lat.push(norm(x)); k.fold.push(fold(x)); }
      const w = words(x); if (w.length > 1) { k.w.push(w); if (!isCyr(x)) k.fw.push(w.map(fold)); }
    }
    KEYS.set(id, k); return k;
  }
  // people: every typed word must belong to the name, in any order, and one of them must be the surname. Returns the number of mistakes
  function byWords(T, W, cmp) {
    if (T.length > W.length) return 99;
    const left = W.map((w, i) => i); let sum = 0, sur = false;
    for (const t of [...T].sort((a, b) => b.length - a.length)) {
      let best = 99, at = -1;
      for (const i of left) { const d = t === W[i] ? 0 : t.length === 1 && T.length > 1 && i < W.length - 1 && W[i][0] === t ? 0 : cmp ? cmp(t, W[i]) : 99; if (d < best) { best = d; at = i; } }
      if (best > 3) return 99;
      left.splice(left.indexOf(at), 1); sum += best; if (at === W.length - 1) sur = true;
    }
    return sur && T.some(t => t.length > 2) ? sum : 99;
  }
  const PEOPLE = /\b(player|footballer|manager|coach|goalkeeper|keeper|scorer|striker|defender|midfielder|forward|captain|winger)s?\b/i, THING = /^name (a|an|the|one) (\w+ )?(club|country|nation|team|city|stadium|league)\b/i;
  const isPeople = q => q.people ?? (PEOPLE.test(q.q || '') && !THING.test(q.q || ''));

  let KN = null;
  function known(text) {   // is this a real country, club, player or coach?
    if (!KN || KN.n !== GPOOL.all().length) {
      KN = { n: GPOOL.all().length, a: new Set(), f: new Set() };
      const put = x => { if (!x) return; const k = norm(latin(x)); if (k.length < 2) return; KN.a.add(k); if (!isCyr(x)) KN.f.add(fold(x)); };
      const person = x => { put(x); const w = words(x); if (w.length > 1 && w[w.length - 1].length > 2) put(w[w.length - 1]); if (w.length > 2) put(w.slice(-2).join(' ')); };
      for (const q of [...PROMPTS, ...LISTS]) for (const a of q.answers) { const k = keysOf(a); [...k.lat, ...k.cyr].forEach(x => KN.a.add(x)); k.fold.forEach(x => KN.f.add(x)); }
      for (const c of [...Object.entries(CLUB_ALT), ...Object.entries(EXTRA), ...Object.entries(PLAYER_ALT)]) { put(c[0]); c[1].forEach(put); }
      for (let i = 65; i < 91; i++) for (let j = 65; j < 91; j++) { const c = String.fromCharCode(i, j); for (const l of ['en', 'ru', 'uz']) { let n; try { n = regions[l]?.of(c); } catch {} if (n && n !== c) put(n); } }
      for (const p of GPOOL.all()) { person(p.name); put(p.short); }
      for (const c of CAREERS) { c.names.forEach(person); c.clubs.forEach(put); }
      MORE.forEach(person); COACHES.forEach(person); CLUBS.forEach(put);
    }
    const x = norm(latin(text)); if (KN.a.has(x)) return true;
    return isCyr(text) && KN.f.has(fold(latin(text)));
  }

  // → the answers the typed text could mean (the closest ones), or [] when it is none of them
  function find(q, text) {
    text = String(text || ''); const cyr = isCyr(text), x = norm(latin(text)), T = words(text), people = isPeople(q); if (x.length < 2) return [];
    const f = fold(latin(text)), FT = T.map(fold);
    const best = score => { let m = 99, out = []; for (const a of q.answers) { const d = score(keysOf(a)); if (d < m) { m = d; out = [a[0]]; } else if (d === m && d < 99) out.push(a[0]); } return m < 99 ? out : []; };
    const min = (list, fn) => list.reduce((m, y) => Math.min(m, fn(y)), 99);
    let r = best(k => (k.lat.includes(x) || k.cyr.includes(x) ? 0 : 99)); if (r.length) return r;
    if (people) { r = best(k => min(k.w, W => byWords(T, W))); if (r.length) return r; }
    if (cyr) { r = best(k => (k.fold.includes(f) ? 0 : 99)); if (r.length) return r; if (people) { r = best(k => min(k.fw, W => byWords(FT, W))); if (r.length) return r; } }
    if (known(text)) return [];
    r = best(k => min([...k.lat, ...k.cyr], y => near(x, y))); if (r.length) return r;
    if (people) { r = best(k => min(k.w, W => byWords(T, W, near))); if (r.length) return r; }
    if (cyr) { r = best(k => min(k.fold, y => nearF(f, y))); if (r.length) return r; if (people) r = best(k => min(k.fw, W => byWords(FT, W, nearF))); }
    return r;
  }
  return { find, known, isPeople, country, latin, isCyr };
};
