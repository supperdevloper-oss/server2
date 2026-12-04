// All traffic is intercepted. Only application assets (never crm_data.json,
// keys or backups from the hosting archive) are used in the browser.
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdtempSync, rmSync, writeFileSync, readFileSync} = require('node:fs');
const {pathToFileURL} = require('node:url');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium, firefox, webkit, devices} = require('playwright-core');
const engineName = process.env.PV_ENTRY_BROWSER || 'chromium';
const engine = {chromium,firefox,webkit}[engineName];
if (!engine) throw Error('PV_ENTRY_BROWSER must be chromium, firefox or webkit');

const root = path.resolve(__dirname, '..');
const origin = 'https://new-host.example/crm/';
const orders = 'paraveda_orders_v5', users = 'paraveda_users_v1', period = 'paraveda_period_v2';
const session = 'paraveda_session_v1';
const day = '2026-11-29', oldDay = '2026-11-18', t = Date.UTC(2026, 10, 29, 12);
const admin = {id: 10, role: 'admin', agent: '', username: 'demo-admin', password: 'fixture-only'};
const agent = {id: 20, role: 'user', agent: 'Demo A', username: 'demo-agent', password: 'fixture-only'};
const row = (id, fields = {}) => ({id, _u: t, nom: `Demo order ${id}`, dateCreation: oldDay, agent: agent.agent, prix: 20, qte: 1, ...fields});
const wrap = d => ({t, d});
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const temp = mkdtempSync(path.join(tmpdir(), 'crm-test-'));
let browser, html, adminHtml, mobileHtml, badge, push;
const unzip = (zip, ...args) => execFileSync('unzip', ['-p', zip, ...args], {maxBuffer: 5e6});

before(async () => {
  const overlay = path.join(temp, 'overlay.zip');
  execFileSync('python3', [path.join(root, 'tools/build_mobile_update.py'), '--output', overlay]);
  mobileHtml = unzip(overlay, 'index.html');
  const installed = path.join(temp, 'index.html'), tracking = path.join(temp, 'tracking.zip');
  writeFileSync(installed, mobileHtml);
  execFileSync('python3', [path.join(root, 'tools/build_tracking_update.py'), '--index', installed, '--output', tracking]);
  assert.equal(execFileSync('unzip', ['-Z1', tracking], {encoding:'utf8'}), 'index.html\n');
  writeFileSync(installed, unzip(tracking, 'index.html'));
  const viewer=path.join(temp,'digylog.zip');
  execFileSync('python3',[path.join(root,'tools/build_digylog_view.py'),'--index',installed,'--output',viewer]);
  assert.equal(execFileSync('unzip',['-Z1',viewer],{encoding:'utf8'}),'index.html\napi.php\n');
  const routing=path.join(temp,'routing.zip'), matchedApi=path.join(temp,'api.php');
  writeFileSync(installed,unzip(viewer,'index.html'));writeFileSync(matchedApi,unzip(viewer,'api.php'));
  execFileSync('python3',[path.join(root,'tools/build_digylog_routing.py'),'--index',installed,'--api',matchedApi,'--output',routing]);
  assert.equal(execFileSync('unzip',['-Z1',routing],{encoding:'utf8'}),'api.php\ndigylog-admin.html\nindex.html\ndigylog-phone-reader.js\n');
  html = unzip(routing, 'index.html');
  adminHtml = unzip(routing, 'digylog-admin.html');
  badge = unzip(overlay, 'pv-cache-guard.js');
  push = unzip(path.join(root, 'public_html1.zip'), 'public_html/push.js');
  assert.equal(execFileSync('unzip', ['-Z1', overlay], {encoding:'utf8'}), 'index.html\npv-cache-guard.js\n');
  browser = await engine.launch({executablePath: (engineName==='chromium' ? process.env.CHROMIUM_PATH : process.env.PV_BROWSER_PATH) || undefined});
});
after(async () => { await browser?.close(); rmSync(temp, {recursive: true, force: true}); });

async function site(test, {rows = [row(1)], accounts = [admin,agent], desktop = false, seed = {}, quota = false, deviceSeed, fault, onRead, onWrite, storesResponse} = {}) {
  const phone = engineName==='webkit' ? devices['iPhone 13'] : engineName==='firefox'
    ? {viewport:{width:393,height:851}, hasTouch:true} : devices['Pixel 5'];
  const context = await browser.newContext({...(desktop ? {viewport:{width:1440,height:900}} : phone), serviceWorkers:'block', reducedMotion:'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const reads = [], writes = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const db = {[orders]:wrap(rows), [users]:wrap(accounts), paraveda_agent_names_v1:wrap([agent.agent,'Demo B']), paraveda_history_v1:wrap([])};
  await page.addInitScript(({seed, quota, orders, users, fault}) => {
    if (!sessionStorage.getItem('seeded')) {
      Object.entries(seed).forEach(([k, v]) => localStorage.setItem(k,typeof v==='string' && v.startsWith('PK1|') ? v : JSON.stringify(v)));
      sessionStorage.setItem('seeded','1');
    }
    window.PV_SYNC_MS = 60000; // tests trigger the same poll via the public refresh button
    window.nativeRead = Storage.prototype.getItem.bind(localStorage);
    if (quota==='full' && !localStorage.getItem('unrelated-filler')) {
      let value=''; // exhaust Chromium's real native quota without touching CRM keys
      for (let step=1<<19;step>=1;step>>=1) for (;;) {
        const next=value+'x'.repeat(step);
        try { localStorage.setItem('unrelated-filler',next); value=next; } catch { break; }
      }
      sessionStorage.setItem('filler-length', String(value.length));
    }
    if (location.pathname==='/crm/' && !sessionStorage.getItem('allowDevice')) {
      if (fault==='unknown') IDBFactory.prototype.databases=undefined;
      if (fault==='deny-new-db' || fault==='deny-original') {
        const open=IDBFactory.prototype.open;
        IDBFactory.prototype.open=function(n,...args){
          if(n.startsWith(fault==='deny-new-db'?'pv-crm-entry-v1:':'pv-crm-device-v1:'))throw new DOMException('Denied','SecurityError');
          return open.call(this,n,...args);
        };
      }
      if (fault==='hold') IDBObjectStore.prototype.add=function(){this.transaction.abort();};
      if (fault==='open' || fault==='unknown') IDBFactory.prototype.open=()=>{throw new DOMException('Denied','QuotaExceededError')};
      if (fault==='stalled-open') IDBFactory.prototype.open=()=>({});
      if (fault==='read') IDBObjectStore.prototype.openCursor=()=>{throw new DOMException('Read failed','UnknownError')};
      if (fault==='channel') window.BroadcastChannel=class {constructor(){throw new DOMException('Denied','SecurityError')}};
      if (fault==='storage') Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Denied','SecurityError')}});
    }
    if (quota==='abort') {
      const put=IDBObjectStore.prototype.put;
      IDBObjectStore.prototype.put=function(...args){
        const r=put.apply(this,args);
        if (!window.allowDeviceWrites) r.addEventListener('success',()=>{try{this.transaction.abort()}catch{}});
        return r;
      };
    }
    if (quota===true || quota==='abort') {
      const nativeSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if (this === localStorage && (k === orders || k === users)) throw new DOMException('Full', 'QuotaExceededError');
        return nativeSet.call(this,k,v);
      };
    }
  }, {seed,quota,orders,users,fault});
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (!url.href.startsWith(origin)) return route.abort();
    if (url.pathname === '/crm/device-seed') return route.fulfill({body:'<!doctype html>',contentType:'text/html'});
    if (url.pathname === '/crm/') return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
    if (url.pathname === '/crm/digylog-admin.html') return route.fulfill({body:adminHtml,contentType:'text/html; charset=utf-8'});
    if (url.pathname.endsWith('/pv-cache-guard.js')) return route.fulfill({body:badge,contentType:'application/javascript'});
    if (url.pathname.endsWith('/push.js')) return route.fulfill({body:push,contentType:'application/javascript'});
    if (url.pathname !== '/crm/api.php') return route.fulfill({status:204,body:''});
    if (req.method() === 'POST') {
      const body = req.postDataJSON(); writes.push(body);
      const result = onWrite && await onWrite(body,db);
      if (result==='offline') return route.abort('internetdisconnected');
      return route.fulfill(result || {json:{ok:true,t,noop:'same'}});
    }
    if (url.searchParams.get('action') === 'boutique_names' && storesResponse) return route.fulfill(storesResponse);
    if (url.searchParams.has('action')) return route.fulfill({json:{ok:true,stores:{}}});
    const tag = req.headers()['if-none-match'];
    reads.push({tag, authenticated:!!req.headers()['x-sync-token']});
    const result = onRead && await onRead(reads.length);
    if (result === 'offline') return route.abort('internetdisconnected');
    return route.fulfill(result || (tag === '"demo"' ? {status:304} : {json:db,headers:{etag:'"demo"','X-CRM-Time':String(t),'X-CRM-Date':day}}));
  });
  test.after(async () => { await context.close(); assert.deepEqual(errors, []); });
  if (deviceSeed) {
    await page.goto(origin+'device-seed');
    await page.evaluate(async entries=>{
      const req=indexedDB.open('pv-crm-device-v1:/crm/',1);req.onupgradeneeded=()=>req.result.createObjectStore('kv');
      const d=await new Promise((r,j)=>{req.onsuccess=()=>r(req.result);req.onerror=j});
      const tx=d.transaction('kv','readwrite');for(const [k,v] of Object.entries(entries))tx.objectStore('kv').put(JSON.stringify(v),k);
      await new Promise((r,j)=>{tx.oncomplete=r;tx.onabort=j});d.close();
    },deviceSeed);
  }
  await page.goto(origin);
  return {page,reads,writes,db};
}
const visible = (page, name) => page.waitForFunction(n => [...document.querySelectorAll('input')].some(i => i.value === n && i.getBoundingClientRect().height > 0), name);
const refresh = page => page.evaluate(() => window.__pvForceRefresh());
async function login(page, user) {
  await page.getByPlaceholder('اسم المستخدم').fill(user.username);
  await page.getByPlaceholder('كلمة المرور').fill(user.password);
  await page.getByRole('button',{name:'دخول',exact:true}).click();
}

const agentNav = page => page.getByRole('navigation',{name:'صفحات الطلبيات'});
const turnAgentPage = (page, label='التالي') => agentNav(page).getByRole('button',{name:label,exact:true}).click();
async function agentRange(page, number, total) {
  const nav=agentNav(page), pages=Math.ceil(total/50);
  await nav.getByText(`${number} / ${pages}`,{exact:true}).waitFor();
  await nav.getByText(`${(number-1)*50+1}–${Math.min(number*50,total)} من ${total} طلبية`,{exact:true}).waitFor();
  assert.equal(await nav.getByRole('button',{name:'السابق',exact:true}).isDisabled(),number===1);
  assert.equal(await nav.getByRole('button',{name:'التالي',exact:true}).isDisabled(),number===pages);
}
const deskRows = page => page.locator('table tbody tr');
const deskNames = page => deskRows(page).locator('td:nth-child(5) input');
const values = locator => locator.evaluateAll(els=>els.map(el=>el.value));

test('cold phone, slow multi-MB GET: no defaults or POSTs; historical agent cards are paged and editable', async t => {
  const own = Array.from({length:106}, (_,i) => row(i+1));
  const others = Array.from({length:2400}, (_,i) => row(i+1000, {agent:'Demo B', remarques:'x'.repeat(1350)}));
  let release; const gate = new Promise(r => {release = r;});
  const {page,reads,writes} = await site(t, {rows:[...own,...others,row(5000,{_del:1})], onRead: n => n===1 ? gate : null});
  try {
    await page.getByText('كنحمّلو الطلبيات من السيرفر…',{exact:true}).waitFor();
    await page.evaluate(() => { window.dispatchEvent(new Event('online')); window.PVCache.refresh(); });
    await sleep(3000); // exceed the old Promise.race(2500) cutoff
    assert.equal(reads.length,1);
    assert.equal(writes.length,0);
    assert.equal(await page.locator('form').count(),0);
    assert.equal(await page.evaluate(k=>localStorage.getItem(k),orders),null);
  } finally { release(); }
  await login(page,agent);
  const names=page.getByPlaceholder('Nom & Prénom'), seen=[];
  for(let p=1;p<=3;p++) {
    if(p>1) await turnAgentPage(page);
    await agentRange(page,p,106);
    for(const button of await agentNav(page).getByRole('button').all()) {
      const box=await button.boundingBox();assert.ok(box && box.x>=0 && box.x+box.width<=page.viewportSize().width);
    }
    assert.equal(await names.count(),p===3?6:50); // mounted forms, not merely visible forms
    const firstNumber=await names.first().evaluate(el=>el.parentElement.firstElementChild.textContent);
    assert.equal(firstNumber,String((p-1)*50+1));
    seen.push(...await values(names));
  }
  assert.deepEqual(seen,own.map(r=>r.nom).reverse());
  assert.ok(!writes.some(r=>r.key===orders));
  const sent = page.waitForRequest(r => r.method()==='POST' && r.postDataJSON()?.key===orders);
  await names.last().fill('Edited fixture');
  await turnAgentPage(page,'السابق'); // the input unmounts before the delayed save
  const delta = (await sent).postDataJSON();
  assert.deepEqual(delta.d.map(r=>[r.id,r.nom]),[[1,'Edited fixture']]);
  await turnAgentPage(page); await visible(page,'Edited fixture');
  assert.ok(reads.every(r=>r.authenticated));
});

test('desktop agent: page the filtered sheet, not the store, totals, duplicates or drafts', async ctx=>{
  const own=Array.from({length:124},(_,i)=>{
    const id=i+1;
    return row(id,{dateCreation:id>=64?day:oldDay,telephone:[62,2].includes(id)?'0600000000':'',
      _d:[123,2].includes(id)?1:0,livraison:id===74?'Livrée':'',remarques:id<=115?'Batch older':'',tracking:id===2?'OFF-PAGE':''});
  });
  const {page,writes}=await site(ctx,{desktop:true,rows:[...own,row(600,{agent:'Demo B',tracking:'OFF-PAGE',_d:1}),row(700,{_del:1})],seed:{pv_page_size:0}});
  await login(page,agent); const search=page.getByPlaceholder('Rechercher...');
  await agentRange(page,1,124);
  assert.deepEqual(await values(deskNames(page)),own.slice(-50).reverse().map(o=>o.nom));
  await page.getByText(/CMD: 124 ·/).waitFor();
  await page.getByRole('button',{name:/إرسال للأدمين \(2\)/}).waitFor();
  await turnAgentPage(page); await agentRange(page,2,124);
  const first=deskRows(page).first();assert.equal(await first.locator('td').first().textContent(),'51 🔒');
  assert.equal(await first.getAttribute('class'),'cmd-locked');
  assert.equal(await deskNames(page).last().inputValue(),'Demo order 25');
  // Same component and slice when the viewport crosses the table/card breakpoint.
  await page.setViewportSize({width:390,height:844});
  const cards=page.getByPlaceholder('Nom & Prénom'); await cards.first().waitFor();
  assert.equal(await cards.count(),50);assert.equal(await cards.first().inputValue(),'Demo order 74');
  assert.equal(await deskRows(page).count(),0);
  await page.setViewportSize({width:1440,height:900});await first.waitFor();
  await turnAgentPage(page,'الصفحة الأخيرة');await agentRange(page,3,124);
  assert.equal(await deskRows(page).count(),24);
  // Still three pages after this search: must reset even when the old index fits.
  await search.fill('Batch older');await agentRange(page,1,115);assert.equal(await deskNames(page).first().inputValue(),'Demo order 115');
  await search.fill('OFF-PAGE');await agentRange(page,1,1);assert.deepEqual(await values(deskNames(page)),['Demo order 2']);
  await search.fill('No such demo');await page.getByText('Aucune commande pour Demo A',{exact:true}).waitFor();
  assert.equal(await deskRows(page).count(),0);assert.equal(await agentNav(page).count(),0);
  await search.fill('');await turnAgentPage(page,'الصفحة الأخيرة');
  const duplicates=page.getByRole('button',{name:/مكررات: 2/});await duplicates.click();await agentRange(page,1,2);
  assert.deepEqual(await values(deskNames(page)),['Demo order 62','Demo order 2']);
  await duplicates.click();await agentRange(page,1,124);await turnAgentPage(page);
  await page.getByRole('button',{name:/Custom/}).click();await page.locator('#pf').fill(oldDay);await page.locator('#pt').fill(oldDay);
  await page.getByRole('button',{name:'تطبيق',exact:true}).click();await agentRange(page,1,63);
  assert.equal(await deskNames(page).first().inputValue(),'Demo order 63');
  await page.getByRole('button',{name:'الكل',exact:true}).click();await agentRange(page,1,124);await turnAgentPage(page);
  assert.ok(!writes.some(r=>r.key===orders),'page, layout and filter changes never write orders');
  const posted=()=>page.waitForRequest(r=>r.method()==='POST' && r.postDataJSON()?.key===orders);
  const edited=posted(); await deskNames(page).last().fill('Edited on page two');await turnAgentPage(page,'السابق');
  assert.deepEqual((await edited).postDataJSON().d.map(o=>[o.id,o.nom]),[[25,'Edited on page two']]);
  await turnAgentPage(page);await visible(page,'Edited on page two');
  // Neither draft is on this page. The explicit send command still publishes both.
  page.on('dialog',dialog=>dialog.accept()); const published=posted();
  await page.getByRole('button',{name:/إرسال للأدمين \(2\)/}).click();
  assert.deepEqual((await published).postDataJSON().d.map(o=>[o.id,Number(o._d)]).sort((a,b)=>a[0]-b[0]),[[2,0],[123,0]]);
});

test('another agent: a removed last page clamps on sync; regrowth and adding a draft keep all rows reachable', async ctx=>{
  const other={...agent,id:30,username:'another-agent',agent:'Demo B'};
  const own=Array.from({length:101},(_,i)=>row(1001+i,{agent:other.agent}));
  let snapshot;
  const {page,db,writes}=await site(ctx,{desktop:true,accounts:[admin,agent,other],rows:[row(8),...own],
    onRead:()=>snapshot && {json:snapshot,headers:{'X-CRM-Date':day}}});
  await login(page,other);await agentRange(page,1,101);await turnAgentPage(page,'الصفحة الأخيرة');await agentRange(page,3,101);
  assert.deepEqual(await values(deskNames(page)),['Demo order 1001']);
  await page.waitForFunction(()=>!window.__pvUnsynced());
  const stamp=Math.max(Date.now(),db[orders].t)+1000;
  snapshot={...db,[orders]:{t:stamp,d:db[orders].d.map(o=>o.id===1001?{...o,_del:1,_u:stamp}:o)}};
  await refresh(page);await agentRange(page,2,100);assert.equal(await deskRows(page).count(),50);
  // A real second poll follows completion of the first snapshot's local
  // checkpoint. During that checkpoint the sync guard defers incoming data.
  await page.waitForFunction(()=>!window.__pvUnsynced());
  snapshot[orders]={t:stamp+1,d:[...snapshot[orders].d,row(1102,{agent:other.agent,_u:stamp+1})]};
  await refresh(page);await agentRange(page,2,101);
  assert.ok(!writes.some(r=>r.key===orders),'navigation and remote tombstones do not enqueue a save');
  const sent=page.waitForRequest(r=>r.method()==='POST' && r.postDataJSON()?.key===orders);
  await page.getByTitle('إضافة طلبية جديدة',{exact:true}).click();await agentRange(page,1,102);
  assert.equal(await deskNames(page).first().inputValue(),'');assert.equal(await deskRows(page).count(),50);
  const delta=(await sent).postDataJSON().d;assert.equal(delta.length,1);assert.equal(delta[0]._d,1);assert.equal(delta[0].agent,other.agent);
});

test('admin Work Team opens each agent at 50; main COMONDES keeps its own 200 preference', async ctx=>{
  const a=Array.from({length:56},(_,i)=>row(i+1));
  const b=Array.from({length:51},(_,i)=>row(i+101,{agent:'Demo B',livraison:i===0?'Livrée':''}));
  const {page,writes}=await site(ctx,{desktop:true,rows:[...a,...b],seed:{[session]:admin.id,pv_page_size:200}});
  const mainNames=page.locator('.pv-cmd-table td[data-field="nom"] input');await mainNames.first().waitFor();assert.equal(await mainNames.count(),107);
  await page.getByTitle('TEAM',{exact:true}).click();await page.getByRole('button',{name:/Work Team/}).click();
  for(const [name,group] of [[agent.agent,a],['Demo B',b]]) {
    await page.getByText(name,{exact:true}).click();await agentRange(page,1,group.length);assert.equal(await deskRows(page).count(),50);
    await turnAgentPage(page);await agentRange(page,2,group.length);
    assert.deepEqual(await values(deskNames(page)),group.slice(0,-50).reverse().map(o=>o.nom));
    assert.equal(await deskRows(page).locator('td[title*="مقفولة"]').count(),0); // admin retains its role
    await page.getByRole('button',{name:/← 👥 Work Team/}).click();
  }
  await page.locator('.pv-main-nav').getByText('COMONDES',{exact:true}).click();await mainNames.first().waitFor();
  assert.equal(await mainNames.count(),107);assert.equal(await agentNav(page).count(),0);
  assert.equal(await page.evaluate(()=>localStorage.getItem('pv_page_size')),'200');assert.ok(!writes.some(r=>r.key===orders));
});

test('saved Today period is honoured; mobile admin can show history without un-hiding cancelled, draft or deleted rows', async t => {
  const {page} = await site(t,{rows:[row(1),row(2,{_d:1}),row(3,{_del:1}),row(4,{statut:'Annulé'})],seed:{[session]:admin.id,[period]:{period:'today'}}});
  const all = page.getByRole('button',{name:'عرض جميع الفترات'});
  await all.waitFor();
  const box=await all.boundingBox(); assert.ok(box.x>=0 && box.x+box.width<=page.viewportSize().width);
  await all.click();
  await visible(page,'Demo order 1');
  assert.equal(await page.locator('td[data-field="nom"] input').count(),1);
});

test('HTTP error, truncated body with ETag, wrong JSON shape and orphan 304 all retry with a full GET', async t => {
  const bad=[{status:403, json:{ok:false}}, {body:'{"bad":',headers:{etag:'"demo"'}}, {json:{ok:true}}, {status:304}];
  const {page,reads,writes} = await site(t,{onRead:n=>bad[n-1]});
  for (let i=0; i<bad.length; i++) {
    await page.getByRole('button',{name:'عاود المحاولة',exact:true}).waitFor();
    assert.equal(writes.length,0); assert.equal(reads[i].tag,undefined);
    assert.equal(await page.getByPlaceholder('اسم المستخدم').count(),0);
    await refresh(page);
  }
  await page.getByPlaceholder('اسم المستخدم').waitFor();
  assert.equal(reads.at(-1).tag,undefined);
  await refresh(page);
  assert.equal(reads.at(-1).tag,'"demo"');
  assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).length,orders),1);
});

test('explicit empty server list is valid; obsolete empty pending marker does not prevent hydration', async t => {
  const {page,db} = await site(t,{rows:[],seed:{[session]:admin.id,[orders]:[],pv_pending_keys:[orders]}});
  await page.getByText('ما كايناش طلبيات فهاد اللائحة.').waitFor();
  db[orders] = wrap([row(55)]);
  // A changed server version would not yield 304. Mount effects can still
  // be settling; use an explicit new navigation to exercise a new client.
  await page.reload();
  await visible(page,'Demo order 55');
});

test('native quota failure: order list and users both persist, without a memory-only warning', async t => {
  const {page} = await site(t,{quota:true,rows:[row(7)]});
  await login(page,agent); await visible(page,'Demo order 7');
  assert.equal(await page.evaluate(()=>window.PVDevice.checkpoint()),true);
  assert.equal(await page.locator('#pv-sync-badge').getAttribute('data-device'),'ready');
});

test('full localStorage, 2,233 rows: cold sync + two edits across a lost ACK, offline reload and exact replay without clearing phone data', async ctx => {
  const rows=Array.from({length:2233},(_,i)=>row(i+1,{agent:i<2?agent.agent:'Demo B',statut:'Appel-1',
    adresse:'Fixture address '+i, produit:'Sample', ville:'Agadir', originLead:'Leader', remarques:'x'.repeat(620)}));
  let offline=false, release, attempted=0, acknowledged=[];
  const lostAck=new Promise(r=>{release=r});
  const {page,writes,db}=await site(ctx,{rows,quota:'full',onRead:()=>offline?'offline':null,
    onWrite:async(body,db)=>{
      if (offline) return 'offline';
      if(body.key!==orders)return;
      if(!attempted++){await lostAck;return {body:'{'};} // no reliable acknowledgement
      for (const o of body.d) { const i=db[orders].d.findIndex(r=>r.id===o.id); db[orders].d[i]=o; }
      acknowledged.push(body); return {json:{ok:true,t:++db[orders].t}};
    }});
  await login(page,agent);await visible(page,'Demo order 1');
  const fill=await page.evaluate(()=>window.nativeRead('unrelated-filler').length);assert.ok(fill>5000000);
  const pending=['pv_outbox_'+orders,'pv_followup_'+orders];
  try {
    const sent=page.waitForRequest(r=>r.method()==='POST'&&r.postDataJSON()?.key===orders);
    await page.locator('input[value="Demo order 1"]').fill('Edited first');
    const first=(await sent).postDataJSON();assert.deepEqual(first.d.map(o=>o.id),[1]);
    await page.locator('input[value="Demo order 2"]').fill('Edited second');
    await page.waitForFunction(k=>localStorage.getItem(k)==='1',pending[1]);
    assert.equal(await page.evaluate(()=>window.PVDevice.checkpoint()),true);
    assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),pending[0]),first);
    offline=true;release();
    await page.getByText('محفوظ فالهاتف · فانتظار تأكيد السيرفر',{exact:true}).waitFor();
    await page.reload(); // HTML reachable; API is still unavailable, native quota still full
    await page.getByRole('button',{name:'فتح آخر نسخة فهاد الجهاز بلا اتصال'}).click();
    await visible(page,'Edited first');await visible(page,'Edited second');
    assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).length,orders),2233);
    assert.equal(await page.evaluate(k=>window.nativeRead(k),orders),null);
    assert.equal(await page.evaluate(()=>window.nativeRead('unrelated-filler').length),fill);
    assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),pending[0]),first);
    await page.locator('input[value="Edited second"]').fill('Offline second');
    await page.waitForFunction(k=>JSON.parse(localStorage.getItem(k)).some(o=>o.id===2&&o.nom==='Offline second'),orders);
    assert.equal(await page.evaluate(()=>window.PVDevice.checkpoint()),true);
    await page.reload();await page.getByRole('button',{name:'فتح آخر نسخة فهاد الجهاز بلا اتصال'}).click();
    await visible(page,'Edited first');await visible(page,'Offline second');
    offline=false;await refresh(page);
    await page.waitForFunction(k=>!localStorage.getItem('pv_outbox_'+k)&&!window.__pvUnsynced(),orders);
    assert.deepEqual(acknowledged[0],first,'replay exact earlier payload, not the downloaded snapshot');
    assert.ok(acknowledged.some(p=>p.d.some(o=>o.id===2&&o.nom==='Offline second')),'older ACK cannot retire newer edits');
    assert.deepEqual(db[orders].d.slice(0,2).map(o=>o.nom),['Edited first','Offline second']);
    assert.equal(await page.evaluate(()=>window.PVDevice.checkpoint()),true);
    assert.ok(writes.filter(p=>p.key===orders).every(p=>p.delta===1&&p.d.length<=2));
  } finally { release(); }
});

test('aborted device transaction stays red and preserves the old native outbox; only commit makes the migrated copy durable',async ctx=>{
  const edit=row(11,{nom:'Legacy queued edit'}),payload={key:orders,d:[edit],t,ct:t,delta:1,rs:0};
  const packed='PK1|'+JSON.stringify([edit]).replace(/"id":/g,'"#15":').replace(/"nom":/g,'"#21":');
  const {page}=await site(ctx,{quota:'abort',onRead:()=>'offline',seed:{[orders]:packed,[users]:[admin,agent],[session]:agent.id,
    ['ct_'+orders]:t,['ct_'+users]:t,pv_pending_keys:[orders],pv_outbox_keys:[orders],['pv_outbox_'+orders]:payload}});
  await page.getByRole('button',{name:'فتح آخر نسخة فهاد الجهاز بلا اتصال'}).click();await visible(page,'Legacy queued edit');
  await page.getByText('⚠️ ما تحفّظاتش نسخة فالهاتف — خليه مفتوح ومتّصل',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.PVDevice.checkpoint()),false);
  assert.deepEqual(await page.evaluate(k=>JSON.parse(window.nativeRead(k)),'pv_outbox_'+orders),payload);
  assert.equal(await page.evaluate(()=>{window.allowDeviceWrites=true;return window.PVDevice.checkpoint()}),true);
  assert.equal(await page.evaluate(k=>window.nativeRead(k),'pv_outbox_'+orders),null);
  await page.reload();await page.getByRole('button',{name:'فتح آخر نسخة فهاد الجهاز بلا اتصال'}).click();
  await visible(page,'Legacy queued edit');assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)),'pv_outbox_'+orders),payload);
});

test('a malformed persisted outbox is not deleted or replayed as a downloaded order',async ctx=>{
  const {page,writes}=await site(ctx,{seed:{[orders]:[row(8)],[users]:[agent,admin],[session]:agent.id,
    ['ct_'+orders]:t,['ct_'+users]:t,pv_pending_keys:[orders],pv_outbox_keys:[orders],['pv_outbox_'+orders]:'incomplete'}});
  await page.getByText('⚠️ تعديل معلّق ما تقراش — ما تمسحش البيانات',{exact:true}).waitFor();
  await visible(page,'Demo order 8');await refresh(page);
  assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem('pv_outbox_'+k)),orders),'incomplete');
  assert.ok(!writes.some(p=>p.key===orders));
});

test('COMONDES: only the saved tracking code or an empty cell, even for carried, review, queued and failed rows',async ctx=>{
  const id=1796000000000101, epoch='a'.repeat(24);
  const cases=[{livraison:'Expédier vers'}, {dlSent:1}, {dateExp:day}, {_pvRoute:{state:'created'}},
    {tracking:' — ',_pvRoute:{state:'review',reason:'no-num'}}, {tracking:'–',_pvRoute:{state:'waiting',reason:'bad-phone'}},
    {tracking:'-',_pvRoute:{state:'blocked'}}, {tracking:' ',_pvRoute:{state:'queued',epoch}}, {tracking:'00-aB9'}];
  // Identical displayed IDs; neither Num, shipping evidence nor a receipt is a tracking code.
  const rows=cases.map((fields,i)=>row(id+i,{idCmd:'1',statut:'Confirmé',agent:'Meryam',...fields}));
  let mode='',hold='',host;
  const {page,db,writes}=await site(ctx,{rows,seed:{[session]:admin.id},onRead:()=>mode?{json:host,headers:{
    'X-PV-Digylog':mode,'X-PV-Route-Version':'3.3','X-PV-Route-Hold':hold}}:null,
    onWrite:p=>p.action==='digylog_route_work'?{status:503,body:''}:null});host=db;
  const cell=i=>page.locator('tr[data-fill-idx]').filter({has:page.locator(`td[data-field="nom"] input[value="Demo order ${id+i}"]`)}).locator('td[data-field="tracking"]');
  async function checkCells(newCode='') {
    for(let i=0;i<rows.length;i++)assert.equal(await cell(i).innerText(),i===8?'00-aB9':i===7?newCode:'');
    assert.equal(await page.locator('.pv-route-note').count(),0);
  }
  await visible(page,'Demo order '+id);await checkCells();
  mode='off';await refresh(page);await checkCells();
  mode=epoch;hold='http-403';await refresh(page);await checkCells();assert.ok(!writes.some(p=>p.action==='digylog_route_work'));
  const worker=page.waitForResponse(r=>r.request().method()==='POST' && r.request().postDataJSON().action==='digylog_route_work');
  hold='';await refresh(page);assert.equal((await worker).status(),503);await checkCells();
  // Simulate the next authenticated snapshot after verified writeback. No click and no resend to fill it.
  const o=db[orders].d[7];o.tracking='007-mR';o._u=t+1;o._f={tracking:t+1};db[orders].t=t+1;
  await refresh(page);await cell(7).getByRole('button',{name:'007-mR',exact:true}).waitFor();await checkCells('007-mR');
  assert.ok(!writes.some(p=>p.key===orders||p.digylogConfirm||p.action==='digylog_order_status'));
  assert.equal(writes.filter(p=>p.action==='digylog_route_work').length,1,'a failed worker still observes its backoff');
});

test('desktop admin keeps a saved custom period and sees server rows without the mobile card layout', async t => {
  const {page} = await site(t,{desktop:true,seed:{[period]:{period:'custom',from:oldDay,to:oldDay}},rows:[row(8),row(9,{dateCreation:day})]});
  await login(page,admin); await visible(page,'Demo order 8');
  assert.equal(await page.locator('.pv-cmd-table td[data-field="nom"] input').count(),1);
  assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).period,period),'custom');
});

test('COMONDES: Tracking replaces Boutique in place and both filter menus and search use the tracking field', async t => {
  const {page,writes} = await site(t,{desktop:true, seed:{[session]:admin.id}, storesResponse:{status:503,body:''},
    rows:[row(1,{tracking:'00-aB9'}),row(2),row(3,{statut:'Annulé',tracking:'cancelled-only'})]});
  await visible(page,'Demo order 1');
  const table=page.locator('.pv-cmd-table'), cells=table.locator('td[data-field="tracking"]');
  const headings=await table.locator('th span.truncate').allTextContents();
  const at=headings.indexOf('Suivie');
  assert.deepEqual(headings.slice(at,at+3),['Suivie','Tracking','UPSEL']);
  assert.ok(!headings.includes('Boutique'));
  assert.equal(await cells.count(),2);
  const code=cells.getByRole('button',{name:'00-aB9',exact:true});
  const empty=cells.getByRole('button',{name:'Ajouter un numéro de tracking',exact:true});
  await code.waitFor(); await empty.waitFor();
  assert.deepEqual(await code.evaluate(el=>[el.closest('td').previousElementSibling.dataset.field,el.closest('td').nextElementSibling.dataset.field]),['livraison','upsell']);
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await cells.getByRole('button',{name:'Copier le tracking',exact:true}).click();
  await page.getByText('تم نسخ رقم التتبع',{exact:true}).waitFor();
  assert.ok(!writes.some(req=>req.action==='digylog_order_status'),'Copy must not contact the carrier');
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'00-aB9');
  const search=page.getByPlaceholder('بحث...',{exact:true});
  await search.fill('aB9'); await empty.waitFor({state:'detached'}); await code.waitFor();
  await search.fill(''); await empty.waitFor();
  await table.getByTitle('فلتر Tracking (بحال Google Sheets)').click();
  await page.getByRole('checkbox',{name:/00-aB9/}).uncheck();
  await page.getByRole('button',{name:'تم ✓',exact:true}).click();
  assert.equal(await code.count(),0); assert.equal(await empty.count(),1);
  await page.getByTitle('إيقاف كل الفلاتر والرجوع لكل الطلبيات').click();
  await page.getByRole('button',{name:/Create Filter/}).click();
  await page.getByRole('button',{name:/إضافة شرط/}).click();
  await page.locator('select').filter({has:page.locator('option[value="tracking"]')}).selectOption('tracking');
  await page.getByPlaceholder('اكتب القيمة...').fill('00-a');
  await empty.waitFor({state:'detached'}); await code.waitFor();
  // The other route sharing the renderer still has its old Boutique column.
  await page.getByText('CMD Annuler',{exact:true}).click();
  await visible(page,'Demo order 3');
  await table.getByText('Boutique',{exact:true}).waitFor();
  await table.getByText('Erreur de chargement',{exact:true}).waitFor();
  assert.equal(await cells.count(),0);
  assert.ok(!writes.some(req=>req.key===orders),'Copying and filtering must not edit orders');
});

test('phone admin: Tracking stays with its order when paging all 2,202 historical orders', async t => {
  const code=id=>'T'+String(id).padStart(8,'0');
  const rows=Array.from({length:2202},(_,i)=>row(i+1,{tracking:code(i+1)}));
  const {page,writes}=await site(t,{rows,seed:{[session]:admin.id,pv_page_size:50}});
  const cells=page.locator('.pv-cmd-table td[data-field="tracking"]');
  await page.getByText('1 / 45',{exact:true}).waitFor(); assert.equal(await cells.count(),50);
  await page.getByTitle('الصفحة الأخيرة',{exact:true}).click();
  await page.getByText('45 / 45',{exact:true}).waitFor(); assert.equal(await cells.count(),2);
  for(const cell of await cells.all()) {
    const name=await cell.evaluate(el=>el.parentNode.querySelector('td[data-field="nom"] input').value);
    const id=Number(name.replace('Demo order ',''));
    assert.equal(await cell.locator('.pv-track-link').innerText(),code(id));
  }
  await page.getByPlaceholder('بحث...',{exact:true}).fill(code(1101));
  await visible(page,'Demo order 1101'); assert.equal(await cells.count(),1);
  assert.ok(!writes.some(req=>req.key===orders));
});

test('phone: click opens only the selected parcel, handles late responses and refreshes without changing CRM', async t=>{
  const action='digylog_order_status', calls=[]; let release;
  const gate=new Promise(resolve=>{release=resolve});
  const {page,writes,db}=await site(t,{seed:{[session]:admin.id},rows:[row(1,{tracking:'A-01'}),row(2,{tracking:'A-02',livraison:'Expédier vers'})],
    async onWrite(body){
      if(body.action!==action)return;
      calls.push(body);const n=calls.length;
      if(n===1)await gate;
      const status=n===1?'Reportée':n===2?'En cours de livraison':'Retournée';
      return {json:{ok:true,order:{tracking:body.tracking,status,source:'infos',updatedAt:day,location:'Hub Démo',history:[
        {status,date:day,location:'Hub Démo'},{status:'Reçu',date:oldDay,location:'Hub A'}],historyIssue:''}}};
    }});
  await visible(page,'Demo order 2'); const snapshot=structuredClone(db[orders]); assert.equal(calls.length,0);
  const table=page.locator('.pv-cmd-table'), dialog=page.getByRole('dialog');
  const req=page.waitForRequest(r=>r.method()==='POST'&&r.postDataJSON()?.action===action);
  try {
    await table.getByRole('button',{name:'A-01',exact:true}).click(); await dialog.getByRole('status').waitFor();
    assert.ok((await req).headers()['x-sync-token']);
    await dialog.getByRole('button',{name:'Fermer le suivi'}).click();
    await table.getByRole('button',{name:'A-02',exact:true}).click();
    await dialog.getByText('En cours de livraison',{exact:true}).first().waitFor();
  } finally { release(); }
  assert.equal(await dialog.getByRole('heading',{level:2}).textContent(),'A-02');
  assert.equal(await dialog.getByRole('listitem').count(),2);
  await dialog.getByRole('button',{name:'تحديث التتبّع'}).click();
  await dialog.getByText('Retournée',{exact:true}).first().waitFor();
  assert.equal(await dialog.getByText('Reportée',{exact:true}).count(),0);
  await page.keyboard.press('Escape');await dialog.waitFor({state:'detached'});
  assert.deepEqual(calls,[{action,orderId:1,tracking:'A-01'},{action,orderId:2,tracking:'A-02'},{action,orderId:2,tracking:'A-02'}]);
  assert.deepEqual(db[orders],snapshot);assert.ok(!writes.some(r=>r.key===orders));
});

test('old backend, carrier auth, and partial history have different messages (never fall back to CRM status)',async t=>{
  const replies=[{json:{ok:true,skipped:'digylog-disconnected'}},{status:502,json:{ok:false,err:'carrier-auth'}},
    {json:{ok:true,order:{tracking:'A-03',status:'Injoignable',history:[],historyIssue:'carrier-busy'}}}];
  const {page,writes}=await site(t,{desktop:true,rows:[row(3,{tracking:'A-03',livraison:'Livrée'})],seed:{[session]:admin.id},
    onWrite:r=>r.action==='digylog_order_status'?replies.shift():null});
  await page.locator('.pv-cmd-table').getByRole('button',{name:'A-03',exact:true}).click();
  const dlg=page.getByRole('dialog'), retry=dlg.getByRole('button',{name:'تحديث التتبّع'});
  await dlg.getByText(/نسخة api.php/).waitFor();await retry.click();
  await dlg.getByText(/401\/403/).waitFor();assert.equal(await dlg.getByText('Livrée',{exact:true}).count(),0);
  await retry.click(); await dlg.getByText('Injoignable',{exact:true}).waitFor();await dlg.getByText(/429/).waitFor();
  assert.ok(!writes.some(r=>r.key===orders));
});

test('phone: a blank Tracking cell is editable; pencil, cancel and save touch only the chosen order and field', async t => {
  // A published order already has its Waiting CMD exit date. Without it the
  // original CRM's unrelated legacy migration adds audit fields on first edit.
  const rows=[row(1,{tracking:'A-01',statut:'Confirmé',livraison:'Livrée',waitingExitedDate:oldDay}),row(2)];
  const {page,writes}=await site(t,{seed:{[session]:admin.id},rows,onWrite(body,db){
    if(body.key===orders) {
      const changed=new Map(body.d.map(o=>[o.id,o]));
      db[orders]=wrap(db[orders].d.map(o=>changed.get(o.id)??o));
      return {json:{ok:true,t:Date.now()}};
    }
  }});
  await visible(page,'Demo order 1');
  const cell=id=>page.locator('tr[data-fill-idx]').filter({has:page.locator(`td[data-field="nom"] input[value="Demo order ${id}"]`)}).locator('td[data-field="tracking"]');
  const filled=cell(1), blank=cell(2);
  const editor=page.getByRole('textbox',{name:'Numéro de tracking'});
  await filled.getByRole('button',{name:'Modifier le tracking'}).click();
  assert.equal(await editor.inputValue(),'A-01');
  await editor.fill('do-not-save'); await editor.press('Escape');
  await filled.getByRole('button',{name:'A-01',exact:true}).waitFor();
  assert.ok(!writes.some(req=>req.key===orders));
  const save=async (key,id,code)=>{
    const req=page.waitForRequest(r=>r.method()==='POST'&&r.postDataJSON()?.key===orders);
    await editor.press(key);
    const delta=(await req).postDataJSON();
    assert.ok(delta.delta);assert.equal(delta.d.length,1);
    const [o]=delta.d;assert.equal(o.id,id);assert.equal(o.tracking,code);
    assert.deepEqual(Object.keys(o._f),['tracking']);
    assert.equal(o.nom,`Demo order ${id}`);assert.equal(o.agent,agent.agent);
    assert.equal(o.statut,rows[id-1].statut||'');assert.equal(o.livraison,rows[id-1].livraison||'');
    assert.ok(!Object.hasOwn(o,'boutique'));
  };
  await blank.getByRole('button',{name:'Ajouter un numéro de tracking',exact:true}).click();
  await editor.fill(' 0007-b '); await save('Enter',2,'0007-b');
  await blank.getByRole('button',{name:'0007-b',exact:true}).waitFor();
  await filled.getByRole('button',{name:'Modifier le tracking'}).click();
  await editor.fill('A-02'); await save('Tab',1,'A-02');
  await page.reload(); await visible(page,'Demo order 2');
  await filled.getByRole('button',{name:'A-02',exact:true}).waitFor();
  await blank.getByRole('button',{name:'0007-b',exact:true}).waitFor();
});

test('offline warm start: protect the queued order; a truncated write ACK is not success; reconcile with new remote rows', async context => {
  const edit = row(1,{nom:'Unsynced fixture',_u:t+1,_f:{nom:t+1}});
  const delta = {key:orders,d:[edit],delta:1,t:t+1,ct:t+1,rs:0};
  let offline = true, attempts = 0;
  const {page,reads,writes} = await site(context,{rows:[row(1),row(2)], seed:{[orders]:[edit],[users]:[admin,agent],
    ['ct_'+orders]:t,['ct_'+users]:t,[session]:agent.id,pv_pending_keys:[orders],pv_outbox_keys:[orders],['pv_outbox_'+orders]:delta},
    onRead:()=> offline ? 'offline' : null,
    onWrite:(body,db)=>{
      if(body.key!==orders)return;
      if(++attempts===1)return {body:'{'};
      db[orders].d=[edit,row(2)];return {json:{ok:true,t:t+1}};
    }});
  await page.getByRole('button',{name:'فتح آخر نسخة فهاد الجهاز بلا اتصال'}).click();
  await visible(page,'Unsynced fixture');
  assert.equal(writes.length,0);
  offline=false; await refresh(page);
  await page.waitForFunction(()=>document.querySelector('#pv-sync-badge').textContent.includes('فانتظار تأكيد السيرفر'));
  assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem('pv_outbox_'+k)),orders),delta);
  await visible(page,'Demo order 2');
  await visible(page,'Unsynced fixture');
  assert.equal(attempts,2);
  assert.equal(reads.at(-1).tag,undefined);
  assert.equal(await page.evaluate(k=>localStorage.getItem('pv_outbox_'+k),orders),null);
});


test('public ZIP runs offline, rejects the wrong file, and produces exactly the private uploadable HTML', async t => {
  const pub = path.join(root, 'downloads/paraveda-mobile-fix.zip');
  assert.equal(execFileSync('unzip', ['-Z1',pub], {encoding:'utf8'}), 'START.html\npv-cache-guard.js\n');
  assert.ok(badge.equals(unzip(pub,'pv-cache-guard.js')));
  const file = path.join(temp,'START.html');
  const installer = unzip(pub,'START.html');
  assert.equal(/\b[0-9a-f]{48}\b|password:"[^"\n]+"|"0[567]\d{8}"/.test(installer.toString()),false);
  writeFileSync(file,installer);
  const ctx = await browser.newContext({offline:true, acceptDownloads:true});
  t.after(()=>ctx.close());
  const page=await ctx.newPage();
  const network=[];page.on('request',r=>{if(/^https?:/.test(r.url()))network.push(r.url())});
  await page.goto(pathToFileURL(file).href);
  const input=page.locator('#source');
  await input.setInputFiles({name:'wrong.html',mimeType:'text/html',buffer:Buffer.from('<html></html>')});
  await page.getByText(/هاد الملف ماشي النسخة/).waitFor();
  assert.equal(await page.locator('#download').isVisible(),false);
  const original=unzip(path.join(root,'public_html1.zip'),'public_html/index.html');
  await input.setInputFiles({name:'index.html',mimeType:'text/html',buffer:original});
  const [download]=await Promise.all([page.waitForEvent('download'),page.locator('#download').click()]);
  assert.equal(download.suggestedFilename(),'index.html');
  assert.ok(readFileSync(await download.path()).equals(mobileHtml),'Original mobile installer still produces the mobile-only build');
  assert.deepEqual(network,[]);
});

// v3.3 boot regression. Test persistent profiles with *different* stores;
// clean-context quota tests alone can't see this production failure path.
const orderBox='pv_outbox_'+orders, deviceMarker='pv_device_db:pv-crm-device-v1:/crm/';
const deltaFor=o=>({key:orders,t:t+1,ct:t+1,rs:0,delta:1,d:[o]});
const queued=o=>({[orders]:[o],pv_pending_keys:[orders],pv_outbox_keys:[orders],[orderBox]:deltaFor(o)});
const deviceValue=(page,key)=>page.evaluate(async k=>{
  const open=indexedDB.open('pv-crm-device-v1:/crm/');const d=await new Promise((r,j)=>{open.onsuccess=()=>r(open.result);open.onerror=j});
  try { const req=d.transaction('kv').objectStore('kv').get(k);return await new Promise((r,j)=>{req.onsuccess=()=>r(req.result??null);req.onerror=j}); } finally {d.close()}
},key);
for(const [fault,mode] of [['open','native'],['channel','indexeddb']]) {
  test(`v3.3.1: ${fault} denial on a new device no longer blocks normal login, edit or ACK`,async ctx=>{
    const {page,db}=await site(ctx,{fault,onWrite:p=>{if(p.key===orders){db[orders]={d:p.d,t:t+1};return {json:{ok:true,t:t+1}}}}});
    await login(page,agent);await visible(page,'Demo order 1');assert.equal(await page.evaluate(()=>window.PVDevice.mode),mode);
    const saved=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON()?.key===orders);
    await page.locator('input[value="Demo order 1"]').fill('Edit after storage failure');assert.equal((await saved).status(),200);
    await page.waitForFunction(()=>!window.__pvUnsynced());assert.equal(await page.evaluate(()=>window.PVDevice.checkpoint()),true);
    await page.reload();await visible(page,'Edit after storage failure');
  });
}

test('v3.3.1: stale clean PK1 + IndexedDB split waits for the server, neither merges nor posts an old row, remains editable',async ctx=>{
  const a=row(51,{nom:'Stale native',_u:t+99999}),b=row(52,{nom:'Stale IDB',_u:t+99999});
  const packed='PK1|'+JSON.stringify([a]).replace('"id":','"#15":');let release;const pause=new Promise(r=>{release=r});
  const {page,writes}=await site(ctx,{seed:{[session]:admin.id,[orders]:packed,['ct_'+orders]:t+10000},
    deviceSeed:{[orders]:[b],['ct_'+orders]:t+15000},onRead:n=>n===1?pause:null});
  try {
    await page.getByText('كنحمّلو الطلبيات من السيرفر…',{exact:true}).waitFor();
    assert.equal(await page.evaluate(k=>window.nativeRead(k),orders),packed);assert.equal(await deviceValue(page,orders),JSON.stringify([b]));
    assert.equal(writes.length,0);
  } finally {release()}
  await visible(page,'Demo order 1');assert.deepEqual(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).map(o=>o.id),orders),[1]);
  assert.ok(!writes.some(p=>p.key===orders));assert.equal(await page.evaluate(()=>window.PVDevice.checkpoint()),true);
  assert.deepEqual(await deviceValue(page,'@pv-device/order-copies/v1/0'),{nativeOrders:packed,deviceOrders:JSON.stringify([b])});
  assert.ok(!(await page.evaluate(()=>window.PVDevice.keys())).some(k=>k.startsWith('@pv-device/')));
  const sent=page.waitForRequest(r=>r.method()==='POST'&&r.postDataJSON()?.key===orders);
  await page.locator('input[value="Demo order 1"]').fill('Normal edit');assert.deepEqual((await sent).postDataJSON().d.map(o=>o.id),[1]);
});

for(const side of ['native','idb']) test(`v3.3.1: ${side} owns the only pending edit; replay that payload without sending the stale cache`,async ctx=>{
  const edit=row(1,{nom:'Owned offline edit',_u:t+1,_f:{nom:t+1}}), other={[orders]:[row(99,{nom:'Stale fixture',_u:t+5000})],pv_pending_keys:[],pv_outbox_keys:[]};
  const source=queued(edit),posts=[];
  const {page}=await site(ctx,{seed:{[session]:agent.id,...(side==='native'?source:other)},deviceSeed:side==='idb'?source:other,
    onWrite:(body,db)=>{if(body.key===orders){posts.push(body);db[orders]={t:t+1,d:[edit,row(2)]};return {json:{ok:true,t:t+1}}}}});
  await visible(page,'Owned offline edit');await visible(page,'Demo order 2');
  assert.deepEqual(posts,[source[orderBox]]);assert.equal(await page.evaluate(k=>localStorage.getItem(k),orderBox),null);
});

test('v3.3.1: competing queues survive sign-in to protected server view; no POST, no data for another agent or deleted account',async ctx=>{
  const a=queued(row(1,{nom:'Native pending'})),b=queued(row(1,{nom:'DB pending'}));
  const {page,writes,reads,db}=await site(ctx,{seed:{[session]:admin.id,...a},deviceSeed:b,rows:[row(1),row(2,{agent:'Demo B'}),row(3,{_d:1}),row(4,{_del:1})]});
  const panel=page.locator('#pv-protected-orders');await panel.getByText('تشخيص: two-queues').waitFor();
  assert.equal(reads.length,0);assert.equal(await panel.getByText('Demo order 1').count(),0);
  async function enter(u,pw) {await panel.getByPlaceholder('اسم المستخدم').fill(u);await panel.getByPlaceholder('كلمة المرور').fill(pw);await panel.getByRole('button',{name:'دخول للقراءة فقط'}).click()}
  db[users].d.push({...agent,id:80,username:'removed',_del:1});
  await enter('removed',agent.password);await panel.getByText('اسم المستخدم أو كلمة المرور غير صحيحين.').waitFor();
  await enter(agent.username,agent.password);await panel.getByRole('cell',{name:'Demo order 1'}).waitFor();
  assert.equal(await panel.locator('tbody tr').count(),1);assert.equal(await panel.getByText('Demo order 2').count(),0);
  await panel.getByRole('button',{name:'تسجيل الخروج'}).click();await enter(admin.username,admin.password);
  await panel.getByRole('cell',{name:'Demo order 2'}).waitFor();assert.equal(await panel.locator('tbody tr').count(),2);
  assert.ok(reads.every(r=>r.authenticated));assert.deepEqual(writes,[]);
  assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(r=>new URL(r.name).pathname.endsWith('/push.js'))),false);
  for(const k of Object.keys(a)){assert.equal(await page.evaluate(k=>window.nativeRead(k),k),JSON.stringify(a[k]));assert.equal(await deviceValue(page,k),JSON.stringify(b[k]));}
  assert.equal(await page.evaluate(()=>window.__pvStorageOK),false);
});

for(const fault of ['read','storage']) test(`v3.3.1: ${fault} with a hidden pre-existing DB (no native sentinel) does not erase work; retry restores exact outbox`,async ctx=>{
  const edit=row(1,{nom:'Recover after retry',_u:t+1,_f:{nom:t+1}}),source=queued(edit), sent=[];
  const {page,writes}=await site(ctx,{fault,seed:{[session]:agent.id},deviceSeed:source,onWrite:(p,db)=>{
    if(p.key===orders){db[orders]={t:t+1,d:[edit]};sent.push(p);return {json:{ok:true,t:t+1}}}
  }});
  const panel=page.locator('#pv-protected-orders');await panel.getByRole('button',{name:'دخول للقراءة فقط'}).waitFor({timeout:12000});
  await panel.getByPlaceholder('اسم المستخدم').fill(agent.username);await panel.getByPlaceholder('كلمة المرور').fill(agent.password);
  await panel.getByRole('button',{name:'دخول للقراءة فقط'}).click();await panel.getByRole('cell',{name:'Demo order 1'}).waitFor();
  assert.deepEqual(writes,[]);assert.equal(await page.evaluate(k=>window.nativeRead(k),deviceMarker),null);
  await page.evaluate(()=>sessionStorage.setItem('allowDevice','1'));
  await panel.getByRole('button',{name:'عاود فتح CRM العادي'}).click();await visible(page,'Recover after retry');
  await page.waitForFunction(()=>window.PVDevice && !window.__pvUnsynced());assert.deepEqual(sent,[source[orderBox]]);
});

for (const [reason, seed, loaded, fault] of [
  ['hold-failed',{[orders]:[row(91)]},{[orders]:[row(92)]},'hold'] // even the precautionary copy was denied
]) test(`v3.3.1: ${reason} (${fault||Object.keys(seed).length}) preserves originals; offline protected login never falls back to a cached user`,async ctx=>{
  let offline=true;
  const {page,writes}=await site(ctx,{fault,seed:{[session]:admin.id,[users]:[admin],...seed},deviceSeed:loaded,onRead:()=>offline?'offline':null});
  const panel=page.locator('#pv-protected-orders');await panel.getByText('تشخيص: '+reason).waitFor();
  await panel.getByPlaceholder('اسم المستخدم').fill(admin.username);await panel.getByPlaceholder('كلمة المرور').fill(admin.password);
  await panel.getByRole('button',{name:'دخول للقراءة فقط'}).click();await panel.getByText(/ما وصلاتش نسخة صحيحة/).waitFor();assert.equal(await panel.locator('table').count(),0);
  offline=false;await panel.getByRole('button',{name:'دخول للقراءة فقط'}).click();await panel.getByRole('cell',{name:'Demo order 1'}).waitFor();
  assert.deepEqual(writes,[]);
  for (const [k,v] of Object.entries(seed)) assert.equal(await page.evaluate(k=>window.nativeRead(k),k),JSON.stringify(v));
  for (const [k,v] of Object.entries(loaded||{})) assert.equal(await deviceValue(page,k),JSON.stringify(v));
});

const entryMarker='@pv-entry/v1/'+encodeURIComponent('/crm/');
for (const [reason,fault,desktop,oldNative,oldDB] of [
  ['incomplete-queue',null,true,{pv_pending_keys:[orders]},{[orders]:[row(92)]}],
  ['incomplete-queue',null,false,{...queued(row(91)),[orderBox]:deltaFor(row(99))},{[orders]:[row(92)]}],
  ['db-unavailable','unknown',false,{},queued(row(91))], // unavailable open + no reliable databases() + hidden work
  ['db-unavailable','open',true,{[deviceMarker]:'1'},queued(row(91))]
]) test(`v3.7.1 regular sign-in: ${reason} (${desktop?'table':'cards'}), edit and reopen without ever replaying or modifying held work`,async ctx=>{
  const ghost={...admin,id:88,username:'cached-only'};
  const seed={...oldNative,[users]:[ghost],[session]:ghost.id};
  let state='offline',writeCount=0;
  // The legacy grid derives display-only waitingExited fields for confirmed
  // rows. Opening/editing one row must not republish historical rows (or
  // another agent's rows) just because those fields are absent on the server.
  const rows=Array.from({length:54},(_,i)=>row(i+1,i%3?{statut:'Confirmé',ville:' Rabat  ',dateConfirmation:oldDay}:{}));
  rows.push(row(77,{agent:'Demo B',statut:'Confirmé'}));
  const {page,db,writes}=await site(ctx,{desktop,seed,deviceSeed:oldDB,fault,rows,
    onRead:()=>state==='offline'?'offline':state==='invalid'?{json:{ok:true}}:null,
    onWrite(p,server){if(p.key===orders){writeCount++;const id=p.d[0].id;server[orders]={t:t+writeCount,d:server[orders].d.map(o=>o.id===id?p.d[0]:o)};return {json:{ok:true,t:t+writeCount}}}}
  });
  const retry=page.getByRole('button',{name:'عاود المحاولة',exact:true});await retry.waitFor();
  assert.equal(await page.locator('#pv-protected-orders').count(),0);assert.equal(await page.locator('form').count(),0);
  assert.equal(await page.getByText('فتح آخر نسخة فهاد الجهاز بلا اتصال').count(),0);
  assert.equal(await page.evaluate(k=>window.nativeRead(k),entryMarker),null);
  state='invalid';await refresh(page);await retry.waitFor();assert.equal(await page.locator('form').count(),0);
  state='online';await retry.click();await page.getByPlaceholder('اسم المستخدم').waitFor();
  assert.equal(await page.evaluate(()=>window.PVDevice.entry),reason);assert.equal(await page.evaluate(k=>window.nativeRead(k),entryMarker),reason);
  assert.equal(await deskRows(page).count(),0);assert.deepEqual(writes,[]);
  await login(page,ghost);await page.getByPlaceholder('اسم المستخدم').waitFor();
  assert.equal(await agentNav(page).count(),0);
  await login(page,agent);await agentRange(page,1,54);await turnAgentPage(page);await agentRange(page,2,54);
  const names=desktop?deskNames(page):page.getByPlaceholder('Nom & Prénom');assert.equal(await names.count(),4);
  const save=page.waitForResponse(r=>r.request().method()==='POST'&&r.request().postDataJSON()?.key===orders);
  await names.last().fill('Saved from regular CRM');await save;await page.waitForFunction(()=>!window.__pvUnsynced());
  assert.ok(await page.evaluate(()=>window.PVDevice.checkpoint()));
  assert.deepEqual(writes.filter(p=>p.key===orders).map(p=>p.d.map(o=>[o.id,o.nom])),[[[1,'Saved from regular CRM']]]);
  assert.equal(db[orders].d.length,55);assert.equal(db[orders].d.find(o=>o.id===1).nom,'Saved from regular CRM');
  // Original DB opens again. A reload must not reelect stale orders/session/intent.
  await page.evaluate(()=>sessionStorage.setItem('allowDevice','1'));await page.reload();await agentRange(page,1,54);
  await turnAgentPage(page);await visible(page,'Saved from regular CRM');assert.equal(writeCount,1);
  for(const [k,v] of Object.entries(seed))if(k!==session)assert.equal(await page.evaluate(k=>window.nativeRead(k),k),JSON.stringify(v));
  assert.equal(await page.evaluate(k=>window.nativeRead(k),session),null,'old standalone sheets cannot inherit the cached administrator');
  for(const [k,v] of Object.entries(oldDB))assert.equal(await deviceValue(page,k),JSON.stringify(v));
});

for (const fault of ['open','stalled-open']) test(`v3.7.1 ${fault}: no online claim while disconnected; retry can recover the original provable outbox`,async ctx=>{
  const edit=row(1,{nom:'Held before promotion',_u:t+1,_f:{nom:t+1}}),source=queued(edit),sent=[];let offline=true;
  const {page,writes}=await site(ctx,{fault,seed:{[session]:agent.id},deviceSeed:source,onRead:()=>offline?'offline':null,onWrite:(p,db)=>{
    if(p.key===orders){db[orders]={t:t+1,d:[edit]};sent.push(p);return {json:{ok:true,t:t+1}}}
  }});
  await page.getByRole('button',{name:'عاود المحاولة',exact:true}).waitFor({timeout:13000});
  assert.equal(await page.evaluate(k=>window.nativeRead(k),entryMarker),null);assert.deepEqual(writes,[]);
  offline=false;await page.evaluate(()=>sessionStorage.setItem('allowDevice','1'));await page.reload();await visible(page,'Held before promotion');
  await page.waitForFunction(()=>window.PVDevice && !window.__pvUnsynced());assert.deepEqual(sent,[source[orderBox]]);
  assert.equal(await page.evaluate(k=>window.nativeRead(k),entryMarker),null);
});

test('v3.7.1 native workspace: 2,233 orders, lost ACK and later edit survive a disconnected reload in one small checkpoint',async ctx=>{
  const rows=Array.from({length:2233},(_,i)=>row(i+1,{agent:i<2?agent.agent:'Demo B',statut:i<2?'':'Confirmé',remarques:'x'.repeat(2900)}));
  const old=queued(row(99,{nom:'Never replay this'}));let offline=false,release,n=0;const ack=[],lost=new Promise(r=>release=r);
  const {page,db}=await site(ctx,{rows,deviceSeed:old,fault:'unknown',onRead:()=>offline?'offline':null,onWrite:async(p,server)=>{
    if(offline)return 'offline';if(p.key!==orders)return;
    if(n++===0){await lost;return {body:'{'};}
    const changed=new Map(p.d.map(o=>[o.id,o]));server[orders]={d:server[orders].d.map(o=>changed.get(o.id)||o),t:server[orders].t+1};ack.push(p);return {json:{ok:true,t:server[orders].t}};
  }});
  await login(page,agent);await visible(page,'Demo order 1');
  const req=page.waitForRequest(r=>r.method()==='POST'&&r.postDataJSON().key===orders);
  try {
    await page.locator('input[value="Demo order 1"]').fill('First new work');const first=(await req).postDataJSON();
    await page.locator('input[value="Demo order 2"]').fill('Later new work');
    await page.waitForFunction(k=>localStorage.getItem('pv_followup_'+k)==='1',orders);
    assert.ok(await page.evaluate(()=>window.PVDevice.checkpoint()));
    const frame=await page.evaluate(k=>window.nativeRead(k+':@work'),entryMarker);assert.ok(frame.length<50000);
    const data=new Map(JSON.parse(frame).items);assert.deepEqual(JSON.parse(data.get(orders)).map(o=>o.id).sort(),[1,2]);
    assert.deepEqual(JSON.parse(data.get(orderBox)),first);assert.equal(await page.evaluate(k=>window.nativeRead(k),orders),null);
    offline=true;release();await page.getByText('محفوظ فالهاتف · فانتظار تأكيد السيرفر',{exact:true}).waitFor();
    await page.reload();await page.getByRole('button',{name:'عاود المحاولة',exact:true}).waitFor();
    assert.equal(await page.locator('form,tbody tr').count(),0);assert.equal(await page.getByText('فتح آخر نسخة فهاد الجهاز بلا اتصال').count(),0);
    db[orders].d.push(row(5500,{nom:'Remote arrival'}));offline=false;await refresh(page);await visible(page,'Remote arrival');
    await page.waitForFunction(k=>!localStorage.getItem('pv_outbox_'+k)&&!window.__pvUnsynced(),orders);
    assert.deepEqual(ack[0],first);assert.deepEqual(ack.map(p=>p.d.map(o=>o.id)),[[1],[2]]);
    assert.deepEqual(db[orders].d.slice(0,2).map(o=>o.nom),['First new work','Later new work']);
    assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).length,orders),2234);
    assert.ok(await page.evaluate(()=>window.PVDevice.checkpoint()));
    assert.deepEqual(JSON.parse(await page.evaluate(k=>window.nativeRead(k+':@work'),entryMarker)).items,[]);
  } finally {release()}
});

for(const mode of ['db-unavailable','incomplete-queue']) test(`v3.7.1 admin reader follows the signed-in workspace, not a held admin (${mode})`,async ctx=>{
  const fault=mode==='db-unavailable'?'unknown':null;
  const {page,writes}=await site(ctx,{fault,seed:{[session]:admin.id,[users]:[admin,agent],pv_pending_keys:[orders]},deviceSeed:{[orders]:[row(99)]}});
  await login(page,agent);await visible(page,'Demo order 1');await page.evaluate(()=>window.PVDevice.checkpoint());
  assert.equal(await page.evaluate(k=>window.nativeRead(k),session),String(agent.id)); // live agent, not held admin, in legacy sheets
  await page.goto(origin+'digylog-admin.html?suivie=1');await page.locator('#load').getByText(/حساب الأدمين/).waitFor();
  const action=p=>p.action==='digylog_suivie';assert.equal(writes.filter(action).length,0);
  await page.goto(origin);await visible(page,'Demo order 1');await page.getByTitle('تسجيل الخروج من الحساب').click();await login(page,admin);
  const link=page.getByRole('link',{name:'Digylog',exact:true});await link.waitFor();await page.evaluate(()=>window.PVDevice.checkpoint());
  const get=page.waitForRequest(r=>r.method()==='POST'&&action(r.postDataJSON()));await page.goto(origin+'digylog-admin.html?suivie=1');
  const payload=(await get).postDataJSON();assert.equal(payload.op,'view');assert.equal(payload.adminId,admin.id);
});

test('v3.7.1 full native quota: an incomplete split can pin a writable IDB without evicting any site data',async ctx=>{
  const {page}=await site(ctx,{quota:'full',seed:{pv_pending_keys:[orders]},deviceSeed:{[orders]:[row(92)]}});
  await login(page,agent);await visible(page,'Demo order 1');assert.equal(await page.evaluate(()=>window.PVDevice.entry),'incomplete-queue');
  assert.ok(await page.evaluate(()=>{const before=Number(sessionStorage.getItem('filler-length'));return before>0 && window.nativeRead('unrelated-filler').length===before}));
  await page.reload();await visible(page,'Demo order 1');assert.equal(await page.evaluate(()=>window.PVDevice.mode),'indexeddb');
  assert.equal(await page.evaluate(()=>window.nativeRead('pv_pending_keys')),JSON.stringify([orders]));
  assert.deepEqual(JSON.parse(await deviceValue(page,orders)),[row(92)]);
});

for (const [fault,quota,choice] of [['deny-new-db',false,'incomplete-native'],['deny-original','full','db-separate']])
  test(`v3.7.1 can use the other writable store at first entry (${choice}), never rotate an active queue`,async ctx=>{
    const {page}=await site(ctx,{fault,quota,seed:{pv_pending_keys:[orders]},deviceSeed:{[orders]:[row(99)]}});
    await login(page,agent);await visible(page,'Demo order 1');assert.equal(await page.evaluate(()=>window.PVDevice.entry),choice);
    await page.evaluate(()=>window.PVDevice.checkpoint());await page.reload();await visible(page,'Demo order 1');
    assert.equal(await page.evaluate(()=>window.PVDevice.entry),choice);assert.equal(await page.evaluate(()=>window.nativeRead('pv_pending_keys')),JSON.stringify([orders]));
  });

test('v3.7.1 pinned DB temporarily blocked: hold the new outbox as well as both originals, recover exactly the new edit when it reopens',async ctx=>{
  let drop=true;const posts=[];
  const {page}=await site(ctx,{seed:{pv_pending_keys:[orders]},deviceSeed:{[orders]:[row(94)]},onWrite:(p,db)=>{
    if(p.key!==orders)return;posts.push(p);if(drop)return 'offline';db[orders]={d:p.d,t:t+1};return {json:{ok:true,t:t+1}};
  }});
  await login(page,agent);await visible(page,'Demo order 1');const sent=page.waitForRequest(r=>r.method()==='POST'&&r.postDataJSON().key===orders);
  await page.locator('input[value="Demo order 1"]').fill('New held edit');const first=(await sent).postDataJSON();
  await page.getByText('محفوظ فالهاتف · فانتظار تأكيد السيرفر',{exact:true}).waitFor();
  await page.addInitScript(()=>{if(sessionStorage.getItem('block-pinned')){const open=IDBFactory.prototype.open;IDBFactory.prototype.open=function(n,...args){if(n.startsWith('pv-crm-entry-v1:'))throw Error('Denied');return open.call(this,n,...args)}}});
  await page.evaluate(()=>sessionStorage.setItem('block-pinned','1'));await page.reload();
  await page.locator('#pv-protected-orders').getByText('تشخيص: entry-unavailable').waitFor();
  assert.equal(await page.evaluate(k=>window.nativeRead(k),entryMarker),'incomplete-queue');assert.deepEqual(posts,[first]);
  await page.evaluate(()=>sessionStorage.removeItem('block-pinned'));drop=false;await page.getByRole('button',{name:'عاود فتح CRM العادي'}).click();
  await visible(page,'New held edit');await page.waitForFunction(()=>!window.__pvUnsynced());assert.deepEqual(posts,[first,first]);
  assert.deepEqual(JSON.parse(await deviceValue(page,orders)),[row(94)]);
});

// The new column is a projection of each visible order, not a lookup by the
// displayed row number, phone, shop or idCmd. Check both sides of the responsive UI.
for (const desktop of [true,false]) test(`v3.8 agent Tracking ${desktop?'table':'cards'}: selected order only, same blue link and copy, no write permission`,async ctx=>{
  const me=desktop?agent:{...agent,id:31,username:'other-desk',agent:'Demo B'};
  const other=desktop?'Demo B':agent.agent;
  const rows=Array.from({length:54},(_,i)=>row(i+1,{idCmd:'1',agent:me.agent,tracking:i===1?' 001-mR ':i===2?'–':i===3?'DRAFT-04':'',_d:i===3?1:0,livraison:i===1?'Livrée':''}));
  rows.push(row(91,{agent:other,tracking:'NOT-MINE'}),row(92,{agent:me.agent,tracking:'REMOVED',_del:1}));
  const accounts=desktop?[admin,agent]:[admin,agent,me];const action='digylog_order_status';
  const {page,writes,db}=await site(ctx,{desktop,rows,accounts,onWrite:p=>p.action===action?{json:{ok:true,order:{tracking:p.tracking.toUpperCase(),status:'Hub test',history:[]}}}:undefined});
  await login(page,me);await agentRange(page,1,54);
  const field=page.locator(desktop?'tbody td[data-field="tracking"]':'.pv-agent-mobile-track[data-field="tracking"]');
  assert.equal(await field.count(),50); // even empty values keep the column/grid aligned
  if(desktop){
    const th=await page.locator('thead th').allTextContents();assert.deepEqual(th.slice(th.indexOf('Suivie'),th.indexOf('Suivie')+3),['Suivie','Tracking','UPSEL']);
    assert.equal(await deskRows(page).first().locator('td').count(),th.length);
  }
  await turnAgentPage(page);await agentRange(page,2,54);assert.equal(await field.count(),4);
  const code=field.getByRole('button',{name:'001-mR',exact:true}),cell=field.filter({has:page.getByRole('button',{name:'001-mR',exact:true})});
  assert.equal(await field.getByRole('button',{name:'–',exact:true}).count(),0);
  assert.equal(await field.last().innerText(),desktop?'':'Tracking');
  assert.ok(await cell.getByRole('button',{name:'Modifier le tracking'}).isDisabled()); // same pencil as admin, no edit right
  assert.equal(await field.getByRole('button',{name:'Ajouter un numéro de tracking'}).count(),0);
  assert.ok(await field.getByRole('button',{name:'DRAFT-04',exact:true}).isDisabled());
  assert.equal(await code.evaluate(el=>getComputedStyle(el).color),'rgb(7, 92, 201)');
  assert.equal(await page.getByRole('link',{name:'Digylog',exact:true}).count(),0);
  const search=page.getByPlaceholder('Rechercher...');await search.fill('not-mine');await page.getByText('Aucune commande pour '+me.agent,{exact:true}).waitFor();
  await search.fill('001-mr');await agentRange(page,1,1);await code.waitFor();
  await page.context().grantPermissions(['clipboard-read','clipboard-write']);
  await cell.getByRole('button',{name:'Copier le tracking'}).click();await page.getByText('تم نسخ رقم التتبع',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>navigator.clipboard.readText()),'001-mR');assert.ok(!writes.some(p=>p.action===action));
  await code.click();const dialog=page.getByRole('dialog');await dialog.getByText('Hub test',{exact:true}).waitFor();
  assert.equal(await dialog.getByRole('heading',{level:2}).innerText(),'001-mR');
  await dialog.getByRole('button',{name:'تحديث التتبّع'}).click();await dialog.getByText('Hub test',{exact:true}).waitFor();
  await dialog.getByRole('button',{name:'Fermer le suivi'}).click();
  assert.deepEqual(writes.filter(p=>p.action),[1,2].map(()=>({action,orderId:2,tracking:'001-mR'})));
  assert.deepEqual(db[orders].d,rows);assert.ok(!writes.some(p=>p.key===orders));
});

test('v3.8 agent Tracking: live reassignment dismisses a pending lookup, later server Tracking arrives on the right card',async ctx=>{
  let next, release;const blocked=new Promise(r=>release=r),action='digylog_order_status';
  const {page,db,writes}=await site(ctx,{rows:[row(4,{tracking:'OLD-04'}),row(5,{tracking:' — '})],seed:{[session]:agent.id},
    onRead:()=>next?{json:next,headers:{ETag:'"fresh"'}}:undefined,
    async onWrite(p){if(p.action===action){await blocked;return {json:{ok:true,order:{tracking:p.tracking,status:'Old parcel result',history:[]}}}}}
  });
  const old=page.getByRole('button',{name:'OLD-04',exact:true});await old.waitFor();
  const dlg=page.getByRole('dialog');
  try {
    await old.click();await dlg.getByRole('status').waitFor();
    next=structuredClone(db);next[orders]={t:t+100,d:[row(4,{agent:'Demo B',tracking:'OLD-04',_u:t+100,_f:{agent:t+100}}),row(5,{tracking:'007-NeW',_u:t+100,_f:{tracking:t+100}})]};
    await refresh(page);await page.getByRole('button',{name:'007-NeW',exact:true}).waitFor();await dlg.waitFor({state:'detached'});
  } finally { release(); }
  assert.equal(await old.count(),0);assert.equal(await page.getByText('Old parcel result',{exact:true}).count(),0);
  assert.deepEqual(writes.filter(p=>p.action===action),[{action,orderId:4,tracking:'OLD-04'}]);assert.ok(!writes.some(p=>p.key===orders));
});
