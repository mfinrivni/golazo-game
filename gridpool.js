// The players of Football Grid and Football tic-tac-toe: the game's own players (players.json + clubs.json), more past and present
// well-known players of the 36 grid clubs (gridplayers.json: id, name, country, position, clubs, short name, how known he is), and the current squads of the 15 biggest, read from football-data.org every 3 days.
// So a new signing works by himself a few days after he joins; clubs a player was seen at are remembered.
module.exports = function ({ PLAYERS, db, save }) {
  const CLUBS = require('./clubs.json'), EXTRA = require('./gridplayers.json');
  const SP = { ø: 'o', ł: 'l', ı: 'i', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', ə: 'a' };
  const norm = s => String(s || '').toLowerCase().replace(/[øłıđðßæə]/g, c => SP[c]).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
  const TEAM = { 86: 'RMA', 81: 'BAR', 78: 'ATM', 66: 'MUN', 64: 'LIV', 57: 'ARS', 61: 'CHE', 65: 'MCI', 73: 'TOT', 109: 'JUV', 98: 'MIL', 108: 'INT', 5: 'BAY', 4: 'BVB', 524: 'PSG' };
  const WORD = { RMA: 'real madrid', BAR: 'barcelona', ATM: 'atletico', MUN: 'manchester united', LIV: 'liverpool', ARS: 'arsenal', CHE: 'chelsea', MCI: 'manchester city', TOT: 'tottenham', JUV: 'juventus', MIL: 'milan', INT: 'internazionale', BAY: 'bayern', BVB: 'dortmund', PSG: 'paris' };
  const NAT = { England: 'ENG', Spain: 'ESP', France: 'FRA', Brazil: 'BRA', Germany: 'GER', Italy: 'ITA', Netherlands: 'NED', Argentina: 'ARG', Portugal: 'POR', Belgium: 'BEL', Croatia: 'CRO', Uruguay: 'URU', Colombia: 'COL', Morocco: 'MAR', Senegal: 'SEN', 'Ivory Coast': 'CIV', "Cote d'Ivoire": 'CIV', Nigeria: 'NGA', Ghana: 'GHA', Cameroon: 'CMR',
    Egypt: 'EGY', Algeria: 'ALG', Mali: 'MLI', Guinea: 'GUI', Gabon: 'GAB', Togo: 'TOG', 'Congo DR': 'COD', 'DR Congo': 'COD', Norway: 'NOR', Sweden: 'SWE', Denmark: 'DEN', Finland: 'FIN', Iceland: 'ISL', Poland: 'POL', Austria: 'AUT', Switzerland: 'SUI', Turkey: 'TUR', Turkiye: 'TUR', Greece: 'GRE', Serbia: 'SRB', Slovenia: 'SVN', Slovakia: 'SVK',
    'Czech Republic': 'CZE', Czechia: 'CZE', Hungary: 'HUN', Romania: 'ROU', Bulgaria: 'BUL', Ukraine: 'UKR', Russia: 'RUS', Georgia: 'GEO', Armenia: 'ARM', Albania: 'ALB', Kosovo: 'KVX', Montenegro: 'MNE', 'Bosnia-Herzegovina': 'BIH', 'Bosnia and Herzegovina': 'BIH', 'North Macedonia': 'MKD', Scotland: 'SCO', Wales: 'WAL', Ireland: 'IRL', 'Republic of Ireland': 'IRL', 'Northern Ireland': 'NIR',
    'United States': 'USA', USA: 'USA', Canada: 'CAN', Mexico: 'MEX', Chile: 'CHI', Paraguay: 'PAR', Peru: 'PER', Ecuador: 'ECU', Venezuela: 'VEN', 'Costa Rica': 'CRC', Japan: 'JPN', 'South Korea': 'KOR', 'Korea Republic': 'KOR', Iran: 'IRN', Israel: 'ISR', Uzbekistan: 'UZB', Kazakhstan: 'KAZ', Australia: 'AUS', Jamaica: 'JAM' };
  const NATK = Object.fromEntries(Object.entries(NAT).map(([k, v]) => [norm(k), v]));
  const posOf = s => (/keep|goal/i.test(s) ? 'GK' : /back|defen/i.test(s) ? 'DEF' : /mid/i.test(s) ? 'MID' : /wing|forw|strik|offen|attack/i.test(s) ? 'FWD' : 'MID');
  const S = (db.gridSq ||= { at: 0, p: {} });   // p: 'name|NAT' → [name, NAT, position, 'CLUB CLUB']

  let list = [], by = new Map(), base = 0, ver = 0;   // base: how many come from our own files; the rest are the clubs' newest players
  const add = p => { p.key = norm(p.name); p.tok = p.key.split(' '); list.push(p); by.set(p.id, p); };
  function same(name, nat, club) {   // is this squad player already known, perhaps under a shorter or longer name?
    const k = norm(name), t = k.split(' '), srt = [...t].sort().join(' '), okNat = p => !nat || p.nat === nat;
    const exact = list.find(p => p.key === k && okNat(p)) || list.find(p => p.tok.length > 1 && [...p.tok].sort().join(' ') === srt && okNat(p));
    if (exact) return exact;
    const sub = list.filter(p => { if (!okNat(p) || p.legend) return false; const [a, b] = p.tok.length <= t.length ? [p.tok, t] : [t, p.tok]; return a.every(x => b.includes(x)) && (a.length > 1 || (a[0].length > 3 && p.clubs.has(club))); });
    return sub.length === 1 ? sub[0] : null;
  }
  function build() {
    list = []; by = new Map();
    for (const p of PLAYERS) add({ id: p.id, name: p.name, short: p.short, nat: p.nat, pos: p.pos, cap: p.cap, legend: p.legend, clubs: new Set((CLUBS[p.id] || '').split(' ').filter(Boolean)) });
    for (const [id, name, nat, pos, clubs, short, cap] of EXTRA) add({ id, name, short, nat, pos, cap: cap || 72, clubs: new Set(clubs.split(' ')) });
    base = list.length; ver++;
    for (const [name, nat, pos, clubs] of Object.values(S.p)) {
      const cs = clubs.split(' '), p = same(name, nat, cs[0]);
      if (p) cs.forEach(c => p.clubs.add(c));
      else { const id = 's-' + norm(name).replace(/ /g, '-') + '-' + (nat || 'x').toLowerCase(); if (!by.has(id)) add({ id, name, short: name.split(' ').length > 1 ? name.split(' ').slice(1).join(' ') : name, nat, pos, cap: 60, clubs: new Set(cs) }); }
    }
  }
  build();

  let busy = false;
  async function sync(fd) {
    if (busy) return; busy = true; let ok = 0;
    try {
      for (const [id, code] of Object.entries(TEAM)) {
        try {
          const j = await fd(`/teams/${id}`); if (!norm(j.name).includes(WORD[code])) { console.log(`Grid squads: team ${id} is ${j.name}, not ${code}`); continue; }
          for (const x of j.squad || []) {
            if (!x.name) continue; const nat = NATK[norm(x.nationality)] || null, k = norm(x.name) + '|' + (nat || ''), was = S.p[k], cl = new Set((was?.[3] || '').split(' ').filter(Boolean)); cl.add(code);
            S.p[k] = [x.name, nat, posOf(x.position || ''), [...cl].join(' ')];
          }
          if (j.squad?.length) ok++;
        } catch (e) { console.log('Grid squads:', code, e.message); }
      }
      if (ok >= 10) S.at = Date.now();
      db.gridSq = S; save(); build(); console.log(`Grid squads: ${ok} of 15 clubs read, ${list.length} players`);
    } finally { busy = false; }
    return ok;
  }
  const start = fd => { const due = () => { if (Date.now() - (S.at || 0) > 3 * 864e5) sync(fd); }; setTimeout(due, 4 * 60e3).unref?.(); setInterval(due, 6 * 3600e3).unref?.(); };
  const fits = (p, c) => (c.t === 'club' ? p.clubs.has(c.v) : p.nat === c.v);
  return { start, sync, fits, get: id => by.get(id), all: () => list, answers: (r, c) => list.filter(p => fits(p, r) && fits(p, c)), version: () => ver, names: more => (more ? list.slice(base) : list.slice(0, base)).map(p => [p.id, p.name, p.nat || '', p.short || '']) };
};
