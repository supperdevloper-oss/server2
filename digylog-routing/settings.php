<?php
/* Owner-approved routes, independent of the retired bulk sender and its switches.
 * The packaged hash is a deployment setting, not a CRM user's browser-side password. */
const PV_ROUTE_OWNER_SHA256 = '__PV_OWNER_SHA256__';
function pv_route_presets() {
  return ['Nadia'=>'Inove-shop-ND', 'Somia'=>'Inove-shop-SM', 'Hafida'=>'agent-10',
          'Hajar'=>'Slim-Bio-HJ', 'Meryam'=>'Slim-Bio-MR'];
}
function pv_route_text($s, $max=180) {
  return is_string($s) && strlen($s) <= $max && !preg_match('/[\x00-\x1f\x7f]/', $s) ? trim($s) : '';
}
function pv_route_rows($data, $key) {
  $rows = crm_unwrap($data[$key]['d'] ?? []);
  return is_array($rows) ? $rows : [];
}
function pv_route_user($data, $id) {
  if (!is_int($id) && !is_string($id)) return null;
  foreach (pv_route_rows($data,'paraveda_users_v1') as $u) {
    if (is_array($u) && empty($u['_del']) && isset($u['id']) && (string)$u['id'] === (string)$id) return $u;
  }
  return null;
}
function pv_route_agent($u) {
  return pv_route_text($u['agent'] ?? '') ?: pv_route_text($u['username'] ?? '');
}
function pv_route_native() {
  global $SECRET;
  return hash_equals($SECRET, (string)($_SERVER['HTTP_X_SYNC_TOKEN'] ?? '')) &&
         in_array($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '', ['', 'none', 'same-origin'], true);
}
function pv_route_guard() {
  header_remove('Access-Control-Allow-Origin');
  if (!pv_route_native()) crm_out(['ok'=>false,'err'=>'token'],403);
}
function pv_route_epoch($cfg) {
  return !empty($cfg['enabled']) && ($cfg['scope'] ?? '')===PV_ROUTE_SCOPE && preg_match('/^[a-f0-9]{24}$/D',(string)($cfg['revision'] ?? '')) ? $cfg['revision'] : 'off';
}
function pv_route_hold($cfg) {
  $until=(int)($cfg['holdUntil'] ?? 0);
  return $until===0 || $until>time() ? ($cfg['holdReason'] ?? '') : '';
}
function pv_route_token($cfg, $input='') {
  $env = getenv('DIGYLOG_API_TOKEN');
  $t = is_string($env) && trim($env) !== '' ? $env : ($input !== '' ? $input : ($cfg['apiToken'] ?? ''));
  if ($t === '') { // legacy API Jeton only; no repair, mirror writes or dashboard sessions
    foreach (crm_dl_cfg_paths() as $path) {
      $c=json_decode((string)@file_get_contents($path),true);
      if (isset($c['token']) && is_string($c['token']) && trim($c['token'])!=='') { $t=$c['token']; break; }
    }
  }
  $t=crm_tracking_bearer($t);
  return preg_match('/^[\x21-\x7e]{1,4096}$/D',$t) ? $t : '';
}
function pv_route_legacy() {
  $out=[];
  foreach (crm_dl_cfg_paths() as $path) {
    $c=json_decode((string)@file_get_contents($path),true);
    if (is_array($c)) $out=crm_dl_cfg_merge_missing($out,array_intersect_key($c,['stores'=>1,'network'=>1]));
  }
  return $out;
}
/* Only declared agents and live CRM user accounts are active. Historical orders,
 * guesses, initials and a default store are NOT evidence of a current assignment. */
function pv_route_roster($data, $cfg) {
  $active=[]; $blocked=[]; $preset=[]; $legacy=[];
  foreach (pv_route_rows($data,'paraveda_agent_deleted_v1') as $n) if (is_string($n)) $blocked[crm_agent_key($n)]=1;
  foreach (pv_route_rows($data,'paraveda_agent_names_v1') as $n) if ($n=pv_route_text($n)) $active[crm_agent_key($n)]=$n;
  foreach (pv_route_rows($data,'paraveda_users_v1') as $u) {
    if (is_array($u) && empty($u['_del']) && ($u['role'] ?? '')==='user' && ($n=pv_route_agent($u))!=='') $active[crm_agent_key($n)]=$n;
  }
  $active=array_diff_key($active,$blocked);
  foreach (pv_route_presets() as $n=>$s) $preset[crm_agent_key($n)]=['name'=>$n,'store'=>$s];
  if (!isset($cfg['stores'])) foreach ((array)(pv_route_legacy()['stores'] ?? []) as $n=>$s) $legacy[crm_agent_key($n)]=pv_route_text($s);
  // Confirmed spelling in this CRM: somiya. Don't invent another login and
  // don't conflate two distinct live accounts if both spellings really exist.
  if (isset($active['somiya']) && !isset($active['somia'])) {
    $preset['somiya']=['name'=>$active['somiya'],'store'=>$cfg['stores']['somia'] ?? $preset['somia']['store']];
    unset($preset['somia']);
  }
  $all=[];
  foreach (array_unique(array_merge(array_keys($preset),array_keys($active))) as $k) {
    $all[$k]=['name'=>$active[$k] ?? $preset[$k]['name'], 'active'=>isset($active[$k]),
      'store'=>$cfg['stores'][$k] ?? $preset[$k]['store'] ?? $legacy[$k] ?? ''];
  }
  return $all;
}
function pv_route_http($method,$path,$token,$body=null) {
  if (!function_exists('curl_exec') || !function_exists('curl_init')) return [0,'','no-curl'];
  return crm_dl_http($method,$path,$token,$body,8);
}
function pv_route_directory($path,$token) {
  $r=pv_route_http('GET','/'.$path,$token); $issue=pv_view_issue($r);
  if ($issue!=='') return [null,$issue];
  $j=pv_view_decode($r);
  if (is_array($j) && isset($j[$path])) $j=$j[$path];
  if (!is_array($j) || ($j && array_keys($j)!==range(0,count($j)-1))) return [null,'carrier-response'];
  $list=[];
  foreach ($j as $row) {
    if (!is_array($row)) continue;
    if ($path==='stores' && ($s=pv_route_text($row['name'] ?? $row['store'] ?? ''))!=='') $list[]=$s;
    if ($path==='networks' && isset($row['id']) && is_numeric($row['id']) && (int)$row['id']>0) $list[]=(int)$row['id'];
  }
  return [$list,''];
}
function pv_route_admin($b) {
  pv_route_guard();
  $data=crm_read_raw(true); $me=pv_route_user($data,$b['adminId'] ?? null);
  if (($me['role'] ?? '')!=='admin') crm_out(['ok'=>false,'err'=>'admin-required'],403);
  $cfg=pv_route_cfg();
  if (!empty($cfg['broken'])) crm_out(['ok'=>false,'err'=>'private-config'],503);
  $op=$b['op'] ?? 'get'; $roster=pv_route_roster($data,$cfg);
  if ($op==='get') {
    $recent=[];
    foreach (pv_route_rows($data,'paraveda_orders_v5') as $o) {
      if (!empty($o['_del']) || empty($o['_pvRoute']['state'])) continue;
      $j=$o['_pvRoute']; $state=$j['state'];
      if (in_array($state,['queued','waiting'],true) && $j['epoch']!==pv_route_epoch($cfg)) $state='paused';
      $recent[]=['id'=>(string)$o['id'],'agent'=>$j['agent'],'store'=>$j['store'],'state'=>$state,'reason'=>$j['reason'] ?? '', 'at'=>$j['at']];
    }
    usort($recent,function($a,$b){return $b['at']<=>$a['at'];});
    $proposed=$cfg; foreach ($roster as $k=>$r) $proposed['stores'][$k]=$r['store'];
    crm_out(['ok'=>true,'routingVersion'=>3,'reviewVersion'=>1,'deviceVersion'=>1,'agents'=>array_values($roster),'enabled'=>pv_route_epoch($cfg)!=='off',
      'counts'=>pv_route_counts($data,$proposed,$roster),'hold'=>pv_route_hold($cfg),
      'revision'=>$cfg['revision'] ?? '', 'network'=>(int)($cfg['network'] ?? pv_route_legacy()['network'] ?? 1),
      'hasToken'=>pv_route_token($cfg)!=='', 'envToken'=>trim((string)getenv('DIGYLOG_API_TOKEN'))!=='', 'recent'=>array_slice($recent,0,30)]);
  }
  if ($op==='inspect' || $op==='recover-absent') {
    $id=pv_route_id(['id'=>$b['orderId'] ?? null]); if ($id==='') crm_out(['ok'=>false,'err'=>'bad-num'],400);
    if ($op==='inspect') {
      list($detail,)=pv_route_review_context($id,$data,$cfg,pv_route_storage());
      crm_out(['ok'=>true,'detail'=>$detail]); // never include the private receipt, payload or token
    }
  }
  if (!in_array($op,['test','enable','pause','recover-absent'],true)) crm_out(['ok'=>false,'err'=>'unknown-op'],400);
  $code=pv_route_text($b['ownerCode'] ?? '',256);
  if ($code==='' || !hash_equals(PV_ROUTE_OWNER_SHA256,hash('sha256',$code))) crm_out(['ok'=>false,'err'=>'owner-code'],403);
  if (($b['revision'] ?? null)!==($cfg['revision'] ?? '')) crm_out(['ok'=>false,'err'=>'stale-settings'],409);
  if ($op==='recover-absent') {
    unset($data);
    $r=pv_route_recover_absent($b,$id); crm_out($r,$r['ok']?200:409);
  }
  if ($op==='enable' && ($b['scope'] ?? '')!==PV_ROUTE_SCOPE) crm_out(['ok'=>false,'err'=>'scope-required'],422);
  if ($op!=='pause') {
    $network=filter_var($b['network'] ?? 0,FILTER_VALIDATE_INT,['options'=>['min_range'=>1]]);
    if (!$network || !is_array($b['stores'] ?? null)) crm_out(['ok'=>false,'err'=>'bad-settings'],400);
    // Keep historical explicit mappings for absent accounts; never activate them by their presence alone.
    $stores=$cfg['stores'] ?? []; $toCheck=[];
    foreach ($roster as $k=>$r) {
      $s=$b['stores'][$r['name']] ?? $r['store'];
      if (!is_string($s) || trim($s)!==pv_route_text($s)) crm_out(['ok'=>false,'err'=>'bad-settings'],400);
      $stores[$k]=trim($s); if ($stores[$k]!=='') $toCheck[]=$stores[$k];
    }
    if (!$toCheck) crm_out(['ok'=>false,'err'=>'empty-map'],422);
    $new=pv_route_text($b['apiToken'] ?? '',4103);
    if (!empty($b['apiToken']) && (!$new || trim((string)getenv('DIGYLOG_API_TOKEN'))!=='')) crm_out(['ok'=>false,'err'=>'bad-settings'],400);
    $token=pv_route_token($cfg,$new);
    if ($token==='') crm_out(['ok'=>false,'err'=>'no-digylog-token'],422);
    list($names,$err)=pv_route_directory('stores',$token);
    if ($err!=='') crm_out(['ok'=>false,'err'=>$err],502);
    $missing=array_values(array_unique(array_diff($toCheck,$names)));
    if ($missing) crm_out(['ok'=>false,'err'=>'missing-stores','missing'=>$missing],422);
    list($ids,$err)=pv_route_directory('networks',$token);
    if ($err!=='') crm_out(['ok'=>false,'err'=>$err],502);
    if (!in_array($network,$ids,true)) crm_out(['ok'=>false,'err'=>'network-mismatch','available'=>$ids],422);
    if ($op==='test') {
      $probe=$cfg; $probe['stores']=$stores;
      crm_out(['ok'=>true,'tested'=>true,'counts'=>pv_route_counts($data,$probe,$roster)]);
    }
    $cfg['scope']=PV_ROUTE_SCOPE; unset($cfg['holdReason'],$cfg['holdUntil']);
    if ($new!=='') $cfg['apiToken']=$token;
    $cfg['stores']=$stores; $cfg['network']=$network; $cfg['keyHash']=hash('sha256',$token);
  }
  $storage=pv_route_storage();
  if (!$storage) crm_out(['ok'=>false,'err'=>'private-config'],503);
  if ($storage['sealed'] && pv_route_cipher()==='') crm_out(['ok'=>false,'err'=>'storage-crypto'],503);
  // A moved, inaccessible or half-restored ledger is not a fresh installation.
  // Never create a second empty receipt history when the CRM knows about jobs.
  if (!isset($cfg['revision'])) foreach (pv_route_rows($data,'paraveda_orders_v5') as $o) {
    if (isset($o['_pvRoute']['event'])) crm_out(['ok'=>false,'err'=>'state-missing'],409);
  }
  $lock=pv_route_lock($storage);
  if (!$lock) crm_out(['ok'=>false,'err'=>'busy-or-permission'],503);
  $latest=pv_route_cfg();
  if (!empty($latest['broken']) || ($b['revision'] ?? null)!==($latest['revision'] ?? '')) {
    pv_route_unlock($lock); crm_out(['ok'=>false,'err'=>'stale-settings'],409);
  }
  $cfg['enabled']=$op==='enable';
  if ($cfg!==$latest || $op==='enable') $cfg['revision']=bin2hex(random_bytes(12));
  $ok=pv_route_storage()===$storage && pv_route_write($storage,$storage['config'],$cfg) && pv_route_cfg()===$cfg;
  pv_route_unlock($lock);
  unset($data);
  if ($ok && $cfg['enabled']) pv_route_after_commit(16,true); // enrol existing rows now, no status edit / browser reload required
  crm_out($ok ? ['ok'=>true,'enabled'=>$cfg['enabled']] : ['ok'=>false,'err'=>'private-dir'],$ok?200:503);
}
