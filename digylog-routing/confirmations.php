<?php
function pv_route_live($o) {
  return is_array($o) && empty($o['_del']) && empty($o['_d']) &&
         in_array(strtolower(str_replace('É','é',pv_route_text($o['statut'] ?? ''))),['confirmé','confirme'],true);
}
function pv_route_shipping($o) {
  // The donor accepts +212 and local numbers but counts the 00212 prefix one digit short.
  if (isset($o['telephone']) && is_scalar($o['telephone'])) {
    $digits=preg_replace('/\D+/','',(string)$o['telephone']);
    if (preg_match('/^00212(\d{9})$/D',$digits,$m)) $o['telephone']='0'.$m[1];
  }
  return $o;
}
function pv_route_carried($o) {
  return !empty($o['dlSent']) || trim((string)($o['tracking'] ?? ''))!=='' || trim((string)($o['livraison'] ?? ''))!=='';
}
function pv_route_not_ready($o,$cfg,$roster) {
  $key=crm_agent_key(pv_route_text($o['agent'] ?? ''));
  if (empty($roster[$key]['active'])) return 'inactive-agent';
  if (($cfg['stores'][$key] ?? '')==='') return 'unmapped';
  return crm_dl_order_missing(pv_route_shipping($o));
}
function pv_route_ticket($o,$cfg,$why,$event=null) {
  $agent=pv_route_text($o['agent'] ?? ''); $key=crm_agent_key($agent);
  $state=$why===''?'queued':(in_array($why,['inactive-agent','unmapped'],true)?'blocked':'waiting');
  return ['event'=>$event ?? bin2hex(random_bytes(12)), 'epoch'=>pv_route_epoch($cfg), 'agent'=>$agent,
    'store'=>$cfg['stores'][$key] ?? '', 'state'=>$state,'reason'=>$why,'at'=>crm_now_ms()];
}
/* Unlike a full CRM sync/restore, quick_order and the current-day Storeep feed
 * mint a new server id only AFTER their duplicate check. Enrol only those actual
 * inserts, not the rest of the table. Historical sheet backfills stay inert. */
function pv_route_intake_context($data) {
  if (!pv_route_native()) return null;
  $cfg=pv_route_cfg();
  return pv_route_epoch($cfg)==='off' ? null : [$cfg,pv_route_roster($data,$cfg),crm_business_date()];
}
function pv_route_intake(&$o,$context,$sheet) {
  if (!$context || !pv_route_live($o) || pv_route_carried($o) || ($sheet && $o['dateCreation']!==$context[2])) return 0;
  $why=pv_route_not_ready($o,$context[0],$context[1]);
  $o['_pvRoute']=pv_route_ticket($o,$context[0],$why);
  return $why===''?1:0;
}
/* A text field can be fully saved before it loses focus. Do not drop a
 * matching finish as noop=same; capture still revalidates actor and row. */
function pv_route_finishing($body,$byId) {
  if (!is_array($body['digylogConfirm'] ?? null) || !pv_route_native()) return false;
  foreach ($body['digylogConfirm'] as $id=>$e) {
    $j=$byId[$id]['_pvRoute'] ?? [];
    if (($j['reason'] ?? '')==='editing' && ($e['input'] ?? '')==='done' && ($j['epoch'] ?? '')===($e['epoch'] ?? null)) return true;
  }
  return false;
}
/* Called under the regular CRM write lock, AFTER the normal order merge. Store
 * the outbox entry and its triggering confirmation in the SAME durable write.
 * Never synthesize intent from a current status, a date, an import or a poll. */
function pv_route_capture(&$rows,$before,$data,$body) {
  $prior=[]; $wanted=[]; $jobs=0;
  foreach ((array)$before as $old) if (isset($old['id'])) $prior[(string)$old['id']]=$old;
  $events=$body['digylogConfirm'] ?? null;
  if (pv_route_native() && !empty($body['delta']) && is_array($events) && is_array($body['d'] ?? null)) {
    $cfg=pv_route_cfg(); $epoch=pv_route_epoch($cfg);
    if ($epoch!=='off') {
      foreach ($body['d'] as $r) {
        $id=$r['id'] ?? null;
        if ((!is_int($id) && !is_string($id)) || !preg_match('/^\d{1,20}$/D',(string)$id)) continue;
        $e=$events[$id] ?? null;
        if (is_array($e) && ($e['epoch'] ?? null)===$epoch && isset($e['actor']) && pv_route_live($r)) $wanted[$id]=[$e,$r];
      }
    }
  }
  if ($wanted) { $roster=pv_route_roster($data,$cfg); $storage=pv_route_storage(); }
  foreach ($rows as &$o) {
    if (!is_array($o) || !isset($o['id'])) continue;
    $id=(string)$o['id']; $old=$prior[$id] ?? []; $job=$old['_pvRoute'] ?? null;
    // Old/cached tabs can neither forge a queue entry nor erase its disposition.
    unset($o['_pvRoute']);
    if (isset($o['_f']) && is_array($o['_f'])) unset($o['_f']['_pvRoute']);
    if (is_array($job)) $o['_pvRoute']=$job;
    if (!isset($wanted[$id]) || !$storage || !empty($old['_del']) || !pv_route_live($o) ||
        pv_route_carried($old) || pv_route_carried($o)) continue;
    // A deactivated epoch's queued entry is paused permanently. Only a *new*
    // explicit transition can replace it, and never if a POST was reserved.
    if ($job && ((!in_array($job['state'],['waiting','blocked','paused'],true) &&
        !($job['state']==='queued' && $job['epoch']!==$epoch)) || @file_exists(pv_route_receipt_path($storage,$id)))) continue;
    list($e,$submitted)=$wanted[$id]; $agent=pv_route_text($o['agent'] ?? ''); $key=crm_agent_key($agent);
    $actor=pv_route_user($data,$e['actor']); $role=$actor['role'] ?? '';
    if (crm_agent_key(pv_route_text($e['agent'] ?? ''))!==$key || !in_array($role,['user','admin'],true)) continue;
    if ($role==='user' && ($key==='' || crm_agent_key(pv_route_agent($actor))!==$key ||
        (!empty($old['agent']) && crm_agent_key($old['agent'])!==$key))) continue;
    $why=pv_route_not_ready($o,$cfg,$roster);
    $waiting=$job && $job['state']==='waiting' && $job['epoch']===$epoch;
    if (pv_route_live($old)) {
      // A full-to-full edit on a historical row is NOT a confirmation. Only an
      // already-captured readiness edge waiting on text entry may finish here.
      $was=pv_route_not_ready($old,$cfg,$roster);
      if ($was==='') {
        if (!$waiting || $job['reason']!=='editing') continue;
        if ($why==='') {
          if (($e['input'] ?? '')!=='done') continue;
          foreach (['nom','telephone','ville','adresse','produit','qte','prix','agent'] as $field) {
            if ((string)($o[$field] ?? '')!==(string)($submitted[$field] ?? '')) continue 2;
          }
        }
      } elseif ($why!=='' && (!$waiting || $why===$was)) continue;
    }
    if ($why==='' && ($e['input'] ?? '')==='typing') $why='editing';
    $o['_pvRoute']=pv_route_ticket($o,$cfg,$why,$waiting?$job['event']:null);
    if ($why==='') ++$jobs;
  }
  unset($o); return $jobs;
}
function pv_route_result($r,$id) {
  if ($r[0]<200 || $r[0]>=300 || $r[2]!=='') return ['state'=>'review','reason'=>$r[0]===0?'transport':'http-'.(int)$r[0]];
  if (strlen($r[1])>2097152) return ['state'=>'review','reason'=>'unverified'];
  $raw=json_decode($r[1],true); $j=$raw['data'] ?? $raw;
  $invalid=function($x) {
    return !is_array($x) || (isset($x['success']) && !$x['success']) || (isset($x['isSuccess']) && !$x['isSuccess']) || !empty($x['errors']) || !empty($x['error']);
  };
  if ($invalid($raw) || $invalid($j)) return ['state'=>'review','reason'=>'unverified'];
  $list=$j['orders'] ?? (isset($j['num'])?[$j]:$j);
  // We POST one row. Require exactly one successful echo of OUR external num.
  if (is_array($list) && count($list)===1 && isset($list[0]) && !$invalid($list[0])) {
    $item=$list[0]; $ref=$item['num'] ?? null;
    $tr=strtoupper(pv_route_text($item['tracking'] ?? $item['traking'] ?? '',80));
    if ((is_int($ref) || is_string($ref)) && (string)$ref===$id && preg_match('/^[A-Z0-9_-]{3,80}$/D',$tr)) return ['state'=>'created','reason'=>'','tracking'=>$tr];
  }
  return ['state'=>'review','reason'=>'unverified'];
}
/* A receipt is reserved BEFORE the single external POST. A timeout, duplicate,
 * crash or malformed echo requires reconciliation by num; never try another
 * token/endpoint or assume a missing response means the parcel wasn't made. */
function pv_route_attempt($storage,$o,$job,$cfg,$roster) {
  $id=(string)$o['id']; $key=crm_agent_key($job['agent']);
  $path=pv_route_receipt_path($storage,$id);
  if (@file_exists($path) || @is_link($path)) {
    $seen=pv_route_load($storage,$path);
    return isset($seen['event'],$seen['result']) && $seen['event']===$job['event'] && is_array($seen['result']) ? $seen['result'] : ['state'=>'review','reason'=>'prior-attempt'];
  }
  if ($job['epoch']!==pv_route_epoch($cfg)) return ['state'=>'paused','reason'=>'settings-changed'];
  if (!pv_route_live($o) || pv_route_carried($o) || crm_agent_key($o['agent'] ?? '')!==$key) return ['state'=>'blocked','reason'=>'order-changed'];
  if (empty($roster[$key]['active']) || $job['store']==='' || ($cfg['stores'][$key] ?? '')!==$job['store']) return ['state'=>'blocked','reason'=>'unmapped'];
  $o=pv_route_shipping($o);
  $why=crm_dl_order_missing($o);
  if ($why!=='') return ['state'=>'waiting','reason'=>$why];
  $token=pv_route_token($cfg);
  if ($token==='' || !hash_equals((string)$cfg['keyHash'],hash('sha256',$token))) return ['state'=>'blocked','reason'=>'key-changed'];
  $body=crm_dl_orders_body($job['store'],$cfg['network'],[crm_dl_order_row($o)],0);
  $record=['event'=>$job['event'],'result'=>['state'=>'review','reason'=>'prior-attempt']];
  if (!pv_route_write($storage,$path,$record,true)) return ['state'=>'blocked','reason'=>'private-dir'];
  $result=pv_route_result(pv_route_http('POST','/orders',$token,$body),$id);
  $record['result']=$result;
  // If receipt finalization fails, the reservation still prevents a second POST.
  if (!pv_route_write($storage,$path,$record)) crm_audit('digylog-route | receipt-finalize-failed | num='.$id);
  return $result;
}
function pv_route_crm_lock() {
  global $LOCK_FILE;
  $fh=@fopen($LOCK_FILE,'c');
  if ($fh && @flock($fh,LOCK_EX)) return $fh;
  if ($fh) fclose($fh); return false;
}
function pv_route_finish($id,$job,$result) {
  $fh=pv_route_crm_lock(); if (!$fh) return false;
  try {
    $data=crm_read_raw(true); $k='paraveda_orders_v5'; $rows=pv_route_rows($data,$k);
    $now=crm_now_ms(); $tracking=$result['tracking'] ?? '';
    foreach ($rows as $other) if ($tracking!=='' && empty($other['_del']) && (string)($other['id'] ?? '')!==$id && strtoupper(trim((string)($other['tracking'] ?? '')))===$tracking) {
      $result=['state'=>'review','reason'=>'tracking-conflict']; $tracking=''; break;
    }
    foreach ($rows as &$o) {
      if ((string)($o['id'] ?? '')!==$id || ($o['_pvRoute']['event'] ?? '')!==$job['event'] || $o['_pvRoute']['state']!=='queued') continue;
      $existing=strtoupper(trim((string)($o['tracking'] ?? '')));
      if ($tracking!=='' && (!pv_route_live($o) || ($existing!=='' && $existing!==$tracking) || crm_agent_key($o['agent'] ?? '')!==crm_agent_key($job['agent']))) {
        $result=['state'=>'review','reason'=>'order-changed']; $tracking='';
      }
      if ($tracking!=='') {
        $o['tracking']=$tracking; $o['dlSent']=1; $o['_f']['tracking']=$now; $o['_f']['dlSent']=$now;
        // Creating under "Commandes non envoyées" is NOT shipment or delivery.
      }
      $o['_pvRoute']['state']=$result['state']; $o['_pvRoute']['reason']=$result['reason']; $o['_pvRoute']['at']=$now;
      $o['_u']=max($now,(int)($o['_u'] ?? 0));
      $t=max($now,(int)$data[$k]['t']+1); $data[$k]=['t'=>$t,'d'=>$rows];
      if (!crm_write_all($data)) return false;
      crm_journal_append($k,$t,$rows); return true;
    }
    return false;
  } finally { pv_route_unlock($fh); }
}
/* One bounded call per tick; no carrier I/O while holding the CRM write lock.
 * Only server-captured jobs may reach the carrier. Other rows, even a whole
 * restored database of untracked Confirmé orders, are not a work queue. */
function pv_route_work() {
  if (pv_route_epoch(pv_route_cfg())==='off') return ['ok'=>true,'worked'=>false];
  $storage=pv_route_storage(); $lock=pv_route_lock($storage); if (!$lock) return ['ok'=>true,'worked'=>false];
  try {
    if (pv_route_storage()!==$storage) return ['ok'=>false,'err'=>'private-config'];
    $cfg=pv_route_cfg(); $epoch=pv_route_epoch($cfg); if ($epoch==='off') return ['ok'=>true,'worked'=>false];
    $fh=pv_route_crm_lock(); if (!$fh) return ['ok'=>false,'err'=>'crm-busy'];
    try { $data=crm_read_raw(true); } finally { pv_route_unlock($fh); }
    foreach (pv_route_rows($data,'paraveda_orders_v5') as $o) {
      $job=$o['_pvRoute'] ?? null;
      if (($job['state'] ?? '')!=='queued' || ($job['epoch'] ?? '')!==$epoch || !preg_match('/^\d{1,20}$/D',(string)($o['id'] ?? ''))) continue;
      $result=pv_route_attempt($storage,$o,$job,$cfg,pv_route_roster($data,$cfg));
      return pv_route_finish((string)$o['id'],$job,$result) ? ['ok'=>true,'worked'=>true] : ['ok'=>false,'err'=>'result-save'];
    }
    return ['ok'=>true,'worked'=>false];
  } finally { pv_route_unlock($lock); }
}

/* The CRM save is already durable and unlocked. No cron or hosting setting.
 * Finish one job immediately, then empty small intake batches after the ACK on
 * FPM/LiteSpeed. The existing open CRM also drains any interrupted remainder. */
function pv_route_after_commit($jobs) {
  if ($jobs<1) return;
  if (function_exists('ignore_user_abort')) ignore_user_abort(true);
  try { pv_route_work(); } catch (Throwable $e) { crm_audit('digylog-route | worker-interrupted'); }
  if ($jobs>1 && (function_exists('fastcgi_finish_request') || function_exists('litespeed_finish_request'))) {
    register_shutdown_function(function() use ($jobs) {
      try {
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); else litespeed_finish_request();
        $until=microtime(true)+12;
        for ($i=1;$i<min($jobs,16) && microtime(true)<$until;$i++) {
          $r=pv_route_work(); if (empty($r['worked'])) break;
        }
      } catch (Throwable $e) { crm_audit('digylog-route | drain-interrupted'); }
    });
  }
}
