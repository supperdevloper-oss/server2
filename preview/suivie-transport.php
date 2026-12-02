<?php
/* Volatile test/preview carrier, exact same GET-only wire contract. */
function pv_sv_get($path,$token,$until=null) {
  $demo=json_decode(file_get_contents(__DIR__.'/.demo-routing.json'),true);
  $log=__DIR__.'/.demo-suivie-calls.json'; $counts=json_decode((string)@file_get_contents($log),true) ?: [];
  $hist=strpos($path,'/historics?trackings=')===0; $kind=$hist?'history':($path==='/statuses'?'statuses':'info');
  $counts[$kind]=1+($counts[$kind] ?? 0); file_put_contents($log,json_encode($counts));
  if (!hash_equals($demo['readKey'] ?? $demo['key'],$token)) return [401,'{}',''];
  $routes=json_decode(file_get_contents(__DIR__.'/.demo-carrier.json'),true);
  if (isset($routes[$path])) { $r=$routes[$path];return [$r[0],json_encode($r[1]),$r[2] ?? '']; }
  if ($path==='/statuses') return [200,'[{"id":6,"name":"Livrée"},{"id":8,"name":"Retournée"}]',''];
  if (!$hist) return [404,'{}',''];
  $out=[];foreach(explode(',',substr($path,strlen('/historics?trackings='))) as $key) {
    $r=$routes['/historics?trackings='.$key] ?? null;if (!$r) continue;
    if ($r[0]!==200) return [$r[0],json_encode($r[1]),$r[2] ?? ''];
    $data=$r[1]['data'] ?? $r[1]; if(isset($data[$key]))$out[$key]=$data[$key];
  }
  return [200,json_encode((object)$out),''];
}
function pv_sv_width() { return PV_SV_GROUP; }
function pv_sv_gets($paths,$token,$until) {
  if (count($paths)>pv_sv_width()) throw new LogicException('suivie-wave-size');
  $out=[]; foreach (array_reverse($paths,true) as $tr=>$path) $out[$tr]=pv_sv_get($path,$token,$until);
  return $out; // deliberately reversed: response position cannot identify a parcel
}
