// Offline contract tests for the bound Apps Script. Only fictional rows/keys;
// never mount the owner's workbook, live site, or customer CSV in this suite.
const test = require('node:test');
const assert = require('node:assert/strict');
const {readFileSync} = require('node:fs');
const {execFileSync} = require('node:child_process');
const {createHash, randomUUID} = require('node:crypto');
const vm = require('node:vm');
const path = require('node:path');
const source = readFileSync(path.join(__dirname,'../downloads/Paraveda-Sheets.gs'),'utf8');
const key = 'paraveda-preview-only', base = 'https://paraveda.store/api.php?export=csv';
const formula = `=IMPORTDATA("${base}&token=${key}&gscheck=1")`;
const example = i => ['2026-11-20','','Confirmé','مرحبا, "démo"\nsuite',String(i).padStart(5,'0'),
  '=demo()', '\u200b0000000000','Ville témoin','Rue fictive','2','19.50','Produit','Expédier vers'];
const csv = rows => rows.map(row=>row.map(v=>'"'+v.replaceAll('"','""')+'"').join(',')+'\r\n').join('');
const reply = (body,code=200,type='text/csv; charset=UTF-8')=>({getContentText:()=>body,getResponseCode:()=>code,getHeaders:()=>({'Content-Type':type})});

class Range {
  constructor(s,r,c,h=1,w=1){Object.assign(this,{s,r,c,h,w});assert.ok(h>0&&w>0&&r>=1&&r+h-1<=s.max&&c>=1&&c+w-1<=26);}
  getSheet(){return this.s} getRow(){return this.r} getColumn(){return this.c} getNumRows(){return this.h} getNumColumns(){return this.w}
  each(fn){for(let i=0;i<this.h;i++)for(let j=0;j<this.w;j++)fn(i,j,`${this.r+i}:${this.c+j}`)}
  setValues(vals){assert.equal(vals.length,this.h);this.each((i,j,k)=>{assert.equal(vals[i].length,this.w);const v=vals[i][j];
    if(typeof v==='string')assert.ok(!/^\s*=/.test(v),'untrusted formula passed to setValues');this.s.v.set(k,v)});return this;}
  clearContent(){this.each((i,j,k)=>this.s.v.delete(k));return this;}
  setNumberFormat(){return this;} isPartOfMerge(){return false;}
  isBlank(){let ok=true;this.each((i,j,k)=>{if(this.s.f.has(k)||(this.s.v.get(k)??'')!=='')ok=false});return ok;}
  getFormula(){return this.s.f.get(this.r+':'+this.c)||''} setFormula(f){this.s.f.set(this.r+':'+this.c,f);return this;}
  getDisplayValue(){return this.getFormula().startsWith('=IMPORTDATA')?'#N/A':this.s.obstructed?'#REF!':'2026-11-20';}
  getNote(){return this.s.note||''} setNote(note){this.s.note=note;return this;}
}
class Tab {
  constructor(id,name){Object.assign(this,{id,name,max:1000,v:new Map(),f:new Map()});}
  getRange(r,c,h,w){return r==='A9'?new Range(this,9,1):new Range(this,r,c,h,w);}
  getSheetId(){return this.id} getMaxRows(){return this.max} getMaxColumns(){return 26}
  insertRowsAfter(pos,n){assert.equal(pos,this.max);this.max+=n;} hideSheet(){this.hidden=true;}
}
function sandbox(){
  const target=new Tab(1,'Commandes'), elseTab=new Tab(2,'Comptes'), tabs=[target,elseTab], names=new Map();
  target.getRange('A9').setFormula(formula);target.f.set('2:5','=SOME_ACCOUNT_TOTAL()');target.f.set('9:14','=OTHER_IMPORT()');
  target.v.set('8:1','date');let active=target;
  const book={getId:()=>'test-book',getSheets:()=>tabs,getActiveSheet:()=>active,setActiveSheet:s=>active=s,
    getSpreadsheetTimeZone:()=>'Africa/Casablanca',insertSheet:n=>{active=new Tab(tabs.length+1,n);tabs.push(active);return active;},
    deleteSheet:s=>{assert.ok(s!==target&&s!==elseTab);tabs.splice(tabs.indexOf(s),1)},getNamedRanges:()=>[...names.values()],
    setNamedRange(name,range){names.set(name,{getName:()=>name,getRange:()=>range,setRange:r=>{range=r},remove:()=>names.delete(name)})}};
  const state=new Map(),props={getProperty:k=>state.get(k)||null,setProperty:(k,v)=>state.set(k,v),deleteProperty:k=>state.delete(k)};
  const triggers=new Map();let n=0;
  const timers={getProjectTriggers:()=>[...triggers.values()],deleteTrigger:t=>triggers.delete(t.getUniqueId()),
    newTrigger:name=>({timeBased:()=>({everyMinutes:m=>({create(){assert.equal(m,15);if(mock.denyTimer)throw Error('private detail');
      const id='t'+(++n),t={getUniqueId:()=>id,getHandlerFunction:()=>name};triggers.set(id,t);return t;}})})})};
  triggers.set('existing-menu-job',{getUniqueId:()=>'existing-menu-job',getHandlerFunction:()=>'previousJob'});
  const mock={logs:[],reqs:[],reply:reply(csv([example(1)])),denyTimer:false};let locked=false;
  const ctx=vm.createContext({Date,console:{log:x=>mock.logs.push(x)},SpreadsheetApp:{getActiveSpreadsheet:()=>book,flush(){}},
    PropertiesService:{getUserProperties:()=>props},ScriptApp:timers,
    LockService:{getDocumentLock:()=>({tryLock:()=>!locked&&(locked=true),releaseLock:()=>{locked=false}})},
    UrlFetchApp:{fetch:(url,opts)=>{mock.reqs.push({url,opts});if(mock.reply instanceof Error)throw mock.reply;return mock.reply;}},
    Utilities:{getUuid:randomUUID,formatDate:()=>'2026-11-29 12:00',parseDate:(s,z)=>{assert.equal(z,'Africa/Casablanca');return new Date(s+'T00:00:00Z');},
      DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},computeDigest:(h,s,e)=>createHash(h).update(s,e).digest(),base64EncodeWebSafe:b=>b.toString('base64url'),
      // Google supplies Utilities.parseCsv. Use an independent RFC CSV reader for the service double.
      parseCsv:(s,sep)=>{assert.equal(sep,',');return JSON.parse(execFileSync('python3',['-c',
        'import csv,json,io,sys; print(json.dumps(list(csv.reader(io.StringIO(sys.stdin.read(), newline=""), strict=True))))'],{input:s,encoding:'utf8',maxBuffer:12e6}));}}});
  vm.runInContext(source,ctx);return {ctx,target,elseTab,book,tabs,names,state,triggers,mock};
}

test('Sheets bridge: production PHP CSV contract with local fixture credentials in header (not a query secret)',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs');const {php}=await createDemo();t.after(()=>php.exit());
  const get=(url,h)=>php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php'+url,method:'GET',headers:h});
  const a=await get('?export=csv',{'X-Sync-Token':key}), b=await get('?export=csv&token='+key,{});
  assert.equal(a.httpStatusCode,200);assert.equal(a.text,b.text);
  assert.equal((await get('?export=csv',{})).httpStatusCode,403);
  const {mock,ctx,names}=sandbox();mock.reply=reply(a.text,200,a.headers['content-type'][0]);ctx.PV_Installer();
  assert.equal([...names.values()][0].getRange().getNumRows(),36);
});

test('2,786 synthetic rows spill from A9 to M2794, preserve types/UTF-8 and other accounting formulas, install once',()=>{
  const {ctx,target,book,elseTab,names,state,tabs,triggers,mock}=sandbox();mock.reply=reply('\uFEFF'+csv(Array.from({length:2786},(_,i)=>example(i+1))));
  ctx.PV_Installer();assert.equal(target.max,2794);assert.equal(tabs.length,3);assert.ok(tabs[2].hidden);
  assert.equal(book.getActiveSheet(),target);const [nr]=names.values(), r=nr.getRange();assert.equal(r.getNumRows(),2786);assert.equal(r.getNumColumns(),13);
  assert.ok(tabs[2].v.get('1:1') instanceof Date);assert.equal(tabs[2].v.get('1:3'),'Confirmé');assert.equal(tabs[2].v.get('1:4'),'مرحبا, "démo"\nsuite');
  assert.equal(tabs[2].v.get('1:5'),'00001');assert.equal(tabs[2].v.get('1:6'),"'=demo()");assert.equal(tabs[2].v.get('1:7'),'\u200b0000000000');
  assert.equal(tabs[2].v.get('1:10'),2);assert.equal(tabs[2].v.get('1:11'),19.5);assert.equal(tabs[2].v.get('2786:5'),'02786');
  assert.equal(target.getRange('A9').getFormula(),`=ARRAYFORMULA(${nr.getName()})`);assert.equal(target.f.get('2:5'),'=SOME_ACCOUNT_TOTAL()');assert.equal(target.f.get('9:14'),'=OTHER_IMPORT()');assert.deepEqual([...target.v],[['8:1','date']]);
  book.setActiveSheet(elseTab);ctx.PV_Installer();assert.equal(triggers.size,2);assert.equal(names.size,1);assert.equal(state.size,1);
  for(const {url,opts} of mock.reqs){assert.equal(url,base);assert.equal(opts.headers['X-Sync-Token'],key);assert.equal(opts.method,'get');assert.equal(opts.followRedirects,false);assert.equal(opts.validateHttpsCertificates,true);}
  assert.ok(mock.logs.every(l=>l.includes('2786')&&!l.includes(key)));
});

test('timer switches complete snapshots on the installed tab only; failures keep last data, stopping drops only own timer/secret',()=>{
  const {ctx,book,target,elseTab,tabs,names,mock,triggers,state}=sandbox();ctx.PV_Installer();const [nr]=names.values(), first=nr.getRange(),f=target.getRange('A9').getFormula();book.setActiveSheet(elseTab);
  for(const [code,bad] of [ ['HTTP_403_TOKEN',reply('{"ok":false,"err":"token"}',403,'application/json')],['HTTP_429',reply('private text',429)],
    ['HTTP_302',reply('private redirect',302)],['HTTP_200_PAS_CSV',reply('<html>private</html>',200,'text/html')],['CSV_VIDE',reply('')],
    ['CSV_INCOMPLET',reply('"unfinished')],['CSV_13_COLONNES_ATTENDUES',reply('"one column"\r\n')],['CONNEXION_GOOGLE_HTTPS',new Error(key)] ]){
    mock.reply=bad;assert.throws(()=>ctx.PV_OrdersTimer(),{message:'PV_'+code});assert.equal(nr.getRange(),first);assert.equal(first.s.v.get('1:5'),'00001');
    assert.equal(target.getRange('A9').getFormula(),f);assert.ok(target.note.includes('dernier succès'));assert.ok(!target.note.includes(key));
  }
  mock.reply=reply(csv([example(8),example(5)]));target.v.set('10:3','manual');assert.throws(()=>ctx.PV_OrdersTimer(),/PV_ZONE_A9_M_OCCUPEE/);assert.equal(nr.getRange(),first);
  target.v.delete('10:3');ctx.PV_OrdersTimer();assert.equal(nr.getRange().getColumn(),14);assert.equal(nr.getRange().getNumRows(),2);assert.equal(tabs[2].v.get('2:18'),'00005');assert.equal(first.s.v.get('1:5'),undefined);assert.equal(elseTab.f.size,0);
  mock.reply=reply(csv([example(10)]));ctx.PV_OrdersTimer();assert.equal(nr.getRange().getNumRows(),1);assert.equal(nr.getRange().getColumn(),1);assert.equal(tabs[2].v.get('1:5'),'00010');assert.equal(tabs[2].v.has('2:18'),false);
  ctx.PV_Arreter();assert.deepEqual([...triggers.keys()],['existing-menu-job']);assert.equal(state.size,0);assert.ok(target.note.includes('PAUSE'));
  const count=mock.reqs.length;ctx.PV_OrdersTimer();assert.equal(mock.reqs.length,count);assert.equal(target.getRange('A9').getFormula(),f);
});

test('refuse unrelated formulas or origins; never replace A9, the menu job or local cells on failed install',()=>{
  for(const flag of ['other-host','wrong-export','duplicate-token','HTTP','occupied','trigger','spill']){
    const {ctx,target,mock,tabs,triggers,names,state}=sandbox(),anchor=target.getRange('A9');
    if(flag==='other-host')anchor.setFormula(formula.replace('paraveda.store','another.invalid'));
    if(flag==='wrong-export')anchor.setFormula(formula.replace('export=csv','export=perf'));
    if(flag==='duplicate-token')anchor.setFormula(formula.replace('gscheck=1','token=other'));
    if(flag==='HTTP')mock.reply=reply('error',503);if(flag==='occupied')target.v.set('9:13','manual');
    if(flag==='trigger')mock.denyTimer=true;if(flag==='spill')target.obstructed=true;
    const orig=anchor.getFormula();assert.throws(()=>ctx.PV_Installer(),/^Error: PV_/);assert.equal(anchor.getFormula(),orig);
    if(['other-host','wrong-export','duplicate-token'].includes(flag))assert.equal(mock.reqs.length,0);
    assert.equal(tabs.length,2);assert.equal(names.size,0);assert.equal(state.size,0);assert.deepEqual([...triggers.keys()],['existing-menu-job']);
    if(flag==='occupied')assert.equal(target.v.get('9:13'),'manual');
  }
});

test('rollback an obstructed new spill, repair a missing timer, and never reclaim a hand-edited anchor',()=>{
  const {ctx,target,names,tabs,mock,triggers}=sandbox();ctx.PV_Installer();const [nr]=names.values(),saved=target.getRange('A9').getFormula();
  target.obstructed=true;mock.reply=reply(csv([example(6),example(4)]));assert.throws(()=>ctx.PV_Actualiser(),/PV_AFFICHAGE_A9_IMPOSSIBLE/);
  assert.equal(nr.getRange().getColumn(),1);assert.equal(nr.getRange().getNumRows(),1);assert.equal(tabs[2].v.get('1:5'),'00001');assert.equal(target.getRange('A9').getFormula(),saved);
  target.obstructed=false;const oldTimer=[...triggers.keys()].find(id=>id!=='existing-menu-job');triggers.delete(oldTimer);ctx.PV_Installer();assert.equal(triggers.size,2);
  assert.equal(nr.getRange().getNumRows(),2);assert.equal(tabs[2].v.get('1:18'),'00006');
  target.getRange('A9').setFormula('=MY_LEDGER()');const before=mock.reqs.length;assert.throws(()=>ctx.PV_OrdersTimer(),/PV_A9_MODIFIEE/);
  assert.equal(mock.reqs.length,before);assert.equal(target.getRange('A9').getFormula(),'=MY_LEDGER()');
});
