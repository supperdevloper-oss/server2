#!/usr/bin/env python3
"""Make an index.html-only overlay for a site already using the mobile orders fix."""
import argparse
from pathlib import Path
from zipfile import ZipFile

from build_mobile_update import ROOT, fix_index, replace_exact, write_overlay


def add_tracking(html):
    if html.count('pv-cache-guard.js?v=mobile-sync-1') != 1 or 'function PvAdminTrackingCell(' in html:
        raise ValueError('Expected the mobile-fixed index.html before the Tracking update')

    # t_ is used by TWO routes. Leave the CMD Annuler column and its filters
    # alone. The boutique_names lookup and the Excel/copy routines also stay.
    start = 'function t_({cancelledOnly:__pvAnn=!1}={}){'
    cell = (ROOT / 'tracking-fix/tracking-cell.js').read_text(encoding='utf-8')
    html = replace_exact(html, start, cell + '\n' + start +
                         'const pvCol=__pvAnn?"boutique":"tracking",pvLabel=__pvAnn?"Boutique":"Tracking";')
    html = replace_exact(html, '{key:"boutique",label:"🏪 Boutique",type:"text"}',
                         '{key:pvCol,label:__pvAnn?"🏪 Boutique":"📦 Tracking",type:"text"}')
    html = replace_exact(html, '],[]),ae=se=>H.find(be=>be.key===se)',
                         '],[__pvAnn]),ae=se=>H.find(be=>be.key===se)')
    html = replace_exact(html, 'be.agent,be.boutique,be.statut', 'be.agent,be[pvCol],be.statut')
    html = replace_exact(html, 's.jsx(we,{label:"Boutique",field:"boutique",cls:Lt,w:125})',
                         's.jsx(we,{label:pvLabel,field:pvCol,cls:Lt,w:125})')
    boutique = ('s.jsx("td",{className:"pv-track-cell pv-boutique-centered font-semibold",'
                'style:{minWidth:125,background:Fe,textDecoration:ze,fontSize:"16px"},'
                'title:se.boutique?"Boutique enregistrée":"Boutique غير معروفة — تحقق من الإعدادات",'
                'children:se.boutique||(__pvStoresError?"Erreur de chargement":"Non renseignée")})')
    tracking = ('s.jsx(PvAdminTrackingCell,{value:se.tracking,style:Ea,'
                'onSave:val=>nt(se.id,"tracking",val),'
                'onCopy:async val=>{await Or(val);Sa("تم نسخ رقم التتبع")}})')
    return replace_exact(html, boutique, '__pvAnn?' + boutique + ':' + tracking)


def build(archive, output, index=None):
    if output.resolve() == archive.resolve() or (index and output.resolve() == index.resolve()):
        raise ValueError('Output must not overwrite the input')
    if index:
        # Leave any live deployment-specific values, including line endings, alone.
        mobile = index.read_bytes().decode('utf-8')
    else:
        with ZipFile(archive) as src:
            mobile = fix_index(src.read('public_html/index.html').decode('utf-8'))
    write_overlay(output, {'index.html': add_tracking(mobile)})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, default=ROOT / 'public_html1.zip')
    parser.add_argument('--index', type=Path, help='Use the already mobile-fixed live index.html')
    parser.add_argument('--output', type=Path, default=ROOT / 'crm-tracking-update.zip')
    args = parser.parse_args()
    build(args.archive, args.output, args.index)
    print(f'{args.output.name}: index.html only (keep the installed pv-cache-guard.js)')
