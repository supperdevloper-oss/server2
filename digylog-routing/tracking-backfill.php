<?php
/* Historical Tracking reconciliation. This path has NO carrier transport,
 * creation, worker tick, status transition, config write or receipt mutation.
 * Evidence: an exact verified local receipt, or the owner's same-account
 * seller export, or a previously saved Tracking from this same CRM export
 * once the native file row matches the live row. Never infer missing codes. */
function pv_fill_code($v) {
  $v=is_string($v)?trim($v):'';
  return preg_match('/^[a-z0-9_-]{3,80}$/iD',$v) && preg_match('/[a-z0-9]/i',$v) &&
    !in_array(strtoupper($v),['TRACKING','TRAKING','NULL','UNDEFINED','NAN','NONE','AUCUN','PENDING','EN-ATTENTE'],true) ? $v : '';
}
// Native CSV (yd): 'id' is the actual CRM id, 'idCmd' is a display value.
// This consistency check is not authentication of an arbitrary file. The owner
// must supply an original export from this site. Names/phones stay in the file.
function pv_fill_csv_signature($o,$id) {
  if ($id==='' || strlen($id)>16 || (strlen($id)===16 && strcmp($id,'9007199254740991')>0)) return '';
  $sig=['pv-crm-csv/1',$id];
  foreach (['dateCreation','agent','nom','telephone','produit','ville','adresse'] as $key) {
    $v=$o[$key] ?? ''; if (!is_scalar($v)) return '';
    $v=trim(preg_replace('/\s+/u',' ',(string)$v));
    if (in_array($key,['nom','telephone','produit'],true) && pv_route_blank($v)) return '';
    $sig[]=$key==='dateCreation'?substr($v,0,10):$v;
  }
  $sig[]=!empty($o['_del']) || !empty($o['_d'])?'1':'0';
  return hash('sha256',json_encode($sig,JSON_UNESCAPED_UNICODE|JSON_UNESCAPED_SLASHES|JSON_UNESCAPED_LINE_TERMINATORS));
}
// false is a sticky conflict. A malformed half-pair must still reserve its
// valid half, even if the other Num is unknown, deleted or not in this CRM.
function pv_fill_claim(&$map,$key,$value) {
  if (!array_key_exists($key,$map)) $map[$key]=$value;
  elseif ($map[$key]!==$value) $map[$key]=false;
}
function pv_fill_plan($rows,$pairs,$s,$cfg,$admin,$until,$only=null) {
  $index=[]; $owners=[]; $claims=[]; $sources=[]; $display=[]; $blocked=[]; $stores=[]; $legacyCodes=[];
  $report=[]; $counts=[]; $writes=[]; $csv=[];
  $add=function($id,$code,$src)use(&$owners,&$claims,&$sources,&$display){
    $key=strtoupper($code);
    if ($id!=='') {
      pv_fill_claim($claims,$id,$code!==''?$key:false);
      $sources[$id]=($sources[$id] ?? 0)|$src;
      if ($code!=='') $display[$id]=$display[$id] ?? $code;
    }
    if ($code!=='') pv_fill_claim($owners,$key,$id!==''?$id:false);
  };
  $line=function($id,$code,$state,$source)use(&$report,&$counts){
    $report[]=[$id,$code,$state,$source]; $counts[$state]=($counts[$state] ?? 0)+1;
  };
  foreach ($rows as $i=>$o) {
    if (!is_array($o)) continue;
    $id=pv_route_id($o); $old=$o['tracking'] ?? null;
    // Numeric legacy tracking fields can also occupy a code; never overwrite them.
    // Legacy return lookups also recognize these historical columns. They may
    // reserve a code, but are not themselves proof to fill a missing Tracking.
    foreach (['Tracking','dlTracking','digylogTracking','trackingAlt'] as $alias) {
      if (!isset($o[$alias]) || !is_scalar($o[$alias])) continue;
      $legacy=pv_fill_code((string)$o[$alias]);
      if ($legacy!=='') {
        pv_fill_claim($owners,strtoupper($legacy),$id!==''?$id:false);
        if ($id!=='') pv_fill_claim($legacyCodes,$id,strtoupper($legacy));
      }
    }
    $code=pv_fill_code(is_scalar($old)?(string)$old:'');
    if ($code!=='') pv_fill_claim($owners,strtoupper($code),$id!==''?$id:false);
    if ($id==='') { if ($only===null && empty($o['_del']) && empty($o['_d'])) $line('','','invalid-crm-num',0); continue; }
    if (array_key_exists($id,$index)) { $index[$id]=false; continue; }
    $index[$id]=$i;
    $path=pv_route_receipt_path($s,$id);
    if (!is_link($path) && !is_file($path)) continue;
    $rec=pv_route_load($s,$path); $res=$rec['result'] ?? null; $job=$o['_pvRoute'] ?? [];
    if (!is_array($res) || !in_array($res['state'] ?? '',['created','review'],true)) { $blocked[$id]='receipt-check'; continue; }
    // A review may supply NO code, but its binding still constrains an export.
    if (!is_string($rec['event'] ?? null) || !preg_match('/^[a-f0-9]{24}$/D',$rec['event']) ||
        ($job['event'] ?? null)!==$rec['event'] || crm_agent_key($job['agent'] ?? '')!==crm_agent_key($o['agent'] ?? '') ||
        (array_key_exists('signature',$res) && $res['signature']!==pv_route_signature($o)) ||
        (array_key_exists('binding',$rec) && (!isset($cfg['keyHash'],$cfg['network'],$job['store']) || $rec['binding']!==pv_route_binding($cfg,$job['store'])))) $blocked[$id]='receipt-check';
    if ($res['state']!=='created') continue;
    $code=pv_fill_code($res['tracking'] ?? null); $add($id,$code,1);
    if ($code==='' || ($res['reason'] ?? null)!=='' || !in_array($job['state'] ?? '', ['created','queued'],true)) $blocked[$id]='receipt-check';
  }
  foreach ($pairs as $i=>$pair) {
    $id=pv_route_id(['id'=>$pair[0]]); $code=pv_fill_code($pair[1]);
    $native=count($pair)===5; $add($id,$code,$native?4:2);
    if ($only!==null && $code!=='' && $id!=='') $display[$id]=$code; // phone mode writes the literal from the export, not a receipt spelling
    if ($native && $id!=='') pv_fill_claim($csv,$id,[$pair[3],(int)$pair[4]]);
    if ($id==='' || $code==='') {
      // Return only valid identifiers, never arbitrary CSV text. Row count excludes the header.
      $line($id,$code,'invalid',$i+1); if ($id!=='') $blocked[$id]='source-check';
    }
    if ($id!=='' && isset($pair[2]) && $pair[2]!=='') pv_fill_claim($stores,$id,$pair[2]);
  }
  $hash=hash_init('sha256',HASH_HMAC,hex2bin(PV_ROUTE_SEAL_KEY));
  hash_update($hash,json_encode(['pv-tracking-fill/v1',__DIR__,$admin,$until,$cfg['revision'] ?? '',$pairs]));
  foreach ($index as $n=>$i) {
    // Ownership above is ALWAYS global; writes can be restricted to the phone cohort.
    if ($only!==null && !isset($only[$n])) continue;
    $id=(string)$n; $src=$sources[$id] ?? 0; $key=$claims[$id] ?? false; $code=$display[$id] ?? '';
    if ($i===false) { $line($id,'','duplicate-num',$src); continue; }
    $o=$rows[$i]; $v=$o['tracking'] ?? null; $blank=pv_route_blank($v);
    $old=pv_fill_code(is_scalar($v)?(string)$v:''); $oldKey=strtoupper($old);
    if (!empty($o['_del']) || !empty($o['_d'])) { if ($src) $line($id,'','excluded',$src); continue; }
    $shop=$o['_pvRoute']['store'] ?? ''; if ($shop==='') $shop=$cfg['stores'][crm_agent_key($o['agent'] ?? '')] ?? '';
    if ($shop==='' && !pv_route_blank($o['boutique'] ?? '')) $shop=pv_route_text($o['boutique']);
    if ($blank && $src && $code===$id) $state='reference-as-code'; // Num pasted into both columns is NOT a tracking source
    elseif ($blank && $src && $code!=='' && ($code===pv_route_text($o['idCmd'] ?? '') || (preg_match('/^[0-9]+$/D',$code) && $code===preg_replace('/\D+/','',pv_route_text($o['telephone'] ?? ''))))) $state='not-tracking';
    elseif (isset($blocked[$id])) $state=$blocked[$id];
    elseif ($src && ($key===false || ($owners[$key] ?? false)!==$id)) $state='conflict';
    elseif (isset($csv[$id]) && ($csv[$id]===false || $csv[$id][0]!==pv_fill_csv_signature($o,$id))) $state='csv-check';
    elseif (isset($csv[$id]) && $blank && !empty($o['_f']['tracking']) && (int)$o['_f']['tracking'] >= $csv[$id][1]) $state='csv-cleared';
    elseif (isset($stores[$id]) && ($stores[$id]===false || ($shop!=='' && $stores[$id]!==$shop))) $state='store-check';
    elseif (isset($legacyCodes[$id]) && ($src || !$blank) && ($legacyCodes[$id]===false || $legacyCodes[$id]!==($src?$key:$oldKey))) $state='legacy-conflict';
    elseif (!$blank && ($old==='' || $old===$id || ($owners[$oldKey] ?? false)!==$id || ($src && $oldKey!==$key))) $state='existing-conflict';
    elseif (!$blank) { $state='already'; $code=$old; }
    elseif (!$src) $state='missing';
    elseif (isset($o['_f']) && !is_array($o['_f'])) $state='source-check';
    else {
      $state='ready'; $writes[$i]=$code;
      // Reject a changed/replaced target even if the public pair still looks identical.
      hash_update($hash,json_encode([$id,pv_route_signature($o),$o['_u'] ?? null,$o['_f']['tracking'] ?? null,$v,$o['_pvRoute'] ?? null]));
    }
    $line($id,$code,$state,$src);
  }
  foreach ($claims as $n=>$_) if (!array_key_exists($n,$index)) $line((string)$n,$display[$n] ?? '','unknown',$sources[$n]);
  hash_update($hash,json_encode($report));
  return [$report,$counts,$writes,hash_final($hash)];
}
function pv_fill_run($b,$s,$apply) {
  $cfg=pv_route_cfg(); if (pv_route_storage()!==$s || !empty($cfg['broken'])) return [503,['ok'=>false,'err'=>'private-config']];
  // No previous, cached copy alongside this full primary/mirror read. Apply runs
  // under worker THEN CRM lock, the same order as dispatch/recovery.
  $db=crm_read_raw_fresh(); $k='paraveda_orders_v5'; $admin=(string)$b['adminId'];
  if ((pv_route_user($db,$admin)['role'] ?? '')!=='admin') return [403,['ok'=>false,'err'=>'admin-required']];
  if (!isset($db[$k]['t'],$db[$k]['d']) || !is_array(crm_unwrap($db[$k]['d']))) return [503,['ok'=>false,'err'=>'snapshot-missing']];
  $db[$k]['d']=crm_unwrap($db[$k]['d']); $rows=&$db[$k]['d'];
  $until=$apply?($b['until'] ?? 0):time()+900;
  if (!is_int($until) || $until<time() || $until>time()+900) return [409,['ok'=>false,'err'=>'stale-fill']];
  $phone=in_array($b['op'],['phone-preview','phone-apply'],true);
  if ($phone) {
    list($report,$counts,$writes,$proof,$file)=pv_phone_plan($rows,$b['phones'],$s,$cfg,$admin,$until);
    $mode=['phoneVersion'=>1,'file'=>$file];
  } else {
    list($report,$counts,$writes,$proof)=pv_fill_plan($rows,$b['pairs'],$s,$cfg,$admin,$until);
    $mode=['fillVersion'=>2];
  }
  if (!$apply) return [200,$mode+['ok'=>true,'items'=>$report,'counts'=>(object)$counts,'proof'=>$proof,'until'=>$until]];
  if (!is_string($b['proof'] ?? null) || !hash_equals($proof,$b['proof'])) return [409,['ok'=>false,'err'=>'stale-fill']];
  unset($report); $now=crm_now_ms();
  foreach ($writes as $i=>$code) {
    $o=&$rows[$i]; $stamp=max($now,(int)($o['_f']['tracking'] ?? 0)+1);
    $o['tracking']=$code; $o['_f']['tracking']=$stamp; $o['_u']=max($stamp,(int)($o['_u'] ?? 0)); unset($o);
  }
  if ($writes) {
    crm_backup();
    $t=max($now,(int)$db[$k]['t']+1); $db[$k]['t']=$t;
    if (!crm_write_all($db)) return [503,['ok'=>false,'err'=>'fill-save']];
    crm_journal_append($k,$t,$rows); crm_audit(($phone?'tracking-phone':'tracking-backfill').' | count='.count($writes));
  }
  return [200,['ok'=>true,'written'=>count($writes)]];
}
function pv_fill_request($b) {
  $code=pv_route_text($b['ownerCode'] ?? null,256);
  if ($code==='' || !hash_equals(PV_ROUTE_OWNER_SHA256,hash('sha256',$code))) return [403,['ok'=>false,'err'=>'owner-code']];
  $phone=in_array($b['op'],['phone-preview','phone-apply'],true);
  $apply=in_array($b['op'],['tracking-apply','phone-apply'],true);
  if ($apply && ($b['confirmed'] ?? false)!==true) return [422,['ok'=>false,'err'=>'fill-confirm']];
  $input=$b[$phone?'phones':'pairs'] ?? null;
  if ((!is_string($b['adminId'] ?? null) && !is_int($b['adminId'] ?? null)) ||
      array_key_exists($phone?'pairs':'phones',$b) || !is_array($input) || count($input)>10000) return [422,['ok'=>false,'err'=>'fill-input']];
  if ($phone && !pv_phone_input($input)) return [422,['ok'=>false,'err'=>'phone-input']];
  $i=0; if (!$phone) foreach ($input as $n=>$p) {
    if ($n!==$i++ || !is_array($p) || !in_array(array_keys($p),[[0,1],[0,1,2],[0,1,2,3,4]],true) ||
        !is_string($p[0]) || strlen($p[0])>100 || !is_string($p[1]) || strlen($p[1])>100 ||
        (array_key_exists(2,$p) && (!is_string($p[2]) || $p[2]!==pv_route_text($p[2]))) ||
        (count($p)===5 && (!is_string($p[3]) || !preg_match('/^[0-9a-f]{64}$/D',$p[3]) || !is_string($p[4]) || !preg_match('/^[0-9]{1,14}$/D',$p[4])))) return [422,['ok'=>false,'err'=>'fill-input']];
  }
  $s=pv_route_storage(); if (!$s) return [503,['ok'=>false,'err'=>'private-config']];
  if (!$apply) return pv_fill_run($b,$s,false);
  $worker=pv_route_lock($s); if (!$worker) return [409,['ok'=>false,'err'=>'busy-or-permission']];
  try {
    $fh=pv_route_crm_lock(); if (!$fh) return [503,['ok'=>false,'err'=>'crm-busy']];
    try { return pv_fill_run($b,$s,true); } finally { pv_route_unlock($fh); }
  } finally { pv_route_unlock($worker); }
}
/* Before auto-migrations: explicit preview/apply only, never route work. */
function pv_fill_dispatch() {
  pv_route_guard();
  if (($_SERVER['REQUEST_METHOD'] ?? '')!=='POST' || $_GET['tracking-fill']!=='1') crm_out(['ok'=>false,'err'=>'fill-input'],405);
  $max=4194304; $raw=file_get_contents('php://input',false,null,0,$max+1);
  if ($raw===false || strlen($raw)>$max) crm_out(['ok'=>false,'err'=>'fill-input'],413);
  $b=json_decode($raw,true); unset($raw);
  if (($b['action'] ?? null)!=='digylog_route_settings' || !in_array($b['op'] ?? null,['tracking-preview','tracking-apply','phone-preview','phone-apply'],true)) crm_out(['ok'=>false,'err'=>'fill-input'],422);
  list($status,$result)=pv_fill_request($b); crm_out($result,$status);
}
