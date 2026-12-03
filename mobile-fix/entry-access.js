// A separated workspace is online-first. Never restore an old device identity
// or let a local-only user (including the embedded installer defaults) log in.
let pvEntryRoster = new Map(), pvEntryJoined = false;

// F4 is the installed grid's display projection: e.g. a historical confirmed
// order can acquire waitingExited* display fields without anyone editing it.
// Both forms come from ONE acknowledged row. Don't send these derived changes
// as new work (or fill the small native journal with other agents' rows).
function pvEntryDigest(row) {
  const raw = __pvRowHash(row);
  if (!window.PVDevice.entry) return raw;
  const shown = __pvRowHash(F4([row])[0]);
  return raw === shown ? raw : raw + ':' + shown;
}
function pvEntryDirty(digest, row) {
  const hash = __pvRowHash(row);
  if (digest === hash) return false;
  return !window.PVDevice.entry || typeof digest !== 'string' || !digest.split(':').includes(hash);
}
function pvEntrySnapshot(data) {
  if (!window.PVDevice.entry) return;
  const list = __pvUnwrap(data.paraveda_users_v1.d), next = new Map();
  for (const user of list) {
    if (!user || user.id == null) throw Error('لائحة حسابات السيرفر ناقصة.');
    const id = String(user.id);
    if (next.has(id) || user._del || !['user','admin'].includes(user.role) ||
        typeof user.username !== 'string' || !user.username.trim() || typeof user.password !== 'string' || !user.password) next.set(id, null);
    else next.set(id, user);
  }
  window.PVDevice.claim(); // only after a complete, validated live GET
  pvEntryRoster = next;
  if (!pvEntryJoined && window.PVDevice.mode === 'native' && __pvIsPending(BIG)) {
    // The native journal contains only this workspace's dirty/queued rows.
    // Rebuild the rest from THIS response. Don't mark the edited IDs as
    // ACKed and don't change a byte of a saved outgoing payload or its hint.
    const local = JSON.parse(localStorage.getItem(BIG) || '[]');
    const pending = new Map(local.map(r => [String(r.id),r]));
    const remote = __pvUnwrap(data[BIG].d), clean = [];
    const joined = remote.map(r => {
      const key=String(r.id), edit=pending.get(key); pending.delete(key);
      if (!edit) clean.push(r);
      return r._del ? r : edit || r;
    });
    __pvAckRows(clean);
    localStorage.setItem(BIG, JSON.stringify([...joined,...pending.values()]));
  }
  pvEntryJoined = true;
}
function pvEntryAllows(user) {
  if (!window.PVDevice.entry) return true;
  const live = pvEntryRoster.get(String(user.id));
  // The historical UI normalizes the literal administrator login 'admin'.
  const name = u => u.role === 'admin' && u.username === 'admin' ? 'admin@paraveda.ma' : u.username;
  return !!live && !user._del && live.role === user.role && name(live) === name(user) &&
    live.password === user.password && String(live.agent || '') === String(user.agent || '');
}
