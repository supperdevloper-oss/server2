#!/usr/bin/env python3
"""Build the API-only v3.6.2 status-reader patch for an already enabled v3.6.1.
Verify against both its distributed encrypted overlay and private four-asset
build. No site data, owner file, status table or individual order is shipped.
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


def package(build, before, previous, owner, output):
    key = owner.read_bytes().strip()
    require(len(key) >= 16 and output.resolve() not in {p.resolve() for p in (build, before, previous, owner)})
    with ZipFile(build) as z, ZipFile(before) as base, pyzipper.AESZipFile(previous) as release:
        release.setpassword(key)
        require(release.namelist() == PAIR and z.namelist() == base.namelist() == FULL)
        require(all(base.read(n) == release.read(n) for n in PAIR))
        require(all(z.read(n) == base.read(n) for n in FULL[1:]))
        require(b'Paraveda / Digylog v3.6.1</b>' in base.read(PAIR[1]))
        old, api = base.read('api.php'), z.read('api.php')
    start, end = b'/* Seller API reads for Suivie ONLY.', b'/* Independent opt-in status reader.'
    before_head, old_carrier, before_tail = section(old, start, end)
    head, carrier, tail = section(api, start, end)
    require(head == before_head and tail == before_tail and carrier != old_carrier)
    require(carrier == (SRC / 'suivie-carrier.php').read_bytes().removeprefix(b'<?php\n') + b'\n')
    # Even the network primitives in the reader remain byte-identical. All the
    # new code is downstream of its fixed-URL, bounded, GET-only transport.
    marker = b'function pv_sv_fold('
    require(old_carrier.count(marker) == carrier.count(marker) == 1)
    require(old_carrier.split(marker)[0] == carrier.split(marker)[0])
    require(hashlib.sha256(key).hexdigest().encode() in old)
    require(not any(s in api for s in (key, b'preview-owner-code-only', b'.demo-carrier', b'__PV_SYNC__', b'__PV_SEAL_KEY__')))
    protected_overlay(output, {'api.php': api}, key)
    print(f'{output.name}: AES-256, api.php only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--build', type=Path, default=ROOT / 'crm-digylog-routing.zip')
    ap.add_argument('--before', type=Path, required=True, help='Private full v3.6.1 build; never uploaded')
    ap.add_argument('--previous', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-25-v3.6.1.zip')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-Livree-v3.6.2.zip')
    opts = ap.parse_args()
    package(opts.build, opts.before, opts.previous, opts.owner_code_file, opts.output)
