// Real browser + actual PHP request handler/merge + local carrier double. No
// production endpoint, data dump, dashboard session, or real credentials.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {readFileSync}=require('node:fs');
const {chromium,devices}=require('playwright-core');
const path=require('node:path');
const origin='https://crm.example.test', orderKey='paraveda_orders_v5';

test('restricted-host setup, phone confirms then fills address: one add-only parcel, returned Tracking and admin receipt',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs');
  const {php,files}=await createDemo();const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(async()=>{await browser.close();php.exit()});
  // Use the unmodified production settings form (preview-only secret autofill is NOT tested instead).
  files.set('/app/digylog-admin.html',Buffer.from(readFileSync(path.join(__dirname,'../digylog-routing/admin.html'),'utf8').replace('__PV_SYNC__','paraveda-preview-only')));
  const seed=JSON.parse(php.readFileAsText('/demo/crm_data.json'));
  seed.paraveda_users_v1.d[1].agent='Hajar';seed.paraveda_agent_names_v1.d.push('Hajar');
  const target=seed[orderKey].d.find(o=>o.id===1035);target.agent='Hajar';target.nom='Order route UI';
  seed[orderKey].d.push({...target,id:6001,nom:'Order draft UI',_d:1,waitingExitedDate:''});
  target.adresse=''; // Confirmé first, final shipping field saved later without retoggling status.
  php.writeFile('/demo/crm_data.json',JSON.stringify(seed));
  const posts=[],errors=[],outside=[];
  async function open(role,mobile=false){
    const ctx=await browser.newContext({...mobile?devices['Pixel 5']:{viewport:{width:1350,height:900}},serviceWorkers:'block',reducedMotion:'reduce'});
    const p=await ctx.newPage();p.setDefaultTimeout(10000);p.on('pageerror',err=>errors.push(err.message));
    await p.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());if(url.origin!==origin){outside.push(url.origin);return route.abort()}
      if(url.pathname==='/app/api.php'){
        const h=req.headers(),headers={};for(const k of ['content-type','x-sync-token','if-none-match','sec-fetch-site'])if(h[k])headers[k]=h[k];
        if(req.method()==='POST')posts.push(req.postDataJSON());
        const r=await php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php'+url.search,method:req.method(),headers,...(req.postData()?{body:Buffer.from(req.postData())}:{})});
        const sh={};for(const k of ['content-type','etag','x-crm-time','x-crm-date','x-pv-digylog'])if(r.headers[k]?.[0])sh[k]=r.headers[k][0];
        return route.fulfill({status:r.httpStatusCode,headers:sh,body:Buffer.from(r.bytes)});
      }
      const data=files.get(url.pathname);if(!data)return route.fulfill({status:404,body:''});
      return route.fulfill({contentType:/\.js$/.test(url.pathname)?'text/javascript':/\.css$/.test(url.pathname)?'text/css':'text/html; charset=utf-8',body:data});
    });
    await p.goto(origin+'/app/?demo='+role);return p;
  }
  const admin=await open('admin');await admin.getByRole('link',{name:'Digylog',exact:true}).click();
  for(const [name,store] of Object.entries({Nadia:'Inove-shop-ND',Somia:'Inove-shop-SM',Hafida:'agent-10',Hajar:'Slim-Bio-HJ',Meryam:'Slim-Bio-MR'})){
    await admin.getByRole('textbox',{name:'Boutique · '+name,exact:true}).waitFor();assert.equal(await admin.getByRole('textbox',{name:'Boutique · '+name,exact:true}).inputValue(),store);
  }
  await admin.getByText('التلقائي موقوف',{exact:true}).waitFor();assert.equal(await admin.locator('#jeton').inputValue(),'');
  await admin.locator('#owner').fill('wrong');await admin.locator('#enable').click();await admin.getByText(/كود التفعيل غير صحيح/).waitFor();
  await admin.locator('#owner').fill('preview-owner-code-only');await admin.locator('#test').click();await admin.getByText(/الفحص ناجح/).waitFor();
  assert.ok(!php.fileExists('/demo/.demo-attempts.json'));await admin.locator('#enable').click();await admin.getByText('التلقائي خدام',{exact:true}).waitFor();
  assert.ok(!php.fileExists('/demo/.demo-attempts.json'));assert.equal(await admin.locator('#owner').inputValue(),'');
  const phone=await open('agent',true);await phone.getByPlaceholder('Nom & Prénom').first().waitFor();
  assert.equal(await phone.getByRole('link',{name:'Digylog',exact:true}).count(),0);
  const search=phone.getByPlaceholder('Rechercher...',{exact:true});await search.fill('Order route UI');
  const select=phone.locator('select:visible').filter({has:phone.locator('option[value="Confirmé"]')}).first();await select.waitFor();assert.equal(await select.inputValue(),'Appel-1');
  const ack=phone.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().key===orderKey&&r.request().postDataJSON().digylogConfirm);
  await select.selectOption('Confirmé');await select.dispatchEvent('change');assert.equal((await ack).status(),200);
  assert.ok(!php.fileExists('/demo/.demo-attempts.json'));await admin.locator('#refresh').click();await admin.locator('#recent').getByText(/فانتظار تكملة الطلبية.*العنوان/).waitFor();
  const saved=(input,adresse)=>phone.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().digylogConfirm?.[1035]?.input===input&&r.request().postDataJSON().d.some(o=>o.id===1035&&o.adresse===adresse));
  const address=phone.getByLabel(/Adresse/), full='Synthetic complete address';
  // A pause in the middle of typing must save to CRM without creating a parcel for a partial address.
  let typed=saved('typing','S');await address.fill('S');assert.equal((await typed).status(),200);
  assert.ok(!php.fileExists('/demo/.demo-attempts.json'));assert.equal(JSON.parse(php.readFileAsText('/demo/crm_data.json'))[orderKey].d.find(o=>o.id===1035).adresse,'S');
  typed=saved('typing',full);await address.fill(full);assert.equal((await typed).status(),200);assert.ok(!php.fileExists('/demo/.demo-attempts.json'));
  const ready=saved('done',full);await address.press('Tab');assert.equal((await ready).status(),200);
  const payload=posts.find(p=>p.digylogConfirm?.[1035]?.input==='done'&&p.d.some(o=>o.id===1035&&o.adresse===full));assert.deepEqual(Object.keys(payload.digylogConfirm),['1035']);assert.equal(payload.digylogConfirm[1035].agent,'Hajar');
  assert.equal(payload.digylogConfirm[1035].actor,9002);assert.equal(payload.delta,1);assert.equal(payload.d.find(o=>o.id===1035).tracking,'');
  // Lost ACK / repeat from the durable outbox: the same confirmation still has only one remote attempt.
  const replay=await php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php',method:'POST',headers:{'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only'},body:Buffer.from(JSON.stringify(payload))});assert.equal(replay.json.ok,true);
  const attempts=JSON.parse(php.readFileAsText('/demo/.demo-attempts.json'));assert.equal(attempts.length,1);assert.equal(attempts[0].store,'Slim-Bio-HJ');assert.equal(attempts[0].status,0);
  // A Confirmé draft stays private until the agent explicitly publishes it for the admin.
  await search.fill('Order draft UI');
  const draftAck=phone.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().d?.some?.(o=>o.id===6001&&o._d&&o.statut==='Confirmé'));
  await select.selectOption('Confirmé');assert.equal((await draftAck).status(),200);assert.equal(JSON.parse(php.readFileAsText('/demo/.demo-attempts.json')).length,1);
  const publish=phone.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().digylogConfirm?.[6001]);
  phone.on('dialog',d=>d.accept());await phone.getByRole('button',{name:/إرسال للأدمين/}).click();assert.equal((await publish).status(),200);
  const sent=JSON.parse(php.readFileAsText('/demo/.demo-attempts.json'));assert.equal(sent.length,2);assert.deepEqual(sent.map(x=>[x.num,x.store]),[['1035','Slim-Bio-HJ'],['6001','Slim-Bio-HJ']]);
  await admin.locator('#refresh').click();await admin.locator('#recent').getByText(/تسجلات فـDigylog/).first().waitFor();
  await admin.getByRole('link',{name:'الرجوع للـCRM'}).click();await admin.getByRole('button',{name:'DEMO-NEW-1035',exact:true}).click();
  await admin.getByRole('dialog').getByText('Non envoyée',{exact:true}).first().waitFor();assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
});
