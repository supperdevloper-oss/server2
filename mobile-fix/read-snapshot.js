// The PHP GET is the source of truth. A validator belongs to an *applied*
// snapshot, not to response headers. On cellular these can arrive long before
// the body (or with a body that never finishes downloading).
let pvReadInFlight = null;
let pvRetryTimer = null;
let pvWriteVersion = 0;
function pvInvalidateSnapshot() {
  ++pvWriteVersion;
  __pvEtag = null;
}

function pvHasRows(key) {
  try {
    const rows = JSON.parse(localStorage.getItem(key));
    return Array.isArray(rows) && rows.length > 0;
  } catch { return false; }
}

function pvHasOfflineCopy() {
  return [BIG, 'paraveda_users_v1'].every(key =>
    pvHasRows(key) && Number(localStorage.getItem(vd(key))) > 0);
}

function pvProtectLocalEdits() {
  // The old boot restored the outbox *after* writing the GET to localStorage.
  // Guard real queued values, but an abandoned pending marker alongside []
  // on a fresh phone is not an order edit (deletions use tombstones).
  for (const [list, guard] of [[PENDING, __pvPending], [OUTBOX, __pvOutbox]]) {
    for (const key of __pvList(list)) {
      if (!sg.includes(key)) continue;
      if ((key === BIG || key === 'paraveda_users_v1') && !pvHasRows(key)) continue;
      if (localStorage.getItem(key) !== null) guard.add(key);
    }
  }
}

async function pvReadSnapshot() {
  const tag = __pvEtag, version = pvWriteVersion;
  const headers = {'X-Sync-Token': Rd, Accept: 'application/json'};
  if (tag) headers['If-None-Match'] = tag;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await fetch('api.php?_=' + Date.now(), {
      headers, cache: 'no-store', credentials: 'same-origin', signal: controller.signal
    });
    if (response.status === 304) {
      if (!tag || !$c) throw new Error('الجواب 304 بلا نسخة محمّلة');
      __pvCheckSkew(response);
      return;
    }
    if (!response.ok) throw new Error('HTTP ' + response.status);
    const data = await response.json();
    if (version !== pvWriteVersion) return; // a POST was acknowledged during this GET
    // Reject an error object, a missing data file or the wrong PHP endpoint.
    // An explicit [] in a valid orders envelope IS a valid empty CRM.
    for (const key of [BIG, 'paraveda_users_v1']) {
      const entry = data && data[key];
      if (!entry || !Number.isFinite(entry.t) || entry.t < 0 || !Array.isArray(__pvUnwrap(entry.d))) {
        throw new Error('الجواب ديال api.php ما فيهش نسخة CRM كاملة');
      }
    }
    __pvCheckSkew(response);
    const applied = new Set(ig(data));
    let complete = true;
    for (const key of sg) {
      if (!(key in data) || applied.has(key)) continue;
      if (!__pvIsPending(key)) throw new Error('ما قدرناش نحمّلو النسخة فهاد المتصفح');
      complete = false; // Keep the local edit; pull again after its acknowledgement.
    }
    applied.forEach(key => lg.get(key)?.());
    __pvEtag = complete ? response.headers.get('ETag') : null;
  } finally { clearTimeout(timeout); }
}

function pvRefresh() {
  // Focus, online, the badge, retry and the poll must not race one another.
  if (pvReadInFlight) return pvReadInFlight;
  clearTimeout(pvRetryTimer);
  if (!$c) pvShowBoot();
  pvReadInFlight = pvReadSnapshot().then(() => {
    if (!$c) {
      $c = true;
      __pvFlushStartup();
      __pvDrainAgentActions();
      pvMountCRM();
      setInterval(() => { if (!document.hidden) pvRefresh(); }, __pvPollMs);
    }
    if (!wl.size && !__pvPending.size) __pvStatus('saved');
  }).catch(error => {
    __pvEtag = null;
    __pvStatus('read-error');
    if (!$c) {
      pvShowBoot(error);
      pvRetryTimer = setTimeout(pvRefresh, 5000);
    }
  }).finally(() => { pvReadInFlight = null; });
  return pvReadInFlight;
}
window.__pvForceRefresh = pvRefresh;
window.addEventListener('pageshow', event => { if (event.persisted) pvRefresh(); });
