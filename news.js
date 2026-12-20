// Football news from Google News RSS: real headlines from real outlets (BBC, Sky, ESPN, Sport-Express…), never written by us.
// Three feeds: top football news, transfer news, and news about the club a player follows (with its transfers).
// Russian and Uzbek players get the Russian edition (there is no Uzbek one); a club with too little Russian news falls back to English.
// Each feed is fetched at most every 20 minutes and shared by every player who asks for it.
module.exports = function ({ app, auth, db, profile }) {
  const TTL = 20 * 60e3, MAX = 30;
  const ED = {
    en: { hl: 'en-GB', gl: 'GB', ceid: 'GB:en', top: 'football (Premier League OR "Champions League" OR LaLiga OR "Serie A" OR Bundesliga) when:1d', tr: 'football transfer (signs OR agreement OR bid OR deal) when:3d', club: n => `"${n}" football when:4d`, ctr: n => `"${n}" transfer when:10d` },
    ru: { hl: 'ru', gl: 'RU', ceid: 'RU:ru', top: 'футбол (АПЛ OR "Лига чемпионов" OR Ла Лига OR "Серия А" OR Бундеслига) when:1d', tr: 'футбол трансфер when:3d', club: n => `"${n}" футбол when:4d`, ctr: n => `"${n}" трансфер when:10d` },
  };
  // no betting sites or odds articles
  const BET = /ставк|букмекер|bookmaker|legalbet|stavki|prognoz|metaratings|betting|odds|bet365|1xbet|parimatch|winline|fonbet|liga ?stavok|vietnam\.vn/i;
  const BET_T = /прогноз|коэффициент|кэф|ставк|букмекер|\bodds\b|betting|prediction|tips|\bbet\b|предсказ/i;
  const cache = new Map(), flying = new Map();
  const ent = s => String(s || '').replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n)).replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').trim();
  const tag = (x, t) => { const m = x.match(new RegExp(`<${t}[^>]*>([\\s\\S]*?)</${t}>`)); return m ? ent(m[1]) : ''; };
  function parse(xml) {
    const out = [], seen = new Set();
    for (const m of xml.matchAll(/<item>([\s\S]*?)<\/item>/g)) {
      const x = m[1], src = tag(x, 'source'); let title = tag(x, 'title');
      if (src && title.endsWith(' - ' + src)) title = title.slice(0, -(src.length + 3)).trim();
      const link = tag(x, 'link'), at = Date.parse(tag(x, 'pubDate')) || null;
      const key = title.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').slice(0, 70);
      if (!title || !/^https:\/\//.test(link) || seen.has(key) || BET.test(src) || BET_T.test(title)) continue;
      seen.add(key); out.push({ t: title.slice(0, 200), s: src.slice(0, 60), u: link, at });
    }
    return out.sort((a, b) => (b.at || 0) - (a.at || 0)).slice(0, MAX);
  }
  async function feed(ed, q) {
    const key = ed + '|' + q, c = cache.get(key);
    if (c && Date.now() - c.at < TTL) return c.items;
    if (flying.has(key)) return flying.get(key);
    const E = ED[ed], url = `https://news.google.com/rss/search?q=${encodeURIComponent(q)}&hl=${E.hl}&gl=${E.gl}&ceid=${E.ceid}`;
    const p = (async () => {
      try {
        const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (compatible; GolazoDaily/1.0)' }, signal: AbortSignal.timeout(9000) });
        if (!r.ok) throw new Error('HTTP ' + r.status);
        const items = parse(await r.text());
        cache.set(key, { at: Date.now(), items });
        if (cache.size > 400) for (const [k, v] of cache) if (Date.now() - v.at > TTL) cache.delete(k);
        return items;
      } catch (e) { console.log('⚠️  News:', e.message); return c?.items || []; }
      finally { flying.delete(key); }
    })();
    flying.set(key, p); return p;
  }
  const edOf = lang => (lang === 'ru' || lang === 'uz' ? 'ru' : 'en');
  const clubName = id => { const t = db.mt?.teams?.[id]; return t ? { n: t.n, f: t.f } : null; };
  async function clubFeed(ed, team, transfers) {
    const name = team.n || team.f, mk = transfers ? ED[ed].ctr : ED[ed].club;
    let items = await feed(ed, mk(name));
    if (items.length < 4 && ed !== 'en') {   // little Russian news about this club: add the English
      const more = await feed('en', (transfers ? ED.en.ctr : ED.en.club)(name)), have = new Set(items.map(x => x.u));
      items = [...items, ...more.filter(x => !have.has(x.u))].slice(0, MAX);
    }
    return items;
  }

  app.post('/api/news', async (req, res) => {
    const a = auth(req, res); if (!a) return;
    const p = profile(a.id), ed = edOf(p.lang), kind = ['top', 'transfers', 'club'].includes(req.body.kind) ? req.body.kind : 'top';
    const n = Math.max(1, Math.min(MAX, parseInt(req.body.n) || MAX));
    if (kind === 'club') {
      const id = +(req.body.team || p.fav?.t || 0), team = id && clubName(id);
      if (!team) return res.json({ kind, club: null, items: [], transfers: [] });
      const [items, transfers] = await Promise.all([clubFeed(ed, team, false), clubFeed(ed, team, true)]);
      return res.json({ kind, club: { id, n: team.n }, items: items.slice(0, n), transfers: transfers.slice(0, n) });
    }
    const items = await feed(ed, kind === 'top' ? ED[ed].top : ED[ed].tr);
    res.json({ kind, items: items.slice(0, n) });
  });
  return { feed };
};
