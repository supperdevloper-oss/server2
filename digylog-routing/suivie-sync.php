<?php
/* Independent opt-in status reader. No path through the confirmation sender,
 * retired delivery/phone auto guard, webhook, price migrations or generic POST.
 * Browser and local scheduler share a single worker lock, cooldown and cursor. */
const PV_SV_SCOPE='all-tracked-final-v1';
const PV_SV_READER='3.6.4';
const PV_SV_PER_MINUTE=25; // eligible parcels actually checked, not writes or HTTP requests
const PV_SV_GROUP=5;       // checkpoint between groups; never fan out over the backlog
function pv_sv_minute() { return intdiv(time(),60)*60; }
function pv_sv_pace($c) { return $c['pace'] ?? ['minute'=>0,'checked'=>0,'written'=>0]; }
// Counts successful *CLI* checkpoints, not manual repairs, page steps,
// distinct shipments or the carrier's sales/delivery totals for that day.
function pv_sv_cron_today($c) {
  $day=(new DateTimeImmutable('@'.time()))->setTimezone(new DateTimeZone('Africa/Casablanca'))->format('Y-m-d');
  $old=$c['cronToday'] ?? []; if (($old['day'] ?? '')!==$day) $old=[];
  $out=['day'=>$day];
  foreach (['checked','delivered','returned','lastWriteAt'] as $k) $out[$k]=(int)($old[$k] ?? 0);
  return $out;
}
function pv_sv_room($c,$minute=null) {
  $p=pv_sv_pace($c); return PV_SV_PER_MINUTE-($p['minute']>=($minute ?? pv_sv_minute())?$p['checked']:0);
}
function pv_sv_cron_recent($c) { return ($c['cronAt'] ?? 0)>time()-150; }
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
  if (isset($c['pace'])) {
    $p=$c['pace'];
    if (!is_array($p) || count($p)!==3 || !is_int($p['minute'] ?? null) || $p['minute']<0 || $p['minute']%60!==0 ||
        !is_int($p['checked'] ?? null) || $p['checked']<0 || $p['checked']>PV_SV_PER_MINUTE ||
        !is_int($p['written'] ?? null) || $p['written']<0 || $p['written']>$p['checked']) return null;
  }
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
  return ['suivieVersion'=>1,'readerVersion'=>PV_SV_READER,
    'cronReader'=>(($c['readerAt'] ?? -1)===($c['cronAt'] ?? 0) && ($c['cronBuild'] ?? '')===PV_SV_READER)?PV_SV_READER:null,
    'enabled'=>$c['enabled'],'revision'=>$c['revision'],'hasToken'=>pv_sv_token($c)!=='',
    'coverage'=>$coverage,'counts'=>$c['counts'] ?? pv_sv_counts(),'completed'=>$c['completed'] ?? 0,
    'lastAt'=>$c['lastAt'] ?? 0,'cronAt'=>$c['cronAt'] ?? 0,'cronRecent'=>pv_sv_cron_recent($c),'issue'=>$c['issue'] ?? '',
    'pace'=>['target'=>PV_SV_PER_MINUTE]+pv_sv_pace($c),'cronToday'=>pv_sv_cron_today($c),
    'held'=>!empty($c['held']),'retry'=>max(0,(int)($c['next'] ?? 0)-time()),
    'command'=>'php '.$quote(__FILE__).' --digylog-suivie '.$quote($root ?: __DIR__)];
}
function pv_sv_code($v) {
  $c=pv_fill_code(is_int($v)?(string)$v:$v);
  return preg_match('/^(?:0+|\d+e[+-]?\d+)$/iD',$c)?'':strtoupper($c);
}
function pv_sv_catalog($rows,&$coverage,$inspect=null,&$why=null) {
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
  if ($inspect!==null) {
    if (!array_key_exists($inspect,$owners)) $why='not-in-crm';
    elseif ($owners[$inspect]===false) $why='tracking-duplicate';
    else {
      $o=$rows[$owners[$inspect]]; $why=(!empty($o['_del']) || !empty($o['_d']))?'not-published':'alternate-only';
    }
  }
  foreach ($rows as $i=>$o) {
    if (!is_array($o) || !empty($o['_del']) || !empty($o['_d'])) continue;
    $coverage['published']++; $v=$o['tracking'] ?? null; $c=pv_sv_code($v);
    if (pv_route_blank($v)) { $coverage['without']++; continue; }
    $id=pv_route_id($o); $phone=preg_match('/^\d+$/D',$c)?pv_phone_key($c):'';
    if ($c==='') $reason='invalid-row';
    elseif (($owners[$c] ?? false)!==$i) $reason='tracking-duplicate';
    elseif (isset($mismatch[$i])) $reason='tracking-conflict';
    elseif (($ids[$id] ?? 0)!==1) $reason='row-id';
    elseif ($c===$id || $c===strtoupper(pv_route_text($o['idCmd'] ?? '')) || ($phone!=='' && $phone===pv_phone_key($o['telephone'] ?? ''))) $reason='not-parcel-code';
    elseif ((isset($o['_f']) && !is_array($o['_f'])) || (isset($o['livraison']) && !is_string($o['livraison']))) $reason='invalid-row';
    else $reason='eligible';
    if ($inspect===$c) $why=$reason; // explain the exact selector used by the unattended sweep
    if ($reason!=='eligible') { $coverage['review']++; continue; }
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
  $map=pv_sv_catalog($rows,$coverage); $cursor=$c['cursor'] ?? ''; $batch=[]; $last=true;
  $c['seen']=array_intersect_key($c['seen'] ?? [],$map);
  if ($cursor==='' || !isset($c['ceiling'])) $c['ceiling']=(string)array_key_last($map);
  foreach ($map as $code=>$i) {
    $code=(string)$code; if (strcmp($code,$cursor)<=0) continue;
    if (strcmp($code,$c['ceiling'])>0) break; // a stream of arrivals cannot starve the next sweep
    if (count($batch)>=PV_SV_GROUP) { $last=false; break; }
    $batch[$code]=pv_sv_bind($rows[$i]);
  }
  return ['',$coverage,$batch,$last];
}
function pv_sv_probe($batch,$token) {
  if ($batch) {
    list($err,)=pv_sv_histories([(string)array_key_first($batch)],$token);
    if (!in_array($err,['carrier-not-found','batch-large'],true)) return $err;
  }
  // No history for the sample yet: verify the account's read-only directory.
  // Never retry authentication failures with a different token.
  $r=pv_sv_get('/statuses',$token); if (($err=pv_sv_error($r))!=='') return $err;
  $j=pv_sv_json($r[1]); if (is_array($j)) foreach ($j as $row) if (is_array($row) && isset($row['id']) && is_string($row['name'] ?? null)) return '';
  return 'carrier-response';
}
function pv_sv_commit($batch,$results,$admin,&$counts,&$changed) {
  $targets=[]; $changed=[];
  foreach ($results as $code=>$r) {
    $counts['checked']++;
    if ($r[0]==='?') $counts['unverified']++;
    elseif ($r[0]==='other') $counts['other']++;
    elseif (pv_sv_terminal($r[0]) && isset($batch[$code])) $targets[$code]=$r[0];
    else return 'suivie-input';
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
    $rows=&$db[$k]['d']; $map=pv_sv_catalog($rows,$coverage); $writes=[]; $now=crm_now_ms();
    foreach ($targets as $code=>$value) {
      if (!isset($map[$code]) || $batch[$code]!==pv_sv_bind($rows[$map[$code]])) { $counts['changedRow']++; $changed[$code]=true; continue; }
      $o=&$rows[$map[$code]];
      if (($o['livraison'] ?? '')===$value) $counts['same']++;
      else {
        $stamp=max($now,(int)($o['_f']['livraison'] ?? 0)+1,(int)($o['_u'] ?? 0)+1);
        $o['livraison']=$value; $o['_f']['livraison']=$stamp; $o['_u']=$stamp; $writes[$code]=pv_sv_bind($o); $counts[$value==='Livrée'?'delivered':'returned']++;
      }
      unset($o);
    }
    if ($writes) {
      crm_backup(); $t=max($now,(int)$db[$k]['t']+1); $db[$k]['t']=$t;
      if (!crm_write_all($db)) return 'suivie-save';
      crm_journal_append($k,$t,$rows);
      // Verify through the CRM's normal merged read path, still under the
      // writer locks. Never advance a watermark/cursor on an unverified save.
      unset($rows,$db,$map); $rows=pv_sv_rows(crm_read_raw_fresh());
      if ($rows===null) return 'readback-mismatch';
      $map=pv_sv_catalog($rows,$coverage);
      foreach ($writes as $code=>$bind) if (!isset($map[$code]) || pv_sv_bind($rows[$map[$code]])!==$bind) return 'readback-mismatch';
      crm_audit('digylog-suivie | updated='.count($writes));
    }
    return '';
  } finally { if ($mirrorLock) pv_route_unlock($mirrorLock); pv_route_unlock($fh); }
}
function pv_sv_write_results($batch,$results,$admin,$before,&$counts,$until,&$changed=null) {
  // A short CRM save in another tab needn't waste an entire cron minute. Retry
  // just the local commit, with fresh locks/snapshot; never repeat seller GETs.
  $lockEnd=min($until,microtime(true)+0.6);
  do {
    $counts=$before; $fail=pv_sv_commit($batch,$results,$admin,$counts,$changed);
    if ($fail!=='crm-busy' || microtime(true)>=$lockEnd) break;
    usleep(75000);
  } while (true);
  return $fail;
}
function pv_sv_backoff($s,$c,$coverage,$err) {
  $c['issue']=$err; $c['held']=in_array($err,['carrier-auth','no-digylog-token','host-no-curl','key-changed'],true);
  $c['failures']=min(6,($c['failures'] ?? 0)+1);
  $c['next']=time()+min(1800,($err==='carrier-busy'?60:15)*(2**($c['failures']-1)));
  if (!pv_sv_save($s,$c)) return pv_sv_fail('private-dir');
  return pv_sv_ok(pv_sv_public($c,$coverage)); // no cursor advance, no partial batch apply
}
function pv_sv_step($s,$c,$admin,$coverage,$batch,$last,$cli,$until) {
  $start=pv_sv_minute(); $room=pv_sv_room($c,$start);
  if (!$c['enabled'] || !empty($c['held']) || ($c['next'] ?? 0)>time() || $room<=0) return pv_sv_ok(pv_sv_public($c,$coverage));
  if ($cli) { $c['readerAt']=$c['cronAt']=time(); $c['cronBuild']=PV_SV_READER; }
  $token=pv_sv_token($c);
  if ($token==='' || !hash_equals($c['keyHash'],hash('sha256',$token))) return pv_sv_backoff($s,$c,$coverage,'key-changed');
  // Don't get permanently stuck replaying five pairs of reads when the
  // seller repeatedly rate-limits that checkpoint. Backoff is already over;
  // retry a smaller prefix, still under the SAME automatic minute allowance.
  if (($c['issue'] ?? '')==='carrier-busy' && ($c['failures'] ?? 0)>=2) $room=min($room,$c['failures']===2?2:1);
  if (count($batch)>$room) { $batch=array_slice($batch,0,$room,true); $last=false; }
  $results=[]; $err='';
  if ($batch) list($err,$results)=pv_sv_resolve($batch,$c['seen'],$token,$until);
  // No cursor movement / "checked" inflation on a failed read or write. Only
  // a fully finished prefix can be checkpointed when the local time budget ends.
  if ($err!=='' && $err!=='tick-end') return pv_sv_backoff($s,$c,$coverage,$err);
  if ($err==='tick-end') {
    if (!$results) {
      if ($cli && !pv_sv_save($s,$c)) return pv_sv_fail('private-dir'); // heartbeat, not progress
      return pv_sv_ok(['idle'=>true]+pv_sv_public($c,$coverage));
    }
    $last=false;
  }
  $before=$c['cursor']===''?pv_sv_counts():$c['counts'];
  $written=$before['delivered']+$before['returned'];
  $fail=pv_sv_write_results($batch,$results,$admin,$before,$counts,$until,$changed);
  if ($fail==='admin-required') return pv_sv_fail($fail,403);
  if ($fail!=='') return pv_sv_backoff($s,$c,$coverage,$fail);
  foreach ($results as $code=>$r) if ($r[0]!=='?' && !isset($changed[$code])) $c['seen'][$code]=array_slice($r,0,3);
  $p=pv_sv_pace($c); $minute=max($start,pv_sv_minute());
  if ($results) {
    if ($p['minute']<$minute) $p=['minute'=>$minute,'checked'=>0,'written'=>0];
    $p['checked']+=count($results); $p['written']+=$counts['delivered']+$counts['returned']-$written;
    $c['pace']=$p;
    if ($cli) {
      $day=pv_sv_cron_today($c); $day['checked']+=count($results);
      foreach (['delivered','returned'] as $k) $day[$k]+=$counts[$k]-$before[$k];
      if ($counts['delivered']+$counts['returned']>$written) $day['lastWriteAt']=time();
      $c['cronToday']=$day;
    }
  }
  $c['counts']=$counts; $c['issue']=''; $c['held']=false; $c['failures']=0; $c['lastAt']=time();
  $c['cursor']=$last?'':(string)array_key_last($results);
  // Anchor to the calendar minute, not finish time + 60. The latter would
  // skip every other minute on a real once-per-minute scheduler. Keep v3.6's
  // cursor, ceiling, counters and watermarks; discard obsolete split hints only.
  unset($c['limit'],$c['resume']);
  $c['next']=$last || $p['checked']>=PV_SV_PER_MINUTE?max($minute,$p['minute'])+60:0;
  if ($last) $c['completed']=time();
  return pv_sv_save($s,$c)?pv_sv_ok(pv_sv_public($c,$coverage)):pv_sv_fail('private-dir');
}
// Deliberate owner check. Does not run from a click on the read-only Tracking
// viewer. Keep the 25 automatic sweep slots (and its cursor/counters) intact;
// ONE additional parcel per rolling 60s at most, shared lock & carrier backoff.
function pv_sv_one_plan($admin,$tr,&$coverage) {
  $db=crm_read_raw_fresh(); if ($admin===null || (pv_route_user($db,$admin)['role'] ?? '')!=='admin') return ['admin-required'];
  $rows=pv_sv_rows($db); if ($rows===null) return ['snapshot-missing'];
  $map=pv_sv_catalog($rows,$coverage,$tr,$why); if (!isset($map[$tr])) return ['',$why];
  $row=$rows[$map[$tr]]; $cell=$row['livraison'] ?? '';
  // Free-form customer data must never appear in a diagnostic response.
  if (!in_array($cell,['Livrée','Retour','Expédier vers',''],true)) $cell='other';
  return ['','eligible',pv_sv_bind($row),$cell,pv_route_id($row)];
}
function pv_sv_one($s,$c,$admin,$b) {
  $tr=is_string($b['tracking'] ?? null)?pv_sv_code($b['tracking']):'';
  if ($tr==='') return pv_sv_fail('one-tracking',422);
  $plan=pv_sv_one_plan($admin,$tr,$coverage);
  if ($plan[0]!=='') return pv_sv_fail($plan[0],$plan[0]==='admin-required'?403:503);
  if (($b['revision'] ?? null)!==$c['revision']) return pv_sv_fail('stale-settings',409);
  $report=(object)['at'=>time(),'outcome'=>$plan[1],'before'=>$plan[3] ?? null,'after'=>null];
  $reply=function($out)use(&$c,$coverage,$report){ $report->outcome=$out; return pv_sv_ok(['one'=>$report]+pv_sv_public($c,$coverage)); };
  if ($plan[1]!=='eligible') return $reply($plan[1]);
  if (!$c['enabled']) return $reply('disabled');
  if (!empty($c['held']) || (!empty($c['issue']) && ($c['next'] ?? 0)>time())) return $reply($c['issue'] ?: 'deferred');
  if (($c['oneAt'] ?? 0)+60>time()) { $report->retry=$c['oneAt']+60-time(); return $reply('one-cooldown'); }
  $token=pv_sv_token($c);
  $backoff=function($err)use($s,&$c,$coverage,$report) {
    list($status,$body)=pv_sv_backoff($s,$c,$coverage,$err); $report->outcome=$err; if ($status===200) $body['one']=$report;
    return [$status,$body];
  };
  if ($token==='' || !hash_equals($c['keyHash'],hash('sha256',$token))) return $backoff('key-changed');
  $viewer=pv_view_token(); // compare locally: different keys need not mean different sellers
  $report->viewerKey=$viewer===''?'not-set':(hash_equals($token,$viewer)?'same':'different');
  $c['oneAt']=time(); if (!pv_sv_save($s,$c)) return pv_sv_fail('private-dir'); // reserve BEFORE I/O, even on a timeout
  if (isset($c['seen'][$tr])) $report->previous=pv_sv_point($c['seen'][$tr])+['signed'=>!empty($c['seen'][$tr][2])];
  $until=microtime(true)+18; $batch=[$tr=>$plan[2]];
  list($err,$results)=pv_sv_resolve($batch,$c['seen'],$token,$until,$report);
  if ($err==='tick-end') return $reply('tick-end');
  if ($err!=='') return $backoff($err);
  if (!isset($results[$tr])) return $reply('incomplete');
  $r=$results[$tr]; $fail=pv_sv_write_results($batch,$results,$admin,pv_sv_counts(),$counts,$until);
  if ($fail==='admin-required') return pv_sv_fail($fail,403);
  if ($fail!=='') return $backoff($fail);
  // Do not infer success from a button press or cached counters. Read the
  // same merged, journal-replayed server row that will be served to the CRM.
  $after=pv_sv_one_plan($admin,$tr,$coverage);
  if ($after[0]!=='') return pv_sv_fail($after[0],$after[0]==='admin-required'?403:503);
  if ($after[1]!=='eligible' || $after[4]!==$plan[4]) return $reply('row-changed');
  $report->after=$after[3];
  if ($counts['changedRow'] || (!$counts['delivered'] && !$counts['returned'] && $after[2]!==$plan[2])) return $reply('row-changed');
  if (pv_sv_terminal($r[0]) && $after[3]!==$r[0]) return $reply('readback-mismatch');
  if ($r[0]!=='?') {
    $c['seen'][$tr]=array_slice($r,0,3); if (!pv_sv_save($s,$c)) return pv_sv_fail('private-dir');
  }
  return $reply($r[0]==='?'?'unverified':($r[0]==='other'?'nonterminal':($counts['same']?'already':'saved')));
}
function pv_sv_service($op,$admin,$b=[],$cli=false,$until=null) {
  $s=pv_sv_store(); $c=pv_sv_cfg($s); if ($c===null) return pv_sv_fail('private-config');
  if ($cli && !$c['enabled']) return pv_sv_ok(['idle'=>true]);
  if (!$cli && $op==='step' && pv_sv_cron_recent($c)) $op='view'; // also protects already-open v3.6 pages
  $lock=null;
  if ($op!=='view') {
    if (in_array($op,['enable','pause','one'],true)) {
      $owner=pv_route_text($b['ownerCode'] ?? null,256);
      if ($owner==='' || !hash_equals(PV_ROUTE_OWNER_SHA256,hash('sha256',$owner))) return pv_sv_fail('owner-code',403);
    }
    $lock=pv_route_lock($s,$busy);
    if (!$lock) {
      // A concurrent status tick is normal. An authorised browser observes the
      // last committed progress instead of flashing an error or spawning work.
      if ($busy && !$cli && $op==='step') return pv_sv_service('view',$admin);
      return pv_sv_fail($busy?'suivie-busy':'busy-or-permission',$busy?409:503);
    }
  }
  try {
    if (pv_sv_store()!==$s || ($c=pv_sv_cfg($s))===null) return pv_sv_fail('private-config');
    if ($cli && (!$c['enabled'] || !empty($c['held']) || ($c['next'] ?? 0)>time() || pv_sv_room($c)<=0)) {
      if ($c['enabled'] && ($c['cronAt'] ?? 0)<pv_sv_minute()) {
        $c['readerAt']=$c['cronAt']=time(); $c['cronBuild']=PV_SV_READER; if (!pv_sv_save($s,$c)) return pv_sv_fail('private-dir');
      }
      return pv_sv_ok(['idle'=>true,'issue'=>$c['issue'] ?? '']);
    }
    if ($op==='one' && !$cli) return pv_sv_one($s,$c,$admin,$b);
    $plan=pv_sv_select($admin,$c); if ($plan[0]!=='') return pv_sv_fail($plan[0],$plan[0]==='admin-required'?403:503);
    list(,$coverage,$batch,$last)=$plan;
    if ($op==='view' || (!$cli && $op==='step' && pv_sv_cron_recent($c))) return pv_sv_ok(pv_sv_public($c,$coverage));
    if ($op==='step') return pv_sv_step($s,$c,$admin,$coverage,$batch,$last,$cli,$until ?? microtime(true)+19);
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
      $day=pv_sv_cron_today(($c['keyHash'] ?? '')===$keyHash?$c:[]);
      $c=['enabled'=>true,'cronToday'=>$day,'oneAt'=>$c['oneAt'] ?? 0,'pace'=>pv_sv_pace($c),'scope'=>PV_SV_SCOPE,'keyHash'=>$keyHash,'ownKey'=>$own,'webEnv'=>$env,'apiToken'=>$own||$env?$token:'',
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
  if ($op==='one') $keys[]='tracking';
  if (in_array($op,['enable','pause','one'],true)) $keys=array_merge($keys,['revision','ownerCode']);
  if ($op==='enable') $keys=array_merge($keys,['scope','apiToken']);
  if (!is_array($b) || ($b['action'] ?? '')!=='digylog_suivie' || !in_array($op,['view','enable','pause','step','one'],true) ||
    (!is_int($admin) && !is_string($admin)) || array_diff(array_keys($b),$keys)) crm_out(['ok'=>false,'err'=>'suivie-input'],422);
  list($http,$reply)=pv_sv_service($op,$admin,$b); crm_out($reply,$http);
}
function pv_sv_cron() {
  $until=microtime(true)+48; $minute=pv_sv_minute(); $busy=0;
  // One existing Hestia tick drains the shared allowance, even when EVERY
  // tracking needs a second lookup. Release the worker lock between groups so
  // pause takes effect. No sleep per parcel and no second daemon or cron job.
  for ($i=0;$i<PV_SV_PER_MINUTE && microtime(true)<$until && pv_sv_minute()===$minute;$i++) {
    list($http,$r)=pv_sv_service('step',null,[],true,$until);
    if (($r['err'] ?? '')==='suivie-busy') {
      if (++$busy>=4) break;
      usleep(250000); continue;
    }
    if ($http!==200 || !empty($r['issue'])) { echo 'Suivie: '.($r['err'] ?? $r['issue']).PHP_EOL; return 1; }
    if (!empty($r['idle']) || ($r['retry'] ?? 0)>0) break;
  }
  return 0;
}
