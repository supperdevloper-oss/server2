// An intent is not a row property: imports, restores, snapshot merges and a
// device's first full delta cannot manufacture a new confirmation. The exact
// event accompanies the CRM's existing durable delta/outbox, including offline.
const pvRouteMemory = new Map();
const pvRouteKey = id => 'pv_digylog_intent_v1_' + id;
let pvRouteEpoch = 'off', pvRoutePending = false, pvRouteDraining = false;
try { pvRouteEpoch = localStorage.getItem('pv_digylog_epoch_v1') || 'off'; } catch {}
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
  if (pvRouteLive(before) || !/^[0-9a-f]{24}$/.test(pvRouteEpoch) || !['user','admin'].includes(user.role)) return;
  const agent = String(after.agent || '').trim();
  if (user.role === 'user' && !__pvAgentEq(agent, user.agent || user.username)) return;
  const event = {actor:user.id, agent, epoch:pvRouteEpoch, nonce:Date.now().toString(36) + Math.random().toString(36).slice(2)};
  try { localStorage.setItem(pvRouteKey(after.id), JSON.stringify(event)); } catch {}
  pvRouteMemory.set(String(after.id), event);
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
    if (pvRouteRead(id)?.nonce === e.nonce) pvRouteForget(id);
  }
}
function pvRouteObserve(response, snapshot) {
  const epoch = response.headers.get('X-PV-Digylog') || 'off';
  pvRouteEpoch = /^[0-9a-f]{24}$/.test(epoch) ? epoch : 'off';
  try { localStorage.setItem('pv_digylog_epoch_v1', pvRouteEpoch); } catch {}
  if (pvRouteEpoch === 'off') { pvRoutePending = false; return; }
  if (snapshot) pvRoutePending = (__pvUnwrap(snapshot[BIG]?.d) || []).some(o =>
    o?._pvRoute?.state === 'queued' && o._pvRoute.epoch === epoch);
  if (!pvRoutePending || pvRouteDraining) return;
  // A multi-order publish or interrupted PHP request may leave committed jobs.
  // Never poll the carrier or send a browser-selected ID, store or payload.
  pvRouteDraining = true;
  fetch('api.php', {method:'POST', cache:'no-store', credentials:'same-origin',
    headers:{'Content-Type':'application/json','X-Sync-Token':Rd},body:JSON.stringify({action:'digylog_route_work'})})
    .then(r => r.ok ? r.json() : null).then(j => {
      if (j?.worked) { pvInvalidateSnapshot(); setTimeout(pvRefresh, 650); }
    }).catch(() => {}).finally(() => { pvRouteDraining = false; });
}
