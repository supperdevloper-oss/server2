<?php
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
function pv_route_prepare($storage,$o,$job,$cfg,$roster) {
  $id=pv_route_id($o); $path=pv_route_receipt_path($storage,$id); $key=crm_agent_key($job['agent']);
  if (pv_route_reserved($storage,$id)) {
    $seen=pv_route_load($storage,$path);
    return isset($seen['event'],$seen['result']) && $seen['event']===$job['event'] && is_array($seen['result']) ? $seen['result'] : ['state'=>'review','reason'=>'prior-attempt'];
  }
  if (($job['epoch'] ?? '')!==pv_route_epoch($cfg) || !pv_route_live($o) || pv_route_carried($o) || crm_agent_key($o['agent'] ?? '')!==$key) return ['state'=>'blocked','reason'=>'order-changed'];
  if (pv_route_evidence($o)) return ['state'=>'review','reason'=>'prior-attempt'];
  if (empty($roster[$key]['active']) || $job['store']==='' || ($cfg['stores'][$key] ?? '')!==$job['store']) return ['state'=>'blocked','reason'=>'unmapped'];
  if (($why=pv_route_missing($o))!=='') return ['state'=>'waiting','reason'=>$why];
  $token=pv_route_token($cfg);
  if ($token==='' || !hash_equals((string)$cfg['keyHash'],hash('sha256',$token))) return ['state'=>'blocked','reason'=>'key-changed'];
  $body=crm_dl_orders_body($job['store'],$cfg['network'],[crm_dl_order_row(pv_route_shipping($o))],0);
  $record=['event'=>$job['event'],'result'=>['state'=>'review','reason'=>'prior-attempt']];
  if (!pv_route_write($storage,$path,$record,true)) return ['state'=>'blocked','reason'=>'private-dir'];
  return ['token'=>$token,'body'=>$body,'path'=>$path,'signature'=>pv_route_signature($o)];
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
    $now=crm_now_ms(); $tracking=($result['state'] ?? '')==='created' ? ($result['tracking'] ?? '') : '';
    if ($tracking!=='' && (pv_route_ids($rows)[$id] ?? 0)!==1) { $result=['state'=>'review','reason'=>'ambiguous-num']; $tracking=''; }
    foreach ($rows as $other) if ($tracking!=='' && empty($other['_del']) && (string)($other['id'] ?? '')!==$id && strtoupper(trim((string)($other['tracking'] ?? '')))===$tracking) {
      $result=['state'=>'review','reason'=>'tracking-conflict']; $tracking=''; break;
    }
    foreach ($rows as &$o) {
      if ((string)($o['id'] ?? '')!==$id || ($o['_pvRoute']['event'] ?? '')!==$job['event'] || $o['_pvRoute']['state']!=='queued') continue;
      $existing=strtoupper(trim((string)($o['tracking'] ?? '')));
      if (pv_route_blank($existing)) $existing='';
      if ($tracking!=='' && (!pv_route_live($o) || (isset($result['signature']) && $result['signature']!==pv_route_signature($o)) || (pv_route_carried($o) && $existing!==$tracking) || crm_agent_key($o['agent'] ?? '')!==crm_agent_key($job['agent']))) {
        $result=['state'=>'review','reason'=>'order-changed']; $tracking='';
      }
      if ($tracking!=='') {
        $o['tracking']=$tracking; $o['dlSent']=1; $o['_f']['tracking']=$now; $o['_f']['dlSent']=$now;
        // CRM follow-up only; the carrier order stays in Commandes non envoyées.
        // A recovered receipt must not rewind a status or shipping date entered meanwhile.
        if (pv_route_blank($o['livraison'] ?? '') && pv_route_blank($o['dateExp'] ?? '') && pv_route_blank($o['dateLiv'] ?? '')) {
          $o['livraison']='Expédier vers'; $o['_f']['livraison']=$now;
        }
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
/* One HTTP attempt per tick. Persist the queue and reserve its next exact Num
 * under the CRM lock, release that lock BEFORE network I/O. Multiple browsers,
 * interrupted enables, and the optional CLI scheduler all use this same path. */
function pv_route_work() {
  $idle=['ok'=>true,'worked'=>false];
  if (pv_route_epoch(pv_route_cfg())==='off') return $idle;
  $s=pv_route_storage(); $lock=pv_route_lock($s); if (!$lock) return $idle;
  try {
    if (pv_route_storage()!==$s) return ['ok'=>false,'err'=>'private-config'];
    $cfg=pv_route_cfg(); $epoch=pv_route_epoch($cfg); if ($epoch==='off' || pv_route_hold($cfg)!=='') return $idle;
    $fh=pv_route_crm_lock(); if (!$fh) return ['ok'=>false,'err'=>'crm-busy'];
    try {
      $data=crm_read_raw(true); $k='paraveda_orders_v5'; $rows=pv_route_rows($data,$k);
      $roster=pv_route_roster($data,$cfg); $ids=pv_route_ids($rows); $dirty=false; $first=null; $pending=0;
      foreach ($rows as $i=>&$o) {
        $id=pv_route_id($o); $unique=($ids[$id] ?? 0)===1;
        $decision=pv_route_decide($o,$cfg,$roster,$s,'scan',$unique);
        if (pv_route_stage($o,$decision,$cfg,$s)) $dirty=true;
        $j=$o['_pvRoute'] ?? [];
        if ($unique && ($j['state'] ?? '')==='queued' && ($j['epoch'] ?? '')===$epoch) { if ($first===null) $first=$i; ++$pending; }
      }
      unset($o);
      if ($dirty) {
        $t=max(crm_now_ms(),(int)($data[$k]['t'] ?? 0)+1); $data[$k]=['t'=>$t,'d'=>$rows];
        if (!crm_write_all($data)) return ['ok'=>false,'err'=>'queue-save'];
        crm_journal_append($k,$t,$rows);
      }
      if ($first===null) return $idle;
      $o=$rows[$first]; $job=$o['_pvRoute']; $id=pv_route_id($o);
      $res=pv_route_prepare($s,$o,$job,$cfg,$roster);
    } finally { pv_route_unlock($fh); }
    if (isset($res['body'])) {
      $reply=pv_route_result(pv_route_http('POST','/orders',$res['token'],$res['body']),$id);
      $reply['signature']=$res['signature'];
      if (!pv_route_write($s,$res['path'],['event'=>$job['event'],'result'=>$reply])) crm_audit('digylog-route | receipt-finalize-failed | num='.$id);
      $res=$reply;
    }
    // Don't consume an entire backlog of receipts on a bad Jeton/outage/429.
    if (in_array($res['reason'],['http-401','http-403','key-changed','transport','http-429','private-dir'],true) || preg_match('/^http-5[0-9]{2}$/D',$res['reason'])) {
      $cfg['holdReason']=$res['reason']; $cfg['holdUntil']=in_array($res['reason'],['http-401','http-403','key-changed','private-dir'],true)?0:time()+120;
      if (!pv_route_write($s,$s['config'],$cfg)) crm_audit('digylog-route | hold-save-failed');
    }
    return pv_route_finish($id,$job,$res) ? ['ok'=>true,'worked'=>true,'remaining'=>$pending-1] : ['ok'=>false,'err'=>'result-save'];
  } finally { pv_route_unlock($lock); }
}
/* The CRM save is already durable and unlocked. No cron or hosting setting.
 * Finish one job immediately, then empty small intake batches after the ACK on
 * FPM/LiteSpeed. The existing open CRM also drains any interrupted remainder. */
function pv_route_after_commit($jobs,$activation=false) {
  if ($jobs<1) return;
  if (function_exists('ignore_user_abort')) ignore_user_abort(true);
  try { $first=pv_route_work(); } catch (Throwable $e) { crm_audit('digylog-route | worker-interrupted'); return; }
  $jobs=1+($first['remaining'] ?? 0);
  if ($jobs>1 && !empty($first['worked']) && ($activation || function_exists('fastcgi_finish_request') || function_exists('litespeed_finish_request'))) {
    register_shutdown_function(function() use ($jobs) {
      try {
        if (function_exists('fastcgi_finish_request')) fastcgi_finish_request(); elseif (function_exists('litespeed_finish_request')) litespeed_finish_request();
        $now=microtime(true); $until=min($now+12,($_SERVER['REQUEST_TIME_FLOAT'] ?? $now)+18);
        for ($i=1;$i<min($jobs,16) && microtime(true)<$until;$i++) {
          $r=pv_route_work(); if (empty($r['worked'])) break;
        }
      } catch (Throwable $e) { crm_audit('digylog-route | drain-interrupted'); }
    });
  }
}
