// Real browser + actual PHP request handler/merge + local carrier double. No
// production endpoint, data dump, dashboard session, or real credentials.
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {execFileSync}=require('node:child_process');
const {chromium,devices}=require('playwright-core');
const path=require('node:path');
const origin='https://crm.example.test', orderKey='paraveda_orders_v5';

async function openCrm(browser,php,files,posts,errors,outside,role,mobile=false,stripRouteHeaders=false){
  const ctx=await browser.newContext({...mobile?devices['Pixel 5']:{viewport:{width:1350,height:900}},serviceWorkers:'block',reducedMotion:'reduce'});
  const p=await ctx.newPage();p.setDefaultTimeout(10000);p.on('pageerror',err=>errors.push(err.message));
  await p.route('**/*',async route=>{
    const req=route.request(),url=new URL(req.url());if(url.origin!==origin){outside.push(url.origin);return route.abort()}
    if(url.pathname==='/app/api.php'){
      const h=req.headers(),headers={};for(const k of ['content-type','x-sync-token','if-none-match','sec-fetch-site'])if(h[k])headers[k]=h[k];
      if(req.method()==='POST')posts.push(req.postDataJSON());
      const r=await php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php'+url.search,method:req.method(),headers,...(req.postData()?{body:Buffer.from(req.postData())}:{})});
      const sh={};for(const k of ['content-type','etag','x-crm-time','x-crm-date','x-pv-digylog','x-pv-route-version','x-pv-route-hold'])if(r.headers[k]?.[0]&&!(stripRouteHeaders&&k.startsWith('x-pv-')))sh[k]=r.headers[k][0];
      return route.fulfill({status:r.httpStatusCode,headers:sh,body:Buffer.from(r.bytes)});
    }
    const data=files.get(url.pathname);if(!data)return route.fulfill({status:404,body:''});
    return route.fulfill({contentType:/\.js$/.test(url.pathname)?'text/javascript':/\.css$/.test(url.pathname)?'text/css':'text/html; charset=utf-8',body:data});
  });
  await p.goto(origin+'/app/?demo='+role);return p;
}

test('owner enables once: 18 existing confirmations sync untouched; phone completion, Origin Lead, draft and replay route once',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs');
  const {php,files}=await createDemo();const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});
  t.after(async()=>{await browser.close();php.exit()});
  // Use the unmodified production settings form (preview-only secret autofill is NOT tested instead).
  files.set('/app/digylog-admin.html',execFileSync('python3',['-c',"from build_digylog_routing import route_admin; print(route_admin('paraveda-preview-only'))"],{cwd:path.join(__dirname,'../tools')}));
  const seed=JSON.parse(php.readFileAsText('/demo/crm_data.json'));
  seed.paraveda_users_v1.d[1].agent='Hajar';seed.paraveda_agent_names_v1.d.push('Hajar');
  const target=seed[orderKey].d.find(o=>o.id===1035);target.agent='Hajar';target.nom='Order route UI';
  seed[orderKey].d.push({...target,id:6001,nom:'Order draft UI',_d:1,waitingExitedDate:''});
  seed.paraveda_users_v1.d.find(u=>u.agent==='Somia').agent='somiya';
  const stores={Nadia:'Inove-shop-ND',somiya:'Inove-shop-SM',Hafida:'agent-10',Hajar:'Slim-Bio-HJ',Meryam:'Slim-Bio-MR'};
  for(const o of seed[orderKey].d) if(o.statut==='Confirmé'&&!o.tracking&&!o.livraison)o.livraison='Livrée';
  const existing=Array.from({length:18},(_,i)=>({...target,id:5500+i,idCmd:'1',agent:Object.keys(stores)[i%5],nom:'Saved fixture '+i,dateCreation:'2025-01-02',originLead:'Leader',statut:'Confirmé'}));
  seed[orderKey].d.push(...existing,{...target,id:6002,nom:'Order missing origin',statut:'Confirmé',originLead:''});
  const attempts=()=>JSON.parse(php.readFileAsText('/demo/.demo-attempts.json'));
  const fresh=()=>attempts().filter(a=>!existing.some(o=>String(o.id)===a.num));
  target.adresse=''; // Confirmé first, final shipping field saved later without retoggling status.
  php.writeFile('/demo/crm_data.json',JSON.stringify(seed));
  const posts=[],errors=[],outside=[];
  const open=(role,mobile=false)=>openCrm(browser,php,files,posts,errors,outside,role,mobile);
  const admin=await open('admin');await admin.getByRole('link',{name:'Digylog',exact:true}).click();
  for(const [name,store] of Object.entries(stores)){
    await admin.getByRole('textbox',{name:'Boutique · '+name,exact:true}).waitFor();assert.equal(await admin.getByRole('textbox',{name:'Boutique · '+name,exact:true}).inputValue(),store);
  }
  await admin.getByText('التلقائي موقوف',{exact:true}).waitFor();assert.equal(await admin.locator('#jeton').inputValue(),'');
  await admin.locator('#owner').fill('wrong');await admin.locator('#enable').click();await admin.getByText(/كود التفعيل غير صحيح/).waitFor();
  await admin.locator('#owner').fill('preview-owner-code-only');await admin.locator('#test').click();await admin.getByText(/الفحص ناجح/).waitFor();
  assert.ok(!php.fileExists('/demo/.demo-attempts.json'));await admin.locator('#enable').click();await admin.getByText('التلقائي خدام',{exact:true}).waitFor();
  await admin.waitForFunction(()=>document.querySelector('#scopeCount').textContent.includes(': 0 واجدة'),{},{timeout:45000});
  assert.equal(await admin.locator('#owner').inputValue(),'');assert.equal(attempts().length,18);
  const db=JSON.parse(php.readFileAsText('/demo/crm_data.json'))[orderKey].d;
  for(const o of existing){const a=attempts().find(a=>a.num===String(o.id));assert.equal(a.store,stores[o.agent]);assert.equal(a.status,0);assert.equal(a.checkDuplicate,1);assert.equal(db.find(r=>r.id===o.id).tracking,'DEMO-NEW-'+o.id)}
  assert.equal(db.find(r=>r.id===6002)._pvRoute.reason,'missing-originLead');assert.ok(!posts.some(p=>p.key===orderKey),'no per-order action to sync the entire saved cohort');
  const phone=await open('agent',true);await phone.getByPlaceholder('Nom & Prénom').first().waitFor();
  assert.equal(await phone.getByRole('link',{name:'Digylog',exact:true}).count(),0);
  const search=phone.getByPlaceholder('Rechercher...',{exact:true});await search.fill('Order route UI');
  const select=phone.locator('select:visible').filter({has:phone.locator('option[value="Confirmé"]')}).first();await select.waitFor();assert.equal(await select.inputValue(),'Appel-1');
  const ack=phone.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().key===orderKey&&r.request().postDataJSON().digylogConfirm);
  await select.selectOption('Confirmé');await select.dispatchEvent('change');assert.equal((await ack).status(),200);
  assert.equal(fresh().length,0);await admin.locator('#refresh').click();await admin.locator('#recent').getByText(/فانتظار تكملة الطلبية.*العنوان/).waitFor();
  const saved=(input,adresse)=>phone.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().digylogConfirm?.[1035]?.input===input&&r.request().postDataJSON().d.some(o=>o.id===1035&&o.adresse===adresse));
  const address=phone.getByLabel(/Adresse/), full='Synthetic complete address';
  // A pause in the middle of typing must save to CRM without creating a parcel for a partial address.
  let typed=saved('typing','S');await address.fill('S');assert.equal((await typed).status(),200);
  assert.equal(fresh().length,0);assert.equal(JSON.parse(php.readFileAsText('/demo/crm_data.json'))[orderKey].d.find(o=>o.id===1035).adresse,'S');
  typed=saved('typing',full);await address.fill(full);assert.equal((await typed).status(),200);assert.equal(fresh().length,0);
  const ready=saved('done',full);await address.press('Tab');assert.equal((await ready).status(),200);
  const payload=posts.find(p=>p.digylogConfirm?.[1035]?.input==='done'&&p.d.some(o=>o.id===1035&&o.adresse===full));assert.deepEqual(Object.keys(payload.digylogConfirm),['1035']);assert.equal(payload.digylogConfirm[1035].agent,'Hajar');
  assert.equal(payload.digylogConfirm[1035].actor,9002);assert.equal(payload.delta,1);assert.equal(payload.d.find(o=>o.id===1035).tracking,'');
  // Lost ACK / repeat from the durable outbox: the same confirmation still has only one remote attempt.
  const replay=await php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php',method:'POST',headers:{'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only'},body:Buffer.from(JSON.stringify(payload))});assert.equal(replay.json.ok,true);
  assert.equal(fresh().length,1);assert.equal(fresh()[0].store,'Slim-Bio-HJ');assert.equal(fresh()[0].status,0);
  // A Confirmé draft stays private until the agent explicitly publishes it for the admin.
  await search.fill('Order draft UI');
  const draftAck=phone.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().d?.some?.(o=>o.id===6001&&o._d&&o.statut==='Confirmé'));
  await select.selectOption('Confirmé');assert.equal((await draftAck).status(),200);assert.equal(fresh().length,1);
  const publish=phone.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().digylogConfirm?.[6001]);
  phone.on('dialog',d=>d.accept());await phone.getByRole('button',{name:/إرسال للأدمين/}).click();assert.equal((await publish).status(),200);
  const sent=fresh();assert.equal(sent.length,2);assert.deepEqual(sent.map(x=>[x.num,x.store]),[['1035','Slim-Bio-HJ'],['6001','Slim-Bio-HJ']]);
  await search.fill('Order missing origin');
  const originSave=phone.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().digylogConfirm?.[6002]);
  await phone.getByLabel(/Origin/).selectOption('Leader');assert.equal((await originSave).status(),200);
  assert.deepEqual(fresh().map(x=>x.num),['1035','6001','6002']);
  await admin.locator('#refresh').click();await admin.locator('#recent').getByText(/تسجلات فـDigylog/).first().waitFor();
  await admin.getByRole('link',{name:'الرجوع للـCRM'}).click();
  const tracking=admin.getByRole('button',{name:'DEMO-NEW-1035',exact:true});
  const syncedRow=admin.locator('tr[data-fill-idx]').filter({has:tracking});
  assert.equal(await syncedRow.locator('td[data-field="livraison"] select').inputValue(),'Expédier vers');
  assert.equal(await syncedRow.locator('td[data-field="statut"] select').inputValue(),'Confirmé');
  await tracking.click();await admin.getByRole('dialog').getByText('Non envoyée',{exact:true}).first().waitFor();
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
});

test('desktop + Ligne for imane: 01 test prefix waits without reserving; correction auto-submits; owner can resolve an exceptional absent Num without re-enabling',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs');const {php,files}=await createDemo();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(async()=>{await browser.close();php.exit()});
  files.set('/app/digylog-admin.html',execFileSync('python3',['-c',"from build_digylog_routing import route_admin; print(route_admin('paraveda-preview-only'))"],{cwd:path.join(__dirname,'../tools')}));
  const read=n=>JSON.parse(php.readFileAsText('/demo/'+n)),put=(n,v)=>php.writeFile('/demo/'+n,JSON.stringify(v));
  const seed=read('crm_data.json'),store='Slim-Bio-IM';seed.paraveda_agent_names_v1.d.push('imane');seed.paraveda_villes_v2.d.push({nom:'Agadir',prix:20});
  for(const o of seed[orderKey].d)if(!o.tracking&&!o.livraison)o.statut='Appel-1';put('crm_data.json',seed);
  const mock=read('.demo-routing.json');mock['/stores'][1].push({name:store});mock.reply=[422,{errors:{'orders.0.address':['private validation details']}}];put('.demo-routing.json',mock);
  const posts=[],errors=[],outside=[];const page=await openCrm(browser,php,files,posts,errors,outside,'admin');const settings=()=>page.getByRole('link',{name:'Digylog',exact:true}).click();
  await settings();await page.getByRole('textbox',{name:'Boutique · imane'}).fill(store);await page.locator('#owner').fill('preview-owner-code-only');await page.locator('#enable').click();await page.getByText('التلقائي خدام',{exact:true}).waitFor();
  const sealed=php.readFileAsText('/demo/.pv-digylog-config.php');await page.getByRole('link',{name:'الرجوع للـCRM'}).click();await page.getByTitle('إضافة سطر جديد',{exact:true}).click();
  const label='Grid recovery fixture',rowWith=name=>page.locator('tr[data-fill-idx]').filter({has:page.locator(`td[data-field="nom"] input[value="${name}"]`)});
  await rowWith('').locator('td[data-field="nom"] input').fill(label);const row=rowWith(label),field=(k,tag)=>row.locator(`td[data-field="${k}"] ${tag}`);
  const saved=pred=>page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().key===orderKey&&r.request().postDataJSON().d.some(o=>o.nom===label&&pred(o)));
  await field('telephone','input').fill('0100000000');await row.locator('input[title*="المدينة"]').first().fill('Agadir');await field('adresse','input').fill('Demo address');
  await field('produit','select').selectOption('Carnet Démo');await field('prix','input').fill('220');await field('agent','select').selectOption('imane');await field('originLead','select').selectOption('Leader');
  let ack=saved(o=>o.statut==='Confirmé');await field('statut','select').selectOption('Confirmé');assert.equal((await ack).status(),200);
  const current=()=>read('crm_data.json')[orderKey].d.find(o=>o.nom===label);assert.equal(current()._pvRoute.reason,'bad-phone');assert.ok(!php.fileExists('/demo/.demo-attempts.json'));
  ack=saved(o=>o.telephone==='0600000000');await field('telephone','input').fill('0600000000');await field('telephone','input').press('Tab');assert.equal((await ack).status(),200);
  // Depending on debouncing, the first write may be the typing ACK or the done ACK.
  if (!php.fileExists('/demo/.demo-attempts.json')) await page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().digylogConfirm?.[current().id]?.input==='done');
  assert.equal(current()._pvRoute.reason,'rejected-address');const id=String(current().id);assert.match(id,/^\d{16}$/);
  ack=saved(o=>o.adresse==='Corrected demo address');await field('adresse','input').fill('Corrected demo address');await field('adresse','input').press('Tab');assert.equal((await ack).status(),200);
  assert.equal(read('.demo-attempts.json').length,1);mock.expectRow={[id]:{address:'Corrected demo address'}};
  const db=read('crm_data.json');db[orderKey].d.find(o=>String(o.id)===id)._pvRoute.at-=180000;put('crm_data.json',db);
  await settings();await page.getByRole('button',{name:'تفاصيل التحقق',exact:true}).click();await page.locator('#absentBox').waitFor();
  assert.equal(await page.locator('#reviewNum').inputValue(),id);assert.match(await page.locator('#reviewDetail').innerText(),/HTTP 422/);assert.match(await page.locator('#reviewDetail').innerText(),/address/);
  assert.ok(!((await page.locator('main').innerText()).includes('private validation details')));assert.equal(await page.locator('#recover').isEnabled(),false);
  await page.locator('#absent').check();await page.locator('#confirmNum').fill('1');await page.locator('#recoveryOwner').fill('preview-owner-code-only');assert.equal(await page.locator('#recover').isEnabled(),false);
  delete mock.reply;put('.demo-routing.json',mock);await page.locator('#confirmNum').fill(id);await page.locator('#recover').click();await page.locator('#reviewMsg').getByText(/تسجلات وتأكد Tracking/).waitFor();
  assert.equal(current().tracking,'DEMO-NEW-'+id);assert.equal(current().livraison,'Expédier vers');assert.equal(php.readFileAsText('/demo/.pv-digylog-config.php'),sealed);
  assert.deepEqual(read('.demo-attempts.json').map(a=>[a.num,a.store,a.status,a.checkDuplicate]),[[id,store,0,1],[id,store,0,1]]);assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
});

test('already-active host behind a proxy stripping route headers: CRM automatically drains two saved Meryam rows by Num',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs');const {php,files}=await createDemo();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(async()=>{await browser.close();php.exit()});
  const read=n=>JSON.parse(php.readFileAsText('/demo/'+n)),put=(n,v)=>php.writeFile('/demo/'+n,JSON.stringify(v));
  const db=read('crm_data.json');db[orderKey].d=[];put('crm_data.json',db);
  const setup=await php.run({scriptPath:'/demo/api.php',method:'POST',headers:{'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only'},
    body:Buffer.from(JSON.stringify({action:'digylog_route_settings',op:'enable',scope:'all-ready-v3',revision:'',adminId:9001,ownerCode:'preview-owner-code-only',network:1,stores:{}}))});
  assert.equal(setup.json.enabled,true); // pre-existing owner consent, NOT a UI or per-order action
  const ids=[1796000000000101,1796000000000102];
  db[orderKey].d=ids.map((id,i)=>({id,idCmd:'1',agent:'Meryam',nom:'Meryam fixture '+i,ville:i?'Agadir':'Laayoune',adresse:'Fixture '+i,
    telephone:i?'0700000000':'0600000000',produit:'Synthetic item',qte:1,prix:i?190:350,originLead:'Leader',statut:'Confirmé',
    dateCreation:'2026-11-29',dateConfirmation:'2026-11-29',tracking:'',livraison:'',_u:Date.now()-5000}));
  db[orderKey].t++;put('crm_data.json',db);
  const posts=[],errors=[],outside=[];
  const page=await openCrm(browser,php,files,posts,errors,outside,'admin',true,true);
  for(const [i,id] of ids.entries()){
    const code=page.getByRole('button',{name:'DEMO-NEW-'+id,exact:true});await code.waitFor({timeout:18000});
    const tr=page.locator('tr[data-fill-idx]').filter({has:code});
    assert.equal(await tr.locator('td[data-field="nom"] input').inputValue(),'Meryam fixture '+i);
    assert.equal(await tr.locator('td[data-field="tracking"]').innerText(),'DEMO-NEW-'+id);
    assert.equal(await tr.locator('td[data-field="livraison"] select').inputValue(),'Expédier vers');
    assert.equal(await tr.locator('td[data-field="statut"] select').inputValue(),'Confirmé');
  }
  const attempts=read('.demo-attempts.json');assert.deepEqual(attempts.map(a=>a.num).sort(),ids.map(String));
  assert.ok(attempts.every(a=>a.store==='Slim-Bio-MR'&&a.status===0&&a.checkDuplicate===1));
  assert.ok(posts.some(p=>p.action==='digylog_route_work'));assert.ok(!posts.some(p=>p.digylogConfirm||p.action==='digylog_route_settings'));
  await page.reload();await page.getByRole('button',{name:'DEMO-NEW-'+ids[0],exact:true}).waitFor();assert.equal(read('.demo-attempts.json').length,2);
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
});

test('historical Tracking: original quoted CSV or pasted text, preview/confirm, then the unchanged grid shows each saved code on the right row',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs'),{php,files}=await createDemo();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(async()=>{await browser.close();php.exit()});
  files.set('/app/digylog-admin.html',execFileSync('python3',['-c',"from build_digylog_routing import route_admin; print(route_admin('paraveda-preview-only'))"],{cwd:path.join(__dirname,'../tools')}));
  const read=()=>JSON.parse(php.readFileAsText('/demo/crm_data.json')),data=read(),a=1796000000000101,b=a+1,ids=[a,b];
  data[orderKey].d=ids.map((id,i)=>({...data[orderKey].d[0],id,idCmd:'1',agent:'Meryam',nom:'History '+i,tracking:'',statut:'Confirmé',livraison:'Retour',dateExp:'2026-02-01'}));
  php.writeFile('/demo/crm_data.json',JSON.stringify(data));const posts=[],errors=[],outside=[],p=await openCrm(browser,php,files,posts,errors,outside,'admin',true);
  await p.locator('.pv-cmd-table td[data-field="tracking"]').first().waitFor();await p.goto(origin+'/app/digylog-admin.html?tracking=1');
  const scan=p.getByRole('button',{name:'فحص بلا حفظ'}),save=p.getByRole('button',{name:'حفظ المطابقات فقط'}), check=p.locator('#fillConfirm');await scan.waitFor();
  const start=posts.length, fillPosts=()=>posts.slice(start);assert.equal(await p.locator('#app').isVisible(),false);
  await p.locator('#fillOwner').fill('preview-owner-code-only');await scan.click();await p.locator('#fillCounts').getByText(/بلا مصدر: 2/).waitFor();assert.equal(await save.isEnabled(),false);
  const download=p.waitForEvent('download');await p.locator('#fillMissing').click();const exported=await download;
  const chunks=[];for await(const chunk of await exported.createReadStream())chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(),`Num\r\n${a}\r\n${b}\r\n`);assert.equal(exported.suggestedFilename(),'CRM-Num-sans-tracking.txt');
  const csv=`\uFEFFNom;Tracking;Num;Adresse\r\n"not;submitted";00-mR;${b};"not\r\nsubmitted"\r\n"a ""b""";00071;${a};Private secret comment\r\n`;
  await p.locator('#fillFile').setInputFiles({name:'export.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});await scan.click();await p.locator('#fillCounts').getByText(/جاهزة: 2/).waitFor();
  assert.equal(await save.isEnabled(),false);assert.deepEqual(fillPosts().at(-1).pairs,[[String(b),'00-mR'],[String(a),'00071']]);assert.ok(!JSON.stringify(fillPosts()).includes('submitted'));
  assert.ok(read()[orderKey].d.every(o=>o.tracking===''));await check.check();assert.equal(await save.isEnabled(),true);
  // A changed source invalidates the preview. No partial import after a ragged row or an ambiguous header.
  await p.locator('#fillFile').setInputFiles([]);for(const bad of ['Num;Tracking\n123;Y-1;extra','Num,Tracking,Num\n123,Y-1,123','Num;Tracking\n"123;Y-1']){
    await p.locator('#fillText').fill(bad);await scan.click();await p.locator('#fillMsg').getByText(/راجع تنسيق الملف/).waitFor();assert.equal(await p.locator('#fillApply').isEnabled(),false);
  }
  await p.locator('#fillText').fill(`Tracking\tNum\n00-mR\t${b}\n00071\t${a}`);await scan.click();await p.locator('#fillCounts').getByText(/جاهزة: 2/).waitFor();
  await check.check();await save.click();await p.locator('#fillMsg').getByText(/تحفّظ Tracking فـ 2 طلبية/).waitFor();assert.equal(await p.locator('#fillOwner').inputValue(),'');
  assert.ok(fillPosts().every(r=>r.action==='digylog_route_settings'&&['tracking-preview','tracking-apply'].includes(r.op)));assert.equal(fillPosts().filter(r=>r.op==='tracking-apply').length,1);
  assert.equal(php.fileExists('/demo/.demo-attempts.json'),false);await p.getByRole('link',{name:'الرجوع للـCRM'}).click();
  for(const [i,code] of ['00071','00-mR'].entries()){const tr=p.locator('tr[data-fill-idx]').filter({has:p.locator(`td[data-field="nom"] input[value="History ${i}"]`)});await tr.getByRole('button',{name:code,exact:true}).waitFor();assert.equal(await tr.locator('td[data-field="tracking"]').innerText(),code);assert.equal(await tr.locator('td[data-field="livraison"] select').inputValue(),'Retour');}
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
});
