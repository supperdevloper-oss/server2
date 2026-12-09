#!/usr/bin/env python3
"""Build an AES-256, two-file update linking physical return scans to CRM Suivie.

The source archive may contain live credentials and private data. Read only the
API and return-page code in memory, write only the encrypted overlay, and never
extract the backup or emit plaintext deployment files.
"""
import argparse
import hashlib
from pathlib import Path
from zipfile import ZipFile

from protected_overlay import protected_overlay, require
from returns_suivie import patch_returns_api, patch_returns_page

ROOT = Path(__file__).resolve().parents[1]
MEMBERS = ['api.php', 'retours.html']


def package(archive: Path, owner: Path, output: Path) -> None:
    key = owner.read_bytes().strip()
    require(len(key) >= 16)
    require(output.resolve() not in {archive.resolve(), owner.resolve()})
    with ZipFile(archive) as source:
        names = set(source.namelist())
        required = {f'public_html/{name}' for name in MEMBERS}
        require(required <= names)
        api = patch_returns_api(source.read('public_html/api.php'))
        page = patch_returns_page(source.read('public_html/retours.html'))

    data = {'api.php': api, 'retours.html': page}
    protected_overlay(output, data, key)
    print(f'{output.name}: AES-256; API + return page only; SHA256 {hashlib.sha256(output.read_bytes()).hexdigest()}')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, default=ROOT / 'public_html1.zip')
    parser.add_argument('--owner-code-file', type=Path, default=ROOT / 'crm-digylog-routing.zip.owner')
    parser.add_argument('--output', type=Path, default=ROOT / 'downloads/Paraveda-CRM-Retours-Suivie-v1.zip')
    args = parser.parse_args()
    package(args.archive, args.owner_code_file, args.output)
