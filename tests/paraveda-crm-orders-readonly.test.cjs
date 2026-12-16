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
  headers = HEADERS, existingDisplay = {}, token = TEST_TOKEN, triggers} = {}) {
  const writes = [], requests = [], logs = [], deletedTriggers = [], createdMenus = [];
  const cells = new Map();
  let a9Formula = formula;
  let responseStatus = status, responseBody = body, responseContentType = contentType;
  let maxRows = 1000, maxColumns = 26, lastRow = 9;
  let insertedSheets = 0, deletedSheets = 0, dialog = null;
  const triggerList = triggers || ['pvROOnOpen','onOpen','PV_OrdersTimer'];
  const key = (r,c) => `${r}:${c}`;
  headers.forEach((value,i) => cells.set(key(8,i+1),value));
  for (const [pos,value] of Object.entries(existingDisplay)) {
    const [r,c] = pos.split(':').map(Number); cells.set(key(r,c),value); lastRow = Math.max(lastRow,r);
  }

  const sheet = {
    getName:()=> 'COMONDES', getSheetId:()=>987, getLastRow:()=>lastRow,
    getMaxRows:()=>maxRows, getMaxColumns:()=>maxColumns,
    insertRowsAfter:(_after,count)=>{maxRows+=count;}, insertColumnsAfter:(_after,count)=>{maxColumns+=count;},
    getRange(row,col,numRows=1,numCols=1) {
      return {
        getFormula:()=> row===9 && col===1 ? a9Formula : '',
        getDisplayValues:()=>Array.from({length:numRows},(_,ri)=>Array.from({length:numCols},(_,ci)=>{
          const rr=row+ri,cc=col+ci;
          if (rr===9 && cc===1 && a9Formula) return '#REF!';
          const value=cells.get(key(rr,cc));
          return value instanceof Date ? value.toISOString().slice(0,10) : value == null ? '' : String(value);
        })),
        setNumberFormat(){return this;},
        setValues(values){
          const copy=Array.from(values,line=>Array.from(line));
          writes.push({row,col,numRows,numCols,values:copy});
          copy.forEach((line,ri)=>line.forEach((value,ci)=>cells.set(key(row+ri,col+ci),value)));
          if (row===9 && col===1) a9Formula='';
          lastRow=Math.max(lastRow,row+copy.length-1); return this;
        }
      };
    }
  };

  const docValues = {}, userValues = token ? {pvro_api_token_v1:token} : {};
  const docProps = {
    getProperty:name=>Object.prototype.hasOwnProperty.call(docValues,name)?docValues[name]:null,
    setProperty:(name,value)=>{docValues[name]=String(value);},
    deleteProperty:name=>{delete docValues[name];}
  };
  const userProps = {
    getProperty:name=>userValues[name]||null,
    setProperty:(name,value)=>{userValues[name]=String(value);},
    deleteProperty:name=>{delete userValues[name];}
  };
  const ss = {
    getId:()=> 'test-book', getActiveSheet:()=>sheet, getSheets:()=>[sheet],
    getSpreadsheetTimeZone:()=> 'Africa/Casablanca', toast(){},
    insertSheet(){insertedSheets++;throw new Error('orders command must not create sheets');},
    deleteSheet(){deletedSheets++;}
  };
  const ui = {
    ButtonSet:{YES_NO:'YES_NO'}, Button:{YES:'YES'}, alert:()=>'NO',
    createMenu(name){createdMenus.push(name);return {addItem(){return this;},addSeparator(){return this;},addToUi(){}};},
    showModalDialog(html,title){dialog={html,title};}
  };
  const context=vm.createContext({
    SpreadsheetApp:{getActiveSpreadsheet:()=>ss,getUi:()=>ui,flush(){}},
    PropertiesService:{getUserProperties:()=>userProps,getDocumentProperties:()=>docProps},
    UrlFetchApp:{fetch(url,options){requests.push({url,options});return {
      getResponseCode:()=>responseStatus,getHeaders:()=>({'Content-Type':responseContentType}),getContentText:()=>responseBody
    };}},
    LockService:{getDocumentLock:()=>({tryLock:()=>true,releaseLock(){}})},
    Utilities:{parseCsv,parseDate:value=>new Date(value+'T00:00:00Z')},
    ScriptApp:{getProjectTriggers:()=>triggerList.map(handler=>({getHandlerFunction:()=>handler})),
      deleteTrigger(trigger){deletedTriggers.push(trigger.getHandlerFunction());}},
    HtmlService:{createHtmlOutput:html=>({html,setWidth(){return this;},setHeight(){return this;}})},
    Logger:{log:value=>logs.push(String(value))}
  });
  vm.runInContext(source,context,{filename:'Paraveda-CRM-Orders-ReadOnly.gs'});
  return {context,writes,requests,logs,cells,docValues,userValues,deletedTriggers,createdMenus,sheet,
    get insertedSheets(){return insertedSheets;},get deletedSheets(){return deletedSheets;},get dialog(){return dialog;},
    get a9Formula(){return a9Formula;},setResponse(next){
      if(next.status!==undefined)responseStatus=next.status;
      if(next.body!==undefined)responseBody=next.body;
      if(next.contentType!==undefined)responseContentType=next.contentType;
    }};
}

function expectCode(fn,code){let caught;try{fn();}catch(err){caught=err;}assert.ok(caught,`expected PV_${code}`);assert.equal(caught.message,`PV_${code}`);}
const row1=['2026-09-25','2026-09-26','Confirmé','=1+1','00123','Aicha','\u200b0612345678','Casablanca','Centre','2','145.50','Produit A','Livrée'];

test('one command removes only the previous duplicate-menu trigger and opens the original-tab sync dialog',()=>{
  const h=makeHarness({body:''});
  h.context.pvROSyncOrders();
  assert.equal(h.dialog.title,'Paraveda CRM · تحديث الطلبيات');
  assert.match(h.dialog.html.html,/COMONDES!A9:M/);
  assert.deepEqual(h.deletedTriggers,['pvROOnOpen']);
  assert.deepEqual(h.createdMenus,[]);
  assert.equal(h.insertedSheets,0);
});

test('rejects a non-orders sheet before showing the dialog or writing cells',()=>{
  const h=makeHarness({headers:['ID','Date','','','','','','','','','','','']});
  expectCode(()=>h.context.pvROSyncOrders(),'SELECT_COMONDES_ORDERS_TAB');
  assert.equal(h.dialog,null);assert.equal(h.writes.length,0);assert.equal(h.insertedSheets,0);
});

test('a 404 leaves the A9 formula intact and the token never appears in the request URL',()=>{
  const h=makeHarness({status:404,body:'<!DOCTYPE html><html><title>404</title></html>'});
  expectCode(()=>h.context.pvROSyncFromDialog('',987),'HTTP_404');
  assert.equal(h.writes.length,0);assert.equal(h.a9Formula,OLD_FORMULA);
  assert.equal(h.requests[0].url,'https://paraveda.store/api.php?export=csv');
  assert.equal(h.requests[0].options.method,'get');
  assert.equal(h.requests[0].options.headers['X-Sync-Token'],TEST_TOKEN);
  assert.equal(h.requests[0].url.includes(TEST_TOKEN),false);
  assert.equal(h.insertedSheets,0);
});

test('a valid CSV writes only A9:M of the same original sheet with safe types',()=>{
  const h=makeHarness({body:csvText([row1])});
  assert.equal(h.context.pvROSyncFromDialog('',987).count,1);
  assert.equal(h.writes.length,1);assert.equal(h.writes[0].row,9);assert.equal(h.writes[0].col,1);assert.equal(h.writes[0].numCols,13);
  const saved=h.writes[0].values[0];
  assert.equal(saved[0].toISOString().slice(0,10),'2026-09-25');
  assert.equal(saved[1].toISOString().slice(0,10),'2026-09-26');
  assert.equal(saved[2],'Confirmé');assert.equal(saved[3],"'=1+1");assert.equal(saved[4],'00123');
  assert.equal(saved[6],'\u200b0612345678');assert.equal(saved[9],2);assert.equal(saved[10],145.5);
  assert.equal(h.a9Formula,'');assert.equal(h.docValues.pvro_a9_last_rows_v1,'1');assert.equal(h.insertedSheets,0);
});

test('new token is saved only in User Properties and used in the auth header',()=>{
  const h=makeHarness({body:csvText([row1]),token:''});
  const newToken='rotated-fake-test-token-012345';
  assert.equal(h.context.pvROSyncFromDialog(newToken,987).count,1);
  assert.equal(h.userValues.pvro_api_token_v1,newToken);
  assert.equal(h.requests[0].options.headers['X-Sync-Token'],newToken);
  assert.equal(h.requests[0].url.includes(newToken),false);
  assert.equal(JSON.stringify(h.docValues).includes(newToken),false);
});

test('empty or incomplete CSV leaves A9 and all sheet values unchanged',()=>{
  for(const [body,code] of [['','CSV_EMPTY_OLD_DATA_KEPT'],['"one","two"','CSV_PARTIAL_OLD_DATA_KEPT']]){
    const h=makeHarness({body});expectCode(()=>h.context.pvROSyncFromDialog('',987),code);
    assert.equal(h.writes.length,0);assert.equal(h.a9Formula,OLD_FORMULA);assert.equal(h.insertedSheets,0);
  }
});

test('a shorter refresh blanks only the previous A9:M tail',()=>{
  const h=makeHarness({body:csvText([row1,row1])});
  assert.equal(h.context.pvROSyncFromDialog('',987).count,2);
  h.setResponse({body:csvText([row1])});h.writes.length=0;
  assert.equal(h.context.pvROSyncFromDialog('',987).count,1);
  assert.equal(h.writes.length,1);assert.equal(h.writes[0].values.length,2);
  assert.ok(h.writes[0].values[1].every(value=>value===''));
  assert.equal(h.docValues.pvro_a9_last_rows_v1,'1');assert.equal(h.insertedSheets,0);
});
