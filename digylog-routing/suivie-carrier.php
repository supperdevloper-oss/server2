<?php
/* Seller API reads for Suivie ONLY. No seller-session token, redirects, webhook
 * registration, update-status, label or shipment request. Bound the body while
 * receiving it, not after a potentially huge history has exhausted hosting RAM. */
function pv_sv_get($path,$token) {
  if (!function_exists('curl_exec') || !function_exists('curl_init')) return [0,'','no-curl'];
  $ch=curl_init(crm_dl_base().$path); if (!$ch) return [0,'','transport'];
  $buf=''; $large=false;
  curl_setopt_array($ch,[CURLOPT_HTTPGET=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT=>3,CURLOPT_TIMEOUT=>7,
    CURLOPT_HTTPHEADER=>['Accept: application/json','Referer: https://apiseller.digylog.com','Authorization: Bearer '.$token],
    CURLOPT_WRITEFUNCTION=>function($ch,$part)use(&$buf,&$large){
      if (strlen($buf)+strlen($part)>1048576) { $large=true; return 0; }
      $buf.=$part; return strlen($part);
    }]);
  $ok=curl_exec($ch); $http=(int)curl_getinfo($ch,CURLINFO_HTTP_CODE); curl_close($ch);
  return [$http,$buf,$large?'large':($ok===false?'transport':'')];
}
function pv_sv_error($response) {
  list($code,,$err)=$response;
  if ($code===401 || $code===403) return 'carrier-auth';
  if ($code===429) return 'carrier-busy';
  if ($err==='large' || $code===413 || $code===414) return 'batch-large';
  if ($err==='no-curl') return 'host-no-curl';
  if ($err!=='') return 'carrier-unavailable';
  if (in_array($code,[400,404,422],true)) return 'carrier-not-found';
  return $code>=200 && $code<300?'':'carrier-unavailable';
}
function pv_sv_json($raw) {
  if (strlen($raw)>1048576) return null;
  $j=json_decode($raw,true,32,JSON_BIGINT_AS_STRING);
  if (!is_array($j) || pv_route_denial($j)!=='') return null;
  if (array_key_exists('data',$j)) {
    if (array_diff(array_keys($j),['data','success','isSuccess','message','errors','error'])) return null;
    $j=$j['data'];
  }
  return is_array($j) && pv_route_denial($j)==='' ? $j : null;
}
function pv_sv_fold($v) {
  return strtolower(trim(strtr($v,['É'=>'e','é'=>'e','È'=>'e','è'=>'e','’'=>"'"])));
}
// No prefix or fuzzy matches: e.g. Refusée, Annulée, Retour en cours and
// Non livrée are NOT terminal evidence. An ID cannot override a contrary label.
function pv_sv_status($r,$event=false) {
  $states=[];
  $take=function($v)use(&$states){
    if (!is_string($v) && !is_int($v) || trim((string)$v)==='') { $states['?']=1; return; }
    $v=pv_sv_fold((string)$v);
    if (in_array($v,['livre','livree','delivered','6'],true)) $v='Livrée';
    elseif (in_array($v,['retour','retor','retourne','retournee','returned','8'],true)) $v='Retour';
    else $v='other';
    $states[$v]=1;
  };
  $keys=['statusName','status_name','statut','status','idStatus','statusId','status_id','id_status'];
  if ($event) $keys=array_merge(['new value','newValue','new_value'],$keys);
  foreach ($keys as $k) if (array_key_exists($k,$r)) {
    $v=$r[$k];
    if (in_array($k,['idStatus','statusId','status_id','id_status'],true) && ((!is_int($v) && !is_string($v)) || !preg_match('/^[0-9]+$/D',(string)$v))) return '?';
    if (is_array($v) && in_array($k,['status','statut'],true)) {
      $fields=array_intersect_key($v,array_flip(['name','label','id'])); if (!$fields) return '?';
      foreach ($fields as $field=>$v) {
        if ($field==='id' && ((!is_int($v) && !is_string($v)) || !preg_match('/^[0-9]+$/D',(string)$v))) return '?';
        $take($v);
      }
    } else $take($v);
  }
  return count($states)===1?(string)key($states):'?';
}
function pv_sv_echo_ok($r,$tr,$required=false) {
  $found=false;
  foreach (['tracking','traking','trackingNumber','tracking_number'] as $k) if (array_key_exists($k,$r)) {
    if ((!is_string($r[$k]) && !is_int($r[$k])) || strtoupper(trim((string)$r[$k]))!==$tr) return false;
    $found=true;
  }
  return $found || !$required;
}
// Date-only carrier events span the WHOLE local day. Never infer an ordering
// from array position, US-style slash dates, a generic updated field or old value.
function pv_sv_when($v) {
  if (!is_string($v)) return null; $v=trim($v);
  $v=preg_replace('~^(\d\d)/(\d\d)/(\d{4})(?=\s|$)~','$3-$2-$1',$v);
  if (!preg_match('/^\d{4}-\d\d-\d\d(?:[ T]\d\d:\d\d(?::\d\d(?:\.\d{1,6})?)?(?:Z|[+-]\d\d:\d\d)?)?$/D',$v)) return null;
  try {
    $dt=new DateTimeImmutable($v,new DateTimeZone('Africa/Casablanca')); $err=DateTimeImmutable::getLastErrors();
    if ($err && ($err['warning_count'] || $err['error_count'])) return null;
    $at=$dt->getTimestamp(); return $at<=0?null:[$at,strlen($v)===10?$dt->setTime(23,59,59)->getTimestamp():$at];
  } catch (Throwable $e) { return null; }
}
function pv_sv_history($events,$tr) {
  $max=0; $ends=[]; $edges=[];
  if (!is_array($events) || count($events)>1500) return ['?',0];
  foreach ($events as $i=>$r) {
    if (!is_int($i) || !is_array($r) || !pv_sv_echo_ok($r,$tr)) return ['?',0];
    $type=$r['type'] ?? ''; if (!is_string($type)) return ['?',0];
    $statusEvent=in_array(pv_sv_fold($type),['changement status','changement statut','changement de statut','status','statut','status change'],true);
    if (!$statusEvent && $type!=='') {
      if (preg_match('/statut|status/i',$type)) return ['?',0]; // unknown status-event schema
      continue; // e.g. an address change with a field called 'new value'
    }
    if (!$statusEvent && !array_intersect_key($r,array_flip(['status','statut','statusName','status_name','idStatus','statusId','status_id','id_status']))) {
      if (array_intersect_key($r,array_flip(['new value','newValue','new_value']))) return ['?',0];
      continue;
    }
    $at=pv_sv_when($r['date'] ?? $r['updatedAt'] ?? $r['createdAt'] ?? null); if (!$at) return ['?',0];
    $v=pv_sv_status($r,$statusEvent); $max=max($max,$at[0]); $ends[$v]=max($ends[$v] ?? 0,$at[1]);
    $edges[]=[$at,$v,$r['old value'] ?? $r['oldValue'] ?? null,$r['new value'] ?? $r['newValue'] ?? null];
  }
  $last=array_keys(array_filter($ends,function($end)use($max){return $end>=$max;}));
  if (!$last) return ['?',0];
  $top=array_values(array_filter($edges,function($e)use($max){return $e[0][1]>=$max;}));
  $sig=function($a,$b,$at){return hash('sha256',json_encode([$a,$b,$at]));};
  if (count($last)===1) {
    $e=$top[0]; $edge=count($top)===1 && is_string($e[2]) && is_string($e[3])?$sig(pv_sv_fold($e[2]),pv_sv_fold($e[3]),$e[0]):'';
    return [$last[0],$max,$edge];
  }
  // Many exports date all transitions on one day identically. When the wire
  // supplies a single connected old→new chain, its endpoint is explicit even
  // if the array is reversed. Branches, loops, or missing links need /infos.
  $to=[]; $from=[]; $span=null;
  foreach ($top as $edge) {
    list($at,$v,$old,$new)=$edge;
    if (($span!==null && $span!==$at) || $v==='?' || !is_string($old) || !is_string($new)) return ['?',$max];
    $span=$at; $a=pv_sv_fold($old); $b=pv_sv_fold($new);
    if ($a==='' || $b==='' || $a===$b || isset($to[$a]) || isset($from[$b])) return ['?',$max];
    $to[$a]=$b; $from[$b]=$v;
  }
  $heads=array_diff_key($to,$from); if (count($heads)!==1) return ['?',$max];
  $node=key($heads); $n=count($to); $trail=[];
  for ($i=0;$i<$n && isset($to[$node]);++$i) { $trail[]=$sig((string)$node,$to[$node],$span); $node=$to[$node]; }
  if ($i!==$n || isset($to[$node])) return ['?',$max];
  $end=array_pop($trail); return [$from[$node],$max,$end,$trail];
}
function pv_sv_histories($codes,$token) {
  $r=pv_sv_get('/historics?trackings='.implode(',',array_map('rawurlencode',$codes)),$token);
  if (($err=pv_sv_error($r))!=='') return [$err,[]];
  $j=pv_sv_json($r[1]); if ($j===null) return ['carrier-response',[]];
  if (array_key_exists(0,$j)) return ['carrier-response',[]]; // a list index isn't a numeric parcel code
  $wanted=array_fill_keys($codes,true); $out=[];
  foreach ($j as $k=>$events) {
    $tr=strtoupper((string)$k); if (!isset($wanted[$tr])) continue;
    $out[$tr]=isset($out[$tr])?['?',0]:pv_sv_history($events,$tr);
  }
  // Unexpected nonempty envelope is not proof that a whole batch is absent.
  if ($j && !$out) {
    foreach ($j as $k=>$events) if (pv_sv_code((string)$k)==='' || !is_array($events) || ($events && !isset($events[0]))) return ['carrier-response',[]];
    return ['carrier-not-found',[]]; // different parcel(s); isolate, never apply
  }
  return ['', $out];
}
function pv_sv_info($tr,$token,$floor) {
  $r=pv_sv_get('/order/'.rawurlencode($tr).'/infos',$token); $err=pv_sv_error($r);
  // /infos is optional. One missing/forbidden/temporarily broken parcel read
  // must not stall other verified histories. Retry it in the next sweep.
  if ($r[0]===403 || in_array($err,['carrier-not-found','batch-large','carrier-unavailable'],true)) return ['', ['?',0]];
  if ($err!=='') return [$err,null];
  $j=pv_sv_json($r[1]); if (!$j || !pv_sv_echo_ok($j,$tr)) return ['', ['?',0]];
  $o=$j['order'] ?? $j;
  if (!is_array($o) || pv_route_denial($o)!=='' || ($o!==$j && pv_sv_status($j)!=='?') || !pv_sv_echo_ok($o,$tr,true)) return ['', ['?',0]];
  $v=pv_sv_status($o); $date=$o['updatedAt'] ?? $o['updated_at'] ?? null; $at=pv_sv_when($date);
  if (($date!==null && !$at) || ($at && $at[0]<$floor)) return ['', ['?',0]];
  return ['',[$v,$at?max($floor,$at[0]):max($floor,time())]];
}
