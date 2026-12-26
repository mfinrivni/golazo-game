// The whole page that a player gets from our server is this script and a bouncing ball (tools/build.js puts it together). It gets the styles, the texts
// in the player's language and the game itself (what is on the page is in app.js too):
// from the file host when it works on this phone, otherwise from our own server. The __NAMES__ below are filled in by the build and by files.js.
(() => {
  const D = document, W = window, F = __FILES__, I18N = {}, busy = {};   // F: file → [version, check sum]
  const mem = { get: k => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch {} } };
  let b = '__CDN__', p = '__PICS__', got = 0; if (p && +mem.get('golazo.own') > Date.now()) b = p = '';   // b: the host for the code, p: for pictures and 3D files ('' = our own server). Only p: the host doesn't have the newest code yet.
    // the file host didn't work on this phone lately · got: files that have come from it now
  const tries = +mem.get('golazo.r') || 0, url = (n, own) => `${own ? '' : b}/__DIR__/${n}?v=${F[n][0]}${own || !tries ? '' : '&r=' + tries}`;   // r: after a failure the address is new, so a wrong file that the phone has kept is not used again
  const add = (tag, n, own, late) => new Promise((ok, no) => {
    const e = D.createElement(tag);
    if (b && !own) { e.crossOrigin = 'anonymous'; e.integrity = F[n][1]; }   // the browser itself checks that the file is exactly ours
    if (tag === 'link') { e.rel = 'stylesheet'; e.href = url(n, own); } else { e.async = !!late; e.src = url(n, own); }   // one after another; a late one doesn't wait for a script that stands still
    e.onload = ok; e.onerror = no; D.head.append(e);
  });
  // Some networks let the file host begin and then stop it. So when nothing at all has come in 6 seconds, our own server is asked (20 seconds when some files did come: the phone is only slow).
  const get = (tag, n, after) => (!b ? add(tag, n, 1) : new Promise((ok, no) => {
    let came, own = slow => { own = () => {}; clearTimeout(tm); Promise.resolve(after).then(() => add(tag, n, 1, 1)).then(() => { if (!came) G.off(slow); ok(); }, no); };
    let tm = setTimeout(() => { if (got) tm = setTimeout(() => own(1), 14e3); else own(1); }, 6e3);
    add(tag, n).then(() => { got++; came = 1; clearTimeout(tm); ok(); }, () => own());
  }));
  // the language: from the link (?l=), the last one used here, or Telegram's own
  const tl = () => { try { return JSON.parse(new URLSearchParams(new URLSearchParams(location.hash.slice(1)).get('tgWebAppData')).get('user')).language_code || ''; } catch { return ''; } };
  const lang = [new URLSearchParams(location.search).get('l'), mem.get('golazo.lang')].find(x => /^(en|ru|uz)$/.test(x)) || (/^(ru|be|uk|kk|ky)/.test(tl()) ? 'ru' : /^uz/.test(tl()) ? 'uz' : 'en');
  let go; const code = new Promise(r => { go = r; });
  const G = W.GZ = {
    b: p, was: p, lang, I18N, boot: go,
    f: x => p + x + (/^\/(art|faces|golo|stickers)\//.test(x) ? '?v=' + F.pics : ''),   // a picture or a 3D file
    off(slow) {   // everything from our own server now, and for some time: 2 hours, then a day, then a week. 12 minutes at first when the answer was a quick "no": a new version may be on its way
      if (!p) return; b = p = G.b = ''; const n = +mem.get('golazo.owns') || 0; mem.set('golazo.owns', n + 1); mem.set('golazo.r', tries + 1); mem.set('golazo.own', Date.now() + [.2, 2, 24, 168][Math.min(n + !!slow, 3)] * 36e5);
    },
    text: l => (I18N[l] ? Promise.resolve(true) : (busy[l] ||= get('script', l + '.js').then(() => !!I18N[l], () => false).finally(() => { delete busy[l]; }))),
    late: n => (busy[n] ||= get('script', n).catch(e => { delete busy[n]; throw e; })),   // code that is only loaded when it is needed (card.js)
    async json(n) {
      const own = () => fetch(url(n, 1)).then(r => (r.ok ? r.json() : Promise.reject(r.status))); if (!b) return own();
      try { return await fetch(url(n), { integrity: F[n][1], signal: AbortSignal.timeout?.(8e3) }).then(r => (r.ok ? r.json() : Promise.reject(r.status))); } catch { return own(); }
    },
  };
  // these scripts run one after another, Telegram's first
  const tg = D.createElement('script'), early = new Promise(r => { tg.onload = tg.onerror = r; }); tg.async = false; tg.src = 'https://telegram.org/js/telegram-web-app.js'; D.head.append(tg);
  const words = G.text(lang).then(ok => ok || Promise.reject());
  Promise.all([get('link', 'app.css'), words, get('script', 'app.js', Promise.all([early, words]))]).then(() => code).then(boot => { if (b) mem.set('golazo.owns', 0); D.documentElement.classList.add('gzok'); boot(); }, () => {
    const w = D.getElementById('gzw'); w.innerHTML = `<b>${{ en: 'No connection', ru: 'Нет связи', uz: 'Aloqa yo‘q' }[lang]}</b><button>${{ en: 'Try again', ru: 'Повторить', uz: 'Qayta urinish' }[lang]}</button>`; w.onclick = () => location.reload();
  });
})();
