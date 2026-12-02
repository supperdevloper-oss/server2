#!/usr/bin/env python3
"""Package only the v3.6 → v3.6.1 Suivie worker + monitoring page. The old
release, private full baseline and candidate must belong to the same owner.
No site data, credentials file, scheduler setup or state file is distributed.
"""
import argparse
import hashlib
import re
from pathlib import Path
from zipfile import ZipFile

import pyzipper
from build_digylog_routing import ROOT, SRC, route_admin
from protected_overlay import protected_overlay, require

FILES = ['api.php', 'digylog-admin.html']
READER = 'digylog-phone-reader.js'


def outside(buf, start, end):
    require(buf.count(start) == buf.count(end) == 1)
    a, b = buf.index(start), buf.index(end)
    require(a < b)
    return buf[:a] + buf[b:]


def fixed_admin(buf):
    buf = outside(buf, b'<section id="svScreen"', b'<section id="phoneFill"')
    return outside(buf, b'function pvOpenSuivie(){', b'// Separate screen: no settings poll, routing activation')


def package(build, before, previous, owner, output):
    key = owner.read_bytes().strip()
    require(len(key) >= 16 and output.resolve() not in {p.resolve() for p in (build, before, previous, owner)})
    with ZipFile(build) as z, ZipFile(before) as base, pyzipper.AESZipFile(previous) as release:
        release.setpassword(key)
        require(release.namelist() == FILES)
        require(z.namelist() == base.namelist() == FILES + ['index.html', READER])
        require(all(base.read(n) == release.read(n) for n in FILES))
        require(all(z.read(n) == base.read(n) for n in ('index.html', READER)))
        data = {n: z.read(n) for n in FILES}
        old, admin = (release.read(n) for n in FILES)
    start, end = b'/* Seller API reads for Suivie ONLY.', b'function pv_view_token() {'
    api, page = (data[n] for n in FILES)
    # Includes original verifier, seal key, same CLI command, opt-in, Tracking,
    # grid, sender and disabled legacy actions; the only new PHP is Suivie.
    require(outside(old, start, end) == outside(api, start, end))
    fragments = b'\n'.join((SRC / n).read_bytes().removeprefix(b'<?php\n') for n in ('suivie-carrier.php', 'suivie-sync.php'))
    require(api[api.index(start):api.index(end)] == fragments + b'\n')
    v36 = b'Paraveda / Digylog v3.6</b>'
    v361 = b'Paraveda / Digylog v3.6.1</b>'
    require(admin.count(v36) == page.count(v361) == 1)
    require(fixed_admin(admin.replace(v36, v361)) == fixed_admin(page))
    sync = re.search(rb"\$SECRET\s*=\s*'([^'\n]+)'", old)
    require(sync and route_admin(sync[1].decode()).encode() == page)
    require(hashlib.sha256(key).hexdigest().encode() in old)
    require(not any(s in v for v in data.values() for s in (key, b'preview-owner-code-only', b'.demo-carrier', b'__PV_SYNC__', b'__PV_SEAL_KEY__')))
    protected_overlay(output, data, key)
    print(f'{output.name}: AES-256, api.php + digylog-admin.html only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--build', type=Path, default=ROOT / 'crm-digylog-routing.zip')
    ap.add_argument('--before', type=Path, required=True, help='Private full v3.6 build; never uploaded')
    ap.add_argument('--previous', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-Auto-v3.6.zip')
    ap.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    ap.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Suivie-25-v3.6.1.zip')
    opts = ap.parse_args()
    package(opts.build, opts.before, opts.previous, opts.owner_code_file, opts.output)
