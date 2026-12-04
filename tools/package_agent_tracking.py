#!/usr/bin/env python3
"""Release the one-file agent Tracking overlay, not a plaintext site build."""
import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile

import pyzipper
from agent_tracking import upgraded_grid
from build_mobile_update import ROOT
from protected_overlay import protected_overlay, require


def package(build, before, previous, owner, output):
    key = owner.read_bytes().strip()
    require(len(key) >= 16 and output.resolve() not in {p.resolve() for p in (build, before, previous, owner)})
    grid, admin = 'index.html', 'digylog-admin.html'
    full = ['api.php', admin, grid, 'digylog-phone-reader.js']
    with ZipFile(build) as new, ZipFile(before) as base, pyzipper.AESZipFile(previous) as shipped:
        require(new.namelist() == base.namelist() == full and shipped.namelist() == [grid, admin])
        for name in shipped.namelist():
            info = shipped.getinfo(name)
            require(info.wz_aes_strength == 3 and info.flag_bits & 1 and base.read(name) == shipped.read(name, pwd=key))
        require(all(new.read(k) == base.read(k) for k in full if k != grid))
        data, old = new.read(grid), base.read(grid)
        require(data != old and data == upgraded_grid(old.decode()).encode())
        require(key not in data and b'paraveda-preview-only' not in data)
    protected_overlay(output, {grid: data}, key)
    print(f'{output.name}: AES-256; index.html only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--build', type=Path, default=ROOT / 'crm-digylog-routing.zip')
    ap.add_argument('--before', type=Path, required=True, help='Private v3.7.1 full build')
    ap.add_argument('--previous', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Acces-Normal-v3.7.1.zip')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Tracking-Agents-v3.8.zip')
    args = ap.parse_args()
    package(args.build, args.before, args.previous, args.owner_code_file, args.output)
