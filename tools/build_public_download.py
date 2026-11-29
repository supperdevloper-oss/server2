#!/usr/bin/env python3
"""Public download: offline patch instructions + badge. Never package a live HTML/config."""
import json
from zipfile import ZipFile, ZipInfo, ZIP_DEFLATED
from build_mobile_update import ROOT, fix_index, js


def build():
    plan = []
    with ZipFile(ROOT / 'public_html1.zip') as src:
        fix_index(src.read('public_html/index.html').decode(), plan=plan)
    page = (ROOT / 'distribution/START.template.html').read_text(encoding='utf-8')
    encoded = json.dumps(plan, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    dest = ROOT / 'downloads/paraveda-mobile-fix.zip'
    dest.parent.mkdir(exist_ok=True)
    with ZipFile(dest, 'w') as out:
        for name, text in [('START.html', page.replace('__PATCH_PLAN__', encoded)),
                           ('pv-cache-guard.js', js('pv-cache-guard.js'))]:
            info = ZipInfo(name, (2026, 11, 29, 0, 0, 0))
            info.external_attr = 0o100644 << 16
            out.writestr(info, text.encode(), compress_type=ZIP_DEFLATED, compresslevel=9)
    return dest


if __name__ == '__main__':
    print(build().name)
