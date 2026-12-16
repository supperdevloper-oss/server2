/** @OnlyCurrentDoc */
/**
 * Paraveda CRM → Google Sheets (orders-only, CRM read-only)
 *
 * Safe add-on for an existing bound Apps Script project:
 * - All function/constant names are prefixed pvRO; there is no global onOpen().
 * - GETs ?export=orders with X-Sync-Token; it never sends a CRM write request.
 * - Writes only to a separate, script-owned CRM_COMMANDES_RO tab. Existing tabs
 *   (including CRM_COMMANDES and any IMPORTDATA sheet) are left untouched.
 * - Updates are manual. No time-based trigger/Cron is installed by this file.
 * - The endpoint and token are entered through a password dialog. The token is
 *   kept in the current user's User Properties, not in source, cells, or a URL.
 *
 * Add this as a separate .gs file, run pvROInstallMenu() once, then use the
 * Paraveda CRM · قراءة فقط menu. Confirm the trusted API domain before saving
 * a token. The token disclosed earlier should be rotated before use.
 */
const PVRO_TAB = 'CRM_COMMANDES_RO';
const PVRO_URL_PROP = 'pvro_api_url_v1';
const PVRO_TOKEN_PROP = 'pvro_api_token_v1';
const PVRO_OWNED_PROP = 'pvro_owned_orders_tab_v1';
const PVRO_MAX_ROWS = 50000;
const PVRO_COLUMNS = Object.freeze([
  'id','dateCreation','dateConfirmation','statut','remarques','idCmd','nom','telephone',
  'ville','adresse','qte','prix','produit','livraison','upsell','carousell','agent',
  'link','carosellFlag','originLead','commission','fees','livreur','tracking','dateExp',
  'dateLiv','motif'
]);
const PVRO_NUMERIC_KEYS = new Set(['qte','prix','upsell','commission','fees']);
const PVRO_LABELS = {
  id:'ID', dateCreation:'تاريخ الطلبية', dateConfirmation:'تاريخ التأكيد', statut:'الحالة',
  remarques:'ملاحظات', idCmd:'رقم الطلبية', nom:'الزبون', telephone:'الهاتف', ville:'المدينة',
  adresse:'العنوان', qte:'الكمية', prix:'الثمن', produit:'المنتوج', livraison:'Suivie',
  upsell:'UPSELL', carousell:'CAROUSELL', agent:'البنت', link:'الرابط', carosellFlag:'CAROSELL',
  originLead:'مصدر الليد', commission:'العمولة', fees:'FEES', livreur:'الموزع', tracking:'التتبع',
  dateExp:'تاريخ الإرسال', dateLiv:'تاريخ التوصيل', motif:'السبب'
};

// Run once from the Apps Script editor. This installs only an on-open menu
// trigger; it does not create a timer or any automatic data sync.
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

// Separate name avoids colliding with an existing onOpen() in the project.
function pvROOnOpen() {
  SpreadsheetApp.getUi().createMenu('🔗 Paraveda CRM · قراءة فقط')
    .addItem('⚙️ إعداد رابط CRM', 'pvROConfigure')
    .addItem('📋 جبد / حدّث الطلبيات', 'pvROPullOrders')
    .addSeparator()
    .addItem('🔐 نسيان بيانات الربط', 'pvROForgetAccess')
    .addToUi();
}

function pvROConfigure() {
  const url = PropertiesService.getUserProperties().getProperty(PVRO_URL_PROP) || '';
  const safeUrl = pvROHtml_(url);
  const html = HtmlService.createHtmlOutput(`<!doctype html>
<html><head><base target="_top"><meta charset="utf-8">
<style>
body{font:14px Arial,sans-serif;padding:18px;color:#172033}label{display:block;font-weight:700;margin:12px 0 5px}
input{box-sizing:border-box;width:100%;padding:10px;border:1px solid #cbd5e1;border-radius:7px}
button{margin-top:16px;padding:10px 16px;border:0;border-radius:7px;background:#17345e;color:white;font-weight:700;cursor:pointer}
#msg{margin-top:12px;white-space:pre-wrap;color:#334155}
small{color:#64748b}
</style></head><body>
<h3>إعداد قراءة الطلبيات</h3>
<p>السكريبت كيقرا الطلبيات فقط. تأكد من الدومين الرسمي ديال CRM قبل إدخال التوكن.</p>
<label for="endpoint">رابط API ديال CRM</label>
<input id="endpoint" type="url" value="${safeUrl}" placeholder="https://your-trusted-domain.example/api.php" autocomplete="off">
<label for="token">API token</label>
<input id="token" type="password" autocomplete="new-password" placeholder="دخّلو هنا فقط">
<small>ما تلصقش التوكن فالشيت أو فملف السكريبت أو فالشات.</small><br>
<button id="save" onclick="saveAccess()">حفظ الربط</button><div id="msg" role="status"></div>
<script>
function saveAccess(){
  const b=document.getElementById('save'),m=document.getElementById('msg');
  b.disabled=true;m.textContent='كنحفظ الإعدادات…';
  google.script.run.withSuccessHandler(function(){
    document.getElementById('token').value='';m.textContent='تسجل الربط. شغّل «جبد / حدّث الطلبيات».';b.disabled=false;
  }).withFailureHandler(function(){
    m.textContent='ما تقبلش الإعداد. راجع URL وجرّب من جديد؛ ما تشاركش التوكن.';b.disabled=false;
  }).pvROStoreAccess(document.getElementById('endpoint').value,document.getElementById('token').value);
}
</script></body></html>`).setWidth(470).setHeight(390);
  SpreadsheetApp.getUi().showModalDialog(html, 'إعداد Paraveda CRM');
}

// Called by the password dialog. The token is never returned to the browser or logged.
function pvROStoreAccess(endpoint, token) {
  const url = pvROValidateUrl_(endpoint);
  const key = String(token || '').trim();
  if (key.length < 16 || key.length > 500 || /[\r\n]/.test(key)) pvROFail_('BAD_TOKEN');
  PropertiesService.getUserProperties().setProperties({[PVRO_URL_PROP]:url,[PVRO_TOKEN_PROP]:key});
  return {ok:true};
}

function pvROForgetAccess() {
  const ui = SpreadsheetApp.getUi();
  if (ui.alert('نسيان الربط', 'غادي نحيد URL والتوكن المحفوظين لهاد الحساب فقط. نكمل؟', ui.ButtonSet.YES_NO) !== ui.Button.YES) return;
  const p = PropertiesService.getUserProperties();
  p.deleteProperty(PVRO_URL_PROP);p.deleteProperty(PVRO_TOKEN_PROP);
  pvROToast_('PV_ACCESS_REMOVED');
}

function pvROPullOrders() {
  try {
    const count = pvROPullOrders_();
    pvROToast_('PV_OK · ' + count + ' طلبية فـ' + PVRO_TAB);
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
    // Fetch and validate the complete response before touching any sheet.
    const payload = pvROFetchOrders_();
    if (payload.cols.length !== PVRO_COLUMNS.length ||
        !PVRO_COLUMNS.every((key, i) => payload.cols[i] === key)) pvROFail_('BAD_COLUMNS');
    const rows = payload.rows;
    if (!Array.isArray(rows) || rows.length === 0 || rows.length > PVRO_MAX_ROWS ||
        !rows.every(r => Array.isArray(r) && r.length === PVRO_COLUMNS.length && r.every(pvROValidCell_))) {
      pvROFail_('BAD_OR_EMPTY_ROWS_OLD_DATA_KEPT');
    }

    const ss = SpreadsheetApp.getActiveSpreadsheet();
    if (!ss) pvROFail_('NO_SPREADSHEET');
    const docProps = PropertiesService.getDocumentProperties();
    let sh = ss.getSheetByName(PVRO_TAB);
    const owned = docProps.getProperty(PVRO_OWNED_PROP) === '1';
    if (sh && !owned) pvROFail_('SHEET_EXISTS_NOT_OWNED');
    if (!sh) {
      sh = ss.insertSheet(PVRO_TAB);
      docProps.setProperty(PVRO_OWNED_PROP, '1');
    }

    const oldDataRows = Math.max(0, sh.getLastRow() - 1);
    // A sudden large drop can indicate a partial/server-side snapshot; retain the last copy.
    if (oldDataRows >= 10 && rows.length < Math.floor(oldDataRows * 0.5)) pvROFail_('SUSPICIOUS_ROW_DROP_OLD_DATA_KEPT');
    pvROEnsureGrid_(sh, Math.max(rows.length, oldDataRows) + 1, PVRO_COLUMNS.length);

    const header = PVRO_COLUMNS.map(key => PVRO_LABELS[key] || key);
    sh.getRange(1, 1, 1, PVRO_COLUMNS.length).setValues([header])
      .setFontWeight('bold').setBackground('#1f2937').setFontColor('#ffffff');
    if (sh.getFrozenRows() < 1) sh.setFrozenRows(1);

    const rowCount = Math.max(rows.length, oldDataRows);
    const matrix = Array.from({length:rowCount}, (_,ri) => {
      if (ri >= rows.length) return Array(PVRO_COLUMNS.length).fill('');
      return rows[ri].map((value, ci) => pvROCell_(PVRO_COLUMNS[ci], value));
    });
    const dataRange = sh.getRange(2, 1, rowCount, PVRO_COLUMNS.length);
    dataRange.setNumberFormat('@');
    dataRange.setValues(matrix);
    PVRO_COLUMNS.forEach((key, ci) => {
      if (PVRO_NUMERIC_KEYS.has(key)) sh.getRange(2, ci + 1, rowCount, 1).setNumberFormat('0.########');
    });
    return rows.length;
  } finally {
    lock.releaseLock();
  }
}

function pvROFetchOrders_() {
  const props = PropertiesService.getUserProperties();
  const endpoint = props.getProperty(PVRO_URL_PROP) || '';
  const token = props.getProperty(PVRO_TOKEN_PROP) || '';
  if (!endpoint || !token) pvROFail_('CONFIGURE_ACCESS_FIRST');

  let response;
  try {
    response = UrlFetchApp.fetch(endpoint + '?export=orders', {
      method:'get',
      headers:{'Accept':'application/json','X-Sync-Token':token},
      followRedirects:false,
      validateHttpsCertificates:true,
      muteHttpExceptions:true
    });
  } catch (_) { pvROFail_('CONNECTION'); }

  const status = response.getResponseCode();
  if (status !== 200) pvROFail_('HTTP_' + status);
  const headers = response.getHeaders();
  const contentTypeKey = Object.keys(headers).find(k => k.toLowerCase() === 'content-type');
  if (!/application\/json/i.test(String(headers[contentTypeKey] || ''))) pvROFail_('NOT_JSON');
  const text = response.getContentText('UTF-8');
  if (!text || text.length > 20 * 1024 * 1024) pvROFail_('BAD_RESPONSE_SIZE');
  let json;
  try { json = JSON.parse(text); } catch (_) { pvROFail_('BAD_JSON'); }
  if (!json || json.ok !== true || !Array.isArray(json.cols) || !Array.isArray(json.rows) ||
      typeof json.t !== 'number' || !Number.isFinite(json.t)) pvROFail_('API_REJECTED');
  return json;
}

function pvROValidCell_(value) {
  return value === null || typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value)) ||
    (typeof value === 'string' && value.length <= 49000);
}

function pvROCell_(key, value) {
  if (value === null || value === undefined) return '';
  if (typeof value === 'number') return Number.isFinite(value) ? value : '';
  if (typeof value === 'boolean') return value;
  if (typeof value !== 'string') return '';
  const text = value;
  if (PVRO_NUMERIC_KEYS.has(key) && /^[-+]?(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(text.trim())) {
    const number = Number(text.trim().replace(',', '.'));
    if (Number.isFinite(number)) return number;
  }
  // Keep untrusted CRM text as text; never execute it as a Sheets formula.
  return /^[\s\u0000-\u001f\u200b]*[=+\-@']/.test(text) ? "'" + text : text;
}

function pvROEnsureGrid_(sheet, requiredRows, requiredCols) {
  const maxRows = sheet.getMaxRows(), maxCols = sheet.getMaxColumns();
  if (maxRows < requiredRows) sheet.insertRowsAfter(maxRows, requiredRows - maxRows);
  if (maxCols < requiredCols) sheet.insertColumnsAfter(maxCols, requiredCols - maxCols);
}

function pvROValidateUrl_(value) {
  const url = String(value || '').trim();
  const match = /^https:\/\/([A-Za-z0-9.-]+)(?:\/[A-Za-z0-9._~-]+)*\/api\.php$/i.exec(url);
  if (!match || !/^(?!-)[A-Za-z0-9-]+(?:\.(?!-)[A-Za-z0-9-]+)*$/.test(match[1])) pvROFail_('BAD_ENDPOINT');
  // The supplied script and the earlier sheet formula named different hosts.
  // Fail closed to those known domains until the user confirms the official host.
  const host = match[1].toLowerCase();
  if (!['paraveda.store','dkhol.xyz'].includes(host)) pvROFail_('UNCONFIRMED_DOMAIN');
  return url;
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

function pvROHtml_(value) {
  return String(value || '').replace(/&/g,'&amp;').replace(/</g,'&lt;')
    .replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/'/g,'&#39;');
}
