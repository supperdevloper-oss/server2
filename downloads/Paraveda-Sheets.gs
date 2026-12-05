/** @OnlyCurrentDoc */
// Bound Google Apps Script, V8. Add a NEW script file to the accounting workbook.
// Leave the existing Paraveda CRM menu/scripts alone. Run PV_Installer ONCE as
// the owner, with the orders tab selected and its original IMPORTDATA in A9.
// No web-app deployment, third-party proxy, public file, or CRM write.
function PV_Installer()   { pvOrdersRun_('install'); }
function PV_Actualiser()  { pvOrdersRun_('refresh'); }
function PV_Arreter()     { pvOrdersRun_('stop'); }
function PV_OrdersTimer() { pvOrdersRun_('timer'); }

function pvOrdersFail_(code) { throw new Error('PV_' + code); }
function pvOrdersCode_(error) {
  const message = String(error && error.message || '');
  return /^PV_[A-Z0-9_]+$/.test(message) ? message : 'PV_ACCES_OU_ECRITURE_SHEETS';
}
function pvOrdersKey_(formula) {
  // This is intentionally NOT a general URL fetcher. Don't follow a link in a
  // spreadsheet, import unexpected scopes, or forward a credential elsewhere.
  const m = /^=IMPORTDATA\(\s*"https:\/\/paraveda\.store\/api\.php\?([^\s"#]+)"\s*\)$/i.exec(formula.trim());
  if (!m) pvOrdersFail_('SELECTIONNER_ONGLET_AVEC_IMPORTDATA_EN_A9');
  const q = Object.create(null);
  m[1].split('&').forEach(part => {
    const p = /^(export|token|gscheck)=([\w.~-]+)$/.exec(part);
    if (!p || p[1] in q) pvOrdersFail_('LIEN_A9_INATTENDU');
    q[p[1]] = p[2];
  });
  if (q.export !== 'csv' || !/^[\w.~-]{16,200}$/.test(q.token || '')) pvOrdersFail_('LIEN_A9_INATTENDU');
  return q.token;
}
function pvOrdersRead_(key) {
  let r;
  try {
    r = UrlFetchApp.fetch('https://paraveda.store/api.php?export=csv', {
      method:'get', headers:{Accept:'text/csv', 'X-Sync-Token':key},
      followRedirects:false, validateHttpsCertificates:true, muteHttpExceptions:true
    });
  } catch (_) { pvOrdersFail_('CONNEXION_GOOGLE_HTTPS'); }
  const status = r.getResponseCode();
  if (status !== 200) {
    let denied;
    if (status === 403) { try { denied = JSON.parse(r.getContentText('UTF-8').slice(0, 2048)); } catch (_) {} }
    pvOrdersFail_('HTTP_' + status + (denied && denied.err === 'token' ? '_TOKEN' : ''));
  }
  const h = r.getHeaders(), ct = Object.keys(h).find(k => k.toLowerCase() === 'content-type');
  if (!/^(text\/(csv|plain)|application\/(csv|octet-stream))(\s*;|$)/i.test(String(h[ct] || ''))) pvOrdersFail_('HTTP_200_PAS_CSV');
  const text = r.getContentText('UTF-8').replace(/^\uFEFF/, '');
  if (!text.trim()) pvOrdersFail_('CSV_VIDE');
  if (text.length > 8 * 1024 * 1024) pvOrdersFail_('CSV_TROP_GRAND');
  // The existing PHP exporter quotes every field and terminates every row.
  if (text[0] !== '"' || !/"\r?\n$/.test(text)) pvOrdersFail_('CSV_INCOMPLET');
  return text;
}
function pvOrdersRows_(text, timezone) {
  let rows;
  try { rows = Utilities.parseCsv(text.replace(/\r?\n$/, ''), ','); }
  catch (_) { pvOrdersFail_('CSV_ILLISIBLE'); }
  if (!rows.length || rows.length > 40000 || rows.some(r => r.length !== 13)) pvOrdersFail_('CSV_13_COLONNES_ATTENDUES');
  const dates = new Map();
  return rows.map(row => row.map((s, i) => {
    if (typeof s !== 'string' || s.length > 49998) pvOrdersFail_('CELLULE_INVALIDE');
    // Keep actual date and numeric cells for the accounting formulas. An order
    // id, phone, or arbitrary numeric-looking remark is NOT a quantity/price.
    if (i < 2 && /^\d{4}-\d\d-\d\d$/.test(s)) {
      const day = new Date(s + 'T00:00:00Z');
      if (!Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === s) {
        if (!dates.has(s)) dates.set(s, Utilities.parseDate(s, timezone, 'yyyy-MM-dd'));
        return dates.get(s);
      }
    }
    if ((i === 9 || i === 10) && /^-?\d+(?:[.,]\d+)?$/.test(s)) {
      const n = Number(s.replace(',', '.')); if (Number.isFinite(n)) return n;
    }
    // Range.setValues must never execute CRM text as a spreadsheet formula.
    return /^[\s\u0000-\u001f\u200b]*[=+@'\-]/.test(s) ? "'" + s : s;
  }));
}
function pvOrdersRoom_(sheet, last) {
  const max = sheet.getMaxRows();
  if (max < last) sheet.insertRowsAfter(max, last - max);
}
function pvOrdersSpace_(target, oldCount, count) {
  if (target.getMaxColumns() < 13) pvOrdersFail_('COLONNES_A_M_REQUISES');
  const end = Math.min(target.getMaxRows(), 8 + count);
  const start = 9 + oldCount;
  if (!oldCount && !target.getRange(9, 2, 1, 12).isBlank()) pvOrdersFail_('ZONE_A9_M_OCCUPEE');
  const below = Math.max(10, start);
  if (end >= below && !target.getRange(below, 1, end - below + 1, 13).isBlank()) pvOrdersFail_('ZONE_A9_M_OCCUPEE');
  if (target.getRange(9, 1, end - 8, 13).isPartOfMerge()) pvOrdersFail_('CELLULES_FUSIONNEES');
  pvOrdersRoom_(target, 8 + count);
}
function pvOrdersStage_(cache, col, rows) {
  pvOrdersRoom_(cache, rows.length);
  // A:M and N:Z are two banks in a private helper tab of the same workbook.
  // Fully stage the inactive bank, THEN switch the one named range in A9.
  const block = cache.getRange(1, col, rows.length, 13);
  block.setNumberFormat('@');
  cache.getRange(1, col, rows.length, 2).setNumberFormat('yyyy-mm-dd');
  cache.getRange(1, col + 9, rows.length, 2).setNumberFormat('0.########');
  block.setValues(rows);
  SpreadsheetApp.flush();
  return block;
}
function pvOrdersFormula_(s) { return '=ARRAYFORMULA(' + s.name + ')'; }
function pvOrdersCheckDisplay_(a9) {
  // The first output cell is the creation date (or empty), never a Sheets error.
  if (/^#(?:N\/A|[A-ZÀ-Ÿ0-9_/]+[?!])$/i.test(a9.getDisplayValue())) pvOrdersFail_('AFFICHAGE_A9_IMPOSSIBLE');
}
function pvOrdersTab_(book, id) { return book.getSheets().find(sh => sh.getSheetId() === id); }
function pvOrdersNote_(a9, message) {
  const prefix = 'Paraveda CSV · ';
  if (!a9.getNote() || a9.getNote().startsWith(prefix)) a9.setNote(prefix + message);
}
function pvOrdersForgetTimer_(id) {
  if (!id) return;
  ScriptApp.getProjectTriggers().filter(t => t.getUniqueId() === id && t.getHandlerFunction() === 'PV_OrdersTimer')
    .forEach(t => ScriptApp.deleteTrigger(t));
}
function pvOrdersRun_(mode) {
  const lock = LockService.getDocumentLock();
  if (!lock) pvOrdersFail_('UTILISER_EXTENSIONS_APPS_SCRIPT');
  if (!lock.tryLock(5000)) { if (mode === 'timer') return; pvOrdersFail_('DEJA_EN_COURS'); }
  let a9, state, installed = false;
  try {
    const book = SpreadsheetApp.getActiveSpreadsheet();
    if (!book) pvOrdersFail_('UTILISER_EXTENSIONS_APPS_SCRIPT');
    // Private to this installing user + bound project; no key in source,
    // shared script properties, logs, trigger names or helper cells.
    const props = PropertiesService.getUserProperties(), slot = 'pvOrders15:' + book.getId();
    state = JSON.parse(props.getProperty(slot) || 'null');
    if (mode === 'stop') {
      if (state) {
        pvOrdersForgetTimer_(state.timer); props.deleteProperty(slot);
        const sh = pvOrdersTab_(book, state.target);
        if (sh && sh.getRange('A9').getFormula() === pvOrdersFormula_(state)) pvOrdersNote_(sh.getRange('A9'), 'PAUSE · ' + state.last);
      }
      console.log('PV_PAUSE'); return;
    }
    if (!state && mode !== 'install') { if (mode === 'timer') return; pvOrdersFail_('LANCER_PV_INSTALLER'); }
    const target = state ? pvOrdersTab_(book, state.target) : book.getActiveSheet();
    if (!target) pvOrdersFail_('ONGLET_INTROUVABLE');
    a9 = target.getRange('A9');
    const original = a9.getFormula();
    if (state && original !== pvOrdersFormula_(state)) pvOrdersFail_('A9_MODIFIEE');
    installed = !!state;
    const key = state ? state.key : pvOrdersKey_(original);
    const text = pvOrdersRead_(key);
    const stamp = Utilities.formatDate(new Date(), book.getSpreadsheetTimeZone(), 'yyyy-MM-dd HH:mm');
    const hash = Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, text, Utilities.Charset.UTF_8));
    if (!state) {
      const rows = pvOrdersRows_(text, book.getSpreadsheetTimeZone());
      pvOrdersSpace_(target, 0, rows.length);
      const uid = Utilities.getUuid().replace(/-/g, ''), name = 'PV_CMD_' + uid;
      let cache, timer;
      try {
        cache = book.insertSheet('PV_Cache_' + uid.slice(0, 12)); book.setActiveSheet(target); cache.hideSheet();
        const bank = pvOrdersStage_(cache, 1, rows);
        book.setNamedRange(name, bank);
        if (a9.getFormula() !== original) pvOrdersFail_('A9_MODIFIEE');
        timer = ScriptApp.newTrigger('PV_OrdersTimer').timeBased().everyMinutes(15).create();
        state = {name, target:target.getSheetId(), cache:cache.getSheetId(), timer:timer.getUniqueId(), key, hash, col:1, last:stamp, count:rows.length};
        props.setProperty(slot, JSON.stringify(state));
        a9.setFormula(pvOrdersFormula_(state)); SpreadsheetApp.flush();
        pvOrdersCheckDisplay_(a9);
        installed = true;
      } catch (err) {
        if (timer) pvOrdersForgetTimer_(timer.getUniqueId());
        props.deleteProperty(slot);
        if (state && a9.getFormula() === pvOrdersFormula_(state)) a9.setFormula(original);
        book.getNamedRanges().filter(n => n.getName() === name).forEach(n => n.remove());
        if (cache) book.deleteSheet(cache); // only the new tab from THIS failed install
        throw err;
      }
    } else {
      const link = book.getNamedRanges().find(n => n.getName() === state.name);
      const old = link && link.getRange(), cache = pvOrdersTab_(book, state.cache);
      if (!cache || !old || old.getSheet().getSheetId() !== state.cache || old.getRow() !== 1 ||
          ![1,14].includes(old.getColumn()) || old.getNumColumns() !== 13) pvOrdersFail_('CACHE_MODIFIE');
      if (hash !== state.hash || old.getNumRows() !== state.count || old.getColumn() !== state.col) {
        const rows = pvOrdersRows_(text, book.getSpreadsheetTimeZone());
        pvOrdersSpace_(target, old.getNumRows(), rows.length);
        const retired = cache.getRange(1, old.getColumn(), old.getNumRows(), 13);
        const next = pvOrdersStage_(cache, old.getColumn() === 1 ? 14 : 1, rows);
        if (a9.getFormula() !== original) pvOrdersFail_('A9_MODIFIEE');
        try {
          link.setRange(next); SpreadsheetApp.flush();
          pvOrdersCheckDisplay_(a9);
        } catch (err) { link.setRange(retired); SpreadsheetApp.flush(); throw err; }
        retired.clearContent(); // retired bank only, NEVER clear the user's rows or totals
        state.hash = hash; state.count = rows.length; state.col = next.getColumn();
      } else { pvOrdersCheckDisplay_(a9); }
      if (mode === 'install' && !ScriptApp.getProjectTriggers().some(t => t.getUniqueId() === state.timer && t.getHandlerFunction() === 'PV_OrdersTimer')) {
        state.timer = ScriptApp.newTrigger('PV_OrdersTimer').timeBased().everyMinutes(15).create().getUniqueId();
      }
      state.last = stamp; props.setProperty(slot, JSON.stringify(state));
    }
    pvOrdersNote_(a9, 'OK · ' + state.count + ' lignes · ' + stamp);
    console.log('PV_OK · ' + state.count + ' lignes · ' + stamp);
  } catch (err) {
    const code = pvOrdersCode_(err); // never relay a raw HTTP body, URL or write exception
    try {
      if (installed && a9 && a9.getFormula() === pvOrdersFormula_(state)) pvOrdersNote_(a9, code + ' · dernier succès : ' + state.last);
    } catch (_) {}
    throw new Error(code);
  } finally { lock.releaseLock(); }
}
