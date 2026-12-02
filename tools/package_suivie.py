#!/usr/bin/env python3
"""Narrow, owner-encrypted Suivie upgrade for the matching v3.5 installation."""
import argparse
import hashlib
import re
from pathlib import Path
from zipfile import ZipFile

import pyzipper
from build_digylog_routing import ROOT, SRC, add_suivie, route_admin
from protected_overlay import protected_overlay, require

FILES = ['api.php', 'digylog-admin.html']
READER = 'digylog-phone-reader.js'


def package(build, before, previous, owner, output):
    key = owner.read_bytes().strip()
    require(len(key) >= 16 and output.resolve() not in {p.resolve() for p in (build, before, previous, owner)})
    with ZipFile(build) as z, ZipFile(before) as base, pyzipper.AESZipFile(previous) as release:
        release.setpassword(key)
        require(release.namelist() == FILES + [READER])
        require(z.namelist() == base.namelist() == FILES + ['index.html', READER])
        require(all(base.read(n) == release.read(n) for n in release.namelist()))
        require(all(z.read(n) == base.read(n) for n in ('index.html', READER)))
        data = {n: z.read(n) for n in FILES}
        old = release.read('api.php').decode()
        require(add_suivie(old).encode() == data['api.php'])
        admin = release.read('digylog-admin.html')
        require(b'Paraveda / Digylog v3.5' in admin and b'Paraveda / Digylog v3.6' in data[FILES[1]])
        for name in ('tracking-phone.js', 'tracking-phone.html', 'tracking-backfill.js', 'tracking-backfill.html', 'tracking-source.js'):
            part = (SRC / name).read_bytes()
            require(part in admin and part in data[FILES[1]])
    sync = re.search(r"\$SECRET\s*=\s*'([^'\n]+)'", old)
    require(sync and route_admin(sync[1]).encode() == data[FILES[1]])
    require(hashlib.sha256(key).hexdigest() in old)
    require(not any(s in v for v in data.values() for s in (key, b'preview-owner-code-only', b'.demo-carrier', b'__PV_SYNC__', b'__PV_SEAL_KEY__')))
    protected_overlay(output, data, key)
    print(f'{output.name}: AES-256, api.php + digylog-admin.html only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--build', type=Path, default=ROOT / 'crm-digylog-routing.zip')
    ap.add_argument('--before', type=Path, required=True, help='Private full v3.5 build; never uploaded')
    ap.add_argument('--previous', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Tracking-Telephone-v3.5.zip')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-Auto-v3.6.zip')
    opts = ap.parse_args()
    package(opts.build, opts.before, opts.previous, opts.owner_code_file, opts.output)
