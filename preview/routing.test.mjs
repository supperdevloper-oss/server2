import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {createDemo} from './runtime.mjs';
import {setPhpIniEntries} from '@php-wasm/universal';

const expected={Nadia:'Inove-shop-ND',Somia:'Inove-shop-SM',Hafida:'agent-10',Hajar:'Slim-Bio-HJ',Meryam:'Slim-Bio-MR'};
const orders='paraveda_orders_v5', users='paraveda_users_v1';
const H={'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only','Sec-Fetch-Site':'same-origin'};
async function fixture(t,seed=()=>{},options={}) {
  const {php}=await createDemo(options);t.after(()=>php.exit());
  const read=n=>JSON.parse(php.readFileAsText('/demo/'+n)), put=(n,v)=>php.writeFile('/demo/'+n,JSON.stringify(v));
  const db=read('crm_data.json');
  // Keep the stock demo's historical orders separate from each scenario's pending cohort.
  for(const o of db[orders].d) if(o.statut==='Confirmé'&&!o.tracking&&!o.livraison)o.livraison='Livrée';
  seed(db,read,put);put('crm_data.json',db);
  const run=(body,headers=H,uri='/api.php')=>php.run({scriptPath:'/demo/api.php',relativeUri:uri,headers,
    method:body?'POST':'GET',...(body?{body:Buffer.from(JSON.stringify(body))}:{})});
  const admin=(op,ex={})=>run({action:'digylog_route_settings',op,adminId:9001,...ex});
  const page=async()=>(await admin('get')).json;
  const operate=async(op,extra={})=>{const p=await page();return (await admin(op,{scope:'all-ready-v3',revision:p.revision,stores:{},network:1,ownerCode:'preview-owner-code-only',...extra})).json};
  const row=id=>read('crm_data.json')[orders].d.find(o=>o.id===id);
  const epoch=async()=>(await run()).headers['x-pv-digylog'][0];
  const post=(rows,events,extra={})=>({key:orders,t:Date.now(),ct:Date.now(),rs:0,delta:1,d:rows,digylogConfirm:events,...extra});
  const event=(o,actor,epoch)=>({actor,epoch,agent:o.agent});
  const change=(o,delta)=>{const now=Date.now();return {...o,...delta,_u:now,_f:{...o._f,...Object.fromEntries(Object.keys(delta).map(k=>[k,now]))}}};
  const work=()=>run({action:'digylog_route_work'});
  const attempts=()=>php.fileExists('/demo/.demo-attempts.json')?read('.demo-attempts.json'):[];
  return {php,run,page,operate,admin,read,put,row,epoch,post,event,change,work,attempts};
}
function newRow(id,agent,more={}) {return {id,idCmd:'1',_u:Date.now()-10000,agent,originLead:'Leader',statut:'Appel-1',nom:'Fixture',telephone:'0600000000',adresse:'Demo',ville:'Rabat',qte:1,prix:95,produit:'Démo',tracking:'',livraison:'',...more}}

test('owner settings: exact five, current accounts even without orders, no ghost/default, no secret echo or legacy writes',async t=>{
  const f=await fixture(t,(db,read,put)=>{
    db[users].d.push({id:9050,username:'new-login',role:'user',agent:'New Desk'}, {id:9051,role:'user',agent:'Deleted Desk',_del:1});
    db[users].d=db[users].d.filter(u=>u.agent!=='Somia'); // still show the requested preset, not a forged account
    db.paraveda_agent_names_v1.d.push(' NADIA ','Removed Desk');db.paraveda_agent_deleted_v1={t:Date.now(),d:['removed desk']};
    const cfg=read('digylog_cfg.json');Object.assign(cfg,{autoSend:1,enabled:1,sentType:1,defaultStore:'NEVER USE',sellerToken:'PRIVATE-SESSION'});cfg.stores.Nadia='wrong-old-name';put('digylog_cfg.json',cfg);
  });
  const raw=f.read('crm_data.json'),legacy=f.read('digylog_cfg.json');const p=await f.page();assert.equal(p.routingVersion,3);assert.equal(p.enabled,false);assert.equal(await f.epoch(),'off');
  const m=Object.fromEntries(p.agents.map(a=>[a.name,a]));for(const [n,s] of Object.entries(expected))assert.equal(m[n].store,s);
  assert.equal(m.Somia.active,false);assert.equal(m.Nadia.active,true);assert.equal(m['New Desk'].store,'');
  assert.equal(m['Deleted Desk'],undefined);assert.equal(m['Removed Desk'],undefined);assert.equal(m.AYA,undefined);
  assert.equal((await f.admin('get',{adminId:9010})).httpStatusCode,403);
  const call={action:'digylog_route_settings',adminId:9001,op:'get'};
  assert.equal((await f.run(call,{'Content-Type':'application/json'},'/api.php?token=paraveda-preview-only')).httpStatusCode,403);
  assert.equal((await f.run(call,{...H,'Sec-Fetch-Site':'cross-site'})).httpStatusCode,403);
  assert.equal((await f.operate('enable',{ownerCode:'bad'})).err,'owner-code');
  assert.equal((await f.operate('enable',{apiToken:'wrong-key'})).err,'carrier-auth');
  assert.deepEqual((await f.operate('enable',{stores:{Somia:'INOVE-shop-SM'}})).missing,['INOVE-shop-SM']);
  assert.equal((await f.operate('enable',{network:99})).err,'network-mismatch');
  assert.equal((await f.operate('test')).tested,true);assert.equal(await f.epoch(),'off');assert.deepEqual(f.attempts(),[]);
  assert.equal((await f.operate('enable')).enabled,true);const on=await f.epoch();assert.match(on,/^[0-9a-f]{24}$/);
  assert.equal((await f.operate('pause',{revision:'stale'})).err,'stale-settings');
  assert.equal((await f.run({action:'digylog_admin',op:'save'})).json.skipped,'digylog-disconnected');
  assert.equal((await f.run({action:'digylog_send_auto'})).json.sent,0);
  assert.equal((await f.work()).json.worked,false);assert.deepEqual(f.attempts(),[]);
  const labels=(await f.run(null,H,'/api.php?action=boutique_names')).json.stores;
  assert.equal(labels.Nadia,'Inove-shop-ND');assert.equal(labels.Somia,'Inove-shop-SM');assert.doesNotMatch(JSON.stringify(labels),/PRIVATE-SESSION|fixture-not-a-real-key/);
  assert.deepEqual(f.read('digylog_cfg.json'),legacy);assert.deepEqual(f.read('crm_data.json'),raw);
  assert.doesNotMatch(JSON.stringify(await f.page()),/fixture-not-a-real-key|PRIVATE-SESSION|password|preview-only|keyHash|apiToken|preview-owner-code-only/);
  const g=await f.run();await f.operate('pause');const paused=await f.run(null,{...H,'If-None-Match':g.headers.etag[0]});
  assert.equal(paused.httpStatusCode,200);assert.equal(paused.headers['x-pv-digylog'][0],'off');
  assert.deepEqual(paused.json[orders].routing,{version:'3.3',epoch:'off',hold:''});
  assert.equal((await f.run(null,{...H,'If-None-Match':paused.headers.etag[0]})).httpStatusCode,304);
  assert.equal(f.read('crm_data.json')[orders].routing,undefined);
});

test('five interactive confirmations including a confirmed draft publish and new live order: exact store, single POST, matched Tracking, no BL or replay',async t=>{
  const f=await fixture(t,db=>Object.keys(expected).slice(0,4).forEach((n,i)=>db[orders].d.push(newRow(7000+i,n,i===1?{statut:'Confirmé',_d:1}:i===2?{telephone:'00212 600 000 000'}:{}))));
  await f.operate('enable');const epoch=await f.epoch();
  const confirmed=Object.keys(expected).map((agent,i)=>f.change(f.row(7000+i)||newRow(7000+i,agent),{statut:'Confirmé',_d:0}));
  const events=Object.fromEntries(confirmed.map((o,i)=>[o.id,f.event(o,9010+i,epoch)]));
  const delta=f.post(confirmed,events);assert.equal((await f.run(delta)).json.ok,true);
  assert.equal(f.attempts().length,2,'two local-CGI ticks after commit, without another browser request');
  // Same delta/outbox delivered twice, plus other browsers helping with the queue.
  assert.equal((await f.run(delta)).json.ok,true);
  for(let i=0;i<7;i++)await f.work();assert.equal(f.attempts().length,5);
  for(const [i,[agent,store]] of Object.entries(expected).entries()){
    const id=7000+i, o=f.row(id), a=f.attempts().find(a=>a.num===String(id));
    assert.deepEqual(a,{num:String(id),store,network:1,status:0,checkDuplicate:1,method:'POST',path:'/orders',mode:1,rowStore:store,validFields:true});
    assert.equal(o.agent,agent);assert.equal(o.tracking,'DEMO-NEW-'+id);assert.equal(o.livraison,'Expédier vers');assert.equal(o.dlSent,1);assert.equal(o._pvRoute.state,'created');
    assert.ok(o._f.tracking>0);assert.equal(o._f.livraison,o._f.tracking);assert.equal(o.statut,'Confirmé');
  }
  // Save a newer remark from the pre-ACK copy, whose Tracking and Suivie are still blank.
  const old=f.change(confirmed[0],{remarques:'legitimate edit',_pvRoute:{state:'queued',epoch}});await f.run(f.post([old],{}, {delta:0}));
  assert.equal(f.row(7000)._pvRoute.state,'created');assert.equal(f.row(7000).remarques,'legitimate edit');assert.equal(f.row(7000).tracking,'DEMO-NEW-7000');assert.equal(f.row(7000).livraison,'Expédier vers');await f.work();assert.equal(f.attempts().length,5);
  // A real follow-up edit after registration wins, even if the original confirmation replays.
  await f.run(f.post([f.change(f.row(7000),{livraison:'Retour'})],{}));await f.run(delta);await f.work();
  assert.equal(f.row(7000).livraison,'Retour');assert.equal(f.attempts().length,5);
  const status=await f.run({action:'digylog_order_status',orderId:7000,tracking:'DEMO-NEW-7000'});assert.equal(status.json.order.status,'Non envoyée');
});

test('64 MiB PHP, primary+mirror, 2,233 live + 900 tombstones: one acknowledged save registers BOTH Meryam rows without a poll',async t=>{
  const f=await fixture(t,()=>{},{restricted:false});await f.operate('enable');
  const n=2233, base=1796000000000000, old=Date.now()-500000;
  const db=f.read('crm_data.json');
  db[orders].d=Array.from({length:n+900},(_,i)=>{
    const target=i===n-1||i===n-2;
    const core={nom:'Synthetic '+i,produit:'Article de démonstration',ville:i%2?'Agadir':'Laayoune',prix:i%2?350:190,
      adresse:'Adresse fictive '+i,telephone:i%2?'0600000000':'0700000000',dateCreation:'2026-11-29',dateConfirmation:'2026-11-29',
      statut:target?'Appel-1':'Confirmé',agent:'Meryam',remarques:'note de test '.repeat(5),idCmd:'1',originLead:'Leader',qte:1};
    return {id:base+i,_u:old,_f:Object.fromEntries(Object.keys(core).map(k=>[k,old])),...core,
      tracking:target?'':'DEMO-'+i,livraison:target?'':'Livrée',waitingExitedAgent:'Meryam',waitingExitedClient:core.nom,
      waitingExitedProduct:core.produit,waitingExitedStatus:'Confirmé',waitingExitedQty:1,waitingExitedAt:old,waitingExitedDate:'2026-11-29',
      waitingExitedBy:'fixture',commission:20,upsell:0,carosellFlag:'',carousell:'',link:'',motif:'',dateExp:'',dateLiv:'',fees:'',...(i>=n?{_del:1}:{})};
  });
  db[orders].t=Date.now();f.put('crm_data.json',db);f.php.mkdir('/crm-paraveda-data');
  f.php.writeFile('/crm-paraveda-data/crm_data.json',JSON.stringify(db));
  const rows=db[orders].d.slice(n-2,n).map(o=>f.change(o,{statut:'Confirmé'}));
  const carrier=f.read('.demo-routing.json');carrier.expectRow=Object.fromEntries(rows.map(o=>[o.id,{phone:o.telephone,price:o.prix,city:o.ville,
    store:'Slim-Bio-MR',refs:[{designation:o.produit,quantity:1}]}]));f.put('.demo-routing.json',carrier);
  await setPhpIniEntries(f.php,{memory_limit:'64M'});
  const delta=f.post(rows), result=await f.run(delta);assert.equal(result.httpStatusCode,200);assert.equal(result.json.ok,true);
  assert.deepEqual(f.attempts().map(a=>a.num).sort(),rows.map(o=>String(o.id)).sort(),'no second save, browser tick or cron');
  const snap=await f.run();assert.equal(snap.headers['x-pv-route-version'][0],'3.3');
  assert.equal(snap.json[orders].d.length,3133);
  for (const o of rows) {
    const saved=snap.json[orders].d.find(r=>r.id===o.id);
    assert.deepEqual([saved.idCmd,saved._pvRoute.state,saved._pvRoute.store,saved.tracking,saved.livraison,saved.statut],
      ['1','created','Slim-Bio-MR','DEMO-NEW-'+o.id,'Expédier vers','Confirmé']);
    assert.equal(f.read('.demo-carrier.json')['/order/'+saved.tracking+'/infos'][1].status,'Non envoyée');
  }
  assert.ok(f.attempts().every(a=>a.status===0&&a.mode===1&&a.checkDuplicate===1));
  assert.equal((await f.run(delta)).json.ok,true);assert.equal((await f.work()).json.worked,false);assert.equal(f.attempts().length,2);
});

test('saved eligible rows need no intent; stale/foreign interactive edits, tracking and drafts are guarded, client metadata cannot pick the store',async t=>{
  const f=await fixture(t,db=>{
    for(let id=8000;id<=8013;id++)db[orders].d.push(newRow(id,id===8005?'New Desk':'Nadia',id===8003?{_del:1}:id===8006?{telephone:'bad'}:id===8007?{tracking:'ALREADY'}:id===8008?{dlSent:1}:id===8009?{livraison:'Livrée'}:id===8010?{statut:'Confirmé'}:id===8013?{_u:Date.now()-100,_f:{statut:Date.now()-100}}:{}));
    db.paraveda_agent_names_v1.d.push('New Desk');
  });
  assert.equal((await f.operate('enable')).ok,true);const outdated=await f.epoch();await f.operate('pause');await f.operate('enable');const epoch=await f.epoch();assert.notEqual(epoch,outdated);
  for(const [id,who,gen,extra] of [[8000,9010,outdated,{}],[8001,9010,epoch,{delta:0}],[8002,9011,epoch,{}],[8003,9010,epoch,{}],[8004,9010,epoch,{}],[8005,9001,epoch,{}],[8006,9010,epoch,{}],[8007,9010,epoch,{}],[8008,9010,epoch,{}],[8009,9010,epoch,{}],[8010,9010,epoch,{}],[8011,9010,epoch,{}],[8012,9010,epoch,{}],[8013,9010,epoch,{}]]){
    const o=f.change(f.row(id),{statut:'Confirmé',...(id===8004?{_d:1}:{}),...(id===8011?{_pvRoute:{epoch,state:'queued'}}:{})});
    if(id===8013){o._u=Date.now()-100000;o._f.statut=o._u}
    const ev=id===8011?{}:{[id]:f.event(o,who,gen)};
    const r=await f.run(f.post([o],ev,extra),id===8012?{...H,'Sec-Fetch-Site':'cross-site'}:H);assert.equal(r.json.ok,true);
  }
  assert.equal(f.row(8005)._pvRoute.reason,'unmapped');assert.equal(f.row(8006)._pvRoute.reason,'bad-phone');assert.equal(f.row(8013).statut,'Appel-1');
  const imported=newRow(8200,'Hajar',{statut:'Confirmé',_pvRoute:{epoch,state:'queued'}});await f.run(f.post([imported],null));assert.equal(f.row(8200)._pvRoute.store,'Slim-Bio-HJ');
  assert.equal((await f.work()).json.worked,false);assert.deepEqual(f.attempts().map(a=>a.num),['8010','8011','8200']);
  for(const id of [8000,8001,8002,8012])assert.equal(f.row(id)._pvRoute.reason,'unverified-save');
});

test('carrier uncertainty, explicit rejection and duplicate/crash recovery never repost or assign a tracking by position',async t=>{
  const f=await fixture(t,db=>{for(let id=8500;id<8507;id++)db[orders].d.push(newRow(id,'Hajar'))});
  await f.operate('enable');const cfg=f.read('.demo-routing.json');
  const replies=[[0,null,'timeout'],[409,{error:'duplicate'}],[201,[{num:'OTHER',tracking:'DO-NOT-USE'}]],[200,{success:true}],
    [201,[{num:'8504',tracking:'WRONG',success:false}]],[200,[{num:'8505',tracking:'DEMO-1001'}]],[401,{}]];
  for(const [i,reply] of replies.entries()){
    const id=8500+i;f.put('.demo-routing.json',{...cfg,reply});
    const o=f.change(f.row(id),{statut:'Confirmé'});const delta=f.post([o],{[id]:f.event(o,9013,await f.epoch())});
    await f.run(delta);assert.equal(f.row(id).tracking,'');assert.equal(f.row(id).livraison,'');assert.equal(f.row(id)._pvRoute.state,'review');await f.run(delta);await f.work();
    if((await f.page()).hold)await f.operate('enable'); // verified operator action clears account-level outage, NOT the receipt
  }
  assert.equal(f.attempts().length,7);assert.equal(f.row(8505)._pvRoute.reason,'tracking-conflict');
  // Simulate death between the durable receipt and local CRM finalization. A
  // committed queued job with that receipt must reconcile without another POST.
  const db=f.read('crm_data.json'),o=db[orders].d.find(o=>o.id===8500);o._pvRoute.state='queued';o._pvRoute.epoch=await f.epoch();db[orders].t+=10000;
  f.put('crm_data.json',db);assert.equal((await f.work()).json.worked,true);assert.equal(f.row(8500)._pvRoute.state,'review');assert.equal(f.attempts().length,7);
});

test('finishing a verified receipt fills blank Suivie once and respects progress recorded before writeback',async t=>{
  const track=id=>'DEMO-NEW-'+id;
  const edits=[{}, {tracking:track(8601),livraison:'Livrée'}, {livraison:'Retour'}, {tracking:track(8603),dateExp:'2026-01-15'}];
  const initial=edits.map((_,i)=>newRow(8600+i,'Hajar',{statut:'Confirmé'}));
  const f=await fixture(t,db=>db[orders].d.push(...initial));await f.operate('enable');
  for(let i=0;i<initial.length&&f.attempts().length<initial.length;i++)await f.work();
  // Keep the actual successful, sealed receipts. Restore the CRM side to the
  // moment after POST, before finish, with edits another client may have saved.
  const db=f.read('crm_data.json'),rows=db[orders].d;
  for(const [i,o] of initial.entries()){
    const idx=rows.findIndex(r=>r.id===o.id),job=rows[idx]._pvRoute;assert.equal(job.state,'created');
    rows[idx]={...f.change(o,edits[i]),_pvRoute:{...job,state:'queued'}};
  }
  const stamp=rows.find(o=>o.id===8601)._f.livraison;
  db[orders].t++;f.put('crm_data.json',db);
  for(const _ of initial)assert.equal((await f.work()).json.worked,true);
  assert.equal(f.row(8600).tracking,track(8600));assert.equal(f.row(8600).livraison,'Expédier vers');
  assert.equal(f.row(8601)._pvRoute.state,'created');assert.equal(f.row(8601).livraison,'Livrée');assert.equal(f.row(8601)._f.livraison,stamp);
  assert.equal(f.row(8602)._pvRoute.reason,'order-changed');assert.equal(f.row(8602).tracking,'');assert.equal(f.row(8602).livraison,'Retour');
  assert.equal(f.row(8603).livraison,'');assert.equal(f.row(8603).dateExp,'2026-01-15');
  assert.equal((await f.work()).json.worked,false);assert.equal(f.attempts().length,initial.length);
});

test('private host key, pause suppresses work, and verified reactivation resumes ready never-attempted rows without a new confirmation',async t=>{
  const f=await fixture(t,(db,read,put)=>{
    const cfg=read('digylog_cfg.json');delete cfg.token;cfg.sellerToken='not-an-api-key';put('digylog_cfg.json',cfg);
    for(const id of [9300,9301,9302])db[orders].d.push(newRow(id,'Somia'));
  });
  assert.equal((await f.page()).hasToken,false);assert.equal((await f.operate('enable')).err,'no-digylog-token');
  const legacy=f.read('digylog_cfg.json');assert.equal((await f.operate('enable',{apiToken:'fixture-not-a-real-key'})).enabled,true);
  const epoch=await f.epoch();const all=[9300,9301,9302].map(id=>f.change(f.row(id),{statut:'Confirmé'}));
  await f.run(f.post(all,Object.fromEntries(all.map(o=>[o.id,f.event(o,9011,epoch)]))));assert.equal(f.attempts().length,2);
  await f.operate('pause');assert.equal((await f.work()).json.worked,false);assert.equal(f.attempts().length,2);
  assert.deepEqual((await f.page()).recent.map(x=>x.state).sort(),['created','created','paused']);
  await f.operate('enable');assert.notEqual(await f.epoch(),epoch);await f.work();assert.equal(f.attempts().length,3);
  for(const id of [9300,9301,9302])assert.equal(f.row(id).tracking,'DEMO-NEW-'+id);assert.deepEqual(f.read('digylog_cfg.json'),legacy);
  const status=await f.run({action:'digylog_order_status',orderId:9302,tracking:'DEMO-NEW-9302'});assert.equal(status.json.order.status,'Non envoyée');
});

test('production cURL contract, exercised offline: two fixed directory GETs, one JSON POST, bounded timeouts, no redirection',async t=>{
  const {php}=await createDemo();t.after(()=>php.exit());
  const src=php.readFileAsText('/demo/api.php'), settings=readFileSync(new URL('../digylog-routing/settings.php',import.meta.url),'utf8');
  const fn=(s,name)=>s.match(new RegExp(`^function ${name}\\([^\\n]*\\{[\\s\\S]*?\\n\\}`, 'm'))[0];
  const base=src.match(/^function crm_dl_base\(\) \{[^\n]+\}/m)[0];
  // Alias only these extension functions in the isolated test fragment. Never
  // enable the network extension or replace the bundled production transport.
  const transport=(fn(src,'crm_dl_http')+'\n'+fn(settings,'pv_route_http')).replace(/\bcurl_(init|setopt|getinfo|exec|error|close)\b/g,'fake_curl_$1');
  const code=`<?php
function fake_curl_init($url){return (object)['url'=>$url,'opts'=>[]];}
function fake_curl_setopt($c,$k,$v){$c->opts[$k]=$v;return true;}
function fake_curl_getinfo($c,$k){return 200;}
function fake_curl_error($c){return '';}
function fake_curl_close($c){}
function fake_curl_exec($c){$o=$c->opts;$GLOBALS['calls'][]=[$c->url,$o[CURLOPT_CUSTOMREQUEST],$o[CURLOPT_HTTPHEADER],$o[CURLOPT_TIMEOUT],$o[CURLOPT_CONNECTTIMEOUT],$o[CURLOPT_POSTFIELDS]??null,$o[CURLOPT_FOLLOWLOCATION]??false];return '[]';}
${base}\n${transport}
$body=['store'=>'agent-10','status'=>0,'checkDuplicate'=>1,'orders'=>[['num'=>'42']]];
pv_route_http('GET','/stores','offline-key');pv_route_http('GET','/networks','offline-key');pv_route_http('POST','/orders','offline-key',$body);echo json_encode($GLOBALS['calls']);`;
  php.writeFile('/demo/transport-test.php',code);const {json:calls}=await php.run({scriptPath:'/demo/transport-test.php'});
  assert.deepEqual(calls.map(c=>c[0]),['stores','networks','orders'].map(p=>'https://api.digylog.com/api/v2/seller/'+p));
  assert.deepEqual(calls.map(c=>c[1]),['GET','GET','POST']);for(const c of calls){assert.deepEqual(c[2],['Accept: application/json','Content-Type: application/json','Referer: https://apiseller.digylog.com','Authorization: Bearer offline-key']);assert.deepEqual(c.slice(3,5),[8,8]);assert.equal(c[6],false)}
  assert.equal(calls[0][5],null);assert.equal(calls[1][5],null);assert.deepEqual(JSON.parse(calls[2][5]),{store:'agent-10',status:0,checkDuplicate:1,orders:[{num:'42'}]});
});

const hash=s=>createHash('sha256').update(s).digest('hex');
const localCfg='/demo/.pv-digylog-config.php', oldDir='/.pv-digylog-'+hash('/demo').slice(0,16);
const receipt=id=>'/demo/.pv-digylog-num-'+hash(String(id))+'.php';

test('shared host: forbidden domain parent, no mkdir/chmod required; token and receipts sealed, atomic and not HTTP-readable',async t=>{
  const f=await fixture(t,(db,read,put)=>{const c=read('digylog_cfg.json');delete c.token;put('digylog_cfg.json',c);db[orders].d.push(newRow(4321,'Hafida'))});
  const {php}=f, legacy=f.read('digylog_cfg.json');
  php.writeFile('/demo/probe.php',`<?php echo json_encode(['allowed'=>ini_get('open_basedir'),'oldMkdir'=>@mkdir('${oldDir}',0700)]);`);
  const probe=await php.run({scriptPath:'/demo/probe.php'});assert.equal(probe.json.oldMkdir,false);assert.match(probe.json.allowed,/\/demo/);
  assert.equal((await f.page()).hasToken,false);assert.equal((await f.operate('test',{apiToken:'fixture-not-a-real-key'})).ok,true);
  assert.equal(php.fileExists(localCfg),false);assert.equal((await f.operate('enable',{apiToken:'fixture-not-a-real-key'})).enabled,true);
  assert.deepEqual(f.read('digylog_cfg.json'),legacy);assert.equal(php.fileExists(oldDir),false);
  const on=await f.epoch();assert.notEqual(on,'off');const o=f.change(f.row(4321),{statut:'Confirmé'});
  await f.run(f.post([o],{4321:f.event(o,9012,on)}));assert.equal(f.row(4321).tracking,'DEMO-NEW-4321');
  const raw=php.readFileAsText(localCfg);
  for(const p of [localCfg,receipt(4321)]){
    const s=php.readFileAsText(p);assert.match(s,/^<\?php [^\n]*__halt_compiler\(\);\n[GX][A-Za-z0-9+/=]+$/);
    assert.doesNotMatch(s,/fixture-not-a-real-key|DEMO-NEW-|apiToken|Inove-shop|preview-owner|0600000000/);
    const direct=await php.run({scriptPath:p,relativeUri:p.slice(5)});assert.equal(direct.httpStatusCode,404);assert.equal(direct.text,'');
  }
  assert.equal(php.listFiles('/demo').filter(n=>n.includes('.pv-digylog-tmp-')).length,0);
  assert.doesNotMatch((await f.admin('get')).text,/fixture-not-a-real-key|PV_ROUTE_SEAL_KEY/);
  // A locally served file cannot be interpreted as another type of state, and
  // neither corrupt ciphertext nor lost receipts causes a fresh config write.
  php.writeFile(localCfg,php.readFileAsText(receipt(4321)));assert.equal((await f.page()).err,'private-config');
  assert.equal(await f.epoch(),'off');assert.equal((await f.work()).json.worked,false);
  php.writeFile(localCfg,raw);assert.equal(await f.epoch(),on);php.unlink(localCfg);
  assert.equal((await f.page()).err,'private-config');php.unlink('/demo/.pv-digylog-worker.lock');
  assert.equal((await f.page()).err,'private-config','orphan receipt still pins history without either sentinel');assert.equal(f.attempts().length,1);
});

test('existing or newly ready: actual somiya route, explicit completion, no second POST or losing edit',async t=>{
  const f=await fixture(t,(db,read,put)=>{
    db[users].d.find(u=>u.agent==='Somia').agent='somiya';
    const legacy=read('digylog_cfg.json');legacy.stores.somiya='wrong-old-name';put('digylog_cfg.json',legacy);
    for(const [id,delta] of [[4400,{adresse:''}],[4401,{statut:'Confirmé',prix:0}],[4402,{statut:'Confirmé'}],
        [4403,{statut:'Confirmé',telephone:'invalid'}],[4404,{_d:1,statut:'Confirmé'}],[4405,{statut:'Confirmé',adresse:'',_u:Date.now()-200,_f:{adresse:Date.now()-200}}]]) db[orders].d.push(newRow(id,'somiya',delta));
  });
  const desks=(await f.page()).agents;assert.equal(desks.find(x=>x.name==='somiya').store,'Inove-shop-SM');assert.ok(!desks.some(x=>x.name==='Somia'));
  await f.operate('enable');const epoch=await f.epoch();assert.equal((await f.work()).json.worked,false);
  const save=async(o,who=9011,events=true,gen=epoch)=>f.run(f.post([o],events?{[o.id]:f.event(o,who,gen)}:{}));
  await save(f.change(f.row(4400),{statut:'Confirmé'}));assert.equal(f.row(4400)._pvRoute.state,'waiting');assert.equal(f.row(4400)._pvRoute.reason,'missing-adresse');assert.deepEqual(f.attempts().map(a=>a.num),['4402']);
  // No status toggle. Saving the address on the already-confirmed row completes it.
  const filled=f.change(f.row(4400),{adresse:'Complete test address'});await save(filled);await save(filled);assert.equal(f.attempts().length,2);
  await save(f.change(f.row(4401),{prix:190})); // confirmed but incomplete before activation, explicitly completed now
  await save(f.change(f.row(4402),{prix:195})); // an already synchronized order must not post twice
  await save(f.change(f.row(4403),{telephone:'0600000000'}),9012); // wrong actor
  await save(f.change(f.row(4404),{prix:200})); // not published yet
  const loser=f.change(f.row(4405),{adresse:'losing edit'});loser._f.adresse=loser._u=Date.now()-10000;await save(loser);
  // A native save of a complete confirmed row needs no UI event.
  await save(newRow(4410,'somiya',{statut:'Confirmé'}),9011,false);
  assert.equal(f.row(4405).adresse,'');assert.equal(f.row(4404).tracking,'');assert.equal(f.row(4403).tracking,'');assert.equal(f.row(4402).tracking,'DEMO-NEW-4402');
  await save(newRow(4420,'somiya',{statut:'Confirmé'})); // new order placed already complete
  assert.deepEqual(f.attempts().map(a=>[a.num,a.store,a.status,a.checkDuplicate]),['4402','4400','4401','4410','4420'].map(n=>[n,'Inove-shop-SM',0,1]));
  for(const id of [4400,4401,4402,4410,4420]){assert.equal(f.row(id).tracking,'DEMO-NEW-'+id);assert.equal(f.row(id).livraison,'Expédier vers')}
});

test('upgrade preserves an established private config and reservation; conflict/missing state stops rather than switching ledgers',async t=>{
  const f=await fixture(t,db=>db[orders].d.push(newRow(5100,'Nadia')), {restricted:false});
  const {php}=f;php.mkdir(oldDir);
  const revision='1234567890abcdef12345678',cfg={enabled:true,revision,apiToken:'fixture-not-a-real-key',keyHash:hash('fixture-not-a-real-key'),stores:{nadia:'Inove-shop-ND'},network:1};
  php.writeFile(oldDir+'/config.json',JSON.stringify(cfg));php.writeFile(oldDir+'/num-5100.json',JSON.stringify({event:'prior',result:{state:'review',reason:'prior-attempt'}}));
  assert.equal(await f.epoch(),'off','legacy consent never silently covers all current orders');
  assert.equal((await f.operate('enable',{scope:''})).err,'scope-required');assert.equal((await f.operate('enable')).enabled,true);const o=f.change(f.row(5100),{statut:'Confirmé'});
  await f.run(f.post([o],{5100:f.event(o,9010,await f.epoch())}));assert.equal(f.row(5100)._pvRoute.state,'review');assert.equal(f.attempts().length,0);
  assert.equal(php.fileExists(localCfg),false);assert.equal((await f.operate('pause')).enabled,false);assert.equal(JSON.parse(php.readFileAsText(oldDir+'/config.json')).enabled,false);
  php.writeFile(localCfg,'ambiguous-second-store');assert.equal((await f.page()).err,'private-config');php.unlink(localCfg);
  php.unlink(oldDir+'/config.json');assert.equal((await f.page()).err,'private-config');php.unlink(oldDir+'/num-5100.json');
  assert.equal((await f.operate('enable')).err,'state-missing');assert.equal(php.fileExists(localCfg),false);assert.deepEqual(f.attempts(),[]);
});

test('quick order and confirmed Storeep inserts use the same rule regardless of date; repeats and incomplete details do not post',async t=>{
  const f=await fixture(t);const date=(await f.run()).headers['x-crm-date'][0];
  const order=product=>({nom:'Fixture order',telephone:'0600000000',adresse:'Synthetic address',ville:'Rabat',produit:product,qte:1,prix:190,originLead:'Leader',statut:'Confirmé',dateCreation:date});
  const quick={action:'quick_order',agent:'Meryam',order:order('Intake Q')};
  const sheet=rows=>({action:'sheet_orders',rows});
  const before=(await f.run(sheet([order('Before enable')]))).json.results[0].id;assert.deepEqual(f.attempts(),[]);await f.operate('enable');assert.equal(f.row(before).tracking,'DEMO-NEW-'+before);
  const q=await f.run(quick);assert.equal(q.json.ok,true);assert.equal((await f.run(quick)).httpStatusCode,409);
  assert.equal(f.row(q.json.id).tracking,'DEMO-NEW-'+q.json.id);
  const input=sheet([order('Fresh S'),{...order('Imported historical'),'dateCreation':'2020-01-01'},{...order('Pending S'),adresse:''},{...order('Unconfirmed S'),statut:'Appel-1'}]);
  const s=await f.run(input);assert.equal(s.json.added,4);const [fresh,old,pending,unconfirmed]=s.json.results.map(x=>x.id);await f.work();
  assert.equal(f.row(fresh).agent,'Meryam');assert.equal(f.row(old).tracking,'DEMO-NEW-'+old);assert.equal(f.row(unconfirmed)._pvRoute,undefined);
  assert.equal(f.row(pending)._pvRoute.state,'waiting');assert.equal((await f.run(input)).json.dup,4);
  const fixed=f.change(f.row(pending),{adresse:'Added later'});await f.run(f.post([fixed],{[pending]:f.event(fixed,9014,await f.epoch())}));
  const nonNative=await f.run(sheet([order('Legacy URL-only')]),{'Content-Type':'application/json'},'/api.php?token=paraveda-preview-only');assert.equal(nonNative.json.added,1);
  assert.deepEqual(f.attempts().map(a=>[a.num,a.store,a.status,a.checkDuplicate]),[before,q.json.id,fresh,old,pending].map(id=>[String(id),'Slim-Bio-MR',0,1]));
});

test('read-only application code: use the existing writable CRM data directory and keep its receipt after permissions change',async t=>{
  const f=await fixture(t,db=>db[orders].d.push(newRow(5200,'Nadia')), {restricted:false});
  const {php}=f, data='/crm-paraveda-data';php.mkdir(data);php.writeFile(data+'/crm_data.json',php.readFileAsText('/demo/crm_data.json'));
  php.writeFile('/demo/.demo-attempts.json','[]'); // transport double can still update its pre-existing fixture
  for(const [name,mode] of [['ro','0555'],['rw','0755']])php.writeFile('/demo/'+name+'.php',`<?php chmod(__DIR__,${mode});clearstatcache();echo json_encode(is_writable(__DIR__));`);
  const perm=name=>php.run({scriptPath:'/demo/'+name+'.php'});
  assert.equal((await perm('ro')).json,false);assert.equal((await f.operate('enable')).enabled,true);const epoch=await f.epoch();
  assert.equal(php.fileExists(data+'/.pv-digylog-config.php'),true);assert.equal(php.fileExists(localCfg),false);
  const o=f.change(f.row(5200),{statut:'Confirmé'});const delta=f.post([o],{5200:f.event(o,9010,epoch)});await f.run(delta);
  assert.equal(JSON.parse(php.readFileAsText(data+'/crm_data.json'))[orders].d.find(x=>x.id===5200).tracking,'DEMO-NEW-5200');
  assert.equal((await perm('rw')).json,true);assert.equal(await f.epoch(),epoch);await f.run(delta);await f.work();
  assert.equal(f.attempts().length,1);assert.equal((await f.operate('pause')).enabled,false);assert.equal(php.fileExists(localCfg),false);
});

test('all eight required values, printed table placeholders, unique CRM Num, original attempts and read-only preview',async t=>{
  const fields=['nom','telephone','ville','adresse','produit','qte','prix','originLead'];
  const row=(id,extra)=>newRow(id,'Hafida',{statut:'Confirmé',dateCreation:'2024-01-02',...extra});
  const f=await fixture(t,db=>db[orders].d.push(...fields.map((key,i)=>row(6200+i,{[key]:i%2?'—':'  '})),
    row(6210,{qte:1.5}),row(6211,{prix:0}),row(6212,{telephone:'bad'}),row(6213,{statut:'Appel-1'}),row(6214,{_d:1}),row(6215,{_del:1}),
    row(6216,{dlTries:1}),row(6217,{dlRes:'unknown'}),row(6218,{dateExp:'2024-01-03'}),row(6219,{tracking:'PREVIOUS'}),
    row(6220,{dlSent:1}),row(6221,{livraison:'Expédier vers'}),row(6222,{}),row(6222,{}),row(6223,{livraison:'—',tracking:'—'})));
  const start=f.php.readFileAsText('/demo/crm_data.json'),p=await f.page();assert.deepEqual(p.counts,{queued:1,waiting:11,blocked:0,review:4});
  assert.deepEqual((await f.operate('test')).counts,p.counts);assert.equal((await f.work()).json.worked,false);
  assert.equal(f.php.readFileAsText('/demo/crm_data.json'),start);assert.deepEqual(f.attempts(),[]);
  f.put('.demo-routing.json',{...f.read('.demo-routing.json'),expectRow:{6223:{num:'6223',name:'Fixture',phone:'0600000000',address:'Demo',city:'Rabat',price:95,refs:[{designation:'Démo',quantity:1}],store:'agent-10',network:'1',mode:1}}});
  assert.equal((await f.operate('enable')).enabled,true);assert.deepEqual(f.attempts().map(a=>a.num),['6223']);
  assert.equal(f.row(6223).tracking,'DEMO-NEW-6223');assert.equal(f.row(6223).livraison,'Expédier vers','replace the dash placeholder on verified success');
  assert.equal(f.row(6219).tracking,'PREVIOUS');assert.equal(f.row(6219).livraison,'','do not label an order just because it already has a Tracking');
  for(const [i,key] of fields.entries())assert.equal(f.row(6200+i)._pvRoute.reason,'missing-'+key);
  const o=f.change(f.row(6207),{originLead:'Leader'});await f.run(f.post([o],{}));
  assert.equal(f.row(6207).tracking,'DEMO-NEW-6207');assert.equal(f.row(6222)._pvRoute.reason,'ambiguous-num');
  await f.operate('enable');await f.work();assert.deepEqual(f.attempts().map(a=>a.num),['6223','6207']);
});

test('account-wide create permission failure pauses the rest; corrected Jeton resumes only unattempted ready rows',async t=>{
  const f=await fixture(t,(db,read,put)=>{for(const id of [6400,6401,6402])db[orders].d.push(newRow(id,'Meryam',{statut:'Confirmé'}));put('.demo-routing.json',{...read('.demo-routing.json'),reply:[403,{}]})});
  await f.operate('enable');assert.deepEqual(f.attempts().map(a=>a.num),['6400']);assert.equal((await f.page()).hold,'http-403');
  for(let i=0;i<3;i++)assert.equal((await f.work()).json.worked,false);assert.equal(f.attempts().length,1);
  const c=f.read('.demo-routing.json');delete c.reply;f.put('.demo-routing.json',c);await f.operate('enable');for(let i=0;i<3;i++)await f.work();
  assert.deepEqual(f.attempts().map(a=>a.num),['6400','6401','6402']);assert.equal(f.row(6400)._pvRoute.state,'review');assert.equal(f.row(6402).tracking,'DEMO-NEW-6402');
});

test('unattended PHP CLI tick uses the same sealed scope and reservations, without a browser or secret URL',async t=>{
  const f=await fixture(t);await f.operate('enable');
  const db=f.read('crm_data.json');db[orders].d.push(...[6500,6501].map(id=>newRow(id,'Hajar',{statut:'Confirmé'})));
  // CLI is single-use in PHP-WASM. Copy only synthetic site inputs to a fresh instance.
  const {php}=await createDemo();php.writeFile('/demo/crm_data.json',JSON.stringify(db));php.writeFile(localCfg,f.php.readFileAsText(localCfg));
  php.writeFile('/demo/runner.php',`<?php register_shutdown_function(function(){ $rows=json_decode(file_get_contents(__DIR__.'/crm_data.json'),true)['${orders}']['d']; $sent=[]; foreach($rows as $o) if(in_array($o['id'],[6500,6501],true)) $sent[]=$o['tracking']; echo json_encode($sent); }); require __DIR__.'/api.php';`);
  const r=await php.cli(['php','/demo/runner.php','--digylog-work','/demo']);const [text,code]=await Promise.all([r.stdoutText,r.exitCode]);assert.equal(code,0);assert.match(text,/jobs processed: 2/);assert.match(text,/\["DEMO-NEW-6500","DEMO-NEW-6501"\]/);
});

const inspect=(f,id)=>f.admin('inspect',{orderId:String(id)}).then(r=>r.json.detail);
function ageReview(f,id){const d=f.read('crm_data.json');d[orders].d.find(o=>o.id===id)._pvRoute.at-=180000;f.put('crm_data.json',d)}
async function recovery(f,id,proof,extra={}){
  return f.admin('recover-absent',{orderId:String(id),confirmNum:String(id),checkedAbsent:true,proof,ownerCode:'preview-owner-code-only',revision:(await f.page()).revision,...extra});
}

test('existing v3 review for imane: read-only inspection, then one owner-checked recovery of exactly that Num/store, across stale edits and replay',async t=>{
  const id=1796000000000123,store='Slim-Bio-IM';
  const f=await fixture(t,(db,read,put)=>{
    db.paraveda_agent_names_v1.d.push('imane');db[orders].d.push(newRow(id,'imane',{statut:'Confirmé',telephone:'0100000000',ville:'Agadir',prix:220}));
    const dir=read('.demo-routing.json');dir['/stores'][1].push({name:store});dir.reply=[200,{success:false}];put('.demo-routing.json',dir);
  });
  // Produce the previous release's sealed (event,result) format and coarse reason, then upgrade only code.
  const path='/demo/api.php',modern=f.php.readFileAsText(path);
  f.php.writeFile(path,modern.replace("'binding'=>pv_route_binding($cfg,$job['store']),",'')
    .replace(/  \$shipping=pv_route_shipping\(\$o\);[\s\S]*?return crm_dl_order_missing\(\$shipping\);/,'  return crm_dl_order_missing(pv_route_shipping($o));')
    .replace(/function pv_route_result\([\s\S]*?(?=function pv_route_binding)/,"function pv_route_result($r,$id){return ['state'=>'review','reason'=>'unverified'];}\n"));
  await f.operate('enable',{stores:{imane:store}});assert.equal(f.attempts().length,1);assert.equal(f.row(id)._pvRoute.reason,'unverified');f.php.writeFile(path,modern);
  const cfg=f.php.readFileAsText(localCfg),before=f.php.readFileAsText(receipt(id)),snap=f.php.readFileAsText('/demo/crm_data.json');
  assert.equal((await inspect(f,id)).gate,'bad-phone');assert.equal(f.php.readFileAsText('/demo/crm_data.json'),snap);
  await f.run(f.post([f.change(f.row(id),{telephone:'0600000000'})],{}));assert.equal((await inspect(f,id)).gate,'wait-for-index');
  ageReview(f,id);let d=await inspect(f,id);assert.equal(d.gate,'check-absence');assert.equal(d.http,null);assert.equal(d.store,store);assert.equal(d.reason,'unverified');
  assert.doesNotMatch(JSON.stringify(d),/0100000000|fixture-not-a-real-key|preview-owner-code-only|signature|keyHash|Adresse/i);
  assert.equal((await f.admin('inspect',{orderId:String(id),adminId:9010})).httpStatusCode,403);
  for(const [extra,err] of [[{checkedAbsent:false},'check-required'],[{confirmNum:'1'},'check-required'],[{ownerCode:''},'owner-code'],[{revision:'stale'},'stale-settings'],[{adminId:9010},'admin-required']]){
    assert.equal((await recovery(f,id,d.proof,extra)).json.err,err);
  }
  const corrected=f.change(f.row(id),{adresse:'Updated demo address'});await f.run(f.post([corrected],{}));
  assert.equal((await recovery(f,id,d.proof)).json.err,'stale-review');await f.work();assert.equal(f.attempts().length,1);assert.equal(f.php.readFileAsText(receipt(id)),before);
  d=await inspect(f,id);const c=f.read('.demo-routing.json');delete c.reply;c.expectRow={[id]:{num:String(id),phone:'0600000000',city:'Agadir',price:220,store}};f.put('.demo-routing.json',c);
  const r=await recovery(f,id,d.proof);assert.deepEqual(r.json,{ok:true,state:'created',reason:''});
  assert.equal(f.row(id).tracking,'DEMO-NEW-'+id);assert.equal(f.row(id).livraison,'Expédier vers');assert.equal(f.php.readFileAsText(localCfg),cfg);
  assert.equal((await recovery(f,id,d.proof)).json.err,'review-locked');await f.run(f.post([corrected],{}));await f.work();
  assert.deepEqual(f.attempts().map(a=>[a.path,a.num,a.store,a.status,a.checkDuplicate]),Array(2).fill(['/orders',String(id),store,0,1]));
});

test('uncertainty is never treated as absence: duplicate at carrier consumes the sole checked attempt; unrelated, corrupt or changed routes cannot be forced',async t=>{
  const id=8750;const f=await fixture(t,(db,read,put)=>{
    db[orders].d.push(newRow(id,'Hajar',{statut:'Confirmé'}));put('.demo-routing.json',{...read('.demo-routing.json'),reply:[200,{success:true}],createdDespiteReply:true});
  });await f.operate('enable');ageReview(f,id);const c=f.read('.demo-routing.json');delete c.reply;f.put('.demo-routing.json',c);
  let d=await inspect(f,id);assert.equal(d.reason,'no-num');assert.equal(d.http,200);assert.equal(d.gate,'check-absence');
  const saved=f.php.readFileAsText(receipt(id));f.php.writeFile(receipt(id),'bad');assert.equal((await inspect(f,id)).gate,'no-matching-receipt');assert.equal((await recovery(f,id,d.proof)).json.err,'review-locked');f.php.writeFile(receipt(id),saved);
  assert.equal((await recovery(f,8751,d.proof)).json.err,'review-locked');
  await f.operate('pause');assert.equal((await inspect(f,id)).gate,'paused-or-held');await f.operate('enable',{stores:{Hajar:'agent-10'}});
  assert.notEqual((await inspect(f,id)).gate,'check-absence');assert.equal((await recovery(f,id,d.proof)).json.err,'review-locked');
  await f.operate('enable',{stores:{Hajar:'Slim-Bio-HJ'}});d=await inspect(f,id);assert.equal(d.gate,'check-absence');
  assert.equal(f.attempts().length,1);const r=await recovery(f,id,d.proof);assert.equal(r.json.state,'review');assert.equal(r.json.reason,'http-409');assert.equal(f.row(id).tracking,'');assert.equal(f.row(id).livraison,'');
  assert.equal((await inspect(f,id)).gate,'recovery-used');assert.equal((await recovery(f,id,d.proof)).json.gate,'recovery-used');await f.work();
  assert.equal(f.attempts().length,2);assert.ok(f.attempts().every(a=>a.checkDuplicate===1&&a.status===0));
});

test('safe seller diagnostics and exact order-record aliases: distinguish validation, conflicting/missing echo and timeout; never retain raw response data',async t=>{
  const f=await fixture(t);await f.operate('enable');const cfg=f.read('.demo-routing.json');
  const cases=[
    [[422,{errors:{'orders.0.phone':['do not expose private-example']}}],'rejected-phone'],
    [[200,[{isSuccess:false,errors:{city:'private-example'}}]],'rejected-city'],
    [[201,[{num:'8782',orderNum:'other',tracking:'WRONG'}]],'different-num'],
    [[201,[{orderNum:'8783',tracking:'A01',tracking_number:'B02'}]],'conflicting-tracking'],
    [[201,[{num:'8784',success:'false',tracking:'WRONG'}]],'carrier-rejected'],
    [[201,[{num:'8785',refs:[{tracking:'NESTED'}]}]],'no-tracking'],
    [[201,{data:{orders:[{clientReference:'8786',trackingNumber:'OK-8786'}]}}],''],
    [[0,null,'timeout'],'transport']
  ];
  for(const [i,[reply,reason]] of cases.entries()){
    const id=8780+i;f.put('.demo-routing.json',{...cfg,reply});await f.run(f.post([newRow(id,'Hajar',{statut:'Confirmé'})],{}));
    assert.equal(f.row(id)._pvRoute.reason,reason);assert.equal(f.row(id).livraison,reason?'':'Expédier vers');assert.equal(f.row(id).tracking,reason?'':'OK-8786');
    if(reason){const d=await inspect(f,id);assert.equal(d.http,reply[0]);assert.doesNotMatch(JSON.stringify(d),/private-example/);}
  }
});

test('crash after the checked reservation: worker consumes the saved result, not another POST; never erase the original receipt',async t=>{
  const id=8790,f=await fixture(t,(db,read,put)=>{db[orders].d.push(newRow(id,'Hajar',{statut:'Confirmé'}));put('.demo-routing.json',{...read('.demo-routing.json'),reply:[422,{errors:{city:'private-example'}}]})});
  await f.operate('enable');ageReview(f,id);const d=await inspect(f,id);assert.equal(d.gate,'check-absence');
  const path='/demo/api.php',api=f.php.readFileAsText(path);
  f.php.writeFile(path,api.replace('if (!pv_route_execute($s,$cfg,$id,$job,$req))',"if (true) return ['ok'=>false,'err'=>'simulated-stop']; if (!pv_route_execute($s,$cfg,$id,$job,$req))"));
  assert.equal((await recovery(f,id,d.proof)).json.err,'simulated-stop');f.php.writeFile(path,api);assert.equal(f.row(id)._pvRoute.state,'queued');
  assert.equal((await f.work()).json.worked,true);assert.equal(f.row(id)._pvRoute.reason,'recovery-reserved');assert.equal((await inspect(f,id)).gate,'recovery-used');
  assert.equal((await recovery(f,id,d.proof)).json.err,'review-locked');assert.equal(f.row(id).tracking,'');assert.equal(f.attempts().length,1);
  // Decode only a synthetic receipt inside the sealed WASM fixture; return no key or body.
  const seal=api.slice(api.indexOf('const PV_ROUTE_SEAL_KEY'),api.indexOf('/* One source of truth'));
  f.php.writeFile('/demo/check.php',`<?php ${seal}\n$s=pv_route_sealed_store(__DIR__);$v=pv_route_load($s,pv_route_receipt_path($s,'${id}'));echo json_encode([$v['result']['reason'],$v['recovery']['previous']['reason'],$v['recovery']['previous']['http']]);`);
  assert.deepEqual((await f.php.run({scriptPath:'/demo/check.php'})).json,['recovery-reserved','rejected-city',422]);
});

const fillOwner='preview-owner-code-only';
const fillUrl='/api.php?tracking-fill=1';
const fillCall=(f,op,extra)=>f.run({action:'digylog_route_settings',op,adminId:9001,ownerCode:fillOwner,...extra},H,fillUrl);
const fillPreview=(f,pairs=[],more={})=>fillCall(f,'tracking-preview',{pairs,...more});
const fillApply=(f,pairs,view,more={})=>fillCall(f,'tracking-apply',{pairs,proof:view.proof,until:view.until,confirmed:true,...more});

test('tracking backfill: exact text Num↔Tracking across the full CRM, not display ID or row order; only blank, unique live targets change',async t=>{
  const a='1796000000000111', b='1796000000000112', c='1796000000000113', d='1796000000000114', huge='90071992547409931234';
  const f=await fixture(t,db=>{db[orders].d=[newRow(a,'Meryam',{livraison:'Livrée',tracking:' — ',dateExp:'2026-08-01',dlSent:1,_f:{prix:17}}),newRow(b,'Meryam'),
    newRow(c,'Hajar',{tracking:'Keep-00'}),newRow(d,'Hajar'),newRow(huge,'Hajar',{livraison:'Retour'}),newRow(44,'Hajar',{_d:1}),
    newRow(45,'Hajar',{_del:1,tracking:'GONE-T'}),newRow(5,'Hajar'),newRow(5,'Hajar'),newRow(51,'Hajar'),newRow(52,'Hajar'),newRow(53,'Hajar'),newRow(54,'Hajar'),newRow(55,'Hajar')];});
  const pairs=[[b,'DUP-01'],[a,'0007-xA'],[huge,'00008'],['1','DUP-01'],[a,'0007-xA'],[c,'DIFFERENT'],['44','PRIVATE-DRAFT'],['45','GONE-T'],['5','T-05'],['51','OLD-51'],['51','NEW-51'],['52','KEEP-00'],['53','BAD-HALF'],['1.8E+15','BAD-HALF'],['54','gone-T'],['55','A-55'],['55','']];
  const before=f.read('crm_data.json');const r=await fillPreview(f,pairs);assert.equal(r.httpStatusCode,200);const v=r.json;
  const states=Object.fromEntries(v.items.filter(i=>i[2]!=='invalid').map(i=>[i[0],i[2]]));
  assert.deepEqual(states,{[a]:'ready',[b]:'conflict',[c]:'existing-conflict',[d]:'missing',[huge]:'ready','44':'excluded','45':'excluded',5:'duplicate-num',51:'conflict',52:'conflict',53:'conflict',54:'conflict',55:'source-check',1:'unknown'});
  assert.equal(v.counts.ready,2);assert.equal(v.counts.invalid,2);assert.ok(v.items.every(i=>typeof i[0]==='string'));assert.deepEqual(f.read('crm_data.json'),before);assert.deepEqual(f.attempts(),[]);
  assert.doesNotMatch(JSON.stringify(v),/0600000000|preview-owner-code-only|Fixture|password/);
  assert.deepEqual((await fillApply(f,pairs,v)).json,{ok:true,written:2});const after=f.read('crm_data.json');
  for(const [i,o] of before[orders].d.entries()){
    const updated=after[orders].d[i];if(![a,huge].includes(o.id))assert.deepEqual(updated,o);
    else {assert.equal(updated.tracking,o.id===a?'0007-xA':'00008');assert.ok(updated._f.tracking>=o._u);assert.deepEqual(updated,{...o,tracking:updated.tracking,_f:{...o._f,tracking:updated._f.tracking},_u:updated._u});}
  }
  assert.equal((await fillApply(f,pairs,v)).json.err,'stale-fill');const repeat=(await fillPreview(f,pairs)).json;assert.equal(repeat.counts.ready??0,0);
  assert.equal((await fillApply(f,pairs,repeat)).json.written,0);assert.deepEqual(f.read('crm_data.json'),after);assert.deepEqual(f.attempts(),[]);assert.equal(await f.epoch(),'off');
});

test('tracking backfill: no copied Num, placeholder, raw old send log, or another parcel’s alternate tracking is a source',async t=>{
  const f=await fixture(t,db=>{db[orders].d=[newRow(101,'Meryam'),newRow(102,'Meryam'),newRow(103,'Meryam',{Tracking:'old-07',dlSent:1,dlRes:'{"success":true}'}),newRow(104,'Hajar'),newRow(105,'Hajar'),newRow(106,'Hajar',{dlTracking:'legacy-106'}),newRow(107,'Hajar',{trackingAlt:'old-107'}),newRow(108,'Hajar',{idCmd:'CMD-0008'}),newRow(109,'Hajar')];});
  const list=[['101','101'],['102','PENDING'],['104','OLD-07'],['105','00005'],['106','other-106'],['107','OLD-107'],['108','CMD-0008'],['109','0600000000']];const v=(await fillPreview(f,list)).json;
  assert.deepEqual(v.counts,{invalid:1,'reference-as-code':1,'source-check':1,missing:1,conflict:1,'legacy-conflict':1,'not-tracking':2,ready:2});assert.equal((await fillApply(f,list,v)).json.written,2);
  assert.equal(f.row(107).tracking,'OLD-107');for(const id of [101,102,103,104,106,108,109])assert.equal(f.row(id).tracking,'');assert.equal(f.row(105).tracking,'00005');assert.deepEqual(f.attempts(),[]);
});

test('tracking backfill: owner + live admin + same origin, explicit consent, current signed plan and field-level clocks required',async t=>{
  const f=await fixture(t,db=>{db[orders].d=[newRow(41,'Somia'),newRow(42,'Somia')];});const pairs=[['41','A-041'],['42','A-042']];
  const api={action:'digylog_route_settings',op:'tracking-preview',adminId:9001,ownerCode:fillOwner,pairs};
  assert.equal((await f.run(api,{...H,'Sec-Fetch-Site':'cross-site'},fillUrl)).httpStatusCode,403);assert.equal((await f.run(api,{'Content-Type':'application/json'},fillUrl+'&token=paraveda-preview-only')).httpStatusCode,403);
  assert.equal((await fillPreview(f,pairs,{ownerCode:''})).httpStatusCode,403);assert.equal((await fillPreview(f,pairs,{adminId:9010})).httpStatusCode,403);
  assert.equal((await fillPreview(f,[[41,'A-041']])).json.err,'fill-input');const v=(await fillPreview(f,pairs)).json;
  for(const extra of [{confirmed:false},{until:0},{proof:'a'.repeat(64)},{ownerCode:'wrong'},{adminId:9010}])assert.ok((await fillApply(f,pairs,v,extra)).httpStatusCode>=400);
  assert.equal((await fillApply(f,[['41','SWAPPED'],pairs[1]],v)).json.err,'stale-fill');assert.equal(f.row(41).tracking,'');
  const old=f.row(41);await f.run(f.post([f.change(f.row(42),{tracking:'MANUAL-42'})],{}));assert.equal((await fillApply(f,pairs,v)).json.err,'stale-fill');assert.equal(f.row(41).tracking,'');
  const v2=(await fillPreview(f,pairs)).json;assert.equal(v2.counts.ready,1);assert.equal((await fillApply(f,pairs,v2)).json.written,1);
  await f.run(f.post([f.change(old,{remarques:'Offline memo'})],{}));assert.equal(f.row(41).tracking,'A-041');assert.equal(f.row(41).remarques,'Offline memo');assert.equal(f.row(42).tracking,'MANUAL-42');assert.deepEqual(f.attempts(),[]);
});

test('tracking backfill: automatically recover only verified, event-bound receipts, no export, no carrier or consent changes even when paused',async t=>{
  const f=await fixture(t,db=>{db[orders].d=[1,2,3,4].map(i=>newRow(9100+i,'Meryam',{statut:'Confirmé'}));});await f.operate('enable');while((await f.work()).json.worked){};assert.equal(f.attempts().length,4);await f.operate('pause');
  const cfg=f.php.readFileAsText('/demo/.pv-digylog-config.php'),ledger=f.attempts();const db=f.read('crm_data.json');
  for(const o of db[orders].d){o.tracking='';o.livraison='Retour';if(o.id===9102)o._pvRoute.event='1'.repeat(24);if(o.id===9103)o.telephone='0700000000';}
  db[orders].t+=10000;f.put('crm_data.json',db);const v=(await fillPreview(f)).json;assert.deepEqual(v.counts,{ready:2,'receipt-check':2});
  const bad=(await fillPreview(f,[['9101','OTHER'],['9104','DEMO-NEW-9104','Other store']])).json;assert.equal(bad.counts.ready??0,0);assert.equal(bad.counts.conflict,1);assert.equal(bad.counts['store-check'],1);
  const receipt=id=>f.php.readFileAsText('/demo/.pv-digylog-num-'+createHash('sha256').update(String(id)).digest('hex')+'.php');const rec=receipt(9101);
  assert.equal((await fillApply(f,[],v)).json.written,2);assert.equal(f.row(9101).tracking,'DEMO-NEW-9101');assert.equal(f.row(9101).livraison,'Retour');assert.equal(f.row(9103).tracking,'');assert.deepEqual(f.row(9101)._pvRoute,db[orders].d.find(o=>o.id===9101)._pvRoute);assert.equal(receipt(9101),rec);assert.equal(f.php.readFileAsText('/demo/.pv-digylog-config.php'),cfg);assert.deepEqual(f.attempts(),ledger);
});

const csvPair=(o,code,more={})=>{
  const r={...o,...more},id=String(r.id),parts=['dateCreation','agent','nom','telephone','produit','ville','adresse'].map(k=>String(r[k]??'').replace(/\s+/gu,' ').trim());parts[0]=parts[0].slice(0,10);
  return [id,code,'',createHash('sha256').update(JSON.stringify(['pv-crm-csv/1',id,...parts,r._del||r._d?'1':'0'])).digest('hex'),String(r._u||0)];
};

test('express Tracking: native CRM id is not idCmd; row fingerprint, competing claims, deletion, explicit clears and existing values all constrain a CSV restore',async t=>{
  const base=1796000000000111,ids=Array.from({length:9},(_,i)=>base+i),old=Date.now()-5000;
  const f=await fixture(t,db=>{db[orders].d=ids.map((id,i)=>newRow(id,'Meryam',{statut:'Confirmé',dateCreation:'2026-08-04',_u:old,nom:'Été / تسجيل '+i,livraison:'Retour',...(i===2?{_f:{tracking:old}}:{}),...(i===4?{tracking:'Existing-00'}:{})}));});
  const rows=ids.map(id=>f.row(id));const pairs=[csvPair(rows[0],'00001'),csvPair(rows[1],'00002',{telephone:'0700000000'}),csvPair(rows[2],'00003'),csvPair(rows[3],'00004',{_d:1}),csvPair(rows[4],'DIFFERENT'),csvPair(rows[5],'DOUBLE'),csvPair(rows[6],'DOUBLE',{nom:'Different'}),csvPair(rows[7],String(rows[7].id)),csvPair(rows[8],'00009')].reverse();
  const before=f.read('crm_data.json'),v=(await fillPreview(f,pairs)).json;assert.equal(v.fillVersion,2);assert.deepEqual(v.counts,{ready:2,'csv-check':2,'csv-cleared':1,'existing-conflict':1,conflict:2,'reference-as-code':1});assert.ok(v.items.every(r=>r[3]===4));assert.deepEqual(f.read('crm_data.json'),before);
  assert.equal((await fillPreview(f,[[...pairs[0].slice(0,3),'x','1']])).json.err,'fill-input');assert.equal((await fillPreview(f,[[...pairs[0].slice(0,4),null]])).json.err,'fill-input');
  assert.equal((await fillApply(f,pairs.map((p,i)=>i?[...p]:[...p.slice(0,3),'0'.repeat(64),p[4]]),v)).json.err,'stale-fill');
  await f.run(f.post([f.change(rows[0],{agent:'Hajar'})],{}));assert.equal((await fillApply(f,pairs,v)).json.err,'stale-fill');assert.equal(f.row(ids[8]).tracking,'');
  const fresh=(await fillPreview(f,pairs)).json;assert.equal(fresh.counts.ready,1);assert.equal((await fillApply(f,pairs,fresh)).json.written,1);assert.equal(f.row(ids[8]).tracking,'00009');assert.equal(f.row(ids[8]).livraison,'Retour');assert.equal(f.row(ids[0]).tracking,'');assert.deepEqual(f.attempts(),[]);
});

for(const native of [false,true])test(`tracking backfill: 2,233 ${native?'CRM export':'seller'} pairs in one pass on a 64 MiB primary+mirror CRM`,async t=>{
  const f=await fixture(t,()=>{},{restricted:false}),db=f.read('crm_data.json'),base=1796000000000000,n=2233,old=Date.now()-500000;
  db[orders].d=Array.from({length:n+900},(_,i)=>{const r=newRow(base+i,'Meryam',{_u:old,nom:'Synthetic '+i,livraison:'Retour',dateExp:'2026-01-01',statut:'Confirmé',
    remarques:'note de test '.repeat(5),waitingExitedAgent:'Meryam',waitingExitedClient:'Synthetic '+i,waitingExitedProduct:'Article',waitingExitedStatus:'Confirmé',waitingExitedQty:1,waitingExitedAt:old,waitingExitedDate:'2026-01-01',waitingExitedBy:'fixture',commission:20,upsell:0,carosellFlag:'',carousell:'',link:'',motif:'',dateLiv:'',fees:''});r._f=Object.fromEntries(Object.keys(r).slice(2,19).map(k=>[k,old]));if(i>=n)r._del=1;return r;});
  db[orders].t=old;f.put('crm_data.json',db);f.php.mkdir('/crm-paraveda-data');f.php.writeFile('/crm-paraveda-data/crm_data.json',' '+JSON.stringify(db));await setPhpIniEntries(f.php,{memory_limit:'64M'});
  const pairs=Array.from({length:n},(_,i)=>native?csvPair(db[orders].d[i],'00-'+i,{_u:old+1}):[String(base+i),'00-'+i]).reverse(),p=await fillPreview(f,pairs);assert.equal(p.httpStatusCode,200);assert.equal(p.json.counts.ready,n);
  const save=await fillApply(f,pairs,p.json);assert.equal(save.httpStatusCode,200);assert.equal(save.json.written,n);
  const result=f.read('crm_data.json');assert.deepEqual(result,JSON.parse(f.php.readFileAsText('/crm-paraveda-data/crm_data.json')));
  assert.ok(result[orders].d.every((o,i)=>o.tracking===(i<n?'00-'+i:'')&&o.livraison==='Retour'));assert.deepEqual(f.attempts(),[]);
  assert.equal((await fillPreview(f,pairs)).json.counts.already,n);
});

test('tracking backfill: use a newer differing mirror; preserve its tracking, review receipt and settings, without reopening the send path',async t=>{
  const f=await fixture(t,db=>{db[orders].d=[newRow(66,'Meryam'),newRow(67,'Meryam')];},{restricted:false});
  await f.operate('enable');const mock=f.read('.demo-routing.json');mock.reply=[409,{}];f.put('.demo-routing.json',mock);
  await f.run(f.post([f.change(f.row(66),{statut:'Confirmé'})],{}));assert.equal(f.attempts().length,1);assert.equal(f.row(66)._pvRoute.state,'review');
  const path='/demo/.pv-digylog-num-'+createHash('sha256').update('66').digest('hex')+'.php',rec=f.php.readFileAsText(path);
  const raw=f.read('crm_data.json'), changed=structuredClone(raw);changed[orders].d.find(o=>o.id===66)._pvRoute.store='different-store';changed[orders].t+=1;
  f.put('crm_data.json',changed);assert.equal((await fillPreview(f,[['66','FROM-EXPORT']])).json.counts['receipt-check'],1);f.put('crm_data.json',raw);
  const mirror=structuredClone(raw);mirror[orders].t+=1;mirror[orders].d.find(o=>o.id===67).tracking='ON-MIRROR';
  f.php.mkdir('/crm-paraveda-data');f.php.writeFile('/crm-paraveda-data/crm_data.json',JSON.stringify(mirror));
  const list=[['66','FROM-EXPORT'],['67','DIFFERENT']],view=(await fillPreview(f,list)).json;assert.equal(view.counts.ready,1);assert.equal(view.counts['existing-conflict'],1);
  assert.equal((await fillApply(f,list,view)).json.written,1);assert.equal(f.row(67).tracking,'ON-MIRROR');assert.deepEqual(f.row(66)._pvRoute,raw[orders].d.find(o=>o.id===66)._pvRoute);
  assert.equal((await f.work()).json.worked,false);assert.equal(f.attempts().length,1);assert.equal(f.php.readFileAsText(path),rec);assert.notEqual(await f.epoch(),'off');
});

test('dedicated historical Tracking page endpoint cannot run price migrations, ordinary dispatch, recovery or a carrier worker even on first visit',async t=>{
  const f=await fixture(t);for(const stamp of ['.city-price-cut-20261028.done','.commission-cut-20261028.done'])f.php.unlink('/demo/'+stamp);
  const data=f.php.readFileAsText('/demo/crm_data.json');assert.equal((await fillPreview(f,[])).httpStatusCode,200);
  for(const body of [{action:'digylog_route_work'},{action:'digylog_route_settings',op:'enable',ownerCode:fillOwner},{key:orders,d:[]}])assert.equal((await f.run(body,H,fillUrl)).httpStatusCode,422);
  assert.equal((await f.run(null,H,fillUrl)).httpStatusCode,405);assert.equal(f.php.readFileAsText('/demo/crm_data.json'),data);assert.deepEqual(f.attempts(),[]);assert.equal(f.php.fileExists('/demo/.city-price-cut-20261028.done'),false);
});

const phonePreview=(f,phones,more={})=>fillCall(f,'phone-preview',{phones,...more});
const phoneApply=(f,phones,v,more={})=>fillCall(f,'phone-apply',{phones,proof:v.proof,until:v.until,confirmed:true,...more});
const fakeTel=i=>'06'+String(i).padStart(8,'0');

test('phone sync: global one-to-one join, half-pairs, drafts/tombstones, occupied codes and duplicate customers. No source references or carrier activity',async t=>{
  const agent='Meryam',shop='Fixture Store',extras={1:{livraison:'Retour',dlSent:1,tracking:' — ',_f:{prix:17}},2:{tracking:'KEPT'},
    4:{telephone:fakeTel(3)},10:{_del:1,tracking:'OLD-CODE'},12:{_d:1,telephone:fakeTel(11)},13:{telephone:'short'},
    14:{trackingAlt:'OTHER'},15:{boutique:shop},16:{_pvRoute:{state:'queued'}},18:{telephone:'+212 (0) 7.00.00.00.18'},
    19:{telephone:fakeTel(19)+' / '+fakeTel(20)},21:{id:9099},22:{id:9099},23:{telephone:'００２１２７００００００２３'},
    24:{telephone:'+33 6 00 00 00 24'},30:{telephone:'٠٦٠٠٠٠٠٠٣٠'}};
  const f=await fixture(t,db=>{db.custom_sheets_v1.d={Example:{headers:['A'],rows:[['unchanged']]}};db[orders].d=Array.from({length:31},(_,j)=>{let i=j+1;return newRow(9000+i,agent,{telephone:fakeTel(i),dateCreation:'2025-01-01',boutique:shop,...extras[i]})});});
  const pair=(i,c,s='')=>[fakeTel(i),c,s], phones=[['+212 6 00 00 00 01','0000-a',shop],['00212600000001','0000-a',shop],pair(2,'DIFF'),pair(3,'MANY-CRM'),
    pair(5,'MANY-1'),pair(5,'MANY-2'),pair(6,'SAME'),pair(7,'same'),pair(8,'HELD'),['','HELD',''],pair(9,'OLD-code'),
    pair(11,'DRAFT-SHARED'),pair(14,'WRONG-ALIAS'),pair(15,'WRONG-SHOP','Other'),pair(16,'QUEUED'),pair(17,'INCOMPLETE'),pair(17,''),
    ['700000018','M-18',''],pair(20,'MULTI-CRM'),pair(21,'DUP-ID-A'),pair(22,'DUP-ID-B'),['+212700000023','M-23',''],['0033600000024','FR-24',''],
    pair(25,'KEPT'),pair(26,'G-26'),[fakeTel(26)+' / '+fakeTel(27),'UNKNOWN-OWNER',''],[fakeTel(28),'UNKNOWN-OWNER',''],pair(29,'212600000029'),
    ['212600000030','M-30',''],pair(100,'OUTSIDE')].reverse();
  const before=f.read('crm_data.json'),v=(await phonePreview(f,phones)).json;
  assert.equal(v.phoneVersion,1,v.err);assert.equal(v.file.rows,phones.length);assert.equal(v.file.outside,1);assert.equal(v.file.incomplete,3);
  assert.deepEqual(v.items.map(r=>r[2]),['ready','existing-different','crm-many','crm-many','file-many','shared-code','shared-code','shared-code','conflict','crm-many','bad-phone','legacy-conflict','store-check','in-flight','file-incomplete','ready','bad-phone','crm-many','row-check','row-check','ready','ready','conflict','file-incomplete','file-incomplete','shared-code','not-tracking','ready','absent']);
  assert.match(v.items.find(r=>r[2]==='file-many')[1],/MANY-1/);assert.match(v.items.find(r=>r[2]==='file-many')[1],/MANY-2/);
  assert.doesNotMatch(JSON.stringify(v),/0600000001|Fixture Store|preview-owner|Meryam|2025-01-01/);assert.deepEqual(f.read('crm_data.json'),before);
  assert.deepEqual((await phoneApply(f,phones,v)).json,{ok:true,written:5});
  const after=f.read('crm_data.json'),expected=new Map([[1,'0000-a'],[18,'M-18'],[23,'M-23'],[24,'FR-24'],[30,'M-30']]);
  for(const [j,o] of before[orders].d.entries()){
    const actual=after[orders].d[j],code=expected.get(j+1);if(!code){assert.deepEqual(actual,o);continue;}
    const now=actual._f.tracking;assert.ok(now>o._u);assert.deepEqual(actual,{...o,tracking:code,_u:now,_f:{...o._f,tracking:now}});
  }
  assert.ok(after[orders].t>before[orders].t);assert.deepEqual({...after,[orders]:before[orders]},before);
  assert.equal((await phoneApply(f,phones,v)).json.err,'stale-fill');assert.equal((await phonePreview(f,phones)).json.counts.ready,undefined);assert.deepEqual(f.attempts(),[]);
});

test('phone sync: reject wrong owner/admin, unsafe inputs, old/altered proofs; fresh under locks, outside-cohort receipt cannot create a fill',async t=>{
  const f=await fixture(t,db=>{db[orders].d=[newRow(441,'Meryam',{telephone:fakeTel(1),statut:'Confirmé',originLead:'Leader'}),newRow(442,'Meryam',{telephone:fakeTel(2),livraison:'Retour'}),newRow(443,'Meryam',{telephone:fakeTel(3)})];},{restricted:false});
  await f.operate('enable');assert.equal(f.attempts().length,1);const base=f.read('crm_data.json');base[orders].d[0].tracking='';f.put('crm_data.json',base);
  const ledger=()=>['.pv-digylog-config.php','.pv-digylog-num-'+createHash('sha256').update('441').digest('hex')+'.php','.demo-attempts.json','.demo-carrier.json'].map(n=>f.php.readFileAsText('/demo/'+n));
  const before=ledger(),phones=[[fakeTel(2),'EXPORT-B','']];
  for(const n of ['.city-price-cut-20261028.done','.commission-cut-20261028.done'])f.php.unlink('/demo/'+n);
  assert.equal((await phonePreview(f,phones,{ownerCode:'wrong'})).httpStatusCode,403);assert.equal((await phonePreview(f,phones,{adminId:9010})).httpStatusCode,403);
  assert.equal((await f.run({action:'digylog_route_settings',op:'phone-preview',phones,ownerCode:fillOwner,adminId:9001},{...H,'Sec-Fetch-Site':'cross-site'},fillUrl)).httpStatusCode,403);
  for(const invalid of [[],[['bad words','OK-1','']],[[fakeTel(2),'123E8','']],[[fakeTel(2),'malformed code','']],[[fakeTel(2),'OK-1',4]],[[fakeTel(2),'OK-1',{},'']]])assert.equal((await phonePreview(f,invalid)).httpStatusCode,422);
  assert.equal((await phonePreview(f,phones,{pairs:[]})).httpStatusCode,422);
  const view=(await phonePreview(f,phones)).json;assert.deepEqual(view.counts,{absent:2,ready:1});
  assert.equal((await phoneApply(f,phones,view,{confirmed:false})).httpStatusCode,422);assert.equal((await phoneApply(f,phones,view,{until:1})).httpStatusCode,409);
  assert.equal((await phoneApply(f,[[fakeTel(2),'OTHER','']],view)).json.err,'stale-fill');assert.equal((await fillApply(f,[['442','EXPORT-B']],view)).json.err,'stale-fill');
  let db=structuredClone(base);db[orders].d[1]._f={tracking:Date.now()};f.put('crm_data.json',db);assert.equal((await phoneApply(f,phones,view)).json.err,'stale-fill');f.put('crm_data.json',base);
  assert.equal((await phonePreview(f,[[fakeTel(2),'DEMO-NEW-441','']])).json.counts.conflict,1,'receipt on another row reserves the code');
  assert.equal((await phonePreview(f,[[fakeTel(1),'OTHER','']])).json.counts.conflict,1,'an export cannot override a different receipt');
  f.php.mkdir('/crm-paraveda-data');db=structuredClone(base);db[orders].t+=2000;db[orders].d[2].telephone=fakeTel(2);f.php.writeFile('/crm-paraveda-data/crm_data.json',JSON.stringify(db));
  assert.equal((await phoneApply(f,phones,view)).json.err,'stale-fill');assert.equal((await phonePreview(f,phones)).json.counts['crm-many'],2);assert.deepEqual(f.read('crm_data.json'),base);
  db[orders].d[2].telephone=fakeTel(3);db[orders].d[1].remarques='Changed on mirror';db[orders].d[1]._u+=500;f.php.writeFile('/crm-paraveda-data/crm_data.json',JSON.stringify(db));
  const p=(await phonePreview(f,phones)).json;assert.equal((await phoneApply(f,phones,p)).json.written,1);assert.equal(f.row(442).remarques,'Changed on mirror');assert.equal(f.row(442).tracking,'EXPORT-B');assert.equal(f.row(441).tracking,'');
  assert.deepEqual(ledger(),before);assert.equal(f.php.fileExists('/demo/.city-price-cut-20261028.done'),false);
});

test('phone sync: 4,452 export rows against 2,233 published + 900 tombstones, differing primary/mirror under 64 MiB',async t=>{
  const f=await fixture(t,()=>{},{restricted:false}),db=f.read('crm_data.json'),base=1796000000000000,n=2233,old=Date.now()-500000;
  db[orders].d=Array.from({length:n+900},(_,i)=>{const r=newRow(base+i,'Meryam',{telephone:fakeTel(i),_u:old,nom:'Synthetic '+i,livraison:'Retour',dateExp:'2025-01-01',statut:'Confirmé',remarques:'note de test '.repeat(5),waitingExitedAgent:'Meryam',waitingExitedClient:'Synthetic '+i,waitingExitedProduct:'Article',waitingExitedStatus:'Confirmé',waitingExitedQty:1,waitingExitedAt:old,waitingExitedDate:'2025-01-01',waitingExitedBy:'fixture',commission:20,upsell:0,carosellFlag:'',carousell:'',link:'',motif:'',dateLiv:'',fees:''});r._f=Object.fromEntries(Object.keys(r).filter(k=>!k.startsWith('_')).map(k=>[k,old]));if(i>=n)r._del=1;return r;});
  db[orders].t=old;f.put('crm_data.json',db);f.php.mkdir('/crm-paraveda-data');f.php.writeFile('/crm-paraveda-data/crm_data.json',' '+JSON.stringify(db));await setPhpIniEntries(f.php,{memory_limit:'64M'});
  const phones=Array.from({length:4452},(_,i)=>['+212'+fakeTel(i).slice(1),'CODE-'+i,'']).reverse();
  const result=await phonePreview(f,phones);assert.equal(result.httpStatusCode,200);const p=result.json;assert.deepEqual(p.counts,{ready:n});assert.equal(p.file.outside,4452-n-900);
  const save=await phoneApply(f,phones,p);assert.equal(save.httpStatusCode,200);assert.equal(save.json.written,n);
  const stored=f.read('crm_data.json');assert.deepEqual(stored,JSON.parse(f.php.readFileAsText('/crm-paraveda-data/crm_data.json')));assert.ok(stored[orders].d.every((o,i)=>o.tracking===(i<n?'CODE-'+i:'')));
  assert.equal((await phonePreview(f,phones)).json.counts.existing,n);assert.deepEqual(f.attempts(),[]);
});
