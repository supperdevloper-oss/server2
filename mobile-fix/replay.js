// Replay the exact durable payload, even if the phone could not persist a
// second copy of the order list. Never rebuild a failed replay from an older
// GET. New edits made while replaying are flushed afterwards.
const pvReplaying = new Set(), pvEditedDuringReplay = new Set();
function __pvFlushStartup() {
  for (const key of __pvList(OUTBOX)) {
    if (!sg.includes(key) || pvReplaying.has(key)) continue;
    let payload;
    try { payload = JSON.parse(localStorage.getItem('pv_outbox_' + key)); } catch {}
    if (!payload || payload.key !== key || !('d' in payload)) {
      __pvUnmarkOutbox(key);
      continue;
    }
    pvReplaying.add(key);
    __pvOutbox.add(key);
    const replay = async () => {
      if (!(await __pvPost(key, payload, true))) {
        setTimeout(replay, 5000);
        return;
      }
      pvReplaying.delete(key);
      if (pvEditedDuringReplay.delete(key)) aa(key);
      window.__pvForceRefresh();
    };
    replay();
  }
  for (const key of __pvList(PENDING)) {
    if (!sg.includes(key) || pvReplaying.has(key)) continue;
    if (__pvPending.has(key)) aa(key);
    else __pvUnmarkPending(key); // no local payload; don't POST the downloaded value
  }
}
