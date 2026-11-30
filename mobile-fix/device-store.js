// Inside the awaited storage bootstrap, after the LEGACY PK1 codec. Most
// small settings still use native localStorage (also read by other CRM pages).
// The large list, its timestamp, pending markers, outbox and ACK digests live
// in IndexedDB. Synchronous reads by the compiled CRM see a hydrated mirror.
const orders = 'paraveda_orders_v5', marker = 'pv_device_db:' + pvDeviceDBName;
const primary = k => k === orders || k === 'ct_' + orders || k === 'pv_pending_keys' ||
  /^(?:pv_outbox_|pv_rowdig_|pv_followup_|pv_digylog_intent_)/.test(k);
const proto = Storage.prototype, get = proto.getItem, set = proto.setItem, remove = proto.removeItem;
const ls = localStorage, native = k => get.call(ls, k);
const decode = (k, v) => k === orders && v?.startsWith(MARK) ? unpack(v) : v;
const values = new Map(), changed = new Map(), failed = new Set(), legacy = new Map();
let db, channel, active = 0, scheduled = false, tail = Promise.resolve();
function signal() {
  const state = failed.size ? 'volatile' : active || changed.size ? 'writing' : 'ready';
  window.__pvStorageOK = state === 'ready';
  if (window.__pvDeviceState !== state) {
    window.__pvDeviceState = state;
    dispatchEvent(new Event('pv:device-status'));
  }
}
function stage(k, v) {
  if (v === values.get(k) && !failed.has(k)) return;
  values.set(k, v); changed.set(k, v); signal();
  if (!scheduled) { scheduled = true; queueMicrotask(() => { scheduled = false; commit(); }); }
}
function nativeWrite(k, v) {
  if (v === null) remove.call(ls, k);
  else set.call(ls, k, k === orders ? pack(v) : v);
}
// Each synchronous app edit and its pending marker (or ACK and removals) are
// committed in one transaction. Never discard the old copy at request.success.
function commit() {
  // Bound slow phones to one full-list transaction plus the newest edit,
  // rather than queueing a multi-megabyte clone for every keystroke.
  if (active || !changed.size) return tail;
  const batch = new Map(changed); changed.clear(); ++active; signal();
  function finish(ok) {
    for (const [k,v] of batch) {
      if (values.get(k) !== v) continue; // a newer edit already owns this key
      if (!ok) { failed.add(k); continue; }
      failed.delete(k);
      if (db && legacy.has(k)) {
        try { if (native(k) === legacy.get(k)) remove.call(ls,k); } catch {}
        legacy.delete(k);
      }
      if (v === null && !changed.has(k)) values.delete(k);
    }
    --active; signal();
    if (changed.size) queueMicrotask(commit);
    if (ok && channel) { try { channel.postMessage(Array.from(batch.keys())); } catch {} }
  }
  if (!db) {
    // Unsupported browser: retain the old packed on-disk format if it fits.
    // Never evict history, other apps, queued edits or credentials for space.
    for (const [k,v] of batch) {
      try { nativeWrite(k,v); failed.delete(k); } catch { failed.add(k); }
    }
    --active; signal(); return tail;
  }
  const done = new Promise(resolve => {
    let tx;
    try {
      tx = db.transaction('kv','readwrite');
      const kv = tx.objectStore('kv');
      tx.oncomplete = () => { finish(true); resolve(); };
      tx.onabort = () => { finish(false); resolve(); };
      for (const [k,v] of batch) { if (v === null) kv.delete(k); else kv.put(v,k); }
    } catch { if (tx) { try { tx.abort(); } catch {} } else { finish(false); resolve(); } }
  });
  // Transactions on this object store execute in creation order.
  tail = done; return done;
}
async function checkpoint() {
  for (const k of failed) if (!changed.has(k)) changed.set(k, values.get(k));
  do { await commit(); } while (active || changed.size);
  return window.__pvStorageOK;
}
try {
  db = await pvOpenDeviceDB();
  if (!db && native(marker)) throw new Error('device-db-unavailable');
  if (db) {
    await new Promise((resolve, reject) => {
      const tx = db.transaction('kv'), cursor = tx.objectStore('kv').openCursor();
      cursor.onsuccess = () => { const c=cursor.result; if (c) { values.set(c.key,c.value); c.continue(); } };
      tx.oncomplete = resolve; tx.onabort = reject;
    });
    // Read PK1 and existing pending/outbox BEFORE any server GET or React
    // initializer. Free only the exact native entries successfully migrated.
    for (let i=0;i<ls.length;i++) {
      const k=ls.key(i); if (!primary(k)) continue;
      const raw=native(k), v=decode(k,raw);
      if (!values.has(k)) { values.set(k,v); changed.set(k,v); legacy.set(k,raw); }
      else if (values.get(k)===v) { legacy.set(k,raw); changed.set(k,v); }
      else throw new Error('conflicting-device-copies');
    }
    await commit();
    try { set.call(ls,marker,'1'); } catch {}
    if (window.BroadcastChannel) channel = new BroadcastChannel(pvDeviceDBName);
  }
} catch {
  // A blocked/failed read might conceal an existing outbox. Do NOT fall
  // through to a GET with empty guards. Retrying does not alter either copy.
  const main=document.createElement('main'); main.dir='rtl'; main.style.cssText='padding:3rem;font:16px system-ui';
  main.textContent='ما قدرناش نقراو نسخة هاد الجهاز. سدّ التبويبات الأخرى ديال CRM وعاود المحاولة. ما تمسحش البيانات. ';
  const retry=document.createElement('button'); retry.textContent='عاود المحاولة'; retry.onclick=()=>location.reload();
  main.append(retry); document.getElementById('root').replaceChildren(main);
  return false;
}
proto.getItem = function(k) {
  if (this !== ls) return get.call(this,k);
  k=String(k); return values.has(k) ? values.get(k) : decode(k,native(k));
};
proto.setItem = function(k,v) {
  if (this !== ls) return set.call(this,k,v);
  k=String(k); v=String(v);
  if (k === 'paraveda_backup_v1' || k === 'paraveda_backup_v1_agents') return; // obsolete duplicate caches
  if (primary(k) || values.has(k)) return stage(k,v);
  try { set.call(ls,k,v); }
  catch {
    // A full native quota must not strand users/session, timestamps or a
    // secondary sync key in memory. Include it in this same durable batch.
    legacy.set(k,native(k)); stage(k,v);
  }
};
proto.removeItem = function(k) {
  if (this !== ls) return remove.call(this,k);
  k=String(k);
  if (primary(k) || values.has(k)) {
    // Keep even a migrated outbox until this deletion commits. An explicit
    // logout also invalidates the native-only session immediately.
    const prior=native(k);
    if (prior!==null) {
      if (k==='paraveda_session_v1') remove.call(ls,k); else legacy.set(k,prior);
    }
    stage(k,null);
  } else remove.call(ls,k);
};
if (channel) channel.onmessage = ({data:keys}) => {
  if (!Array.isArray(keys) || !keys.length) return;
  try {
    const kv=db.transaction('kv').objectStore('kv');
    for (const k of keys) {
      const read=kv.get(k); read.onsuccess=()=>{
        // Never replace this tab's unacknowledged local version from a peer.
        if (active || changed.has(k) || failed.has(k) || window.__pvKeepLocalKey?.(k)) return;
        if (read.result===undefined) values.delete(k); else values.set(k,read.result);
      };
    }
  } catch {}
};
window.PVDevice = {checkpoint, keys:()=>Array.from(new Set([...Object.keys(ls), ...values.keys()]))};
window.__pvPersistBig = checkpoint;
addEventListener('pagehide',commit);
document.addEventListener('visibilitychange',()=>{ if (document.hidden) commit(); });
signal();
return true;
