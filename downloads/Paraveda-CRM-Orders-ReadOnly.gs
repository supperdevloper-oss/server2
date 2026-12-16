/** @OnlyCurrentDoc */
/**
 * Paraveda CRM → existing Google Sheet, same tab (A9:M), read-only CRM access.
 *
 * - Fixed API endpoint: https://paraveda.store/api.php?export=csv
 * - Sends the API token only in X-Sync-Token; it never writes to the CRM.
 * - Writes the 13-column CSV snapshot into A9:M on the selected existing orders
 *   tab. It does not create, rename, or delete any sheet.
 * - Manual refresh only. No time-based trigger/Cron is created.
 * - The old IMPORTDATA formula is used only to identify the correct tab. Its
 *   embedded token is never reused, stored, logged, or sent.
 *
 * Add as a separate .gs file. Select the original tab with the A9 error, choose
 * “📌 تحديد شيت الطلبيات الحالية (A9)” once, save a NEW rotated token, then
 * refresh orders from the menu. This replaces the broken A9 formula with data
 * only after a complete, valid API response has been received.
 */
const PVRO_ENDPOINT = 'https://paraveda.store/api.php?export=csv';
const PVRO_START_ROW = 9;
const PVRO_HEADER_ROW = 8;
const PVRO_WIDTH = 13;
const PVRO_MAX_ROWS = 40000;
const PVRO_TOKEN_PROP = 'pvro_api_token_v1';
const PVRO_TARGET_PROP = 'pvro_a9_target_sheet_id_v1';
const PVRO_LAST_ROWS_PROP = 'pvro_a9_last_rows_v1';
// Used only for the optional, confirmed cleanup of the prior read-only mirror tab.
const PVRO_OLD_TAB = 'CRM_COMMANDES_RO';
const PVRO_OLD_OWNED_PROP = 'pvro_owned_orders_tab_v1';

// One-time menu setup. The installed trigger is on-open only, never time-based.
function pvROInstallMenu() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) pvROFail_('NO_SPREADSHEET');
  const hasMenuTrigger = ScriptApp.getProjectTriggers().some(t =>
    t.getHandlerFunction() === 'pvROOnOpen' &&
    t.getEventType() === ScriptApp.EventType.ON_OPEN &&
    (!t.getTriggerSourceId || t.getTriggerSourceId() === ss.getId())
  );
  if (!hasMenuTrigger) ScriptApp.newTrigger('pvROOnOpen').forSpreadsheet(ss).onOpen().create();
  pvROOnOpen();
}

function pvROOnOpen() {
  SpreadsheetApp.getUi().createMenu('🔗 Paraveda CRM · نفس الشيت')
    .addItem('📌 تحديد شيت الطلبيات الحالية (A9)', 'pvROSelectCurrentSheet')
    .addItem('🔐 إعداد التوكن الجديد', 'pvROConfigure')
    .addItem('📥 جبد / حدّث الطلبيات في A9', 'pvROPullOrders')
    .addSeparator()
    .addItem('🧹 حذف التبويب المساعد القديم (اختياري)', 'pvRORemoveLegacyMirror')
    .addItem('🔐 نسيان التوكن المحفوظ', 'pvROForgetAccess')
    .addToUi();
}

// Run while the original sheet containing the A8:M8 headers and A9 error is active.
function pvROSelectCurrentSheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss && ss.getActiveSheet();
  if (!sh) pvROFail_('NO_SPREADSHEET');
  if (!pvROValidHeaders_(sh)) pvROFail_('NOT_THE_ORDERS_TAB');

  const props = PropertiesService.getDocumentProperties();
  if (Number(props.getProperty(PVRO_TARGET_PROP) || 0) === sh.getSheetId()) {
    pvROToast_('PV_TARGET_ALREADY_SELECTED · ' + sh.getName());
    return sh.getName();
  }
  const formula = sh.getRange(PVRO_START_ROW, 1).getFormula();
  if (formula && !pvROIsLegacyCsvFormula_(formula)) pvROFail_('A9_HAS_ANOTHER_FORMULA');

  props.setProperty(PVRO_TARGET_PROP, String(sh.getSheetId()));
  props.deleteProperty(PVRO_LAST_ROWS_PROP);
  pvROToast_('PV_TARGET_SELECTED · ' + sh.getName());
  return sh.getName();
}

function pvROConfigure() {
  const html = HtmlService.createHtmlOutput(`<!doctype html>
<html><head><base target="_top"><meta charset="utf-8">
<style>
body{font:14px Arial,sans-serif;padding:18px;color:#172033}label{display:block;font-weight:700;margin:12px 0 5px}
input{box-sizing:border-box;width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:7px}
button{margin-top:16px;padding:10px 16px;border:0;border-radius:7px;background:#17345e;color:white;font-weight:700;cursor:pointer}
#msg{margin-top:12px;white-space:pre-wrap;color:#334155}small{color:#64748b}
</style></head><body>
<h3>ربط قراءة الطلبيات</h3>
<p>الرابط ثابت على paraveda.store. التوكن كيتخزن لحسابك فقط وما كيمشيش داخل الرابط.</p>
<label for="endpoint">API endpoint</label>
<input id="endpoint" type="url" value="${PVRO_ENDPOINT}" readonly>
<label for="token">API token الجديد بعد التدوير</label>
<input id="token" type="password" autocomplete="new-password" placeholder="دخّلو هنا فقط">
<small>ما تلصقش التوكن فـA9 أو فالكود أو فالشات.</small><br>
<button id="save" onclick="saveAccess()">حفظ التوكن</button><div id="msg" role="status"></div>
<script>
function saveAccess(){
  const b=document.getElementById('save'),m=document.getElementById('msg');
  b.disabled=true;m.textContent='كنحفظ التوكن…';
  google.script.run.withSuccessHandler(function(){
    document.getElementById('token').value='';m.textContent='تسجل التوكن. دابا اختار «جبد / حدّث الطلبيات في A9».';b.disabled=false;
  }).withFailureHandler(function(){
    m.textContent='ما تقبلش التوكن؛ راجع الطول وجرّب من جديد. ما تشاركوش.';b.disabled=false;
  }).pvROStoreAccess(document.getElementById('token').value);
}
</script></body></html>`).setWidth(470).setHeight(390);
  SpreadsheetApp.getUi().showModalDialog(html, 'Paraveda CRM · قراءة فقط');
}

// The token is never returned to the dialog, a cell, a URL, or a log.
function pvROStoreAccess(token) {
  const key = String(token || '').trim();
  if (key.length < 16 || key.length > 500 || /[\r\n]/.test(key)) pvROFail_('BAD_TOKEN');
  PropertiesService.getUserProperties().setProperty(PVRO_TOKEN_PROP, key);
  return {ok:true};
}

function pvROForgetAccess() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('نسيان التوكن', 'غادي نحيد التوكن المحفوظ لهاد الحساب فقط. نكمل؟', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  PropertiesService.getUserProperties().deleteProperty(PVRO_TOKEN_PROP);
  pvROToast_('PV_ACCESS_REMOVED');
}

// Deletes only the auxiliary tab created by the earlier version, and only after confirmation.
function pvRORemoveLegacyMirror() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const props = PropertiesService.getDocumentProperties();
  if (props.getProperty(PVRO_OLD_OWNED_PROP) !== '1') pvROFail_('OLD_TAB_NOT_OWNED');
  const sh = ss.getSheetByName(PVRO_OLD_TAB);
  if (!sh) {
    props.deleteProperty(PVRO_OLD_OWNED_PROP);
    pvROToast_('PV_OLD_TAB_NOT_FOUND');
    return;
  }
  const ui = SpreadsheetApp.getUi();
  const answer = ui.alert('حذف التبويب المساعد القديم',
    'غادي نحذف غير CRM_COMMANDES_RO اللي أنشأه السكريبت السابق. التبويب الأصلي وA9 ما غادي نمسهمش. نكمل؟',
    ui.ButtonSet.YES_NO);
  if (answer !== ui.Button.YES) return;
  ss.deleteSheet(sh);
  props.deleteProperty(PVRO_OLD_OWNED_PROP);
  pvROToast_('PV_OLD_TAB_REMOVED');
}

function pvROPullOrders() {
  try {
    const count = pvROPullOrders_();
    pvROToast_('PV_OK · ' + count + ' طلبية رجعات فـA9:M');
    return count;
  } catch (err) {
    const code = pvROCode_(err);
    pvROToast_(code);
    throw new Error(code);
  }
}

function pvROPullOrders_() {
  const lock = LockService.getDocumentLock();
  if (!lock || !lock.tryLock(5000)) pvROFail_('BUSY');
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) pvROFail_('NO_SPREADSHEET');
    const docProps = PropertiesService.getDocumentProperties();
    const targetId = Number(docProps.getProperty(PVRO_TARGET_PROP) || 0);
    if (!targetId) pvROFail_('SELECT_ORDERS_TAB_FIRST');
    const sh = ss.getSheets().find(s => s.getSheetId() === targetId);
    if (!sh) pvROFail_('TARGET_TAB_NOT_FOUND');
    if (!pvROValidHeaders_(sh)) pvROFail_('ORDERS_HEADERS_CHANGED');

    const lastRowsProp = docProps.getProperty(PVRO_LAST_ROWS_PROP);
    const anchorFormula = sh.getRange(PVRO_START_ROW, 1).getFormula();
    if (lastRowsProp === null && anchorFormula && !pvROIsLegacyCsvFormula_(anchorFormula)) {
      pvROFail_('A9_CHANGED_BEFORE_FIRST_SYNC');
    }
    const oldRows = lastRowsProp === null ? pvROCountExistingRows_(sh) : pvROStoredRowCount_(lastRowsProp);

    // Fetch + parse + validate the complete snapshot before changing the sheet.
    const rawRows = pvROFetchCsvRows_();
    if (oldRows >= 10 && rawRows.length < Math.floor(oldRows * 0.5)) pvROFail_('SUSPICIOUS_ROW_DROP_OLD_DATA_KEPT');
    const writeRows = Math.max(rawRows.length, oldRows);
    pvROEnsureGrid_(sh, PVRO_START_ROW + writeRows - 1, PVRO_WIDTH);

    const timezone = ss.getSpreadsheetTimeZone();
    const matrix = rawRows.map(row => row.map((value, col) => pvROCell_(value, col, timezone)));
    while (matrix.length < writeRows) matrix.push(Array(PVRO_WIDTH).fill(''));

    const range = sh.getRange(PVRO_START_ROW, 1, writeRows, PVRO_WIDTH);
    range.setNumberFormat('@');
    range.setValues(matrix);
    docProps.setProperty(PVRO_LAST_ROWS_PROP, String(rawRows.length));
    sh.getRange(PVRO_START_ROW, 1, writeRows, 2).setNumberFormat('yyyy-mm-dd');
    sh.getRange(PVRO_START_ROW, 10, writeRows, 2).setNumberFormat('0.########');
    SpreadsheetApp.flush();
    return rawRows.length;
  } finally {
    lock.releaseLock();
  }
}

function pvROFetchCsvRows_() {
  const token = PropertiesService.getUserProperties().getProperty(PVRO_TOKEN_PROP) || '';
  if (!token) pvROFail_('CONFIGURE_TOKEN_FIRST');

  let response;
  try {
    response = UrlFetchApp.fetch(PVRO_ENDPOINT, {
      method:'get',
      headers:{'Accept':'text/csv','X-Sync-Token':token},
      followRedirects:false,
      validateHttpsCertificates:true,
      muteHttpExceptions:true
    });
  } catch (_) { pvROFail_('CONNECTION'); }

  const status = response.getResponseCode();
  if (status !== 200) pvROFail_('HTTP_' + status);
  const headers = response.getHeaders();
  const ctKey = Object.keys(headers).find(k => k.toLowerCase() === 'content-type');
  if (!/^(text\/(csv|plain)|application\/(csv|octet-stream))(\s*;|$)/i.test(String(headers[ctKey] || ''))) {
    pvROFail_('HTTP_200_NOT_CSV');
  }
  let text = response.getContentText('UTF-8').replace(/^\uFEFF/, '');
  if (!text.trim()) pvROFail_('CSV_EMPTY_OLD_DATA_KEPT');
  if (text.length > 8 * 1024 * 1024) pvROFail_('CSV_TOO_LARGE');
  // The official exporter quotes every field and ends each complete row with a newline.
  if (text[0] !== '"' || !/"\r?\n$/.test(text)) pvROFail_('CSV_PARTIAL_OLD_DATA_KEPT');

  let rows;
  try { rows = Utilities.parseCsv(text.replace(/\r?\n$/, ''), ','); }
  catch (_) { pvROFail_('CSV_UNREADABLE_OLD_DATA_KEPT'); }
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > PVRO_MAX_ROWS ||
      !rows.every(r => Array.isArray(r) && r.length === PVRO_WIDTH &&
        r.every(v => typeof v === 'string' && v.length <= 49000))) {
    pvROFail_('CSV_BAD_ROWS_OLD_DATA_KEPT');
  }
  return rows;
}

// Confirms the intended sheet using its visible A8:M8 headings and old A9 formula.
// The token in that old formula is never extracted or reused.
function pvROSelectFormulaShape_(formula) {
  const f = String(formula || '').trim();
  return /^=IMPORTDATA\(\s*"https:\/\/paraveda\.store\/api\.php\?(?=[^"]*export=csv(?:&|"))(?=[^"]*(?:\?|&)token=[A-Za-z0-9._~-]{16,500}(?:&|"))[^"]*"\s*\)$/i.test(f);
}
function pvROIsLegacyCsvFormula_(formula) { return pvROSelectFormulaShape_(formula); }

function pvROValidHeaders_(sheet) {
  const values = sheet.getRange(PVRO_HEADER_ROW, 1, 1, PVRO_WIDTH).getDisplayValues()[0];
  if (!values || values.length !== PVRO_WIDTH) return false;
  const normalize = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
  const headers = values.map(normalize);
  const allowed = [
    ['date'], ['date'], ['confirmation'], ['remarques'], ['id'], ['nomprenom'],
    ['telephone'], ['ville'], ['adress','adresse'], ['qte','quantite'], ['prix'], ['produit'], ['suivie','livraison']
  ];
  return headers.every((value, i) => allowed[i].includes(value));
}

function pvROCountExistingRows_(sheet) {
  const lastRow = Math.min(sheet.getLastRow(), PVRO_START_ROW + PVRO_MAX_ROWS - 1);
  if (lastRow < PVRO_START_ROW) return 0;
  const values = sheet.getRange(PVRO_START_ROW, 1, lastRow - PVRO_START_ROW + 1, PVRO_WIDTH).getDisplayValues();
  let lastData = -1;
  values.forEach((row, ri) => {
    const hasData = row.some((value, ci) => {
      const cell = String(value || '').trim();
      if (!cell) return false;
      return !(ri === 0 && ci === 0 && /^#REF!$/i.test(cell));
    });
    if (hasData) lastData = ri;
  });
  return lastData + 1;
}

function pvROStoredRowCount_(value) {
  const text = String(value || '');
  if (!/^\d+$/.test(text)) pvROFail_('BAD_SAVED_ROW_COUNT');
  const n = Number(text);
  if (!Number.isSafeInteger(n) || n < 0 || n > PVRO_MAX_ROWS) pvROFail_('BAD_SAVED_ROW_COUNT');
  return n;
}

function pvROCell_(value, col, timezone) {
  const text = String(value == null ? '' : value);
  if (col < 2 && /^\d{4}-\d{2}-\d{2}$/.test(text)) {
    const day = new Date(text + 'T00:00:00Z');
    if (!Number.isNaN(day.getTime()) && day.toISOString().slice(0, 10) === text) {
      try { return Utilities.parseDate(text, timezone, 'yyyy-MM-dd'); } catch (_) {}
    }
  }
  if ((col === 9 || col === 10) && /^-?\d+(?:[.,]\d+)?$/.test(text.trim())) {
    const n = Number(text.trim().replace(',', '.'));
    if (Number.isFinite(n)) return n;
  }
  // CRM-provided text must stay text, not become a Google Sheets formula.
  return /^[\s\u0000-\u001f\u200b]*[=+@'\-]/.test(text) ? "'" + text : text;
}

function pvROEnsureGrid_(sheet, requiredRows, requiredCols) {
  const maxRows = sheet.getMaxRows(), maxCols = sheet.getMaxColumns();
  if (maxRows < requiredRows) sheet.insertRowsAfter(maxRows, requiredRows - maxRows);
  if (maxCols < requiredCols) sheet.insertColumnsAfter(maxCols, requiredCols - maxCols);
}

function pvROToast_(message) {
  try { SpreadsheetApp.getActiveSpreadsheet().toast(message, 'Paraveda CRM', 6); } catch (_) {}
  Logger.log(message);
}

function pvROCode_(err) {
  const message = String(err && err.message || '');
  return /^PV_[A-Z0-9_]+$/.test(message) ? message : 'PV_UNKNOWN';
}

function pvROFail_(code) { throw new Error('PV_' + code); }
