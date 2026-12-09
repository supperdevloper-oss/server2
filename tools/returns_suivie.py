"""Narrow source patch that links an accepted return scan to the CRM Suivie field.

The protected API source remains inside the source archive or an encrypted release;
this module never extracts or writes deployment credentials or CRM snapshots.
"""


def _replace_once(source: bytes, old: bytes, new: bytes) -> bytes:
    count = source.count(old)
    if count != 1:
        raise ValueError('Unexpected returns source; refusing a broad patch')
    return source.replace(old, new, 1)


def _function(source: bytes, start: bytes, end: bytes) -> tuple[bytes, bytes, bytes]:
    if source.count(start) != 1 or source.count(end) != 1:
        raise ValueError('Unexpected returns API structure')
    a, b = source.index(start), source.index(end)
    if a >= b:
        raise ValueError('Unexpected returns API order')
    return source[:a], source[a:b], source[b:]


def patch_returns_api(source: bytes) -> bytes:
    """A physical return scan is the Suivie declaration for the exact CRM row.

    Orders not already marked as Retour are held at "À vérifier" so scanning
    cannot silently bypass the existing intact-product control before restocking.
    """
    find_start = b'function crm_returns_find_order(&$orders,$query,&$matches) {'
    find_end = b'\nfunction crm_returns_scan($b) {'
    find_prefix, finder, find_suffix = _function(source, find_start, find_end)
    finder = _replace_once(finder,
        b"if(!is_array($o)||!empty($o['_del']))continue;",
        b"if(!is_array($o)||!empty($o['_del'])||!empty($o['_d']))continue;")
    source = find_prefix + finder + find_suffix

    start, end = b'function crm_returns_scan($b) {', b'\nfunction crm_returns_control($b) {'
    prefix, scan, suffix = _function(source, start, end)

    old_gate = b"""  $o=$orders[$idx];$override=!empty($b['override']);$reason=trim((string)(isset($b['overrideReason'])?$b['overrideReason']:''));
  if(!crm_returns_is_return($o)){
    if(!$override){if($fh){@flock($fh,LOCK_UN);@fclose($fh);}crm_out(array('ok'=>false,'err'=>'not-declared-return','canOverride'=>$actor['role']==='admin'||$actor['role']==='supervisor','resolvedTracking'=>$resolved),409);}
    $oa=crm_returns_actor($b,$data,'override');if(empty($oa['ok'])||$reason===''){if($fh){@flock($fh,LOCK_UN);@fclose($fh);}crm_out(array('ok'=>false,'err'=>'override-forbidden-or-reason-required'),403);}
  }
"""
    new_gate = b"""  $o=$orders[$idx];$override=!empty($b['override']);$reason=trim((string)(isset($b['overrideReason'])?$b['overrideReason']:''));$wasDeclaredReturn=crm_returns_is_return($o);
  /* On this dedicated physical-return scanner, a unique accepted scan declares
     the return. A state not already classified as a return stays held for review. */
  if($override){$oa=crm_returns_actor($b,$data,'override');if(empty($oa['ok'])||$reason===''){if($fh){@flock($fh,LOCK_UN);@fclose($fh);}crm_out(array('ok'=>false,'err'=>'override-forbidden-or-reason-required'),403);}}
"""
    scan = _replace_once(scan, old_gate, new_gate)

    old_scan = """  $now=crm_returns_iso();$r['tracking_number']=$tr;if(strcasecmp($query,$tr)!==0)$r['qr_code']=$query;$r['warehouse_status']=$override?'À vérifier':'Reçu au dépôt';$r['scanned_at']=$now;$r['scanned_by']=$actor['name'];$r['scanned_by_id']=$actor['id'];$r['updated_at']=$now;if($override){$r['override_reason']=$reason;$r['override_by']=$actor['name'];}
""".encode('utf-8')
    new_scan = """  $now=crm_returns_iso();if(!$wasDeclaredReturn||$override||empty($r['returned_at']))$r['returned_at']=$now;$r['tracking_number']=$tr;if(strcasecmp($query,$tr)!==0)$r['qr_code']=$query;$needsReview=!$wasDeclaredReturn||$override;$r['warehouse_status']=$needsReview?'À vérifier':'Reçu au dépôt';$r['scanned_at']=$now;$r['scanned_by']=$actor['name'];$r['scanned_by_id']=$actor['id'];$r['updated_at']=$now;if($override){$r['override_reason']=$reason;$r['override_by']=$actor['name'];}
""".encode('utf-8')
    scan = _replace_once(scan, old_scan, new_scan)

    old_order = b"""  $ms=(int)(microtime(true)*1000);$data['paraveda_returns_v1']=array('t'=>$ms,'d'=>array_values($records));if(!isset($o['_f'])||!is_array($o['_f']))$o['_f']=array();$o['warehouseReturnStatus']=$r['warehouse_status'];$o['returnScannedAt']=$now;$o['returnScannedBy']=$actor['name'];$o['_f']['warehouseReturnStatus']=$ms;$o['_f']['returnScannedAt']=$ms;$o['_f']['returnScannedBy']=$ms;$o['_u']=$ms;$orders[$idx]=$o;$ot=isset($data['paraveda_orders_v5']['t'])?(int)$data['paraveda_orders_v5']['t']:0;$data['paraveda_orders_v5']=array('t'=>max($ot+1,$ms),'d'=>array_values($orders));
"""
    new_order = b"""  $ms=(int)(microtime(true)*1000);$data['paraveda_returns_v1']=array('t'=>$ms,'d'=>array_values($records));if(!isset($o['_f'])||!is_array($o['_f']))$o['_f']=array();$suivieBefore=(string)(isset($o['livraison'])?$o['livraison']:'');$suivieUpdated=$suivieBefore!=='Retour';$o['livraison']='Retour';if($suivieUpdated)$o['_f']['livraison']=$ms;$o['warehouseReturnStatus']=$r['warehouse_status'];$o['returnScannedAt']=$now;$o['returnScannedBy']=$actor['name'];$o['_f']['warehouseReturnStatus']=$ms;$o['_f']['returnScannedAt']=$ms;$o['_f']['returnScannedBy']=$ms;$o['_u']=$ms;$orders[$idx]=$o;$ot=isset($data['paraveda_orders_v5']['t'])?(int)$data['paraveda_orders_v5']['t']:0;$data['paraveda_orders_v5']=array('t'=>max($ot+1,$ms),'d'=>array_values($orders));
"""
    scan = _replace_once(scan, old_order, new_order)

    old_audit = b"  $auditDetails=$override?array('reason'=>$reason):array();if(strcasecmp($query,$tr)!==0){$auditDetails['qr_code']=$query;$auditDetails['resolved_tracking']=$tr;}"
    new_audit = b"  $auditDetails=$override?array('reason'=>$reason):array();$auditDetails['suivie_updated']=$suivieUpdated;$auditDetails['previous_delivery_status']=$suivieBefore;if(!$wasDeclaredReturn)$auditDetails['marked_return_by_scan']=true;if(strcasecmp($query,$tr)!==0){$auditDetails['qr_code']=$query;$auditDetails['resolved_tracking']=$tr;}"
    scan = _replace_once(scan, old_audit, new_audit)

    result = prefix + scan + suffix
    if result == source or result.count(b"$o['livraison']='Retour';") != 1:
        raise ValueError('Returns Suivie patch did not produce the expected API')
    return result


def patch_returns_page(source: bytes) -> bytes:
    """Tell the operator the CRM Suivie result and any required stock review."""
    old = b"<b>Retour re\xc3\xa7u avec succ\xc3\xa8s</b>"
    new = b"<b>Retour re\xc3\xa7u avec succ\xc3\xa8s \xc2\xb7 Suivie CRM : ${esc(j.item.delivery_status)}</b>"
    result = _replace_once(source, old, new)
    old_tail = b"${fmt(j.item.scanned_at)}`);$('scanInput').value=''"
    new_tail = b"${fmt(j.item.scanned_at)}${j.item.warehouse_status==='\xc3\x80 v\xc3\xa9rifier'?'<br><b>\xc3\x80 v\xc3\xa9rifier : contr\xc3\xb4lez le produit avant la remise en stock.</b>':''}`);$('scanInput').value=''"
    result = _replace_once(result, old_tail, new_tail)
    return result
