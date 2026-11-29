// All traffic is intercepted. Only application assets (never crm_data.json,
// keys or backups from the hosting archive) are used in the browser.
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdtempSync, rmSync, writeFileSync, readFileSync} = require('node:fs');
const {pathToFileURL} = require('node:url');
const {tmpdir} = require('node:os');
const path = require('node:path');
const {chromium, devices} = require('playwright-core');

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
let browser, html, badge, push;
const unzip = (zip, ...args) => execFileSync('unzip', ['-p', zip, ...args], {maxBuffer: 5e6});

before(async () => {
  const overlay = path.join(temp, 'overlay.zip');
  execFileSync('python3', [path.join(root, 'tools/build_mobile_update.py'), '--output', overlay]);
  html = unzip(overlay, 'index.html');
  badge = unzip(overlay, 'pv-cache-guard.js');
  push = unzip(path.join(root, 'public_html1.zip'), 'public_html/push.js');
  assert.equal(execFileSync('unzip', ['-Z1', overlay], {encoding:'utf8'}), 'index.html\npv-cache-guard.js\n');
  browser = await chromium.launch({executablePath: process.env.CHROMIUM_PATH || undefined});
});
after(async () => { await browser?.close(); rmSync(temp, {recursive: true, force: true}); });

async function site(test, {rows = [row(1)], desktop = false, seed = {}, quota = false, onRead, onWrite} = {}) {
  const context = await browser.newContext({...(desktop ? {viewport:{width:1440,height:900}} : devices['Pixel 5']), serviceWorkers:'block', reducedMotion:'reduce'});
  const page = await context.newPage();
  page.setDefaultTimeout(8000);
  const reads = [], writes = [], errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const db = {[orders]:wrap(rows), [users]:wrap([admin,agent]), paraveda_agent_names_v1:wrap([agent.agent,'Demo B']), paraveda_history_v1:wrap([])};
  await page.addInitScript(({seed, quota, orders, users}) => {
    Object.entries(seed).forEach(([k, v]) => localStorage.setItem(k, JSON.stringify(v)));
    window.PV_SYNC_MS = 60000; // tests trigger the same poll via the public refresh button
    if (quota) {
      const nativeSet = Storage.prototype.setItem;
      Storage.prototype.setItem = function(k,v) {
        if (this === localStorage && (k === orders || k === users)) throw new DOMException('Full', 'QuotaExceededError');
        return nativeSet.call(this,k,v);
      };
    }
  }, {seed,quota,orders,users});
  await page.route('**/*', async route => {
    const req = route.request(), url = new URL(req.url());
    if (!url.href.startsWith(origin)) return route.abort();
    if (url.pathname === '/crm/') return route.fulfill({body:html,contentType:'text/html; charset=utf-8'});
    if (url.pathname.endsWith('/pv-cache-guard.js')) return route.fulfill({body:badge,contentType:'application/javascript'});
    if (url.pathname.endsWith('/push.js')) return route.fulfill({body:push,contentType:'application/javascript'});
    if (url.pathname !== '/crm/api.php') return route.fulfill({status:204,body:''});
    if (req.method() === 'POST') {
      const body = req.postDataJSON(); writes.push(body);
      const result = onWrite && await onWrite(body,db);
      return route.fulfill(result || {json:{ok:true,t,noop:'same'}});
    }
    if (url.searchParams.has('action')) return route.fulfill({json:{ok:true,stores:{}}});
    const tag = req.headers()['if-none-match'];
    reads.push({tag, authenticated:!!req.headers()['x-sync-token']});
    const result = onRead && await onRead(reads.length);
    if (result === 'offline') return route.abort('internetdisconnected');
    return route.fulfill(result || (tag === '"demo"' ? {status:304} : {json:db,headers:{etag:'"demo"','X-CRM-Time':String(t),'X-CRM-Date':day}}));
  });
  test.after(async () => { await context.close(); assert.deepEqual(errors, []); });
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

test('cold phone, slow multi-MB GET: no defaults or POSTs; historical agent cards are paged and editable', async t => {
  const own = Array.from({length:31}, (_,i) => row(i+1));
  const others = Array.from({length:2400}, (_,i) => row(i+100, {agent:'Demo B', remarques:'x'.repeat(1350)}));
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
  await visible(page,'Demo order 31');
  const names=page.getByPlaceholder('Nom & Prénom');
  assert.equal(await names.count(),25);
  await page.getByRole('button',{name:'التالي',exact:true}).click();
  await visible(page,'Demo order 1');
  assert.equal(await names.count(),6);
  const sent = page.waitForRequest(r => r.method()==='POST' && r.postDataJSON()?.key===orders);
  await names.last().fill('Edited fixture');
  const delta = (await sent).postDataJSON();
  assert.equal(delta.d.length,1);
  assert.equal(delta.d[0].nom,'Edited fixture');
  assert.ok(reads.every(r=>r.authenticated));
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

test('quota-exhausted mobile browser can still sign in and read both users and orders for this session', async t => {
  const {page} = await site(t,{quota:true,rows:[row(7)]});
  await login(page,agent); await visible(page,'Demo order 7');
  assert.equal(await page.evaluate(()=>window.__pvStorageOK),false);
});

test('desktop admin keeps a saved custom period and sees server rows without the mobile card layout', async t => {
  const {page} = await site(t,{desktop:true,seed:{[period]:{period:'custom',from:oldDay,to:oldDay}},rows:[row(8),row(9,{dateCreation:day})]});
  await login(page,admin); await visible(page,'Demo order 8');
  assert.equal(await page.locator('.pv-cmd-table td[data-field="nom"] input').count(),1);
  assert.equal(await page.evaluate(k=>JSON.parse(localStorage.getItem(k)).period,period),'custom');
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
  await page.waitForFunction(()=>document.querySelector('#pv-sync-badge').textContent.includes('الشبكة'));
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
  assert.ok(readFileSync(await download.path()).equals(html),'Offline output must equal the checked Python build');
  assert.deepEqual(network,[]);
});
