/** @OnlyCurrentDoc */
/**
 * One manual copy: CRM_COMMANDES (the populated CRM cache) → COMONDES!A9:M.
 *
 * The CRM orders are already present in the existing CRM_COMMANDES tab in the
 * user's workbook. The direct API helper returned HTTP 403, so this version
 * avoids a second API request and copies the exact 13 columns the old main
 * IMPORTDATA formula displayed. It does not add/delete tabs, menus, or triggers;
 * it does not write to the CRM. Only run pvROCopyOrdersToMain when COMONDES is
 * the sheet containing the order headers in row 8.
 */
const PVRO_SOURCE_TAB = 'CRM_COMMANDES';
const PVRO_TARGET_TAB = 'COMONDES';
const PVRO_SOURCE_FIRST_ROW = 2;
const PVRO_TARGET_FIRST_ROW = 9;
const PVRO_HEADER_ROW = 8;
const PVRO_WIDTH = 13;
const PVRO_MAX_ROWS = 40000;
const PVRO_LAST_ROWS_PROP = 'pvro_copy_to_comondes_last_rows_v1';

// The only function to run. Copies source columns B:N to the original A9:M.
function pvROCopyOrdersToMain() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) pvROFail_('NO_SPREADSHEET');
  const source = ss.getSheetByName(PVRO_SOURCE_TAB);
  const target = ss.getSheetByName(PVRO_TARGET_TAB);
  if (!source) pvROFail_('CRM_COMMANDES_TAB_NOT_FOUND');
  if (!target) pvROFail_('COMONDES_TAB_NOT_FOUND');
  if (!pvROValidMainHeaders_(target)) pvROFail_('COMONDES_HEADERS_NOT_MATCHED');
  if (!pvROSafeA9_(target)) pvROFail_('A9_HAS_DIFFERENT_FORMULA');
  if (String(source.getRange(1, 1).getDisplayValue() || '').trim().toLowerCase() !== 'id') {
    pvROFail_('CRM_COMMANDES_HEADERS_NOT_MATCHED');
  }

  const lastSourceRow = source.getLastRow();
  if (lastSourceRow < PVRO_SOURCE_FIRST_ROW) pvROFail_('CRM_COMMANDES_HAS_NO_ORDERS');
  const sourceCount = lastSourceRow - PVRO_SOURCE_FIRST_ROW + 1;
  if (sourceCount > PVRO_MAX_ROWS) pvROFail_('TOO_MANY_SOURCE_ROWS');

  // Read visible text as well as values to preserve phone strings/leading zeros.
  const sourceBlock = source.getRange(PVRO_SOURCE_FIRST_ROW, 1, sourceCount, PVRO_WIDTH + 1);
  const raw = sourceBlock.getValues();
  const display = sourceBlock.getDisplayValues();
  const orders = [];
  for (let r = 0; r < sourceCount; r++) {
    // Source A is the CRM order ID. Blank/format-only rows are ignored.
    if (!String(display[r][0] || '').trim()) continue;
    const out = [];
    // Source B:N = dateCreation through livraison, exactly the original A:M order layout.
    for (let c = 0; c < PVRO_WIDTH; c++) {
      out.push(pvROCell_(raw[r][c + 1], display[r][c + 1], c, ss.getSpreadsheetTimeZone()));
    }
    orders.push(out);
  }
  if (!orders.length) pvROFail_('CRM_COMMANDES_HAS_NO_ORDERS');

  const orderCount = orders.length;
  const props = PropertiesService.getDocumentProperties();
  const previous = props.getProperty(PVRO_LAST_ROWS_PROP);
  // On first run, count only actual values in column A; the old broken IMPORTDATA
  // or formulas/dropdowns in the rest of the grid must not inflate this count.
  const oldRows = previous === null ? pvROCountMainRows_(target) : pvROStoredCount_(previous);
  const writeRows = Math.max(orderCount, oldRows);
  pvROEnsureGrid_(target, PVRO_TARGET_FIRST_ROW + writeRows - 1, PVRO_WIDTH);
  while (orders.length < writeRows) orders.push(Array(PVRO_WIDTH).fill(''));

  // Replace only the old order spill block. Headers, top summaries, other
  // columns, tabs, formatting, dropdowns, and CRM data remain untouched.
  const destination = target.getRange(PVRO_TARGET_FIRST_ROW, 1, writeRows, PVRO_WIDTH);
  // CRM cities/products/statuses can legitimately be outside the old dropdown
  // lists. Temporarily remove validations so the complete CRM snapshot can be
  // written, then restore the user's original dropdown rules immediately.
  const originalValidations = destination.getDataValidations();
  destination.clearDataValidations();
  try {
    destination.setNumberFormat('@');
    destination.setValues(orders);
  } finally {
    destination.setDataValidations(originalValidations);
  }
  props.setProperty(PVRO_LAST_ROWS_PROP, String(orderCount));
  target.getRange(PVRO_TARGET_FIRST_ROW, 1, writeRows, 2).setNumberFormat('yyyy-mm-dd');
  target.getRange(PVRO_TARGET_FIRST_ROW, 10, writeRows, 2).setNumberFormat('0.########');
  SpreadsheetApp.flush();
  try { ss.toast('تم نسخ ' + orderCount + ' طلبية إلى COMONDES!A9:M', 'Paraveda CRM', 6); } catch (_) {}
  return orderCount;
}

function pvROValidMainHeaders_(sheet) {
  const values = sheet.getRange(PVRO_HEADER_ROW, 1, 1, PVRO_WIDTH).getDisplayValues()[0];
  if (!values || values.length !== PVRO_WIDTH) return false;
  const clean = value => String(value || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toLowerCase().replace(/[^a-z0-9]/g, '');
  const actual = values.map(clean);
  const expected = [
    ['date'], ['date'], ['confirmation'], ['remarques'], ['id'], ['nomprenom'], ['telephone'],
    ['ville'], ['adress','adresse'], ['qte','quantite'], ['prix'], ['produit'], ['suivie','livraison']
  ];
  return actual.every((value, i) => expected[i].includes(value));
}

// Only accept the old paraveda.store IMPORTDATA in A9, or an already-replaced/blank A9.
function pvROSafeA9_(sheet) {
  const formula = String(sheet.getRange(PVRO_TARGET_FIRST_ROW, 1).getFormula() || '').trim();
  if (!formula) return true;
  return /^=IMPORTDATA\(\s*"https:\/\/paraveda\.store\/api\.php\?(?=[^"]*export=csv(?:&|"))[^\"]*"\s*\)$/i.test(formula);
}

function pvROCountMainRows_(sheet) {
  const last = Math.min(sheet.getLastRow(), PVRO_TARGET_FIRST_ROW + PVRO_MAX_ROWS - 1);
  if (last < PVRO_TARGET_FIRST_ROW) return 0;
  // Column A is the order creation date; ignore chips/formulas/validation cells in B:M.
  const rows = sheet.getRange(PVRO_TARGET_FIRST_ROW, 1, last - PVRO_TARGET_FIRST_ROW + 1, 1).getDisplayValues();
  let lastData = -1;
  rows.forEach((row, ri) => {
    const cell = String(row[0] || '').trim();
    if (cell !== '' && !(ri === 0 && /^#REF!$/i.test(cell))) lastData = ri;
  });
  return lastData + 1;
}

function pvROCell_(value, shown, column, timezone) {
  const text = String(shown == null ? (value == null ? '' : value) : shown);
  if (column < 2) {
    if (value instanceof Date && !Number.isNaN(value.getTime())) return value;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      try { return Utilities.parseDate(text, timezone, 'yyyy-MM-dd'); } catch (_) {}
    }
    if (/^\d{2}\/\d{2}\/\d{4}$/.test(text)) {
      try { return Utilities.parseDate(text, timezone, 'dd/MM/yyyy'); } catch (_) {}
    }
  }
  if (column === 9 || column === 10) {
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const normalized = text.trim().replace(/\s/g, '').replace(',', '.');
    if (/^-?(?:\d+(?:\.\d*)?|\.\d+)$/.test(normalized)) {
      const number = Number(normalized);
      if (Number.isFinite(number)) return number;
    }
  }
  // Never execute CRM-supplied text as a Sheets formula.
  return /^[\s\u0000-\u001f\u200b]*[=+@'\-]/.test(text) ? "'" + text : text;
}

function pvROStoredCount_(value) {
  const text = String(value || '');
  if (!/^\d+$/.test(text)) pvROFail_('BAD_SAVED_ROW_COUNT');
  const count = Number(text);
  if (!Number.isSafeInteger(count) || count < 0 || count > PVRO_MAX_ROWS) pvROFail_('BAD_SAVED_ROW_COUNT');
  return count;
}

function pvROEnsureGrid_(sheet, requiredRows, requiredColumns) {
  if (sheet.getMaxRows() < requiredRows) sheet.insertRowsAfter(sheet.getMaxRows(), requiredRows - sheet.getMaxRows());
  if (sheet.getMaxColumns() < requiredColumns) sheet.insertColumnsAfter(sheet.getMaxColumns(), requiredColumns - sheet.getMaxColumns());
}

function pvROFail_(code) { throw new Error('PV_' + code); }
