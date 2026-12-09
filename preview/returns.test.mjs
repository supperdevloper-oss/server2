import test from 'node:test';
import assert from 'node:assert/strict';
import {createDemo} from './runtime.mjs';

const headers={'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only','Sec-Fetch-Site':'same-origin'};
const post=(php,body)=>php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php',method:'POST',headers,
  body:Buffer.from(JSON.stringify(body))});
const read=php=>JSON.parse(php.readFileAsText('/demo/crm_data.json'));

test('phone return scan links one CRM order to Suivie=Retour, holds new statuses for inspection, and never stocks before intact control',async t=>{
  const {php,files}=await createDemo();t.after(()=>php.exit());
  const sourceDb=read(php),orderKey='paraveda_orders_v5',id='1002';
  const original=sourceDb[orderKey].d.find(o=>String(o.id)===id);
  assert.equal(original.livraison,'Expédier vers');
  const withDraft=structuredClone(sourceDb);
  withDraft[orderKey].d.push({...original,id:8888,idCmd:'DRAFT-8888',tracking:'DRAFT-TRACK-8888',livraison:'',_d:1});
  php.writeFile('/demo/crm_data.json',JSON.stringify(withDraft));
  const before=read(php);
  const stockBefore=Object.fromEntries(before.paraveda_catalog_v1.d.map(p=>[p.nom,Number(p.stock)||0]));
  const movementsBefore=before.paraveda_stock_movements_v1?.d||[];
  const html=files.get('/app/retours.html').toString();
  assert.ok(html.includes('Suivie CRM : ${esc(j.item.delivery_status)}'));
  assert.ok(html.includes("api('returns_scan'"));

  const draft=await post(php,{action:'returns_scan',actorId:9002,tracking:'DRAFT-TRACK-8888'});
  assert.equal(draft.httpStatusCode,404);assert.equal(draft.json.err,'tracking-not-found');
  assert.deepEqual(read(php),before,'draft CRM rows are never declared or received as returns');
  const missing=await post(php,{action:'returns_scan',actorId:9002,tracking:'NO-SUCH-TRACKING'});
  assert.equal(missing.httpStatusCode,404);assert.equal(missing.json.err,'tracking-not-found');
  assert.deepEqual(read(php),before,'an unknown Tracking must not create a return or write a CRM status');

  const scan=await post(php,{action:'returns_scan',actorId:9002,tracking:'DEMO-1002'});
  assert.equal(scan.httpStatusCode,200);assert.equal(scan.json.ok,true);
  assert.equal(scan.json.item.order_id,id);assert.equal(scan.json.item.tracking,'DEMO-1002');
  assert.equal(scan.json.item.delivery_status,'Retour');
  assert.equal(scan.json.item.warehouse_status,'À vérifier');
  const afterScan=read(php),order=afterScan[orderKey].d.find(o=>String(o.id)===id);
  assert.equal(order.livraison,'Retour');assert.ok(order._f.livraison>0);
  assert.equal(order.warehouseReturnStatus,'À vérifier');assert.equal(order.returnScannedBy,'demo-agent');
  const record=afterScan.paraveda_returns_v1.d.find(r=>String(r.order_id)===id);
  assert.equal(record.tracking_number,'DEMO-1002');assert.ok(record.returned_at);assert.ok(record.scanned_at);
  assert.equal(record.stock_reintegrated_at||'','');
  assert.deepEqual(afterScan.paraveda_catalog_v1.d.map(p=>[p.nom,Number(p.stock)||0]),Object.entries(stockBefore));
  assert.deepEqual(afterScan.paraveda_stock_movements_v1?.d||[],movementsBefore);
  const audit=afterScan.paraveda_return_audit_v1.d[0];
  assert.equal(audit.event,'return_received');assert.equal(audit.details.suivie_updated,true);
  assert.equal(audit.details.previous_delivery_status,'Expédier vers');assert.equal(audit.details.marked_return_by_scan,true);

  const list=await post(php,{action:'returns_list',actorId:9002});
  assert.equal(list.json.ok,true);
  const listed=list.json.items.find(x=>String(x.order_id)===id);
  assert.ok(listed);assert.equal(listed.delivery_status,'Retour');assert.equal(listed.warehouse_status,'À vérifier');

  const duplicate=await post(php,{action:'returns_scan',actorId:9002,tracking:'DEMO-1002'});
  assert.equal(duplicate.httpStatusCode,409);assert.equal(duplicate.json.err,'already-received');
  assert.equal(read(php).paraveda_return_audit_v1.d.length,1);
  assert.deepEqual(read(php).paraveda_stock_movements_v1?.d||[],movementsBefore);

  const control=await post(php,{action:'returns_control',actorId:9002,orderId:id,productCondition:'Produit intact'});
  assert.equal(control.httpStatusCode,200);assert.equal(control.json.warehouse_status,'Reçu au dépôt');
  assert.equal(read(php).paraveda_catalog_v1.d.find(p=>p.nom===original.produit).stock,undefined);
  const restock=await post(php,{action:'returns_restock',actorId:9001,orderId:id});
  assert.equal(restock.httpStatusCode,200);assert.equal(restock.json.ok,true);assert.equal(restock.json.quantity,original.qte);
  assert.equal(restock.json.newStock,(stockBefore[original.produit]||0)+original.qte);
  const afterRestock=read(php);
  assert.equal(afterRestock.paraveda_stock_movements_v1.d.length,movementsBefore.length+1);
  assert.equal(afterRestock.paraveda_stock_movements_v1.d[0].type,'RETURN_IN');
  assert.ok(afterRestock.paraveda_returns_v1.d.find(r=>String(r.order_id)===id).stock_reintegrated_at);
  const doubleRestock=await post(php,{action:'returns_restock',actorId:9001,orderId:id});
  assert.equal(doubleRestock.httpStatusCode,409);assert.equal(doubleRestock.json.err,'already-restocked');
  assert.equal(read(php).paraveda_stock_movements_v1.d.length,movementsBefore.length+1);
});

test('a return already classified in CRM keeps the normal received flow and does not rewrite a correct Suivie value',async t=>{
  const {php}=await createDemo();t.after(()=>php.exit());
  const scan=await post(php,{action:'returns_scan',actorId:9002,tracking:'DEMO-1003'});
  assert.equal(scan.httpStatusCode,200);assert.equal(scan.json.item.delivery_status,'Retour');
  assert.equal(scan.json.item.warehouse_status,'Reçu au dépôt');
  const db=read(php),row=db.paraveda_orders_v5.d.find(o=>String(o.id)==='1003');
  assert.equal(row.livraison,'Retour');
  const audit=db.paraveda_return_audit_v1.d[0];
  assert.equal(audit.details.suivie_updated,false);
  assert.equal(audit.details.previous_delivery_status,'Retour');
  assert.equal(audit.details.marked_return_by_scan,undefined);
});
