<?php
/* No mkdir, writable parent of DOCUMENT_ROOT, .htaccess rule or shared /tmp is
 * needed on a new installation. New sidecars sit next to this writable CRM.
 * Both the final AND temporary payloads are authenticated ciphertext even if
 * mistakenly served as static files. PHP execution returns an empty 404. */
const PV_ROUTE_SEAL_KEY = '__PV_SEAL_KEY__'; // per-deployment; never in the browser
const PV_ROUTE_FILE_GUARD = "<?php http_response_code(404); exit; __halt_compiler();\n";

function pv_route_sealed_store($dir) {
  return ['dir'=>$dir,'sealed'=>true,'config'=>$dir.'/.pv-digylog-config.php','lock'=>$dir.'/.pv-digylog-worker.lock'];
}
function pv_route_storage() {
  $local=pv_route_sealed_store(__DIR__); $alt=null; $pinned=null;
  // Some hosts run read-only application code but already give the CRM its
  // own writable data directory. Only consider that existing, fixed directory;
  // don't follow the snapshot's changing primary or make a new outside folder.
  $ext=__DIR__.'/../crm-paraveda-data';
  if (!@is_link($ext) && @is_dir($ext) && ($real=@realpath($ext)) && $real!==__DIR__) $alt=pv_route_sealed_store($real);
  foreach ([$local,$alt] as $candidate) {
    if (!$candidate) continue;
    if (@is_link($candidate['config']) || @is_link($candidate['lock'])) return null;
    $hasConfig=@file_exists($candidate['config']);
    if (!$hasConfig && @glob($candidate['dir'].'/.pv-digylog-num-*.php',GLOB_NOSORT)!==[]) return null;
    if ($hasConfig || @file_exists($candidate['lock'])) {
      if ($pinned) return null;
      $pinned=$candidate;
    }
  }
  // Never elect a different ledger just because opening or locking one failed.
  // Only look for the previous release's existing private state; never create it.
  $root = (string)($_SERVER['DOCUMENT_ROOT'] ?? '');
  $root = $root !== '' ? @realpath($root) : false;
  $old = $root && $root!=='/' ? rtrim(dirname($root),'/').'/.pv-digylog-'.substr(hash('sha256',__DIR__),0,16) : '';
  if ($old !== '' && (@is_link($old) || @file_exists($old))) {
    if (@is_link($old) || !@is_dir($old) || !@is_readable($old) || !@is_executable($old)) return null;
    $cfg = $old.'/config.json';
    if (@is_link($cfg)) return null;
    if (@file_exists($cfg)) {
      if ($pinned) return null;
      return ['dir'=>$old,'sealed'=>false,'config'=>$cfg,'lock'=>$old.'/worker.lock'];
    }
    // A v1 enable could leave just an empty worker.lock before config creation failed.
    // That's safe to ignore. Receipts without their config are not an empty install.
    if (@glob($old.'/num-*.json',GLOB_NOSORT) !== []) return null;
  }
  return $pinned ?? ($alt && !@is_writable($local['dir']) && @is_writable($alt['dir']) ? $alt : $local);
}
function pv_route_cipher() {
  if (function_exists('openssl_encrypt') && function_exists('openssl_decrypt') &&
      function_exists('openssl_get_cipher_methods') && in_array('aes-256-gcm',openssl_get_cipher_methods(),true)) return 'G';
  if (function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_encrypt') && function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_decrypt')) return 'X';
  return '';
}
function pv_route_encode($s,$path,$value) {
  $json=json_encode($value,JSON_UNESCAPED_UNICODE); if (!is_string($json)) return false;
  if (!$s['sealed']) return $json;
  $kind=pv_route_cipher(); $key=hex2bin(PV_ROUTE_SEAL_KEY); $aad="pv-route/v2/".basename($path);
  if ($kind==='G') {
    $iv=random_bytes(12); $tag='';
    $cipher=openssl_encrypt($json,'aes-256-gcm',$key,OPENSSL_RAW_DATA,$iv,$tag,$aad,16);
    if ($cipher===false || strlen($tag)!==16) return false;
    $bytes=$iv.$tag.$cipher;
  } elseif ($kind==='X') {
    $iv=random_bytes(24); $bytes=$iv.sodium_crypto_aead_xchacha20poly1305_ietf_encrypt($json,$aad,$iv,$key);
  } else return false; // never fall back to plaintext on a shared host
  return PV_ROUTE_FILE_GUARD.$kind.base64_encode($bytes);
}
function pv_route_load($s,$path) {
  if (!$s || @is_link($path) || !@is_file($path)) return null;
  $raw=@file_get_contents($path); if (!is_string($raw)) return null;
  if ($s['sealed']) {
    $n=strlen(PV_ROUTE_FILE_GUARD);
    if (strncmp($raw,PV_ROUTE_FILE_GUARD,$n)!==0 || strlen($raw)<=$n) return null;
    $kind=$raw[$n]; $bytes=base64_decode(substr($raw,$n+1),true); if ($bytes===false) return null;
    $key=hex2bin(PV_ROUTE_SEAL_KEY); $aad="pv-route/v2/".basename($path);
    if ($kind==='G' && strlen($bytes)>28 && function_exists('openssl_decrypt'))
      $raw=@openssl_decrypt(substr($bytes,28),'aes-256-gcm',$key,OPENSSL_RAW_DATA,substr($bytes,0,12),substr($bytes,12,16),$aad);
    elseif ($kind==='X' && strlen($bytes)>40 && function_exists('sodium_crypto_aead_xchacha20poly1305_ietf_decrypt'))
      $raw=sodium_crypto_aead_xchacha20poly1305_ietf_decrypt(substr($bytes,24),$aad,substr($bytes,0,24),$key);
    else return null;
    if (!is_string($raw)) return null;
  }
  $v=json_decode($raw,true); return is_array($v)?$v:null;
}
function pv_route_cfg() {
  $s=pv_route_storage(); $bad=['broken'=>true]; if (!$s) return $bad;
  $path=$s['config'];
  if (!@file_exists($path) && !@is_link($path)) return [];
  $c=pv_route_load($s,$path);
  if (!is_array($c) || !is_bool($c['enabled'] ?? null) || !is_string($c['revision'] ?? null) || !preg_match('/^[a-f0-9]{24}$/D',$c['revision'])) return $bad;
  if ($c['enabled'] && (!is_array($c['stores'] ?? null) || (int)($c['network'] ?? 0)<1 || !is_string($c['keyHash'] ?? null) || !preg_match('/^[a-f0-9]{64}$/D',$c['keyHash']))) return $bad;
  return $c;
}
function pv_route_open($path,$mode) {
  if (@is_link($path)) return false;
  $mask=function_exists('umask') ? umask(0077) : false;
  try { return @fopen($path,$mode); } finally { if ($mask!==false) umask($mask); }
}
function pv_route_lock($s,&$busy=null) {
  $busy=false;
  if (!$s) return false;
  $fh=pv_route_open($s['lock'],'c'); // never contains settings or credentials
  if (!$fh) return false;
  $wouldBlock=0;
  if (@flock($fh,LOCK_EX|LOCK_NB,$wouldBlock)) return $fh;
  $busy=$wouldBlock===1; fclose($fh); return false;
}
function pv_route_unlock($fh) { flock($fh,LOCK_UN); fclose($fh); }
function pv_route_receipt_path($s,$id) {
  return $s['sealed'] ? $s['dir'].'/.pv-digylog-num-'.hash('sha256',$id).'.php' : $s['dir'].'/num-'.$id.'.json';
}
function pv_route_write($s,$path,$value,$exclusive=false) {
  if (!$s || @is_link($path)) return false;
  $buf=pv_route_encode($s,$path,$value); if (!is_string($buf)) return false;
  // Atomic replacement or exclusive reservation at its FINAL name. An incomplete
  // reservation is intentionally retained: an ambiguous attempt must never repost.
  $dest=$exclusive ? $path : $s['dir'].'/.pv-digylog-tmp-'.bin2hex(random_bytes(12)).'.php';
  $fh=pv_route_open($dest,'xb'); if (!$fh) return false;
  try { $ok=@fwrite($fh,$buf)===strlen($buf) && @fflush($fh); } finally { fclose($fh); }
  if ($exclusive) return $ok;
  if ($ok && @rename($dest,$path)) return true;
  @unlink($dest); return false;
}
