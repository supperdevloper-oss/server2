// Select a cache BEFORE mutating either store. Bytes in a read cache are
// not proof of a write: e.g. an old tab can leave a different PK1 snapshot
// or row digest. The outbox, pending markers and field-commit hints are work.
function reconcileDevice(disk, local, orders, primary) {
  const family = [orders, 'ct_'+orders, 'pv_rowdig_'+orders];
  function work(m) {
    for (const [k,v] of m) {
      if (k==='pv_pending_keys' || k==='pv_outbox_keys' || k==='pv_agent_actions_v107') {
        try { const a=JSON.parse(v); if (Array.isArray(a) && !a.length) continue; } catch {}
        return true; // malformed isn't empty
      }
      if (/^(?:pv_outbox_|pv_followup_|pv_digylog_intent_)/.test(k)) return true;
    }
    return false;
  }
  const split = [...local.keys()].filter(k=>disk.has(k) && disk.get(k)!==local.get(k));
  const fresh=new Set(), adopt=new Map();
  if (!split.length) {
    // Even without a byte mismatch on a shared key, an outbox in one
    // store and a different pending-only edit in the other are NOT a pair.
    const ledger=([k])=>primary(k) || k==='pv_agent_actions_v107';
    const a=[...disk].filter(ledger), b=[...local].filter(ledger);
    if (work(a) && work(b) && (a.length!==b.length || a.some(([k,v])=>local.get(k)!==v))) throw new Error('two-queues');
    // Disjoint keys can also be dangerous: never fill a pending-only
    // edit's missing list/digest with the other store's unmarked cache.
    for (const [owner,other] of [[disk,local],[local,disk]]) {
      const marks=k=>{try {return JSON.parse(owner.get(k)||'[]').includes(orders);} catch{return true;}};
      if ((marks('pv_pending_keys') || marks('pv_outbox_keys') || owner.has('pv_outbox_'+orders)) &&
          family.some(k=>!owner.has(k) && other.has(k))) throw new Error('incomplete-queue');
    }
    for (const [k,v] of local) if (primary(k) || disk.has(k)) adopt.set(k,v);
    return {fresh,adopt};
  }
  const left=work(disk), right=work(local);
  if (left && right) throw new Error('two-queues'); // never elect by clock or blend two edits
  if (!left && !right) {
    // Never allow the legacy row merge to turn the losing cache into a
    // POST. Suppress *both* versions in memory until a validated full GET.
    if (split.some(k=>family.includes(k))) family.forEach(k=>fresh.add(k));
    for (const k of split) {
      if (family.includes(k)) continue;
      if (k==='pv_pending_keys' || k==='pv_outbox_keys') continue; // both parse as []
      // Account/session or another opaque value is not a disposable digest.
      throw new Error('other-copies');
    }
    for (const [k,v] of local) if (!fresh.has(k) && (primary(k) || disk.has(k))) adopt.set(k,v);
    return {fresh,adopt,holdCopies:fresh.has(orders)};
  }
  // Only one store contains work. If it has a complete, identifiable order
  // edit, keep its exact list/digest/delta. Don't graft fields from the stale
  // side. For other or incomplete conflicts the safe view leaves both intact.
  const owner=right?local:disk;
  const allowed=k=>family.includes(k) || k==='pv_pending_keys' || k==='pv_outbox_keys' ||
    k==='pv_outbox_'+orders || k==='pv_followup_'+orders || k.startsWith('pv_digylog_intent_');
  if (split.some(k=>!allowed(k))) throw new Error('other-copies');
  try {
    const list=k=>{ const a=JSON.parse(owner.get(k)||'[]'); if(!Array.isArray(a)||a.some(x=>typeof x!=='string'))throw Error(); return a; };
    const pending=list('pv_pending_keys'), box=list('pv_outbox_keys');
    if (!pending.includes(orders) && !box.includes(orders)) throw Error();
    const rows=JSON.parse(owner.get(orders)); if (!Array.isArray(rows)||!rows.length) throw Error();
    const byId=new Map();
    const idOf=r=>{if (!r || !(Number.isSafeInteger(r.id) || (typeof r.id==='string' && r.id.trim()))) throw Error();return String(r.id);};
    for (const row of rows) { const id=idOf(row);if(byId.has(id))throw Error();byId.set(id,row); }
    const later=owner.get('pv_followup_'+orders);
    if (later!==undefined && later!=='1') throw Error();
    if (box.includes(orders)) {
      const p=JSON.parse(owner.get('pv_outbox_'+orders));
      if (p?.key!==orders || p.delta!==1 || !Number.isFinite(p.t) || !Number.isFinite(p.ct) || !Array.isArray(p.d) || !p.d.length ||
          Object.keys(p).some(k=>!['key','delta','t','ct','rs','d','digylogConfirm'].includes(k))) throw Error();
      const seen=new Set();
      for (const row of p.d) {
        const id=idOf(row); if(seen.has(id)||!byId.has(id))throw Error(); seen.add(id);
        if (!later && JSON.stringify(byId.get(id))!==JSON.stringify(row)) throw Error();
      }
    } else if (owner.has('pv_outbox_'+orders)) throw Error();
    if (!box.includes(orders) || later) {
      const d=JSON.parse(owner.get('pv_rowdig_'+orders));
      if (!d || typeof d!=='object' || Array.isArray(d) || !Object.keys(d).some(id=>byId.has(id)) ||
          !Object.values(d).every(hash=>typeof hash==='string' && /^[a-z0-9]{1,7}$/.test(hash))) throw Error();
    }
  } catch { throw new Error('incomplete-queue'); }
  for (const k of new Set([...disk.keys(),...local.keys()])) {
    if (allowed(k)) adopt.set(k,owner.get(k)??null);
    else if (local.has(k) && (primary(k)||disk.has(k))) adopt.set(k,local.get(k));
  }
  return {fresh,adopt,holdCopies:disk.get(orders)!==local.get(orders)};
}

// An older quota failure could even have lost a *marker*. Keep the original
// differing order caches privately on THIS device before replacing either.
// Two immutable slots, not a growing history, not CRM keys or replay jobs.
const pvHeldPrefix='@pv-device/order-copies/v1/';
function holdOrderCopies(db, nativeOrders, deviceOrders) {
  return new Promise((resolve,reject)=>{
    const tx=db.transaction('kv','readwrite'), kv=tx.objectStore('kv'); let full=false;
    const timer=setTimeout(()=>{try{tx.abort();}catch{} reject(new Error('hold-failed'));},16000);
    tx.oncomplete=()=>{clearTimeout(timer);resolve();};
    tx.onabort=()=>{clearTimeout(timer);reject(new Error(full?'hold-full':'hold-failed'));};
    function slot(i) {
      const key=pvHeldPrefix+i, r=kv.get(key);
      r.onsuccess=()=>{
        const old=r.result;
        if (old===undefined) {kv.add({nativeOrders,deviceOrders},key);return;}
        if (old?.nativeOrders===nativeOrders && old?.deviceOrders===deviceOrders) return;
        if (i===0) slot(1); else {full=true;tx.abort();}
      };
    }
    slot(0);
  });
}
