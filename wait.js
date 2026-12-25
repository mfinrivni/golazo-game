// A phone in a room keeps asking "anything new?". Instead of answering "no" every second, the server holds the question and answers when
// something happens in the room (or after 6 seconds). That is far fewer answers, and what the others do is on the screen at once.
const ASK = new WeakMap();   // room → the questions waiting
function wake(r) { const a = ASK.get(r); if (!a) return; ASK.delete(r); setImmediate(() => { for (const f of a) f(); }); }   // after the action that changed the room has been answered itself
const news = (r, res, ms = 6000) => new Promise(ok => {   // ends when the room changes, after ms, or when the phone is gone
  const end = () => { clearTimeout(t); ASK.get(r)?.delete(end); res.off('close', end); ok(); }, t = setTimeout(end, ms);
  (ASK.get(r) || ASK.set(r, new Set()).get(r)).add(end); res.on('close', end);
});
module.exports = { wake, news };
