// Only generated workbooks and a disposable offline CRM. Exercise the actual
// release HTML, worker and downloaded CSV, not a reimplementation of them.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const {pathToFileURL}=require('node:url');
const {chromium}=require('playwright-core'),X=require('@e965/xlsx');
const root=path.join(__dirname,'..'),schema=['Traking','Type','BL','Order','Store','Client','Tél','Adresse','Statut','Date','Ref 1'];
const shop='Slim-Bio-MR',base=1796000000000600;
const row=(t,n,s=shop)=>[t,'Livraison','BL-X',n,s,'Private fixture','0600000000','A;\tB\r\n"C"','Retour',45000,'not an order'];
const buffer=(rows,type='xlsx',update=()=>{})=>{
  const wb=X.utils.book_new(),s=X.utils.aoa_to_sheet(rows);X.utils.book_append_sheet(wb,s,'الطلبيات');
  wb.Workbook={Views:[{RTL:true}]};update(s,wb);return X.write(wb,{type:'buffer',bookType:type,compression:true});
};
const archive=path.join(root,'downloads/Digylog-Excel-vers-CRM.zip');
async function open(t) {
  const dir=fs.mkdtempSync(path.join(os.tmpdir(),'crm-local-tracking-test-'));t.after(()=>fs.rmSync(dir,{recursive:true,force:true}));
  execFileSync('python3',['-c',`from sys import argv; from zipfile import ZipFile\nwith ZipFile(argv[1]) as z:\n assert z.namelist()==['Ouvrir-Tracking.html'] and z.testzip() is None\n z.extract('Ouvrir-Tracking.html',argv[2])`,archive,dir]);
  const b=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(()=>b.close());
  const ctx=await b.newContext({offline:true,serviceWorkers:'block'}),p=await ctx.newPage(),net=[],errors=[];
  ctx.on('request',r=>{if(/^https?:/.test(r.url()))net.push(r.method());});p.on('pageerror',e=>errors.push(e.message));
  await p.goto(pathToFileURL(path.join(dir,'Ouvrir-Tracking.html')).href);
  t.after(()=>{assert.deepEqual(net,[]);assert.deepEqual(errors,[]);});
  async function pick(bytes,name='Extraire.xlsx'){
    await p.locator('#source').setInputFiles({name,mimeType:'application/octet-stream',buffer:bytes});
    await p.waitForFunction(()=>!document.querySelector('#result').hidden||document.querySelector('#msg.bad:not([hidden])'),null,{timeout:50000});
  }
  async function download(){
    assert.ok(await p.locator('#result').isVisible(),await p.locator('#msg').textContent());
    const event=p.waitForEvent('download');await p.locator('#download').click();const d=await event;
    assert.equal(d.suggestedFilename(),'Tracking-CRM.csv');const chunks=[];for await (const c of await d.createReadStream())chunks.push(c);
    return Buffer.concat(chunks);
  }
  return {p,b,pick,download};
}
const readTable=require('node:vm').runInNewContext(fs.readFileSync(path.join(root,'digylog-routing/tracking-source.js'),'utf8')+';pvFillReadTable',{TextEncoder});
const parse=async b=>JSON.parse(JSON.stringify(await readTable(b.toString('utf8'))));

test('the offline release reads 4,452 wide RTL Digylog rows; actual v3.4.1 no-save planner checks literal claims, not file order or private columns',async t=>{
  const tool=await open(t);
  const rows=[schema,row('0000071',String(base+1)),row('sM-002',base+2),row('Shared-03',String(base+3)),row('SHARED-03','Old-ABC'),
    row('Shop-04',String(base+4),'Other shop'),row('Keep-05',String(base+5)),row('First-06',String(base+6)),row('Second-06',String(base+6)),
    row('Held-07',base),row('HELD-07',String(base+7)),row('Part-08',String(base+8)),row(null,String(base+8)),row('0000071',String(base+1))];
  for(let i=rows.length;i<=4452;i++)rows.push(row('Other-'+i,String(7000000+i)));
  await tool.pick(buffer(rows));const bytes=await tool.download();assert.match(await tool.p.locator('#counts').textContent(),/4452/);
  assert.match(bytes.toString('utf8'),/^\uFEFFNum;Tracking;Store\r\n/);assert.doesNotMatch(bytes.toString('utf8'),/0600000000|Private fixture|Livraison|BL-X|not an order|Old-ABC|Adresse|Retour/);
  const v=await parse(bytes);assert.equal(v.kind,'seller');assert.equal(v.count,4453); // uncertain long numeric ref reserved as two half-claims
  assert.deepEqual(v.pairs.slice(0,4),[[String(base+1),'0000071',shop],[String(base+2),'sM-002',shop],[String(base+3),'Shared-03',shop],['','SHARED-03',shop]]);
  assert.deepEqual(v.pairs.slice(8,10),[[String(base),'',shop],['','Held-07',shop]]);
  const {createDemo}=await import('../preview/runtime.mjs'),{php}=await createDemo();t.after(()=>php.exit());
  const snapshot='/demo/crm_data.json',key='paraveda_orders_v5',read=()=>JSON.parse(php.readFileAsText(snapshot)),db=read(),seed=db[key].d[0];
  db[key].d=Array.from({length:10},(_,i)=>({...seed,id:base+i,idCmd:'1',agent:'Meryam',boutique:shop,nom:'Private fixture',telephone:'0600000000',statut:'Confirmé',livraison:'Retour',tracking:i===5?'Keep-05':''}));
  php.writeFile(snapshot,JSON.stringify(db));const before=php.readFileAsText(snapshot);
  // Reproduce the old malformed paste on the installed form, clear only that
  // input, select the converter download and stop at the automatic dry run.
  const form=execFileSync('python3',['-c',"from build_digylog_routing import route_admin; print(route_admin('paraveda-preview-only'))"],{cwd:path.join(root,'tools')});
  const ctx=await tool.b.newContext(),p=await ctx.newPage(),ops=[],origin='https://crm.example.test';let r;
  await p.addInitScript(()=>{localStorage.setItem('paraveda_session_v1','9001');localStorage.setItem('paraveda_users_v1','[{"id":9001,"role":"admin"}]');});
  await p.route('**/*',async route=>{
    const req=route.request(),u=new URL(req.url());if(u.origin!==origin)return route.abort();
    if(u.pathname==='/form.html')return route.fulfill({contentType:'text/html; charset=utf-8',body:form});
    if(u.pathname+u.search!=='/api.php?tracking-fill=1'||req.method()!=='POST')return route.abort();
    const body=req.postDataJSON();ops.push(body.op);assert.equal(body.op,'tracking-preview');assert.deepEqual(body.pairs,v.pairs);
    r=await php.run({scriptPath:'/demo/api.php',relativeUri:u.pathname+u.search,method:'POST',headers:{'Content-Type':'application/json','X-Sync-Token':req.headers()['x-sync-token'],'Sec-Fetch-Site':'same-origin'},body:req.postDataBuffer()});
    return route.fulfill({status:r.httpStatusCode,contentType:'application/json',body:Buffer.from(r.bytes)});
  });
  await p.goto(origin+'/form.html?tracking=1');await p.locator('#fillSource summary').click();await p.locator('#fillOwner').fill('preview-owner-code-only');
  await p.locator('#fillText').fill('Num\tTraking\tStore\n123\tXYZ\tShop\textra');await p.locator('#fillScan').click();await p.locator('#fillMsg').getByText(/راجع تنسيق الملف/).waitFor();assert.deepEqual(ops,[]);
  await p.locator('#fillReset').click();assert.equal(await p.locator('#fillText').inputValue(),'');
  await p.locator('#fillFile').setInputFiles({name:'Tracking-CRM.csv',mimeType:'text/csv',buffer:bytes});await p.locator('#fillCounts').getByText(/جاهزة: 2/).waitFor();assert.deepEqual(ops,['tracking-preview']);
  assert.equal(r.httpStatusCode,200);const states=new Map(r.json.items.filter(r=>r[2]!=='invalid').map(r=>[r[0],r[2]]));
  assert.deepEqual(db[key].d.map(o=>states.get(String(o.id))),['source-check','ready','ready','conflict','store-check','already','conflict','conflict','source-check','missing']);
  assert.equal(r.json.counts.ready,2);assert.equal(php.readFileAsText(snapshot),before);assert.equal(php.fileExists('/demo/.demo-attempts.json'),false);
});

test('offline file reads: BIFF XLS, SpreadsheetML, HTML-as-XLS, CSV and UTF-16 tab-separated; exact digits and same-row shop only',async t=>{
  const tool=await open(t),rows=[schema,row('000071',String(base+1),'Boutique; "Été"'),row('S-02',base+2),row('S-03','Not-a-CRM-Num')];
  for(const type of ['xlsx','biff8','xlml','html']){
    await tool.pick(buffer(rows,type),type==='xlsx'?'Digylog.xlsx':'Digylog.xls');const out=await parse(await tool.download());
    assert.deepEqual(out.pairs,[[String(base+1),'000071','Boutique; "Été"'],[type==='html'?'':String(base+2),'S-02',shop],['','S-03',shop]],type); // HTML displays the numeric cell in exponent form
  }
  for(const [sep,enc,name] of [[';','utf8','rapport.csv'],[',','utf8','rapport.csv'],['\t','utf16le','rapport.xls']]){
    const quote=v=>'"'+String(v).replace(/"/g,'""')+'"';
    const source='\uFEFFsep='+sep+'\r\n'+[schema,...rows.slice(1)].map(r=>r.map(quote).join(sep)).join('\r\n');
    await tool.pick(Buffer.from(source,enc),name);const out=await parse(await tool.download());
    assert.deepEqual(out.pairs,[[String(base+1),'000071','Boutique; "Été"'],[String(base+2),'S-02',shop],['','S-03',shop]]);
  }
  await tool.pick(Buffer.from('Tracking;Num\r\n00001;90071992547409931234'),'canonical.tsv');assert.deepEqual((await parse(await tool.download())).pairs,[['90071992547409931234','00001']]);
});

test('no partial download after unsafe formulas/headers/layouts; no guesses from BL, lossy Excel digits or other sheets',async t=>{
  const tool=await open(t),rows=[schema,row('Good-01',String(base+1)),row('Good-02',base+2)];
  const cases=[
    [Buffer.from('Traking;Order;Store\nabc;123;shop'),/Order/], // Order (unlike Num) is ambiguous without export fingerprint
    [Buffer.from('Traking;BL;Tél\nabc;123;0600000000'),/Order/],
    [Buffer.from('Num;Tracking;Nom\n123;OK-A;N\n456;OK-B'),/سطور/],
    [Buffer.from('Num;Tracking\n123;OK-A\nTracking;Num'),/عناوين/],
    [Buffer.from('Num;Tracking;Num\n123;ok1;456'),/عناوين/],
    [buffer(rows,'xlsx',s=>{s.D3={t:'n',v:base+2,f:'1+1'};}),/صيغة/],
    [buffer(rows,'xlsx',s=>{s.A3={t:'n',v:71,z:'0000000'};}),/Tracking/],
    [buffer(rows,'xlsx',(s,wb)=>X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(rows),'Autre')),/ورقة/],
    [buffer(rows,'xlsx',s=>{s['!merges']=[X.utils.decode_range('D2:D3')];}),/مدموجة/],
    [buffer([schema,row('Only-rounded',base)]),/Excel/],
    [buffer([schema,row('Only-scientific','1.796E+15')]),/مرجع/],
    [buffer([schema,row('Only-short','OldRef-A')]),/مرجع/]
  ];
  await tool.pick(buffer(rows));await tool.download();
  for(const [bytes,hint] of cases){
    await tool.pick(bytes);assert.ok(await tool.p.locator('#result').isHidden());assert.match(await tool.p.locator('#msg').textContent(),hint);
    assert.equal(await tool.p.locator('#download').getAttribute('href'),null);
  }
});

test('phone reader: Excel, BIFF, XML, HTML, UTF-16 and CSV without any merchant reference; unsafe layouts never yield a partial file',()=>{
  const vm=require('node:vm'),context={self:{},Uint8Array,TextEncoder,TextDecoder};let reply;
  context.self.postMessage=r=>{reply=JSON.parse(JSON.stringify(r))};
  const worker=execFileSync('python3',['-c','from build_tracking_converter import phone_worker; print(phone_worker())'],{cwd:path.join(root,'tools'),encoding:'utf8',maxBuffer:2e6});vm.runInNewContext(worker,context);
  const run=b=>{reply=null;context.self.onmessage({data:Uint8Array.from(b).buffer});return reply};
  const rows=[['Téléphone','Client','Traking','Store'],['+212 6 00 00 00 01','Private name','0000071','Shop'],['0700000002','X','T-002','Shop']];
  const expect=[['+212 6 00 00 00 01','0000071','Shop'],['0700000002','T-002','Shop']];
  for(const type of ['xlsx','biff8','xlml','html']){const r=run(buffer(rows,type));assert.equal(r.ok,true,type);assert.deepEqual(r.phones,expect,type);}
  for(const [enc,sep] of [['utf8',';'],['utf16le','\t'],['utf8',',']]){
    const source='\uFEFF'+rows.map(r=>r.join(sep)).join('\r\n');assert.deepEqual(run(Buffer.from(source,enc)).phones,expect);
  }
  const pair=[['Traking','Tél'],['000002',600000002],['PARTIAL','06XX'],[null,'0600000003']];
  assert.deepEqual(run(buffer(pair,'xlsx',s=>s.B2.z='0000000000')).phones,[['600000002','000002',''],['06/','PARTIAL',''],['0600000003','','']]);
  for(const [bytes,why] of [
    [Buffer.from('Num;Tracking\n123;T-01'),'no-phone'],[Buffer.from('Téléphone;BL\n0600000001;B001'),'no-tracking'],
    [Buffer.from('id;idCmd;telephone;tracking\n5;1;0600000001;KEEP'),'not-carrier'],[Buffer.from('Tél;Téléphone;Traking\n1;2;CODE'),'headers'],
    [buffer([...rows,['Ref 1','Tél','Order','Traking']]),'headers'],[buffer(rows,'xlsx',s=>s.A2={v:6,t:'n',f:'1+5'}),'formula'],
    [buffer(rows,'xlsx',s=>s['!merges']=[X.utils.decode_range('A2:A3')]),'merged'],[buffer(rows,'xlsx',(s,wb)=>X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(rows),'More')),'sheets'],
    [buffer(pair,'xlsx',s=>s.B2.z='0000000000000000'),'phone-format'],[buffer(pair,'xlsx',s=>s.A2={t:'n',v:2,z:'000000'}),'numeric-code'],
    [Buffer.from('Tél;Tracking\n0600000001;1.26E+16'),'numeric-code'],[Buffer.from('Tél;Tracking\n0600000001;T-01\n0600000002;T-02;EXTRA'),'rows']
  ])assert.deepEqual(run(bytes),{ok:false,why});
});
