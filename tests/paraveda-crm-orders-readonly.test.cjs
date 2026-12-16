const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

const source = fs.readFileSync(path.join(__dirname, '../downloads/Paraveda-CRM-Orders-ReadOnly.gs'), 'utf8');
const TEST_TOKEN = 'fake-test-token-0123456789';
const HEADERS = ['date','date','CONFIRMATION','Remarques','ID','Nom& Prénom','Téléphone','Ville','Adress','Qte','Prix','Produit','Suivie'];
const OLD_FORMULA = `=IMPORTDATA("https://paraveda.store/api.php?export=csv&token=${TEST_TOKEN}&gscheck=1")`;

function csvRow(values) {
  return values.map(value => `"${String(value).replace(/"/g, '""')}"`).join(',');
}
function csvText(rows) { return rows.map(csvRow).join('\r\n') + '\r\n'; }

function parseCsv(text, delimiter = ',') {
  const rows = [];
  let row = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (ch === '"') quoted = false;
      else field += ch;
    } else if (ch === '"' && field === '') quoted = true;
    else if (ch === delimiter) { row.push(field); field = ''; }
    else if (ch === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i++; }
    else if (ch === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
    else field += ch;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

function makeHarness({status = 200, body = '', contentType = 'text/csv; charset=utf-8', formula = OLD_FORMULA,
  headers = HEADERS, existingDisplay = {}, token = TEST_TOKEN} = {}) {
  const writes = [];
  const requests = [];
  const logs = [];
  const cells = new Map();
  let a9Formula = formula;
  let responseStatus = status, responseBody = body, responseContentType = contentType;
  let maxRows = 1000;
  let maxColumns = 26;
  let lastRow = 9;
  let insertedSheets = 0;
  let deletedSheets = 0;

  const key = (r, c) => `${r}:${c}`;
  headers.forEach((value, i) => cells.set(key(8, i + 1), value));
  for (const [pos, value] of Object.entries(existingDisplay)) {
    const [r, c] = pos.split(':').map(Number);
    cells.set(key(r, c), value);
    lastRow = Math.max(lastRow, r);
  }

  const sheet = {
    getName: () => 'COMONDES',
    getSheetId: () => 987,
    getLastRow: () => lastRow,
    getMaxRows: () => maxRows,
    getMaxColumns: () => maxColumns,
    insertRowsAfter: (_after, count) => { maxRows += count; },
    insertColumnsAfter: (_after, count) => { maxColumns += count; },
    getRange(row, col, numRows = 1, numCols = 1) {
      return {
        getFormula() { return row === 9 && col === 1 ? a9Formula : ''; },
        getDisplayValues() {
          return Array.from({length:numRows}, (_, ri) => Array.from({length:numCols}, (_, ci) => {
            const rr = row + ri, cc = col + ci;
            if (rr === 9 && cc === 1 && a9Formula) return '#REF!';
            const value = cells.get(key(rr, cc));
            if (value instanceof Date) return value.toISOString().slice(0, 10);
            return value == null ? '' : String(value);
          }));
        },
        setNumberFormat() { return this; },
        setValues(values) {
          const copy = Array.from(values, line => Array.from(line));
          writes.push({row, col, numRows, numCols, values:copy});
          copy.forEach((line, ri) => line.forEach((value, ci) => {
            cells.set(key(row + ri, col + ci), value);
          }));
          if (row === 9 && col === 1) a9Formula = '';
          lastRow = Math.max(lastRow, row + copy.length - 1);
          return this;
        }
      };
    }
  };

  const docValues = {};
  const userValues = {pvro_api_token_v1:token};
  const docProps = {
    getProperty: name => Object.prototype.hasOwnProperty.call(docValues, name) ? docValues[name] : null,
    setProperty: (name, value) => { docValues[name] = String(value); },
    deleteProperty: name => { delete docValues[name]; }
  };
  const userProps = {
    getProperty: name => userValues[name] || null,
    setProperty: (name, value) => { userValues[name] = String(value); },
    deleteProperty: name => { delete userValues[name]; }
  };
  const ss = {
    getId: () => 'test-book',
    getActiveSheet: () => sheet,
    getSheets: () => [sheet],
    getSheetByName: name => name === 'COMONDES' ? sheet : null,
    getSpreadsheetTimeZone: () => 'Africa/Casablanca',
    toast() {},
    insertSheet() { insertedSheets++; throw new Error('the orders script must not add sheets'); },
    deleteSheet() { deletedSheets++; }
  };
  const ui = {ButtonSet:{YES_NO:'YES_NO'}, Button:{YES:'YES'}, alert:()=>'NO',
    createMenu:() => ({addItem(){return this;},addSeparator(){return this;},addToUi(){}})};

  const context = vm.createContext({
    SpreadsheetApp:{getActiveSpreadsheet:()=>ss,getUi:()=>ui,flush(){}},
    PropertiesService:{getUserProperties:()=>userProps,getDocumentProperties:()=>docProps},
    UrlFetchApp:{fetch(url, options){
      requests.push({url, options});
      return {getResponseCode:()=>responseStatus,getHeaders:()=>({'Content-Type':responseContentType}),getContentText:()=>responseBody};
    }},
    LockService:{getDocumentLock:()=>({tryLock:()=>true,releaseLock(){}})},
    Utilities:{parseCsv,parseDate:(value)=>new Date(value+'T00:00:00Z')},
    ScriptApp:{EventType:{ON_OPEN:'ON_OPEN'},getProjectTriggers:()=>[],newTrigger:()=>({forSpreadsheet(){return this;},onOpen(){return this;},create(){}})},
    Logger:{log:value=>logs.push(String(value))}
  });
  vm.runInContext(source, context, {filename:'Paraveda-CRM-Orders-ReadOnly.gs'});

  return {context, writes, requests, logs, cells, docValues, userValues, sheet,
    setResponse(next){
      if (next.status !== undefined) responseStatus = next.status;
      if (next.body !== undefined) responseBody = next.body;
      if (next.contentType !== undefined) responseContentType = next.contentType;
    },
    get insertedSheets(){return insertedSheets;}, get deletedSheets(){return deletedSheets;},
    get a9Formula(){return a9Formula;}};
}

function expectCode(fn, code) {
  let caught;
  try { fn(); } catch (err) { caught = err; }
  assert.ok(caught, `expected PV_${code}`);
  assert.equal(caught.message, `PV_${code}`);
}
function selectTarget(h) { assert.equal(h.context.pvROSelectCurrentSheet(), 'COMONDES'); }

const row1 = ['2026-09-25','2026-09-26','Confirmé','=1+1','00123','Aicha','\u200b0612345678',
  'Casablanca','Centre','2','145.50','Produit A','Livrée'];

test('targets the existing A9 sheet, pins the official CSV endpoint, and stores only the replacement token', () => {
  const h = makeHarness({body:''});
  assert.equal(vm.runInContext('PVRO_ENDPOINT', h.context), 'https://paraveda.store/api.php?export=csv');
  selectTarget(h);
  const newToken = 'rotated-fake-token-for-test-012345';
  assert.equal(h.context.pvROStoreAccess(newToken).ok, true);
  assert.equal(h.userValues.pvro_api_token_v1, newToken);
  assert.equal(h.docValues.pvro_a9_target_sheet_id_v1, '987');
  assert.equal(JSON.stringify(h.docValues).includes(TEST_TOKEN), false);
  assert.equal(h.insertedSheets, 0);
});

test('refuses to bind an unrelated tab with different A8:M8 headings', () => {
  const h = makeHarness({headers:['ID','Date','','','','','','','','','','','']});
  expectCode(() => h.context.pvROSelectCurrentSheet(), 'NOT_THE_ORDERS_TAB');
  assert.equal(h.docValues.pvro_a9_target_sheet_id_v1, undefined);
  assert.equal(h.writes.length, 0);
  assert.equal(h.insertedSheets, 0);
});

test('a 404 does not replace the original A9 formula and never puts the token in the request URL', () => {
  const h = makeHarness({status:404, body:'<!DOCTYPE html><html><title>404</title></html>'});
  selectTarget(h);
  expectCode(() => h.context.pvROPullOrders_(), 'HTTP_404');
  assert.equal(h.writes.length, 0);
  assert.equal(h.a9Formula, OLD_FORMULA);
  assert.equal(h.requests[0].url, 'https://paraveda.store/api.php?export=csv');
  assert.equal(h.requests[0].options.method, 'get');
  assert.equal(h.requests[0].options.headers['X-Sync-Token'], TEST_TOKEN);
  assert.equal(h.requests[0].url.includes(TEST_TOKEN), false);
  assert.equal(h.insertedSheets, 0);
});

test('a valid CSV snapshot replaces A9:M on the same sheet and preserves text/numeric/date types safely', () => {
  const h = makeHarness({body:csvText([row1])});
  selectTarget(h);
  assert.equal(h.context.pvROPullOrders_(), 1);
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].row, 9);
  assert.equal(h.writes[0].col, 1);
  assert.equal(h.writes[0].numCols, 13);
  const saved = h.writes[0].values[0];
  assert.equal(saved[0].toISOString().slice(0,10), '2026-09-25');
  assert.equal(saved[1].toISOString().slice(0,10), '2026-09-26');
  assert.equal(saved[2], 'Confirmé');
  assert.equal(saved[3], "'=1+1");
  assert.equal(saved[4], '00123');
  assert.equal(saved[6], '\u200b0612345678');
  assert.equal(saved[9], 2);
  assert.equal(saved[10], 145.5);
  assert.equal(h.a9Formula, '');
  assert.equal(h.docValues.pvro_a9_last_rows_v1, '1');
  assert.equal(h.context.pvROSelectCurrentSheet(), 'COMONDES');
  assert.equal(h.docValues.pvro_a9_last_rows_v1, '1');
  assert.equal(h.insertedSheets, 0);
});

test('empty or partial responses retain the old formula and do not write to the sheet', () => {
  for (const [body, code] of [['', 'CSV_EMPTY_OLD_DATA_KEPT'], ['"one","two"', 'CSV_PARTIAL_OLD_DATA_KEPT']]) {
    const h = makeHarness({body});
    selectTarget(h);
    expectCode(() => h.context.pvROPullOrders_(), code);
    assert.equal(h.writes.length, 0);
    assert.equal(h.a9Formula, OLD_FORMULA);
    assert.equal(h.insertedSheets, 0);
  }
});

test('a shorter later snapshot blanks only its old A9:M spill tail, not other tabs', () => {
  const h = makeHarness({body:csvText([row1,row1])});
  selectTarget(h);
  assert.equal(h.context.pvROPullOrders_(), 2);
  assert.equal(h.docValues.pvro_a9_last_rows_v1, '2');

  h.setResponse({body:csvText([row1])});
  h.writes.length = 0;
  assert.equal(h.context.pvROPullOrders_(), 1);
  assert.equal(h.writes.length, 1);
  assert.equal(h.writes[0].values.length, 2);
  assert.ok(h.writes[0].values[1].every(value => value === ''));
  assert.equal(h.docValues.pvro_a9_last_rows_v1, '1');
  assert.equal(h.insertedSheets, 0);
});
