#!/usr/bin/env python3
"""Two-file hosting overlay: mobile-fixed Tracking UI + authenticated click-only carrier reads."""
import argparse
from pathlib import Path
import re
from zipfile import ZipFile

from build_mobile_update import ROOT, fix_index, replace_exact, replace_section, write_overlay
from build_tracking_update import add_tracking

SOURCE = ROOT / 'digylog-view'


def view_index(html):
    cell = 'function PvAdminTrackingCell({value, style, onSave, onCopy})'
    html = replace_exact(html, '// ADMIN / COMONDES only. Use the order\'s own value, never a carrier lookup.',
                         '// ADMIN / COMONDES: only the selected saved order gets a read-only carrier lookup.')
    html = replace_exact(html, cell, (SOURCE / 'viewer.js').read_text() + '\n' + cell.replace('onCopy}', 'onCopy, onView}'))
    html = replace_section(html, "      s.jsxs('button', {type: 'button', className: 'pv-track-link'",
                           "      s.jsx('button', {type: 'button', className: 'pv-track-edit'",
                           "      s.jsx(PvParcelNumber, {code, onView, onCopy}),\n")
    html = replace_exact(html, 'const pvCol=__pvAnn?', 'const pvViewer=usePvParcelViewer();const pvCol=__pvAnn?')
    html = replace_exact(html, 's.jsx(PvAdminTrackingCell,{value:se.tracking,style:Ea,',
                         's.jsx(PvAdminTrackingCell,{value:se.tracking,style:Ea,onView:code=>pvViewer.open(se.id,code),')
    html = replace_exact(html, 's.jsxs("div",{className:"pv-cmd-toolbar ',
                         'pvViewer.dialog,s.jsxs("div",{className:"pv-cmd-toolbar ')
    # Retire the unreferenced disabled alert, not the safeguards on dispatch/import.
    html = replace_section(html, '<script id="pv-digylog-order-viewer">', '<!-- Digylog automatic integration disabled: pv-digylog-tracking-auto -->',
                           '<style id="pv-parcel-dialog-style">\n' + (SOURCE / 'dialog.css').read_text() + '</style>\n')
    return html


def view_api(api):
    # Narrow exception AFTER the normal POST authentication. ALL other Digylog
    # actions (including admin save, bulk reconciliation, sends, cron/hook) stay disabled.
    api = replace_exact(api, '// Block all Digylog actions for old cached clients and admin pages too.',
                        '// Only the authenticated read-only status viewer is enabled for Digylog.')
    guard = "if (strpos($a, 'digylog') === 0) crm_out(array('ok'=>true,'skipped'=>'digylog-disconnected','sent'=>0));"
    api = replace_exact(api, guard, guard.replace('if (strpos(', "if ($a !== 'digylog_order_status' && strpos("))
    api = replace_exact(api, 'function crm_dl_http($method, $path, $token, $body = null)',
                        'function crm_dl_http($method, $path, $token, $body = null, $timeout = 25)')
    api = replace_exact(api, 'curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, 10);\n  curl_setopt($ch, CURLOPT_TIMEOUT, 25);',
                        'curl_setopt($ch, CURLOPT_CONNECTTIMEOUT, min(10, $timeout));\n  curl_setopt($ch, CURLOPT_TIMEOUT, $timeout);')
    source = (SOURCE / 'order-status.php').read_text()
    assert source.startswith('<?php\n')
    return replace_section(api, '/* Read-only Digylog order lookup used by the clickable Tracking cell.',
                           'function crm_dl_order_row($o)', source[len('<?php\n'):] + '\n')


def build(archive, output, index=None, api=None):
    if any(p and output.resolve() == p.resolve() for p in [archive, index, api]):
        raise ValueError('Output must not overwrite an input')
    with ZipFile(archive) as src:
        html = index.read_bytes().decode() if index else add_tracking(fix_index(src.read('public_html/index.html').decode()))
        php = api.read_bytes().decode() if api else src.read('public_html/api.php').decode()
    # Avoid a deployment that can no longer read the owner's CRM data.
    front = re.search(r'\bRd="([^"\n]+)"', html)
    back = re.search(r"\$SECRET\s*=\s*'([^'\n]+)'", php)
    if not front or not back or front[1] != back[1]:
        raise ValueError('Frontend/API deployment settings do not match; no output written')
    write_overlay(output, {'index.html': view_index(html), 'api.php': view_api(php)})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, default=ROOT / 'public_html1.zip')
    parser.add_argument('--index', type=Path, help='Use the installed Tracking-column index.html')
    parser.add_argument('--api', type=Path, help='Use the matching active api.php')
    parser.add_argument('--output', type=Path, default=ROOT / 'crm-digylog-status.zip')
    args = parser.parse_args()
    build(args.archive, args.output, args.index, args.api)
    print(f'{args.output.name}: index.html + api.php only (no data or Digylog config)')
