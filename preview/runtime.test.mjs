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
