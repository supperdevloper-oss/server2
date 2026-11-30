<?php
/* One source of truth for the owner's preview, activation scan, saved order
 * changes, and the last check before reservation. Never use a table filter,
 * client-supplied shop, visible ID column (idCmd), or confirmation timestamp. */
const PV_ROUTE_SCOPE = 'all-ready-v3';
const PV_ROUTE_FIELDS = ['nom','telephone','ville','adresse','produit','qte','prix','originLead','agent'];
function pv_route_live($o) {
  return is_array($o) && empty($o['_del']) && empty($o['_d']) &&
    in_array(strtolower(str_replace('É','é',pv_route_text($o['statut'] ?? ''))),['confirmé','confirme'],true);
}
function pv_route_id($o) {
  $id=$o['id'] ?? null;
  return (is_int($id) || is_string($id)) && preg_match('/^[1-9][0-9]{0,19}$/D',(string)$id) ? (string)$id : '';
}
function pv_route_ids($rows) {
  $ids=[]; foreach ($rows as $o) if (($id=pv_route_id($o))!=='') $ids[$id]=1+($ids[$id] ?? 0);
  return $ids;
}
function pv_route_blank($v) {
  return $v===null || (is_scalar($v) && in_array(trim((string)$v),['','—','–','-'],true));
}
function pv_route_carried($o) {
  return !empty($o['dlSent']) || !pv_route_blank($o['tracking'] ?? '') || !pv_route_blank($o['livraison'] ?? '') ||
    !pv_route_blank($o['dateExp'] ?? '') || !pv_route_blank($o['dateLiv'] ?? '');
}
function pv_route_shipping($o) {
  if (isset($o['telephone']) && is_scalar($o['telephone'])) {
    $digits=preg_replace('/\D+/','',(string)$o['telephone']);
    if (preg_match('/^00212(\d{9})$/D',$digits,$m)) $o['telephone']='0'.$m[1];
  }
  return $o;
}
function pv_route_missing($o) {
  foreach (['nom','telephone','ville','adresse','produit','qte','prix','originLead'] as $f)
    if (!isset($o[$f]) || !is_scalar($o[$f]) || pv_route_blank($o[$f])) return 'missing-'.$f;
  foreach (['nom','ville','adresse','produit','originLead'] as $f) if (!is_string($o[$f])) return 'invalid-'.$f;
  $shipping=pv_route_shipping($o);
  // The existing Morocco sender specifies 05/06/07/08. Its generic length
  // check alone also accepts test values like 01xxxxxxxx. Wait for correction
  // before reserving a Num; don't infer anything about an older carrier reply.
  if (!preg_match('/^0[5-8][0-9]{8}$/D',crm_dl_phone($shipping['telephone']))) return 'bad-phone';
  return crm_dl_order_missing($shipping);
}
function pv_route_signature($o) {
  $values=[]; foreach (PV_ROUTE_FIELDS as $f) $values[]=is_scalar($o[$f] ?? null)?trim((string)$o[$f]):'';
  return hash('sha256',json_encode($values,JSON_UNESCAPED_UNICODE));
}
function pv_route_evidence($o) {
  return !empty($o['dlTries']) || !empty($o['dlAt']) || !empty($o['dlRes']) || !empty($o['dlErr']) || !empty($o['dlNextTry']);
}
function pv_route_reserved($s,$id) {
  if (!$s || $id==='') return false; $p=pv_route_receipt_path($s,$id); return @file_exists($p) || @is_link($p);
}
/* Null means out of scope. 'scan' evaluates the durable state without claiming
 * that an open input has been committed or that an uncertain attempt failed. */
function pv_route_decide($o,$cfg,$roster,$s,$action,$unique) {
  if (!pv_route_live($o) || pv_route_carried($o)) return null;
  $id=pv_route_id($o); $j=$o['_pvRoute'] ?? []; $state=$j['state'] ?? ''; $why=$j['reason'] ?? '';
  if (in_array($state,['created','review'],true)) return [$state,$why];
  if ($id==='' || !$unique) return ['review','ambiguous-num'];
  if (pv_route_reserved($s,$id)) {
    // Only finish THIS previously reserved job from its receipt; never POST it again.
    return $state==='queued' && ($j['epoch'] ?? '')===pv_route_epoch($cfg) ? ['queued',''] : ['review','prior-attempt'];
  }
  if (pv_route_evidence($o)) return ['review','prior-attempt'];
  $same=isset($cfg['revision']) && ($j['epoch'] ?? '')===$cfg['revision'];
  if ($action==='reject' || ($same && $why==='unverified-save' && $action==='scan')) return ['blocked','unverified-save'];
  if ($same && in_array($why,['private-dir','key-changed'],true)) return ['blocked',$why];
  $key=crm_agent_key(pv_route_text($o['agent'] ?? ''));
  if (empty($roster[$key]['active'])) return ['blocked','inactive-agent'];
  if (($cfg['stores'][$key] ?? '')==='') return ['blocked','unmapped'];
  if (($missing=pv_route_missing($o))!=='') return ['waiting',$missing];
  if ($action==='typing' || ($why==='editing' && $action==='scan')) return ['waiting','editing'];
  return ['queued',''];
}
function pv_route_stage(&$o,$decision,$cfg,$s) {
  if (!$decision) return false;
  list($state,$why)=$decision; $old=$o['_pvRoute'] ?? []; $epoch=pv_route_epoch($cfg);
  if (in_array($old['state'] ?? '',['created','review'],true)) return false;
  $agent=pv_route_text($o['agent'] ?? ''); $store=$cfg['stores'][crm_agent_key($agent)] ?? '';
  if (($old['state'] ?? '')===$state && ($old['reason'] ?? '')===$why && ($old['epoch'] ?? '')===$epoch &&
      ((($old['agent'] ?? null)===$agent && ($old['store'] ?? null)===$store) || pv_route_reserved($s,pv_route_id($o)))) return false;
  $o['_pvRoute']=['event'=>bin2hex(random_bytes(12)),'epoch'=>$epoch,'agent'=>$agent,'store'=>$store,'state'=>$state,'reason'=>$why,'at'=>crm_now_ms()];
  return true;
}
function pv_route_counts($data,$cfg,$roster) {
  $rows=pv_route_rows($data,'paraveda_orders_v5'); $ids=pv_route_ids($rows); $s=pv_route_storage();
  $count=['queued'=>0,'waiting'=>0,'blocked'=>0,'review'=>0];
  foreach ($rows as $o) {
    $d=pv_route_decide($o,$cfg,$roster,$s,'scan',($ids[pv_route_id($o)] ?? 0)===1);
    if ($d && isset($count[$d[0]])) $count[$d[0]]++;
  }
  return $count;
}
function pv_route_intake_context($data) {
  $cfg=pv_route_cfg(); return pv_route_epoch($cfg)==='off' ? null : [$cfg,pv_route_roster($data,$cfg),pv_route_storage(),pv_route_native()?'saved':'reject'];
}
function pv_route_intake(&$o,$context) {
  if (!$context) return 0; list($cfg,$roster,$s,$action)=$context;
  $d=pv_route_decide($o,$cfg,$roster,$s,$action,true);
  return pv_route_stage($o,$d,$cfg,$s) && $d[0]==='queued' ? 1 : 0;
}
function pv_route_finishing($body,$byId) {
  if (!is_array($body['digylogConfirm'] ?? null) || !pv_route_native()) return false;
  foreach ($body['digylogConfirm'] as $id=>$e) {
    $j=$byId[$id]['_pvRoute'] ?? [];
    if (($j['reason'] ?? '')==='editing' && ($e['input'] ?? '')==='done' && ($j['epoch'] ?? '')===($e['epoch'] ?? null)) return true;
  }
  return false;
}
function pv_route_input_action($o,$old,$submitted,$body,$cfg,$data) {
  $changed=!$old || pv_route_live($o)!==pv_route_live($old) || pv_route_signature($o)!==pv_route_signature($old);
  if (!pv_route_native()) return $changed?'reject':'scan';
  $e=$body['digylogConfirm'][$o['id']] ?? null;
  if ($e===null) return $changed?'saved':'scan'; // committed native save, not an interactive edge requirement
  $actor=pv_route_user($data,$e['actor'] ?? null); $key=crm_agent_key(pv_route_text($o['agent'] ?? ''));
  $role=$actor['role'] ?? '';
  if (empty($body['delta']) || !is_array($e) || ($e['epoch'] ?? '')!==pv_route_epoch($cfg) ||
      !in_array($role,['admin','user'],true) || crm_agent_key(pv_route_text($e['agent'] ?? ''))!==$key ||
      ($role==='user' && ($key==='' || crm_agent_key(pv_route_agent($actor))!==$key || (!empty($old['agent']) && crm_agent_key($old['agent'])!==$key)))) return $changed?'reject':'scan';
  if (pv_route_signature($submitted)!==pv_route_signature($o)) return 'scan'; // losing field edits cannot release a half-written address
  return ($e['input'] ?? '')==='typing'?'typing':'done';
}
/* Preserve server-owned disposition even on a full client save. Classify the
 * actual locked merge, NOT the client's copy or a transition timestamp. */
function pv_route_capture(&$rows,$before,$data,$body) {
  $prior=[]; $submitted=[]; $jobs=0; $ctx=pv_route_intake_context($data); $ids=pv_route_ids($rows);
  foreach ((array)$before as $old) if (($id=pv_route_id($old))!=='') $prior[$id]=$old;
  foreach ((array)crm_unwrap($body['d'] ?? []) as $r) if (($id=pv_route_id($r))!=='') $submitted[$id]=$r;
  foreach ($rows as &$o) {
    if (!is_array($o)) continue;
    $id=pv_route_id($o); $old=$prior[$id] ?? [];
    unset($o['_pvRoute']); if (isset($o['_f']) && is_array($o['_f'])) unset($o['_f']['_pvRoute']);
    if (isset($old['_pvRoute'])) $o['_pvRoute']=$old['_pvRoute'];
    if (!$ctx || !isset($submitted[$id]) || pv_route_carried($o)) continue;
    list($cfg,$roster,$s)=$ctx;
    // Keep known shipping history even if a cached client clears Tracking AND
    // changes the status in one save, then reconfirms the order in a later one.
    if ($old && (pv_route_carried($old) || pv_route_evidence($old))) $d=['review','prior-attempt'];
    elseif (pv_route_live($o)) {
      $action=pv_route_input_action($o,$old,$submitted[$id],$body,$cfg,$data);
      $d=pv_route_decide($o,$cfg,$roster,$s,$action,$ids[$id]===1);
    } else continue;
    if (pv_route_stage($o,$d,$cfg,$s) && $d[0]==='queued') $jobs++;
  }
  unset($o); return $jobs;
}
