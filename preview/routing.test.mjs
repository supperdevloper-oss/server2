import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createDemo} from './runtime.mjs';

const expected={Nadia:'Inove-shop-ND',Somia:'Inove-shop-SM',Hafida:'agent-10',Hajar:'Slim-Bio-HJ',Meryam:'Slim-Bio-MR'};
const orders='paraveda_orders_v5', users='paraveda_users_v1';
const H={'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only','Sec-Fetch-Site':'same-origin'};
async function fixture(t,seed=()=>{}) {
  const {php}=await createDemo();t.after(()=>php.exit());
  const read=n=>JSON.parse(php.readFileAsText('/demo/'+n)), put=(n,v)=>php.writeFile('/demo/'+n,JSON.stringify(v));
  const db=read('crm_data.json');seed(db,read,put);put('crm_data.json',db);
  const run=(body,headers=H,uri='/api.php')=>php.run({scriptPath:'/demo/api.php',relativeUri:uri,headers,
    method:body?'POST':'GET',...(body?{body:Buffer.from(JSON.stringify(body))}:{})});
  const admin=(op,ex={})=>run({action:'digylog_route_settings',op,adminId:9001,...ex});
  const page=async()=>(await admin('get')).json;
  const operate=async(op,extra={})=>{const p=await page();return (await admin(op,{revision:p.revision,stores:{},network:1,ownerCode:'preview-owner-code-only',...extra})).json};
  const row=id=>read('crm_data.json')[orders].d.find(o=>o.id===id);
  const epoch=async()=>(await run()).headers['x-pv-digylog'][0];
  const post=(rows,events,extra={})=>({key:orders,t:Date.now(),ct:Date.now(),rs:0,delta:1,d:rows,digylogConfirm:events,...extra});
  const event=(o,actor,epoch)=>({actor,epoch,agent:o.agent});
  const change=(o,delta)=>{const now=Date.now();return {...o,...delta,_u:now,_f:{...o._f,...Object.fromEntries(Object.keys(delta).map(k=>[k,now]))}}};
  const work=()=>run({action:'digylog_route_work'});
  const attempts=()=>php.fileExists('/demo/.demo-attempts.json')?read('.demo-attempts.json'):[];
  return {php,run,page,operate,admin,read,put,row,epoch,post,event,change,work,attempts};
}
function newRow(id,agent,more={}) {return {id,idCmd:'1',_u:Date.now()-10000,agent,statut:'Appel-1',nom:'Fixture',telephone:'0600000000',adresse:'Demo',ville:'Rabat',qte:1,prix:95,produit:'Démo',tracking:'',livraison:'',...more}}

test('owner settings: exact five, current accounts even without orders, no ghost/default, no secret echo or legacy writes',async t=>{
  const f=await fixture(t,(db,read,put)=>{
    db[users].d.push({id:9050,username:'new-login',role:'user',agent:'New Desk'}, {id:9051,role:'user',agent:'Deleted Desk',_del:1});
    db[users].d=db[users].d.filter(u=>u.agent!=='Somia'); // still show the requested preset, not a forged account
    db.paraveda_agent_names_v1.d.push(' NADIA ','Removed Desk');db.paraveda_agent_deleted_v1={t:Date.now(),d:['removed desk']};
    const cfg=read('digylog_cfg.json');Object.assign(cfg,{autoSend:1,enabled:1,sentType:1,defaultStore:'NEVER USE',sellerToken:'PRIVATE-SESSION'});cfg.stores.Nadia='wrong-old-name';put('digylog_cfg.json',cfg);
  });
  const raw=f.read('crm_data.json'),legacy=f.read('digylog_cfg.json');const p=await f.page();assert.equal(p.enabled,false);assert.equal(await f.epoch(),'off');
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
  const g=await f.run();await f.operate('pause');const notModified=await f.run(null,{...H,'If-None-Match':g.headers.etag[0]});
  assert.equal(notModified.httpStatusCode,304);assert.equal(notModified.headers['x-pv-digylog'][0],'off');
});

test('five interactive confirmations including a confirmed draft publish and new live order: exact store, single POST, matched Tracking, no BL or replay',async t=>{
  const f=await fixture(t,db=>Object.keys(expected).slice(0,4).forEach((n,i)=>db[orders].d.push(newRow(7000+i,n,i===1?{statut:'Confirmé',_d:1}:i===2?{telephone:'00212 600 000 000'}:{}))));
  await f.operate('enable');const epoch=await f.epoch();
  const confirmed=Object.keys(expected).map((agent,i)=>f.change(f.row(7000+i)||newRow(7000+i,agent),{statut:'Confirmé',_d:0}));
  const events=Object.fromEntries(confirmed.map((o,i)=>[o.id,f.event(o,9010+i,epoch)]));
  const delta=f.post(confirmed,events);assert.equal((await f.run(delta)).json.ok,true);
  assert.equal(f.attempts().length,1,'first confirmation handled after commit, without any other browser request');
  // Same delta/outbox delivered twice, plus other browsers helping with the queue.
  assert.equal((await f.run(delta)).json.ok,true);
  for(let i=0;i<7;i++)await f.work();assert.equal(f.attempts().length,5);
  for(const [i,[agent,store]] of Object.entries(expected).entries()){
    const id=7000+i, o=f.row(id), a=f.attempts().find(a=>a.num===String(id));
    assert.deepEqual(a,{num:String(id),store,network:1,status:0,checkDuplicate:1,method:'POST',path:'/orders',mode:1,rowStore:store,validFields:true});
    assert.equal(o.agent,agent);assert.equal(o.tracking,'DEMO-NEW-'+id);assert.equal(o.livraison,'');assert.equal(o.dlSent,1);assert.equal(o._pvRoute.state,'created');
  }
  // An old phone cannot remove or inject server outbox state, including by full save.
  const old=f.change(f.row(7000),{remarques:'legitimate edit',_pvRoute:{state:'queued',epoch}});await f.run(f.post([old],{}, {delta:0}));
  assert.equal(f.row(7000)._pvRoute.state,'created');assert.equal(f.row(7000).remarques,'legitimate edit');await f.work();assert.equal(f.attempts().length,5);
  const status=await f.run({action:'digylog_order_status',orderId:7000,tracking:'DEMO-NEW-7000'});assert.equal(status.json.order.status,'Non envoyée');
});

test('activation is not a backlog scan; stale epochs, ordinary sync/import, losing edits, wrong actors, tracked or invalid rows cannot create parcels',async t=>{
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
  const imported=newRow(8200,'Hajar',{statut:'Confirmé',_pvRoute:{epoch,state:'queued'}});await f.run(f.post([imported],null));assert.equal(f.row(8200)._pvRoute,undefined);
  assert.equal((await f.work()).json.worked,false);assert.deepEqual(f.attempts(),[]);assert.equal((await f.page()).recent.length,2);
});

test('carrier uncertainty, explicit rejection and duplicate/crash recovery never repost or assign a tracking by position',async t=>{
  const f=await fixture(t,db=>{for(let id=8500;id<8507;id++)db[orders].d.push(newRow(id,'Hajar'))});
  await f.operate('enable');const epoch=await f.epoch(), cfg=f.read('.demo-routing.json');
  const replies=[[0,null,'timeout'],[409,{error:'duplicate'}],[201,[{num:'OTHER',tracking:'DO-NOT-USE'}]],[200,{success:true}],
    [201,[{num:'8504',tracking:'WRONG',success:false}]],[200,[{num:'8505',tracking:'DEMO-1001'}]],[401,{}]];
  for(const [i,reply] of replies.entries()){
    const id=8500+i;f.put('.demo-routing.json',{...cfg,reply});
    const o=f.change(f.row(id),{statut:'Confirmé'});const delta=f.post([o],{[id]:f.event(o,9013,epoch)});
    await f.run(delta);assert.equal(f.row(id).tracking,'');assert.equal(f.row(id)._pvRoute.state,'review');await f.run(delta);await f.work();
  }
  assert.equal(f.attempts().length,7);assert.equal(f.row(8505)._pvRoute.reason,'tracking-conflict');
  // Simulate death between the durable receipt and local CRM finalization. A
  // committed queued job with that receipt must reconcile without another POST.
  const db=f.read('crm_data.json'),o=db[orders].d.find(o=>o.id===8500);o._pvRoute.state='queued';db[orders].t+=10000;
  f.put('crm_data.json',db);assert.equal((await f.work()).json.worked,true);assert.equal(f.row(8500)._pvRoute.state,'review');assert.equal(f.attempts().length,7);
});

test('host key entered privately, opt-out discards old queued work, and only a fresh confirmation after reactivation can run',async t=>{
  const f=await fixture(t,(db,read,put)=>{
    const cfg=read('digylog_cfg.json');delete cfg.token;cfg.sellerToken='not-an-api-key';put('digylog_cfg.json',cfg);
    for(const id of [9300,9301,9302])db[orders].d.push(newRow(id,'Somia'));
  });
  assert.equal((await f.page()).hasToken,false);assert.equal((await f.operate('enable')).err,'no-digylog-token');
  const legacy=f.read('digylog_cfg.json');assert.equal((await f.operate('enable',{apiToken:'fixture-not-a-real-key'})).enabled,true);
  const epoch=await f.epoch();const all=[9300,9301,9302].map(id=>f.change(f.row(id),{statut:'Confirmé'}));
  await f.run(f.post(all,Object.fromEntries(all.map(o=>[o.id,f.event(o,9011,epoch)]))));assert.equal(f.attempts().length,1);
  await f.operate('pause');await f.operate('enable');assert.notEqual(await f.epoch(),epoch);
  assert.equal((await f.work()).json.worked,false);assert.deepEqual((await f.page()).recent.map(x=>x.state).sort(),['created','paused','paused']);
  const pending=all.find(o=>f.row(o.id)._pvRoute.state==='queued');await f.run(f.post([f.change(f.row(pending.id),{statut:'Appel-1'})],{}));
  const changed=f.change(f.row(pending.id),{statut:'Confirmé'});await f.run(f.post([changed],{[changed.id]:f.event(changed,9011,await f.epoch())}));
  assert.equal(f.attempts().length,2);assert.equal(f.row(changed.id).tracking,'DEMO-NEW-'+changed.id);assert.deepEqual(f.read('digylog_cfg.json'),legacy);
  const status=await f.run({action:'digylog_order_status',orderId:changed.id,tracking:'DEMO-NEW-'+changed.id});assert.equal(status.json.order.status,'Non envoyée');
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
