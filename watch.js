// Watches the server and tells the admin in Telegram when something is wrong: errors, a restart after a crash, the backup to Turso,
// the file host, memory, a server that is too busy, Telegram's messages not arriving, old football data, and the month's traffic.
// The same problem is reported at most once in 6 hours, and at most 10 messages an hour. /status shows how things are right now.
const { monitorEventLoopDelay } = require('perf_hooks');
module.exports = function ({ bot, app, db, store, save, ADMIN, isAdminId, extra }) {
  const last = new Map(), sentAt = [], bad = new Map(), started = Date.now(), GB = 1024 ** 3, LIMIT = (+process.env.TRAFFIC_GB || 5) * GB;
  const cut = (s, n = 700) => String(s ?? '').replace(/\d{6,12}:[\w-]{30,}/g, '(token)').slice(0, n);   // never send the bot's token, even inside an error text
  function alert(key, text, every = 6 * 3600e3) {
    console.warn('Alert:', cut(text, 300)); const now = Date.now();
    if (!ADMIN || now - (last.get(key) || 0) < every) return false;
    while (sentAt.length && now - sentAt[0] > 3600e3) sentAt.shift(); if (sentAt.length >= 10) return false;
    last.set(key, now); sentAt.push(now); bot.api.sendMessage(ADMIN, '⚠️ ' + cut(text)).catch(() => {}); return true;
  }
  // a state that can be good or bad: one message when it breaks, one when it is fine again
  function state(key, isBad, text, fine, every) {
    if (isBad) { bad.set(key, cut(text, 200)); alert(key, text, every); } else if (bad.delete(key) && last.has(key)) { last.delete(key); if (ADMIN) bot.api.sendMessage(ADMIN, '✅ ' + fine).catch(() => {}); }
  }
  const place = e => (String(e?.stack || '').split('\n').find(l => /\.js:\d+/.test(l) && !/node_modules|node:/.test(l)) || '').trim().replace(/^at /, '').replace(/\/[^ ()]*\//g, '');
  const broke = (where, e) => { console.error(where, e); alert('err:' + (place(e) || e?.message), `Something broke in the game (${where}).\n${cut(e?.message || e, 300)}\n${place(e)}\n\nThe game keeps running. Send this message to Claude.`); };

  // ---------- errors ----------
  process.on('unhandledRejection', e => broke('background job', e));   // one failed request must not stop the game for everybody
  process.on('uncaughtException', e => { console.error('Crash:', e); try { db.alive = { t: Date.now(), crash: cut(`${e?.message || e} ${place(e)}`, 300) }; store.flush(); } catch {} Promise.race([Promise.resolve(store.pushRemote?.(true)).catch(() => {}), new Promise(r => setTimeout(r, 6000))]).finally(() => process.exit(1)); });   // unknown state: save and let the host start it again
  process.prependListener('SIGTERM', () => { db.alive = { t: Date.now(), clean: true }; }); process.prependListener('SIGINT', () => { db.alive = { t: Date.now(), clean: true }; });
  // (a new version starts while the old one still runs, so "not stopped cleanly" alone is only reported when it is the same machine again)
  const ME = process.env.RENDER_INSTANCE_ID || '';
  { const a = db.alive; if (a && !a.clean && (a.crash || (ME && a.i === ME))) setTimeout(() => alert('crash', `The game stopped by itself and started again.\n${a.crash ? 'Reason: ' + a.crash : 'No reason was saved: most often it ran out of memory.'}`, 60e3), 8000); }
  db.alive = { t: Date.now(), i: ME }; save();
  const errors = (err, req, res, next) => {   // the last step for a request that failed
    if (err?.type === 'entity.parse.failed' || err?.status === 400 || err?.status === 413) return res.headersSent ? next(err) : res.status(err.status || 400).json({ error: 'bad' });
    broke(req.method + ' ' + req.path, err); if (res.headersSent) return next(err); res.status(500).json({ error: 'server' });
  };

  // ---------- traffic: what this server has sent this month, answers and the backup to Turso (the free plan includes 5 GB) ----------
  let out = 0, theirs = 0, copied = 0;   // since the last minute: all answers · the part that went to players · copied: the part of store.sent() that is counted already
  const month = () => new Date().toISOString().slice(0, 7), T = () => (db.traffic?.m === month() ? db.traffic : (db.traffic = { m: month(), b: 0 })), TD = () => { const t = T(), d = new Date().toISOString().slice(0, 10); if (t.d !== d) { t.d = d; t.x = t.y = 0; } return t; };   // b: this month · today (d): x for players, y for the server's own work (the backup, checks from outside)
  function meter(req, res, next) { const s = req.socket, a = s._gz ?? s.bytesWritten; const own = /^\/(health|handover|tg\/)/.test(req.path); res.once('close', () => { const b = s.bytesWritten, n = b - (s._gz ?? a); if (n > 0) { out += n; if (!own) theirs += n; } s._gz = b; }); next(); }
  const copying = () => (store.sent?.() || 0) - copied;
  const used = () => T().b + out;

  // ---------- every minute ----------
  const loop = monitorEventLoopDelay({ resolution: 20 }); loop.enable(); let slow = 0, tick = 0, busy = 0;
  const memLimit = () => { const c = process.constrainedMemory?.() || 0; return c > 64e6 && c < 64 * GB ? c : (+process.env.MEMORY_MB || 512) * 1024 * 1024; };
  async function check() {
    tick++; const t = TD(), c = copying(); copied += c; t.b += out + c; t.x += theirs; t.y = (t.y || 0) + out - theirs + c; out = theirs = 0; db.alive = { t: Date.now(), i: ME }; save();
    busy = Math.round(loop.percentile(99) / 1e6); loop.reset(); slow = busy > 700 ? slow + 1 : 0;
    state('busy', slow >= 5, `The server has been too busy for ${slow} minutes: players wait ${(busy / 1000).toFixed(1)} s or more. If it happens often, it is time for a bigger Render plan.`, 'The server is fast again.');
    const mem = process.memoryUsage().rss, lim = memLimit();
    state('mem', mem > lim * .88, `Memory is almost full: ${Math.round(mem / 1048576)} of ${Math.round(lim / 1048576)} MB. If it gets full, the game restarts. Time for a plan with more memory.`, 'Memory is fine again.');
    for (const [n, w] of [[.7, 'has used 70% of'], [.9, 'has used 90% of'], [1, 'has used up']]) if (t.b > LIMIT * n && !(t.w >= n)) { t.w = n; alert('traffic' + n + t.m, `The game ${w} this month's ${Math.round(LIMIT / GB)} GB of traffic (counted by the game itself: Render > Billing has the exact number). Without a bank card Render switches the bot off when it is used up.`); }
    const b = store.stats().backup; state('backup', !!b?.error && b.waiting > 0 && tick > 3, `The backup to Turso is failing: ${cut(b?.error, 200)}\n${b?.waiting} changes are waiting. If the server restarts now, they are lost.`, 'The backup to Turso works again.');
    if (tick % 15 === 2) try { const i = await bot.api.getWebhookInfo(); state('hook', i.pending_update_count > 200 || (i.last_error_date * 1000 > Date.now() - 10 * 60e3 && i.pending_update_count > 20), `Telegram can't reach the bot: ${i.pending_update_count} messages are waiting. ${i.last_error_message || ''}`, 'Telegram reaches the bot again.'); } catch {}
    for (const x of extra?.() || []) state(x.key, x.bad, x.text, x.fine, x.every);
  }
  setInterval(() => check().catch(e => console.error('Watch:', e.message)), 60e3).unref();

  const size = b => (b < 1048576 ? Math.round(b / 1024) + ' KB' : (b / 1048576).toFixed(1) + ' MB'), ago = ms => { const m = Math.round(ms / 60e3); return m < 90 ? m + ' min' : m < 2880 ? Math.round(m / 60) + ' h' : Math.round(m / 1440) + ' days'; };
  function status() {
    const s = store.stats(), t = TD(), n = db.stat?.[t.d]?.a || 0, c = copying();
    return [bad.size ? '⚠️ Problems now:\n' + [...bad.values()].map(x => '• ' + x.split('\n')[0]).join('\n') : '✅ Everything works', '', `Running for ${ago(Date.now() - started)}`, `Memory: ${Math.round(process.memoryUsage().rss / 1048576)} of ${Math.round(memLimit() / 1048576)} MB`,
      `Slowest answers last minute: ${busy || Math.round(loop.percentile(99) / 1e6)} ms`, `Traffic this month: ${((t.b + out + c) / GB).toFixed(2)} of ${Math.round(LIMIT / GB)} GB`, ...(n ? [`Today: ${n} player${n > 1 ? 's' : ''}, about ${Math.round((t.x + theirs) / 1024 / n)} KB each`] : []), `The server's own backup today: ${size((t.y || 0) + out - theirs + c)}`, `Database: ${s.rows ?? '?'} rows`, s.backup ? `Turso backup: ${s.backup.error ? 'failing' : 'on'}, ${s.backup.waiting} waiting` : 'Turso backup: off', ...(extra?.() || []).filter(x => x.line).map(x => x.line)].join('\n');
  }
  bot.command('status', (ctx, next) => (isAdminId(ctx.from?.id) && ctx.chat.type === 'private' ? ctx.reply(status()) : next()));
  return { alert, state, status, errors, meter, check, used };
};
