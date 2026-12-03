#!/usr/bin/env python3
"""Package just the agent pager against the last distributed encrypted grid."""
import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile

import pyzipper
from agent_pages import agent_index
from build_mobile_update import ROOT
from protected_overlay import protected_overlay, require


def package(build, before, previous, owner, output):
    key = owner.read_bytes().strip()
    require(len(key) >= 16 and output.resolve() not in {p.resolve() for p in (build, before, previous, owner)})
    grid = 'index.html'
    full = ['api.php', 'digylog-admin.html', grid, 'digylog-phone-reader.js']
    with ZipFile(build) as z, ZipFile(before) as base, pyzipper.AESZipFile(previous) as installed:
        require(z.namelist() == base.namelist() == full and installed.namelist() == [grid])
        old = installed.read(grid, pwd=key)
        require(old == base.read(grid))
        require(all(z.read(n) == base.read(n) for n in full if n != grid))
        new = z.read(grid)
    require(new != old and new == agent_index(old.decode()).encode())
    require(key not in new and b'paraveda-preview-only' not in new)
    protected_overlay(output, {grid: new}, key)
    print(f'{output.name}: AES-256, index.html only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--build', type=Path, default=ROOT / 'crm-digylog-routing.zip')
    ap.add_argument('--before', type=Path, required=True, help='Previous private full build (unchanged v3.3.2 grid)')
    ap.add_argument('--previous', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Tracking-Seul-v3.3.2.zip')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Agents-50-v3.7.zip')
    args = ap.parse_args()
    package(args.build, args.before, args.previous, args.owner_code_file, args.output)
