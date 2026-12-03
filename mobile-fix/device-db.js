// Shared by the grid and the settings page. Keep separate CRM installations
// on the same origin apart. Values are private origin storage, never telemetry.
const pvDeviceDBName = 'pv-crm-device-v1:' + new URL('.', location.href).pathname;
function pvOpenDeviceDB(name = pvDeviceDBName, existingOnly = false) {
  if (!window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(name, 1);
    let late = false;
    const timeout = setTimeout(fail, 6000);
    function fail() { late = true; clearTimeout(timeout); reject(new Error('device-db-unavailable')); }
    req.onupgradeneeded = () => {
      if (existingOnly) req.transaction.abort(); // pinned but inaccessible/evicted: never silently replace pending work
      else req.result.createObjectStore('kv');
    };
    req.onblocked = req.onerror = fail;
    req.onsuccess = () => {
      clearTimeout(timeout);
      const db = req.result;
      if (late) { db.close(); return; }
      db.onversionchange = () => db.close();
      resolve(db);
    };
  });
}

// A persistent choice per CRM directory, never a new empty cache on each
// reload. Contains no identity, credentials or order data. The previous
// stores (including an inaccessible IDB) are held in place, not migrated.
const pvEntryDir = encodeURIComponent(new URL('.', location.href).pathname);
const pvEntryMarker = '@pv-entry/v1/' + pvEntryDir;
const pvEntryPrefix = pvEntryMarker + ':';
const pvEntryDB = 'pv-crm-entry-v1:' + pvEntryDir;
// If the native quota is completely full, IDB can still hold all new work.
// The optional path-scoped cookie is a non-secret selector, NOT a login.
const pvEntryCookie = 'pv_entry_v1_' + pvEntryDir;
const pvEntryIsDB = choice => choice === 'incomplete-queue' || choice === 'db-separate';
function pvEntryChoice(read = k => localStorage.getItem(k)) {
  let cookie;
  try { cookie = document.cookie.split(/;\s*/).find(x=>x.startsWith(pvEntryCookie+'='))?.slice(pvEntryCookie.length+1); } catch {}
  const stored = read(pvEntryMarker);
  if (cookie && (!pvEntryIsDB(cookie) || stored !== null && stored !== cookie)) throw Error('entry-unavailable');
  const choice = stored ?? cookie ?? null;
  if (choice === null && read(pvEntryPrefix+'@work') !== null) throw Error('entry-unavailable');
  if (choice === null || pvEntryIsDB(choice) || ['db-unavailable','incomplete-native'].includes(choice)) return choice;
  throw Error('entry-unavailable'); // an unknown/newer workspace isn't disposable
}
