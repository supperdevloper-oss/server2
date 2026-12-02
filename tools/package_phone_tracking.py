#!/usr/bin/env python3
"""Encrypt the narrow v3.5 upgrade for a matching v3.4.1 deployment.
Requires pyzipper and the same private owner file. Never extract a hosting dump
or include the full build, grid, customer data, credentials or owner file.
"""
import argparse
import hashlib
import re
from pathlib import Path
from zipfile import ZipFile

import pyzipper
from build_digylog_routing import ROOT, route_admin
from build_tracking_converter import phone_worker
from protected_overlay import protected_overlay, require

FILES = ['api.php', 'digylog-admin.html', 'digylog-phone-reader.js']


def package(build, previous, owner, output):
    key = owner.read_bytes().strip()
    require(len(key) >= 16 and output.resolve() not in {p.resolve() for p in (build, previous, owner)})
    with ZipFile(build) as z, pyzipper.AESZipFile(previous) as old:
        require(sorted(z.namelist()) == sorted(FILES + ['index.html']) and old.namelist() == FILES[:2])
        old.setpassword(key)
        before = old.read('api.php')
        require(b'Paraveda / Digylog v3.4.1' in old.read('digylog-admin.html'))
        data = {n: z.read(n) for n in FILES}
    api = data['api.php']
    # Scope of this upgrade: no changes to the deployment keys, sender,
    # status viewer, storage or CRM CRUD outside the Tracking fragments.
    left, right = b'/* Historical Tracking reconciliation.', b'function pv_view_token() {'
    require(all(a.count(s) == 1 for a in (before, api) for s in (left, right)))
    require(before[:before.index(left)] == api[:api.index(left)] and before[before.index(right):] == api[api.index(right):])
    sync = re.search(rb"\$SECRET\s*=\s*'([^'\n]+)'", api)
    require(sync and hashlib.sha256(key).hexdigest().encode() in api and b'function pv_phone_plan(' in api)
    require(data[FILES[1]] == route_admin(sync[1].decode('ascii')).encode() and data[FILES[2]] == phone_worker().encode())
    require(not any(s in v for v in data.values() for s in (key, b'preview-owner-code-only', b'__PV_SYNC__', b'__PV_SEAL_KEY__')))
    protected_overlay(output, data, key)
    print(f'{output.name}: AES-256, 3 verified code files only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--build', type=Path, default=ROOT / 'crm-digylog-routing.zip')
    ap.add_argument('--previous', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Tracking-Express-v3.4.1.zip')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Tracking-Telephone-v3.5.zip')
    opts = ap.parse_args()
    package(opts.build, opts.previous, opts.owner_code_file, opts.output)
