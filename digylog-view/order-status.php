<?php
/* On-demand parcel tracking. Not a sender, webhook, reconciliation job or proxy.
 * The caller cannot choose a URL, a credential, a phone search or a write method. */
function pv_view_token() {
  // Unlike crm_dl_cfg_get(), this read must not "heal" or overwrite config files.
  $token = getenv('DIGYLOG_API_TOKEN');
  if ($token === false || trim($token) === '') {
    $token = '';
    foreach (crm_dl_cfg_paths() as $path) {
      $cfg = json_decode((string)@file_get_contents($path), true);
      if (isset($cfg['token']) && is_string($cfg['token']) && trim($cfg['token']) !== '') {
        $token = $cfg['token']; break;
      }
    }
  }
  $token = crm_tracking_bearer($token);
  return preg_match('/^[\x21-\x7e]{1,4096}$/D', $token) ? $token : '';
}

function pv_view_get($path, $token) {
  if (!function_exists('curl_exec')) return array(0, '', 'no-curl');
  return crm_dl_http('GET', $path, $token, null, 8);
}

function pv_view_issue($response) {
  $code = $response[0];
  if ($code === 401 || $code === 403) return 'carrier-auth';
  if ($code === 404) return 'carrier-not-found';
  if ($code === 429) return 'carrier-busy';
  if ($code === 0 && $response[2] === 'no-curl') return 'host-no-curl';
  if ($code < 200 || $code >= 300) return 'carrier-unavailable';
  return '';
}

function pv_view_fail($reason) {
  $codes = array('carrier-not-found'=>404, 'carrier-busy'=>429, 'host-no-curl'=>503);
  crm_out(array('ok'=>false, 'err'=>$reason), isset($codes[$reason]) ? $codes[$reason] : 502);
}

function pv_view_decode($response) {
  if (pv_view_issue($response) !== '' || strlen($response[1]) > 2097152) return null;
  $j = json_decode($response[1], true);
  if (!is_array($j) || (isset($j['success']) && !$j['success']) || (isset($j['isSuccess']) && !$j['isSuccess']) || !empty($j['error'])) return null;
  return isset($j['data']) && is_array($j['data']) ? $j['data'] : $j;
}

function pv_view_text($row, $keys) {
  if (!is_array($row)) return '';
  foreach ($keys as $k) {
    if (!isset($row[$k])) continue;
    $v = $row[$k];
    if (is_array($v)) $v = $v['name'] ?? $v['label'] ?? '';
    if (!is_string($v) && !is_int($v)) continue;
    $v = trim((string)$v);
    if ($v !== '' && strlen($v) <= 512) return $v;
  }
  return '';
}

function pv_view_history($raw, $tracking) {
  if (!is_array($raw)) return null;
  // GET /historics returns {TRACKING: [events]}. Never use another parcel's list.
  $rows = null;
  foreach ($raw as $key=>$items) if (strtoupper((string)$key) === $tracking && is_array($items)) { $rows=$items; break; }
  if ($rows === null) return $raw === array() ? array() : null;
  $out = array();
  foreach ($rows as $r) {
    if (!is_array($r)) continue;
    $type = crm_tracking_norm(pv_view_text($r, array('type')));
    if ($type !== '' && strpos($type, 'statut') === false && strpos($type, 'status') === false) continue;
    // A generic 'new value' from an address/phone/price edit is NOT a shipment status.
    $keys = array('statusName','status','statut');
    if ($type !== '') $keys = array_merge(array('new value','newValue','new_value'), $keys);
    $status = pv_view_text($r, $keys);
    if ($status === '') continue;
    $date = pv_view_text($r, array('date','updatedAt','createdAt'));
    // Preserve the displayed carrier date. Disambiguate French dd/mm/yyyy
    // before sorting; strtotime alone interprets slashes as US month/day.
    $sortable = preg_replace('~^(\d{2})/(\d{2})/(\d{4})(?=\s|$)~', '$3-$2-$1', $date);
    $out[] = array('status'=>$status, 'date'=>$date, 'location'=>pv_view_text($r, array('location','hub','hubName')),
      '_time'=>$date === '' ? 0 : (int)strtotime($sortable), '_seq'=>count($out));
  }
  // Newest first; Digylog's audit list is oldest first for tied dates.
  usort($out, function($a,$b) { return ($b['_time'] <=> $a['_time']) ?: ($b['_seq'] <=> $a['_seq']); });
  foreach ($out as &$event) { unset($event['_time'], $event['_seq']); } unset($event);
  return $out;
}

function crm_dl_order_status($b) {
  // The main POST handler has already checked the sync secret. Don't accept a
  // query-string token or cross-origin browser reads for this carrier action.
  header_remove('Access-Control-Allow-Origin');
  if (empty($_SERVER['HTTP_X_SYNC_TOKEN']) || ($_SERVER['HTTP_SEC_FETCH_SITE'] ?? '') === 'cross-site') {
    crm_out(array('ok'=>false, 'err'=>'token'), 403);
  }
  $id = $b['orderId'] ?? null;
  $tracking = isset($b['tracking']) && is_string($b['tracking']) ? strtoupper(trim($b['tracking'])) : '';
  if ((!is_int($id) && !is_string($id)) || !preg_match('/^\d{1,20}$/D', (string)$id) || !preg_match('/^[A-Z0-9_-]{3,80}$/D', $tracking)) {
    crm_out(array('ok'=>false, 'err'=>'bad-tracking'), 400);
  }
  $snapshot = crm_read_raw();
  $orders = crm_unwrap($snapshot['paraveda_orders_v5']['d'] ?? array());
  $matched = false; $count = 0;
  foreach ((array)$orders as $o) {
    if (!is_array($o) || !empty($o['_del']) || !empty($o['_d']) || strtoupper(trim((string)($o['tracking'] ?? ''))) !== $tracking) continue;
    $count++;
    if ((string)($o['id'] ?? '') === (string)$id) $matched = true;
  }
  if (!$matched) crm_out(array('ok'=>false,'err'=>'tracking-not-in-crm'), 404);
  if ($count !== 1) crm_out(array('ok'=>false,'err'=>'ambiguous-tracking'), 409);
  $token = pv_view_token();
  if ($token === '') crm_out(array('ok'=>false,'err'=>'no-digylog-token'), 503);

  $key = rawurlencode($tracking);
  $infoResponse = pv_view_get('/order/' . $key . '/infos', $token);
  $infoIssue = pv_view_issue($infoResponse);
  if (in_array($infoIssue, array('carrier-auth','carrier-busy','host-no-curl'), true)) pv_view_fail($infoIssue);
  $info = pv_view_decode($infoResponse);
  if (isset($info['order']) && is_array($info['order'])) $info = $info['order'];
  $echo = pv_view_text($info, array('tracking','traking'));
  if ($echo !== '' && strtoupper($echo) !== $tracking) pv_view_fail('wrong-parcel');
  $status = pv_view_text($info, array('statusName','status_name','statut','status'));
  $statusId = pv_view_text($info, array('idStatus','statusId','status_id'));
  if (preg_match('/^\d+$/D', $status)) { $statusId = $status; $status = ''; }

  $historyResponse = pv_view_get('/historics?trackings=' . $key, $token);
  $historyIssue = pv_view_issue($historyResponse);
  $history = pv_view_history(pv_view_decode($historyResponse), $tracking);
  if ($history === null && $historyIssue === '') $historyIssue = 'carrier-response';
  $history = $history ?? array();
  $updated = pv_view_text($info, array('updatedAt','updated_at'));
  $source = 'infos';
  if ($status === '' && $statusId !== '') {
    $known = array(0=>'Non envoyée', 2=>'Reçu', 3=>'En cours de livraison', 4=>'Injoignable', 5=>'Reportée', 6=>'Livrée', 7=>'Annulée', 8=>'Retournée', 9=>'Refusée');
    $status = $known[$statusId] ?? '';
  }
  if ($status === '' && $history) { $status=$history[0]['status']; $updated=$history[0]['date']; $source='historics'; }
  if ($status === '' && preg_match('/^\d+$/D', $statusId)) $status = 'Statut Digylog #' . $statusId;
  if ($updated === '' && $history && $history[0]['status'] === $status) $updated = $history[0]['date'];
  if ($status === '') pv_view_fail($historyIssue && $historyIssue !== 'carrier-not-found' ? $historyIssue : ($infoIssue ?: 'no-status'));
  $location = pv_view_text($info, array('location','hubName','hub_name','hub'));
  if ($location === '') foreach ($history as $event) if ($event['location'] !== '') { $location=$event['location']; break; }
  crm_out(array('ok'=>true, 'order'=>array('tracking'=>$tracking, 'status'=>$status,
    'source'=>$source, 'updatedAt'=>$updated, 'location'=>$location, 'history'=>$history, 'historyIssue'=>$historyIssue)));
}
