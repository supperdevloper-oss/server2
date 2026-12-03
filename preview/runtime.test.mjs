import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo} from './runtime.mjs';

test('real PHP API: demo-only assets, 36 orders, conditional reads, and a persisted delta in an isolated store',async t=>{
  const {php,files}=await createDemo();t.after(()=>php.exit());
  const run=opts=>php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php',method:'GET',...opts});
  assert.equal((await run({})).httpStatusCode,403);
  assert.ok(![...files.keys()].some(name=>/\.php$|\.zip$|crm_data|audit|backups|keys\.json/.test(name)));
  const headers={'X-Sync-Token':'paraveda-preview-only'};
  const initial=await run({headers}), rows=initial.json.paraveda_orders_v5.d;
  assert.equal(initial.httpStatusCode,200);assert.equal(rows.length,36);
  assert.equal(rows.filter(o=>o.agent==='Atelier Démo A').length,28);
  assert.equal((await run({headers:{...headers,'If-None-Match':initial.headers.etag[0]}})).httpStatusCode,304);
  const now=Date.now()+1, row={...rows[0],nom:'Demo edit',_u:now,_f:{nom:now}};
  const result=await run({method:'POST',headers:{...headers,'Content-Type':'application/json'},
    body:Buffer.from(JSON.stringify({key:'paraveda_orders_v5',t:now,ct:now,rs:0,delta:1,d:[row]}))});
  assert.equal(result.httpStatusCode,200);assert.ok(result.json.ok);
  const updated=(await run({headers})).json.paraveda_orders_v5.d;
  assert.equal(updated.length,36);assert.equal(updated.find(x=>x.id===row.id).nom,'Demo edit');
});

test('Digylog exact-order reads: carrier history, partial failures, and no mutations or personal details',async t=>{
  const {php}=await createDemo();t.after(()=>php.exit());
  const headers={'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only'};
  const run=(body,h=headers,relativeUri='/api.php')=>php.run({scriptPath:'/demo/api.php',relativeUri,method:'POST',headers:h,body:Buffer.from(JSON.stringify(body))});
  const body={action:'digylog_order_status',orderId:1001,tracking:'demo-1001'};
  const read=name=>php.readFileAsText('/demo/'+name), write=(name,val)=>php.writeFile('/demo/'+name,JSON.stringify(val));
  const snapshot=read('crm_data.json'), cfg=read('digylog_cfg.json'), fixture='.demo-carrier.json';
  const routes=JSON.parse(read(fixture)), infos='/order/DEMO-1001/infos', hist='/historics?trackings=DEMO-1001';
  assert.equal((await run(body,{'Content-Type':'application/json'})).httpStatusCode,403);
  assert.equal((await run(body,{'Content-Type':'application/json'},'/api.php?token=paraveda-preview-only')).httpStatusCode,403);
  assert.equal((await run({...body,orderId:1002})).json.err,'tracking-not-in-crm');
  assert.equal((await run({...body,tracking:'../wrong'})).httpStatusCode,400);
  assert.equal((await run({action:'digylog_send_auto'})).json.skipped,'digylog-disconnected');
  assert.equal((await run({action:'digylog_admin',op:'save'})).json.skipped,'digylog-disconnected');
  routes[infos][1].phone='CUSTOMER-PRIVATE';routes[hist][1]['DEMO-1001'].push({type:'Changement adresse','new value':'CUSTOMER-PRIVATE',date:'2099-01-01'});
  write(fixture,routes);
  const success=await run(body);assert.equal(success.httpStatusCode,200);assert.equal(success.json.order.status,'Livrée');
  assert.deepEqual(success.json.order.history.map(e=>e.status),['Livrée','En transit','Reçu']);assert.equal(success.json.order.location,'Hub Casablanca');
  assert.ok(!/CUSTOMER-PRIVATE|fixture-not-a-real-key/.test(success.text));
  routes[hist]=[429,null];write(fixture,routes);const partial=(await run(body)).json.order;
  assert.equal(partial.historyIssue,'carrier-busy');assert.equal(partial.status,'Livrée');assert.deepEqual(partial.history,[]);
  routes[infos]=[200,{data:{status:'Retournée',traking:'SOME-OTHER-ID'}}];write(fixture,routes);assert.equal((await run(body)).json.err,'wrong-parcel');
  routes[infos]=[200,{data:{hub_id:1}}];routes[hist]=[200,{data:{'DEMO-1001':[
    {type:'Changement Status','new value':'Retournée',date:'2026-11-28',location:'Hub A'},
    {type:'Changement Status','new value':'En transit',date:'2026-11-25',location:'Hub B'}],OTHER:[{type:'Status',newValue:'Livrée'}]}}];write(fixture,routes);
  const fallback=(await run(body)).json.order;assert.equal(fallback.source,'historics');assert.equal(fallback.status,'Retournée');assert.equal(fallback.updatedAt,'2026-11-28');
  routes[hist]=[200,{OTHER:[{type:'Status',newValue:'Livrée'}]}];write(fixture,routes);assert.equal((await run(body)).json.err,'carrier-response');
  for (const [http,reason] of [[401,'carrier-auth'],[403,'carrier-auth'],[404,'carrier-not-found'],[429,'carrier-busy'],[503,'carrier-unavailable'],[0,'host-no-curl']]) {
    routes[infos]=routes[hist]=[http,{},http===0?'no-curl':''];write(fixture,routes);assert.equal((await run(body)).json.err,reason);
  }
  assert.equal(read('crm_data.json'),snapshot);assert.equal(read('digylog_cfg.json'),cfg);
  write('digylog_cfg.json',{stores:{}});assert.equal((await run(body)).json.err,'no-digylog-token');
  const data=JSON.parse(snapshot), rows=data.paraveda_orders_v5.d, one=rows.find(o=>o.id===body.orderId);
  for(const flag of ['_d','_del']) { one[flag]=1;write('crm_data.json',data);assert.equal((await run(body)).json.err,'tracking-not-in-crm');delete one[flag]; }
  rows.push({...one,id:9999});write('crm_data.json',data);assert.equal((await run(body)).json.err,'ambiguous-tracking');
});

test('shared Suivie preview starts paused with 25 actual eligible parcels, including seven missing histories; each eligible Tracking gets its exact timeline and card; no real account or extra sender attempts', async t=>{
  const {php}=await createDemo({showcase:true});t.after(()=>php.exit());
  const read=n=>php.readFileAsText('/demo/'+n),attempts=read('.demo-attempts.json');
  const op=async(name,x={})=>(await php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php?suivie=1',method:'POST',headers:{'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only','Sec-Fetch-Site':'same-origin'},body:Buffer.from(JSON.stringify({action:'digylog_suivie',op:name,adminId:9001,...x}))})).json;
  let p=await op('view');assert.equal(p.enabled,false);assert.deepEqual(p.coverage,{published:36,eligible:25,without:11,review:0});
  await op('enable',{revision:p.revision,scope:'all-tracked-final-v1',ownerCode:'preview-owner-code-only'});
  assert.ok(Object.values(JSON.parse(read('.demo-carrier.json'))).some(([,payload])=>payload.status==='Livrée *'));
  for(let i=0;i<5;i++)p=await op('step');
  assert.equal(p.counts.checked,25);assert.ok(p.completed);assert.ok(p.counts.delivered && p.counts.returned && p.counts.other);assert.deepEqual(JSON.parse(read('.demo-suivie-calls.json')),{history:28,info:25}); // 1 probe + 25 exact histories + 2 group-only backstops
  assert.equal(p.cronToday.checked,0,'page steps are not CLI runs');assert.equal(read('.demo-attempts.json'),attempts);
});
