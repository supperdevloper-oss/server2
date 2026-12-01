#!/usr/bin/env python3
"""Build a public, standalone, offline converter. No hosting dump, configuration,
owner secret, worksheet, or customer data is a build input. npm ci --prefix tests first."""
import base64
import hashlib
import html
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SRC = ROOT / 'tracking-import'
LIB = ROOT / 'tests/node_modules/@e965/xlsx'
ARCHIVE = ROOT / 'downloads/Digylog-Excel-vers-CRM.zip'
MEMBER = 'Ouvrir-Tracking.html'
READER_SHA256 = 'cc015130aa8521e7f088f88898eba949ccdcbfb38df0bd129b44b7273c3a6f41'


def reader_bytes():
    reader = (LIB / 'dist/xlsx.full.min.js').read_bytes()
    if hashlib.sha256(reader).hexdigest() != READER_SHA256:
        raise ValueError('Expected the locked SheetJS CE 0.20.3 browser distribution')
    return reader


def projection(path):
    return (SRC / 'table.worker.js').read_text(encoding='utf8') + '\n' + path.read_text(encoding='utf8')


def phone_worker():
    # Standalone same-origin worker: no CDN, external fetch, owner key or data.
    license = (LIB / 'LICENSE').read_text(encoding='utf8').replace('*/', '* /')
    return ('/* SheetJS CE 0.20.3 · Copyright SheetJS LLC · ' + license + ' */\n' +
            reader_bytes().decode('utf8') + ';\n' + projection(ROOT / 'digylog-routing/tracking-phone.worker.js'))


def build():
    reader = reader_bytes()
    page = (SRC / 'outil.template.html').read_text(encoding='utf8')
    for name, text in {
        'LICENSE': html.escape('SheetJS CE 0.20.3 · Copyright SheetJS LLC · Apache License 2.0\n' +
                               (LIB / 'LICENSE').read_text(encoding='utf8')),
        'WORKER': projection(SRC / 'converter.worker.js'),
        'APP': (SRC / 'outil.js').read_text(encoding='utf8'),
        'READER': base64.b64encode(reader).decode('ascii'),
    }.items():
        token = '@@' + name + '@@'
        if page.count(token) != 1 or '</script' in text.lower():
            raise ValueError('Unexpected inline input')
        page = page.replace(token, text)
    ARCHIVE.parent.mkdir(exist_ok=True)
    info = ZipInfo(MEMBER, (2026, 11, 29, 0, 0, 0))
    info.external_attr = 0o100644 << 16
    with ZipFile(ARCHIVE, 'w') as z:
        z.writestr(info, page.encode('utf8'), compress_type=ZIP_DEFLATED, compresslevel=9)
    return ARCHIVE


if __name__ == '__main__':
    print(build().name)
