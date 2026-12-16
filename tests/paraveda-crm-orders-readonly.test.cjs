const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../downloads/Paraveda-CRM-Orders-ReadOnly.gs'), 'utf8');

function makeHarness({payload, existingRows = 0} = {}) {
  const requests = [];
  const writes = [];
  const logs = [];
  const sheets = new Map();
  const oldOrdersSheet = makeSheet('CRM_COMMANDES');
  sheets.set('CRM_COMMANDES', oldOrdersSheet);
  const userValues = {
    pvro_api_url_v1: 'https://paraveda.store/api.php',
    pvro_api_token_v1: 'fake-test-token-0123456789'
  };
  const documentValues = {};
  let spreadsheetReads = 0;
  let createdSheetName = null;

  const userProps = {
    getProperty: key => userValues[key] || null,
    setProperties: values => Object.assign(userValues, values),
    deleteProperty: key => { delete userValues[key]; }
  };
  const docProps = {
    getProperty: key => documentValues[key] || null,
    setProperty: (key, value) => { documentValues[key] = String(value); }
  };
  const spreadsheet = {
    getId: () => 'test-spreadsheet',
    getSheetByName: name => sheets.get(name) || null,
    insertSheet(name) {
      createdSheetName = name;
      const sheet = makeSheet(name);
      sheets.set(name, sheet);
      return sheet;
    },
    toast() {}
  };

  if (existingRows > 0) {
    const owned = makeSheet('CRM_COMMANDES_RO', existingRows + 1);
    sheets.set('CRM_COMMANDES_RO', owned);
    documentValues.pvro_owned_orders_tab_v1 = '1';
  }

  const context = vm.createContext({
    SpreadsheetApp: {getActiveSpreadsheet: () => { spreadsheetReads++; return spreadsheet; }},
    PropertiesService: {
      getUserProperties: () => userProps,
      getDocumentProperties: () => docProps
    },
    UrlFetchApp: {
      fetch(url, options) {
        requests.push({url, options});
        const body = JSON.stringify(payload);
        return {
          getResponseCode: () => 200,
          getHeaders: () => ({'Content-Type':'application/json; charset=utf-8'}),
          getContentText: () => body
        };
      }
    },
    LockService: {getDocumentLock: () => ({tryLock: () => true, releaseLock() {}})},
    Logger: {log: value => logs.push(String(value))}
  });
  vm.runInContext(source, context, {filename:'Paraveda-CRM-Orders-ReadOnly.gs'});

  return {context, requests, writes, logs, sheets, oldOrdersSheet, documentValues,
    get spreadsheetReads() { return spreadsheetReads; }, get createdSheetName() { return createdSheetName; }};

  function makeSheet(name, lastRow = 0) {
    let maxRows = Math.max(100, lastRow);
    let maxColumns = 27;
    let frozenRows = 0;
    const sheetWrites = [];
    const sheet = {
      name,
      sheetWrites,
      getLastRow: () => lastRow,
      getMaxRows: () => maxRows,
      getMaxColumns: () => maxColumns,
      insertRowsAfter: (_after, howMany) => { maxRows += howMany; },
      insertColumnsAfter: (_after, howMany) => { maxColumns += howMany; },
      getFrozenRows: () => frozenRows,
      setFrozenRows: value => { frozenRows = value; },
      getRange(row, col, numRows, numCols) {
        return {
          setValues(values) {
            const snapshot = Array.from(values, line => Array.from(line));
            const call = {sheet:name, row, col, numRows, numCols, values:snapshot};
            writes.push(call);sheetWrites.push(call);return this;
          },
          setNumberFormat() { return this; },
          setFontWeight() { return this; },
          setBackground() { return this; },
          setFontColor() { return this; }
        };
      }
    };
    return sheet;
  }
}

function expectedColumns(context) {
  return vm.runInContext('Array.from(PVRO_COLUMNS)', context);
}
function payloadFor(context, rows) {
  return {ok:true, t:123456, cols:expectedColumns(context), rows};
}
function expectCode(fn, code) {
  let caught;
  try { fn(); } catch (err) { caught = err; }
  assert.ok(caught, `expected PV_${code}`);
  assert.equal(caught.message, `PV_${code}`);
}

test('accepts only the two known CRM hosts and keeps URL/token in separate channels', () => {
  const h = makeHarness({payload:{}});
  assert.equal(h.context.pvROValidateUrl_('https://paraveda.store/api.php'), 'https://paraveda.store/api.php');
  assert.equal(h.context.pvROValidateUrl_('https://dkhol.xyz/api.php'), 'https://dkhol.xyz/api.php');
  expectCode(() => h.context.pvROValidateUrl_('https://untrusted.example/api.php'), 'UNCONFIRMED_DOMAIN');
  expectCode(() => h.context.pvROValidateUrl_('http://paraveda.store/api.php'), 'BAD_ENDPOINT');
});

test('rejects an API error before reading or writing any spreadsheet tab', () => {
  const h = makeHarness({payload:{ok:false, err:'token'}});
  expectCode(() => h.context.pvROPullOrders_(), 'API_REJECTED');
  assert.equal(h.spreadsheetReads, 0);
  assert.equal(h.writes.length, 0);
  assert.equal(h.requests.length, 1);
  assert.equal(h.requests[0].url, 'https://paraveda.store/api.php?export=orders');
  assert.equal(h.requests[0].options.method, 'get');
  assert.equal(h.requests[0].options.headers['X-Sync-Token'], 'fake-test-token-0123456789');
  assert.equal(h.requests[0].url.includes('fake-test-token'), false);
});

test('rejects empty order snapshots and preserves the last managed sheet content', () => {
  const seed = makeHarness({payload:{ok:true, t:123, cols:[], rows:[]}});
  const empty = {ok:true, t:123, cols:expectedColumns(seed.context), rows:[]};
  const h = makeHarness({payload:empty, existingRows:12});
  expectCode(() => h.context.pvROPullOrders_(), 'BAD_OR_EMPTY_ROWS_OLD_DATA_KEPT');
  assert.equal(h.writes.length, 0);
  assert.equal(h.sheets.get('CRM_COMMANDES_RO').getLastRow(), 13);
  assert.equal(h.oldOrdersSheet.sheetWrites.length, 0);
});

test('writes a valid snapshot only to the separate owned tab and neutralizes formula-like CRM text', () => {
  const seed = makeHarness({payload:{}});
  const row = Array(expectedColumns(seed.context).length).fill('');
  row[0] = 123; row[6] = '=HYPERLINK("https://invalid.example")';
  row[7] = '0612345678'; row[10] = '2'; row[11] = '145.5';
  const h = makeHarness({payload:payloadFor(seed.context, [row])});

  assert.equal(h.context.pvROPullOrders_(), 1);
  assert.equal(h.createdSheetName, 'CRM_COMMANDES_RO');
  assert.equal(h.writes.length, 2);
  assert.equal(h.writes[0].sheet, 'CRM_COMMANDES_RO');
  assert.equal(h.writes[0].row, 1);
  assert.equal(h.writes[1].sheet, 'CRM_COMMANDES_RO');
  assert.equal(h.writes[1].row, 2);
  assert.equal(h.writes[1].values[0][0], 123);
  assert.equal(h.writes[1].values[0][6], "'=HYPERLINK(\"https://invalid.example\")");
  assert.equal(h.writes[1].values[0][7], '0612345678');
  assert.equal(h.writes[1].values[0][10], 2);
  assert.equal(h.writes[1].values[0][11], 145.5);
  assert.equal(h.oldOrdersSheet.sheetWrites.length, 0);
  assert.equal(h.documentValues.pvro_owned_orders_tab_v1, '1');
  assert.equal(h.requests[0].options.method, 'get');
});

test('refuses to take over an existing read-only tab not marked as script-owned', () => {
  const seed = makeHarness({payload:{}});
  const row = Array(expectedColumns(seed.context).length).fill('');
  const h = makeHarness({payload:payloadFor(seed.context, [row])});
  h.sheets.set('CRM_COMMANDES_RO', h.oldOrdersSheet);
  expectCode(() => h.context.pvROPullOrders_(), 'SHEET_EXISTS_NOT_OWNED');
  assert.equal(h.writes.length, 0);
});
