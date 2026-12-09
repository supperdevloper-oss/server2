#!/usr/bin/env python3
"""Build the v3.6.5 blank-status-alias fix over the encrypted v3.6.4 release.
Only the Suivie reader and its matching admin fragments may change. Keep the
existing owner binding, sender/viewer code, grid, settings and hidden ledger.
"""
import argparse
import hashlib
from pathlib import Path

import pyzipper
from build_digylog_routing import ROOT, SRC
from protected_overlay import protected_overlay, require

PAIR = ['api.php', 'digylog-admin.html']
OLD = b'3.6.4'
NEW = b'3.6.5'


def section(buf, start, end):
    require(buf.count(start) == buf.count(end) == 1)
    a, b = buf.index(start), buf.index(end)
    require(a < b)
    return buf[:a], buf[a:b], buf[b:]


def read_release(path, key):
    with pyzipper.AESZipFile(path) as z:
        require(z.namelist() == PAIR)
        require(all(i.flag_bits & 1 and i.wz_aes_strength == 3 for i in z.infolist()))
        return {name: z.read(name, pwd=key) for name in PAIR}


def replace_section(buf, start, end, replacement):
    prefix, _, suffix = section(buf, start, end)
    return prefix + replacement + suffix


def package(previous, owner, output):
    key = owner.read_bytes().strip()
    require(len(key) >= 16 and output.resolve() not in {previous.resolve(), owner.resolve()})
    base = read_release(previous, key)
    old_api, old_admin = base['api.php'], base['digylog-admin.html']

    reader_start, reader_end = b'/* Seller API reads for Suivie ONLY.', b'function pv_view_token() {'
    api_prefix, old_reader, api_suffix = section(old_api, reader_start, reader_end)
    new_reader = b'\n'.join(
        (SRC / name).read_bytes().removeprefix(b'<?php\n')
        for name in ('suivie-carrier.php', 'suivie-sync.php')
    ) + b'\n'
    require(new_reader.count(b"const PV_SV_READER='3.6.5';") == 1)
    # Prove the 3.6.5 reader differs from the authenticated 3.6.4 reader only
    # in the blank/null status-alias handling and the version stamp.
    normalized = new_reader.replace(b"const PV_SV_READER='3.6.5';", b"const PV_SV_READER='3.6.4';")
    require(normalized.count(b"const PV_SV_READER='3.6.4';") == 1)
    status_start, status_end = b'function pv_sv_status_fields() {', b'// Only an explicitly named status'
    old_pre, old_status, old_post = section(old_reader, status_start, status_end)
    new_pre, new_status, new_post = section(normalized, status_start, status_end)
    require(old_pre == new_pre and old_post == new_post and old_status != new_status)
    new_api = api_prefix + new_reader + api_suffix
    require(hashlib.sha256(key).hexdigest().encode() in old_api)
    require(hashlib.sha256(key).hexdigest().encode() in new_api)

    old_version = b'Paraveda / Digylog v3.6.4</b>'
    new_version = b'Paraveda / Digylog v3.6.5</b>'
    require(old_admin.count(old_version) == 1)
    new_admin = old_admin.replace(old_version, new_version)
    for start, end, src in (
        (b'<section id="svScreen"', b'\n      <section id="phoneFill"', 'suivie.html'),
        (b'// The regular CRM, Tracking pages', b'\n        // Separate screen: no settings poll', 'suivie.js'),
    ):
        new_admin = replace_section(new_admin, start, end, (SRC / src).read_bytes())
    require(new_admin.count(new_version) == 1 and old_version not in new_admin)

    data = {'api.php': new_api, 'digylog-admin.html': new_admin}
    for buf in data.values():
        require(not any(secret in buf for secret in (
            key, b'preview-owner-code-only', b'.demo-carrier', b'__PV_SYNC__', b'__PV_SEAL_KEY__'
        )))
    require(output.resolve() not in {previous.resolve(), owner.resolve()})
    protected_overlay(output, data, key)
    print(f'{output.name}: AES-256; API + admin only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--previous', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-Cron-v3.6.4.zip')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-Cron-v3.6.5.zip')
    opts = ap.parse_args()
    package(opts.previous, opts.owner_code_file, opts.output)
