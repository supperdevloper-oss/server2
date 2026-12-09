<?php
/* Seller API reads for Suivie ONLY. No seller-session token, redirects, webhook
 * registration, update-status, label or shipment request. Bound the body while
 * receiving it, not after a potentially huge history has exhausted hosting RAM. */
function pv_sv_get($path,$token,$until=null) {
  $ch=pv_sv_open($path,$token,$until,$sink,$err); if (!$ch) return [0,'',$err];
  try { $ok=curl_exec($ch)!==false; return pv_sv_reply($ch,$sink,$ok); }
  finally { curl_close($ch); }
}
// One small parallel wave, never one connection per CRM order. Hosts without
// curl_multi use the same parser and bounded single GETs, not a different API.
function pv_sv_width() {
  foreach (['init','add_handle','exec','select','info_read','remove_handle','close'] as $fn)
    if (!function_exists('curl_multi_'.$fn)) return 1;
  return PV_SV_GROUP;
}
function pv_sv_open($path,$token,$until,&$sink,&$err) {
  $err='no-curl'; foreach (['curl_exec','curl_init','curl_setopt_array','curl_getinfo','curl_close'] as $fn) if (!function_exists($fn)) return false;
  $seconds=$until===null?7:min(7,(int)floor($until-microtime(true)));
  if ($seconds<1) { $err='tick-end'; return false; }
  $err='transport'; $ch=curl_init(crm_dl_base().$path); if (!$ch) return false;
  $sink=(object)['body'=>'','large'=>false];
  if (!curl_setopt_array($ch,[CURLOPT_HTTPGET=>true,CURLOPT_FOLLOWLOCATION=>false,CURLOPT_CONNECTTIMEOUT=>min(3,$seconds),CURLOPT_TIMEOUT=>$seconds,
    CURLOPT_HTTPHEADER=>['Accept: application/json','Referer: https://apiseller.digylog.com','Authorization: Bearer '.$token],
    CURLOPT_WRITEFUNCTION=>function($ch,$part)use($sink){
      if (strlen($sink->body)+strlen($part)>1048576) { $sink->large=true; return 0; }
      $sink->body.=$part; return strlen($part);
    }])) { curl_close($ch); return false; }
  return $ch;
}
function pv_sv_reply($ch,$sink,$ok) {
  return [(int)curl_getinfo($ch,CURLINFO_HTTP_CODE),$sink->body,$sink->large?'large':($ok?'':'transport')];
}
function pv_sv_gets($paths,$token,$until) {
  if (!$paths) return [];
  if (count($paths)>pv_sv_width()) throw new LogicException('suivie-wave-size');
  if (count($paths)===1) { $k=key($paths); return [$k=>pv_sv_get($paths[$k],$token,$until)]; }
  $mh=curl_multi_init(); $pending=[]; $out=[];
  if (!$mh) return array_fill_keys(array_keys($paths),[0,'','transport']);
  try {
    foreach ($paths as $k=>$path) {
      $ch=pv_sv_open($path,$token,$until,$sink,$err);
      if (!$ch) { $out[$k]=[0,'',$err]; continue; }
      if (curl_multi_add_handle($mh,$ch)!==CURLM_OK) { curl_close($ch); $out[$k]=[0,'','transport']; continue; }
      $pending[$k]=[$ch,$sink];
    }
    while ($pending && microtime(true)<$until) {
      do { $rc=curl_multi_exec($mh,$active); } while ($rc===CURLM_CALL_MULTI_PERFORM && microtime(true)<$until);
      if ($rc!==CURLM_OK) break;
      while ($msg=curl_multi_info_read($mh)) {
        if ($msg['msg']!==CURLMSG_DONE) continue;
        foreach ($pending as $k=>list($ch,$sink)) if ($msg['handle']===$ch) {
          $out[$k]=pv_sv_reply($ch,$sink,$msg['result']===CURLE_OK);
          curl_multi_remove_handle($mh,$ch); curl_close($ch); unset($pending[$k]); break;
        }
      }
      if (!$active || !$pending) break;
      $left=$until-microtime(true); if ($left<=0) break;
      if (curl_multi_select($mh,min(0.25,$left))===-1) usleep(10000);
    }
  } finally {
    foreach ($pending as $k=>list($ch,$sink)) {
      $out[$k]=[0,'',microtime(true)>=$until?'tick-end':'transport'];
      curl_multi_remove_handle($mh,$ch); curl_close($ch);
    }
    curl_multi_close($mh);
  }
  return $out;
}
function pv_sv_error($response) {
  list($code,,$err)=$response;
  if ($code===401 || $code===403) return 'carrier-auth';
  if ($code===429) return 'carrier-busy';
  if ($err==='large' || $code===413 || $code===414) return 'batch-large';
  if ($err==='tick-end') return 'tick-end';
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
// Business enum, never a substring search. The seller's delivered badge can
// have ONE literal trailing star, separated by French typographic whitespace.
// Do not strip qualifiers: "Non livrée *", partial deliveries and pending
// returns are not terminal. Keep pv_sv_fold unchanged for old edge signatures.
function pv_sv_label_text($v) {
  $v=trim(str_replace(["\u{00a0}","\u{202f}"],' ',pv_sv_fold($v)));
  return str_replace("e\u{0301}",'e',$v);
}
function pv_sv_star_text($v) { return is_string($v) && preg_match('/^livree[ \t]*\*$/D',pv_sv_label_text($v)); }
function pv_sv_label($text) {
  $v=pv_sv_label_text($text);
  if (in_array($v,['livre','livree','delivered'],true) || preg_match('/^livree[ \t]*\*$/D',$v)) return 'Livrée';
  if (in_array($v,['retour','retor','retourne','retournee','returned'],true)) return 'Retour';
  return 'other';
}
function pv_sv_id($v) {
  return (is_string($v) || is_int($v)) && preg_match('/^(?:0|[1-9][0-9]{0,8})$/D',(string)$v);
}
// Never assign a dashboard filter or an undocumented number to a terminal
// enum. Only the same Bearer's GET /statuses can resolve a custom ID. Fetch
// lazily, at most once per PHP request/CLI run per credential. No stored token
// or directory cache, no extra read for the ordinary labelled history path.
function pv_sv_directory($token,$until) {
  static $account=null,$result=null;
  $key=hash('sha256',$token); if ($account===$key) return $result;
  $account=$key; $result=['',null]; // null = unusable directory, not a verified empty mapping
  $r=pv_sv_get('/statuses',$token,$until); $err=pv_sv_error($r);
  if ($err!=='') {
    // Optional directory denied/unavailable: custom numbers remain unknown.
    // Never spend the batch or start another request after a rate limit/401.
    if ($r[0]!==403 && in_array($err,['carrier-auth','carrier-busy','tick-end','host-no-curl'],true)) $result[0]=$err;
    return $result;
  }
  $j=pv_sv_json($r[1]); if (!$j || count($j)>512) return $result;
  $map=[]; $idx=0;
  foreach ($j as $i=>$o) {
    if ($i!==$idx++ || !is_array($o) || !pv_sv_id($id=$o['id'] ?? null)) return $result;
    $name=$o['name'] ?? null;
    if (isset($map[$id]) || pv_route_denial($o)!=='' || !is_string($name) || trim($name)==='' || strlen($name)>160) $map[$id]='?';
    else {
      $v=pv_sv_label($name);
      $map[$id]=!array_key_exists('label',$o) || (is_string($o['label']) && pv_sv_label($o['label'])===$v)?$v:'?';
    }
  }
  return $result=['',$map];
}
function pv_sv_value($v,$idField,$lookup) {
  if (!is_string($v) && !is_int($v)) return '?';
  $val=trim((string)$v); if ($val==='' || ($idField && !pv_sv_id($v))) return '?';
  if (!preg_match('/^[0-9]+$/D',$val)) return pv_sv_label($val);
  if (!pv_sv_id($val)) return '?';
  if ($val==='6') return 'Livrée'; if ($val==='8') return 'Retour';
  if (strlen($val)===1) return 'other'; // other documented native IDs (0–9)
  return $lookup ? $lookup($val) : '?';
}
function pv_sv_status_fields() { return ['statusName','status_name','statut','status','idStatus','statusId','status_id','id_status']; }
function pv_sv_status_blank($v) {
  return $v===null || (is_string($v) && in_array(trim($v),['','-','—','–'],true)) || $v===[];
}
function pv_sv_status($r,$event=false,$lookup=null) {
  $states=[]; $ids=[]; $named=false; $unlisted=false;
  $take=function($v,$id)use($lookup,&$states,&$ids,&$named,&$unlisted){
    // Seller responses commonly include several optional aliases, with the
    // unused aliases present as null/empty. Empty fields are absence, not a
    // contradictory status. If every alias is empty the result stays unknown.
    if (pv_sv_status_blank($v)) return;
    $state=pv_sv_value($v,$id,$lookup);
    if ((is_int($v) || is_string($v)) && pv_sv_id(trim((string)$v))) $ids[trim((string)$v)]=true;
    elseif (!$id && is_string($v) && $state!=='?') $named=true;
    if ($state===null) $unlisted=true; else $states[$state]=true;
  };
  $keys=pv_sv_status_fields();
  if ($event) $keys=array_merge(['new value','newValue','new_value'],$keys);
  foreach ($keys as $k) if (array_key_exists($k,$r)) {
    $v=$r[$k]; $id=in_array($k,['idStatus','statusId','status_id','id_status'],true);
    if (is_array($v) && in_array($k,['status','statut'],true)) {
      if (pv_sv_status_blank($v)) continue;
      $fields=array_intersect_key($v,array_flip(['name','label','id'])); if (!$fields) return '?';
      foreach ($fields as $field=>$value) $take($value,$field==='id');
    } else $take($v,$id);
  }
  // A valid seller directory can omit a custom numeric ID. In that case an
  // explicit same-record name is evidence for THIS parcel only, not an ID
  // mapping. A bad/duplicate mapping is '?' and cannot be ignored this way.
  if (count($ids)>1 || ($unlisted && !$named)) return '?';
  return count($states)===1?(string)key($states):'?';
}
// Only an explicitly named status can identify the v3.6.1 starred-label
// reclassification. Not a dashboard filter, motif, location or numeric ID.
function pv_sv_named_star($row,$event=false) {
  $keys=['status','statut','statusName','status_name'];
  if ($event) $keys=array_merge($keys,['new value','newValue','new_value']);
  foreach ($keys as $k) {
    $v=$row[$k] ?? null;
    if (pv_sv_star_text($v)) return true;
    if (in_array($k,['status','statut'],true) && is_array($v) && (pv_sv_star_text($v['name'] ?? null) || pv_sv_star_text($v['label'] ?? null))) return true;
  }
  return false;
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
function pv_sv_history($events,$tr,$lookup=null) {
  $max=0; $dated=[];
  if (!is_array($events) || count($events)>1500) return ['?',0,'why'=>'history-shape'];
  foreach ($events as $i=>$r) {
    if (!is_int($i) || !is_array($r)) return ['?',0,'why'=>'history-shape'];
    if (!pv_sv_echo_ok($r,$tr)) return ['?',0,'why'=>'wrong-parcel'];
    $type=$r['type'] ?? ''; if (!is_string($type)) return ['?',0,'why'=>'history-type'];
    $statusEvent=in_array(pv_sv_fold($type),['changement status','changement statut','changement de statut','changement de status','status','statut','status change'],true);
    $unknown=false;
    if (!$statusEvent && $type!=='') {
      if (!preg_match('/statut|status/i',$type)) continue; // address/phone edit is not evidence
      $unknown=true;
    } elseif (!$statusEvent && !array_intersect_key($r,array_flip(pv_sv_status_fields()))) {
      if (!array_intersect_key($r,array_flip(['new value','newValue','new_value']))) continue;
      $unknown=true;
    }
    $date=$r['date'] ?? $r['updatedAt'] ?? $r['createdAt'] ?? null;
    $at=pv_sv_when($date); if (!$at) return ['?',0,'why'=>'history-date'];
    // Unknown *dated* status types cannot authorize a write, but don't
    // discard a later unambiguous event just because an older type is opaque.
    $max=max($max,$at[0]); $dated[$i]=[$at,$statusEvent,$unknown,$date];
  }
  $ends=[]; $top=[];
  foreach ($dated as $i=>list($at,$statusEvent,$unknown,$date)) {
    if ($at[1]<$max) continue; // don't consult the directory for obsolete statuses
    $r=$events[$i]; $v=$unknown?'?':pv_sv_status($r,$statusEvent,$lookup); $ends[$v]=max($ends[$v] ?? 0,$at[1]);
    $top[]=[$at,$v,$r['old value'] ?? $r['oldValue'] ?? null,$r['new value'] ?? $r['newValue'] ?? null,
      $v==='Livrée' && preg_match('/[ T]\d{2}:\d{2}:\d{2}/',$date) && pv_sv_named_star($r,$statusEvent)];
  }
  $last=array_keys($ends); if (!$last) return ['?',0,'why'=>'history-empty'];
  $sig=function($a,$b,$at){return hash('sha256',json_encode([$a,$b,$at]));};
  if (count($last)===1) {
    $e=$top[0]; $edge=count($top)===1 && is_string($e[2]) && is_string($e[3])?$sig(pv_sv_fold($e[2]),pv_sv_fold($e[3]),$e[0]):'';
    return [$last[0],$max,$edge,[],$ends[$last[0]],'preciseStar'=>count($top)===1 && $e[4],'why'=>'history-status'];
  }
  // Many exports date all transitions on one day identically. When the wire
  // supplies a single connected old→new chain, its endpoint is explicit even
  // if the array is reversed. Branches, loops, or missing links need /infos.
  $to=[]; $from=[]; $span=null;
  foreach ($top as $edge) {
    list($at,$v,$old,$new)=$edge;
    if (($span!==null && $span!==$at) || $v==='?' || !is_string($old) || !is_string($new)) return ['?',$max,4=>max($ends),'why'=>'history-tie'];
    $span=$at; $a=pv_sv_fold($old); $b=pv_sv_fold($new);
    if ($a==='' || $b==='' || $a===$b || isset($to[$a]) || isset($from[$b])) return ['?',$max,4=>max($ends),'why'=>'history-tie'];
    $to[$a]=$b; $from[$b]=$v;
  }
  $heads=array_diff_key($to,$from); if (count($heads)!==1) return ['?',$max,4=>max($ends),'why'=>'history-tie'];
  $node=key($heads); $n=count($to); $trail=[];
  for ($i=0;$i<$n && isset($to[$node]);++$i) { $trail[]=$sig((string)$node,$to[$node],$span); $node=$to[$node]; }
  if ($i!==$n || isset($to[$node])) return ['?',$max,4=>max($ends),'why'=>'history-tie'];
  $end=array_pop($trail); return [$from[$node],$max,$end,$trail,$span[1]];
}
function pv_sv_histories($codes,$token,$until=null,$lookup=null) {
  $r=pv_sv_get('/historics?trackings='.implode(',',array_map('rawurlencode',$codes)),$token,$until);
  return pv_sv_history_reply($codes,$r,$lookup);
}
function pv_sv_history_reply($codes,$r,$lookup=null,$exact=false) {
  if (($err=pv_sv_error($r))!=='') return [$err,[]];
  $j=pv_sv_json($r[1]); if ($j===null) return ['carrier-response',[]];
  if (array_key_exists(0,$j)) return ['carrier-response',[]]; // a list index isn't a numeric parcel code
  $wanted=array_fill_keys($codes,true); $out=[];
  foreach ($j as $k=>$events) {
    $tr=strtoupper((string)$k); if (!isset($wanted[$tr])) continue;
    // A genuinely empty list may be batch truncation. Duplicate normalized
    // keys, wrong echoes and malformed nonempty histories are NOT that case.
    $out[$tr]=array_key_exists($tr,$out)?['?',0,'why'=>'history-duplicate']:($events===[]?null:pv_sv_history($events,$tr,$lookup));
  }
  // Unexpected nonempty envelope is not proof that a whole batch is absent.
  if ($j && !$out) {
    foreach ($j as $k=>$events) if (pv_sv_code((string)$k)==='' || !is_array($events) || ($events && !isset($events[0]))) return ['carrier-response',[]];
    if ($exact) return ['',[$codes[0]=>['?',0,'why'=>'wrong-parcel']]];
    return ['carrier-not-found',[]]; // different parcel(s); isolate, never apply
  }
  return ['', $out];
}
// Read a card as an observation BEFORE comparing clocks. Keep only typed,
// non-identifying facts, never carrier payloads, names, addresses or tokens.
function pv_sv_card($tr,$r,$lookup,$h,$prev) {
  $c=['state'=>'?','at'=>0,'end'=>0,'echo'=>false,'star'=>false,'why'=>'card-shape','missing'=>false];
  $err=pv_sv_error($r);
  if ($r[0]===403 || in_array($err,['carrier-not-found','batch-large'],true)) {
    $c['why']=$r[0]===403?'card-denied':($err==='batch-large'?'batch-large':'card-missing'); $c['missing']=true; return ['',$c];
  }
  if ($err!=='') { $c['why']=$err; return [$err,$c]; }
  $j=pv_sv_json($r[1]); if ($j===null) return ['',$c]; $o=$j['order'] ?? $j;
  if (!is_array($o) || pv_route_denial($o)!=='' || ($o!==$j && array_intersect_key($j,array_flip(pv_sv_status_fields())))) return ['',$c];
  if (!pv_sv_echo_ok($j,$tr) || !pv_sv_echo_ok($o,$tr)) { $c['why']='wrong-parcel'; return ['',$c]; }
  $c['echo']=pv_sv_echo_ok($o,$tr,true);
  if (!array_intersect_key($o,array_flip(pv_sv_status_fields()))) { $c['why']='card-no-status'; $c['missing']=true; return ['',$c]; }
  $date=$o['updatedAt'] ?? $o['updated_at'] ?? null; $at=pv_sv_when($date);
  if ($date!==null && !$at) { $c['why']='card-date'; return ['',$c]; }
  $c['at']=$at?$at[0]:0; $c['end']=$at?$at[1]:0; $c['star']=pv_sv_named_star($o);
  // Don't fetch an optional directory just to decode a stale custom number
  // or an unidentified card. The tightly bounded star repair needs a NAME.
  $stale=$at && ($at[0]<max($h[1],$prev[1]) || ($h[0]==='other' && $at[0]<=$h[4]));
  $c['state']=pv_sv_status($o,false,(!$c['star'] && ($stale || !$c['echo']))?null:$lookup);
  $c['why']=$c['state']==='?'?'card-status':(!$c['echo']?'card-no-echo':'ok');
  $c['missing']=$c['why']==='card-no-echo'; return ['',$c];
}
function pv_sv_card_gate($c,$h,$prev) {
  if (in_array($h['why'] ?? '',['wrong-parcel','history-duplicate','history-date','history-shape','history-type'],true)) return $h['why'];
  if ($c['why']!=='ok') return $c['why']; // a lone /infos ALWAYS requires an exact echo
  $at=$c['at']; $state=$c['state'];
  if ($at && $at<max($h[1],$prev[1])) return 'card-clock';
  // An undated card is useful for a missing history, not evidence that
  // supersedes a contrary dated state. A known terminal mark needs strictly
  // newer contrary evidence (a signed history extension was checked first).
  if ($prev[1] && $state!==$prev[0] && (!$at || ($at===$prev[1] && pv_sv_terminal($prev[0])))) return 'watermark-conflict';
  if ($h[1] && $state!==$h[0] && $at<=($h[4] ?? $h[1])) return 'card-clock';
  // Even an agreeing card at the start of a date-only nonfinal event must
  // not replace the history's end-of-day interval or its edge signature.
  if ($h[0]==='other' && $at<=$h[4]) return 'card-clock';
  return 'ok';
}
function pv_sv_terminal($v) { return $v==='Livrée' || $v==='Retour'; }
function pv_sv_point($r) { return ['state'=>$r[0],'at'=>$r[1]]; }
// The old 'other' mark may be unsigned for Livrée * at this very second.
// Repair only on the unique, precisely dated, EXPLICIT starred latest event
// in a fresh SINGLE-PARCEL keyed history, with an independently agreeing
// current card from /order/{that code}/infos. A card with no echo may only
// corroborate that bound event if it too explicitly says Livrée *. Never
// use the card's earlier metadata clock as the delivery time, nor accept
// a different signature, newer watermark, date-only tie or prior return.
function pv_sv_star_agrees($h,$prev,$card) {
  return $h[0]==='Livrée' && !empty($h['preciseStar']) && $prev[0]==='other' && $prev[1]===$h[1] && empty($prev[2]) &&
    $card['state']==='Livrée' && $card['at']>0 && ($card['why']==='ok' || ($card['why']==='card-no-echo' && $card['star']));
}
function pv_sv_current_history($r,$prev) {
  $extended=!empty($prev[2]) && in_array($prev[2],$r[3] ?? [],true);
  // v3.6.1 may already have signed this very old→new edge as 'other'
  // (e.g. Reportée → Livrée *). Reinterpret identical evidence, not an
  // unrelated event on the same date. Never clear a terminal watermark.
  $sameEdge=$prev[0]==='other' && !empty($prev[2]) && $prev[2]===($r[2] ?? null);
  return $r[0]!=='?' && ($r[1]>$prev[1] || ($r[1]===$prev[1] && ($r[0]===$prev[0] || $extended || $sameEdge)));
}
// Authentication and rate limits take precedence over an individual timeout
// even if responses finish out of order. Never launch another wave on a 429.
function pv_sv_wave_issue($replies,$optional) {
  $err='';
  foreach ($replies as $r) {
    if ($r[0]===401 || (!$optional && $r[0]===403)) return 'carrier-auth';
    $e=pv_sv_error($r);
    if ($e==='carrier-busy' || ($err==='' && in_array($e,['host-no-curl','tick-end'],true))) $err=$e;
  }
  return $err;
}
// The exact timeline is primary, even when a GROUPED history would look
// perfectly valid. An older /infos timestamp is not the transition clock.
// The owner action and the unattended worker run this very same decision.
function pv_sv_decide($h,$prev,$card,$exact,&$why) {
  $current=pv_sv_current_history($h,$prev);
  $gate=pv_sv_card_gate($card,$h,$prev);
  if ($current && pv_sv_terminal($h[0])) {
    // Check finals too: the card can change before the timeline catches up.
    // No optional card is not a veto of dated history; a wrong echo is.
    if ($card['why']==='wrong-parcel') { $why='wrong-parcel'; return ['?',0]; }
    // A strictly later *identified* card is a later observation. Don't lose
    // that floor by subsequently accepting a contrary event older than it.
    if ($gate==='ok' && $card['at']>$h[4]) { $why='card'; return [$card['state'],$card['at']]; }
    if (in_array($card['why'],['card-missing','card-no-status','card-denied','batch-large','carrier-unavailable'],true) ||
        $card['state']===$h[0] || ($card['end']>0 && $card['end']<$h[1])) {
      $why='history'; return $h;
    }
    // A contrary card must be unambiguously newer (including date-only
    // intervals) AND echo this parcel to overrule its final event.
    if ($gate!=='ok') { $why=$gate; return ['?',0]; }
  }
  if ($gate==='ok') { $why='card'; return [$card['state'],$card['at'] ?: max($h[1],$prev[1])]; }
  if ($exact && pv_sv_star_agrees($h,$prev,$card)) { $why='star-agreement'; return $h; }
  if ($current && $h[0]==='other') { $why='history-nonterminal'; return $h; }
  $why=$gate;
  if ($prev[1]>$h[1] && $prev[1]>$card['at']) $why='watermark-newer';
  elseif ($h[1]>0 && $prev[1]===$h[1] && $prev[0]!==$h[0]) $why='watermark-tie';
  return ['?',0];
}
function pv_sv_resolve($batch,$seen,$token,$until,$trace=null) {
  $codes=array_map('strval',array_keys($batch)); $done=[]; $failed=[]; $backstop=null;
  $dirIssue=''; $directory=null;
  $lookup=static function($id)use($token,$until,&$dirIssue,&$directory){
    if ($directory===null) $directory=pv_sv_directory($token,$until);
    $dirIssue=$directory[0]; return $directory[1]===null?'?':($directory[1][$id] ?? null);
  };
  // A local deadline may commit a completed prefix only. If not even one
  // parcel in the prefix was readable, retry rather than spending its quota.
  $prefix=static function()use(&$done,&$failed){return array_diff_key($done,$failed)?$done:[];};
  foreach (array_chunk($codes,pv_sv_width()) as $wave) {
    $paths=[]; $states=[]; $history=[]; $infos=[]; $missing=[];
    foreach ($wave as $tr) {
      $paths[$tr]='/historics?trackings='.rawurlencode($tr);
      $states[$tr]=['?',0]; // cursor order, never cURL completion order
    }
    $replies=pv_sv_gets($paths,$token,$until);
    if (($err=pv_sv_wave_issue($replies,false))!=='') return [$err,$prefix()];
    foreach ($wave as $tr) {
      list($err,$one)=pv_sv_history_reply([$tr],$replies[$tr],$lookup,true);
      if ($dirIssue!=='') return [$dirIssue,$prefix()];
      if ($err!=='' && !in_array($err,['carrier-not-found','batch-large'],true)) {
        $failed[$tr]=$err; continue; // a bad parcel response is not a carrier state
      }
      $h=$one[$tr] ?? ['?',0,'why'=>$err==='batch-large'?'batch-large':'history-missing']; $history[$tr]=$h;
      if ($trace) { $trace->history=pv_sv_point($h); $trace->historyReason=$h[0]==='?'?($h['why'] ?? 'history-status'):'ok'; }
      // No permanent fast path even for a previously final cell: either
      // exact endpoint may be the first to show a subsequent transition.
      $infos[$tr]='/order/'.rawurlencode($tr).'/infos';
    }
    unset($replies); $replies=pv_sv_gets($infos,$token,$until);
    if (($err=pv_sv_wave_issue($replies,true))!=='') return [$err,$prefix()];
    foreach ($infos as $tr=>$_) {
      $h=$history[$tr]; $prev=$seen[$tr] ?? ['',0];
      list($err,$card)=pv_sv_card((string)$tr,$replies[$tr],$lookup,$h,$prev);
      if ($dirIssue!=='') return [$dirIssue,$prefix()];
      $r=pv_sv_decide($h,$prev,$card,true,$why); $states[$tr]=$r;
      if ($trace) {
        $trace->card=['state'=>$card['state'],'at'=>$card['at'],'echo'=>$card['echo']];
        $trace->cardReason=pv_sv_card_gate($card,$h,$prev); $trace->decision=$why;
      }
      if ($err!=='' && $r[0]==='?') $failed[$tr]=$err;
      // Some accounts return history ONLY for a group. Preserve that path
      // as a bounded last resort, never instead of looking at an existing
      // single-key timeline, nor after a contradictory/malformed reply.
      if (count($codes)>1 && ($h['why'] ?? '')==='history-missing' && !pv_sv_terminal($r[0]) &&
          ($card['missing'] || ($card['why']==='ok' && $card['state']==='other'))) $missing[$tr]=$card;
    }
    unset($replies);
    if ($missing) {
      // At most one additional GET per checkpoint (also on a serial host).
      // Parse just the keys that need it, not unrelated custom status IDs.
      if ($backstop===null) $backstop=pv_sv_get('/historics?trackings='.implode(',',array_map('rawurlencode',$codes)),$token,$until);
      if (($err=pv_sv_wave_issue([$backstop],false))!=='') return [$err,$prefix()];
      list($err,$group)=pv_sv_history_reply(array_map('strval',array_keys($missing)),$backstop,$lookup);
      if ($dirIssue!=='') return [$dirIssue,$prefix()];
      foreach ($missing as $tr=>$card) {
        if (isset($group[$tr])) $states[$tr]=pv_sv_decide($group[$tr],$seen[$tr] ?? ['',0],$card,false,$why);
        elseif ($err!=='' && !in_array($err,['batch-large','carrier-not-found'],true) && $states[$tr][0]==='?') $failed[$tr]=$err;
      }
    }
    $done+=$states;
  }
  // Respect account-wide outages. Isolate an individual unreadable parcel;
  // its cell/mark stay untouched and the next automatic sweep revisits it.
  return count($failed)===count($codes)?[reset($failed),[]]:['',$done];
}
