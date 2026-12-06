#!/usr/bin/env python3
"""Package the v3.8 one-page agent-list change as an encrypted index-only overlay."""
import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile

import pyzipper

from agent_single_page import unpaged_index
from build_mobile_update import ROOT
from protected_overlay import protected_overlay, require


def package(before, previous, owner, output):
    key = owner.read_bytes().strip()
    require(len(key) >= 16 and output.resolve() not in {p.resolve() for p in (before, previous, owner)})
    grid = 'index.html'
    full = ['api.php', 'digylog-admin.html', grid, 'digylog-phone-reader.js']
    with ZipFile(before) as base, pyzipper.AESZipFile(previous) as shipped:
        require(base.namelist() == full and shipped.namelist() == [grid])
        info = shipped.getinfo(grid)
        require(info.wz_aes_strength == 3 and info.flag_bits & 1)
        old = shipped.read(grid, pwd=key)
        require(old == base.read(grid))
        data = unpaged_index(old.decode()).encode()
    require(data != old and key not in data and b'paraveda-preview-only' not in data)
    protected_overlay(output, {grid: data}, key)
    print(f'{output.name}: AES-256; index.html only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--before', type=Path, required=True, help='Private full v3.8 build matching the previous overlay')
    ap.add_argument('--previous', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Tracking-Agents-v3.8.zip')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Agents-One-Page-v3.9.zip')
    args = ap.parse_args()
    package(args.before, args.previous, args.owner_code_file, args.output)
