<?php
/* A carrier phone is an identity claim, not a CRM row ID. Never break ties
 * by date, shop, name, position, a partial suffix or a merchant reference. */
function pv_phone_key($v) {
  if ((!is_string($v) && !is_int($v)) || strlen((string)$v)>180) return '';
  static $digits; if (!$digits) $digits=array_combine(preg_split('//u','٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹０１２３４５６７８９',-1,PREG_SPLIT_NO_EMPTY),str_split(str_repeat('0123456789',3)));
  $v=preg_replace('/^\p{Zs}+|\p{Zs}+$/u','',trim(strtr((string)$v,$digits)));
  if (!preg_match('/^[+(0-9].*[)0-9]$/uD',$v) || preg_match('/^[0-9]{7,}\.\d{1,2}$/D',$v)) return '';
  $v=preg_replace('/[.\p{Zs}\t-]/u','',$v);
  $v=preg_replace('/^(\+212|00212|212)\(0\)/','$1',$v);
  $v=preg_replace('/\(([0-9]+)\)/','$1',$v);
  if (preg_match('/^(?:0?|\+212|00212|212)([5-8][0-9]{8})$/D',$v,$m)) return '0'.$m[1];
  // No suffix matching. Foreign numbers require a full international prefix.
  if (preg_match('/^(?:\+|00)((?!212)[1-9][0-9]{7,14})$/D',$v,$m)) return '+'.$m[1];
  return '';
}
// A cell with two numbers is never a matching key. Reserve recognizable
// pieces as ambiguous, so a second row cannot masquerade as the sole owner.
function pv_phone_block_parts(&$map,$v,$value) {
  if (!is_string($v) || strlen($v)>512) return;
  foreach (['~[\s,;/|\p{Pd}]+~u','~[\r\n,;/|]+|\s+\p{Pd}\s+|\b(?:ou|or)\b|أو~iu'] as $sep) {
    foreach (preg_split($sep,$v,-1,PREG_SPLIT_NO_EMPTY) as $s) {
      $p=pv_phone_key($s); if ($p!=='') $map[$p]=$value;
    }
  }
}
function pv_phone_input($source) {
  if (!$source) return false;
  $i=0; foreach ($source as $n=>$r) {
    if ($n!==$i++ || !is_array($r) || array_keys($r)!==[0,1,2]) return false;
    list($p,$c,$s)=$r;
    if (!is_string($p) || strlen($p)>180 || preg_match('~[^0-9٠-٩۰-۹０-９+.()\p{Zs}/,;|\-]~u',$p) ||
        !is_string($c) || ($c!=='' && (pv_fill_code($c)!==$c || preg_match('/^(?:0+|\d+e[+-]?\d+)$/iD',$c))) ||
        !is_string($s) || $s!==pv_route_text($s)) return false;
  }
  return true;
}
function pv_phone_plan($rows,$source,$s,$cfg,$admin,$until) {
  $phones=[]; $file=[]; $shops=[]; $owners=[]; $issue=[]; $examples=[]; $incomplete=0;
  foreach ($source as $r) {
    list($raw,$code,$shop)=$r; $p=pv_phone_key($raw); $key=strtoupper($code);
    if ($p==='' || $code==='') $incomplete++;
    if ($key!=='') pv_fill_claim($owners,$key,$p!==''?$p:false);
    if ($p==='') { pv_phone_block_parts($issue,$raw,'file-incomplete'); continue; }
    if ($shop!=='') pv_fill_claim($shops,$p,$shop);
    if ($code==='') { $issue[$p]='file-incomplete'; continue; }
    if (!isset($file[$p])) $file[$p]=$code;
    elseif ($file[$p]!==$code) { // don't silently choose a spelling from two distinct literals
      $issue[$p]='file-many';
      if (!isset($examples[$p])) $examples[$p]=[$file[$p]=>$file[$p]];
      if (count($examples[$p])<3) $examples[$p][$code]=$code;
    }
  }
  // Include other agents, periods, drafted/deleted rows and existing codes.
  foreach ($rows as $i=>$o) {
    if (!is_array($o)) continue; $raw=$o['telephone'] ?? ''; $p=pv_phone_key($raw);
    if ($p!=='') pv_fill_claim($phones,$p,$i);
    else pv_phone_block_parts($phones,$raw,false);
  }
  $outside=0; foreach ($file as $p=>$_) if (!array_key_exists($p,$phones)) $outside++;
  $items=[]; $pairs=[]; $targets=[]; $pending=[];
  foreach ($rows as $o) {
    if (!is_array($o) || !empty($o['_d']) || !empty($o['_del'])) continue;
    $id=pv_route_id($o); $p=pv_phone_key($o['telephone'] ?? null);
    $value=$o['tracking'] ?? null; $code=''; $candidate=$file[$p] ?? '';
    if (!pv_route_blank($value)) {
      $code=pv_fill_code(is_scalar($value)?(string)$value:'');
      if (isset($examples[$p])) $state='existing-many';
      else $state=$candidate!=='' && strcasecmp($code,$candidate)!==0?'existing-different':'existing';
    } elseif ($p==='') $state='bad-phone';
    elseif (isset($issue[$p])) {
      $state=$issue[$p]; if (isset($examples[$p])) { $state='file-many'; $code=implode(' · ',$examples[$p]); }
    } elseif ($candidate==='') $state='absent';
    elseif ($phones[$p]===false) $state='crm-many';
    elseif (($owners[strtoupper($candidate)] ?? false)!==$p) $state='shared-code';
    elseif (($shops[$p] ?? '')===false) $state='store-check';
    elseif ($id==='') $state='row-check'; // cannot safely commit a malformed CRM record
    elseif (pv_phone_key($candidate)===$p) $state='not-tracking';
    elseif (in_array($o['_pvRoute']['state'] ?? '',['queued','reserved'],true)) $state='in-flight';
    else {
      $pending[count($items)]=$id; $targets[$id]=true;
      $pairs[]=[$id,$candidate,$shops[$p] ?? '']; $state='pending';
    }
    $items[]=[$p!==''?substr($p,-4):'',$code,$state];
  }
  unset($file,$shops,$phones,$issue,$examples,$owners);
  $writes=[]; $bind='';
  if ($pairs) {
    // Only AFTER the phone join, use internal row identity for the existing
    // global-code, legacy-column and private receipt consistency checks. A
    // receipt outside this cohort must NEVER become an extra write.
    list($checks,,$writes,$bind)=pv_fill_plan($rows,$pairs,$s,$cfg,$admin,$until,$targets);
    $states=[]; foreach ($checks as $r) $states[$r[0]]=[$r[1],$r[2]];
    foreach ($pending as $pos=>$id) {
      list($display,$state)=$states[$id] ?? ['','row-check'];
      $items[$pos][1]=$state==='ready'?$display:'';
      $items[$pos][2]=in_array($state,['duplicate-num','reference-as-code'],true)?'row-check':$state;
    }
  }
  $counts=[]; foreach ($items as $r) $counts[$r[2]]=($counts[$r[2]] ?? 0)+1;
  // Bind even incomplete source claims; previews for the two import modes
  // cannot be replayed across modes, sites, owners, files or target states.
  $hash=hash_init('sha256',HASH_HMAC,hex2bin(PV_ROUTE_SEAL_KEY));
  hash_update($hash,json_encode(['pv-phone/1',__DIR__,$admin,$until,$cfg['revision'] ?? '',$bind]));
  foreach ($source as $r) hash_update($hash,json_encode($r)."\n");
  hash_update($hash,json_encode($items));
  return [$items,$counts,$writes,hash_final($hash),['rows'=>count($source),'incomplete'=>$incomplete,'outside'=>$outside]];
}
