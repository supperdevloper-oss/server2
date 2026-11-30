// Shared by the grid and the settings page. Keep separate CRM installations
// on the same origin apart. Values are private origin storage, never telemetry.
const pvDeviceDBName = 'pv-crm-device-v1:' + new URL('.', location.href).pathname;
function pvOpenDeviceDB() {
  if (!window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(pvDeviceDBName, 1);
    let late = false;
    const timeout = setTimeout(fail, 6000);
    function fail() { late = true; clearTimeout(timeout); reject(new Error('device-db-unavailable')); }
    req.onupgradeneeded = () => req.result.createObjectStore('kv');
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
