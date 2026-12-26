// Golazo art: drawn faces for every player, and Golo the mascot. Plain SVG, no images, the same every time for the same player.
(() => {
  const hashOf = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 2166136261);
  const rng = seed => { let x = hashOf(seed) || 1; return () => ((x = (x * 1664525 + 1013904223) >>> 0) / 2 ** 32); };
  const pick = (r, list, w) => { if (!w) return list[Math.floor(r() * list.length)]; let t = r() * w.reduce((a, b) => a + b, 0); for (let i = 0; i < list.length; i++) if ((t -= w[i]) < 0) return list[i]; return list[0]; };
  const mix = (a, b, k) => { const p = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), A = p(a), B = p(b); return '#' + A.map((v, i) => Math.round(v + (B[i] - v) * k).toString(16).padStart(2, '0')).join(''); };
  const f1 = n => +n.toFixed(1);

  const SKIN = ['#f7d7bd', '#efc4a0', '#e2aa82', '#cc8f62', '#ad7048', '#8e5636', '#704027', '#52301c'];
  const HAIRC = ['#17110d', '#2b1d14', '#45301f', '#6a4426', '#9b6a35', '#d4ad66', '#a2431f', '#8e8e8e'];
  const HAIRW = [26, 22, 16, 11, 6, 5, 3, 2];
  const STYLES = ['buzz', 'crop', 'side', 'quiff', 'afro', 'curls', 'long', 'bun', 'bald', 'mohawk', 'rows', 'fringe', 'crop', 'side', 'buzz'], STYLEW = [9, 11, 9, 7, 5, 6, 4, 3, 4, 2, 3, 5, 0, 0, 0];
  const BEARDS = ['none', 'stubble', 'beard', 'goatee', 'tache'], BEARDW = [46, 22, 16, 9, 7];

  // How the real players roughly look: skin 0–7, hair colour 0–7, hair style, beard; * = a headband. Only that: their faces are invented (a real likeness needs permission).
  // styles: z bald, u buzz, f short sides, c short, q combed back, k curls, a afro, l long, g fringe, n bun, m mohawk, r braids, d dreadlocks, h high top · beards: n none, s stubble, b short, f full, g goatee, t moustache
  // New player: add his id to the code that fits him, then make his portrait (see DEPLOY.md). Players without a code get a random look.
  const LOOK = {}, REAL = '01us roy-keane|02cn kieran-tierney|02fb john-mcginn|02fn scott-mctominay petr-cech|02fs thibaut-courtois|02un andres-iniesta|02us wayne-rooney|03cn edwin-van-der-sar|03cs nick-woltemade|03fb joshua-kimmich andrew-robertson|03fs harry-maguire|03gn florian-wirtz|04cn matthijs-de-ligt martin-degaard kevin-de-bruyne benjamin-sesko|04fb alexander-srloth harry-kane|04fn bastian-schweinsteiger piotr-zielinski phil-foden|04fs teun-koopmeiners manuel-neuer emil-forsberg christian-eriksen|04gn charles-de-ketelaere kenny-dalglish|04gs nico-schlotterbeck|05cn wout-weghorst jordan-pickford peter-schmeichel|05fb kasper-schmeichel|05fn dennis-bergkamp toni-kroos bobby-moore anthony-gordon oleksandr-zinchenko|05fs andreas-christensen|05gn ronald-koeman karl-heinz-rummenigge sander-berge|05ln oliver-kahn jurgen-klinsmann fernando-torres pavel-nedved|05ls julian-brandt|05nn erling-haaland|05qn denis-law|05qs frenkie-de-jong|05un bobby-charlton|06fn paul-scholes|10cn lee-kang-in takefusa-kubo ryan-giggs|10fb henrikh-mkhitaryan|10fg david-villa|10fn dino-zoff xavi takumi-minamino ferenc-puskas|10fs sergio-busquets david-raya|10gn son-heung-min|10gs dimitar-berbatov|10ln gerd-muller|10ls george-best|10qn michael-ballack|11cb guglielmo-vicario|11cn gordon-banks|11cs robin-van-persie alvaro-morata alvaro-carreras|11fb gianluigi-donnarumma dani-carvajal aymeric-laporte eden-hazard josko-gvardiol luke-shaw giorgi-mamardashvili dusan-tadic|11ff olivier-giroud|11fn rodri cesc-fabregas robert-lewandowski frank-lampard|11fs gianluigi-buffon lorenzo-pellegrini iker-casillas unai-simon dominik-livakovic christian-pulisic dominik-szoboszlai|11gn kaka franz-beckenbauer aleksandar-pavlovic david-silva davor-suker arda-guler|11gs kai-havertz marco-asensio|11lb kevin-trapp|11lf andrea-pirlo|11ls sandro-tonali patrik-schick|11ng roberto-baggio|11qb mats-hummels|11qn michel-platini ruud-van-nistelrooy|11qs paulo-dybala manuel-locatelli|11un michael-owen|11us eric-cantona wesley-sneijder|11zn arjen-robben|12as marc-cucurella|12cn lucas-chevalier marco-van-basten mario-gotze gavi|12cs alessandro-bastoni joan-garcia|12fb leon-goretzka mattia-zaccagni mikel-oyarzabal gerard-pique nick-pope matt-turner|12ff sergio-ramos|12fn miroslav-klose alex-meret steven-gerrard john-terry gary-lineker igor-sergeev lev-yashin|12fs thomas-muller iago-aspas martin-zubimendi arkadiusz-milik jordan-henderson james-maddison jan-oblak sergej-milinkovic-savic|12gn franco-mastantuono pablo-barrios|12gs david-raum fabian-ruiz rodrigo-bentancur|12lb khvicha-kvaratskhelia|12ln johan-cruyff carles-puyol|12ls adrien-rabiot|12ls* riccardo-calafiori|12nn gareth-bale|12qn lothar-matthaus|12ub francesco-acerbi|12un franco-baresi|12us stanislav-lobotka|12zs giorgio-chiellini|13cb lionel-messi alexis-mac-allister|13cn pau-cubarsi cole-palmer milos-kerkez|13fb marc-andre-ter-stegen bernd-leno victor-lindelof konrad-laimer|13ff daniele-de-rossi xabi-alonso|13fn philipp-lahm yann-sommer michael-laudrup andriy-yarmolenko|13fs ciro-immobile leandro-trossard andrej-kramaric wojciech-szczesny declan-rice jarrod-bowen dusan-vlahovic|13gs federico-chiesa conor-gallagher|13ln zico|13ls francesco-totti|13ls* jack-grealish|13un alan-shearer maksim-shatskikh|13us viktor-gyokeres pierre-emile-hjbjerg|14cn fermin-lopez federico-valverde|14cs dejan-kulusevski john-stones|14fn dean-huijsen james-ward-prowse|14fs mateo-kovacic aaron-ramsdale david-beckham gregor-kobel artem-dovbyk|14gb marcos-llorente|14gn micky-van-de-ven andriy-shevchenko|14gs antoine-griezmann|14ln* luka-modric|14un alfredo-di-stefano|14us kamil-glik|15fs ritsu-doan|15ln diego-forlan|20af socrates|20cb ruben-neves sherzod-nasrullaev|20cf gennaro-gattuso|20cn angel-di-maria julio-cesar kaoru-mitoma abdukodir-khusanov husniddin-aliqulov mirjalol-qosimov|20cs brahim-diaz khojimat-erkinov|20fb rodrigo-de-paul robert-sanchez yassine-bounou ugurcan-cakr jaloliddin-masharipov rustam-ashurmatov|20fn javier-zanetti luis-figo kim-min-jae server-djeparov otabek-shukurov farrukh-sayfiev ali-daei|20fs pedro-porro wataru-endo eldor-shomurodov oston-urunov utkir-yusupov keylor-navas|20gn enzo-francescoli park-ji-sung abbosbek-fayzullaev|20lb edinson-cavani|20lg robert-pires|20ln filippo-inzaghi|20ls rui-costa alessandro-nesta|20ng zlatan-ibrahimovic|20qb hakim-ziyech|20qn raul hristo-stoichkov|20qs alessandro-del-piero|20ub ederson|20un lucio fabio-cannavaro hwang-hee-chan|20us yussuf-poulsen odiljon-hamrobekov|20zg juan-sebastian-veron|21cb bruno-fernandes diogo-costa ferran-torres|21cf bernardo-silva|21cn julian-alvarez giuliano-simeone pedro-neto gabriel-martinelli bebeto kenan-yldz|21cs lisandro-martinez goncalo-ramos christian-vieri pedri alex-baena|21fb emiliano-martinez cristian-romero nicolas-gonzalez ruben-dias bruno-guimaraes giovanni-di-lorenzo lorenzo-insigne gerard-moreno isco granit-xhaka marko-arnautovic|21fn cristiano-ronaldo joao-neves fernando-hierro|21fs enzo-fernandez exequiel-palacios nicolo-barella federico-dimarco dani-olmo koke luis-suarez james-rodriguez santiago-gimenez|21gn gheorghe-hagi|21ln mario-kempes|21ls hernan-crespo paolo-maldini hakan-calhanoglu|21qs vitinha|21us javier-mascherano franck-ribery xherdan-shaqiri|21zg fabien-barthez|21zn zinedine-zidane|22ff alisson|22gn joao-felix|23lb lucas-hernandez|24cn hidetoshi-nakata|24fb theo-hernandez|24ls gabriel-batistuta|30af mohamed-salah|30an diego-maradona guillermo-ochoa|30cb matheus-cunha omar-marmoush|30cg raphinha|30cn juan-roman-riquelme|30cs achraf-hakimi ismael-bennacer|30fb casemiro ilkay-gundogan deniz-undav ahmed-hegazi noussair-mazraoui ramy-bensebaini|30fn tijjani-reijnders ivan-zamorano|30fs lautaro-martinez marquinhos mohamed-el-shenawy nayef-aguerd riyad-mahrez alexis-sanchez|30lb mohamed-elneny|30ln carlos-tevez|30mg arturo-vidal|30ms neymar|30qb joao-cancelo|30qn deco|30qs rayan-cherki|30ub dani-alves|30uf karim-benzema|30un david-trezeguet|31fb* raul-jimenez|31fs sergio-aguero|31lb darwin-nunez|40an marcelo|40as leroy-sane|40cb che-adams|40cg luis-diaz|40cn garrincha rivaldo jamal-musiala lamine-yamal jude-bellingham|40cs joao-pedro dominic-calvert-lewin|40dn xavi-simons henrik-larsson|40fb gabriel-magalhaes trezeguet tyler-adams|40fg eder-militao|40fs trent-alexander-arnold edson-alvarez|40kn michael-olise|40lg* ronaldinho|40nb virgil-van-dijk|40rg piero-hincapie|40un ronaldo-nazario romario|40us thiago-silva kyle-walker ashley-cole|40zn roberto-carlos|50cn rodrygo estevao karim-adeyemi ollie-watkins kobbie-mainoo morgan-rogers levi-colwill marcus-rashford|50ct frank-rijkaard|50dn hugo-ekitike|50dt ruud-gullit|50fb boubacar-kamara serge-gnabry ivan-toney bryan-mbeumo|50fg jhon-arias david-alaba|50fn nuno-mendes|50fs cody-gakpo denzel-dumfries reece-james ronald-araujo|50kn bradley-barcola|50ks desire-doue|50rs callum-wilson manuel-akanji|50ub* memphis-depay|50un eusebio cafu adriano kylian-mbappe rio-ferdinand|50zg thierry-henry|50zs vincent-kompany|60cb marcus-thuram jean-philippe-mateta serge-aurier|60cg jay-jay-okocha jordan-ayew alphonso-davies|60cn pele jurrien-timber alexander-isak abedi-pele|60cs william-saliba dayot-upamecano danny-welbeck|60db mike-maignan|60dg rafael-leao edgar-davids eberechi-eze ademola-lookman|60dn jules-kounde eduardo-camavinga clarence-seedorf ryan-gravenberch nico-williams alejandro-balde noni-madueke juan-cuadrado amad-diallo|60ds alex-iwobi breel-embolo|60fb ibrahima-konate|60fg ousmane-dembele wilfried-zaha|60fn vinicius-junior endrick youssouf-fofana jeremy-doku bukayo-saka wilfred-ndidi sadio-mane mohammed-kudus|60fs aurelien-tchouameni jonathan-tah marc-guehi inaki-williams jonathan-david|60lg didier-drogba|60rg jeremie-frimpong|60ub antonio-rudiger romelu-lukaku davinson-sanchez kalidou-koulibaly franck-kessie|60uf edouard-mendy|60ug nwankwo-kanu samuel-eto-o|60un claude-makelele michael-essien george-weah moises-caicedo|60us gleison-bremer kingsley-coman kelechi-iheanacho andre-onana vincent-aboubakar yaya-toure thomas-partey willian-pacho|60ut roger-milla|60zn patrick-vieira lilian-thuram marcel-desailly n-golo-kante|65un victor-osimhen';
  for (const x of REAL.split('|')) { const [c, ...ids] = x.split(' '); for (const id of ids) LOOK[id] = c; }
  const STYLE = { z: 'bald', u: 'buzz', f: 'side', c: 'crop', q: 'quiff', k: 'curls', a: 'afro', l: 'long', g: 'fringe', n: 'bun', m: 'mohawk', r: 'rows', d: 'rows', h: 'afro' }, BEARD = { n: 'none', s: 'stubble', b: 'beard', f: 'beard', g: 'goatee', t: 'tache' };
  const known = seed => { const c = Object.hasOwn(LOOK, seed) && LOOK[seed]; return c ? { skin: +c[0], hair: +c[1], style: STYLE[c[2]], beard: BEARD[c[3]], band: c[4] === '*', code: c } : null; };

  // ---- a player's face: head, hair, eyes, brows, nose, mouth, beard, shoulders in the shirt colour (viewBox 0 0 100 100) ----
  function faceArt(seed, shirt = '#2f7de1', o = {}) {
    const r = rng('f:' + seed);
    const K = known(seed), sk = pick(r, SKIN), skin = o.skin || (K ? SKIN[K.skin] : sk), dark = mix(skin, '#000000', 0.22), deep = mix(skin, '#000000', 0.42);
    const hr = pick(r, HAIRC, HAIRW), hc = K ? HAIRC[K.hair] : hr, hcHi = mix(hc, '#ffffff', 0.18);
    const hw = 19 + r() * 4, jw = 7 + r() * 7, cy = 72 + r() * 3;   // head half-width, jaw width, chin
    const st = pick(r, STYLES, STYLEW), style = K?.style || st;
    const bd = pick(r, BEARDS, BEARDW), beard = K?.beard || bd;
    const brow = pick(r, ['flat', 'angry', 'up'], [5, 3, 2]), mouth = pick(r, ['smile', 'flat', 'grin', 'smirk'], [5, 3, 2, 2]);
    const bn = r() < 0.08, band = K ? K.band : bn, L = 50 - hw, R = 50 + hw;
    const head = `M${f1(L)} 44C${f1(L)} 26 ${f1(50 - hw * 0.62)} 17 50 17S${f1(R)} 26 ${f1(R)} 44C${f1(R)} 56 ${f1(50 + jw + 5)} ${f1(cy - 7)} ${f1(50 + jw)} ${f1(cy - 3)}Q50 ${f1(cy + 2)} ${f1(50 - jw)} ${f1(cy - 3)}C${f1(50 - jw - 5)} ${f1(cy - 7)} ${f1(L)} 56 ${f1(L)} 44Z`;
    const cap = (top = 17, line = 33, side = 46) => `M${f1(L - 1)} ${side}C${f1(L - 2)} 25 ${f1(50 - hw * 0.6)} ${top - 1} 50 ${top - 1}S${f1(R + 2)} 25 ${f1(R + 1)} ${side}C${f1(R - 1)} 38 ${f1(R - 4)} ${line + 2} ${f1(R - 9)} ${line}Q50 ${line - 5} ${f1(L + 9)} ${line}C${f1(L + 4)} ${line + 2} ${f1(L + 1)} 38 ${f1(L - 1)} ${side}Z`;
    let back = '', top = '';
    switch (style) {
      case 'buzz': top = `<path d="${cap(18, 31, 42)}" fill="${hc}" opacity=".78"/>`; break;
      case 'crop': top = `<path d="${cap(15, 31, 44)}" fill="${hc}"/>`; break;
      case 'side': top = `<path d="${cap(14, 33, 45)}" fill="${hc}"/><path d="M${f1(L + 6)} 31Q${f1(50 + hw * 0.2)} 20 ${f1(R - 2)} 33" stroke="${hcHi}" stroke-width="2" fill="none" opacity=".6"/>`; break;
      case 'quiff': top = `<path d="${cap(15, 31, 44)}" fill="${hc}"/><path d="M${f1(L + 6)} 30C${f1(L + 4)} 14 ${f1(R - 6)} 6 ${f1(R)} 20C${f1(R - 6)} 16 ${f1(50)} 16 ${f1(L + 6)} 30Z" fill="${hc}"/>`; break;
      case 'afro': back = `<circle cx="50" cy="32" r="${f1(hw + 10)}" fill="${hc}"/>`; top = `<path d="${cap(10, 31, 44)}" fill="${hc}"/>`; break;
      case 'curls': top = `<path d="${cap(16, 32, 42)}" fill="${hc}"/>` + [[L + 5, 27], [L + 12, 20], [50, 17], [R - 12, 20], [R - 5, 27], [50 - 6, 23], [50 + 6, 23]].map(([x, y]) => `<circle cx="${f1(x)}" cy="${f1(y)}" r="6.5" fill="${hc}"/>`).join(''); break;
      case 'long': back = `<path d="M${f1(L - 4)} 40C${f1(L - 6)} 60 ${f1(L - 3)} 80 ${f1(L + 2)} 86H${f1(R - 2)}C${f1(R + 3)} 80 ${f1(R + 6)} 60 ${f1(R + 4)} 40Z" fill="${hc}"/>`; top = `<path d="${cap(14, 34, 50)}" fill="${hc}"/>`; break;
      case 'bun': top = `<circle cx="50" cy="12" r="7.5" fill="${hc}"/><path d="${cap(16, 32, 44)}" fill="${hc}"/>`; break;
      case 'bald': top = `<path d="M${f1(L + 8)} 26Q50 18 ${f1(R - 8)} 26" stroke="#fff" stroke-opacity=".22" stroke-width="3" fill="none" stroke-linecap="round"/>`; break;
      case 'mohawk': top = `<path d="${cap(18, 31, 42)}" fill="${hc}" opacity=".35"/><path d="M44 31C43 18 46 8 50 7S57 18 56 31Q50 28 44 31Z" fill="${hc}"/>`; break;
      case 'rows': top = `<path d="${cap(16, 31, 44)}" fill="${hc}"/>` + [-12, -6, 0, 6, 12].map(d => `<path d="M${50 + d} 31Q${50 + d * 0.8} 22 ${50 + d * 0.5} 16" stroke="${hcHi}" stroke-width="1.2" fill="none" opacity=".7"/>`).join(''); break;
      case 'fringe': top = `<path d="M${f1(L - 1)} 44C${f1(L - 2)} 24 ${f1(50 - hw * 0.6)} 14 50 14S${f1(R + 2)} 24 ${f1(R + 1)} 44L${f1(R - 2)} 36H${f1(L + 2)}Z" fill="${hc}"/>`; break;
    }
    const eyeY = 45 + r() * 2, gap = 9 + r() * 1.6, gaze = (r() - 0.5) * 1.6;
    const eye = x => `<ellipse cx="${f1(x)}" cy="${f1(eyeY)}" rx="3.4" ry="2.7" fill="#fff"/><circle cx="${f1(x + gaze)}" cy="${f1(eyeY + 0.2)}" r="1.9" fill="#1d140f"/><circle cx="${f1(x + gaze + 0.7)}" cy="${f1(eyeY - 0.6)}" r=".6" fill="#fff"/>`;
    const bt = style === 'bald' ? mix(skin, '#000', 0.5) : hc, bw = 1.6 + r() * 1.4, by = eyeY - 6;
    const browP = (x, s) => brow === 'angry' ? `M${f1(x - 4.5 * s)} ${f1(by - 1)}L${f1(x + 4 * s)} ${f1(by + 1.3)}` : brow === 'up' ? `M${f1(x - 4.5 * s)} ${f1(by + 0.6)}Q${f1(x)} ${f1(by - 2.4)} ${f1(x + 4 * s)} ${f1(by)}` : `M${f1(x - 4.5 * s)} ${f1(by + 0.3)}Q${f1(x)} ${f1(by - 1.2)} ${f1(x + 4 * s)} ${f1(by + 0.3)}`;
    const brows = [50 - gap, 50 + gap].map((x, i) => `<path d="${browP(x, i ? -1 : 1)}" stroke="${bt}" stroke-width="${f1(bw)}" stroke-linecap="round" fill="none"/>`).join('');
    const nose = `<path d="M50 ${f1(eyeY + 2)}C49 ${f1(eyeY + 7)} 46.5 ${f1(eyeY + 10)} 48.5 ${f1(eyeY + 12)}Q50.5 ${f1(eyeY + 13)} 52.5 ${f1(eyeY + 11.5)}" stroke="${deep}" stroke-width="1.3" fill="none" stroke-linecap="round" opacity=".75"/>`;
    const my = eyeY + 18, lip = mix(skin, '#8a2a2a', 0.45);
    const mouthP = mouth === 'smile' ? `<path d="M44 ${f1(my)}Q50 ${f1(my + 4.5)} 56 ${f1(my)}" stroke="${lip}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`
      : mouth === 'grin' ? `<path d="M43.5 ${f1(my - 0.5)}Q50 ${f1(my + 7)} 56.5 ${f1(my - 0.5)}Z" fill="#fff" stroke="${lip}" stroke-width="1.4" stroke-linejoin="round"/>`
      : mouth === 'smirk' ? `<path d="M45 ${f1(my + 0.8)}Q51 ${f1(my + 2)} 56 ${f1(my - 1.5)}" stroke="${lip}" stroke-width="1.8" fill="none" stroke-linecap="round"/>`
      : `<path d="M45 ${f1(my + 0.6)}H55" stroke="${lip}" stroke-width="1.8" stroke-linecap="round"/>`;
    const jawP = `M${f1(L + 1)} 50C${f1(L + 2)} 60 ${f1(50 - jw - 4)} ${f1(cy - 6)} ${f1(50 - jw)} ${f1(cy - 3)}Q50 ${f1(cy + 2)} ${f1(50 + jw)} ${f1(cy - 3)}C${f1(50 + jw + 4)} ${f1(cy - 6)} ${f1(R - 2)} 60 ${f1(R - 1)} 50C${f1(R - 5)} 58 ${f1(56)} ${f1(my - 3)} 50 ${f1(my - 3.5)}S${f1(L + 5)} 58 ${f1(L + 1)} 50Z`;
    const beardP = beard === 'stubble' ? `<path d="${jawP}" fill="${hc}" opacity=".22"/>`
      : beard === 'beard' ? `<path d="${jawP}" fill="${hc}"/><path d="M44.5 ${f1(my)}Q50 ${f1(my + 3)} 55.5 ${f1(my)}" stroke="${lip}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`
      : beard === 'goatee' ? `<path d="M45 ${f1(my - 2.5)}Q50 ${f1(my - 4)} 55 ${f1(my - 2.5)}L54 ${f1(my + 7)}Q50 ${f1(cy + 1)} 46 ${f1(my + 7)}Z" fill="${hc}"/><path d="M45 ${f1(my + 0.5)}Q50 ${f1(my + 3)} 55 ${f1(my + 0.5)}" stroke="${lip}" stroke-width="1.6" fill="none" stroke-linecap="round"/>`
      : beard === 'tache' ? `<path d="M43.5 ${f1(my - 2)}Q50 ${f1(my - 5.5)} 56.5 ${f1(my - 2)}Q50 ${f1(my - 2.5)} 43.5 ${f1(my - 2)}Z" fill="${hc}"/>` : '';
    const trim = shirt.toLowerCase() === '#ffffff' || shirt.toLowerCase() === '#f4f7f2' ? '#c3ccd0' : mix(shirt, '#ffffff', 0.45);
    return `${back}<path d="M6 100C8 86 22 79 38 77H62C78 79 92 86 94 100Z" fill="${shirt}"/><path d="M6 100C8 86 22 79 38 77H44C30 80 18 88 16 100Z" fill="#000" opacity=".12"/>
<path d="M41 62H59V80C56 84 44 84 41 80Z" fill="${dark}"/><path d="M38 77L50 88L62 77" fill="none" stroke="${trim}" stroke-width="3" stroke-linejoin="round"/>
<ellipse cx="${f1(L + 0.5)}" cy="${f1(eyeY + 3)}" rx="3.6" ry="5.6" fill="${dark}"/><ellipse cx="${f1(R - 0.5)}" cy="${f1(eyeY + 3)}" rx="3.6" ry="5.6" fill="${dark}"/>
<path d="${head}" fill="${skin}"/><path d="M${f1(R)} 44C${f1(R)} 56 ${f1(50 + jw + 5)} ${f1(cy - 7)} ${f1(50 + jw)} ${f1(cy - 3)}Q50 ${f1(cy + 2)} ${f1(50 - jw * 0.2)} ${f1(cy - 1)}C${f1(56)} ${f1(cy - 6)} ${f1(R - 4)} 58 ${f1(R)} 44Z" fill="#000" opacity=".07"/>
${beardP}${eye(50 - gap)}${eye(50 + gap)}${brows}${nose}${mouthP}${top}${band ? `<path d="M${f1(L - 1)} 33Q50 25 ${f1(R + 1)} 33L${f1(R + 1)} 37Q50 29 ${f1(L - 1)} 37Z" fill="${o.accent || '#ffd23f'}"/>` : ''}`;
  }
  // the same choices as numbers, for the 3D players (keep the order of the r() calls the same as in faceArt)
  const faceTraits = seed => {
    const K = known(seed); if (K) return K;
    const r = rng('f:' + seed), skin = SKIN.indexOf(pick(r, SKIN)), hair = HAIRC.indexOf(pick(r, HAIRC, HAIRW)); r(); r(); r();
    const style = pick(r, STYLES, STYLEW), beard = pick(r, BEARDS, BEARDW); pick(r, [1]); pick(r, [1]); return { skin, hair, style, beard, band: r() < 0.08 };
  };
  const faceSVG = (seed, shirt, w = 64, o) => `<svg viewBox="0 0 100 100" width="${w}" height="${w}" aria-hidden="true">${faceArt(seed, shirt, o)}</svg>`;

  // ---- Golo, the Golazo mascot: a football with a face, green gloves and yellow boots (viewBox 0 0 200 200) ----
  const G = { ink: '#16110d', glove: '#2fbf71', cuff: '#ffd23f', boot: '#ffd23f', sole: '#0f2a1a', blush: '#ff8f8f' };
  const ballBody = (cx = 100, cy = 94, R = 56, id = 'gb') => {
    const pent = (x, y, s, rot) => { let d = ''; for (let i = 0; i < 5; i++) { const a = (rot + i * 72 - 90) * Math.PI / 180; d += (i ? 'L' : 'M') + f1(x + Math.cos(a) * s) + ' ' + f1(y + Math.sin(a) * s); } return `<path d="${d}Z" fill="#23272b"/>`; };
    return `<defs><radialGradient id="${id}s" cx=".38" cy=".3" r=".8"><stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#eef1f3"/><stop offset="1" stop-color="#b9c2c8"/></radialGradient><clipPath id="${id}c"><circle cx="${cx}" cy="${cy}" r="${R}"/></clipPath></defs>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="url(#${id}s)"/>
<g clip-path="url(#${id}c)" opacity=".92">${pent(cx, cy - R + 6, 15, 0)}${pent(cx - R + 4, cy - 12, 14, 18)}${pent(cx + R - 4, cy - 12, 14, -18)}${pent(cx - R * 0.62, cy + R - 6, 13, 36)}${pent(cx + R * 0.62, cy + R - 6, 13, -36)}
<path d="M${cx} ${cy - R + 21}L${cx - 30} ${cy - 22}M${cx} ${cy - R + 21}L${cx + 30} ${cy - 22}M${cx - R + 18} ${cy - 8}L${cx - 30} ${cy - 22}M${cx + R - 18} ${cy - 8}L${cx + 30} ${cy - 22}M${cx - R + 14} ${cy}L${cx - 40} ${cy + 40}M${cx + R - 14} ${cy}L${cx + 40} ${cy + 40}" stroke="#9aa4ab" stroke-width="1.6" fill="none"/></g>
<circle cx="${cx}" cy="${cy}" r="${R}" fill="none" stroke="${G.ink}" stroke-width="4"/>`;
  };
  const eyes = (kind, cx = 100, cy = 94) => {
    const L = cx - 20, R = cx + 20, y = cy - 4;
    const open = (gx = 0, gy = 0, s = 1) => [L, R].map(x => `<ellipse cx="${x}" cy="${y}" rx="${11 * s}" ry="${14 * s}" fill="#fff" stroke="${G.ink}" stroke-width="3"/><circle cx="${x + gx}" cy="${y + 2 + gy}" r="${6.5 * s}" fill="${G.ink}"/><circle cx="${x + gx + 2.5}" cy="${y - 1 + gy}" r="2.2" fill="#fff"/>`).join('');
    if (kind === 'happy') return [L, R].map(x => `<path d="M${x - 10} ${y + 3}Q${x} ${y - 10} ${x + 10} ${y + 3}" stroke="${G.ink}" stroke-width="4.5" fill="none" stroke-linecap="round"/>`).join('');
    if (kind === 'closed') return [L, R].map(x => `<path d="M${x - 10} ${y}Q${x} ${y + 8} ${x + 10} ${y}" stroke="${G.ink}" stroke-width="4" fill="none" stroke-linecap="round"/>`).join('');
    if (kind === 'wink') return `<path d="M${L - 10} ${y + 2}Q${L} ${y - 8} ${L + 10} ${y + 2}" stroke="${G.ink}" stroke-width="4.5" fill="none" stroke-linecap="round"/><ellipse cx="${R}" cy="${y}" rx="11" ry="14" fill="#fff" stroke="${G.ink}" stroke-width="3"/><circle cx="${R + 1}" cy="${y + 2}" r="6.5" fill="${G.ink}"/><circle cx="${R + 3.5}" cy="${y - 1}" r="2.2" fill="#fff"/>`;
    if (kind === 'heart') return [L, R].map(x => `<path d="M${x} ${y + 9}C${x - 14} ${y} ${x - 10} ${y - 12} ${x} ${y - 5}C${x + 10} ${y - 12} ${x + 14} ${y} ${x} ${y + 9}Z" fill="#ff4d6d" stroke="${G.ink}" stroke-width="2.5"/>`).join('');
    if (kind === 'sad') return open(0, 3) + `<path d="M${R + 7} ${y + 12}q4 9 0 13q-4-4 0-13z" fill="#6fc3ff" stroke="${G.ink}" stroke-width="1.6"/>`;
    if (kind === 'up') return open(2, -5);
    if (kind === 'wide') return open(0, 0, 1.12);
    if (kind === 'side') return open(4, 1);
    return open();
  };
  const browsG = (kind, cx = 100, cy = 94) => {
    const L = cx - 20, R = cx + 20, y = cy - 24;
    const p = { mad: [`M${L - 11} ${y - 3}L${L + 9} ${y + 4}`, `M${R + 11} ${y - 3}L${R - 9} ${y + 4}`], sad: [`M${L - 10} ${y + 4}L${L + 9} ${y - 3}`, `M${R + 10} ${y + 4}L${R - 9} ${y - 3}`], up: [`M${L - 10} ${y - 2}Q${L} ${y - 10} ${L + 10} ${y - 3}`, `M${R - 10} ${y - 3}Q${R} ${y - 10} ${R + 10} ${y - 2}`] }[kind] || [`M${L - 10} ${y}Q${L} ${y - 6} ${L + 10} ${y}`, `M${R - 10} ${y}Q${R} ${y - 6} ${R + 10} ${y}`];
    return p.map(d => `<path d="${d}" stroke="${G.ink}" stroke-width="5" fill="none" stroke-linecap="round"/>`).join('');
  };
  const mouthG = (kind, cx = 100, cy = 94) => {
    const y = cy + 22;
    if (kind === 'shout') return `<path d="M${cx - 17} ${y - 6}Q${cx} ${y - 9} ${cx + 17} ${y - 6}Q${cx + 14} ${y + 20} ${cx} ${y + 21}Q${cx - 14} ${y + 20} ${cx - 17} ${y - 6}Z" fill="#7a1c22" stroke="${G.ink}" stroke-width="3.5"/><path d="M${cx - 9} ${y + 14}Q${cx} ${y + 8} ${cx + 9} ${y + 14}Q${cx} ${y + 19} ${cx - 9} ${y + 14}Z" fill="#ff6f7d"/>`;
    if (kind === 'grin') return `<path d="M${cx - 18} ${y - 4}Q${cx} ${y + 18} ${cx + 18} ${y - 4}Z" fill="#7a1c22" stroke="${G.ink}" stroke-width="3.5" stroke-linejoin="round"/><path d="M${cx - 14} ${y - 2}H${cx + 14}L${cx + 11} ${y + 3}H${cx - 11}Z" fill="#fff"/>`;
    if (kind === 'frown') return `<path d="M${cx - 13} ${y + 7}Q${cx} ${y - 5} ${cx + 13} ${y + 7}" stroke="${G.ink}" stroke-width="4.5" fill="none" stroke-linecap="round"/>`;
    if (kind === 'o') return `<ellipse cx="${cx}" cy="${y + 4}" rx="7" ry="9" fill="#7a1c22" stroke="${G.ink}" stroke-width="3.5"/>`;
    if (kind === 'smirk') return `<path d="M${cx - 12} ${y + 2}Q${cx + 2} ${y + 10} ${cx + 15} ${y - 4}" stroke="${G.ink}" stroke-width="4.5" fill="none" stroke-linecap="round"/>`;
    if (kind === 'flat') return `<path d="M${cx - 9} ${y + 3}H${cx + 9}" stroke="${G.ink}" stroke-width="4.5" stroke-linecap="round"/>`;
    return `<path d="M${cx - 14} ${y}Q${cx} ${y + 13} ${cx + 14} ${y}" stroke="${G.ink}" stroke-width="4.5" fill="none" stroke-linecap="round"/>`;
  };
  const cheeks = (cx = 100, cy = 94) => `<ellipse cx="${cx - 34}" cy="${cy + 14}" rx="7" ry="4.5" fill="${G.blush}" opacity=".55"/><ellipse cx="${cx + 34}" cy="${cy + 14}" rx="7" ry="4.5" fill="${G.blush}" opacity=".55"/>`;
  const glove = (x, y, rot = 0, thumb = false) => `<g transform="translate(${x} ${y}) rotate(${rot})">${thumb
    ? `<path d="M-12 -4C-12 -12 -6 -14 2 -14H8C13 -14 14 -6 12 0C10 6 6 8 0 8C-8 8 -12 4 -12 -4Z" fill="${G.glove}" stroke="${G.ink}" stroke-width="3.5" stroke-linejoin="round"/><path d="M-4 -13C-6 -26 6 -30 6 -16" fill="${G.glove}" stroke="${G.ink}" stroke-width="3.5" stroke-linejoin="round"/><path d="M1 -6H11M1 1H10" stroke="${G.ink}" stroke-width="2" stroke-linecap="round" opacity=".45"/>`
    : `<path d="M-12 4C-14 -8 -10 -17 -1 -18C8 -19 13 -12 13 -2C13 6 8 10 0 10C-6 10 -11 8 -12 4Z" fill="${G.glove}" stroke="${G.ink}" stroke-width="3.5" stroke-linejoin="round"/><path d="M-11 -3C-20 -5 -21 -14 -13 -15" fill="${G.glove}" stroke="${G.ink}" stroke-width="3.5" stroke-linejoin="round"/><path d="M-3 -16V-9M3 -17V-10M8 -14V-8" stroke="${G.ink}" stroke-width="2" stroke-linecap="round" opacity=".45"/>`}<rect x="-10" y="7" width="20" height="8" rx="3" fill="${G.cuff}" stroke="${G.ink}" stroke-width="3"/></g>`;
  const arm = (x1, y1, x2, y2, bend = 10) => { const mx = (x1 + x2) / 2 + bend, my = (y1 + y2) / 2 - Math.abs(bend) * 0.3; return `<path d="M${x1} ${y1}Q${f1(mx)} ${f1(my)} ${x2} ${y2}" stroke="${G.ink}" stroke-width="11" fill="none" stroke-linecap="round"/><path d="M${x1} ${y1}Q${f1(mx)} ${f1(my)} ${x2} ${y2}" stroke="#f3f5f6" stroke-width="5.5" fill="none" stroke-linecap="round"/>`; };
  const legsG = (kind, cx = 100, cy = 94) => {
    const y0 = cy + 50, boot = (x, y, flip = 1, rot = 0) => `<g transform="translate(${x} ${y}) rotate(${rot}) scale(${flip} 1)"><path d="M-9 -6H6C14 -6 20 -1 20 4V7H-11V-2Z" fill="${G.boot}" stroke="${G.ink}" stroke-width="3.5" stroke-linejoin="round"/><path d="M-11 7H20" stroke="${G.sole}" stroke-width="4" stroke-linecap="round"/><path d="M-3 -2L4 -2" stroke="${G.ink}" stroke-width="2" opacity=".5"/></g>`;
    const leg = (x1, y1, x2, y2) => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="${G.ink}" stroke-width="9" stroke-linecap="round"/><path d="M${x1} ${y1}L${x2} ${y2}" stroke="#f3f5f6" stroke-width="4" stroke-linecap="round"/>`;
    if (kind === 'jump') return leg(cx - 16, y0 - 4, cx - 26, y0 + 18) + leg(cx + 16, y0 - 4, cx + 28, y0 + 14) + boot(cx - 28, y0 + 22, -1, 20) + boot(cx + 30, y0 + 18, 1, -18);
    if (kind === 'kick') return leg(cx - 14, y0 - 4, cx - 18, y0 + 26) + leg(cx + 16, y0 - 6, cx + 44, y0 + 2) + boot(cx - 20, y0 + 30, -1) + boot(cx + 50, y0 + 4, 1, -30);
    if (kind === 'sit') return leg(cx - 18, y0 - 6, cx - 40, y0 + 6) + leg(cx + 18, y0 - 6, cx + 40, y0 + 6) + boot(cx - 46, y0 + 10, -1, -10) + boot(cx + 46, y0 + 10, 1, 10);
    return leg(cx - 15, y0 - 4, cx - 18, y0 + 26) + leg(cx + 15, y0 - 4, cx + 18, y0 + 26) + boot(cx - 20, y0 + 30, -1) + boot(cx + 20, y0 + 30, 1);
  };
  const cup = (x, y, s = 1) => `<g transform="translate(${x} ${y}) scale(${s})"><path d="M-16 -22H16V-8C16 4 8 10 0 10S-16 4 -16 -8Z" fill="#ffd23f" stroke="${G.ink}" stroke-width="3.5"/><path d="M-16 -18C-28 -18 -28 -2 -14 -2M16 -18C28 -18 28 -2 14 -2" stroke="${G.ink}" stroke-width="3.5" fill="none"/><path d="M-4 10H4V18H-4Z" fill="#ffd23f" stroke="${G.ink}" stroke-width="3"/><rect x="-12" y="18" width="24" height="8" rx="2" fill="#7a4f0a" stroke="${G.ink}" stroke-width="3"/><path d="M-8 -16V-6" stroke="#fff" stroke-width="3" opacity=".6" stroke-linecap="round"/></g>`;
  // pose = [eyes, brows, mouth, legs, arms markup builder, extras]
  const POSES = {
    wave: ['normal', 'normal', 'smile', 'stand', () => arm(48, 104, 34, 150, -8) + glove(32, 156, 180) + arm(152, 98, 176, 52, 14) + glove(178, 46, 20)],
    golazo: ['happy', 'up', 'shout', 'jump', () => arm(52, 92, 22, 40, -12) + glove(20, 34, -20) + arm(148, 92, 178, 40, 12) + glove(180, 34, 20)],
    save: ['wide', 'mad', 'o', 'jump', () => arm(54, 86, 30, 30, -6) + glove(28, 24, -25) + arm(146, 86, 170, 30, 6) + glove(172, 24, 25)],
    sad: ['sad', 'sad', 'frown', 'stand', () => arm(50, 112, 46, 156, -4) + glove(46, 162, 180) + arm(150, 112, 154, 156, 4) + glove(154, 162, 180)],
    thumbs: ['wink', 'normal', 'grin', 'stand', () => arm(48, 108, 36, 150, -6) + glove(34, 156, 180) + arm(152, 104, 178, 86, 8) + glove(182, 76, 10, true)],
    gg: ['happy', 'normal', 'smile', 'stand', () => arm(50, 110, 80, 152, 12) + glove(86, 152, 200) + arm(150, 110, 120, 152, -12) + glove(114, 152, 160)],
    think: ['up', 'up', 'flat', 'stand', () => arm(50, 112, 40, 154, -4) + glove(40, 160, 180) + arm(150, 108, 126, 132, -14) + glove(122, 132, -30)],
    sleep: ['closed', 'normal', 'o', 'sit', () => arm(52, 112, 40, 140, -4) + glove(38, 146, 200) + arm(148, 112, 160, 140, 4) + glove(162, 146, 160)],
    trophy: ['happy', 'up', 'grin', 'jump', () => arm(58, 80, 80, 40, 8) + arm(142, 80, 120, 40, -8) + cup(100, 30, 1.05) + glove(78, 36, -30) + glove(122, 36, 30)],
    nooo: ['wide', 'sad', 'shout', 'stand', () => arm(52, 90, 54, 46, -20) + glove(58, 44, 30) + arm(148, 90, 146, 46, 20) + glove(142, 44, -30)],
    laugh: ['happy', 'up', 'grin', 'stand', () => arm(50, 110, 64, 140, 14) + glove(70, 140, 240) + arm(150, 110, 136, 140, -14) + glove(130, 140, 120)],
    love: ['heart', 'up', 'smile', 'stand', () => arm(50, 108, 70, 136, 12) + glove(74, 134, 240) + arm(150, 108, 130, 136, -12) + glove(126, 134, 120)],
    fire: ['wide', 'mad', 'grin', 'kick', () => arm(52, 100, 24, 78, -8) + glove(18, 74, -60) + arm(148, 96, 172, 66, 8) + glove(176, 60, 30)],
    rematch: ['side', 'mad', 'smirk', 'stand', () => arm(48, 108, 36, 150, -6) + glove(34, 156, 180) + arm(152, 100, 188, 92, 6) + glove(190, 92, 80)],
  };
  const extras = {
    golazo: () => [[30, 70, '#ffd23f'], [170, 64, '#2fbf71'], [44, 24, '#ff6b5f'], [160, 18, '#4c8fe8'], [100, 8, '#ffd23f']].map(([x, y, c], i) => `<rect x="${x}" y="${y}" width="8" height="12" rx="2" fill="${c}" transform="rotate(${i * 37} ${x} ${y})"/>`).join(''),
    sleep: () => `<text x="148" y="48" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-size="28" fill="${G.ink}">Z</text><text x="168" y="26" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-size="20" fill="${G.ink}">z</text>`,
    think: () => `<text x="150" y="50" font-family="'Barlow Condensed',sans-serif" font-weight="800" font-size="40" fill="${G.ink}">?</text>`,
    love: () => `<path d="M162 40C152 33 154 22 162 27C170 22 172 33 162 40Z" fill="#ff4d6d" stroke="${G.ink}" stroke-width="2.5"/>`,
    fire: () => `<path d="M100 30C80 40 84 16 92 6C94 18 104 16 100 2C124 16 124 36 112 44C118 30 108 26 100 30Z" fill="#ff8a1f" stroke="${G.ink}" stroke-width="3" transform="translate(-58 22) scale(.9)"/><path d="M100 30C80 40 84 16 92 6C94 18 104 16 100 2C124 16 124 36 112 44C118 30 108 26 100 30Z" fill="#ff8a1f" stroke="${G.ink}" stroke-width="3" transform="translate(62 18) scale(.8)"/>`,
    save: () => `<path d="M22 12l6 6M180 12l-6 6M100 0v8" stroke="${G.ink}" stroke-width="3" stroke-linecap="round"/>`,
    laugh: () => `<path d="M64 82q-6 8 0 12q4-6 0-12zM136 82q6 8 0 12q-4-6 0-12z" fill="#6fc3ff" stroke="${G.ink}" stroke-width="1.6"/>`,
  };
  function mascotArt(pose = 'wave', o = {}) {
    const P = POSES[pose] || POSES.wave, id = 'g' + Math.random().toString(36).slice(2, 7);
    const tilt = { save: -14, fire: 8, nooo: 0, golazo: 0 }[pose] || 0;
    return `<g transform="rotate(${tilt} 100 110)">${legsG(P[3])}${ballBody(100, 94, 56, id)}${cheeks()}${eyes(P[0])}${browsG(P[1])}${mouthG(P[2])}${P[4]()}</g>${(extras[pose] || (() => ''))()}`;
  }
  const mascotSVG = (pose, w = 120, o) => `<svg viewBox="0 0 200 200" width="${w}" height="${w}" aria-hidden="true" class="golo">${mascotArt(pose, o)}</svg>`;
  // ---- stickers: Golo + a word, with a white sticker edge (512 × 512, for Telegram and in the game) ----
  const STICKERS = [
    { id: 'golazo', pose: 'golazo', text: 'GOLAZO!', emoji: '⚽' }, { id: 'save', pose: 'save', text: 'WHAT A SAVE!', emoji: '🧤' },
    { id: 'gg', pose: 'gg', text: 'GG', emoji: '🤝' }, { id: 'nooo', pose: 'nooo', text: 'NOOO!', emoji: '😱' },
    { id: 'rematch', pose: 'rematch', text: 'REMATCH?', emoji: '😤' }, { id: 'nice', pose: 'thumbs', text: 'NICE ONE', emoji: '👍' },
    { id: 'fire', pose: 'fire', text: 'ON FIRE', emoji: '🔥' }, { id: 'champs', pose: 'trophy', text: 'CHAMPIONS!', emoji: '🏆' },
    { id: 'close', pose: 'sad', text: 'SO CLOSE…', emoji: '😢' }, { id: 'haha', pose: 'laugh', text: 'HAHA', emoji: '😂' },
    { id: 'love', pose: 'love', text: '', emoji: '❤️' }, { id: 'hmm', pose: 'think', text: 'HMM…', emoji: '🤔' },
    { id: 'sleep', pose: 'sleep', text: '', emoji: '😴' }, { id: 'hello', pose: 'wave', text: 'HELLO!', emoji: '👋' },
  ];
  function stickerSVG(id) {
    const st = STICKERS.find(x => x.id === id) || STICKERS[0], txt = st.text, fs = txt.length > 9 ? 62 : txt.length > 6 ? 74 : 86;
    const bw = Math.min(470, txt.length * fs * 0.52 + 70);
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512" width="512" height="512">
<defs><filter id="edge" x="-10%" y="-10%" width="120%" height="120%"><feMorphology in="SourceAlpha" operator="dilate" radius="11" result="d"/><feFlood flood-color="#ffffff"/><feComposite in2="d" operator="in" result="w"/><feGaussianBlur in="d" stdDeviation="6" result="b"/><feOffset in="b" dy="5" result="o"/><feFlood flood-color="#000" flood-opacity=".28"/><feComposite in2="o" operator="in" result="sh"/><feMerge><feMergeNode in="sh"/><feMergeNode in="w"/><feMergeNode in="SourceGraphic"/></feMerge></filter></defs>
<g filter="url(#edge)"><g transform="translate(${txt ? 66 : 46} ${txt ? 6 : 36}) scale(${txt ? 1.9 : 2.1})">${mascotArt(st.pose)}</g>
${txt ? `<g transform="rotate(-5 256 440)"><rect x="${256 - bw / 2}" y="${400 - fs * 0.1}" width="${bw}" height="${fs * 1.12}" rx="18" fill="#ffd23f" stroke="#16110d" stroke-width="7"/><text x="256" y="${400 + fs * 0.86}" text-anchor="middle" font-family="Anton, 'Archivo Black', Impact, sans-serif" font-size="${fs}" fill="#16110d" letter-spacing="1">${txt}</text></g>` : ''}</g></svg>`;
  }
  // ---- flags (viewBox 0 0 30 20) and the main shirt colour of every country ----
  const star = (cx, cy, r, fill, stroke = '') => { let d = ''; for (let i = 0; i < 10; i++) { const a = (i * 36 - 90) * Math.PI / 180, rr = i % 2 ? r * 0.42 : r; d += (i ? 'L' : 'M') + (cx + rr * Math.cos(a)).toFixed(2) + ' ' + (cy + rr * Math.sin(a)).toFixed(2); } return `<path d="${d}z" fill="${fill}" ${stroke}/>`; };
  function crescent(cx, cy, R, r, d, fill) {
    const x = (R * R - r * r + d * d) / (2 * d), y = Math.sqrt(Math.max(0, R * R - x * x)), big = x > d ? 1 : 0;
    return `<path d="M${(cx + x).toFixed(2)} ${(cy - y).toFixed(2)}A${R} ${R} 0 1 0 ${(cx + x).toFixed(2)} ${(cy + y).toFixed(2)}A${r} ${r} 0 ${big} 1 ${(cx + x).toFixed(2)} ${(cy - y).toFixed(2)}z" fill="${fill}"/>`;
  }
  const h3 = (a, b, c) => `<rect width="30" height="20" fill="${c}"/><rect width="30" height="13.34" fill="${b}"/><rect width="30" height="6.67" fill="${a}"/>`;
  const v3 = (a, b, c) => `<rect width="30" height="20" fill="${c}"/><rect width="20" height="20" fill="${b}"/><rect width="10" height="20" fill="${a}"/>`;
  const nordic = (bg, cr, inner) => `<rect width="30" height="20" fill="${bg}"/><rect x="8" width="6" height="20" fill="${cr}"/><rect y="7" width="30" height="6" fill="${cr}"/>${inner ? `<rect x="9.5" width="3" height="20" fill="${inner}"/><rect y="8.5" width="30" height="3" fill="${inner}"/>` : ''}`;
  const FLAGS = {
    IRL: v3('#169b62', '#fff', '#ff883e'), ROU: v3('#002b7f', '#fcd116', '#ce1126'), GUI: v3('#ce1126', '#fcd116', '#009460'), MLI: v3('#14b53a', '#fcd116', '#ce1126'), PER: v3('#d91023', '#fff', '#d91023'),
    RUS: h3('#fff', '#0039a6', '#d52b1e'), GAB: h3('#009e60', '#fcd116', '#3a75c4'), PAR: h3('#d52b1e', '#fff', '#0038a8'), SVK: h3('#fff', '#0b4ea2', '#ee1c25'), ECU: h3('#ffdd00', '#034ea2', '#ed1c24'), IRN: h3('#239f40', '#fff', '#da0000'),
    FIN: `<rect width="30" height="20" fill="#fff"/><path d="M8 0h5v20H8zM0 7.500h30v5H0z" fill="#003580"/>`, ISL: `<rect width="30" height="20" fill="#02529c"/><path d="M8 0h5v20H8zM0 7.500h30v5H0z" fill="#fff"/><path d="M9.300 0h2.400v20H9.300zM0 8.800h30v2.400H0z" fill="#dc1e35"/>`,
    CZE: `<rect width="30" height="10" fill="#fff"/><rect y="10" width="30" height="10" fill="#d7141a"/><path d="M0 0l15 10L0 20z" fill="#11457e"/>`, CHI: `<rect width="30" height="10" fill="#fff"/><rect y="10" width="30" height="10" fill="#d52b1e"/><rect width="10" height="10" fill="#0039a6"/><circle cx="5" cy="5" r="2" fill="#fff"/>`,
    GRE: `<rect width="30" height="20" fill="#0d5eaf"/><path d="M0 3.300h30M0 7.700h30M0 12.200h30M0 16.600h30" stroke="#fff" stroke-width="2.200"/>`,
    ARG: `${h3('#74acdf', '#fff', '#74acdf')}<circle cx="15" cy="10" r="2.3" fill="#f6b40e"/>`,
    BRA: `<rect width="30" height="20" fill="#009c3b"/><path d="M15 2.5 27 10 15 17.5 3 10z" fill="#ffdf00"/><circle cx="15" cy="10" r="4.3" fill="#002776"/><path d="M11 9.2q4-1.4 8 .8" stroke="#fff" stroke-width=".7" fill="none"/>`,
    FRA: v3('#002395', '#fff', '#ed2939'), ITA: v3('#009246', '#fff', '#ce2b37'), BEL: v3('#111', '#fdda24', '#ef3340'),
    CIV: v3('#f77f00', '#fff', '#009e60'), NGA: v3('#008751', '#fff', '#008751'), MEX: `${v3('#006847', '#fff', '#ce1126')}<circle cx="15" cy="10" r="2.3" fill="#8c6239"/>`,
    CMR: `${v3('#007a5e', '#ce1126', '#fcd116')}${star(15, 10, 3, '#fcd116')}`,
    SEN: `${v3('#00853f', '#fdef42', '#e31b23')}${star(15, 10, 3, '#00853f')}`,
    GER: h3('#111', '#dd0000', '#ffce00'), NED: h3('#ae1c28', '#fff', '#21468b'), HUN: h3('#ce2939', '#fff', '#477050'),
    AUT: h3('#ed2939', '#fff', '#ed2939'), SRB: h3('#c6363c', '#0c4076', '#fff'), EGY: `${h3('#ce1126', '#fff', '#111')}<rect x="13.6" y="7.8" width="2.8" height="4.4" rx="1" fill="#c09300"/>`,
    GHA: `${h3('#ce1126', '#fcd116', '#006b3f')}${star(15, 10, 3, '#111')}`,
    SVN: `${h3('#fff', '#005da4', '#ed1c24')}<path d="M6 3.5h5v4a2.5 2.5 0 0 1-5 0z" fill="#005da4" stroke="#ed1c24" stroke-width=".5"/>`,
    CRO: `${h3('#ff0000', '#fff', '#171796')}<rect x="12" y="5" width="6" height="7" fill="#fff" stroke="#171796" stroke-width=".4"/>${[0, 1, 2, 3].map(r => [0, 1, 2, 3].map(c => (r + c) % 2 ? '' : `<rect x="${12 + c * 1.5}" y="${5 + r * 1.75}" width="1.5" height="1.75" fill="#ff0000"/>`).join('')).join('')}`,
    ESP: `<rect width="30" height="20" fill="#aa151b"/><rect y="5" width="30" height="10" fill="#f1bf00"/>`,
    POR: `<rect width="30" height="20" fill="#da291c"/><rect width="12" height="20" fill="#046a38"/><circle cx="12" cy="10" r="3.8" fill="#ffe900"/><circle cx="12" cy="10" r="2.2" fill="#da291c"/>`,
    POL: `<rect width="30" height="20" fill="#dc143c"/><rect width="30" height="10" fill="#fff"/>`,
    UKR: `<rect width="30" height="20" fill="#ffd500"/><rect width="30" height="10" fill="#0057b7"/>`,
    ENG: `<rect width="30" height="20" fill="#fff"/><rect x="13" width="4" height="20" fill="#ce1124"/><rect y="8" width="30" height="4" fill="#ce1124"/>`,
    GEO: `<rect width="30" height="20" fill="#fff"/><rect x="13" width="4" height="20" fill="#ff0000"/><rect y="8" width="30" height="4" fill="#ff0000"/>${[[6.5, 4], [23.5, 4], [6.5, 16], [23.5, 16]].map(([x, y]) => `<path d="M${x - .6} ${y - 2}h1.2v4h-1.2zM${x - 2} ${y - .6}h4v1.2h-4z" fill="#ff0000"/>`).join('')}`,
    SUI: `<rect width="30" height="20" fill="#da291c"/><rect x="13" y="4" width="4" height="12" fill="#fff"/><rect x="9" y="8" width="12" height="4" fill="#fff"/>`,
    SWE: nordic('#006aa7', '#fecc00'), DEN: nordic('#c8102e', '#fff'), NOR: nordic('#ba0c2f', '#fff', '#00205b'),
    SCO: `<rect width="30" height="20" fill="#005eb8"/><path d="M0 0 30 20M30 0 0 20" stroke="#fff" stroke-width="3.4"/>`,
    JPN: `<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="5.5" fill="#bc002d"/>`,
    KOR: `<rect width="30" height="20" fill="#fff"/><circle cx="15" cy="10" r="4.6" fill="#cd2e3a"/><path d="M10.4 10a4.6 4.6 0 0 0 9.2 0 2.3 2.3 0 0 0-4.6 0 2.3 2.3 0 0 1-4.6 0" fill="#0047a0"/><g stroke="#111" stroke-width="1"><path d="M4 4.5l3-2M4.8 5.8l3-2M26 4.5l-3-2M25.2 5.8l-3-2M4 15.5l3 2M4.8 14.2l3 2M26 15.5l-3 2M25.2 14.2l-3 2"/></g>`,
    TUR: `<rect width="30" height="20" fill="#e30a17"/>${crescent(11.5, 10, 5, 4, 1.3, '#fff')}${star(18, 10, 2.2, '#fff')}`,
    ALG: `<rect width="15" height="20" fill="#006233"/><rect x="15" width="15" height="20" fill="#fff"/>${crescent(15.5, 10, 4.4, 3.6, 1.1, '#d21034')}${star(17.4, 10, 1.8, '#d21034')}`,
    MAR: `<rect width="30" height="20" fill="#c1272d"/>${star(15, 10.3, 4.6, 'none', 'stroke="#006233" stroke-width="1.1"')}`,
    COL: `<rect width="30" height="20" fill="#ce1126"/><rect width="30" height="15" fill="#003893"/><rect width="30" height="10" fill="#fcd116"/>`,
    URU: `<rect width="30" height="20" fill="#fff"/>${[1, 3, 5, 7].map(i => `<rect y="${(i * 20 / 9).toFixed(2)}" width="30" height="${(20 / 9).toFixed(2)}" fill="#0038a8"/>`).join('')}<rect width="11" height="11.1" fill="#fff"/><circle cx="5.5" cy="5.5" r="2.6" fill="#fcd116"/>`,
    USA: `<rect width="30" height="20" fill="#fff"/>${[0, 2, 4, 6, 8, 10, 12].map(i => `<rect y="${(i * 20 / 13).toFixed(2)}" width="30" height="${(20 / 13).toFixed(2)}" fill="#b22234"/>`).join('')}<rect width="12" height="10.8" fill="#3c3b6e"/>${[0, 1, 2].map(r => [0, 1, 2, 3].map(c => `<circle cx="${1.8 + c * 2.8}" cy="${2 + r * 3.3}" r=".6" fill="#fff"/>`).join('')).join('')}`,
    UZB: `<rect width="30" height="20" fill="#1eb53a"/><rect width="30" height="13.6" fill="#ce1126"/><rect width="30" height="13" fill="#fff"/><rect width="30" height="7" fill="#ce1126"/><rect width="30" height="6.4" fill="#0099b5"/>${crescent(4.6, 3.3, 2.3, 1.9, .9, '#fff')}${[[8.5, 1.6], [10.5, 1.6], [8.5, 3.4], [10.5, 3.4], [12.5, 3.4]].map(([x, y]) => `<circle cx="${x}" cy="${y}" r=".45" fill="#fff"/>`).join('')}`,
  };
  FLAGS.WAL = `<rect width="30" height="20" fill="#00b140"/><rect width="30" height="10" fill="#fff"/><path d="M9 13c2-5 6-6 9-5l3-2-1 3 3 1-3 1c0 3-3 5-7 5l2 2h-4l-1-2c-1 0-2-1-1-3z" fill="#d30731"/>`;
  FLAGS.BUL = h3('#fff', '#00966e', '#d62612');
  const SHIRT = { ARG: '#74acdf', BRA: '#ffdf00', FRA: '#1d3a8a', ITA: '#1f5fbf', BEL: '#e30613', CIV: '#f77f00', NGA: '#008751', MEX: '#006847', CMR: '#007a5e', SEN: '#f4f7f2',
    GER: '#f4f7f2', NED: '#f36c21', HUN: '#ce2939', AUT: '#ed2939', SRB: '#c6363c', EGY: '#ce1126', GHA: '#f4f7f2', SVN: '#f4f7f2', CRO: '#e4002b', ESP: '#c60b1e', POR: '#c8102e',
    POL: '#f4f7f2', UKR: '#ffd500', ENG: '#f4f7f2', GEO: '#f4f7f2', SUI: '#da291c', SWE: '#fecc00', DEN: '#c8102e', NOR: '#ba0c2f', SCO: '#1b2a5b', JPN: '#1c2f8a', KOR: '#e4002b',
    TUR: '#e30a17', ALG: '#f4f7f2', MAR: '#c1272d', COL: '#fcd116', URU: '#5cbfeb', USA: '#f4f7f2', UZB: '#0099b5' };
  FLAGS.ARM = h3('#d90012', '#0033a0', '#f2a800');
  FLAGS.CAN = `<rect width="30" height="20" fill="#fff"/><rect width="7.5" height="20" fill="#d52b1e"/><rect x="22.5" width="7.5" height="20" fill="#d52b1e"/><path d="M15 4l1.2 2.4 1.8-.8-.6 3.4 2-1.6.6 1.4 2-.4-1 2.2.8.6L18 13l.4 1.6-3-.4V17h-.8v-2.8l-3 .4.4-1.6-3.8-1.8.8-.6-1-2.2 2 .4.6-1.4 2 1.6-.6-3.4 1.8.8z" fill="#d52b1e"/>`;
  FLAGS.CHI = `<rect width="30" height="20" fill="#d52b1e"/><rect width="30" height="10" fill="#fff"/><rect width="10" height="10" fill="#0039a6"/>${star(5, 5, 3, '#fff')}`;
  FLAGS.CRC = `<rect width="30" height="20" fill="#002b7f"/><rect y="3.33" width="30" height="13.34" fill="#fff"/><rect y="6.67" width="30" height="6.67" fill="#ce1126"/>`;
  FLAGS.CZE = `<rect width="30" height="20" fill="#d7141a"/><rect width="30" height="10" fill="#fff"/><path d="M0 0 15 10 0 20z" fill="#11457e"/>`;
  FLAGS.ECU = `<rect width="30" height="20" fill="#ce1126"/><rect width="30" height="15" fill="#034ea2"/><rect width="30" height="10" fill="#ffdd00"/><circle cx="15" cy="10" r="2.6" fill="#7a5c2e"/>`;
  FLAGS.IRL = v3('#169b62', '#fff', '#ff883e');
  FLAGS.IRN = `${h3('#239f40', '#fff', '#da0000')}<circle cx="15" cy="10" r="2.2" fill="none" stroke="#da0000" stroke-width="1"/>`;
  FLAGS.LBR = `<rect width="30" height="20" fill="#fff"/>${[0, 2, 4, 6, 8, 10].map(i => `<rect y="${(i * 20 / 11).toFixed(2)}" width="30" height="${(20 / 11).toFixed(2)}" fill="#bf0a30"/>`).join('')}<rect width="10" height="9.1" fill="#002868"/>${star(5, 4.6, 2.8, '#fff')}`;
  FLAGS.NIR = `<rect width="30" height="20" fill="#fff"/><rect x="13" width="4" height="20" fill="#cc0000"/><rect y="8" width="30" height="4" fill="#cc0000"/><circle cx="15" cy="10" r="3" fill="#fff" stroke="#cc0000" stroke-width="1"/>`;
  FLAGS.ROU = v3('#002b7f', '#fcd116', '#ce1126');
  FLAGS.SVK = `${h3('#fff', '#0b4ea2', '#ee1c25')}<path d="M7 5h6v6a3 3 0 0 1-6 0z" fill="#ee1c25" stroke="#fff" stroke-width=".6"/><path d="M10 6.5v5M8.5 8h3M8 9.5h4" stroke="#fff" stroke-width=".7"/>`;
  FLAGS.URS = `<rect width="30" height="20" fill="#cc0000"/>${star(5, 4, 1.4, '#ffd700')}<path d="M3.5 7.5q2.5 3 5 0M6 6l1.5 3" stroke="#ffd700" stroke-width=".8" fill="none"/>`;
  Object.assign(SHIRT, { ARM: '#d90012', CAN: '#d52b1e', CHI: '#d52b1e', CRC: '#ce1126', CZE: '#d7141a', ECU: '#ffdd00', IRL: '#169b62', IRN: '#f4f7f2', LBR: '#bf0a30', NIR: '#1f6b3e', ROU: '#fcd116', SVK: '#0b4ea2', URS: '#cc0000', WAL: '#d30731', BUL: '#f4f7f2' });
  window.GolazoArt = { FLAGS, SHIRT, star, faceArt, faceSVG, faceTraits, mascotArt, mascotSVG, POSES: Object.keys(POSES), hashOf, STICKERS, stickerSVG };
})();
