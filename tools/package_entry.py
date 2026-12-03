#!/usr/bin/env python3
"""Protect the v3.7.1 entry overlay, authenticating both previous shipping assets."""
import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile

import pyzipper
from build_entry_update import installed_index, installed_admin
from build_mobile_update import ROOT
from protected_overlay import protected_overlay, require


def package(build, before, owner, output):
    key = owner.read_bytes().strip()
    grid = 'index.html'
    admin = 'digylog-admin.html'
    previous = {grid: ROOT / 'downloads/Paraveda-CRM-Agents-50-v3.7.zip', admin: ROOT / 'downloads/Paraveda-CRM-Suivie-Cron-v3.6.4.zip'}
    full = ['api.php', admin, grid, 'digylog-phone-reader.js']
    require(len(key) >= 16 and output.resolve() not in {p.resolve() for p in [build, before, owner, *previous.values()]})
    with ZipFile(build) as z, ZipFile(before) as base:
        require(z.namelist() == base.namelist() == full)
        require(all(z.read(n) == base.read(n) for n in full if n not in previous))
        data = {}
        for name, upgrade in [(grid, installed_index), (admin, installed_admin)]:
            old = base.read(name)
            with pyzipper.AESZipFile(previous[name]) as shipped:
                require(shipped.getinfo(name).wz_aes_strength == 3 and shipped.read(name, pwd=key) == old)
            data[name] = z.read(name)
            require(data[name] != old and data[name] == upgrade(old.decode()).encode())
            require(key not in data[name] and b'paraveda-preview-only' not in data[name])
    protected_overlay(output, data, key)
    print(f'{output.name}: AES-256, grid + companion admin only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--build', type=Path, default=ROOT / 'crm-digylog-routing.zip')
    ap.add_argument('--before', type=Path, required=True, help='Private full build with v3.7 grid and v3.6.4 admin')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Acces-Normal-v3.7.1.zip')
    args = ap.parse_args()
    package(args.build, args.before, args.owner_code_file, args.output)
