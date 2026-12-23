'use strict';
// Finds a football player by name the way people type it: part of a name, small mistakes, Russian or Uzbek spelling.
const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'j', з: 'z', и: 'i', й: 'i', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'h', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'sh', ъ: '', ы: 'i', ь: '', э: 'e', ю: 'yu', я: 'ya', ў: 'o', қ: 'q', ғ: 'g', ҳ: 'h' };
const TSP = { ø: 'o', ł: 'l', ı: 'i', đ: 'd', ð: 'd', ß: 'ss', æ: 'ae', œ: 'oe', þ: 'th' };
const latin = s => [...String(s || '').toLowerCase()].map(c => CYR[c] ?? c).join('').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[øłıđðßæœþ]/g, c => TSP[c]).replace(/[‘’'`ʻʼ"]/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
// letters that sound the same in different spellings become one: Haaland = Holand, Vinicius = Vinisius
const sound = w => w.replace(/dj/g, 'j').replace(/sch/g, 'sh').replace(/ph/g, 'f').replace(/kh/g, 'h').replace(/ck|q/g, 'k').replace(/ch/g, '4').replace(/c(?=[eiy])/g, 's').replace(/c/g, 'k').replace(/th/g, 't').replace(/w/g, 'v').replace(/x/g, 'ks').replace(/[yj]/g, 'i').replace(/z/g, 's').replace(/ou|oo/g, 'u').replace(/ea|ee/g, 'i').replace(/(.)\1+/g, '$1');
const bones = w => { const s = w.replace(/[aeiou]/g, ''); return /^[aeiou]/.test(w) ? '*' + s : s; };   // only the consonants
const NICK = { kdb: 'de bruyne', kdb17: 'de bruyne', lewy: 'lewandowski', vvd: 'van dijk', taa: 'alexander arnold', trent: 'alexander arnold', cr7: 'cristiano ronaldo', vini: 'vinicius', bukayo: 'saka', jude: 'bellingham',
  // Russian (after the letters are changed to Latin) and Uzbek spellings that are far from the English one
  kein: 'kane', keyn: 'kane', rais: 'rice', rays: 'rice', edegor: 'odegaard', odegor: 'odegaard', uait: 'white', uayt: 'white', uotkins: 'watkins', votkins: 'watkins', rodjers: 'rogers', djeims: 'james', djeyms: 'james', jeyms: 'james', djons: 'jones', koul: 'cole', mak: 'mac', juta: 'jota', holand: 'haaland', holland: 'haaland', xolland: 'haaland', xoland: 'haaland', shoboslai: 'szoboszlai', soboslai: 'szoboszlai', aiyari: 'ayari', chuameni: 'tchouameni', shuameni: 'tchouameni', jiokeresh: 'gyokeres', dokeresh: 'gyokeres', diokeres: 'gyokeres', gekeres: 'gyokeres', dekeresh: 'gyokeres', virts: 'wirtz' };
function lev(a, b, m) {
  if (Math.abs(a.length - b.length) > m) return 9;
  let p = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) { const c = [i]; let lo = i; for (let j = 1; j <= b.length; j++) { c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); if (c[j] < lo) lo = c[j]; } if (lo > m) return 9; p = c; }
  return p[b.length];
}
// one line of the list: { ...player, w: words, s: the same words by sound }
const prep = p => { const w = latin(p.n).split(' ').filter(Boolean); return { ...p, w, s: w.map(sound), full: w.join(' ') }; };
function find(list, q, max = 12) {
  let L = latin(q); if (!L) return [];
  L = NICK[L] || L.split(' ').map(t => NICK[t] || t).join(' '); const T = L.split(' ').filter(Boolean).slice(0, 5), foreign = /[\u0400-\u04ff]/.test(q), out = [];
  const alts = T.map(t => [...new Set([sound(t), sound(t.replace(/x/g, 'h')), ...(foreign && t[0] === 'g' ? [sound('h' + t.slice(1))] : [])])]);   // Uzbek x = h (Xolland); Russian Г can be H (Гюлер, Гаверц)
  const one = (p, i) => {   // how well one typed word fits one word of the name: 0 exact, 1 beginning, 2+ by sound or with a mistake
    const t = T[i]; let best = 9;
    for (let k = 0; k < p.w.length; k++) {
      const w = p.w[k], s = p.s[k]; if (w === t) return 0; if (w.startsWith(t)) { best = Math.min(best, 1); continue; }
      if (t.length < 3) continue;
      for (const a of alts[i]) {
        if (s === a) best = Math.min(best, 1.5); else if (a.length > 2 && s.startsWith(a)) best = Math.min(best, 2);
        else if (a.length > 3) {
          const m = a.length > 6 ? 2 : 1, d = lev(a, s, m); if (d <= m) best = Math.min(best, 2.5 + d);
          else if (s.length > a.length && lev(a, s.slice(0, a.length), 1) <= 1) best = Math.min(best, 4);
          else { const x = bones(a), y = bones(s); if (x.length > 3 && x === y) best = Math.min(best, foreign ? 3 : 4.5); }
        }
      }
    }
    return best;
  };
  for (const p of list) {
    let sum = 0; for (let i = 0; i < T.length && sum < 9; i++) sum = Math.max(sum, one(p, i));
    if (sum < 9) out.push([p.full === L ? -1 : sum, p]);
  }
  const good = out.filter(x => x[0] <= 2), use = good.length >= 4 ? good : out;   // guesses only when there is little else
  const tier = s => (s < 0 ? -1 : s <= 1 ? 0 : s <= 2 ? 1 : Math.ceil(s));
  return use.sort((a, b) => tier(a[0]) - tier(b[0]) || (b[1].pop || 0) - (a[1].pop || 0) || a[0] - b[0] || a[1].n.localeCompare(b[1].n)).slice(0, max).map(x => x[1]);
}
module.exports = { find, prep };
