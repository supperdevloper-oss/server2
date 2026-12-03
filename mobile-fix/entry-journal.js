// With IDB unavailable the large server snapshot is NOT a localStorage job.
// Keep one atomic checkpoint of NEW work only. A quota error retains the
// previous complete checkpoint, never half a list/marker/outbox combination.
function pvNativeJournal(ls, get, set, values, orders) {
  const slot = pvEntryPrefix + '@work';
  let last = get.call(ls, slot);
  if (last !== null) {
    const rec = JSON.parse(last);
    if (rec?.version !== 1 || !Array.isArray(rec.items)) throw Error('entry-unavailable');
    for (const item of rec.items) {
      if (!Array.isArray(item) || item.length !== 2 || !item.every(x => typeof x === 'string') || values.has(item[0])) throw Error('entry-unavailable');
      values.set(item[0], item[1]);
    }
  }
  const ledger = k => k === 'pv_pending_keys' || k === 'pv_agent_actions_v107' || /^(pv_outbox_|pv_followup_|pv_digylog_intent_)/.test(k);
  const synced = k => window.PVDevice?.syncKeys?.has(k);
  const inJournal = k => ledger(k) || k === orders || k === 'pv_rowdig_' + orders ||
    (k !== 'paraveda_users_v1' && (synced(k) || (k.startsWith('ct_') && synced(k.slice(3)))));
  function project() {
    const list = k => JSON.parse(values.get(k) || '[]');
    const dirty = new Set([...list('pv_pending_keys'), ...list('pv_outbox_keys')]);
    const items = new Map();
    for (const [k,v] of values) {
      if (typeof v !== 'string') continue;
      if (ledger(k) && v !== '[]' || dirty.has(k) && k !== orders || k.startsWith('ct_') && dirty.has(k.slice(3))) items.set(k,v);
    }
    if (dirty.has(orders) || values.get('pv_outbox_'+orders)) {
      const rows = JSON.parse(values.get(orders) || '[]');
      const box = JSON.parse(values.get('pv_outbox_'+orders) || 'null');
      const ids = new Set([...(box?.d || []), ...window.PVDevice.dirtyRows(rows)].map(r=>String(r.id)));
      const dig = JSON.parse(values.get('pv_rowdig_'+orders) || '{}');
      items.set(orders, JSON.stringify(rows.filter(r=>ids.has(String(r.id)))));
      items.set('pv_rowdig_'+orders, JSON.stringify(Object.fromEntries([...ids].filter(id=>Object.prototype.hasOwnProperty.call(dig,id)).map(id=>[id,dig[id]]))));
    }
    return JSON.stringify({version:1,items:[...items]});
  }
  async function save() {
    const text = project();
    if (text === last) return;
    const write = () => {
      const other = get.call(ls,slot);
      // Another live tab may own a newer durable job. Do not erase it or
      // adopt/replay its work. An empty completed checkpoint can be reused.
      if (other !== last && other !== text && other !== '{"version":1,"items":[]}') throw Error('entry-busy');
      set.call(ls,slot,text); last=text;
    };
    if (navigator.locks?.request) await navigator.locks.request(slot,write);
    else write();
  }
  return {inJournal, save};
}
