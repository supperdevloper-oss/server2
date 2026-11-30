// The server decides eligibility from the owner's saved CRM, even for rows
// that predate activation. These optional field hints protect text entry and
// stale/foreign edits; no per-order send or fresh confirmation is required.
const pvRouteMemory = new Map();
const pvRoutePrefix = 'pv_digylog_intent_v1_';
const pvRouteKey = id => pvRoutePrefix + id;
const pvRouteFields = new WeakMap();
let pvRouteTyping = null;
// CRM autosaves keystrokes after 400 ms. Saving "1" while entering a price of
// 190 is useful locally, but is NOT permission to create the parcel for 1.
// Keep the normal CRM saves. Only release that readiness edge on field commit.
function pvRouteRemember(id, event) {
  try { localStorage.setItem(pvRouteKey(id), JSON.stringify(event)); } catch {}
  pvRouteMemory.set(String(id), event);
}
function pvRouteNeedsCommit(id) {
  const e = pvRouteMemory.get(String(id));
  return e?.input === 'done' && e.epoch === pvRouteEpoch;
}
function pvRouteFinishField(el) {
  const last = pvRouteFields.get(el); if (!last) return;
  pvRouteFields.delete(el);
  const e = pvRouteRead(last.id);
  if (e?.nonce !== last.nonce || e.epoch !== pvRouteEpoch) return;
  pvRouteRemember(last.id, {...e, input:'done', nonce:e.nonce + '.done'});
  aa(BIG); // same durable delta path, even if the last keystroke was already ACKed
}
document.addEventListener('input', ev => {
  const el = ev.target;
  if (!el?.matches?.('input:not([type]),input[type=text],input[type=tel],input[type=number],input[type=search],textarea')) return;
  pvRouteTyping = el;
  setTimeout(() => { if (pvRouteTyping === el) pvRouteTyping = null; }, 0);
}, true);
for (const type of ['change','focusout']) document.addEventListener(type, ev => pvRouteFinishField(ev.target), true);
document.addEventListener('keyup', ev => {
  if (ev.key === 'Enter' && !ev.isComposing && ev.target?.tagName === 'INPUT') pvRouteFinishField(ev.target);
}, true);
let pvRouteEpoch = 'off', pvRoutePending = false, pvRouteDraining = false, pvRouteNextCheck = 0;
try {
  pvRouteEpoch = localStorage.getItem('pv_digylog_epoch_v1') || 'off';
  // A tab may close after blur but before posting an otherwise unchanged row.
  for (const key of window.PVDevice.keys()) {
    if (key?.startsWith(pvRoutePrefix)) {
      const id = key.slice(pvRoutePrefix.length), e = pvRouteRead(id);
      if (e?.input === 'done' && e.epoch === pvRouteEpoch) pvRouteMemory.set(id, e);
    }
  }
} catch {}
function pvRouteRead(id) {
  try { return JSON.parse(localStorage.getItem(pvRouteKey(id))) || pvRouteMemory.get(String(id)); }
  catch { return pvRouteMemory.get(String(id)); }
}
function pvRouteForget(id) {
  pvRouteMemory.delete(String(id));
  try { localStorage.removeItem(pvRouteKey(id)); } catch {}
}
function pvRouteLive(o) {
  return !!o && !o._d && !o._del && ['confirmé','confirme'].includes(String(o.statut || '').trim().toLowerCase());
}
function pvRouteChange(before, after, user) {
  if (!after || !user || !after.id) return;
  if (!pvRouteLive(after)) { pvRouteForget(after.id); return; }
  if (!/^[0-9a-f]{24}$/.test(pvRouteEpoch) || !['user','admin'].includes(user.role)) return;
  // These are field-edit hints, not eligibility filters. PHP also reconciles
  // previously complete rows with no browser event at all.
  if (pvRouteLive(before) && !['nom','telephone','adresse','ville','produit','qte','prix','originLead','agent'].some(
    k => String(before[k] ?? '') !== String(after[k] ?? ''))) return;
  const agent = String(after.agent || '').trim();
  if (user.role === 'user' && !__pvAgentEq(agent, user.agent || user.username)) return;
  const event = {actor:user.id, agent, epoch:pvRouteEpoch, nonce:Date.now().toString(36) + Math.random().toString(36).slice(2)};
  if (pvRouteLive(before)) {
    event.input = pvRouteTyping ? 'typing' : 'done';
    if (pvRouteTyping) pvRouteFields.set(pvRouteTyping, {id:after.id, nonce:event.nonce});
  }
  pvRouteRemember(after.id, event);
}
function pvRouteAttach(payload, rows) {
  const events = Object.create(null);
  for (const o of rows) {
    if (!pvRouteLive(o)) continue;
    const e = pvRouteRead(o.id);
    if (e && e.epoch === pvRouteEpoch && __pvAgentEq(e.agent, o.agent)) events[o.id] = e;
  }
  return Object.keys(events).length ? {...payload, digylogConfirm:events} : payload;
}
function pvRouteAck(payload) {
  for (const [id, e] of Object.entries(payload.digylogConfirm || {})) {
    if (pvRouteRead(id)?.nonce === e.nonce) {
      if (e.input !== 'typing') pvRouteForget(id);
    } else if (pvRouteNeedsCommit(id)) {
      // The earlier ACK runs after a blur. Re-mark pending after the CRM's ACK cleanup.
      queueMicrotask(() => aa(BIG));
    }
  }
}
let pvRouteCapability = null; // only from this session's authenticated GET, never localStorage
function pvRouteObserve(response, snapshot) {
  if (snapshot) {
    const meta=snapshot[BIG]?.routing;
    pvRouteCapability=meta?.version==='3.3' && /^(off|[a-f0-9]{24})$/.test(meta.epoch) &&
      typeof meta.hold==='string' && /^[a-z0-9-]{0,36}$/.test(meta.hold) ? meta : null;
  }
  // A proxy dropping the X-PV headers must not strand a never-attempted
  // cohort. A 304 can only reuse the capability of an applied snapshot; PHP
  // now varies its ETag on epoch/hold too, and rechecks consent on every tick.
  const epoch=response.headers.get('X-PV-Digylog') ?? pvRouteCapability?.epoch ?? '';
  pvRouteSee(snapshot,epoch,response.headers.get('X-PV-Route-Version') ?? pvRouteCapability?.version,
    response.headers.get('X-PV-Route-Hold') ?? pvRouteCapability?.hold ?? '');
  pvRouteEpoch = /^[0-9a-f]{24}$/.test(epoch) ? epoch : 'off';
  try { localStorage.setItem('pv_digylog_epoch_v1', pvRouteEpoch); } catch {}
  if (pvRouteEpoch === 'off' || pvRouteHold) { pvRoutePending = false; pvRouteTickStatus(''); return; }
  if (snapshot) pvRoutePending = (__pvUnwrap(snapshot[BIG]?.d) || []).some(o =>
    o?._pvRoute?.state === 'queued' && o._pvRoute.epoch === epoch);
  if (pvRouteDraining || ((!pvRoutePending || pvRouteWorker) && Date.now() < pvRouteNextCheck)) return;
  // An occasional authenticated, payload-free tick also recovers an interrupted
  // enable. The server re-reads the CRM; the browser never chooses rows or shops.
  pvRouteNextCheck = Date.now()+60000; pvRouteDraining = true;
  const controller=new AbortController(), timer=setTimeout(()=>controller.abort(),20000);
  fetch('api.php', {method:'POST', cache:'no-store', credentials:'same-origin', signal:controller.signal,
    headers:{'Content-Type':'application/json','X-Sync-Token':Rd},body:JSON.stringify({action:'digylog_route_work'})})
    .then(async r => {
      if (!r.ok) throw new Error('HTTP '+r.status);
      const j=await r.json();
      if (!j?.ok || typeof j.worked!=='boolean') throw new Error(/^(?:queue-save|result-save|private-config|worker-lock|crm-busy)$/.test(j?.err)?j.err:'worker-reply');
      pvRouteTickStatus('');
      if (j.worked) { pvInvalidateSnapshot(); setTimeout(pvRefresh, 650); }
    }).catch(e => {
      pvRouteTickStatus(/^(?:HTTP [0-9]{3}|queue-save|result-save|private-config|worker-lock|crm-busy|worker-reply)$/.test(e.message)?e.message:'connexion');
      pvRouteNextCheck=Date.now()+15000;
    }).finally(() => { clearTimeout(timer); pvRouteDraining = false; });
}
