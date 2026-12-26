'use strict';
// Career of a player (clubs, trophies, awards) and trophies of a club, from the English Wikipedia. No key is needed; the page says "Source: Wikipedia".
// A page is read when somebody opens that player or club, and again after a day. So a new trophy or a transfer comes by itself.
// Against jokes and mistakes in Wikipedia: what counts is the article as it stood a day ago, and only trophies that are still in it now.

// ---------- reading an article (nothing here needs the server, so it can be tested alone) ----------
const P = (() => {
  const fold = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/ø/gi, 'o').replace(/ł/gi, 'l').replace(/đ/gi, 'd').replace(/ı/g, 'i').replace(/ß/g, 'ss').replace(/æ/gi, 'ae').replace(/œ/gi, 'oe').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const bare = s => s.replace(/<!--[\s\S]*?-->/g, '').replace(/<ref[^<>]*\/>/gi, '').replace(/<ref[\s\S]*?<\/ref>/gi, '');
  const links = s => s.replace(/\[\[(?:File|Image):(?:[^[\]]|\[\[[^[\]]*\]\])*\]\]/gi, '').replace(/\[\[([^[\]|]*)\|([^[\]]*)\]\]/g, '$2').replace(/\[\[([^[\]]*)\]\]/g, '$1');
  function plain(s) {   // wiki text → what a reader sees
    s = links(bare(s)); for (let i = 0; i < 6 && s.includes('{{'); i++) s = s.replace(/\{\{([^{}]*)\}\}/g, (_, x) => { const p = x.split('|'), n = p[0].trim().toLowerCase(); return /^(nowrap|nobold|nobr|small|smaller|big|bold|resize|longitem|center|no ?italic)$/.test(n) ? p.at(-1) : /^(lang|abbr|tooltip|sort|sortname)$/.test(n) ? p[n === 'lang' ? 2 : 1] || '' : /^(ubl|unbulleted ?list|flatlist|plainlist|hlist)$/.test(n) ? p.slice(1).join(', ') : ''; });
    return s.replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/'{2,}/g, '').replace(/&nbsp;/g, ' ').replace(/&ndash;/g, '–').replace(/&amp;/g, '&').replace(/[ \t]+/g, ' ').trim();
  }
  function params(s, name) {   // the values of a template such as {{Infobox football biography | … }}
    const at = s.search(new RegExp('\\{\\{\\s*' + name, 'i')); if (at < 0) return null;
    let d = 0, l = 0, cur = ''; const parts = [];
    for (let i = at; i < s.length; i++) {
      const two = s.substr(i, 2);
      if (two === '{{') { d++; cur += two; i++; continue; } if (two === '}}') { d--; i++; if (!d) { parts.push(cur); break; } cur += two; continue; }
      if (two === '[[') { l++; cur += two; i++; continue; } if (two === ']]') { l = Math.max(0, l - 1); cur += two; i++; continue; }
      if (s[i] === '|' && d === 1 && !l) { parts.push(cur); cur = ''; } else cur += s[i];
    }
    const o = {}; for (const p of parts.slice(1)) { const e = p.indexOf('='); if (e > 0) { const k = p.slice(0, e).trim().toLowerCase().replace(/[_ ]/g, ''), v = p.slice(e + 1).trim(); if (v || !(k in o)) o[k] = v; } } return o;
  }
  function birth(v) {   // {{birth date and age|1993|7|28}} or "28 July 1993" → 1993-07-28
    const m = /\|\s*(\d{4})\s*\|\s*(\d{1,2})\s*\|\s*(\d{1,2})/.exec(v || ''), pad = n => String(n).padStart(2, '0'); if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
    const t = plain(v || ''), d = /(\d{1,2}) ([A-Z][a-z]+) (\d{4})/.exec(t) || (x => x && [0, x[2], x[1], x[3]])(/([A-Z][a-z]+) (\d{1,2}), (\d{4})/.exec(t)), q = d && Date.parse(`${d[1]} ${d[2]} ${d[3]} UTC`); return q ? new Date(q).toISOString().slice(0, 10) : null;
  }
  // the seasons in a line, each as the year it ended in: 2024–25 → 2025
  const YEAR = /(?<![\d#])(1[89]\d\d|20\d\d)(?:\s?[–—−-]\s?(\d{4}|\d{2})(?!\d))?/g;
  function years(s) { const NOW = new Date().getUTCFullYear(), out = []; for (const m of s.matchAll(YEAR)) { const a = +m[1], b = m[2]; let y = a; if (b) y = b.length === 4 ? +b : Math.floor(a / 100) * 100 + +b + (+b < a % 100 ? 100 : 0); if (y - a > 1) y = a; if (y <= NOW + 1 && !out.includes(y = Math.min(y, NOW))) out.push(y); } return out.sort((x, y) => x - y); }
  const LOST = /\b(runners?[- ]?up|second|third|fourth|3rd|2nd|4th|finalists?|semi-?final\w*|bronze|silver|relegat\w*|promot\w*|play-?offs?|nomin\w*|shortlist\w*)\b/i, WON = /^(winners?|champions?|titles?|gold(en)? medal\w*|wins?)\b/i;
  function section(s, names = /^(club |team |major )?hono(u)?rs\b/i, more = /^(titles|trophies|achievements)\b/i) {   // the text under "Honours"
    const H = [...s.matchAll(/^(={2,5})\s*(.+?)\s*\1\s*$/gm)], h = H.find(x => names.test(plain(x[2]))) || H.find(x => more.test(plain(x[2]))); if (!h) return null;
    const end = H.find(x => x.index > h.index && x[1].length <= h[1].length); return bare(s.slice(h.index + h[0].length, end ? end.index : s.length));
  }
  const ALIAS = [[/^(football )?league cup$|^football league ?\/ ?(efl|league) cup$|^football league cup ?\/ ?efl cup$|^efl cup$/i, 'EFL Cup'], [/^(fa )?(charity|community) shield$/i, 'Community Shield'], [/^european cup ?\/ ?(uefa )?champions league$|^uefa champions league$|^european cup$|^(uefa )?champions league ?\/ ?european cup$/i, 'Champions League'], [/^(uefa )?europa league$/i, 'Europa League'], [/^uefa (europa )?conference league$/i, 'Conference League'], [/^(uefa )?(european )?cup winners.? cup$/i, 'Cup Winners’ Cup'], [/^european\s?\/\s?uefa super cup$|^(uefa|european) super cup$/i, 'UEFA Super Cup'], [/^uefa european (football )?championship$/i, 'European Championship'], [/^uefa nations league$/i, 'Nations League'], [/^conmebol.uefa cup of champions$/i, 'Finalissima'], [/^(football league )?first division ?\/ ?premier league$/i, 'Premier League'], [/^german (champions|football championship|championship)\s?\/\s?(bundesliga)$/i, 'Bundesliga']];
  const nice = s => { if (s.includes('/')) for (const p of s.split('/')) for (const [r, n] of ALIAS) if (r.test(p.replace(/\s*\([^)]*\)/g, '').trim())) return n; if (s.includes('/')) { const q = s.split('/').at(-1).trim(); if (q.length > 4) s = q; } s = s.replace(/\s*\([^)]*\)?/g, '').replace(/^[\s*•:;,.–-]+|[\s:;,.–-]+$/g, '').trim(); for (const [r, n] of ALIAS) if (r.test(s)) return n; return s.replace(/^FIFA (?=World Cup|Club World Cup|Confederations|Intercontinental)/, '').replace(/^UEFA (?=European|Champions|Europa |Nations)/, ''); };
  const YOUTH = /\b(U-?\d\d|Under-?\s?\d\d|youth|academy|reserves?|juvenil|junior|castilla|primavera|amateurs?|B team|II|futsal|women)\b/i;
  function lines(sec, skip, each) {   // every "competition: seasons" of a list; group = the club or the kind written above it
    let group = '', up = '', many = 0, off = false;
    for (const raw of sec.split('\n')) {
      const h = /^(={3,6})\s*(.+?)\s*\1\s*$/.exec(raw) || (/^\s*;/.test(raw) && [0, 0, raw.replace(/^\s*;/, '')]) || (/^\s*'''[^\n]+'''\s*:?\s*$/.test(raw) && [0, 0, raw]);
      if (h) { group = plain(h[2]).replace(/:$/, ''); up = nice(group); off = skip.test(group); continue; }
      if (off || !/^\s*[*#:]/.test(raw)) continue;
      const t = plain(raw.replace(/^[\s*#:]+/, '')).replace(/\((?=[^)]*[a-z]{4})[^)]*\d{4}[^)]*\)/gi, ''); if (!t) continue;
      const c = t.search(/[:：]/), yr = t.search(/(?<![\d#])(1[89]\d\d|20\d\d)/); let name = c >= 0 && (yr < 0 || c < yr) ? t.slice(0, c) : yr > 0 ? t.slice(0, yr) : t, rest = c >= 0 && (yr < 0 || c < yr) ? t.slice(c + 1) : yr >= 0 ? t.slice(yr) : '';
      const n = +/\((\d{1,2})\)/.exec(name)?.[1] || +/\((\d{1,2})\)/.exec(t.slice(0, 60))?.[1] || +/[–-]\s*(\d{1,2})\s*(?:titles?|times?)?\s*$/.exec(name)?.[1] || 0;
      if (!yr || WON.test(name.trim())) name = up; else if (!rest.trim() || (yr < 0 && /^\s*\d{1,2}\s*$/.test(rest))) { up = nice(name); many = +rest || 0; continue; } else if (!LOST.test(name) && /^\s*\*[^*]/.test(raw)) { up = nice(name); many = 0; }
      if (LOST.test(name)) continue;
      const cut = rest.search(/[;,.(]?\s*\b(runners?[- ]?up|second place|third|fourth|finalist|bronze|silver)\b/i), y = years(cut >= 0 ? rest.slice(0, cut) : rest); if (!y.length) continue;
      name = nice(name.replace(/\s*[–-]\s*\d{1,2}\s*$/, '')); if (name && name.length < 70) each(name, y, group, n || (yr ? 0 : many));
    }
  }
  function cells(row) {   // one row of a table → its cells as text
    const out = []; for (const l of row.split('\n')) { if (!/^\s*[|!]/.test(l)) { if (out.length) out[out.length - 1] += ' ' + l; continue; } if (/^\s*\|[+}]/.test(l)) continue; for (const c of l.replace(/^\s*[|!]/, '').split(/\|\||!!/)) out.push(c); }
    return out.map(c => { let d = 0; for (let i = 0; i < c.length; i++) { const two = c.substr(i, 2); if (two === '[[' || two === '{{') { d++; i++; } else if (two === ']]' || two === '}}') { d--; i++; } else if (c[i] === '|' && !d) return plain(c.slice(i + 1)); } return plain(c); });
  }
  const SIDE = /regional|friendl|youth|reserve|women|minor|pre-?season|double|treble|quadruple|sextuple|exhibition|unofficial|under-|academy|special|county|awards|recogni|orders|individual|invitational|summer/i;
  function table(sec, each) {
    for (const tb of sec.match(/\{\|[\s\S]*?\n\|\}/g) || []) { let type = '', last = ''; const rows = tb.split(/\n\|-[^\n]*/), top = plain(rows.slice(0, 2).join(' ').replace(/[|!]/g, ' ')); if (!/competition|tournament|honou?r|trophy|title/i.test(top) || /player|scorer|manager|coach/i.test(top)) continue; const counted = /titles|winner|wins|won|number|total|\bno\b/i.test(top); for (const row of rows) {
      const c = cells(row), w = c.findIndex(x => /^winners?\b/i.test(x)); if (w >= 0 && !c.some((x, k) => k > 0 && /^\d{1,3}$/.test(x))) { if (w > 0 && c[w - 1]) last = c[w - 1]; if (w > 1 && c[w - 2]) type = c[w - 2]; if (last && !SIDE.test(type)) each(nice(last), years(c[w]), type, 0); continue; }
      if (!counted) continue; const i = c.findIndex((x, k) => k > 0 && /^\d{1,3}\s*(\*|†|‡|\(?s?h?a?r?e?d?\)?)?$/.test(x)); if (i < 1) continue;
      if (i > 1 && c[i - 2]) type = c[i - 2]; if (SIDE.test(type)) continue; const y = years(c.slice(i + 1).join(' ')); each(nice(c[i - 1]), y, type, parseInt(c[i], 10));
    } }
  }
  // what comes first: the bigger the trophy, the higher
  const SECOND = /\b(second|third|fourth|two|three|segunda|tercera|serie [bcd]\b|serie c|2\. bundesliga|3\. liga|ligue 2|championnat national|league one|league two|efl championship|football league championship|^championship|liga portugal 2|eerste|superettan|regional|division 2|2nd|1\. lig|tff first|3\. division|2\. division|liga ii|southern league|third division|conference premier|national league|oberliga|liga 3|ddr-liga|erste liga|\(ii+\))/i;
  const SIZE = [[/^world cup$/i, 100], [/^(european championship|copa am[eé]rica|africa cup of nations|(afc )?asian cup|concacaf gold cup)$/i, 95], [/^champions league$/i, 90], [/libertadores|champions (league|cup)/i, 88], [/olympic/i, 86], [/^nations league$/i, 84], [/^finalissima$/i, 83], [/paulista|carioca|paranaense|mineiro|ga[úu]cho/i, 45], [/^europa league$/i, 75], [/^(conference league|cup winners.? cup)$/i, 72], [/club world cup|intercontinental/i, 71], [/confederations|fairs cup/i, 70], [/prime minister|liberty|sudamericana championship/i, 45], [/super ?cup|supercup|supercopa|supercoppa|shield|troph[ée]e des champions|supertaça|supercupa|johan cruy?ff|superpokal|superfinal/i, 40], [/efl cup|league cup|ta[çc]a da liga|coupe de la ligue|copa de la liga|copa de la reina|ligapokal|copa federaci/i, 50], [/efl trophy|football league trophy|associate members/i, 25]];
  const MINOR = /senior|challenge cup|charity cup|county|sussex|london|middlesex|lancashire|birmingham|sheriff|eva duarte|intertoto|war cup|latin cup|presidente|centenary|full members|bah[ií]a|copa federaci|amateur|s[üu]dwest|s[üu]dbaden|baden|easter cup|uhrencup|hallenpokal|gambardella|brittany|drago|mohammed|grasshoppers|parmalat|colombino|patronage|joint winner|group winner|atlantic cup|railways|balkans|spor toto|atat[üu]rk|anniversary|saxony|schwaben|saarland|bayernliga|coppa volta|torneo|trofeo|hospital|united soccer|burgundy|alsace|dordogne|northern norw|bohemian|[øo]restad|international football cup|federation cup|liberty cup|season.s cup|football world championship|anglo-|ibero|conmebol club|united league|defunct|wartime|joan gamper|emirates cup|mercantile|screen sport|texaco|watney|makita|small club|mitropa|alps|friendship|charity match|gauliga|bezirk|kreis|westdeutsch|west german|southern german|north german|south german|badisch|w[üu]rttemberg|hessen|hesse|bavarian|berlin|landespokal|state cup|verbands|zonal|campionato fig|ottorino|coppa delle alpi|usfsa|dh |division d.honneur|promotion/i;
  const size = n => { if (YOUTH.test(n) || MINOR.test(n)) return 5; if (SECOND.test(n)) return /segunda.*\bb\b|tercera|third|fourth|league (one|two)|serie [cd]|3\. liga|national|regional|oberliga|championnat/i.test(n) ? 27 : 30; if (/^uefa cup$/i.test(n)) return 75; for (const [r, w] of SIZE) if (r.test(n)) return w; return /cup|copa|coppa|coupe|pokal|ta[çc]a|kupa|beker|cupa|trophy|puchar|pohár/i.test(n) ? 60 : /league|liga|serie a|bundesliga|ligue 1|division|primeira|eredivisie|championship|superliga|allsvenskan|eliteserien|pro league|ekstraklasa|hnl|prva|champions|s[üu]per lig|scudetto|title|premiership|primera divisi|campeonato (brasileiro|nacional$)|nemzeti|professionnelle 1/i.test(n) ? 80 : 35; };
  const AWARD = [[/^ballon d.or$/i, 100], [/club world cup/i, 57], [/champions league.*young|(african|caf|asian|afc).*(young|youth)/i, 63], [/best fifa men.?s player$/i, 96], [/fifa world player of the year/i, 95], [/world cup golden ball/i, 94], [/world cup golden (boot|shoe)/i, 93], [/world cup golden glove/i, 92], [/world cup (best )?young player/i, 90], [/(european championship|euro \d*|copa am[eé]rica|africa cup of nations|asian cup).*(player of the tournament|best player|golden ball|most valuable)/i, 89], [/european golden (shoe|boot)/i, 88], [/uefa (men.?s )?(best )?player (of the year|in europe)/i, 87], [/champions league.*player of the (season|year|tournament)/i, 86], [/yashin trophy/i, 85], [/kopa trophy/i, 84], [/^golden boy/i, 83], [/(african|asian|caf|afc|south american).*(footballer|player) of the year/i, 82], [/gerd m[üu]ller trophy/i, 81], [/champions league top (goal)?scorer/i, 79], [/pfa players.? player of the year/i, 78], [/^(premier league|la liga|bundesliga|serie a|ligue 1|eredivisie|primeira liga|s[üu]per lig).*(player|footballer|mvp|valuable).*(season|year|$)/i, 76], [/(premier league golden boot|pichichi|capocannoniere|(bundesliga|la liga|serie a|ligue 1|eredivisie|primeira liga|s[üu]per lig) top (goal)?scorer)/i, 74], [/(premier league golden glove|zamora trophy)/i, 73], [/^(fwa|germany|german|french|italian|spanish|turkish|dutch|english)? ?(footballer|player) of the year/i, 70], [/premier league playmaker/i, 60], [/pfa young player of the year|premier league young player|(bundesliga|serie a|ligue 1|la liga).*(young|rookie|under-23|newcomer).*(season|year)/i, 58], [/(bundesliga|serie a|ligue 1|la liga|premier league|eredivisie|primeira liga).*best (goalkeeper|defender|midfielder|forward|striker)/i, 56]];
  const NOAWARD = /\b(team|squad|xi|month|goal of|week|nominee|dream|performance|apparition|passer of the round|athletic|london football|vdv|whoscored|sofascore|ea sports|goal\.com|esm|kicker|fair-?play|premier league 2|northwest|iffhs|bbc|lion d.or|qualifying|under-(17|18|19|20|21)|u-?(17|18|19|20|21)|championship under)\b/i;
  const add = (m, n, y, cnt) => { const k = fold(n), o = m.get(k) || { n, y: [], c: 0 }; o.y = [...new Set([...o.y, ...y])].sort((a, b) => a - b); o.c = Math.max(o.c + y.length, cnt || 0, o.y.length); m.set(k, o); };
  function honours(s) {   // a player's trophies [name, years] and best awards
    const sec = section(s), tr = new Map(), aw = new Map(); let solo = false; if (!sec) return { tr: [], aw: [] };
    lines(sec, /^$/, (n, y, g) => {
      if (/individual|personal|awards|orders|records|distinction|decoration|performance/i.test(g)) solo = true; if (solo) { if (NOAWARD.test(n) || LOST.test(n)) return; const a = AWARD.find(x => x[0].test(n)); if (a) { const k = n.replace(/^the /i, 'The ').replace(/ Award$/, ''); add(aw, k, y); aw.get(fold(k)).w = a[1]; } return; }
      if (/olympic/i.test(n)) { if (/gold/i.test(n) || !/medal/i.test(n)) add(tr, 'Olympic gold', y); return; }
      if (YOUTH.test(g) || YOUTH.test(n) || /medal|knight|order of|\d+px|player|footballer|athlete|scorer|award|team of|squad|world (11|xi)|golden|best |midfielder|goalkeeper|playmaker|of the (year|season|decade)/i.test(n)) return; add(tr, n, y);
    });
    const T = [...tr.values()].sort((a, b) => size(b.n) - size(a.n) || b.y.length - a.y.length || b.y.at(-1) - a.y.at(-1));
    return { tr: T.map(x => [x.n, x.y]), aw: [...aw.values()].sort((a, b) => b.w - a.w || b.y.length - a.y.length).slice(0, 5).map(x => [x.n, x.y]) };
  }
  const num = v => { const m = /\d+/.exec(plain(v || '').replace(/[()]/g, '')); return m ? +m[0] : null; };
  function clubs(s) {   // [club, from, to, games, goals, loan], newest first, and the national team
    const b = params(s, 'Infobox football biography'); if (!b) return null; const L = [];
    const span = v => { const t = plain(v || '').replace(/\s/g, ''), m = /(\d{4})(?:([–—−-])(\d{4})?)?/.exec(t); return m ? [+m[1], m[3] ? +m[3] : m[2] ? 0 : +m[1]] : null; };   // 0: he is still there
    for (let i = 1; i < 40; i++) { const c = b['clubs' + i], y = span(b['years' + i]); if (!c || !y) continue; const t = plain(c), n = t.replace(/^[→\s]+/, '').replace(/\s*\((on )?loan\)\s*/i, '').trim(); if (n) L.push([n, y[0], y[1], num(b['caps' + i]), num(b['goals' + i]), /→|\bloan\b/i.test(t) ? 1 : 0]); }
    let nt = null; for (let i = 1; i < 14; i++) { const c = b['nationalteam' + i], y = span(b['nationalyears' + i]); if (!c || !y) continue; const n = plain(c); if (/\b(U-?\d\d|under-?\d\d|B|olympic|youth|C|futsal|XI|amateur)\b/i.test(n)) continue; nt = [n, y[0], y[1], num(b['nationalcaps' + i]), num(b['nationalgoals' + i])]; }
    const main = L.filter(x => !/ (B|C|II|III|Castilla|Atl[eè]tic|U-?\d\d|Under-\d\d|2)$|^Jong /.test(x[0])), M = main.length ? main : L;   // reserve teams only when there is nothing else
    return { cl: M.map((x, i) => [x, i]).sort((a, b) => (b[0][2] || 9999) - (a[0][2] || 9999) || b[0][1] - a[0][1] || b[1] - a[1]).map(x => x[0]), nt, b: birth(b.birthdate), names: [b.name, b.fullname].map(x => plain(x || '')) };
  }
  function clubHonours(s) {   // a club's trophies: [name, how many, last year]
    const sec = section(s); if (!sec) return []; const m = new Map(), put = (n, y, g, c) => { if (!n || n.length > 60 || YOUTH.test(n) || SIDE.test(n) || /^\S+ \S+ (serie [ab]|coppa italia)$/i.test(n) || (!y.length && !c)) return; const k = fold(n); if (!m.has(k)) m.set(k, [n, Math.max(c || 0, c ? 0 : y.length), y.at(-1) || 0]); };
    table(sec, put); if (!m.size) lines(sec, SIDE, put);
    const A = [...m.values()].filter(x => x[1] > 0 && x[1] < 150 && size(x[0]) > 5 && size(x[0]) !== 35 && !/^\d(?!\. )/.test(x[0])).map(x => [x[0] === 'Premier League' && x[2] && x[2] < 1993 ? 'First Division' : x[0] === 'Bundesliga' && x[2] && x[2] < 1964 ? 'German Championship' : x[0], x[1], Math.min(x[2], new Date().getUTCFullYear())]).sort((a, b) => size(b[0]) - size(a[0]) || b[1] - a[1]);
    const top = [90, 80, 60].map(z => A.find(x => size(x[0]) === z)).filter(Boolean); return [...top, ...A.filter(x => !top.includes(x))].slice(0, 14);   // first the Champions League, the league and the cup of the country
  }
  function totals(s, league) {   // all his games and goals for clubs, from the table "Career statistics"; league: his league games, to check the answer
    const sec = section(s, /^(career |club |senior |playing )*(statistics|stats)\b/i, /^club career statistics/i); if (!sec) return null;
    const sub = /^={3,5}\s*(club|senior club|clubs)\b[^\n]*$/im.exec(sec), from = sub ? sec.slice(sub.index + sub[0].length).split(/^={2,5}[^=\n]/m)[0] : sec, tb = (from.match(/\{\|[\s\S]*?\n\s*\|\}/) || [])[0]; if (!tb) return null;
    const R = tb.split(/\n\s*\|-[^\n]*/).map(cells).map(c => ({ n: c.slice(0, 3).find(x => /total/i.test(x)) || '', v: c.map(x => x.replace(/[,\s]|\[.*?\]/g, '')).filter(x => /^\d+$/.test(x)).map(Number) })).filter(x => x.n && x.v.length >= 2);
    const all = R.filter(x => /career|overall|combined|grand/i.test(x.n)), pick = all.length ? [all.at(-1)] : R; if (!pick.length) return null;
    const g = pick.reduce((x, y) => x + y.v.at(-2), 0), o = pick.reduce((x, y) => x + y.v.at(-1), 0), lg = pick.reduce((x, y) => x + y.v[0], 0);
    return g > 1500 || o > g * 3 || g < lg || (league > 20 && (lg < league * 0.85 || lg > league * 1.15 + 5)) ? null : [g, o];
  }
  // is this the article of the player we look for? The same birthday and at least one of his names
  function isHim(art, name, born) {
    if (!art) return false; const T = new Set(fold(art.names.join(' ') + ' ' + (art.title || '')).split(' ')), mine = fold(name).split(' ').filter(x => x.length > 2 || name.length < 5), hit = mine.filter(x => T.has(x)).length;
    if (!hit || (hit < 2 && mine.length > 1 && !T.has(mine.at(-1)) && !mine.some(x => x.length > 5 && T.has(x)))) return art.b === born && !!born && !!art.near;   // near: his name stands in the first part of the article if (!born || !art.b) return hit === mine.length && mine.length > 1;
    const d = Math.abs(Date.parse(art.b) - Date.parse(born)) / 864e5; return d < 1.5 || (d < 370 && hit === mine.length && mine.length > 1 && (art.b.slice(5) === born.slice(5) || art.b.slice(0, 7) === born.slice(0, 7) || (art.b.slice(5, 7) === born.slice(8, 10) && art.b.slice(8, 10) === born.slice(5, 7))));
  }
  const both = (a, b) => ({ ...a, tr: a.tr.map(([n, y]) => [n, y.filter(v => b.tr.find(x => x[0] === n)?.[1].includes(v))]).filter(x => x[1].length), aw: a.aw.map(([n, y]) => [n, y.filter(v => b.aw.find(x => x[0] === n)?.[1].includes(v))]).filter(x => x[1].length) });   // only what stands in both versions
  return { fold, plain, params, birth, years, section, honours, clubs, clubHonours, totals, isHim, both, size };
})();

// ---------- fetching, one question at a time ----------
module.exports = function ({ db, save }) {
  const URL_ = (process.env.WIKI_URL || 'https://en.wikipedia.org/w/api.php'), OFF = process.env.WIKI === 'off', HOUR = 3600e3, DAY = 24 * HOUR;
  const UA = 'GolazoDaily/1.0 (football quiz game; https://t.me/' + (process.env.BOT_USERNAME || 'footballquizzes0bot') + ')', GAP = +process.env.WIKI_GAP || 400;
  db.wiki ||= {};   // p…: a player · c…: a club · { t: the article, at, … } or { no: 1, at }: there is no article
  const AT = new Map(), LINE = [], busy = new Set(), N = { asked: 0, found: 0, none: 0, trophies: 0, clubs: 0, err: null }; let run = false, pause = 0;
  async function ask(p) {
    const r = await fetch(`${URL_}?${new URLSearchParams({ format: 'json', formatversion: 2, redirects: 1, ...p })}`, { headers: { 'User-Agent': UA }, signal: AbortSignal.timeout(15e3) });
    if (r.status === 429 || r.status >= 500) { pause = Date.now() + 10 * 60e3; throw new Error('Wikipedia ' + r.status); } if (!r.ok) throw new Error('Wikipedia ' + r.status);
    const j = await r.json(); if (j.error) throw new Error('Wikipedia: ' + String(j.error.info || j.error.code).slice(0, 100)); return j.query || {};
  }
  const REV = { prop: 'revisions', rvslots: 'main' }, text = p => p?.revisions?.[0]?.slots?.main?.content || '';
  // the article as it stood a day ago, and as it is now when it was changed since then
  async function article(title) {
    const p = (await ask({ action: 'query', titles: title, ...REV, rvprop: 'content|timestamp', rvlimit: 1 })).pages?.[0], now = text(p); if (!now) return null;
    if (Date.parse(p.revisions[0].timestamp) < Date.now() - DAY) return { now, old: now };
    return { now, old: text((await ask({ action: 'query', titles: title, ...REV, rvprop: 'content', rvlimit: 1, rvstart: new Date(Date.now() - DAY).toISOString() })).pages?.[0]) || now };
  }
  const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
  async function findPlayer(name, born) {
    const [y, m, d] = String(born || '').split('-').map(Number), day = y && m && d ? `"${d} ${MONTHS[m - 1]} ${y}"` : '', w = name.split(' ');
    for (const q of [`${name} footballer`, day && `${day} ${w.at(-1)} footballer`, day && w.length > 1 && `${day} ${w[0]} footballer`, day && `${day} footballer born`].filter(Boolean)) {
      const L = ((await ask({ action: 'query', generator: 'search', gsrsearch: q, gsrlimit: 6, gsrnamespace: 0, ...REV, rvprop: 'content', rvsection: 0 })).pages || []).sort((a, b) => a.index - b.index);
      for (const p of L) { const s = text(p), c = P.clubs(s); if (c && P.isHim({ ...c, title: p.title, near: P.fold(P.plain(s)).includes(P.fold(name)) }, name, born)) return p.title; }
    }
    return null;
  }
  const CLUB = { 'PAE Olympiakos SFP': 'Olympiacos F.C.', 'Paphos FC': 'Pafos FC', 'FK Kairat': 'FC Kairat', 'Stade Rennais FC 1901': 'Stade Rennais FC', PSV: 'PSV Eindhoven', 'Athletic Club': 'Athletic Bilbao', 'Galatasaray SK': 'Galatasaray S.K. (football)', 'Fenerbahçe SK': 'Fenerbahçe S.K. (football)' };
  const isClub = p => /\{\{\s*Infobox football club\s*[\n|]/i.test(text(p)) && !/ season$/.test(p.title);
  async function findClub(name) {
    const one = (await ask({ action: 'query', titles: CLUB[name] || name, ...REV, rvprop: 'content', rvsection: 0 })).pages?.[0]; if (isClub(one)) return one.title;
    const W = P.fold(name).split(' ').filter(x => x.length > 3 && !/^(club|real|sport\w*|football|futbol|calcio|\d{4})$/.test(x));
    const L = ((await ask({ action: 'query', generator: 'search', gsrsearch: name + ' football club', gsrlimit: 6, gsrnamespace: 0, ...REV, rvprop: 'content', rvsection: 0 })).pages || []).filter(isClub).sort((a, b) => a.index - b.index);
    return L.find(p => { const T = P.fold(p.title + ' ' + Object.entries(P.params(text(p), 'Infobox football club') || {}).filter(([k]) => /name/.test(k)).map(x => P.plain(x[1])).join(' ')); return W.length ? W.every(w => T.includes(w)) : T.includes(P.fold(name)); })?.title || null;
  }
  const sameList = (a, b) => a.length === b.length && a.every((x, i) => x[0] === b[i][0] && x[1] === b[i][1]);
  async function readPlayer(r, name, born) {
    const t = r?.t || await findPlayer(name, born); if (!t) return { no: 1 }; const a = await article(t); if (!a) return { no: 1 };
    const c1 = P.clubs(a.now), c0 = P.clubs(a.old) || c1, c = c1 && sameList(c1.cl, c0.cl) ? c1 : c0; if (!c) return { no: 1 };   // games and goals of today; a new club after a day
    const h0 = P.honours(a.old), h1 = a.now === a.old ? h0 : P.honours(a.now), n = x => x.tr.reduce((s, y) => s + y[1].length, 0), h = n(h1) * 2 < n(h0) ? h0 : P.both(h0, h1); return {   // (half of them gone: somebody has emptied the article)
      t, v: 2, tr: h.tr, aw: h.aw, cl: c.cl.slice(0, 16), nt: c.nt, tt: (l => P.totals(a.now, l) || P.totals(a.old, l))(c.cl.reduce((x, y) => x + (y[3] || 0), 0)) };   // tt: all games and goals for his clubs
  }
  async function readClub(r, name) {
    const t = r?.t || await findClub(name); if (!t) return { no: 1 }; const a = await article(t); if (!a) return { no: 1 };
    const h0 = P.clubHonours(a.old), h1 = a.now === a.old ? h0 : P.clubHonours(a.now), h = h1.length * 2 < h0.length ? h0 : h0.map(x => { const y = h1.find(z => z[0] === x[0]); return y && (y[1] < x[1] ? y : x); }).filter(Boolean); return { t, tr: h };
  }
  async function work() {
    if (run) return; run = true;
    while (LINE.length) {
      const j = LINE.shift(); if (Date.now() < pause) { busy.delete(j.k); continue; }
      try {
        const old = db.wiki[j.k], x = await j.fn(old?.t ? old : null); N.asked++; if (x.no) N.none++; else { N.found++; if (j.k[0] === 'c') N.clubs++; else if (x.tr.length) N.trophies++; }
        AT.set(j.k, Date.now()); const { at, ...was } = old || {};
        if (!(x.no && old?.t) && JSON.stringify(was) !== JSON.stringify(x)) { db.wiki[j.k] = { ...x, at: Date.now() }; save(); }   // an article that can't be read today: what we have stays. Written only when something changed
      } catch (e) { N.err = e.message; AT.set(j.k, Date.now() - DAY + 20 * 60e3); console.log('Wikipedia:', e.message); }   // again in 20 minutes
      busy.delete(j.k); await new Promise(r => setTimeout(r, GAP));
    }
    run = false;
  }
  // what we have now (null: nothing); it is read again in the background when it is older than a day
  function get(k, fn) {
    if (OFF) return { d: null, wait: false }; const r = db.wiki[k], at = Math.max(AT.get(k) || 0, r?.at || 0), old = Date.now() - at > (r?.no ? 7 * DAY : DAY) || (r && !r.no && k[0] === 'p' && r.v !== 2 && !AT.has(k));   // (v: written before the totals were added)
    if (old && !busy.has(k) && LINE.length < 60 && Date.now() > pause) { if (AT.size > 5000) AT.clear(); busy.add(k); LINE.push({ k, fn }); work(); }
    return { d: r && !r.no ? r : null, wait: !r && busy.has(k) };
  }
  return { player: (id, name, born) => get('p' + id, r => readPlayer(r, name, born)), club: (id, name) => get('c' + id, r => readClub(r, name)), health: () => ({ ...N, waiting: LINE.length, resting: Date.now() < pause }) };
};
module.exports.P = P;
