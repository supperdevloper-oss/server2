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
  let now=Math.floor(Date.now()/1000);const advance=(n=310)=>put('.clock',now+=n);advance(0);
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
  await s.enable();assert.deepEqual(s.read('crm_data.json'),before);const result=await s.op('step');assert.ok(result.completed);assert.deepEqual(result.counts,{checked:10,delivered:2,returned:3,same:1,other:4,unverified:0,changedRow:0});assert.equal(s.counts().info,undefined);
  const changed=s.read('crm_data.json'),expect=new Map([[0,'Livrée'],[1,'Retour'],[2,'Livrée'],[8,'Retour'],[9,'Retour']]);
  rows.forEach((o,i)=>{const n=changed[K].d[i];if(expect.has(i)){const stamp=n._f.livraison;assert.ok(stamp>o._f.livraison);assert.deepEqual(n,{...o,livraison:expect.get(i),_u:stamp,_f:{...o._f,livraison:stamp}})}else assert.deepEqual(n,o)});
  assert.deepEqual({...changed,[K]:before[K]},before);const n=s.counts().history;assert.equal((await s.op('step')).counts.checked,10);assert.equal(s.counts().history,n);
  s.advance();const repeat=await s.op('step');assert.equal(repeat.counts.same,6);assert.equal(repeat.counts.delivered+repeat.counts.returned,0);assert.deepEqual(s.read('crm_data.json'),changed);
  assert.equal(s.txt('digylog_cfg.json'),legacy);assert.equal(s.php.fileExists('/demo/.demo-attempts.json'),false);assert.equal(s.php.fileExists('/demo/.pv-digylog-config.php'),false);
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
  let p=await s.op('step');assert.equal(p.completed,0);assert.equal(p.counts.unverified,1);s.advance(5);p=await s.op('step');assert.ok(p.completed);assert.equal(p.counts.checked,4);assert.equal(p.counts.returned,1);assert.equal(p.counts.other,1);assert.equal(s.counts().info,2);
  assert.deepEqual(s.orders().map(o=>o.livraison),['Expédier vers','Retour','Expédier vers','Livrée']);
  // Late, older history and stale infos may not turn the returned parcel back into delivered.
  s.history('A-01',[ev('Reportée')]);s.history('B-02',[ev('Livrée','2026-11-01')]);s.info('B-02',{tracking:'B-02',status:'Livrée',updatedAt:'2026-11-20'});s.history('D-04',[ev('Retournée','2026-11-26')]);s.save();s.advance();p=await s.op('step');assert.equal(p.counts.unverified,1);assert.deepEqual(s.orders().map(o=>o.livraison),['Expédier vers','Retour','Expédier vers','Retour']);
  s.advance();const all='/historics?trackings=A-01,B-02,C-03,D-04';s.routes[all]=[429,{message:'PRIVATE'}];s.save();const before=s.txt('crm_data.json');p=await s.op('step');assert.equal(p.issue,'carrier-busy');assert.ok(p.retry>=60);assert.equal(p.held,false);const calls=s.counts();await s.op('step');assert.deepEqual(s.counts(),calls);assert.equal(s.txt('crm_data.json'),before);
  s.advance();s.routes[all]=[503,null];s.save();assert.equal((await s.op('step')).issue,'carrier-unavailable');s.advance();s.routes[all]=[200,{success:false,error:'PRIVATE'}];s.save();assert.equal((await s.op('step')).issue,'carrier-response');
  s.advance();s.routes[all]=[403,{}];s.save();p=await s.op('step');assert.equal(p.issue,'carrier-auth');assert.equal(p.held,true);s.advance(3600);const prev=s.counts();await s.op('step');assert.deepEqual(s.counts(),prev);assert.equal(s.txt('crm_data.json'),before);
});

test('Suivie revalidates row identity, ownership and field clocks after network I/O against fresh mirror/journal, without clobbering concurrent edits',async t=>{
  const s=await site(t,[row(1,'A-01'),row(2,'B-02'),row(3,'C-03'),row(4,'D-04')],{restricted:false});
  for(const tr of ['A-01','B-02','C-03','D-04'])s.history(tr,[ev('Livrée')]);s.save();await s.enable();
  // Simulate an independent CRM save while the carrier GET is in flight. Done with no CRM lock held.
  const mirror=structuredClone(s.db);mirror[K].t+=10000;mirror[K].d[0]._f.livraison+=10;mirror[K].d[0].livraison='Retour';mirror[K].d[1].remarques='Keep mirror note';mirror[K].d.push(row(99,'c-03',{_d:1}));mirror[K].d[3].tracking='OTHER';
  s.php.mkdir('/crm-paraveda-data');const api=s.txt('api.php').replace('function pv_sv_get($path,$token) {',"function pv_sv_get($path,$token) { copy(__DIR__.'/next.json','/crm-paraveda-data/crm_data.json');");s.put('next.json',mirror);s.php.writeFile('/demo/api.php',api);
  const p=await s.op('step');assert.equal(p.counts.changedRow,3);assert.equal(p.counts.delivered,1);assert.deepEqual(s.orders().map(o=>o.livraison),['Retour','Livrée','Expédier vers','Expédier vers','Expédier vers']);assert.equal(s.orders()[1].remarques,'Keep mirror note');
  assert.deepEqual(s.read('crm_data.json'),JSON.parse(s.php.readFileAsText('/crm-paraveda-data/crm_data.json')));
});

test('same-day transition extension beats the previous terminal watermark; a truncated, contradictory or untyped history cannot reverse it',async t=>{
  const s=await site(t,[row(1,'T-01')]),first=ev('Livrée','2026-10-10',{'old value':'En transit'}),last=ev('Retor','2026-10-10',{'old value':'Livrée'});
  s.history('T-01',[first]);s.save();await s.enable();assert.equal((await s.op('step')).counts.delivered,1);
  s.advance();s.history('T-01',[last,first]);s.save();assert.equal((await s.op('step')).counts.returned,1);assert.equal(s.counts().info,undefined);
  s.advance();s.history('T-01',[first]);s.save();assert.equal((await s.op('step')).counts.unverified,1);assert.equal(s.orders()[0].livraison,'Retour');
  s.advance();s.history('T-01',[ev('Livrée','2026-11-25'),ev('En transit','2026-11-26',{type:''})]);s.save();assert.equal((await s.op('step')).counts.unverified,1);
  s.advance();s.history('T-01',[ev('Livrée','2026-11-26',{tracking:'OTHER'})]);s.info('T-01',{tracking:'OTHER',status:'Livrée'});s.save();assert.equal((await s.op('step')).counts.unverified,1);assert.equal(s.orders()[0].livraison,'Retour');
});

test('bounded sweeps visit the tail, retry missing/oversized/ambiguous evidence safely and revisit new codes on either side of the cursor',async t=>{
  const ids=Array.from({length:67},(_,i)=>'T-'+String(i).padStart(3,'0')),s=await site(t,ids.map((tr,i)=>row(i+1,tr)));
  for(const tr of ids)s.history(tr,[ev('Livrée')]);s.routes['/historics?trackings='+ids.slice(0,32).join(',')]=[413,{}];s.history(ids[20],[]);s.routes['/order/'+ids[20]+'/infos']=[403,{}];s.routes['/historics?trackings='+ids[58]]=[404,{}];s.save();await s.enable();
  let p=await s.op('step');assert.equal(p.counts.checked,0);assert.deepEqual(s.orders().map(o=>o.livraison),ids.map(()=>'Expédier vers'));
  s.advance(6);p=await s.op('step');assert.equal(p.counts.delivered,16);assert.equal(p.completed,0);const d=s.read('crm_data.json');d[K].d.push(row(200,'A-new'),row(201,'Z-new'));d[K].t+=10000;s.put('crm_data.json',d);
  s.history('A-NEW',[ev('Retournée')]);s.history('Z-NEW',[ev('Retournée')]);s.save();
  for(let n=0;n<45&&!p.completed;n++){s.advance(6);p=await s.op('step')}
  assert.ok(p.completed);assert.equal(p.counts.checked,67);assert.equal(p.counts.delivered,65);assert.equal(p.counts.unverified,2);assert.deepEqual(s.orders().slice(-2).map(o=>o.livraison),['Expédier vers','Expédier vers']);
  s.advance();const firstPass=p.completed;delete s.routes['/historics?trackings='+ids.slice(0,32).join(',')];s.history(ids[20],[ev('Livrée')]);s.history(ids[58],[ev('Livrée')]);s.save();
  for(let n=0;n<10&&p.completed===firstPass;n++){s.advance(6);p=await s.op('step')}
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

test('Suivie selects across 2,646 published + 450 deleted rows with separate mirror under a 64 MiB PHP budget, only 32 per carrier batch',async t=>{
  const n=2646,old=Date.now()-500000;const rows=Array.from({length:n+450},(_,i)=>{const tr='S'+String(200000+i)+'CA',o=row(1796000000000000+i,tr,{nom:'Synthetic '+i,agent:i%2?'Meryam':'Hafida',_u:old,prix:190,qte:1,produit:'Article',adresse:'Adresse fictive '+i,ville:'Agadir',remarques:'note de test '.repeat(5),dateExp:'2024-04-05',commission:20,statut:'Confirmé',livraison:'Livrée',originLead:'Leader',waitingExitedAgent:'Meryam',waitingExitedQty:1,waitingExitedAt:old,waitingExitedClient:'Synthetic '+i,waitingExitedDate:'2024-04-05',waitingExitedBy:'fixture',carosellFlag:'',carousell:'',upsell:0,link:'',fees:''});o._f=Object.fromEntries(Object.keys(o).filter(k=>!k.startsWith('_')).map(k=>[k,old]));if(i>=n)o._del=1;return o;});
  const s=await site(t,rows,{restricted:false});s.php.mkdir('/crm-paraveda-data');s.php.writeFile('/crm-paraveda-data/crm_data.json',' '+s.txt('crm_data.json'));
  for(const o of rows.slice(0,32))s.history(o.tracking,[ev('Retournée')]);s.save();await setPhpIniEntries(s.php,{memory_limit:'64M'});
  const a=await s.enable();assert.deepEqual(a.coverage,{published:n,eligible:n,without:0,review:0});const p=await s.op('step');assert.equal(p.counts.returned,32);assert.equal(p.completed,0);assert.equal(s.counts().history,2);assert.equal(s.counts().info,undefined);
  const d=s.orders();assert.equal(d.length,n+450);assert.ok(d.every((o,i)=>o.livraison===(i<32?'Retour':'Livrée')));assert.equal(s.php.readFileAsText('/crm-paraveda-data/crm_data.json'),s.txt('crm_data.json'));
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
