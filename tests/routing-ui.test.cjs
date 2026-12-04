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
  const scan=p.getByRole('button',{name:'فحص بلا حفظ'}),save=p.locator('#fillApply');await p.locator('#fillSource summary').click();await scan.waitFor();
  const start=posts.length, fillPosts=()=>posts.slice(start);assert.equal(await p.locator('#app').isVisible(),false);
  await p.locator('#fillOwner').fill('preview-owner-code-only');await scan.click();await p.locator('#fillCounts').getByText(/بلا مصدر: 2/).waitFor();assert.equal(await save.isEnabled(),false);
  const download=p.waitForEvent('download');await p.locator('#fillMissing').click();const exported=await download;
  const chunks=[];for await(const chunk of await exported.createReadStream())chunks.push(chunk);
  assert.equal(Buffer.concat(chunks).toString(),`Num\r\n${a}\r\n${b}\r\n`);assert.equal(exported.suggestedFilename(),'CRM-Num-sans-tracking.txt');
  const csv=`\uFEFFNom;Tracking;Num;Adresse\r\n"not;submitted";00-mR;${b};"not\r\nsubmitted"\r\n"a ""b""";00071;${a};Private secret comment\r\n`;
  await p.locator('#fillFile').setInputFiles({name:'export.csv',mimeType:'text/csv',buffer:Buffer.from(csv)});await p.locator('#fillCounts').getByText(/جاهزة: 2/).waitFor();
  assert.equal(await save.isEnabled(),true);assert.deepEqual(fillPosts().at(-1).pairs,[[String(b),'00-mR'],[String(a),'00071']]);assert.ok(!JSON.stringify(fillPosts()).includes('submitted'));
  assert.ok(read()[orderKey].d.every(o=>o.tracking===''));assert.equal(fillPosts().filter(r=>r.op==='tracking-apply').length,0);
  // French seller spreadsheet, UTF-16 BOM and separator directive: no header renaming.
  const french=`\uFEFFsep=;\r\nRéférence client;N° de suivi;Ville\r\n${b};00-mR;Rabat\r\n${a};00071;Rabat`;
  const done=p.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().op==='tracking-preview');
  await p.locator('#fillFile').setInputFiles({name:'liste.tsv',mimeType:'text/plain',buffer:Buffer.from(french,'utf16le')});await done;
  await p.locator('#fillCounts').getByText(/جاهزة: 2/).waitFor();assert.deepEqual(fillPosts().at(-1).pairs,[[String(b),'00-mR'],[String(a),'00071']]);
  // A changed source invalidates the preview. No partial import after a ragged row or an ambiguous header.
  await p.locator('#fillFile').setInputFiles([]);for(const bad of ['Num;Tracking\n123;Y-1;extra','Num,Tracking,Num\n123,Y-1,123','Num;Tracking\n"123;Y-1','Num;Tracking\n123;0001\nTracking;Num\n0002;124']){
    await p.locator('#fillText').fill(bad);await scan.click();await p.locator('#fillMsg').getByText(/راجع تنسيق الملف/).waitFor();assert.equal(await p.locator('#fillApply').isEnabled(),false);
  }
  await p.locator('#fillText').fill(`Tracking\tNum\n00-mR\t${b}\n00071\t${a}`);await scan.click();await p.locator('#fillCounts').getByText(/جاهزة: 2/).waitFor();
  await save.click();await p.locator('#fillMsg').getByText(/تحفّظ Tracking فـ 2 طلبية/).waitFor();assert.equal(await p.locator('#fillOwner').inputValue(),'');
  assert.ok(fillPosts().every(r=>r.action==='digylog_route_settings'&&['tracking-preview','tracking-apply'].includes(r.op)));assert.equal(fillPosts().filter(r=>r.op==='tracking-apply').length,1);
  assert.equal(php.fileExists('/demo/.demo-attempts.json'),false);await p.getByRole('link',{name:'الرجوع للـCRM'}).click();
  for(const [i,code] of ['00071','00-mR'].entries()){const tr=p.locator('tr[data-fill-idx]').filter({has:p.locator(`td[data-field="nom"] input[value="History ${i}"]`)});await tr.getByRole('button',{name:code,exact:true}).waitFor();assert.equal(await tr.locator('td[data-field="tracking"]').innerText(),code);assert.equal(await tr.locator('td[data-field="livraison"] select').inputValue(),'Retour');}
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
});

test('express Tracking: round trip the real grid’s commandes-filtrees.csv unchanged; a blank CRM export is not an error or a carrier source',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs'),{php,files}=await createDemo();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(async()=>{await browser.close();php.exit()});
  files.set('/app/digylog-admin.html',execFileSync('python3',['-c',"from build_digylog_routing import route_admin; print(route_admin('paraveda-preview-only'))"],{cwd:path.join(__dirname,'../tools')}));
  const read=()=>JSON.parse(php.readFileAsText('/demo/crm_data.json')),put=db=>php.writeFile('/demo/crm_data.json',JSON.stringify(db)),db=read();
  const a=1796000000000131,codes=['0000007', 'Mr-00082', ''];db[orderKey].d=codes.map((code,i)=>({...db[orderKey].d[0],id:a+i,idCmd:'1',telephone:'0600000000',agent:'Meryam',nom:`Private Démo "${i}"`,produit:'Sélection / شاي',adresse:'Démo A, Apt 5',statut:'Confirmé',livraison:'Retour',tracking:code}));put(db);
  const posts=[],outside=[],errors=[],p=await openCrm(browser,php,files,posts,errors,outside,'admin',true);
  const exportGrid=async()=>{
    const sel=p.locator('.pv-cmd-table thead input[type="checkbox"]');await sel.waitFor();await sel.check();const d=p.waitForEvent('download');await p.getByTitle('تصدير المحدد CSV',{exact:true}).click();const dl=await d;
    assert.equal(dl.suggestedFilename(),'commandes-filtrees.csv');const b=[];for await(const chunk of await dl.createReadStream())b.push(chunk);return Buffer.concat(b);
  };
  const file=await exportGrid(),header=file.toString('utf8').split('\n')[0].trim().split(',');assert.ok(header.includes('id')&&header.includes('idCmd')&&header.includes('tracking')&&!header.includes('Num'));
  await p.goto(origin+'/app/digylog-admin.html?tracking=1');const base=read();base[orderKey].t+=1;for(const o of base[orderKey].d)o.tracking='';put(base);
  await p.locator('#fillQuick').waitFor();const start=posts.length,received=()=>posts.slice(start);assert.equal(await p.locator('#fillFile').isVisible(),false);await p.locator('#fillOwner').fill('preview-owner-code-only');await p.locator('#fillSource summary').click();
  const choose=buffer=>p.locator('#fillFile').setInputFiles({name:'commandes-filtrees.csv',mimeType:'text/csv',buffer});
  // A filename alone or ID/phone/row order can never establish the join.
  await choose(Buffer.from('ID;Tracking\r\n1;unsafe-007'));await p.locator('#fillMsg').getByText(/ما بانش Num/).waitFor();assert.equal(received().length,0);
  await choose(Buffer.from(file.toString().replace('0000007','').replace('Mr-00082','')));await p.locator('#fillMsg').getByText(/ما فيه حتى Tracking مسجّل/).waitFor();assert.deepEqual(received().at(-1).pairs,[]);assert.equal(await p.locator('#fillApply').isEnabled(),false);
  await choose(file);await p.locator('#fillCounts').getByText(/جاهزة: 2/).waitFor();assert.equal(await p.locator('#fillQuick').isVisible(),false);assert.equal(received().at(-1).pairs.length,2);assert.ok(received().at(-1).pairs.every(r=>r.length===5&&r[3].length===64));
  assert.doesNotMatch(JSON.stringify(received()),/0600000000|Private Démo|Apt 5|Sélection/);assert.deepEqual(read(),base);assert.ok(received().every(r=>r.op==='tracking-preview'));
  await p.locator('#fillApply').click();await p.locator('#fillMsg').getByText(/تحفّظ Tracking فـ 2 طلبية/).waitFor();assert.deepEqual(read()[orderKey].d.map(o=>o.tracking),codes);assert.equal(received().filter(r=>r.op==='tracking-apply').length,1);
  assert.equal(php.fileExists('/demo/.demo-attempts.json'),false);assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
});

test('express Tracking: one explicit no-file click restores every verified local receipt and nothing else; no stored credentials or retry',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs'),{php,files}=await createDemo();const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(async()=>{await browser.close();php.exit()});
  files.set('/app/digylog-admin.html',execFileSync('python3',['-c',"from build_digylog_routing import route_admin; print(route_admin('paraveda-preview-only'))"],{cwd:path.join(__dirname,'../tools')}));
  const read=n=>JSON.parse(php.readFileAsText('/demo/'+n)),put=(n,v)=>php.writeFile('/demo/'+n,JSON.stringify(v));const data=read('crm_data.json'),a=1796000000000121;
  data[orderKey].d=[0,1,2].map(i=>({...data[orderKey].d[0],id:a+i,idCmd:'1',agent:'Meryam',nom:'Local test '+i,telephone:'0600000000',statut:i===2?'Appel-1':'Confirmé',livraison:'',tracking:''}));put('crm_data.json',data);
  const invoke=async (action,extra={})=>(await php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php',method:'POST',headers:{'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only','Sec-Fetch-Site':'same-origin'},body:Buffer.from(JSON.stringify({action,adminId:9001,...extra}))})).json;
  const op=(op,opts)=>invoke('digylog_route_settings',{op,ownerCode:'preview-owner-code-only',...opts});await op('enable',{scope:'all-ready-v3',stores:{},network:1,revision:''});while((await invoke('digylog_route_work')).worked){};await op('pause',{revision:(await op('get')).revision});
  const before=read('crm_data.json'),ledger=read('.demo-attempts.json');assert.equal(ledger.length,2);for(const o of before[orderKey].d){o.tracking='';o.livraison='Retour';}before[orderKey].t+=500;put('crm_data.json',before);
  const posts=[],errors=[],outside=[],p=await openCrm(browser,php,files,posts,errors,outside,'admin',true);await p.locator('.pv-cmd-table td[data-field="tracking"]').first().waitFor();await p.goto(origin+'/app/digylog-admin.html?tracking=1');await p.locator('#fillQuick').waitFor();
  const start=posts.length,ops=()=>posts.slice(start).map(r=>r.op);await p.locator('#fillOwner').fill('wrong');assert.deepEqual(ops(),[]);await p.locator('#fillQuick').click();await p.locator('#fillMsg').getByText(/كود التفعيل غير صحيح/).waitFor();assert.deepEqual(ops(),['tracking-preview']);assert.deepEqual(read('crm_data.json'),before);
  await p.locator('#fillOwner').fill('preview-owner-code-only');await p.getByRole('button',{name:'عمّر Tracking بلا ملف'}).click();await p.locator('#fillMsg').getByText(/تحفّظ Tracking فـ 2 طلبية.*باقي 1 بلا مصدر/).waitFor();
  assert.deepEqual(ops(),['tracking-preview','tracking-preview','tracking-apply']);assert.ok(posts.slice(start).every(r=>!r.pairs.length));assert.equal(posts.at(-1).confirmed,true);assert.equal(await p.locator('#fillOwner').inputValue(),'');
  const rows=read('crm_data.json')[orderKey].d;assert.deepEqual(rows.map(o=>o.tracking),['DEMO-NEW-'+a,'DEMO-NEW-'+(a+1),'']);assert.ok(rows.every(o=>o.livraison==='Retour'));assert.deepEqual(read('.demo-attempts.json'),ledger);
  await p.reload();await p.locator('#fillQuick').waitFor();assert.equal(await p.locator('#fillOwner').inputValue(),'');assert.deepEqual(ops(),['tracking-preview','tracking-preview','tracking-apply']);assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
});

test('phone import: one original workbook, only an explicit save fills the real Tracking cells; ambiguous orders untouched and no seller reference in the request',async t=>{
  const X=require('@e965/xlsx'),{createDemo}=await import('../preview/runtime.mjs');const {php,files}=await createDemo();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(async()=>{await browser.close();php.exit()});
  const build=expr=>execFileSync('python3',['-c',expr],{cwd:path.join(__dirname,'../tools'),maxBuffer:2e6});
  files.set('/app/digylog-admin.html',build("from build_digylog_routing import route_admin; print(route_admin('paraveda-preview-only'))"));
  files.set('/app/digylog-phone-reader.js',build('from build_tracking_converter import phone_worker; print(phone_worker())'));
  const dbpath='/demo/crm_data.json',read=()=>JSON.parse(php.readFileAsText(dbpath)),put=db=>php.writeFile(dbpath,JSON.stringify(db));
  const db=read(),base=db[orderKey].d[0],phones=['0600000001','0600000002','00212600000002','0600000003','0600000004','0600000009','0700000008'];
  db[orderKey].d=phones.map((phone,i)=>({...base,id:5001+i,idCmd:'1',nom:'Demo row '+i,telephone:phone,agent:'Meryam',boutique:'Shop',tracking:i===4?'KEPT-04':'',statut:i?'Appel-1':'Confirmé',livraison:'Retour',...(i===6?{dateCreation:'2024-01-01'}:{})}));put(db);
  const posts=[],errors=[],outside=[],p=await openCrm(browser,php,files,posts,errors,outside,'admin',true);
  await p.getByRole('link',{name:'Digylog',exact:true}).waitFor();await p.goto(origin+'/app/digylog-admin.html?phone=1');await p.locator('#phoneTitle').waitFor();
  const ops=()=>posts.filter(v=>v.op?.startsWith('phone-'));const pick=(name,buffer)=>p.locator('#phoneFile').setInputFiles({name,mimeType:'application/octet-stream',buffer});
  assert.ok(await p.locator('#enable').isHidden());assert.ok(await p.locator('#fillQuick').isHidden());assert.doesNotMatch(await p.locator('body').innerText(),/\bNum\b/);
  await p.locator('#phoneOwner').fill('preview-owner-code-only');await pick('Tracking-CRM.csv',Buffer.from('Num;Tracking\r\n5001;S-01'));
  await p.locator('#phoneMsg').getByText(/ما لقيناش عمود التليفون/).waitFor();assert.deepEqual(ops(),[]);assert.ok(await p.locator('#phoneApply').isHidden());
  const schema=['Traking','Type','BL','Order','Store','Client','Tél','Adresse','Ref 1'];
  const row=(code,phone,n='Old-XYZ')=>[code,'Livraison','BL-IGNORE',n,'Shop','Not transmitted',phone,'City; private address','REF-IGNORE'];
  const rows=[schema,row('00007-a','+212 600 000 001','5007'),row('DUP-02','0600000002'),row('MULTI-A','0600000003'),row('MULTI-B',600000003),row('KEPT-04','0600000004'),row('HIST-08',700000008,'5001')];
  while(rows.length<=4452)rows.push(row('OTHER-'+rows.length,'07'+String(20000+rows.length).padStart(8,'0')));
  const wb=X.utils.book_new();X.utils.book_append_sheet(wb,X.utils.aoa_to_sheet(rows),'Digylog');
  const before=read();await pick('Extraire.xlsx',X.write(wb,{type:'buffer',bookType:'xlsx',compression:true}));
  await p.locator('#phoneCounts').getByText(/جاهزة: 2/).waitFor();assert.match(await p.locator('#phoneStats').textContent(),/4452/);assert.deepEqual(ops().map(x=>x.op),['phone-preview']);
  const src=ops()[0];assert.deepEqual(src.phones[0],['+212 600 000 001','00007-a','Shop']);assert.equal(src.phones.length,4452);assert.ok(!('pairs' in src));assert.doesNotMatch(JSON.stringify(src),/Not transmitted|private address|REF-IGNORE|Old-XYZ|BL-IGNORE/);
  assert.deepEqual(read(),before);assert.equal(php.fileExists('/demo/.demo-attempts.json'),false);assert.equal(await p.evaluate(()=>document.body.scrollWidth>innerWidth+1),false);
  await p.locator('#phoneResult summary').click();await p.locator('#phoneFilter').selectOption('review');assert.match(await p.locator('#phoneRows').innerText(),/MULTI-A · MULTI-B/);assert.doesNotMatch(await p.locator('#phoneRows').innerText(),/0600000003/);
  // Simulate a concurrent edit to a proposed target. A stale preview can never partially save the other order.
  before[orderKey].d[0].remarques='Intervening note';before[orderKey].d[0]._u+=101;put(before);
  await p.locator('#phoneApply').click();await p.locator('#phoneMsg').getByText(/تبدلات الداتا/).waitFor();assert.ok(await p.locator('#phoneResult').isHidden());assert.deepEqual(read(),before);
  await p.locator('#phoneScan').click();await p.locator('#phoneApply').waitFor();await p.locator('#phoneApply').click();await p.locator('#phoneMsg').getByText(/تحفّظ 2 فعمود Tracking/).waitFor();
  assert.deepEqual(ops().map(x=>x.op),['phone-preview','phone-apply','phone-preview','phone-apply']);assert.ok(await p.locator('#phoneApply').isHidden());assert.equal(await p.locator('#phoneOwner').inputValue(),'');
  assert.deepEqual(read()[orderKey].d.map(o=>o.tracking),['00007-a','','','','KEPT-04','','HIST-08']);assert.equal(php.fileExists('/demo/.demo-attempts.json'),false);
  await p.getByRole('link',{name:'الرجوع للـCRM'}).click();await p.locator('td[data-field="tracking"]').getByRole('button',{name:'00007-a',exact:true}).waitFor();
  assert.deepEqual(errors,[]);assert.deepEqual(outside,[]);
});

test('Suivie on a phone: owner reuses the existing Jeton; the automatic sweep changes the two matching Suivie cells, leaves Tracking and confirmation alone, and shows the CLI job',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs');const {php,files}=await createDemo();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(async()=>{await browser.close();php.exit()});
  files.set('/app/digylog-admin.html',execFileSync('python3',['-c',"from build_digylog_routing import route_admin; print(route_admin('paraveda-preview-only'))"],{cwd:path.join(__dirname,'../tools')}));
  const read=n=>JSON.parse(php.readFileAsText('/demo/'+n)),put=(n,v)=>php.writeFile('/demo/'+n,JSON.stringify(v));
  const d=read('crm_data.json'),base=d[orderKey].d[0];d[orderKey].d=[['A-123','Expédier vers'],['B-456','Livrée'],['C-789','Expédier vers'],['','Retour']].map(([tracking,livraison],i)=>({...base,id:7001+i,idCmd:'1',nom:'Suivie '+i,tracking,livraison,statut:'Confirmé'}));put('crm_data.json',d);
  const event=status=>[{type:'Changement Status','new value':status,date:'2026-11-29'}];put('.demo-carrier.json',Object.fromEntries(d[orderKey].d.slice(0,3).map((o,i)=>['/historics?trackings='+o.tracking,[200,{[o.tracking]:event(['Livrée *','Retournée','Reportée'][i])}]])));
  const posts=[],errors=[],outside=[],p=await openCrm(browser,php,files,posts,errors,outside,'admin',true);await p.getByRole('link',{name:'Digylog',exact:true}).click();await p.locator('#svLink').click();
  await p.locator('#svCoverage').getByText(/4 طلبية منشورة · 3/).waitFor();assert.ok(await p.locator('#app').isHidden());assert.ok(await p.locator('#phoneFill').isHidden());assert.ok(await p.locator('#svSchedule').isHidden());
  assert.equal(await p.locator('#svKey').inputValue(),'');assert.match(await p.locator('#svKeyHint').innerText(),/كاين مفتاح/);await p.locator('#svEnable').click();await p.locator('#svMsg').getByText(/دخل كود المالك/).waitFor();
  const ops=()=>posts.filter(v=>v.action==='digylog_suivie');assert.deepEqual(ops().map(x=>x.op),['view']);await p.locator('#svOwner').fill('preview-owner-code-only');await p.locator('#svEnable').click();
  await p.locator('#svProgress').getByText(/تفحص 3 · تبدّل لـLivrée: 1 · تبدّل لـRetour: 1/).waitFor();assert.deepEqual(ops().map(x=>x.op),['view','enable','step']);assert.equal(ops()[1].apiToken,'');
  assert.equal(await p.locator('#svOwner').inputValue(),'');assert.ok(await p.locator('#svKeyBox').isHidden());assert.match(await p.locator('#svCommand').inputValue(),/^php '\/demo\/api.php' --digylog-suivie '\/demo'$/);assert.match(await p.locator('#svCron').innerText(),/بلا Cron/);assert.equal(await p.evaluate(()=>document.body.scrollWidth>innerWidth+1),false);
  assert.match(await p.locator('#svPace').innerText(),/الهدف: 25 طلبية فالدقيقة.*تفحص 3، وتبدّل Suivie ديال 2/);
  // A scheduler has now checked in. Even the automatic page timer should
  // only observe; no second "step", competing worker or extra seller reads.
  php.writeFile('/demo/tick-ui.php',"<?php register_shutdown_function(function(){pv_sv_service('step',null,[],true);});require __DIR__.'/api.php';");
  await php.run({scriptPath:'/demo/tick-ui.php',relativeUri:'/api.php?suivie=1',method:'POST',headers:{'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only','Sec-Fetch-Site':'same-origin'},body:Buffer.from(JSON.stringify({action:'digylog_suivie',op:'view',adminId:9001}))});
  const n=read('.demo-suivie-calls.json');await p.clock.install();await p.locator('#svRefresh').click();await p.locator('#svPace').getByText(/غير كتعرض النتيجة/).waitFor();
  const watch=p.waitForResponse(r=>r.url().includes('suivie=1') && r.request().postDataJSON()?.op==='view');await p.clock.fastForward(15100);await watch;
  assert.deepEqual(ops().slice(-2).map(x=>x.op),['view','view']);assert.deepEqual(read('.demo-suivie-calls.json'),n);
  const daily=await p.locator('#svDaily').innerText();assert.match(daily,/Cron اليوم.*0 فحوصات آلية.*تبدّل لـLivrée: 0/); // earlier writes were web steps, not CLI
  // Viewer/observer/typing a number can't reconcile a row. Only the owner's
  // explicit request can check it out of cursor order while Cron is recent.
  await p.locator('#svBuild').getByText(/3\.6\.4/).waitFor();const routes=read('.demo-carrier.json');
  routes['/historics?trackings=C-789']=[200,{'C-789':[{type:'Changement Status','new value':'Livrée *',date:'2026-12-02T10:02:09+00:00'}]}];put('.demo-carrier.json',routes);
  await p.locator('#svTracking').fill('C-789');await p.locator('#svOne').click();await p.locator('#svOneResult').getByText(/دخل كود المالك/).waitFor();assert.deepEqual(read('.demo-suivie-calls.json'),n);
  await p.locator('#svOwner').fill('preview-owner-code-only');await p.locator('#svOne').click();await p.locator('#svOneResult').getByText(/saved \/ history/).waitFor();
  let proof=await p.locator('#svOneResult').innerText();assert.match(proof,/C-789/);assert.match(proof,/Expédier vers.*Livrée/);assert.match(proof,/2026-12-02T10:02:09Z/);assert.equal(await p.locator('#svOwner').inputValue(),'');assert.equal(ops().filter(x=>x.op==='one').length,1);assert.equal(await p.locator('#svDaily').innerText(),daily);
  const remote=read('crm_data.json')[orderKey].d;assert.equal(remote.find(o=>o.tracking==='C-789').livraison,'Livrée');
  await p.locator('#svRefresh').click();await p.locator('#svRefresh:not([disabled])').waitFor();assert.equal(await p.locator('#svOneResult').innerText(),proof);assert.equal(await p.evaluate(()=>document.body.scrollWidth>innerWidth+1),false);
  await p.getByRole('link',{name:'الرجوع للـCRM'}).click();for(const [tr,v] of [['A-123','Livrée'],['B-456','Retour'],['C-789','Livrée']]){
    const r=p.locator('tr[data-fill-idx]').filter({has:p.getByRole('button',{name:tr,exact:true})});await r.waitFor();assert.equal(await r.locator('td[data-field="livraison"] select').inputValue(),v);assert.equal(await r.locator('td[data-field="statut"] select').inputValue(),'Confirmé');
  }
  assert.deepEqual(read('crm_data.json')[orderKey].d.map(o=>o.tracking),['A-123','B-456','C-789','']);assert.equal(php.fileExists('/demo/.demo-attempts.json'),false);assert.equal(php.fileExists('/demo/.pv-digylog-config.php'),false);assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
});

test('v3.8 Work Team and actual agent login share Tracking: admin save syncs to a locked phone card, click reads that parcel without any new write or dispatch',async t=>{
  const {createDemo}=await import('../preview/runtime.mjs');const {php,files}=await createDemo();
  const browser=await chromium.launch({executablePath:process.env.CHROMIUM_PATH||undefined});t.after(async()=>{await browser.close();php.exit()});
  const read=n=>JSON.parse(php.readFileAsText('/demo/'+n)),put=(n,v)=>php.writeFile('/demo/'+n,JSON.stringify(v));
  const db=read('crm_data.json'),base=db[orderKey].d[0],agent=db.paraveda_users_v1.d[1].agent,id=1796000000000380,code='000-z8';
  db[orderKey].d=[{...base,id,idCmd:'1',nom:'Own parcel',agent,tracking:'',livraison:'Livrée',waitingExitedDate:base.dateCreation},
    {...base,id:id+1,idCmd:'1',nom:'Another desk',agent:'Atelier Démo B',tracking:'OTHER-08',livraison:'Livrée',waitingExitedDate:base.dateCreation}];put('crm_data.json',db);
  const carrier=read('.demo-carrier.json');carrier['/order/000-Z8/infos']=[200,{tracking:'000-Z8',status:'Livrée',location:'Hub Démo'}];
  carrier['/historics?trackings=000-Z8']=[200,{'000-Z8':[{type:'Status',status:'Livrée',date:'2026-11-29'}]}];put('.demo-carrier.json',carrier);
  const posts=[],errors=[],outside=[];
  const phone=await openCrm(browser,php,files,posts,errors,outside,'agent',true);const card=phone.getByRole('group',{name:'Tracking',exact:true});await card.waitFor();
  assert.equal(await card.innerText(),'Tracking');assert.equal(await phone.getByRole('button',{name:'OTHER-08',exact:true}).count(),0);
  const admin=await openCrm(browser,php,files,posts,errors,outside,'admin');await admin.getByTitle('TEAM',{exact:true}).click();await admin.getByRole('button',{name:/Work Team/}).click();
  await admin.getByText(agent,{exact:true}).click();const cell=admin.locator('tbody td[data-field="tracking"]');
  await cell.getByRole('button',{name:'Ajouter un numéro de tracking'}).click();const editor=cell.getByRole('textbox',{name:'Numéro de tracking'});
  await editor.fill(code);const saved=admin.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON().key===orderKey);
  await editor.press('Enter');assert.equal((await (await saved).json()).ok,true);await cell.getByRole('button',{name:'Modifier le tracking'}).waitFor();
  // Normal CRM poll, no action on the agent's phone (not even a reload).
  const link=card.getByRole('button',{name:code,exact:true});await link.waitFor({timeout:16000});
  const after=read('crm_data.json')[orderKey];assert.deepEqual(after.d.map(o=>[o.id,o.tracking]).sort(),[[id,code],[id+1,'OTHER-08']]);
  assert.ok(await card.getByRole('button',{name:'Modifier le tracking'}).isDisabled());
  const status='digylog_order_status';assert.ok(!posts.some(p=>p.action===status));await link.click();
  const dialog=phone.getByRole('dialog');await dialog.getByText('Hub Démo',{exact:true}).waitFor();await dialog.getByRole('button',{name:'Fermer le suivi'}).click();
  assert.deepEqual(posts.filter(p=>p.action===status),[{action:status,orderId:id,tracking:code}]);assert.deepEqual(read('crm_data.json')[orderKey],after);
  assert.equal(php.fileExists('/demo/.demo-attempts.json'),false);assert.ok(!posts.some(p=>p.action?.startsWith('digylog_route')));
  assert.deepEqual(outside,[]);assert.deepEqual(errors,[]);
});
