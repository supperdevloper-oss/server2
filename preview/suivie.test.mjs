// Actual PHP worker, isolated store, synthetic wire responses. Never load a
// hosting snapshot, call the seller or use deployment credentials in a test.
import test from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {createDemo} from './runtime.mjs';
import {setPhpIniEntries} from '@php-wasm/universal';

const K='paraveda_orders_v5', H={'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only','Sec-Fetch-Site':'same-origin'};
const ownerCode='preview-owner-code-only',url='/api.php?suivie=1',scope='all-tracked-final-v1',cfg='.pv-suivie-config.php';
const row=(id,tracking,more={})=>({id,idCmd:'1',nom:'Synthetic only',agent:'Meryam',telephone:'0600000000',statut:'Appel-1',livraison:'Expédier vers',dateCreation:'2024-04-04',dateLiv:'',tracking,_u:1000,_f:{livraison:700,statut:400},...more});
const ev=(status,date='2026-11-25',more={})=>({date,type:'Changement Status','new value':status,...more});
async function site(t,rows,{restricted=true}={}) {
  const {php}=await createDemo({restricted});t.after(()=>php.exit());
  const txt=n=>php.readFileAsText('/demo/'+n),read=n=>JSON.parse(txt(n)),put=(n,v)=>php.writeFile('/demo/'+n,JSON.stringify(v));
  const db=read('crm_data.json');db[K].d=rows;db.custom_sheets_v1.d={Sheet:{headers:['X'],rows:[['unchanged']]}};put('crm_data.json',db);
  let now=1800000000; // deterministic calendar minute, not the test machine clock
  const advance=(n=310)=>put('.clock',now+=n);advance(0);
  const api=txt('api.php'),a=api.indexOf('function pv_sv_get('),b=api.indexOf('function pv_view_token()',a);
  assert.ok(a>0&&b>a);php.writeFile('/demo/api.php',api.slice(0,a)+"function pv_sv_test_clock(){return (int)file_get_contents(__DIR__.'/.clock');}\n"+api.slice(a,b).replace(/\btime\(\)/g,'pv_sv_test_clock()')+api.slice(b));
  const req=(body,headers=H,uri=url,method='POST')=>php.run({scriptPath:'/demo/api.php',relativeUri:uri,method,headers,...(body?{body:Buffer.from(JSON.stringify(body))}:{})});
  const call=(op,more={},headers=H)=>req({action:'digylog_suivie',op,adminId:9001,...more},headers);
  const op=async(name,more={})=>{const r=await call(name,more);assert.equal(r.httpStatusCode,200,r.text);return r.json};
  const enable=async(extra={})=>op('enable',{revision:(await op('view')).revision,ownerCode,scope,...extra});
  const routes={};const history=(tr,events)=>routes['/historics?trackings='+tr]=[200,{[tr]:events}];
  const info=(tr,v)=>routes['/order/'+tr+'/infos']=[200,v];const save=()=>put('.demo-carrier.json',routes);
  return {php,txt,read,put,db,advance,req,call,op,enable,routes,history,info,save,orders:()=>read('crm_data.json')[K].d,counts:()=>php.fileExists('/demo/.demo-suivie-calls.json')?read('.demo-suivie-calls.json'): {}};
}

test('Suivie reads all periods/statuses by unique saved tracking: writes exactly the final enum/field clocks, never statut, dates, parcels or an existing route setting',async t=>{
  const rows=[row(1,'A-01'),row(2,'B-02',{livraison:'Livrée',dlSent:1,_pvRoute:{state:'created'}}),row(3,'C-03',{livraison:'Retour'}),row(4,'0044'),row(5,'E-05',{livraison:'Livrée'}),row(6,'F-06'),row(7,'G-07'),row(8,'H-08'),row(9,'I-09'),row(10,'J-10'),row(11,'K-11'),row(12,'L-12'),row(13,' — '),row(14,' l-12 ',{_d:1}),row(15,'X-15',{_del:1,dlTracking:'K-11'}),row(16,'Bad code'),row(12345,'12345'),row(17,'0600000000')];
  const s=await site(t,rows);s.history('A-01',[ev('Livrée'),ev('En cours de livraison','2026-10-01'),ev('Private text','2099-01-01',{type:'Changement adresse'})]);
  s.history('B-02',[ev('Retournée'),ev('Livrée','2026-03-01')]);s.history('C-03',[ev('Livré')]);s.history('0044',[ev('Livrée','2026-10-01'),ev('Retour en cours','2026-11-01')]);s.history('E-05',[ev(6)]);s.history('F-06',[ev('Annulée')]);s.history('G-07',[ev('Refusée')]);s.history('H-08',[ev('Non livrée')]);
  s.history('I-09',[ev(8)]);s.history('J-10',[ev('Retournée','25/11/2026',{'old value':'Livrée'}),ev('Livrée','25/11/2026',{'old value':'En cours de livraison'})]);s.save();
  const before=s.read('crm_data.json'),legacy=s.txt('digylog_cfg.json');const v=await s.op('view');assert.equal(v.enabled,false);assert.deepEqual(v.coverage,{published:16,eligible:10,without:1,review:5});assert.deepEqual(s.counts(),{});
  await s.enable();assert.deepEqual(s.read('crm_data.json'),before);const partial=await s.op('step');assert.equal(partial.counts.checked,5);assert.equal(partial.completed,0);const result=await s.op('step');assert.ok(result.completed);assert.deepEqual(result.counts,{checked:10,delivered:2,returned:3,same:1,other:4,unverified:0,changedRow:0});assert.equal(s.counts().info,10);
  const changed=s.read('crm_data.json'),expect=new Map([[0,'Livrée'],[1,'Retour'],[2,'Livrée'],[8,'Retour'],[9,'Retour']]);
  rows.forEach((o,i)=>{const n=changed[K].d[i];if(expect.has(i)){const stamp=n._f.livraison;assert.ok(stamp>o._f.livraison);assert.deepEqual(n,{...o,livraison:expect.get(i),_u:stamp,_f:{...o._f,livraison:stamp}})}else assert.deepEqual(n,o)});
  assert.deepEqual({...changed,[K]:before[K]},before);const n=s.counts().history;assert.equal((await s.op('step')).counts.checked,10);assert.equal(s.counts().history,n);
  s.advance();await s.op('step');const repeat=await s.op('step');assert.equal(repeat.counts.same,6);assert.equal(repeat.counts.delivered+repeat.counts.returned,0);assert.deepEqual(s.read('crm_data.json'),changed);
  assert.equal(s.txt('digylog_cfg.json'),legacy);assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);assert.equal(s.php.fileExists('/demo/.pv-digylog-config.php'),false);
});

test('blank optional Digylog status aliases do not veto one explicit state; nonempty conflicts and all-empty replies still fail closed',async t=>{
  const s=await site(t,[row(701,'BLANK-701'),row(702,'CONFLICT-702'),row(703,'EMPTY-703')]);
  s.history('BLANK-701',[ev('Livrée','2026-11-25',{statusName:null,status_name:'',statut:'   ',status:null,idStatus:null,statusId:'',status_id:'—',id_status:''})]);
  s.info('BLANK-701',{tracking:'BLANK-701',statusName:'Livrée',status_name:'',statut:null,status:' ',idStatus:null,statusId:'',status_id:'—',id_status:'',updatedAt:'2026-11-26T12:00:00Z'});
  s.history('CONFLICT-702',[ev('Livrée','2026-11-25',{statusName:'Retour'})]);
  s.info('CONFLICT-702',{tracking:'CONFLICT-702',statusName:'Livrée',status:'Retour',updatedAt:'2026-11-26T12:00:00Z'});
  s.history('EMPTY-703',[ev('','2026-11-25',{statusName:null,status_name:'',status:null,idStatus:null})]);
  s.info('EMPTY-703',{tracking:'EMPTY-703',statusName:null,status_name:'',status:null,idStatus:null,updatedAt:'2026-11-26T12:00:00Z'});
  s.save();await s.enable();const p=await s.op('step');
  assert.deepEqual(p.counts,{checked:3,delivered:1,returned:0,same:0,other:0,unverified:2,changedRow:0});
  assert.deepEqual(s.orders().map(o=>o.livraison),['Livrée','Expédier vers','Expédier vers']);
});

test('Suivie requires live admin + owner opt-in and verified GET permission, never echoes/saves a rejected jeton or runs a migration, webhook or sender',async t=>{
  const s=await site(t,[row(80,'T-80')]);s.history('T-80',[ev('Livrée')]);s.save();for(const n of ['.city-price-cut-20261028.done','.commission-cut-20261028.done'])s.php.unlink('/demo/'+n);
  const before=s.txt('crm_data.json');const a={action:'digylog_suivie',op:'enable',adminId:9001,scope,revision:'',ownerCode};
  for(const [b,h,uri] of [[{...a,adminId:9010},H,url],[{...a,ownerCode:'bad'},H,url],[a,{...H,'Sec-Fetch-Site':'cross-site'},url],[a,{'Content-Type':'application/json'},url+'&token=paraveda-preview-only']])assert.equal((await s.req(b,h,uri)).httpStatusCode,403);
  for(const x of [{op:'enable',scope:'any'},{op:'step',tracking:'T-80',state:'Livrée'},{action:'digylog_route_work'},{op:'enable',key:K,d:[]}])assert.equal((await s.req({...a,...x})).httpStatusCode,422);
  assert.equal((await s.req(null,H,url,'GET')).httpStatusCode,405);assert.deepEqual(s.counts(),{});assert.equal(s.php.fileExists('/demo/'+cfg),false);
  const legacy=s.txt('digylog_cfg.json');s.put('.demo-routing.json',{...s.read('.demo-routing.json'),readKey:'dedicated-read-only'});
  assert.equal((await s.req(a)).json.err,'carrier-auth');assert.equal(s.php.fileExists('/demo/'+cfg),false);
  const v=await s.enable({apiToken:'Bearer dedicated-read-only'});assert.equal(v.enabled,true);assert.doesNotMatch(s.txt(cfg),/dedicated-read-only|revision|keyHash/);assert.match(s.txt(cfg),/^<\?php http_response_code/);assert.doesNotMatch(JSON.stringify(v),/dedicated-read-only|owner-code-only|keyHash|\.demo-|T-80/);
  assert.equal((await s.call('pause',{revision:'bad',ownerCode})).httpStatusCode,409);assert.equal((await s.op('pause',{revision:v.revision,ownerCode})).enabled,false);
  const calls=s.counts();await s.op('step');assert.deepEqual(s.counts(),calls);assert.equal(s.txt('crm_data.json'),before);assert.equal(s.txt('digylog_cfg.json'),legacy);
  assert.equal(s.php.fileExists('/demo/.city-price-cut-20261028.done'),false);assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);
});

test('Suivie never uses an older terminal event, unordered conflicting ties, a wrong parcel or carrier errors; bounded fallback moves its cursor, and safely picks up a later return',async t=>{
  const s=await site(t,[row(1,'A-01'),row(2,'B-02'),row(3,'C-03'),row(4,'D-04')]);
  s.history('A-01',[ev('Livrée','2026-11-25'),ev('En transit','2026-11-25')]);s.info('A-01',{order:{traking:'WRONG',status:'Livrée'}});
  s.history('B-02',[ev('Retournée','2026-11-25',{idStatus:6})]);s.info('B-02',{data:{order:{tracking:'b-02',status:{name:'Retournée',id:8},updatedAt:'2026-11-26'}}});
  s.history('C-03',[ev('Non livrée')]);s.history('D-04',[ev('Livrée','2026-11-20')]);s.save();await s.enable();
  let p=await s.op('step');assert.equal(p.counts.unverified,1);assert.ok(p.completed);assert.equal(p.counts.checked,4);assert.equal(p.counts.returned,1);assert.equal(p.counts.other,1);assert.equal(s.counts().info,4);
  assert.deepEqual(s.orders().map(o=>o.livraison),['Expédier vers','Retour','Expédier vers','Livrée']);
  // Late, older history and stale infos may not turn the returned parcel back into delivered.
  s.history('A-01',[ev('Reportée')]);s.history('B-02',[ev('Livrée','2026-11-01')]);s.info('B-02',{tracking:'B-02',status:'Livrée',updatedAt:'2026-11-20'});s.history('D-04',[ev('Retournée','2026-11-26')]);s.save();s.advance();p=await s.op('step');assert.equal(p.counts.unverified,1);assert.deepEqual(s.orders().map(o=>o.livraison),['Expédier vers','Retour','Expédier vers','Retour']);
  const outage=r=>{for(const tr of ['A-01','B-02','C-03','D-04'])s.routes['/historics?trackings='+tr]=r;s.save()};
  s.advance();outage([429,{message:'PRIVATE'}]);const before=s.txt('crm_data.json');p=await s.op('step');assert.equal(p.issue,'carrier-busy');assert.ok(p.retry>=60);assert.equal(p.held,false);const calls=s.counts();await s.op('step');assert.deepEqual(s.counts(),calls);assert.equal(s.txt('crm_data.json'),before);
  s.advance();outage([503,null]);assert.equal((await s.op('step')).issue,'carrier-unavailable');s.advance();outage([200,{success:false,error:'PRIVATE'}]);assert.equal((await s.op('step')).issue,'carrier-response');
  s.advance();outage([403,{}]);p=await s.op('step');assert.equal(p.issue,'carrier-auth');assert.equal(p.held,true);s.advance(3600);const prev=s.counts();await s.op('step');assert.deepEqual(s.counts(),prev);assert.equal(s.txt('crm_data.json'),before);
});

test('Suivie revalidates row identity, ownership and field clocks after network I/O against fresh mirror/journal, without clobbering concurrent edits',async t=>{
  const s=await site(t,[row(1,'A-01'),row(2,'B-02'),row(3,'C-03'),row(4,'D-04')],{restricted:false});
  for(const tr of ['A-01','B-02','C-03','D-04'])s.history(tr,[ev('Livrée')]);s.save();await s.enable();
  // Simulate an independent CRM save while the carrier GET is in flight. Done with no CRM lock held.
  const mirror=structuredClone(s.db);mirror[K].t+=10000;mirror[K].d[0]._f.livraison+=10;mirror[K].d[0].livraison='Retour';mirror[K].d[1].remarques='Keep mirror note';mirror[K].d.push(row(99,'c-03',{_d:1}));mirror[K].d[3].tracking='OTHER';
  s.php.mkdir('/crm-paraveda-data');const api=s.txt('api.php').replace('function pv_sv_get($path,$token,$until=null) {',"function pv_sv_get($path,$token,$until=null) { copy(__DIR__.'/next.json','/crm-paraveda-data/crm_data.json');");s.put('next.json',mirror);s.php.writeFile('/demo/api.php',api);
  const p=await s.op('step');assert.equal(p.counts.changedRow,3);assert.equal(p.counts.delivered,1);assert.deepEqual(s.orders().map(o=>o.livraison),['Retour','Livrée','Expédier vers','Expédier vers','Expédier vers']);assert.equal(s.orders()[1].remarques,'Keep mirror note');
  assert.deepEqual(s.read('crm_data.json'),JSON.parse(s.php.readFileAsText('/crm-paraveda-data/crm_data.json')));
});

test('same-day transition extension beats the previous terminal watermark; a truncated, contradictory or untyped history cannot reverse it',async t=>{
  const s=await site(t,[row(1,'T-01')]),first=ev('Livrée','2026-10-10',{'old value':'En transit'}),last=ev('Retor','2026-10-10',{'old value':'Livrée'});
  s.history('T-01',[first]);s.save();await s.enable();assert.equal((await s.op('step')).counts.delivered,1);
  s.advance();s.history('T-01',[last,first]);s.save();assert.equal((await s.op('step')).counts.returned,1);assert.equal(s.counts().info,2);
  s.advance();s.history('T-01',[first]);s.save();assert.equal((await s.op('step')).counts.unverified,1);assert.equal(s.orders()[0].livraison,'Retour');
  s.advance();s.history('T-01',[ev('Livrée','2026-11-25'),ev('En transit','2026-11-26',{type:''})]);s.save();assert.equal((await s.op('step')).counts.unverified,1);
  s.advance();s.history('T-01',[ev('Livrée','2026-11-26',{tracking:'OTHER'})]);s.info('T-01',{tracking:'OTHER',status:'Livrée'});s.save();assert.equal((await s.op('step')).counts.unverified,1);assert.equal(s.orders()[0].livraison,'Retour');
});

test('bounded sweeps visit the tail, retry missing/oversized/ambiguous evidence safely and revisit new codes on either side of the cursor',async t=>{
  const ids=Array.from({length:67},(_,i)=>'T-'+String(i).padStart(3,'0')),s=await site(t,ids.map((tr,i)=>row(i+1,tr)));
  for(const tr of ids)s.history(tr,[ev('Livrée')]);s.routes['/historics?trackings='+ids.slice(0,5).join(',')]=[413,{}];s.history(ids[20],[]);s.routes['/order/'+ids[20]+'/infos']=[403,{}];s.routes['/historics?trackings='+ids[58]]=[404,{}];s.save();await s.enable();
  let p=await s.op('step');assert.equal(p.counts.checked,5);assert.deepEqual(s.orders().map(o=>o.livraison),ids.map((_,i)=>i<5?'Livrée':'Expédier vers'));
  s.advance(6);p=await s.op('step');assert.equal(p.counts.delivered,10);assert.equal(p.completed,0);const d=s.read('crm_data.json');d[K].d.push(row(200,'A-new'),row(201,'Z-new'));d[K].t+=10000;s.put('crm_data.json',d);
  s.history('A-NEW',[ev('Retournée')]);s.history('Z-NEW',[ev('Retournée')]);s.save();
  for(let n=0;n<45&&!p.completed;n++){s.advance(6);p=await s.op('step')}
  assert.ok(p.completed);assert.equal(p.counts.checked,67);assert.equal(p.counts.delivered,65);assert.equal(p.counts.unverified,2);assert.deepEqual(s.orders().slice(-2).map(o=>o.livraison),['Expédier vers','Expédier vers']);
  s.advance();const firstPass=p.completed;delete s.routes['/historics?trackings='+ids.slice(0,5).join(',')];s.history(ids[20],[ev('Livrée')]);s.history(ids[58],[ev('Livrée')]);s.save();
  for(let n=0;n<45&&p.completed===firstPass;n++){s.advance(6);p=await s.op('step')}
  assert.ok(p.completed>firstPass);assert.deepEqual(p.counts,{checked:69,delivered:2,returned:2,same:65,other:0,unverified:0,changedRow:0});assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);
});

test('actual unattended CLI runs without browser headers or a web-only environment: historical row and later imported tracking, no dispatcher',async t=>{
  const s=await site(t,[row(1,'OLD-01',{livraison:'Livrée'}),row(2,'')]);const webKey='synthetic-fpm-only';
  s.php.writeFile('/demo/api.php',s.txt('api.php').replace('function pv_sv_get(',"putenv('DIGYLOG_API_TOKEN="+webKey+"');\nfunction pv_sv_get("));
  s.put('.demo-routing.json',{...s.read('.demo-routing.json'),readKey:webKey});s.history('OLD-01',[ev('Retournée')]);s.history('IMPORTED-02',[ev('Livrée')]);s.save();const active=await s.enable();assert.match(active.command,/ --digylog-suivie /);assert.equal(active.cronAt,0);
  const db=s.read('crm_data.json');db[K].d[1].tracking='IMPORTED-02';db[K].t+=1000;
  // cli() consumes a fresh PHP instance. The runner only observes the fixture at shutdown.
  const {php}=await createDemo();for(const n of [cfg,'.demo-routing.json','.demo-carrier.json'])php.writeFile('/demo/'+n,s.txt(n));php.writeFile('/demo/crm_data.json',JSON.stringify(db));
  php.writeFile('/demo/runner.php',`<?php register_shutdown_function(function(){ $c=pv_sv_cfg(pv_sv_store());$rows=json_decode(file_get_contents(__DIR__.'/crm_data.json'),true)['${K}']['d']; echo json_encode([array_column($rows,'livraison'),$c['completed']>0,$c['cronAt']>0,file_exists(__DIR__.'/.demo-attempts.json'),file_exists(__DIR__.'/.pv-digylog-config.php')],JSON_UNESCAPED_UNICODE); });require __DIR__.'/api.php';`);
  const r=await php.cli(['php','/demo/runner.php','--digylog-suivie','/demo']);const [out,status]=await Promise.all([r.stdoutText,r.exitCode]);assert.equal(status,0,out);assert.deepEqual(JSON.parse(out),[['Retour','Livrée'],true,true,false,false]);
});

test('Suivie selects across 2,646 published + 450 deleted rows with separate mirror under a 64 MiB PHP budget, five-group minute with bounded I/O',async t=>{
  const n=2646,old=Date.now()-500000;const rows=Array.from({length:n+450},(_,i)=>{const tr='S'+String(200000+i)+'CA',o=row(1796000000000000+i,tr,{nom:'Synthetic '+i,agent:i%2?'Meryam':'Hafida',_u:old,prix:190,qte:1,produit:'Article',adresse:'Adresse fictive '+i,ville:'Agadir',remarques:'note de test '.repeat(5),dateExp:'2024-04-05',commission:20,statut:'Confirmé',livraison:'Livrée',originLead:'Leader',waitingExitedAgent:'Meryam',waitingExitedQty:1,waitingExitedAt:old,waitingExitedClient:'Synthetic '+i,waitingExitedDate:'2024-04-05',waitingExitedBy:'fixture',carosellFlag:'',carousell:'',upsell:0,link:'',fees:''});o._f=Object.fromEntries(Object.keys(o).filter(k=>!k.startsWith('_')).map(k=>[k,old]));if(i>=n)o._del=1;return o;});
  const s=await site(t,rows,{restricted:false});s.php.mkdir('/crm-paraveda-data');s.php.writeFile('/crm-paraveda-data/crm_data.json',' '+s.txt('crm_data.json'));
  for(const o of rows.slice(0,25))s.history(o.tracking,[ev('Retournée')]);s.save();await setPhpIniEntries(s.php,{memory_limit:'64M'});
  const a=await s.enable();assert.deepEqual(a.coverage,{published:n,eligible:n,without:0,review:0});let p;for(let i=0;i<6;i++)p=await s.op('step');assert.equal(p.counts.returned,25);assert.equal(p.pace.checked,25);assert.equal(p.completed,0);assert.deepEqual(s.counts(),{history:26,info:25});
  const d=s.orders();assert.equal(d.length,n+450);assert.ok(d.every((o,i)=>o.livraison===(i<25?'Retour':'Livrée')));assert.equal(s.php.readFileAsText('/crm-paraveda-data/crm_data.json'),s.txt('crm_data.json'));
});

test('real Suivie transport contract offline: only a bounded Seller GET, no redirect, no customer data in the request; oversized or interrupted bodies cannot become evidence',async t=>{
  const {php}=await createDemo();t.after(()=>php.exit());const base=php.readFileAsText('/demo/api.php').match(/^function crm_dl_base\(\) \{[^\n]+\}/m)[0];
  const src=readFileSync(new URL('../digylog-routing/suivie-carrier.php',import.meta.url),'utf8').replace(/^<\?php\n/,'').replace(/\bcurl_(init|setopt_array|exec|getinfo|close)\b/g,'offline_$1');
  const mock=`<?php
function offline_init($url){return (object)['url'=>$url];}
function offline_setopt_array($ch,$opts){$ch->o=$opts;return true;}
function offline_getinfo($ch,$field){return 200;}
function offline_close($ch){}
function offline_exec($ch){$o=$ch->o;$GLOBALS['calls'][]=[$ch->url,$o[CURLOPT_HTTPGET],$o[CURLOPT_FOLLOWLOCATION],$o[CURLOPT_CONNECTTIMEOUT],$o[CURLOPT_TIMEOUT],$o[CURLOPT_HTTPHEADER],isset($o[CURLOPT_POSTFIELDS])];
  $put=$o[CURLOPT_WRITEFUNCTION];foreach($GLOBALS['chunks'] as $s)if($put($ch,$s)!==strlen($s))return false;return !$GLOBALS['failed'];}
function pv_route_denial($v){return '';}
${base}\n${src}
$chunks=['{"S-01":[{"date":"2026-11-01","type":"Changement Status","new value":"Livrée"}]}'];$failed=false;
list($err,$res)=pv_sv_histories(['S-01','S-02'],'synthetic-key');$chunks=[str_repeat('x',600000),str_repeat('y',600000)];$over=pv_sv_histories(['S-01'],'synthetic-key');
$chunks=['{"S-01":[]}'];$failed=true;$cut=pv_sv_histories(['S-01'],'synthetic-key');echo json_encode([$calls,$err,$res['S-01'][0],$over,$cut]);`;
  php.writeFile('/demo/transport.php',mock);const r=await php.run({scriptPath:'/demo/transport.php'});const [calls,err,state,over,cut]=r.json;
  assert.deepEqual(calls[0],['https://api.digylog.com/api/v2/seller/historics?trackings=S-01,S-02',true,false,3,7,['Accept: application/json','Referer: https://apiseller.digylog.com','Authorization: Bearer synthetic-key'],false]);assert.equal(err,'');assert.equal(state,'Livrée');assert.deepEqual(over,['batch-large',[]]);assert.deepEqual(cut,['carrier-unavailable',[]]);
});

// Execute the actual, single-use CLI SAPI against a copy of this synthetic
// site's disk, then carry its persisted state back to the web SAPI. No server,
// network access, real throttle sleeps, or HTTP stand-in for the cron command.
async function cron(s,exit=0,extraDisk=[]) {
  const {php}=await createDemo();const disk=['crm_data.json',cfg,'journal.log','.demo-suivie-calls.json',...extraDisk];
  for(const n of [...disk,'api.php','.clock','.demo-carrier.json','.demo-routing.json','digylog_cfg.json'])if(s.php.fileExists('/demo/'+n))php.writeFile('/demo/'+n,s.txt(n));
  php.writeFile('/demo/cron.php',`<?php register_shutdown_function(function(){ $out=[];foreach(${JSON.stringify(disk)} as $n)if(is_file(__DIR__.'/'.$n))$out[$n]=file_get_contents(__DIR__.'/'.$n);echo "\\nRESULT:".json_encode($out); });require __DIR__.'/api.php';`);
  const r=await php.cli(['php','/demo/cron.php','--digylog-suivie','/demo']);const [text,status]=await Promise.all([r.stdoutText,r.exitCode]);const [message,data]=text.split('\nRESULT:');assert.equal(status,exit,message);
  for(const [n,v] of Object.entries(JSON.parse(data)))s.php.writeFile('/demo/'+n,v);
  return s.op('view');
}

test('real minute scheduler sustains 25 exact writebacks in consecutive calendar minutes despite missing bulk history; same-minute tab/cron reentry cannot double spend',async t=>{
  const rows=Array.from({length:57},(_,i)=>row(101+i,'S-'+(300+i))),s=await site(t,rows);
  for(const [i,o] of rows.entries())s.info(o.tracking,{tracking:o.tracking,status:i%2?'Retournée':'Livrée'});s.save();await s.enable();
  // A web tab got there first, while the scheduled job had not started. The
  // other twenty slots remain available to that SAME minute's one CLI tick.
  let p=await s.op('step');assert.deepEqual(p.pace,{target:25,minute:1800000000,checked:5,written:5});
  p=await cron(s);assert.equal(p.counts.checked,25);assert.equal(p.pace.written,25);assert.equal(p.cronRecent,true);assert.equal(p.retry,60);
  const calls=s.counts();await s.op('step');p=await cron(s);assert.deepEqual(s.counts(),calls);assert.equal(p.counts.checked,25);
  // One probe + 25 independently keyed history reads and 25 cards in five
  // waves. Empty histories do not trigger a bulk backstop when cards suffice.
  assert.deepEqual(calls,{history:26,info:25});
  s.advance(60);p=await s.op('step');assert.equal(p.pace.checked,25);assert.deepEqual(s.counts(),calls,'browser only observes a recent cron');
  p=await cron(s);assert.deepEqual(p.pace,{target:25,minute:1800000060,checked:25,written:25});assert.equal(p.counts.checked,50);assert.equal(p.completed,0);
  s.advance(60);p=await cron(s);assert.equal(p.pace.checked,7);assert.equal(p.pace.written,7);assert.ok(p.completed);assert.equal(p.counts.checked,57);
  assert.deepEqual(s.orders().map(o=>o.livraison),rows.map((_,i)=>i%2?'Retour':'Livrée'));assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);
  s.advance(60);p=await cron(s);assert.equal(p.pace.checked,25);assert.equal(p.pace.written,0);assert.equal(p.counts.same,25); // rechecking isn't 25 mutations
});

test('exact histories take precedence; a bulk-only backstop can recover a genuinely absent code, never positional results or contradictory infos; 429 pauses the entire wave and resumes its cursor',async t=>{
  const ids=Array.from({length:25},(_,i)=>'S-'+(400+i)),s=await site(t,ids.map((tr,i)=>row(i+1,tr)));
  for(let i=0;i<ids.length;i+=5){const [a,b,c,d,e]=ids.slice(i,i+5);
    s.routes['/historics?trackings='+ids.slice(i,i+5).join(',')]=[200,{[a]:[ev('Retournée')],[b]:[]}];
    s.history(b,[ev('Livrée')]);s.info(b,{order:{hub_id:1}});s.info(c,{traking:c,status:'Livrée'});
    s.info(d,{traking:'OTHER',status:'Livrée'});s.history(d,[ev('Retournée')]); // wrong echo never "repaired" into a write
    s.history(e,[ev('Refusée'),ev('Livrée','2024-01-01')]);
  }
  const fail='/order/'+ids[12]+'/infos';const good=s.routes[fail];s.routes[fail]=[429,{}];s.save();await s.enable();
  let p=await cron(s,1);assert.equal(p.issue,'carrier-busy');assert.equal(p.counts.checked,10);assert.equal(p.pace.written,6);assert.ok(p.retry>=60);
  const n=s.counts();await cron(s,1);assert.deepEqual(s.counts(),n,'no requests while deferred');assert.ok(s.orders().slice(10).every(o=>o.livraison==='Expédier vers'));
  s.routes[fail]=good;s.save();s.advance(60);p=await cron(s);assert.equal(p.pace.checked,15);assert.equal(p.pace.written,9);assert.ok(p.completed);assert.equal(p.issue,'');
  assert.deepEqual(p.counts,{checked:25,returned:5,delivered:10,same:0,other:5,unverified:5,changedRow:0});assert.deepEqual(s.orders().map(o=>o.livraison),ids.map((_,i)=>['Retour','Livrée','Livrée','Expédier vers','Expédier vers'][i%5]));
});

test('serial-only host and a local deadline: count only the completed prefix, then pick up its tail; pause still stops cron',async t=>{
  const ids=Array.from({length:30},(_,i)=>'T-'+(120+i)),s=await site(t,ids.map((tr,i)=>row(i+1,tr)));
  s.php.writeFile('/demo/api.php',s.txt('api.php').replace('function pv_sv_width() { return PV_SV_GROUP; }','function pv_sv_width() { return 1; }'));
  for(const tr of ids)s.info(tr,{tracking:tr,status:'Retournée'});const stop='/order/'+ids[2]+'/infos',saved=s.routes[stop];s.routes[stop]=[0,{},'tick-end'];s.save();await s.enable();
  let p=await s.op('step');assert.equal(p.counts.checked,2);assert.equal(p.counts.returned,2);assert.equal(p.pace.checked,2);assert.equal(p.completed,0);assert.ok(s.orders().slice(2).every(o=>o.livraison==='Expédier vers'));
  s.routes[stop]=saved;s.save();p=await cron(s);assert.equal(p.counts.checked,25);assert.equal(p.pace.written,25);assert.ok(s.orders().slice(0,25).every(o=>o.livraison==='Retour'));assert.ok(s.orders().slice(25).every(o=>o.livraison==='Expédier vers'));
  await s.op('pause',{ownerCode,revision:p.revision});s.advance(60);const calls=s.counts();assert.equal((await cron(s)).enabled,false);assert.deepEqual(s.counts(),calls);
});

test('production cURL multi wave with offline handles: five bounded GETs, out-of-order and interrupted responses stay bound to their parcel; every handle removed and closed',async t=>{
  const {php}=await createDemo();t.after(()=>php.exit());const base=php.readFileAsText('/demo/api.php').match(/^function crm_dl_base\(\) \{[^\n]+\}/m)[0];
  const transport=readFileSync(new URL('../digylog-routing/suivie-carrier.php',import.meta.url),'utf8').replace(/^<\?php\n/,'').replace(/\bcurl_/g,'wire_');
  const script=`<?php
const PV_SV_GROUP=5;
function wire_init($url){return (object)['url'=>$url,'k'=>basename(dirname($url)),'http'=>200];}
function wire_setopt_array($ch,$o){$ch->opts=$o;return true;}
function wire_exec($ch){throw new Exception('unexpected serial call');}
function wire_getinfo($ch,$k){return $ch->http;}
function wire_close($ch){$GLOBALS['closed'][]=$ch->k;}
function wire_multi_init(){return (object)['pending'=>[],'msg'=>[]];}
function wire_multi_add_handle($m,$ch){$m->pending[]=$ch;$o=$ch->opts;$GLOBALS['wire'][]=[$ch->url,$o[CURLOPT_HTTPGET],$o[CURLOPT_FOLLOWLOCATION],$o[CURLOPT_TIMEOUT],$o[CURLOPT_HTTPHEADER],isset($o[CURLOPT_POSTFIELDS])];return CURLM_OK;}
function wire_multi_exec($m,&$active){$ch=array_pop($m->pending);$put=$ch->opts[CURLOPT_WRITEFUNCTION];$k=$ch->k;$ok=$put($ch,$k)===strlen($k);if($k==='T-3')$ok=$put($ch,str_repeat('x',1048576))===1048576;if($k==='T-4')$ch->http=429;$m->msg[]=['msg'=>CURLMSG_DONE,'handle'=>$ch,'result'=>$ok&&$k!=='T-2'?CURLE_OK:CURLE_WRITE_ERROR];$active=count($m->pending);return CURLM_OK;}
function wire_multi_select($m,$wait){return 1;}
function wire_multi_info_read($m){return array_shift($m->msg) ?: false;}
function wire_multi_remove_handle($m,$ch){$GLOBALS['removed'][]=$ch->k;return CURLM_OK;}
function wire_multi_close($m){}
${base}\n${transport}
$paths=[];for($i=1;$i<=5;$i++)$paths['T-'.$i]='/order/T-'.$i.'/infos';$res=pv_sv_gets($paths,'offline-only',microtime(true)+30);$past=pv_sv_gets($paths,'offline-only',microtime(true)-1);
try{pv_sv_gets($paths+['extra'=>'/ignored'],'offline-only',microtime(true)+10);$bounded=false;}catch(LogicException $e){$bounded=true;}
echo json_encode([$wire,$removed,$closed,$res,pv_sv_wave_issue($res,true),array_column($past,2),$bounded]);`;
  php.writeFile('/demo/pool.php',script);const r=await php.run({scriptPath:'/demo/pool.php'});assert.equal(r.exitCode,0,r.errors);const [wire,removed,closed,replies,issue,past,bounded]=r.json;
  const rev=['T-5','T-4','T-3','T-2','T-1'];assert.deepEqual(removed,rev);assert.deepEqual(closed,rev);assert.equal(wire.length,5);assert.equal(issue,'carrier-busy');assert.deepEqual(past,Array(5).fill('tick-end'));assert.equal(bounded,true);
  for(const [i,c] of wire.entries())assert.deepEqual(c,['https://api.digylog.com/api/v2/seller/order/T-'+(i+1)+'/infos',true,false,7,['Accept: application/json','Referer: https://apiseller.digylog.com','Authorization: Bearer offline-only'],false]);
  assert.deepEqual(replies,{'T-1':[200,'T-1',''],'T-2':[200,'T-2','transport'],'T-3':[200,'T-3','large'],'T-4':[429,'T-4',''],'T-5':[200,'T-5','']});
});

test('short CRM lock contention retries the local commit, not the carrier or the measured counters',async t=>{
  const s=await site(t,[row(1,'T-201'),row(2,'T-202')]);s.history('T-201',[ev('Retournée')]);s.history('T-202',[ev('Livrée')]);s.save();await s.enable();
  s.php.writeFile('/demo/api.php',s.txt('api.php').replace('function pv_route_lock($s,&$busy=null) {',`function pv_route_lock($s,&$busy=null) {static $n=0;if(basename($s['lock'])==='.crm.lock' && ++$n<3){$busy=true;return false;}`));
  const p=await s.op('step');assert.deepEqual(p.pace,{target:25,minute:1800000000,checked:2,written:2});assert.equal(p.counts.checked,2);assert.deepEqual(s.counts(),{history:3,info:2});assert.deepEqual(s.orders().map(o=>o.livraison),['Retour','Livrée']);
});

test('v3.6 sealed mid-sweep checkpoint, one-code split hint and read cooldown survive an upgrade without reactivation; timed fallback waves then check the next 25',async t=>{
  const rows=Array.from({length:130},(_,i)=>row(1000+i,'T-'+(500+i))),s=await site(t,rows);const key='only-this-read-account';s.put('.demo-routing.json',{...s.read('.demo-routing.json'),readKey:key});
  for(const [i,o] of rows.entries())s.info(o.tracking,{traking:o.tracking,idStatus:i%2?8:6,updatedAt:'2026-11-26'});s.save();const initial=await s.enable({apiToken:key});
  // Same revision and protected settings as the previous release. The first
  // yet-to-be-visited parcel already has newer evidence from an earlier sweep.
  s.php.writeFile('/demo/previous.php',`<?php register_shutdown_function(function(){ $s=pv_sv_store();$c=pv_sv_cfg($s);unset($c['pace']);$c['limit']=1;$c['resume']='T-628';$c['cursor']='T-596';$c['ceiling']='T-629';$c['counts']=array_replace(pv_sv_counts(),['checked'=>97,'delivered'=>1,'returned'=>1,'other'=>15,'same'=>80]);$c['seen']['T-597']=['other',1900000000];$c['next']=1800000045;pv_sv_save($s,$c); });require __DIR__.'/api.php';`);
  await s.php.run({scriptPath:'/demo/previous.php',relativeUri:url,method:'POST',headers:H,body:Buffer.from(JSON.stringify({action:'digylog_suivie',op:'view',adminId:9001}))});
  const protectedCfg=s.txt(cfg);let p=await s.op('view');assert.equal(s.txt(cfg),protectedCfg);assert.equal(p.counts.checked,97);assert.equal(p.enabled,true);assert.equal(p.pace.checked,0);
  const calls=s.counts();p=await cron(s);assert.deepEqual(s.counts(),calls);assert.equal(p.counts.checked,97);
  // Deterministic latency, not a live SLA: 2 seconds per exact-history wave and
  // 3 seconds for a five-wide fallback wave. The real scheduler's deadlines
  // and minute accounting see this elapsed time, not a zero-duration mock.
  const api=s.txt('api.php'),a=api.indexOf('function pv_sv_get('),b=api.indexOf('function pv_view_token()',a);
  const timed=api.slice(a,b).replaceAll('microtime(true)','((float)pv_sv_test_clock())')
    .replace('function pv_sv_gets($paths,$token,$until) {',"function pv_sv_gets($paths,$token,$until) { if($paths)file_put_contents(__DIR__.'/.clock',pv_sv_test_clock()+(strpos(reset($paths),'/historics?')===0?2:3));");
  s.php.writeFile('/demo/api.php',api.slice(0,a)+timed+api.slice(b));s.advance(60);p=await cron(s);
  assert.equal(p.lastAt,1800000085); // 5 checkpoints × (2s histories + 3s cards), not 50 serial requests
  assert.equal(p.revision,initial.revision);assert.equal(p.counts.checked,122);assert.equal(p.pace.checked,25);assert.equal(p.pace.written,24);assert.equal(p.counts.unverified,1);
  assert.deepEqual(s.orders().map(o=>o.livraison),rows.map((o,i)=>i>97&&i<122?(i%2?'Retour':'Livrée'):'Expédier vers'));assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);
});

test('delivered-star backlog: older CRM orders, dated transitions, newer exact current status and seller-specific IDs reach Suivie at 25/min without changing Tracking or Statut',async t=>{
  const rows=Array.from({length:25},(_,i)=>row(101+i,'STAR-'+(100+i),{statut:'Confirmé',dateCreation:'2024-09-10'})),s=await site(t,rows);
  s.routes['/statuses']=[200,{data:[{id:147,name:'Livrée *'},{id:45,name:'Reportée'}]}];
  for(const [i,{tracking:tr}] of rows.entries()){
    const past=ev('Reportée','2024-09-11'),at='2024-09-18';
    switch(i%5){
      case 0:s.history(tr,[ev('Livrée *',at,{'old value':'Reportée'}),past]);break;
      case 1:s.history(tr,[past]);s.info(tr,{traking:tr,status:'Livrée\u00a0*',motif:'Reportée',updatedAt:at});break;
      case 2:s.history(tr,[ev(147,at)]);break; // the directory belongs to this seller, not a dashboard filter number
      case 3:s.info(tr,{order:{tracking:tr,status:{name:'LIVRÉE\u202f*',id:147},updatedAt:at}});break;
      case 4:s.history(tr,[ev('Retournée','2024-09-19'),ev('Livrée *',at)]);break;
    }
  }
  s.save();await s.enable();const base=s.read('crm_data.json'),p=await cron(s);
  assert.deepEqual(p.counts,{checked:25,delivered:20,returned:5,same:0,other:0,unverified:0,changedRow:0});
  assert.equal(p.pace.written,25);const d=s.read('crm_data.json');assert.deepEqual({...d,[K]:base[K]},base);
  for(const [i,o] of d[K].d.entries())assert.deepEqual(o,{...rows[i],livraison:i%5===4?'Retour':'Livrée',_u:o._f.livraison,_f:{...rows[i]._f,livraison:o._f.livraison}});
  assert.deepEqual(s.counts(),{history:26,info:25,statuses:1});assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);
  s.advance(60);const p2=await cron(s);assert.equal(p2.counts.same,25);assert.equal(p2.pace.written,0);assert.deepEqual(s.read('crm_data.json'),d);
});

test('starred labels & local IDs are exact evidence, not substring matches, UI filter IDs, motifs or obsolete events',async t=>{
  const ids=Array.from({length:20},(_,i)=>'LABEL-'+(100+i)),rows=ids.map((tr,i)=>row(100+i,tr)),s=await site(t,rows);
  const old='2026-09-10',now='2026-09-12',today='2026-09-12 15:30:00';
  s.routes['/statuses']=[200,[{id:45,name:'Reportée'},{id:212,name:'Livrée *'},{id:212,name:'Refusée'},{id:310,name:'Livrée *',label:'Retournée'}]];
  for(const [i,label] of ['Non livrée *','Livrée **','Livrée partiellement *','Livrée * (à confirmer)','Retour en cours *','Refusée *'].entries())s.history(ids[i],[ev(label,now)]);
  s.history(ids[6],[ev(45,now)]);s.history(ids[7],[ev(987,now)]);s.history(ids[8],[ev('Livrée *',now,{idStatus:45})]);s.history(ids[9],[ev('Livrée *',now,{idStatus:8})]);
  s.history(ids[10],[ev(212,now)]);s.history(ids[11],[ev('Livrée *',now,{idStatus:310})]);
  s.history(ids[12],[ev('Livrée *',old),ev('Reportée',now)]);s.info(ids[12],{tracking:ids[12],status:'Livrée *',updatedAt:old});
  s.history(ids[13],[ev('Reportée',now)]);s.info(ids[13],{tracking:ids[13],status:'Livrée *',updatedAt:today}); // overlapping date-only history: not strictly newer
  s.history(ids[14],[ev('Reportée',now)]);s.info(ids[14],{tracking:ids[14],status:'Livrée *'}); // undated conflict
  s.history(ids[15],[ev('Reportée',old)]);s.info(ids[15],{tracking:'NOT-THIS-PARCEL',status:'Livrée *',updatedAt:now});
  s.history(ids[16],[ev('Reportée',now,{motif:'Livrée *'}),ev('Livrée *',today,{type:'Changement adresse'})]);
  s.history(ids[17],[ev('Livrée *',now,{tracking:'NOT-THIS-PARCEL'})]);s.info(ids[17],{status:'Livrée *'}); // no echo
  s.history(ids[18],[ev('Livrée*',now)]);s.history(ids[19],[ev('Livre\u0301e *',now,{idStatus:987})]); // valid name on this event does NOT make 987 a universal delivery ID
  s.save();await s.enable();const p=await cron(s);assert.equal(p.counts.checked,20);assert.equal(p.counts.delivered,2);assert.equal(p.counts.returned,0);assert.equal(p.pace.written,2);
  assert.deepEqual(s.orders().map(o=>o.livraison),ids.map((_,i)=>i>=18?'Livrée':'Expédier vers'));assert.equal(s.counts().statuses,1);
});

test('dictionary lookups are optional, bounded and credential scoped: rate limit does not move cursor, rejected or malformed mappings cannot authorize a terminal write',async t=>{
  const ids=['DIR-01','DIR-02'],s=await site(t,ids.map((tr,i)=>row(71+i,tr)));
  s.history(ids[0],[ev(145)]);s.history(ids[1],[ev('Livrée *')]);s.routes['/statuses']=[429,{message:'test'}];s.save();await s.enable();
  const before=s.txt('crm_data.json');let p=await cron(s,1);assert.equal(p.issue,'carrier-busy');assert.equal(p.counts.checked,0);assert.ok(p.retry>=60);assert.equal(s.txt('crm_data.json'),before);
  s.advance(60);s.routes['/statuses']=[200,{data:[{id:145,name:'Livrée *'}],success:false}];s.save();p=await cron(s);assert.equal(p.counts.unverified,1);assert.equal(p.counts.delivered,1);assert.equal(s.orders()[0].livraison,'Expédier vers');
  s.advance(60);s.routes['/statuses']=[403,{}];s.save();p=await cron(s);assert.equal(p.pace.written,0);assert.equal(p.counts.same,1);assert.equal(p.counts.unverified,1);
  s.advance(60);s.routes['/statuses']=[200,[{id:145,name:'Livrée *'}]];s.save();p=await cron(s);assert.equal(p.counts.delivered,1);assert.equal(s.orders()[0].livraison,'Livrée');
  s.advance(60);s.routes['/statuses']=[401,{}];s.save();p=await cron(s,1);assert.ok(p.held);assert.equal(p.issue,'carrier-auth');
});

test('in-place reclassification of a v3.6.1 other watermark needs the very same signed carrier edge or an exact current confirmation; newer return and ambiguous ties stay guarded',async t=>{
  const ids=['EDGE-01','EDGE-02','EDGE-03','EDGE-04','EDGE-05'],s=await site(t,ids.map((tr,i)=>row(71+i,tr,{livraison:i===3?'Retour':'Expédier vers'})));
  const day='2026-10-10',star=ev('Livrée *',day,{'old value':'Reportée'});for(const id of ids)s.history(id,[star]);s.info(ids[4],{tracking:ids[4],status:'Livrée *',updatedAt:day});s.save();const active=await s.enable();
  s.php.writeFile('/demo/watermarks.php',`<?php register_shutdown_function(function(){ $s=pv_sv_store();$c=pv_sv_cfg($s);$at=pv_sv_when('${day}'); $sig=hash('sha256',json_encode(['reportee','livree *',$at]));$c['seen']=['EDGE-01'=>['other',$at[0],$sig],'EDGE-02'=>['other',$at[0],str_repeat('a',64)],'EDGE-03'=>['other',$at[0]+86400,$sig],'EDGE-04'=>['Retour',$at[0],$sig],'EDGE-05'=>['other',$at[0],'']];pv_sv_save($s,$c); });require __DIR__.'/api.php';`);
  await s.php.run({scriptPath:'/demo/watermarks.php',relativeUri:url,method:'POST',headers:H,body:Buffer.from(JSON.stringify({action:'digylog_suivie',op:'view',adminId:9001}))});
  let p=await cron(s);assert.equal(p.revision,active.revision);assert.equal(p.counts.delivered,2);assert.equal(p.counts.unverified,3);assert.deepEqual(s.orders().map(o=>o.livraison),['Livrée','Expédier vers','Expédier vers','Retour','Livrée']);
  s.advance(60);s.history(ids[0],[ev('Retournée',day,{'old value':'Livrée *'}),star]);s.save();p=await cron(s);assert.equal(p.counts.returned,1);assert.equal(s.orders()[0].livraison,'Retour');
  s.advance(60);s.history(ids[0],[star]);s.save();p=await cron(s);assert.equal(p.pace.written,0);assert.equal(s.orders()[0].livraison,'Retour');
});

test('a newer nonfinal current status prevents a later replay of an older delivery; obsolete custom IDs never trigger directory reads',async t=>{
  const tr='TIME-01',s=await site(t,[row(51,tr)]);s.history(tr,[ev(777,'2024-09-01'),ev('Reportée','2024-09-02')]);s.info(tr,{tracking:tr,status:'Refusée',updatedAt:'2024-09-05'});s.routes['/statuses']=[429,{}];s.save();await s.enable();
  let p=await cron(s);assert.equal(p.issue,'');assert.equal(p.counts.other,1);assert.equal(s.counts().statuses,undefined);
  s.advance(60);s.history(tr,[ev('Livrée *','2024-09-03')]);s.info(tr,{hub_id:1});s.save();p=await cron(s);assert.equal(p.counts.unverified,1);assert.equal(p.pace.written,0);assert.equal(s.orders()[0].livraison,'Expédier vers');
});

test('one PHP lifetime never applies one seller status directory to a different credential',async t=>{
  const {php}=await createDemo();t.after(()=>php.exit());php.writeFile('/demo/dictionaries.php',`<?php register_shutdown_function(function(){ $out=[];foreach(['A'=>'Livrée *','B'=>'Refusée'] as $k=>$name){file_put_contents(__DIR__.'/.demo-routing.json',json_encode(['readKey'=>$k]));file_put_contents(__DIR__.'/.demo-carrier.json',json_encode(['/statuses'=>[200,[['id'=>119,'name'=>$name]]]]));for($i=0;$i<2;$i++) $out[]=pv_sv_directory($k,microtime(true)+15)[1][119];}file_put_contents(__DIR__.'/result.json',json_encode($out));});require __DIR__.'/api.php';`);
  await php.run({scriptPath:'/demo/dictionaries.php',relativeUri:'/api.php',method:'GET',headers:H});assert.deepEqual(JSON.parse(php.readFileAsText('/demo/result.json')),['Livrée','Livrée','other','other']);assert.deepEqual(JSON.parse(php.readFileAsText('/demo/.demo-suivie-calls.json')),{statuses:2});
});

// Synthetic wire responses consistent with the displayed times, not a capture
// of the owner’s API or stored watermarks. An older generic
// card clock is NOT the time of the final delivery transition.
const panelAt='2026-12-02T10:02:09+00:00',cardAt='2026-12-02T01:18:25+00:00';
function panelHistory(){return [ev('Livrée *',panelAt),ev('Confirmé par livreur *','2026-12-02T09:53:02+00:00'),ev('En cours de livraison',cardAt)]}
async function seedSeen(s,entries){
  s.put('fixture-seen.json',entries);s.php.writeFile('/demo/seed-seen.php',`<?php register_shutdown_function(function(){ $s=pv_sv_store();$c=pv_sv_cfg($s);$c['seen']=json_decode(file_get_contents(__DIR__.'/fixture-seen.json'),true);pv_sv_save($s,$c);});require __DIR__.'/api.php';`);
  await s.php.run({scriptPath:'/demo/seed-seen.php',relativeUri:url,method:'POST',headers:H,body:Buffer.from(JSON.stringify({action:'digylog_suivie',op:'view',adminId:9001}))});
}
test('one existing cron fixes precise delivered-star transitions with an unsigned legacy other mark, an earlier infos clock and truncated bulk histories, at 25 distinct parcels/minute',async t=>{
  const ids=Array.from({length:25},(_,i)=>'PROOF-'+(100+i)),rows=ids.map((tr,i)=>row(71+i,tr,{statut:'Confirmé'})),s=await site(t,rows),seen={};
  for(const [i,tr] of ids.entries()){
    s.history(tr,panelHistory());s.info(tr,{...(i%3?{traking:tr}:{}),status:'Livrée *',updatedAt:cardAt});seen[tr]=['other',Date.parse(panelAt)/1000,''];
  }
  // Bulk may also return an OLD but well-formed prefix for each parcel;
  // per-Tracking GET, as used in the click viewer, has the complete timeline.
  for(let i=0;i<10;i+=5){const keys=ids.slice(i,i+5);s.routes['/historics?trackings='+keys.join(',')]=[200,Object.fromEntries(keys.map(tr=>[tr,[ev('En cours de livraison',cardAt)]]))]}
  s.save();await s.enable();await seedSeen(s,seen);const p=await cron(s);assert.equal(p.counts.checked,25);assert.equal(p.pace.written,25);assert.equal(p.counts.delivered,25);assert.equal(p.counts.unverified,0);
  assert.ok(s.orders().every((o,i)=>o.livraison==='Livrée' && o.statut==='Confirmé' && o.tracking===ids[i]));assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);
  assert.deepEqual(s.counts(),{history:26,info:25});s.advance(60);const again=await cron(s);assert.equal(again.pace.written,0);assert.equal(again.counts.same,25);
});

// Native blue viewer first, then the explicit owner action against the same
// CRM + synthetic seller. A successful read is not itself a writeback.
test('blue viewer stays read-only; owner checks the same Tracking now: sealed mark, dated evidence, verified cell readback, no cursor spend or customer data in the report',async t=>{
  const tr='CHECK-01',s=await site(t,[row(851,tr,{nom:'private fixture name',prix:195,dateCreation:'2024-02-10'})]);
  s.history(tr,panelHistory().map((r,i)=>({...r,location:i?'Hub fixture':'Livrée au client'})));s.info(tr,{order:{status:'Livrée *',updated_at:cardAt}});s.save();
  const active=await s.enable(),once=()=>s.op('one',{ownerCode,revision:active.revision,tracking:' check-01 '});const at=Date.parse(panelAt)/1000,earlier=Date.parse(cardAt)/1000;
  await seedSeen(s,{[tr]:['other',at,'']});const before=s.txt('crm_data.json'),beforeCalls=s.counts();
  const v=await s.req({action:'digylog_order_status',orderId:851,tracking:tr},H,'/api.php');assert.equal(v.httpStatusCode,200);const {order}=v.json;assert.equal(order.tracking,tr);assert.equal(order.source,'infos');assert.equal(order.status,'Livrée *');assert.equal(order.updatedAt,cardAt);assert.equal(order.history[0].date,panelAt);assert.equal(order.history[0].location,'Livrée au client');assert.equal(s.txt('crm_data.json'),before);
  const r=await once();assert.equal(r.readerVersion,'3.6.5');assert.equal(r.cronReader,null);assert.deepEqual(r.counts,active.counts);assert.deepEqual(r.pace,active.pace);assert.equal(r.completed,0);assert.equal(r.revision,active.revision);
  assert.deepEqual(r.one,{at:1800000000,outcome:'saved',before:'Expédier vers',after:'Livrée',viewerKey:'same',previous:{state:'other',at,signed:false},history:{state:'Livrée',at},historyReason:'ok',card:{state:'Livrée',at:earlier,echo:false},cardReason:'card-no-echo',decision:'star-agreement'});
  assert.doesNotMatch(JSON.stringify(r),/private fixture name|CHECK-01|0600000000|fixture-not-a-real-key|owner-code-only|keyHash|Hub fixture/i);
  assert.deepEqual(s.counts(),{history:beforeCalls.history+1,info:1});const persisted=s.read('crm_data.json');assert.deepEqual({...persisted,[K]:JSON.parse(before)[K]},JSON.parse(before));const cell=persisted[K].d[0],orig=JSON.parse(before)[K].d[0];assert.deepEqual(cell,{...orig,livraison:'Livrée',_u:cell._f.livraison,_f:{...orig._f,livraison:cell._f.livraison}});
  const normal=await s.req(null,H,'/api.php','GET');assert.equal(normal.json[K].d[0].livraison,'Livrée','ordinary grid snapshot, not a diagnostic counter');
  const calls=s.counts();assert.equal((await once()).one.outcome,'one-cooldown');assert.deepEqual(s.counts(),calls);s.advance(60);
  const again=await once();assert.equal(again.one.outcome,'already');assert.equal(again.one.after,'Livrée');assert.equal(again.one.previous.at,at,'save the carrier transition clock, not earlier metadata or inspection time');assert.deepEqual(s.read('crm_data.json'),persisted);
  const tick=await cron(s);assert.equal(tick.cronReader,'3.6.5');assert.equal(tick.pace.checked,1);assert.equal(tick.counts.same,1);assert.equal(tick.pace.written,0);assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);
});

test('single check explains the actual sweep selector without any carrier read or cross-row write; owner, live admin, revision, allowed inputs and credential guards apply',async t=>{
  const tr='OK-01',s=await site(t,[row(201,tr),row(202,'DUP-02'),row(203,' dup-02 ',{_del:1}),row(204,'',{dlTracking:'ALT-04'}),row(205,'DIFF-05',{Tracking:'OTHER-05'}),row(206,'DRAFT-06',{_d:1}),row(207,'ROW-07'),row(207,'TWIN-07'),row(208,'NUM-08',{idCmd:'num-08'}),row(209,'BAD-09',{_f:'bad'}),row(210,'0600000000')]);
  const key='dedicated-read-fixture';s.put('.demo-routing.json',{readKey:key});s.history(tr,[ev('Reportée')]);s.save();const args={ownerCode,revision:'',tracking:tr};assert.equal((await s.op('one',args)).one.outcome,'disabled');
  const active=await s.enable({apiToken:key});args.revision=active.revision;const calls=s.counts(),before=s.txt('crm_data.json');
  for(const [patch,headers,code] of [[{ownerCode:'wrong'},H,403],[{adminId:9010},H,403],[{}, {...H,'Sec-Fetch-Site':'cross-site'},403],[{}, {},403],[{revision:'stale'},H,409],[{tracking:['OK-01']},H,422],[{tracking:'x/y'},H,422],[{status:'Livrée'},H,422],[{apiToken:key},H,422]])assert.equal((await s.call('one',{...args,...patch},headers)).httpStatusCode,code);
  for(const [tracking,outcome] of [['MISSING-00','not-in-crm'],['DUP-02','tracking-duplicate'],['ALT-04','alternate-only'],['DIFF-05','tracking-conflict'],['DRAFT-06','not-published'],['ROW-07','row-id'],['NUM-08','not-parcel-code'],['BAD-09','invalid-row'],['0600000000','not-parcel-code']]){
    const {one}=await s.op('one',{...args,tracking});assert.deepEqual(one,{at:1800000000,outcome,before:null,after:null});
  }
  assert.deepEqual(s.counts(),calls);assert.equal(s.txt('crm_data.json'),before);
  let d=await s.op('one',args);assert.equal(d.one.viewerKey,'different');assert.equal(d.one.outcome,'nonterminal');assert.doesNotMatch(JSON.stringify(d),/dedicated-read-fixture|fixture-not-a-real-key|Synthetic only|OK-01/);
  s.advance(60);s.routes['/historics?trackings='+tr]=[429,{message:'PRIVATE ERROR'}];s.save();d=await s.op('one',args);assert.equal(d.one.outcome,'carrier-busy');assert.equal(d.counts.checked,0);assert.ok(d.retry>=60);const deferred=s.counts();await cron(s,1);d=await s.op('one',args);assert.equal(d.one.outcome,'carrier-busy');assert.deepEqual(s.counts(),deferred);
  s.advance(60);s.routes['/historics?trackings='+tr]=[401,{}];s.save();d=await s.op('one',args);assert.ok(d.held);assert.equal(d.one.outcome,'carrier-auth');s.advance(3600);assert.equal((await s.op('one',args)).one.outcome,'carrier-auth');assert.equal(s.txt('crm_data.json'),before);
});

test('precise star corroboration is not a watermark reset: newer/terminal/signed marks, date-only and ambiguous events, wrong identities and a location-only delivery are never repaired',async t=>{
  const at=Date.parse(panelAt)/1000,day='2026-12-02',dayAt=Date.parse(day+'T00:00:00+01:00')/1000;
  const ids=Array.from({length:15},(_,i)=>'GUARD-'+(100+i)),rows=ids.map((tr,i)=>row(300+i,tr,{livraison:[1,13,14].includes(i)?'Retour':'Expédier vers'})),s=await site(t,rows),seen={};
  ids.forEach((tr,i)=>{s.history(tr,panelHistory());s.info(tr,{tracking:tr,status:'Livrée *',updatedAt:cardAt});seen[tr]=['other',at,''];
    switch(i){
      case 0:seen[tr][1]++;break; case 1:seen[tr][0]='Retour';break; case 2:seen[tr][2]='f'.repeat(64);break;
      case 3:s.history(tr,[ev('Livrée *',day)]);seen[tr][1]=dayAt;s.info(tr,{tracking:tr,status:'Livrée *',updatedAt:'2026-11-28'});break;
      case 4:s.history(tr,[ev('Livrée *',panelAt),ev('Retour',panelAt)]);break;
      case 5:s.info(tr,{tracking:'NOT-THIS-PARCEL',status:'Livrée *',updatedAt:cardAt});break;
      case 6:s.info(tr,{status:'Livrée',updatedAt:cardAt});break; // no echo AND no explicit corroborating star
      case 7:s.info(tr,{tracking:tr,status:'Non livrée *',updatedAt:cardAt});break;
      case 8:s.info(tr,{status:'Livrée *',updatedAt:'invalid'});break;
      case 9:s.history(tr,[ev(6,panelAt)]);break; // numeric-only event at the ambiguous second
      case 10:s.history(tr,[ev('Refusée',panelAt,{location:'Livrée au client',motif:'Livrée *'})]);break;
      case 11:s.history(tr,[ev('Livrée *',panelAt,{tracking:'ANOTHER'})]);s.info(tr,{tracking:tr,status:'Livrée *',updatedAt:panelAt});break;
      case 12:s.history(tr,[ev('Livrée *',panelAt),ev('Livrée *',panelAt)]);break; // nonunique top second
      case 13:seen[tr][0]='Retour';s.info(tr,{tracking:tr,status:'Livrée *',updatedAt:panelAt});break;
      case 14:seen[tr][0]='Retour';s.info(tr,{tracking:tr,status:'Livrée *'});break;
    }
  });s.save();const active=await s.enable();await seedSeen(s,seen);const before=s.txt('crm_data.json');const p=await cron(s);assert.equal(p.counts.checked,15);assert.equal(p.pace.written,0);assert.equal(s.txt('crm_data.json'),before);
  const one=async i=>(await s.op('one',{tracking:ids[i],revision:active.revision,ownerCode})).one;let d=await one(0);assert.equal(d.outcome,'unverified');assert.equal(d.decision,'watermark-newer');assert.equal(d.previous.at,at+1);s.advance(60);d=await one(2);assert.equal(d.outcome,'unverified');assert.equal(d.decision,'watermark-tie');assert.ok(d.previous.signed);s.advance(60);d=await one(11);assert.equal(d.outcome,'unverified');assert.equal(d.historyReason,'wrong-parcel');assert.equal(s.txt('crm_data.json'),before);
});

test('a one-row check revalidates after I/O; both owner and cron refuse to claim a save when the fresh merged projection fails readback',async t=>{
  const tr='VERIFY-01',s=await site(t,[row(900,tr)]);s.history(tr,[ev('Livrée *',panelAt)]);s.save();const active=await s.enable();const one=()=>s.op('one',{tracking:tr,revision:active.revision,ownerCode});
  const api=s.txt('api.php'),d=s.read('crm_data.json');d[K].d[0]._u++;d[K].d[0].remarques='concurrent note';s.put('changed.json',d);
  s.php.writeFile('/demo/api.php',api.replace('function pv_sv_get($path,$token,$until=null) {',"function pv_sv_get($path,$token,$until=null) { copy(__DIR__.'/changed.json',__DIR__.'/crm_data.json');"));
  let p=await one();assert.equal(p.one.outcome,'row-changed');assert.equal(p.one.after,'Expédier vers');assert.deepEqual(s.read('crm_data.json'),d);
  // Simulate a native writer acknowledging but failing to persist either the
  // primary or journal. Verification must read storage, not the mutable $db.
  s.php.writeFile('/demo/api.php',api.replace('function crm_write_all($data) {','function crm_write_all($data) { return true;').replace('function crm_journal_append($k, $t, $d) {','function crm_journal_append($k, $t, $d) { return;'));
  s.advance(60);p=await one();assert.equal(p.one.outcome,'readback-mismatch');assert.equal(p.pace.written,0);assert.equal(p.one.previous,undefined);assert.deepEqual(s.read('crm_data.json'),d);
  s.advance(60);p=await cron(s,1);assert.equal(p.issue,'readback-mismatch');assert.equal(p.pace.checked,0);assert.equal(p.counts.delivered,0);assert.deepEqual(s.read('crm_data.json'),d);
  s.php.writeFile('/demo/api.php',api);s.advance(60);p=await cron(s);assert.equal(p.pace.written,1);assert.equal(s.orders()[0].livraison,'Livrée');assert.equal(s.orders()[0].remarques,'concurrent note');
});

test('unattended sweep finds 18 fresh deliveries hidden behind well-formed stale grouped histories and stale or absent cards; no owner repair and no second cron',async t=>{
  const ids=Array.from({length:25},(_,i)=>'AUTO-'+(100+i));
  const rows=ids.map((tr,i)=>row(510+i,tr,{livraison:i===21?'Livrée':'Expédier vers',statut:'Confirmé',dateCreation:i%2?'2024-02-05':'2026-11-28',prix:180+i}));
  const s=await site(t,rows),early='2026-11-28T08:10:00Z',cardTime='2026-11-28T10:25:00Z',late='2026-11-29T16:15:20Z';
  // No legacy star watermark needed. The grouped endpoint keeps returning
  // a real but obsolete prefix; a per-Tracking read has a later dated event.
  for(let i=0;i<25;i+=5){const group=ids.slice(i,i+5);s.routes['/historics?trackings='+group.join(',')]=[200,Object.fromEntries(group.map(tr=>[tr,[ev('En cours de livraison',early)]]))]}
  ids.forEach((tr,i)=>{
    const last=i<18?'Livrée *':i===18?'Retournée':i===21?'Livrée':'Reportée';
    s.history(tr,[ev('En cours de livraison',early),ev(last,late)]);
    if(i%3===1)s.info(tr,{order:{hub_id:1}}); // card without status, not an assertion of non-delivery
    if(i%3===2)s.info(tr,{traking:tr,status:'En cours de livraison',updatedAt:cardTime});
    if(i===23)s.history(tr,[ev('Livrée *',late,{tracking:'NOT-THIS-CODE'})]);
    if(i===24){s.history(tr,[ev('Livrée *',late),ev('Retour',late)]);s.info(tr,{traking:tr,status:'Reportée',updatedAt:early});}
  });s.save();const base=s.read('crm_data.json'),initial=await s.enable();
  const wire='.fixture-waves';s.php.writeFile('/demo/api.php',s.txt('api.php').replace('function pv_sv_gets($paths,$token,$until) {',`function pv_sv_gets($paths,$token,$until) { if($paths)file_put_contents(__DIR__.'/${wire}',json_encode(array_values($paths)).PHP_EOL,FILE_APPEND);`));
  let p=await cron(s,0,[wire]);const waves=s.txt(wire).trim().split('\n').map(line=>JSON.parse(line));
  assert.ok(waves.every(x=>x.length<=5));assert.deepEqual(waves.flat().filter(v=>v.startsWith('/historics?')),ids.map(tr=>'/historics?trackings='+tr));assert.deepEqual(waves.flat().filter(v=>v.endsWith('/infos')),ids.map(tr=>'/order/'+tr+'/infos'));
  assert.equal(p.counts.checked,25);assert.ok(p.completed);assert.equal(p.revision,initial.revision);
  assert.equal(p.counts.delivered,18,'all 18 new deliveries must be persisted by a single unattended CLI tick');assert.equal(p.counts.returned,1);assert.equal(p.pace.written,19);
  const saved=s.read('crm_data.json');assert.deepEqual({...saved,[K]:base[K]},base);
  saved[K].d.forEach((o,i)=>{const before=rows[i];if(i>18)assert.deepEqual(o,before);else {const stamp=o._f.livraison;assert.ok(stamp>before._u);assert.deepEqual(o,{...before,livraison:i<18?'Livrée':'Retour',_u:stamp,_f:{...before._f,livraison:stamp}})}});
  s.advance(60);p=await cron(s);assert.equal(p.pace.checked,25);assert.equal(p.pace.written,0);assert.deepEqual(s.read('crm_data.json'),saved);
  // A later transition after the pass must still be picked up on the next
  // unattended visit even for a previously final row. No date filter/reset.
  s.history(ids[21],[ev('Retournée','2026-11-30T08:00:00Z'),ev('Livrée',late)]);
  s.info(ids[18],{tracking:ids[18],status:'Livrée *',updatedAt:'2026-11-30T12:30:00Z'}); // card moves first on a previously final return
  s.save();s.advance(60);p=await cron(s);assert.equal(p.counts.returned,1);assert.equal(p.counts.delivered,1);assert.equal(p.pace.written,2);assert.equal(s.orders()[21].livraison,'Retour');assert.equal(s.orders()[18].livraison,'Livrée');assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);
});

test('exact per-parcel failures, conflicting clocks and wrong keys stay isolated even if the bulk backstop would label everything delivered',async t=>{
  const ids=Array.from({length:10},(_,i)=>'STRICT-'+(710+i)),s=await site(t,ids.map((tr,i)=>row(300+i,tr)));
  const early='2026-11-28T09:00:00Z',late='2026-11-29T15:00:00Z',newer='2026-11-30T15:00:00Z';
  for(let i=0;i<ids.length;i+=5){const keys=ids.slice(i,i+5);s.routes['/historics?trackings='+keys.join(',')]=[200,Object.fromEntries(keys.map(tr=>[tr,[ev('Livrée *',newer)]]))]}
  // Zero gets a verified keyed group-only history, as in earlier releases.
  // Nothing else can be rescued by another parcel in that same response.
  s.info(ids[0],{hub_id:1});s.routes['/historics?trackings='+ids[1]]=[200,{OTHER:[ev('Livrée *',late)]}];s.info(ids[1],{tracking:ids[1],status:'Livrée *',updatedAt:newer});
  s.history(ids[2],[ev('Reportée',late)]);s.history(ids[3],[ev('Livrée *',late)]);s.info(ids[3],{tracking:ids[3],status:'En cours de livraison',updatedAt:newer});
  s.history(ids[4],[ev('Livrée *',late)]);s.info(ids[4],{tracking:ids[4],status:'Retour',updatedAt:'2026-11-29'}); // same-day interval overlaps the exact event
  s.routes['/historics?trackings='+ids[5]]=[503,{}];s.routes['/historics?trackings='+ids[6]]=[200,{success:false,error:'fixture'}];
  s.history(ids[7],[ev('Retournée',late)]);s.info(ids[7],{tracking:'OTHER',status:'Retournée',updatedAt:late});
  s.routes['/historics?trackings='+ids[8]]=[413,{}];s.history(ids[9],[ev('Retournée',late)]);s.info(ids[9],{tracking:ids[9],status:'Livrée *',updatedAt:early});
  s.save();await s.enable();let p=await cron(s);assert.equal(p.counts.checked,10);assert.equal(p.pace.written,2);assert.deepEqual(s.orders().map(o=>o.livraison),ids.map((_,i)=>i===0?'Livrée':i===9?'Retour':'Expédier vers'));
  s.history(ids[5],[ev('Livrée *',newer)]);s.history(ids[6],[ev('Livrée *',newer)]);s.save();s.advance(60);p=await cron(s);assert.equal(p.counts.delivered,2);assert.equal(p.counts.same,2);assert.equal(p.cronToday.delivered,3);assert.equal(p.cronToday.returned,1);
});

test('repeated carrier throttling automatically shrinks the retry checkpoint, retains the cursor and resumes without owner action, never spending over 25 slots',async t=>{
  const ids=Array.from({length:25},(_,i)=>'BUDGET-'+(100+i)),s=await site(t,ids.map((tr,i)=>row(400+i,tr)));
  for(const tr of ids)s.history(tr,[ev('Livrée *',panelAt)]);s.save();const active=await s.enable(),api=s.txt('api.php');
  s.php.writeFile('/demo/api.php',api.replace('function pv_sv_gets($paths,$token,$until) {',"function pv_sv_gets($paths,$token,$until) { if(count($paths)>2) return array_fill_keys(array_keys($paths),[429,'{}','']);"));
  let p=await cron(s,1);assert.equal(p.issue,'carrier-busy');assert.equal(p.cronToday.checked,0);s.advance(60);p=await cron(s,1);assert.equal(p.retry,120);assert.equal(p.counts.checked,0);
  const n=s.counts();s.advance(60);p=await cron(s,1);assert.deepEqual(s.counts(),n);s.advance(60);p=await cron(s,1);assert.equal(p.pace.checked,2);assert.equal(p.cronToday.delivered,2);assert.equal(p.completed,0);assert.deepEqual(s.orders().map(o=>o.livraison),ids.map((_,i)=>i<2?'Livrée':'Expédier vers'));
  s.php.writeFile('/demo/api.php',api);s.advance(60);p=await cron(s);assert.equal(p.revision,active.revision);assert.equal(p.issue,'');assert.equal(p.pace.checked,23);assert.equal(p.cronToday.checked,25);assert.equal(p.cronToday.delivered,25);assert.ok(p.completed);assert.ok(s.orders().every(o=>o.livraison==='Livrée'));
});

test('daily audit counts only verified CLI commits, excludes individual and browser writes, survives sweeps and resets on Casablanca midnight, not browser/UTC date',async t=>{
  const ids=['DAY-01','DAY-02','DAY-03'],s=await site(t,ids.map((tr,i)=>row(100+i,tr)));
  // Nov 28 22:58 UTC = Nov 28 23:58 in Casablanca; UTC date won't change.
  const start=Date.parse('2026-11-28T22:58:00Z')/1000;s.advance(start-1800000000);
  ids.forEach(tr=>s.history(tr,[ev('Livrée *','2026-11-28T14:00:00Z')]));s.save();const active=await s.enable();const one=await s.op('one',{ownerCode,revision:active.revision,tracking:ids[0]});assert.equal(one.one.outcome,'saved');assert.equal(one.cronToday.checked,0);assert.equal(one.cronToday.lastWriteAt,0);
  let p=await cron(s);assert.deepEqual(p.cronToday,{day:'2026-11-28',checked:3,delivered:2,returned:0,lastWriteAt:start});assert.equal(p.counts.same,1);
  s.advance(60);p=await cron(s);assert.equal(p.cronToday.checked,6);assert.equal(p.cronToday.delivered,2);assert.equal(p.cronToday.lastWriteAt,start);assert.equal(p.pace.written,0);
  const paused=await s.op('pause',{revision:p.revision,ownerCode});assert.deepEqual(paused.cronToday,p.cronToday);const resumed=await s.enable();assert.deepEqual(resumed.cronToday,p.cronToday);
  s.advance(60);p=await s.op('view');assert.deepEqual(p.cronToday,{day:'2026-11-29',checked:0,delivered:0,returned:0,lastWriteAt:0});
  s.history(ids[2],[ev('Retournée','2026-11-29T00:00:00+01:00')]);s.save();p=await s.op('step');assert.equal(p.pace.written,1);assert.equal(p.cronToday.returned,0);
  p=await cron(s);assert.equal(p.cronToday.checked,0);s.advance(60);p=await cron(s);assert.equal(p.cronToday.checked,3);assert.equal(p.cronToday.returned,0);assert.equal(p.cronToday.lastWriteAt,0);
});

test('a later agreeing exact card keeps its observation floor; an intervening return replay cannot undo it while the card is absent',async t=>{
  const tr='CLOCK-301',s=await site(t,[row(301,tr)]);s.history(tr,[ev('Livrée *','2026-11-20')]);s.info(tr,{tracking:tr,status:'Livrée *',updatedAt:'2026-11-24T17:00:00Z'});s.save();await s.enable();assert.equal((await cron(s)).counts.delivered,1);
  s.history(tr,[ev('Retournée','2026-11-23')]);delete s.routes['/order/'+tr+'/infos'];s.save();s.advance(60);let p=await cron(s);assert.equal(p.counts.unverified,1);assert.equal(p.pace.written,0);assert.equal(s.orders()[0].livraison,'Livrée');
  s.history(tr,[ev('Retournée','2026-11-25')]);s.save();s.advance(60);p=await cron(s);assert.equal(p.pace.written,1);assert.equal(s.orders()[0].livraison,'Retour');
});
