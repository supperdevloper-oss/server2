// Inside the awaited storage bootstrap, after the LEGACY PK1 codec. Most
// small settings still use native localStorage (also read by other CRM pages).
// The large list, its timestamp, pending markers, outbox and ACK digests live
// in IndexedDB. Synchronous reads by the compiled CRM see a hydrated mirror.
async function pvBindDevice(entry, creating) {
  const prefix = entry ? pvEntryPrefix : '';
  const isolatedDB = pvEntryIsDB(entry);
  let claimed = !creating;
  const orders = 'paraveda_orders_v5', marker = 'pv_device_db:' + pvDeviceDBName;
  const primary = k => k === orders || k === 'ct_' + orders || k === 'pv_pending_keys' ||
    /^(?:pv_outbox_|pv_rowdig_|pv_followup_|pv_digylog_intent_)/.test(k);
  const proto = Storage.prototype, get = proto.getItem, set = proto.setItem, remove = proto.removeItem;
  const ls = localStorage, native = k => isolatedDB ? null : get.call(ls, prefix + k);
  const nativeKeys = () => isolatedDB ? [] : Object.keys(ls).filter(k => entry ? k.startsWith(prefix) : !k.startsWith('@pv-entry/'))
    .map(k => k.slice(prefix.length));
  const decode = (k, v) => k === orders && v?.startsWith(MARK) ? unpack(v) : v;
  const values = new Map(), changed = new Map(), failed = new Set(), legacy = new Map();
  const journal = entry && !isolatedDB ? pvNativeJournal(ls,get,set,values,orders) : null;
  const awaitingSnapshot = new Set();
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
    awaitingSnapshot.delete(k);
    if (v === values.get(k) && !failed.has(k)) return;
    values.set(k, v); changed.set(k, v); signal();
    if (!scheduled) { scheduled = true; queueMicrotask(() => { scheduled = false; commit(); }); }
  }
  function nativeWrite(k, v) {
    if (v === null) remove.call(ls, prefix + k);
    else set.call(ls, prefix + k, k === orders ? pack(v) : v);
  }
  // Each synchronous app edit and its pending marker (or ACK and removals) are
  // committed in one transaction. Never discard the old copy at request.success.
  function commit() {
    // Bound slow phones to one full-list transaction plus the newest edit,
    // rather than queueing a multi-megabyte clone for every keystroke.
    if (!claimed || active || !changed.size) return tail;
    const batch = new Map(changed); changed.clear(); ++active; signal();
    function finish(ok) {
      for (const [k,v] of batch) {
        if (values.get(k) !== v) continue; // a newer edit already owns this key
        if (!ok) { failed.add(k); continue; }
        failed.delete(k);
        if (db && legacy.has(k)) {
          try { if (native(k) === legacy.get(k)) remove.call(ls,prefix+k); } catch {}
          legacy.delete(k);
        }
        if (v === null && !changed.has(k)) values.delete(k);
      }
      --active; signal();
      if (changed.size) queueMicrotask(commit);
      if (ok && channel) { try { channel.postMessage(Array.from(batch.keys())); } catch {} }
    }
    if (journal) {
      tail = (async () => {
        // Jobs and their values commit first, in a single native setItem.
        // The ordinary session/preferences still have per-directory names.
        try {
          await journal.save();
          for (const [k,v] of batch) if (!journal.inJournal(k)) nativeWrite(k,v);
          finish(true);
        } catch { finish(false); }
      })();
      return tail;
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
    if (!claimed) return false;
    for (const k of failed) if (!changed.has(k)) changed.set(k, values.get(k));
    do { await commit(); } while (active || changed.size);
    return window.__pvStorageOK;
  }
  // A missing localStorage marker alone is NOT evidence that the database
  // is empty (writing that marker can itself hit quota). Fall back to the
  // packed native store only when the browser confirms no such DB exists.
  async function canUseNative() {
    if (native(marker)) return false;
    let timer;
    try {
      const names=await Promise.race([indexedDB.databases(),new Promise(r=>{timer=setTimeout(()=>r(null),1500);})]);
      return Array.isArray(names) && names.every(x=>typeof x?.name==='string' && x.name!==pvDeviceDBName);
    } catch { return false; } finally { clearTimeout(timer); }
  }
  if (entry) {
    // Pinned single backend: never splice native markers into another IDB,
    // switch a previously used workspace to an empty store, or replay held work.
    if (isolatedDB) {
      try {
        db = await pvOpenDeviceDB(pvEntryDB, !creating);
        if (!db || !db.objectStoreNames.contains('kv')) throw Error('no-store');
        if (creating) await new Promise((resolve,reject)=>{
          const tx=db.transaction('kv','readwrite'), kv=tx.objectStore('kv');
          const timer=setTimeout(()=>{try{tx.abort();}catch{} reject(Error('timeout'));},6000);
          tx.oncomplete=()=>{clearTimeout(timer); resolve();}; tx.onabort=()=>{clearTimeout(timer); reject(Error('denied'));};
          // Both or neither; never replace or delete an existing object.
          kv.add('test','@pv-device/probe');kv.delete('@pv-device/probe');
        });
      } catch { db?.close(); throw Error(creating?'new-backend-denied':'entry-unavailable'); }
    } else if (creating) {
      const probe='@pv-entry-probe/'+pvEntryDir;
      if (get.call(ls,probe)!==null) throw Error('new-backend-denied');
      try { set.call(ls,probe,'x'.repeat(1024)); remove.call(ls,probe); }
      catch { throw Error('new-backend-denied'); }
    }
  } else {
    try { db=await pvOpenDeviceDB(); } catch {} // blocked, denied, timed out, newer schema
    if (!db && !(await canUseNative())) throw new Error('db-unavailable');
    // A previous interrupted open (or another reader) can leave a v1 DB with
    // zero stores. It demonstrably has no outbox. No delete or schema upgrade.
    if (db && !db.objectStoreNames.length && !native(marker)) { db.close(); db=null; }
  }
  if (db) try {
    await new Promise((resolve,reject)=>{
      const tx=db.transaction('kv'), cursor=tx.objectStore('kv').openCursor();
      let timer;
      const arm=()=>{ clearTimeout(timer); timer=setTimeout(()=>{try{tx.abort()}catch{} reject(new Error('db-read'));},12000); };
      arm(); cursor.onsuccess=()=>{const c=cursor.result;if(c){
        arm(); if (typeof c.key==='string' && !c.key.startsWith(pvHeldPrefix)) values.set(c.key,c.value); c.continue();
      }};
      tx.oncomplete=()=>{clearTimeout(timer);resolve();}; tx.onabort=()=>{clearTimeout(timer);reject(new Error('db-read'));};
    });
    if (!entry) {
      const local=new Map(), originals=new Map();
      for (const k of nativeKeys()) {
        if (!(primary(k)||values.has(k)||k==='pv_agent_actions_v107')) continue;
        const raw=native(k); if(raw===null)continue;
        local.set(k,decode(k,raw));originals.set(k,raw);
      }
      const {fresh,adopt,holdCopies}=reconcileDevice(values,local,orders,primary);
      if (holdCopies) await holdOrderCopies(db,originals.get(orders)??null,values.get(orders)??null);
      // An unsafe plan or uncommitted hold throws BEFORE this point: no source
      // is changed. Held bytes are never exposed as localStorage or sent to PHP.
      for (const k of fresh) {
        awaitingSnapshot.add(k);
        values.set(k,null); // RAM shadow, not a delete: wait for an authenticated GET
        if(originals.has(k))legacy.set(k,originals.get(k));
      }
      for (const [k,v] of adopt) {
        if (!originals.has(k) && (values.get(k)??null)===v) continue;
        if(originals.has(k))legacy.set(k,originals.get(k));
        values.set(k,v); changed.set(k,v);
      }
      await commit();
      try { set.call(ls,marker,'1'); } catch {}
    }
    // Cross-tab notifications are optional; some WebViews expose the name
    // but deny constructing the channel. CRM polling still works without it.
    try { if (window.BroadcastChannel) channel=new BroadcastChannel(entry ? pvEntryDB : pvDeviceDBName); } catch {}
  } catch (e) { db.close(); throw e; }
  // Do not claim an isolated space just because an offline/slow device opened
  // a tab. Until a validated online read, all startup work is RAM-only. If the
  // old DB recovers first, a reload can still resume its exact original queue.
  if (creating && (values.size || nativeKeys().length)) {
    channel?.close(); db?.close(); throw Error('unclaimed-workspace');
  }
  function claim() {
    if (claimed) return;
    const rawRead = k => get.call(ls,k), chosen = pvEntryChoice(rawRead);
    if (chosen !== null) { location.reload(); throw Error('تفعّلات مساحة الجهاز فتبويب آخر.'); }
    try { set.call(ls, pvEntryMarker, entry); }
    catch {
      if (isolatedDB) document.cookie = pvEntryCookie + '=' + entry + '; Path=' + new URL('.',location.href).pathname + '; Max-Age=31536000; SameSite=Strict' + (location.protocol === 'https:' ? '; Secure' : '');
    }
    if (pvEntryChoice(rawRead) !== entry) throw Error('ما قدرناش نثبتو مساحة حفظ جديدة. ما تمسحش بيانات الموقع.');
    claimed = true;
  }
  // Older standalone sheets (quick/returns/performance) only understand the
  // native sign-in ID + native roster. Never leave them signed in as the held
  // administrator after an agent logs in here. Only the LOGIN POINTER follows
  // sign-in/logout, and only when the old roster independently matches the
  // live identity exactly. Never rewrite/import that roster or any order data.
  function companionLogin(id) {
    if (!entry || !claimed) return;
    const key = 'paraveda_session_v1';
    try {
      let match = false;
      if (id !== null) try {
        const old = JSON.parse(get.call(ls,'paraveda_users_v1') || '[]');
        const found = old.filter(u => u && String(u.id) === id);
        match = found.length === 1 && window.PVDevice.allowUser(found[0]);
      } catch {}
      if (!match) remove.call(ls,key);
      else if (get.call(ls,key) !== id) {
        remove.call(ls,key); // fail signed out, even if setItem subsequently hits quota
        set.call(ls,key,id);
      }
    } catch {}
  }
  proto.getItem = function(k) {
    if (this !== ls) return get.call(this,k);
    k=String(k); return values.has(k) ? values.get(k) : journal?.inJournal(k) ? null : decode(k,native(k));
  };
  proto.setItem = function(k,v) {
    if (this !== ls) return set.call(this,k,v);
    k=String(k); v=String(v);
    if (k === 'paraveda_session_v1') companionLogin(v);
    if (k === 'paraveda_backup_v1' || k === 'paraveda_backup_v1_agents') return; // obsolete duplicate caches
    if (entry || primary(k) || values.has(k)) return stage(k,v);
    try { set.call(ls,prefix+k,v); }
    catch {
      // A full native quota must not strand users/session, timestamps or a
      // secondary sync key in memory. Include it in this same durable batch.
      legacy.set(k,native(k)); stage(k,v);
    }
  };
  proto.removeItem = function(k) {
    if (this !== ls) return remove.call(this,k);
    k=String(k);
    if (k === 'paraveda_session_v1') companionLogin(null);
    if (entry || primary(k) || values.has(k)) {
      // Keep even a migrated outbox until this deletion commits. An explicit
      // logout also invalidates the native-only session immediately.
      const prior=native(k);
      if (prior!==null) {
        if (k==='paraveda_session_v1') remove.call(ls,prefix+k); else if (!entry) legacy.set(k,prior);
      }
      stage(k,null);
    } else remove.call(ls,prefix+k);
  };
  if (channel) channel.onmessage = ({data:keys}) => {
    if (!Array.isArray(keys) || !keys.length) return;
    try {
      const kv=db.transaction('kv').objectStore('kv');
      for (const k of keys) {
        if (typeof k!=='string' || k.startsWith(pvHeldPrefix) || awaitingSnapshot.has(k)) continue;
        const read=kv.get(k); read.onsuccess=()=>{
          // Never replace this tab's unacknowledged local version from a peer.
          if (active || changed.has(k) || failed.has(k) || window.__pvKeepLocalKey?.(k)) return;
          if (read.result===undefined) values.delete(k); else values.set(k,read.result);
        };
      }
    } catch {}
  };
  window.PVDevice = {mode:db?'indexeddb':'native', entry, claim, checkpoint, keys:()=>Array.from(new Set([...nativeKeys().filter(k=>k!=='@work'), ...values.keys()]))};
  window.__pvPersistBig = checkpoint;
  if (entry) addEventListener('beforeunload', event => {
    if (window.__pvUnsynced?.() && window.__pvDeviceState !== 'ready') { event.preventDefault(); event.returnValue = ''; }
  });
  addEventListener('pagehide',commit);
  document.addEventListener('visibilitychange',()=>{ if (document.hidden) commit(); });
  signal();
}
await pvBootEntry(pvBindDevice);
