#!/usr/bin/env python3
"""Build an upload-only overlay from the click-status release, without extracting CRM data."""
import argparse
import hashlib
import hmac
from pathlib import Path
import re
import secrets
from zipfile import ZipFile

from build_mobile_update import ROOT, fix_index, replace_exact as patch, replace_section, write_overlay
from build_tracking_update import add_tracking
from build_digylog_view import view_api, view_index
from build_device_update import device_index
from build_tracking_converter import phone_worker
from agent_pages import agent_index
from build_entry_update import entry_checks
from agent_tracking import upgraded_grid

SRC = ROOT / 'digylog-routing'


def route_index(html):
    html = device_index(html)
    html = patch(html, 'async function pvReadSnapshot()', (SRC / 'intent.js').read_text() + '\nasync function pvReadSnapshot()')
    # ADMIN / COMONDES: only the row's tracking field is display text. Keep
    # the click/copy/edit controls (including a focusable, blank add button).
    # This also patches matched older click-status inputs, without changing
    # the historical tracking/view installers or storing normalized values.
    html = patch(html, "  const code = String(value ?? '').trim();",
                 "  const saved = String(value ?? '').trim();\n  const code = ['—','–','-'].includes(saved) ? '' : saved;")
    html = patch(html, "placeholder: 'Tracking', defaultValue: original,", 'defaultValue: original,')
    html = patch(html, "title: 'Ajouter un numéro de tracking', onClick: start, children: 'Tracking'",
                 "'aria-label': 'Ajouter un numéro de tracking', style: {minHeight: 28}, onClick: start")
    html = patch(html, '__pvCheckSkew(response);\n      return;', '__pvCheckSkew(response);\n      pvRouteObserve(response);\n      return;')
    html = patch(html, 'const applied = new Set(ig(data));', 'pvRouteObserve(response, data);\n    const applied = new Set(ig(data));')
    html = patch(html, 'if(d[String(r.id)]!==__pvRowHash(r))out.push(r)', 'if(d[String(r.id)]!==__pvRowHash(r)||pvRouteNeedsCommit(r.id))out.push(r)')
    html = patch(html, 'return{...base,d:rows,delta:1};', 'return pvRouteAttach({...base,d:rows,delta:1},rows);')
    html = patch(html, 'if(p.delta)__pvAckRows(p.d);', 'if(p.delta){__pvAckRows(p.d);pvRouteAck(p)}')
    # Intent is recorded inside the interactive add/update/publish commands only,
    # never in a render, merge, import, generic save effect or history replay.
    html = patch(html, 'const A=__pvNewId(a);i(D=>[{...v,id:A,_u:__n}',
                 'const A=__pvNewId(a);pvRouteChange(null,{...v,id:A},n);i(D=>[{...v,id:A,_u:__n}')
    html = patch(html, 'upd:(v,A)=>{const D=a.find(k=>k.id===v);',
                 'upd:(v,A)=>{const D=a.find(k=>k.id===v);if(D&&!(D.livraison==="Livrée"&&n?.role!=="admin"))pvRouteChange(D,{...D,...A},n);')
    html = patch(html, 'if(!eligible.length)return 0;const ids=',
                 'if(!eligible.length)return 0;for(const T of eligible)pvRouteChange(T,{...T,agent:owner,_d:0},n);const ids=')
    anchor = 's.jsx("button",{onClick:f,title:"تسجيل الخروج",'
    html = patch(html, anchor, 's.jsx("a",{href:"digylog-admin.html",className:"shrink-0 rounded-lg border border-emerald-300 px-2 py-1 text-xs font-bold text-emerald-800",title:"ربط متاجر الوكيلات",children:"Digylog"}),' + anchor)
    return upgraded_grid(entry_checks(agent_index(html)))


def route_intakes(api):
    # Server-minted IDs go through the same saved-state rule. Keep the intake's
    # own deduplication, assignment and notifications.
    for name in ('crm_sheet_orders', 'crm_quick_order'):
        start = f'function {name}($b) {{'
        if api.count(start) != 1:
            raise ValueError('Unknown intake implementation')
        i = api.index(start)
        part = api[i:api.index('\n}\n', i)]
        out = patch(part, 'if ($fh) @flock($fh, LOCK_EX);',
                    "if (!$fh || !@flock($fh,LOCK_EX)) crm_out(['ok'=>false,'err'=>'order-lock'],503);")
        if name == 'crm_sheet_orders':
            out = patch(out, '  $addedBy = array();', '  $pvCtx=pv_route_intake_context($data); $pvJobs=0;\n  $addedBy = array();')
            out = patch(out, '    $cur[] = $o;', '    $pvJobs+=pv_route_intake($o,$pvCtx);\n    $cur[] = $o;')
        else:
            out = patch(out, '  $cur[] = $o;', '  $pvJobs=pv_route_intake($o,pv_route_intake_context($data));\n  $cur[] = $o;')
        check = "  if (!$ok) crm_out(array('ok'=>false, 'err'=>'write-failed'), 500);"
        api = patch(api, part, patch(out, check, check + '\n  unset($data,$cur,$keys);\n  pv_route_after_commit($pvJobs);'))
    return api


def add_suivie(api):
    """The complete server diff against v3.5: definitions + two early entry points."""
    if 'function pv_sv_dispatch()' in api:
        raise ValueError('Suivie is already installed')
    fragments = '\n'.join((SRC / name).read_text().removeprefix('<?php\n')
                          for name in ('suivie-carrier.php', 'suivie-sync.php'))
    marker = 'function pv_view_token() {'
    api = patch(api, marker, fragments + '\n' + marker)
    before_migrations = "if (isset($_GET['tracking-fill'])) pv_fill_dispatch();"
    return patch(api, before_migrations, before_migrations + """
if (isset($_GET['suivie'])) pv_sv_dispatch();
// Only the owner's local scheduler, never a URL with a trigger/secret.
if (PHP_SAPI==='cli' && ($argv[1] ?? '')==='--digylog-suivie') {
  $_SERVER['DOCUMENT_ROOT']=$argv[2] ?? __DIR__; exit(pv_sv_cron());
}""")


def route_api(api, owner_code):
    if len(owner_code) < 16:
        raise ValueError('A private, high-entropy settings code of at least 16 characters is required')
    settings = patch((SRC / 'settings.php').read_text(), '__PV_OWNER_SHA256__', hashlib.sha256(owner_code.encode()).hexdigest())
    # Keep repeat uploads decryptable without using the public CRM sync key, the
    # browser's credentials, the owner verifier, or any secret from the old dump.
    seal_key = hmac.digest(owner_code.encode(), b'paraveda/route-storage/v2', 'sha256').hex()
    storage = patch((SRC / 'storage.php').read_text(), '__PV_SEAL_KEY__', seal_key)
    fragments = '\n'.join(f.removeprefix('<?php\n') for f in [storage, (SRC / 'eligibility.php').read_text(), settings, (SRC / 'confirmations.php').read_text(), (SRC / 'recovery.php').read_text(), (SRC / 'tracking-backfill.php').read_text(), (SRC / 'tracking-phone.php').read_text()])
    api = replace_section(api, 'function pv_view_token() {', 'function pv_view_get($path, $token)',
                          fragments + '\nfunction pv_view_token() { return pv_route_token(pv_route_cfg()); }\n\n')
    api = patch(api, '// Only the authenticated read-only status viewer is enabled for Digylog.', '''// New owner settings and committed confirmation jobs only. Legacy bulk/cron/hook paths stay off.
    if ($a === 'digylog_route_settings') pv_route_admin($b);
    if ($a === 'digylog_route_work') { pv_route_guard(); crm_out(pv_route_work()); }''')
    # A first-ever API visit can otherwise run the donor's one-time price
    # migrations even for a dry run. Isolate this endpoint before either call.
    api = patch(api, '\ncrm_city_delivery_price_cut_once();',
                "\nif (isset($_GET['tracking-fill'])) pv_fill_dispatch();\ncrm_city_delivery_price_cut_once();")
    # Existing Boutique cells/exports keep their local read contract, now reflecting the
    # same explicit assignments. Leave historical non-roster labels and all UI intact.
    api = patch(api, "    crm_out(array('ok'=>true, 'stores'=>$stores));", """    $routes=pv_route_roster(crm_read_raw(),pv_route_cfg());
    foreach (array_keys($stores) as $name) if (isset($routes[crm_agent_key($name)])) unset($stores[$name]);
    foreach ($routes as $r) if ($r['store']!=='') $stores[$r['name']]=$r['store'];
    crm_out(array('ok'=>true, 'stores'=>$stores));""")
    api = patch(api, '  $__sig  = crm_data_sig();', """  $routeCfg=pv_route_cfg();
  $routeHold=!empty($routeCfg['broken'])?'private-config':pv_route_hold($routeCfg);
  $routePublic=['version'=>'3.3','epoch'=>pv_route_epoch($routeCfg),'hold'=>preg_match('/^[a-z0-9-]{1,36}$/D',$routeHold)?$routeHold:''];
  header('X-PV-Digylog: ' . $routePublic['epoch']);
  header('X-PV-Route-Version: ' . $routePublic['version']);
  if ($routePublic['hold']!=='') header('X-PV-Route-Hold: ' . $routePublic['hold']);
  $__sig = md5(crm_data_sig().'|'.json_encode($routePublic));""")
    # Hosts/proxies may strip custom response headers. Put only the public
    # capability in the authenticated GET envelope (not a row or a file on
    # disk). Activation, pause and hold transitions now invalidate this ETag.
    api = patch(api, '  $__body = json_encode($data, JSON_UNESCAPED_UNICODE);',
                "  if (isset($data['paraveda_orders_v5']['d'])) $data['paraveda_orders_v5']['routing']=$routePublic;\n  $__body = json_encode($data, JSON_UNESCAPED_UNICODE);")
    # A forced read used to keep the previous decoded database alive while
    # decoding both primary and mirror. Release it BEFORE acquiring the next
    # snapshot, not after an attempted allocation. No change to merge/locks.
    api = patch(api, '  static $cache = null;\n  if (!$force && $cache !== null)',
                '  static $cache = null;\n  if ($force) $cache=null;\n  if (!$force && $cache !== null)')
    api = patch(api, '  $data = crm_read_raw(true);\n  $prevT = isset($data[$k]',
                '  unset($__cur0,$cur);\n  $data = crm_read_raw(true);\n  $prevT = isset($data[$k]')
    # The entire export is being checked (no independently-committed chunks).
    # Identical primary/mirror bytes need only one decoded row set. Still
    # run ALL per-key/user/tombstone merge rules; a different mirror is read
    # normally. Never equate snapshots by size alone or skip the journal.
    api = patch(api, '  if (!is_array($j)) {\n    // corrupted/missing main file',
                '  if (!is_array($j)) {\n    unset($s);\n    // corrupted/missing main file')
    api = patch(api, '    $m = json_decode((string)@file_get_contents($MIRROR_FILE), true);',
                '    $mb=@file_get_contents($MIRROR_FILE); $same=isset($s) && is_string($mb) && $mb===$s;\n'
                '    unset($s); $m=$same ? $j : json_decode((string)$mb,true); unset($mb);')
    api = patch(api, '  return crm_journal_replay(crm_migrate_keys($j));',
                '  unset($m,$s,$mv);\n  return crm_journal_replay(crm_migrate_keys($j));')
    api = patch(api, "  if ($fh) @flock($fh, LOCK_EX);\n\n  // PERF v3.90:", """  if ($k === 'paraveda_orders_v5') {
    if (!$fh || !@flock($fh, LOCK_EX)) crm_out(array('ok'=>false,'err'=>'order-lock'),503);
  } elseif ($fh) @flock($fh, LOCK_EX);

  // PERF v3.90:""")
    api = patch(api, 'if ($prevJson === $newJson) {', 'if ($prevJson === $newJson && !($IS_DELTA && pv_route_finishing($b,$__byId))) {')
    api = patch(api, '  $pushBy = ($k', "  $pvJobs = ($k === 'paraveda_orders_v5' && is_array($d)) ? pv_route_capture($d,$__storedO ?? array(),$data,$b) : 0;\n  $pushBy = ($k")
    api = patch(api, '  crm_audit("write | $k | t=$effT | bytes=" . strlen($newJson));', '''  $bytes=strlen($newJson);
  unset($data,$d,$__stored,$__storedO,$__byId,$prevJson,$newJson,$b,$raw,$__f);
  pv_route_after_commit($pvJobs);
  crm_audit("write | $k | t=$effT | bytes=" . $bytes);''')
    # Optional unattended tick for an idle site. Strictly local CLI — never a
    # URL with a key, self-HTTP loop, detached daemon or re-enabled legacy sender.
    entry = "$m = $_SERVER['REQUEST_METHOD'] ?? 'GET';"
    api = patch(api, entry, '''if (PHP_SAPI==='cli' && ($argv[1] ?? '')==='--digylog-work') {
  $_SERVER['DOCUMENT_ROOT']=$argv[2] ?? __DIR__;
  $end=microtime(true)+45; $n=0;
  while ($n<32 && microtime(true)<$end) {
    $r=pv_route_work(); if (empty($r['ok'])) exit(1); if (empty($r['worked'])) break; ++$n;
  }
  echo "Digylog jobs processed: ".$n.PHP_EOL; exit(0);
}
''' + entry)
    return add_suivie(route_intakes(api))


def route_admin(sync):
    if not re.fullmatch(r'[A-Za-z0-9._-]{8,256}', sync):
        raise ValueError('Unsupported deployment setting')
    html = patch((SRC / 'admin.html').read_text(), '/* @pv-device-db */', (ROOT / 'mobile-fix/device-db.js').read_text())
    html = patch(html, '<!-- @tracking-backfill -->', (SRC / 'tracking-backfill.html').read_text())
    html = patch(html, '/* @tracking-backfill */', (SRC / 'tracking-source.js').read_text() + '\n' + (SRC / 'tracking-backfill.js').read_text())
    html = patch(html, '<!-- @tracking-phone -->', (SRC / 'tracking-phone.html').read_text())
    html = patch(html, '/* @tracking-phone */', (SRC / 'tracking-phone.js').read_text())
    html = patch(html, '<!-- @suivie -->', (SRC / 'suivie.html').read_text())
    html = patch(html, '/* @suivie */', (SRC / 'suivie.js').read_text())
    return patch(html, '__PV_SYNC__', sync)


def build(archive, output, code, index=None, api=None):
    if bool(index) != bool(api) or any(p and output.resolve() == p.resolve() for p in [index, api, archive]):
        raise ValueError('Use a matched --index and --api pair and a separate output file')
    if index:
        html, php = index.read_bytes().decode(), api.read_bytes().decode()
    else:
        with ZipFile(archive) as src:
            html = view_index(add_tracking(fix_index(src.read('public_html/index.html').decode())))
            php = view_api(src.read('public_html/api.php').decode())
    front = re.search(r'\bRd="([^"\n]+)"', html)
    back = re.search(r"\$SECRET\s*=\s*'([^'\n]+)'", php)
    if not front or not back or front[1] != back[1]:
        raise ValueError('Frontend/API deployment settings do not match')
    write_overlay(output, {'api.php':route_api(php,code), 'digylog-admin.html':route_admin(front[1]), 'index.html':route_index(html),
                           'digylog-phone-reader.js':phone_worker()})


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--archive', type=Path, default=ROOT / 'public_html1.zip')
    ap.add_argument('--index', type=Path, help='Installed click-status index.html')
    ap.add_argument('--api', type=Path, help='Matching click-status api.php')
    ap.add_argument('--output', type=Path, default=ROOT / 'crm-digylog-routing.zip')
    ap.add_argument('--owner-code-file', type=Path, help='Private file, outside the repository')
    opts = ap.parse_args()
    key = opts.owner_code_file or opts.output.with_suffix('.zip.owner')
    if not opts.owner_code_file and not key.exists():
        import os
        with os.fdopen(os.open(key, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600),'w') as f:
            f.write('-'.join(''.join(secrets.choice('23456789ABCDEFGHJKLMNPQRSTUVWXYZ') for _ in range(6)) for _ in range(4)) + '\n')
    build(opts.archive, opts.output, key.read_text().strip(), opts.index, opts.api)
    print(f'{opts.output.name}: api.php + digylog-admin.html + index.html + phone reader only; no data or settings included')
