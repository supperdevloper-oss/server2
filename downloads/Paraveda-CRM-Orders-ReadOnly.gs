/** @OnlyCurrentDoc */
/**
 * ONE manual command for the original orders tab (A9:M).
 * Endpoint is fixed to the official paraveda.store CSV exporter.
 * CRM is read-only: the token is sent as X-Sync-Token, never in the URL.
 * This file creates NO menu, NO sheet, and NO timer. It removes only the
 * previous helper's installable menu trigger (pvROOnOpen), leaving the CRM's
 * original Paraveda CRM menu and every other trigger untouched.
 *
 * Replace the contents of the previous helper file with this entire file.
 * Select the original orders tab (COMONDES), then run pvROSyncOrders from the
 * Apps Script function dropdown. A password dialog takes/reuses the token and
 * the complete CSV is written into that same tab, beginning at A9.
 */
const PVRO_ENDPOINT = 'https://paraveda.store/api.php?export=csv';
const PVRO_START_ROW = 9;
const PVRO_HEADER_ROW = 8;
const PVRO_WIDTH = 13;
const PVRO_MAX_ROWS = 40000;
const PVRO_TOKEN_PROP = 'pvro_api_token_v1';
const PVRO_LAST_ROWS_PROP = 'pvro_a9_last_rows_v1';
const PVRO_MENU_TRIGGER_HANDLER = 'pvROOnOpen';

// The only function the user needs to run. No extra menu is installed.
function pvROSyncOrders() {
  pvRORemovePreviousMenuTrigger_();

  const ss = SpreadsheetApp.getActiveSpreadsheet();
  const sh = ss && ss.getActiveSheet();
  if (!sh) pvROFail_('NO_SPREADSHEET');
  if (!pvROValidOrdersTab_(sh)) pvROFail_('SELECT_COMONDES_ORDERS_TAB');
  if (!pvROSafeA9_(sh)) pvROFail_('A9_HAS_DIFFERENT_FORMULA');

  const sheetId = sh.getSheetId();
  const html = HtmlService.createHtmlOutput(`<!doctype html>
<html><head><base target="_top"><meta charset="utf-8">
<style>
body{font:14px Arial,sans-serif;padding:18px;color:#172033}
label{display:block;font-weight:700;margin:12px 0 5px}
input{box-sizing:border-box;width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:7px}
button{margin-top:16px;padding:10px 16px;border:0;border-radius:7px;background:#17345e;color:#fff;font-weight:700;cursor:pointer}
button:disabled{opacity:.6;cursor:wait}#msg{margin-top:12px;white-space:pre-wrap;color:#334155}
small{color:#64748b}
</style></head><body>
<h3>رجوع الطلبيات للشيت الأصلي</h3>
<p>الوجهة: <b>${pvROHtml_(sh.getName())}!A9:M</b><br>API الرسمي: <b>paraveda.store</b></p>
<label for="token">توكن جديد بعد التدوير (اختياري إذا سبق حفظتيه)</label>
<input id="token" type="password" autocomplete="new-password" placeholder="لصق التوكن الجديد هنا فقط">
<small>إلا كان توكن صحيح محفوظ، خليه خاوي. ما تلصقوش فالكود أو فالخلايا أو فالشات.</small><br>
<button id="run" onclick="syncOrders()">جبد الطلبيات فهاد الشيت</button>
<div id="msg" role="status">ما غادي يتبدل A9 حتى يوصل رد كامل وصالح.</div>
<script>
function syncOrders(){
  const b=document.getElementById('run'),m=document.getElementById('msg');
  b.disabled=true;m.textContent='كنجيب الطلبيات…';
  google.script.run.withSuccessHandler(function(result){
    m.textContent='نجح التحديث: '+result.count+' طلبية فالشيت الأصلي.';
    document.getElementById('token').value='';b.disabled=false;
  }).withFailureHandler(function(error){
    const message=String(error&&error.message||'PV_UNKNOWN').replace(/^Error:\\s*/,'');
    m.textContent='ما تبدلات حتى خلية. رمز الخطأ: '+message;
    b.disabled=false;
  }).pvROSyncFromDialog(document.getElementById('token').value,${sheetId});
}
</script></body></html>`).setWidth(470).setHeight(390);
  SpreadsheetApp.getUi().showModalDialog(html, 'Paraveda CRM · تحديث الطلبيات');
}

// HTML dialog callback. Use a new password here only when replacing the saved token.
function pvROSyncFromDialog(token, sheetId) {
  const entered = String(token || '').trim();
  if (entered) {
    if (entered.length < 16 || entered.length > 500 || /[\r\n]/.test(entered)) pvROFail_('BAD_TOKEN');
    PropertiesService.getUserProperties().setProperty(PVRO_TOKEN_PROP, entered);
  }
  return {count:pvROWriteCurrentOrders_(Number(sheetId))};
}

function pvROWriteCurrentOrders_(sheetId) {
  const lock = LockService.getDocumentLock();
  if (!lock || !lock.tryLock(5000)) pvROFail_('BUSY');
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) pvROFail_('NO_SPREADSHEET');
    const sh = ss.getSheets().find(s => s.getSheetId() === sheetId);
    if (!sh || !pvROValidOrdersTab_(sh)) pvROFail_('ORDERS_TAB_CHANGED');
    if (!pvROSafeA9_(sh)) pvROFail_('A9_HAS_DIFFERENT_FORMULA');

    const stored = PropertiesService.getDocumentProperties().getProperty(PVRO_LAST_ROWS_PROP);
    const oldRows = stored === null ? pvROCountExistingRows_(sh) : pvROStoredRowCount_(stored);

    // Finish network fetch, CSV parsing, and validation before the first sheet write.
    const rows = pvROFetchOrders_();
    if (oldRows >= 10 && rows.length < Math.floor(oldRows * 0.5)) pvROFail_('SUSPICIOUS_ROW_DROP_OLD_DATA_KEPT');
    const writeRows = Math.max(rows.length, oldRows);
    const requiredLastRow = PVRO_START_ROW + writeRows - 1;
    pvROEnsureGrid_(sh, requiredLastRow, PVRO_WIDTH);

    const timezone = ss.getSpreadsheetTimeZone();
    const values = rows.map(row => row.map((value, col) => pvROCell_(value, col, timezone)));
    while (values.length < writeRows) values.push(Array(PVRO_WIDTH).fill(''));

    // Only the A:M order-data block is written; other columns/tabs remain untouched.
    const block = sh.getRange(PVRO_START_ROW, 1, writeRows, PVRO_WIDTH);
    block.setNumberFormat('@');
    block.setValues(values);
    PropertiesService.getDocumentProperties().setProperty(PVRO_LAST_ROWS_PROP, String(rows.length));
    sh.getRange(PVRO_START_ROW, 1, writeRows, 2).setNumberFormat('yyyy-mm-dd');
    sh.getRange(PVRO_START_ROW, 10, writeRows, 2).setNumberFormat('0.########');
    SpreadsheetApp.flush();
    return rows.length;
  } finally {
    lock.releaseLock();
  }
}

function pvROFetchOrders_() {
  const token = PropertiesService.getUserProperties().getProperty(PVRO_TOKEN_PROP) || '';
  if (!token) pvROFail_('ENTER_NEW_TOKEN_IN_DIALOG');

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
  const typeKey = Object.keys(headers).find(k => k.toLowerCase() === 'content-type');
  if (!/^(text\/(csv|plain)|application\/(csv|octet-stream))(\s*;|$)/i.test(String(headers[typeKey] || ''))) {
    pvROFail_('HTTP_200_NOT_CSV');
  }
  const text = response.getContentText('UTF-8').replace(/^\uFEFF/, '');
  if (!text.trim()) pvROFail_('CSV_EMPTY_OLD_DATA_KEPT');
  if (text.length > 8 * 1024 * 1024) pvROFail_('CSV_TOO_LARGE');
  // The official exporter quotes every field and terminates a complete snapshot with a newline.
  if (text[0] !== '"' || !/"\r?\n$/.test(text)) pvROFail_('CSV_PARTIAL_OLD_DATA_KEPT');

  let rows;
  try { rows = Utilities.parseCsv(text.replace(/\r?\n$/, ''), ','); }
  catch (_) { pvROFail_('CSV_UNREADABLE_OLD_DATA_KEPT'); }
  if (!Array.isArray(rows) || rows.length === 0 || rows.length > PVRO_MAX_ROWS ||
      !rows.every(row => Array.isArray(row) && row.length === PVRO_WIDTH &&
        row.every(value => typeof value === 'string' && value.length <= 49000))) {
    pvROFail_('CSV_BAD_ROWS_OLD_DATA_KEPT');
  }
  return rows;
}

function pvROValidOrdersTab_(sheet) {
  const values = sheet.getRange(PVRO_HEADER_ROW, 1, 1, PVRO_WIDTH).getDisplayValues()[0];
  if (!values || values.length !== PVRO_WIDTH) return false;
  const clean = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
  const actual = values.map(clean);
  const allowed = [
    ['date'], ['date'], ['confirmation'], ['remarques'], ['id'], ['nomprenom'], ['telephone'],
    ['ville'], ['adress','adresse'], ['qte','quantite'], ['prix'], ['produit'], ['suivie','livraison']
  ];
  return actual.every((value, i) => allowed[i].includes(value));
}

// Accept only the broken original IMPORTDATA formula or an empty A9 on the verified orders tab.
// Never read, extract, store, or send a token found in that formula.
function pvROSafeA9_(sheet) {
  const formula = String(sheet.getRange(PVRO_START_ROW, 1).getFormula() || '').trim();
  if (!formula) return true;
  return /^=IMPORTDATA\(\s*"https:\/\/paraveda\.store\/api\.php\?(?=[^"]*export=csv(?:&|"))(?=[^"]*(?:\?|&)token=[A-Za-z0-9._~-]{16,500}(?:&|"))[^"]*"\s*\)$/i.test(formula);
}

function pvROCountExistingRows_(sheet) {
  const lastRow = Math.min(sheet.getLastRow(), PVRO_START_ROW + PVRO_MAX_ROWS - 1);
  if (lastRow < PVRO_START_ROW) return 0;
  const displayed = sheet.getRange(PVRO_START_ROW, 1, lastRow - PVRO_START_ROW + 1, PVRO_WIDTH).getDisplayValues();
  let last = -1;
  displayed.forEach((row, rowIndex) => {
    const hasValue = row.some((value, colIndex) => {
      const cell = String(value || '').trim();
      return cell !== '' && !(rowIndex === 0 && colIndex === 0 && /^#REF!$/i.test(cell));
    });
    if (hasValue) last = rowIndex;
  });
  return last + 1;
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
    const date = new Date(text + 'T00:00:00Z');
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === text) {
      try { return Utilities.parseDate(text, timezone, 'yyyy-MM-dd'); } catch (_) {}
    }
  }
  if ((col === 9 || col === 10) && /^-?\d+(?:[.,]\d+)?$/.test(text.trim())) {
    const number = Number(text.trim().replace(',', '.'));
    if (Number.isFinite(number)) return number;
  }
  // CRM text is data, never a Sheets formula. Preserve phone IDs/leading zeros as text.
  return /^[\s\u0000-\u001f\u200b]*[=+@'\-]/.test(text) ? "'" + text : text;
}

function pvROEnsureGrid_(sheet, requiredRows, requiredCols) {
  if (sheet.getMaxRows() < requiredRows) sheet.insertRowsAfter(sheet.getMaxRows(), requiredRows - sheet.getMaxRows());
  if (sheet.getMaxColumns() < requiredCols) sheet.insertColumnsAfter(sheet.getMaxColumns(), requiredCols - sheet.getMaxColumns());
}

function pvRORemovePreviousMenuTrigger_() {
  ScriptApp.getProjectTriggers()
    .filter(trigger => trigger.getHandlerFunction() === PVRO_MENU_TRIGGER_HANDLER)
    .forEach(trigger => ScriptApp.deleteTrigger(trigger));
}

function pvROHtml_(value) {
  return String(value || '').replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}

function pvROFail_(code) { throw new Error('PV_' + code); }
