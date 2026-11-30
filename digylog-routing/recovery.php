<?php
/* No seller session or documented lookup by Num is available here. Never
 * interpret missing local Tracking, timeout or a dashboard filter as absence.
 * This exception needs an independent owner check in Digylog. Normal workers
 * never enter it, even after re-enable, a field edit, or a lost acknowledgement. */
function pv_route_review_context($id,$data,$cfg,$s) {
  $d=['id'=>$id,'reason'=>'','store'=>'','agent'=>'','gate'=>'not-in-review','http'=>null];
  $rows=pv_route_rows($data,'paraveda_orders_v5'); $index=null;
  foreach ($rows as $i=>$row) if (pv_route_id($row)===$id) {
    if ($index!==null) { $d['gate']='ambiguous-num'; return [$d,null]; } $index=$i;
  }
  if ($index===null) return [$d,null];
  $o=$rows[$index]; $j=$o['_pvRoute'] ?? [];
  if (($j['state'] ?? '')!=='review') return [$d,null];
  $d['agent']=pv_route_text($j['agent'] ?? ''); $d['store']=pv_route_text($j['store'] ?? ''); $d['reason']=$j['reason'] ?? '';
  $path=$s ? pv_route_receipt_path($s,$id) : ''; $rec=$s ? pv_route_load($s,$path) : null;
  if (!is_string($j['event'] ?? null) || !preg_match('/^[a-f0-9]{24}$/D',$j['event']) || ($rec['event'] ?? '')!==$j['event'] || !is_array($rec['result'] ?? null)) {
    $d['gate']='no-matching-receipt'; return [$d,null];
  }
  $result=$rec['result']; $d['http']=is_int($result['http'] ?? null) ? $result['http'] : null;
  if (array_key_exists('recovery',$rec)) { $d['gate']='recovery-used'; return [$d,null]; }
  // Explicit allowlist: a duplicate, identity conflict or unknown/new disposition
  // must not silently become recoverable, even if an operator checks the box.
  $reason=$d['reason']; $checkable=is_string($reason) && (in_array($reason,['prior-attempt','unverified','invalid-reply','no-num','no-tracking','carrier-rejected','transport'],true) ||
    preg_match('/^(?:rejected-(?:phone|city|address|price|name|store|network|refs)|http-(?:400|401|403|408|415|422|429|5[0-9]{2}))$/D',$reason));
  if (!$checkable || ($result['state'] ?? '')!=='review' || !empty($result['tracking']) || ($result['reason'] ?? null)!==$reason) {
    $d['gate']='conflict-no-retry'; return [$d,null];
  }
  $epoch=pv_route_epoch($cfg); if ($epoch==='off' || pv_route_hold($cfg)!=='') { $d['gate']='paused-or-held'; return [$d,null]; }
  // v3/v3.1 receipts predate the account/network binding. The original signed
  // settings revision must still be active; never infer the account from a name.
  $bound=isset($rec['binding']) ? $rec['binding']===pv_route_binding($cfg,$d['store']) : ($j['epoch'] ?? null)===$epoch;
  if (!$bound) { $d['gate']='route-changed'; return [$d,null]; }
  $j['epoch']=$epoch;
  $req=pv_route_request($o,$j,$cfg,pv_route_roster($data,$cfg));
  if (!isset($req['body'])) { $d['gate']=$req['reason']; return [$d,null]; }
  if (empty($j['at']) || crm_now_ms()-(float)$j['at']<120000) { $d['gate']='wait-for-index'; return [$d,null]; }
  $d['gate']='check-absence';
  $proofKey=hash_hmac('sha256','paraveda/route-review/v1',hex2bin(PV_ROUTE_SEAL_KEY),true);
  $d['proof']=hash_hmac('sha256',json_encode([$id,$j['event'],$epoch,$d['store'],$req['signature'],$j['at']]),$proofKey);
  return [$d,['index'=>$index,'job'=>$j,'req'=>$req,'path'=>$path,'record'=>$rec]];
}
function pv_route_recover_absent($b,$id) {
  if (($b['checkedAbsent'] ?? false)!==true || ($b['confirmNum'] ?? null)!==$id) return ['ok'=>false,'err'=>'check-required'];
  $s=pv_route_storage(); $lock=pv_route_lock($s); if (!$lock) return ['ok'=>false,'err'=>'busy-or-permission'];
  try {
    if (pv_route_storage()!==$s) return ['ok'=>false,'err'=>'private-config'];
    $cfg=pv_route_cfg(); if (($cfg['revision'] ?? null)!==($b['revision'] ?? null)) return ['ok'=>false,'err'=>'stale-settings'];
    $fh=pv_route_crm_lock(); if (!$fh) return ['ok'=>false,'err'=>'crm-busy'];
    try {
      $data=crm_read_raw(true); $k='paraveda_orders_v5';
      if ((pv_route_user($data,$b['adminId'] ?? null)['role'] ?? '')!=='admin') return ['ok'=>false,'err'=>'admin-required'];
      list($d,$ctx)=pv_route_review_context($id,$data,$cfg,$s);
      if (!$ctx) return ['ok'=>false,'err'=>'review-locked','gate'=>$d['gate']];
      if (!is_string($b['proof'] ?? null) || !hash_equals($d['proof'],$b['proof'])) return ['ok'=>false,'err'=>'stale-review'];
      $job=$ctx['job']; $rows=pv_route_rows($data,$k); $now=crm_now_ms();
      $job['state']='queued'; $job['reason']=''; $job['at']=$now; $rows[$ctx['index']]['_pvRoute']=$job;
      $rows[$ctx['index']]['_u']=max($now,$rows[$ctx['index']]['_u'] ?? 0);
      $t=max($now,(int)$data[$k]['t']+1); $data[$k]=['t'=>$t,'d'=>$rows];
      if (!crm_write_all($data)) return ['ok'=>false,'err'=>'queue-save'];
      crm_journal_append($k,$t,$rows);
      // Queue first: on a crash the old receipt finalizes without POST. Then
      // atomically spend the sole recovery, retaining the original result.
      // From here a crash is uncertain, NOT permission for a third POST.
      $rec=$ctx['record']; $rec['recovery']=['at'=>$now,'by'=>(string)$b['adminId'],'previous'=>$rec['result']];
      $rec['result']=['state'=>'review','reason'=>'recovery-reserved'];
      if (!pv_route_write($s,$ctx['path'],$rec)) return ['ok'=>false,'err'=>'private-dir'];
      $req=$ctx['req']+['path'=>$ctx['path'],'record'=>$rec];
    } finally { pv_route_unlock($fh); }
    unset($data,$rows);
    if (!pv_route_execute($s,$cfg,$id,$job,$req)) return ['ok'=>false,'err'=>'result-save'];
    foreach (pv_route_rows(crm_read_raw(true),$k) as $o) if (pv_route_id($o)===$id && ($o['_pvRoute']['event'] ?? '')===$job['event']) {
      $j=$o['_pvRoute']; return ['ok'=>true,'state'=>$j['state'],'reason'=>$j['reason']];
    }
    return ['ok'=>false,'err'=>'result-save'];
  } finally { pv_route_unlock($lock); }
}
