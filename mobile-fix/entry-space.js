// Called before installing the page-local Storage methods. A native fallback
// must not read the inaccessible original DB, even if it reopens tomorrow.
async function pvBootEntry(start) {
  let choice = pvEntryChoice();
  if (!choice) {
    try { await start(null, false); return; }
    catch (err) {
      if (!['db-unavailable', 'incomplete-queue'].includes(err?.message)) throw err;
      // A concurrent new tab may already have established a workspace.
      choice = pvEntryChoice() || err.message;
    }
  }
  const creating = pvEntryChoice() === null;
  try { await start(choice, creating); }
  catch (err) {
    // Try the other durable backend only BEFORE a workspace has ever been
    // claimed. A temporarily inaccessible active queue is never superseded.
    if (creating && err.message === 'new-backend-denied' && pvEntryChoice() === null) try {
      await start(pvEntryIsDB(choice) ? 'incomplete-native' : 'db-separate', true); return;
    } catch {}
    throw Error('entry-unavailable');
  }
}
