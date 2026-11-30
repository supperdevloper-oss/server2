<?php
/* Preview/test double only; all files below are in the volatile WASM filesystem.
 * Never included in any host upload. Do not store the submitted shipping details. */
function pv_route_http($method,$path,$token,$body=null) {
  $dir=__DIR__;
  $demo=json_decode(file_get_contents($dir.'/.demo-routing.json'),true);
  if (!hash_equals($demo['key'],$token)) return [401,'{}',''];
  if ($method==='GET' && in_array($path,['/stores','/networks'],true)) {
    $r=$demo[$path]; return [$r[0],json_encode($r[1]),$r[2] ?? ''];
  }
  if ($method!=='POST' || $path!=='/orders') return [405,'{}',''];
  $attempts=json_decode((string)@file_get_contents($dir.'/.demo-attempts.json'),true) ?: [];
  $row=$body['orders'][0]; $id=$row['num'];
  $attempts[]=['num'=>$id,'store'=>$body['store'],'network'=>$body['network'],'status'=>$body['status'],
    'checkDuplicate'=>$body['checkDuplicate'],'method'=>$method,'path'=>$path,'mode'=>$body['mode'],
    'rowStore'=>$row['store'],'validFields'=>isset($row['name'],$row['phone'],$row['price'],$row['address'],$row['city'],$row['refs'][0]['quantity'])];
  file_put_contents($dir.'/.demo-attempts.json',json_encode($attempts));
  $tracking='DEMO-NEW-'.$id;
  $routes=json_decode(file_get_contents($dir.'/.demo-carrier.json'),true);
  // The duplicate contract is about an existing parcel, not a failed validation request.
  if (isset($routes['/order/'.$tracking.'/infos'])) return [409,'{}',''];
  // Optional contract assertions use only synthetic inputs. Don't log the parcel payload.
  foreach (($demo['expectRow'][$id] ?? []) as $k=>$v) if (!array_key_exists($k,$row) || json_encode($row[$k])!==json_encode($v)) return [422,'{}',''];
  if (isset($demo['reply'])) { $r=$demo['reply']; $reply=[$r[0],json_encode($r[1]),$r[2] ?? '']; if (empty($demo['createdDespiteReply'])) return $reply; }
  $routes['/order/'.$tracking.'/infos']=[200,['tracking'=>$tracking,'status'=>'Non envoyée']];
  $routes['/historics?trackings='.$tracking]=[200,[$tracking=>[['type'=>'Status','newValue'=>'Non envoyée','date'=>gmdate('Y-m-d H:i:s')]]]];
  file_put_contents($dir.'/.demo-carrier.json',json_encode($routes));
  return $reply ?? [201,json_encode([['num'=>$id,'tracking'=>$tracking]]),''];
}
