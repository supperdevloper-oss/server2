#!/usr/bin/env python3
"""Produce the v3.6.3 API + admin overlay for an installed v3.6.2.
Authenticate both installed members against their last distributed encrypted
release, and compare everything outside the Suivie changes to that baseline.
Never distribute the private full build, an owner code, a ledger or site data.
"""
import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile

import pyzipper
from build_digylog_routing import ROOT, SRC
from protected_overlay import protected_overlay, require

PAIR = ['api.php', 'digylog-admin.html']
FULL = PAIR + ['index.html', 'digylog-phone-reader.js']


def section(buf, start, end):
    require(buf.count(start) == buf.count(end) == 1)
    a, b = buf.index(start), buf.index(end)
    require(a < b)
    return buf[:a], buf[a:b], buf[b:]


def package(build, before, previous, previous_admin, owner, output):
    key = owner.read_bytes().strip()
    require(len(key) >= 16 and output.resolve() not in {p.resolve() for p in (build, before, previous, previous_admin, owner)})
    with ZipFile(build) as z, ZipFile(before) as base, pyzipper.AESZipFile(previous) as api362, pyzipper.AESZipFile(previous_admin) as ui361:
        require(z.namelist() == base.namelist() == FULL and api362.namelist() == ['api.php'] and ui361.namelist() == PAIR)
        old, old_ui = (base.read(n) for n in PAIR)
        require(old == api362.read('api.php', pwd=key) and old_ui == ui361.read(PAIR[1], pwd=key))
        require(all(z.read(n) == base.read(n) for n in FULL[2:]))
        data = {n: z.read(n) for n in PAIR}
    start, end = b'/* Seller API reads for Suivie ONLY.', b'function pv_view_token() {'
    prefix, old_reader, suffix = section(old, start, end)
    fragments = [p.read_bytes().removeprefix(b'<?php\n') for p in (SRC / 'suivie-carrier.php', SRC / 'suivie-sync.php')]
    reader = b'\n'.join(fragments) + b'\n'
    require(data['api.php'] == prefix + reader + suffix)  # viewer, sender, CLI entry point and seal unchanged
    boundary = b'// Business enum, never a substring search.'
    require(old_reader.count(boundary) == reader.count(boundary) == 1 and old_reader.split(boundary)[0] == reader.split(boundary)[0])
    version = b'Paraveda / Digylog v3.6.1</b>'
    require(old_ui.count(version) == 1)
    expected = old_ui.replace(version, b'Paraveda / Digylog v3.6.3</b>')
    for start, end, src in ((b'<section id="svScreen"', b'\n      <section id="phoneFill"', 'suivie.html'),
                            (b'// The regular CRM, Tracking pages', b'\n        // Separate screen: no settings poll', 'suivie.js')):
        prefix, _, suffix = section(expected, start, end)
        expected = prefix + (SRC / src).read_bytes() + suffix
    require(data[PAIR[1]] == expected)
    require(hashlib.sha256(key).hexdigest().encode() in old)
    for buf in data.values():
        require(not any(s in buf for s in (key, b'preview-owner-code-only', b'.demo-carrier', b'__PV_SYNC__', b'__PV_SEAL_KEY__')))
    protected_overlay(output, data, key)
    print(f'{output.name}: AES-256, API + admin only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--build', type=Path, default=ROOT / 'crm-digylog-routing.zip')
    ap.add_argument('--before', type=Path, required=True, help='Private full v3.6.2 build; never uploaded')
    ap.add_argument('--previous', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-Livree-v3.6.2.zip')
    ap.add_argument('--previous-admin', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-25-v3.6.1.zip')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-Verification-v3.6.3.zip')
    opts = ap.parse_args()
    package(opts.build, opts.before, opts.previous, opts.previous_admin, opts.owner_code_file, opts.output)
