<?php
/* Independent opt-in status reader. No path through the confirmation sender,
 * retired delivery/phone auto guard, webhook, price migrations or generic POST.
 * Browser and local scheduler share a single worker lock, cooldown and cursor. */
const PV_SV_SCOPE='all-tracked-final-v1';
const PV_SV_BATCH=32;
function pv_sv_store() {
  $dirs=[__DIR__]; $other=__DIR__.'/../crm-paraveda-data';
  if (!@is_link($other) && @is_dir($other) && ($dir=@realpath($other)) && $dir!==__DIR__) $dirs[]=$dir;
  $pinned=null; $writable=null;
  foreach ($dirs as $dir) {
    // Even hosts using the old private v1 routing directory MUST encrypt this credential.
    $s=['dir'=>$dir,'sealed'=>true,'config'=>$dir.'/.pv-suivie-config.php','lock'=>$dir.'/.pv-suivie-worker.lock'];
    if (@is_link($s['config']) || @is_link($s['lock'])) return null;
    if (@file_exists($s['config']) || @file_exists($s['lock'])) { if ($pinned) return null; $pinned=$s; }
    if (!$writable && @is_writable($dir)) $writable=$s;
  }
  return $pinned ?? $writable;
}
function pv_sv_cfg($s) {
  if (!$s) return null;
  if (!@file_exists($s['config']) && !@is_link($s['config'])) return ['enabled'=>false,'revision'=>''];
  $c=pv_route_load($s,$s['config']);
  return is_array($c) && ($c['scope'] ?? '')===PV_SV_SCOPE && is_bool($c['enabled'] ?? null) &&
    preg_match('/^[a-f0-9]{24}$/D',$c['revision'] ?? '') && is_array($c['seen'] ?? null) ? $c : null;
}
function pv_sv_token($cfg) {
  if (!empty($cfg['ownKey'])) return $cfg['apiToken'];
  // A PHP-FPM-only environment variable may not be inherited by cron. Use
  // the exact key verified at enrolment, never a different CLI fallback key.
  if (!empty($cfg['webEnv']) && PHP_SAPI==='cli' && trim((string)getenv('DIGYLOG_API_TOKEN'))==='') return $cfg['apiToken'];
  $source=pv_route_cfg(); return empty($source['broken'])?pv_route_token($source):'';
}
function pv_sv_counts() { return ['checked'=>0,'delivered'=>0,'returned'=>0,'same'=>0,'other'=>0,'unverified'=>0,'changedRow'=>0]; }
function pv_sv_ok($more=[]) { return [200,['ok'=>true]+$more]; }
function pv_sv_fail($err,$code=503) { return [$code,['ok'=>false,'err'=>$err]]; }
function pv_sv_save($s,$c) { return pv_sv_store()===$s && pv_route_write($s,$s['config'],$c); }
function pv_sv_public($c,$coverage) {
  // No key/hash, Tracking list, watermark ledger, worker cursor or carrier payload in responses.
  $quote=function($s){return "'".str_replace("'","'\\''",$s)."'";};
  $root=$_SERVER['DOCUMENT_ROOT'] ?? __DIR__;
  return ['suivieVersion'=>1,'enabled'=>$c['enabled'],'revision'=>$c['revision'],'hasToken'=>pv_sv_token($c)!=='',
    'coverage'=>$coverage,'counts'=>$c['counts'] ?? pv_sv_counts(),'completed'=>$c['completed'] ?? 0,
    'lastAt'=>$c['lastAt'] ?? 0,'cronAt'=>$c['cronAt'] ?? 0,'cronRecent'=>($c['cronAt'] ?? 0)>time()-420,'issue'=>$c['issue'] ?? '',
    'held'=>!empty($c['held']),'retry'=>max(0,(int)($c['next'] ?? 0)-time()),
    'command'=>'php '.$quote(__FILE__).' --digylog-suivie '.$quote($root ?: __DIR__)];
}
function pv_sv_code($v) {
  $c=pv_fill_code(is_int($v)?(string)$v:$v);
  return preg_match('/^(?:0+|\d+e[+-]?\d+)$/iD',$c)?'':strtoupper($c);
}
function pv_sv_catalog($rows,&$coverage) {
  $owners=[]; $ids=pv_route_ids($rows); $mismatch=[]; $map=[];
  foreach ($rows as $i=>$o) {
    if (!is_array($o)) continue; $main=pv_sv_code($o['tracking'] ?? null);
    // Even tombstones, drafts and alternate Tracking columns can reserve a
    // code. But only the actual Tracking column may select an order to update.
    foreach (['tracking','Tracking','dlTracking','digylogTracking','trackingAlt'] as $key) {
      if (($c=pv_sv_code($o[$key] ?? null))==='') continue;
      pv_fill_claim($owners,$c,$i); if ($c!==$main) $mismatch[$i]=true;
    }
  }
  $coverage=['published'=>0,'eligible'=>0,'without'=>0,'review'=>0];
  foreach ($rows as $i=>$o) {
    if (!is_array($o) || !empty($o['_del']) || !empty($o['_d'])) continue;
    $coverage['published']++; $v=$o['tracking'] ?? null; $c=pv_sv_code($v);
    if (pv_route_blank($v)) { $coverage['without']++; continue; }
    $phone=preg_match('/^\d+$/D',$c)?pv_phone_key($c):'';
    if ($c==='' || $c===pv_route_id($o) || $c===strtoupper(pv_route_text($o['idCmd'] ?? '')) ||
        ($phone!=='' && $phone===pv_phone_key($o['telephone'] ?? '')) || ($owners[$c] ?? false)!==$i || isset($mismatch[$i]) || ($ids[pv_route_id($o)] ?? 0)!==1 ||
        (isset($o['_f']) && !is_array($o['_f'])) || (isset($o['livraison']) && !is_string($o['livraison']))) { $coverage['review']++; continue; }
    $map[$c]=$i; $coverage['eligible']++;
  }
  ksort($map,SORT_STRING); return $map;
}
function pv_sv_bind($o) {
  return hash('sha256',json_encode([pv_route_id($o),$o['tracking'],$o['livraison'] ?? null,
    $o['_f']['livraison'] ?? null,$o['_f']['tracking'] ?? null,$o['_u'] ?? null]));
}
function pv_sv_rows($db) {
  $entry=$db['paraveda_orders_v5'] ?? []; $rows=crm_unwrap($entry['d'] ?? null);
  return isset($entry['t']) && is_array($rows)?$rows:null;
}
function pv_sv_select($admin,&$c) {
  // Fresh merged primary/mirror/journal, not a browser page/date/status/agent selection.
  $db=crm_read_raw_fresh();
  if ($admin!==null && (pv_route_user($db,$admin)['role'] ?? '')!=='admin') return ['admin-required'];
  $rows=pv_sv_rows($db); if ($rows===null) return ['snapshot-missing'];
  $map=pv_sv_catalog($rows,$coverage); $cursor=$c['cursor'] ?? ''; $batch=[]; $chars=0; $last=true;
  $c['seen']=array_intersect_key($c['seen'] ?? [],$map);
  if ($cursor==='' || !isset($c['ceiling'])) $c['ceiling']=(string)array_key_last($map);
  foreach ($map as $code=>$i) {
    $code=(string)$code; if (strcmp($code,$cursor)<=0) continue;
    if (strcmp($code,$c['ceiling'])>0) break; // a stream of arrivals cannot starve the next sweep
    if (count($batch)>=($c['limit'] ?? PV_SV_BATCH) || $chars+strlen($code)>1600) { $last=false; break; }
    $batch[$code]=pv_sv_bind($rows[$i]); $chars+=strlen($code)+1;
  }
  return ['',$coverage,$batch,$last];
}
function pv_sv_probe($batch,$token) {
  if ($batch) {
    list($err,)=pv_sv_histories(array_map('strval',array_slice(array_keys($batch),0,5)),$token);
    if (!in_array($err,['carrier-not-found','batch-large'],true)) return $err;
  }
  // No history for the sample yet: verify the account's read-only directory.
  // Never retry authentication failures with a different token.
  $r=pv_sv_get('/statuses',$token); if (($err=pv_sv_error($r))!=='') return $err;
  $j=pv_sv_json($r[1]); if (is_array($j)) foreach ($j as $row) if (is_array($row) && isset($row['id']) && is_string($row['name'] ?? null)) return '';
  return 'carrier-response';
}
function pv_sv_commit($batch,$results,$admin,&$counts) {
  $targets=[];
  foreach ($results as $code=>$r) {
    $counts['checked']++;
    if ($r[0]==='?') $counts['unverified']++; elseif ($r[0]==='other') $counts['other']++; else $targets[$code]=$r[0];
  }
  if (!$targets) return '';
  // Worker lock already held. Never hold the CRM lock during carrier I/O.
  global $LOCK_FILE,$MIRROR_FILE;
  $fh=pv_route_lock(['lock'=>$LOCK_FILE]); if (!$fh) return 'crm-busy'; $mirrorLock=null;
  try {
    // Native requests elect their primary at request start. If it changed
    // during the carrier GET, a writer may now use the mirror's .crm.lock.
    if ($MIRROR_FILE) {
      $mirrorLock=pv_route_lock(['lock'=>dirname($MIRROR_FILE).'/.crm.lock']); if (!$mirrorLock) return 'crm-busy';
    }
    $db=crm_read_raw_fresh(); if ($admin!==null && (pv_route_user($db,$admin)['role'] ?? '')!=='admin') return 'admin-required';
    $k='paraveda_orders_v5'; $db[$k]['d']=pv_sv_rows($db); if ($db[$k]['d']===null) return 'snapshot-missing';
    $rows=&$db[$k]['d']; $map=pv_sv_catalog($rows,$coverage); $writes=0; $now=crm_now_ms();
    foreach ($targets as $code=>$value) {
      if (!isset($map[$code]) || $batch[$code]!==pv_sv_bind($rows[$map[$code]])) { $counts['changedRow']++; continue; }
      $o=&$rows[$map[$code]];
      if (($o['livraison'] ?? '')===$value) $counts['same']++;
      else {
        $stamp=max($now,(int)($o['_f']['livraison'] ?? 0)+1,(int)($o['_u'] ?? 0)+1);
        $o['livraison']=$value; $o['_f']['livraison']=$stamp; $o['_u']=$stamp; $writes++; $counts[$value==='Livrée'?'delivered':'returned']++;
      }
      unset($o);
    }
    if ($writes) {
      crm_backup(); $t=max($now,(int)$db[$k]['t']+1); $db[$k]['t']=$t;
      if (!crm_write_all($db)) return 'suivie-save';
      crm_journal_append($k,$t,$rows); crm_audit('digylog-suivie | updated='.$writes);
    }
    return '';
  } finally { if ($mirrorLock) pv_route_unlock($mirrorLock); pv_route_unlock($fh); }
}
function pv_sv_backoff($s,$c,$coverage,$err) {
  $c['issue']=$err; $c['held']=in_array($err,['carrier-auth','no-digylog-token','host-no-curl','key-changed'],true);
  $c['failures']=min(6,($c['failures'] ?? 0)+1);
  $c['next']=time()+min(1800,($err==='carrier-busy'?60:15)*(2**($c['failures']-1)));
  if (!pv_sv_save($s,$c)) return pv_sv_fail('private-dir');
  return pv_sv_ok(pv_sv_public($c,$coverage)); // no cursor advance, no partial batch apply
}
function pv_sv_step($s,$c,$admin,$coverage,$batch,$last,$cli) {
  if (!$c['enabled'] || !empty($c['held']) || ($c['next'] ?? 0)>time()) return pv_sv_ok(pv_sv_public($c,$coverage));
  if ($cli) $c['cronAt']=time();
  $token=pv_sv_token($c);
  if ($token==='' || !hash_equals($c['keyHash'],hash('sha256',$token))) return pv_sv_backoff($s,$c,$coverage,'key-changed');
  $results=[]; $usedInfo=false;
  if ($batch) {
    list($err,$history)=pv_sv_histories(array_map('strval',array_keys($batch)),$token);
    if (in_array($err,['batch-large','carrier-not-found'],true)) {
      if (count($batch)>1) {
        $c['resume']=$c['resume'] ?? (string)array_key_last($batch);
        $c['limit']=max(1,intdiv(count($batch),2)); $c['next']=time()+4;
        return pv_sv_save($s,$c)?pv_sv_ok(pv_sv_public($c,$coverage)):pv_sv_fail('private-dir');
      }
      $err=''; // confirm separately against exact infos; never guess a missing code
    }
    if ($err!=='') return pv_sv_backoff($s,$c,$coverage,$err);
    foreach ($batch as $code=>$_) {
      $tr=(string)$code; $r=$history[$code] ?? ['?',0]; $prev=$c['seen'][$code] ?? ['',0];
      $extended=!empty($prev[2]) && in_array($prev[2],$r[3] ?? [],true);
      if ($r[0]==='?' || $r[1]<$prev[1] || ($r[1]===$prev[1] && $r[0]!==$prev[0] && !$extended)) {
        // At most one additional GET per tick. Advance only over the finished
        // prefix: many ambiguous/missing histories cannot starve later codes.
        if ($usedInfo) { $last=false; break; } $usedInfo=true;
        list($err,$r)=pv_sv_info($tr,$token,max($prev[1],$r[1]));
        if ($err!=='') return pv_sv_backoff($s,$c,$coverage,$err);
      }
      $results[$code]=$r;
    }
  }
  $counts=$c['cursor']===''?pv_sv_counts():$c['counts'];
  if (($err=pv_sv_commit($batch,$results,$admin,$counts))!=='') return pv_sv_fail($err,$err==='admin-required'?403:503);
  foreach ($results as $code=>$r) if ($r[0]!=='?') $c['seen'][$code]=array_slice($r,0,3);
  $c['counts']=$counts; $c['issue']=''; $c['held']=false; $c['failures']=0; $c['lastAt']=time();
  $c['cursor']=$last?'':(string)array_key_last($results); $c['next']=time()+($last?300:4);
  if ($last) $c['completed']=time();
  if ($last || (isset($c['resume']) && strcmp($c['cursor'],$c['resume'])>=0)) { $c['limit']=PV_SV_BATCH; unset($c['resume']); }
  return pv_sv_save($s,$c)?pv_sv_ok(pv_sv_public($c,$coverage)):pv_sv_fail('private-dir');
}
function pv_sv_service($op,$admin,$b=[],$cli=false) {
  $s=pv_sv_store(); $c=pv_sv_cfg($s); if ($c===null) return pv_sv_fail('private-config');
  if ($cli && (!$c['enabled'] || ((!empty($c['held']) || ($c['next'] ?? 0)>time()) && ($c['cronAt'] ?? 0)>time()-240))) {
    return pv_sv_ok(['idle'=>true,'issue'=>$c['issue'] ?? '','retry'=>max(0,($c['next'] ?? 0)-time())]);
  }
  $lock=null;
  if ($op!=='view') {
    if (in_array($op,['enable','pause'],true)) {
      $owner=pv_route_text($b['ownerCode'] ?? null,256);
      if ($owner==='' || !hash_equals(PV_ROUTE_OWNER_SHA256,hash('sha256',$owner))) return pv_sv_fail('owner-code',403);
    }
    $lock=pv_route_lock($s,$busy); if (!$lock) return pv_sv_fail($busy?'suivie-busy':'busy-or-permission',$busy?409:503);
  }
  try {
    if (pv_sv_store()!==$s || ($c=pv_sv_cfg($s))===null) return pv_sv_fail('private-config');
    if ($cli && (!$c['enabled'] || !empty($c['held']) || ($c['next'] ?? 0)>time())) {
      if ($c['enabled'] && ($c['cronAt'] ?? 0)<=time()-240) {
        $c['cronAt']=time(); if (!pv_sv_save($s,$c)) return pv_sv_fail('private-dir');
      }
      return pv_sv_ok(['idle'=>true,'issue'=>$c['issue'] ?? '','retry'=>max(0,($c['next'] ?? 0)-time())]);
    }
    $plan=pv_sv_select($admin,$c); if ($plan[0]!=='') return pv_sv_fail($plan[0],$plan[0]==='admin-required'?403:503);
    list(,$coverage,$batch,$last)=$plan;
    if ($op==='view') return pv_sv_ok(pv_sv_public($c,$coverage));
    if ($op==='step') return pv_sv_step($s,$c,$admin,$coverage,$batch,$last,$cli);
    if (($b['revision'] ?? null)!==$c['revision']) return pv_sv_fail('stale-settings',409);
    if ($op==='enable') {
      if (($b['scope'] ?? null)!==PV_SV_SCOPE) return pv_sv_fail('suivie-scope',422);
      if (pv_route_cipher()==='') return pv_sv_fail('storage-crypto');
      $input=$b['apiToken'] ?? ''; if (!is_string($input) || strlen($input)>4103) return pv_sv_fail('bad-settings',422);
      $token=$input!==''?crm_tracking_bearer($input):pv_sv_token($c);
      if (!preg_match('/^[\x21-\x7e]{1,4096}$/D',$token)) return pv_sv_fail('no-digylog-token',422);
      // Probe read permission BEFORE saving any key or changing the running configuration.
      $err=pv_sv_probe($batch,$token); if ($err!=='') return pv_sv_fail($err,502);
      if ((pv_route_user(crm_read_raw_fresh(),$admin)['role'] ?? '')!=='admin') return pv_sv_fail('admin-required',403);
      $keyHash=hash('sha256',$token); $seen=($c['keyHash'] ?? '')===$keyHash?$c['seen']:[];
      $own=$input!=='' || !empty($c['ownKey']); $env=!$own && trim((string)getenv('DIGYLOG_API_TOKEN'))!=='';
      $c=['enabled'=>true,'scope'=>PV_SV_SCOPE,'keyHash'=>$keyHash,'ownKey'=>$own,'webEnv'=>$env,'apiToken'=>$own||$env?$token:'',
        'cursor'=>'','counts'=>pv_sv_counts(),'seen'=>$seen,'next'=>0];
    } elseif ($op==='pause' && $c['revision']!=='') { $c['enabled']=false; }
    else return pv_sv_fail('suivie-input',422);
    $c['revision']=bin2hex(random_bytes(12));
    return pv_sv_save($s,$c)?pv_sv_ok(pv_sv_public($c,$coverage)):pv_sv_fail('private-dir');
  } finally { if ($lock) pv_route_unlock($lock); }
}
function pv_sv_dispatch() {
  pv_route_guard();
  if (($_SERVER['REQUEST_METHOD'] ?? '')!=='POST' || $_GET['suivie']!=='1') crm_out(['ok'=>false,'err'=>'suivie-input'],405);
  $raw=file_get_contents('php://input',false,null,0,12289); $b=is_string($raw) && strlen($raw)<=12288?json_decode($raw,true):null;
  $op=$b['op'] ?? ''; $admin=$b['adminId'] ?? null; $keys=['action','op','adminId'];
  if ($op==='enable' || $op==='pause') $keys=array_merge($keys,['revision','ownerCode']);
  if ($op==='enable') $keys=array_merge($keys,['scope','apiToken']);
  if (!is_array($b) || ($b['action'] ?? '')!=='digylog_suivie' || !in_array($op,['view','enable','pause','step'],true) ||
    (!is_int($admin) && !is_string($admin)) || array_diff(array_keys($b),$keys)) crm_out(['ok'=>false,'err'=>'suivie-input'],422);
  list($http,$reply)=pv_sv_service($op,$admin,$b); crm_out($reply,$http);
}
function pv_sv_cron() {
  $end=microtime(true)+40;
  for ($i=0;$i<8 && microtime(true)<$end;$i++) {
    list($http,$r)=pv_sv_service('step',null,[],true);
    if (($r['err'] ?? '')==='suivie-busy') return 0; // another cron/browser owns the same worker
    if ($http!==200 || !empty($r['issue'])) { echo 'Suivie: '.($r['err'] ?? $r['issue']).PHP_EOL; return 1; }
    $wait=$r['retry'] ?? 0; if ($wait>5 || !empty($r['idle']) || microtime(true)+$wait>=$end) break;
    if ($wait>0) sleep($wait);
  }
  return 0;
}
