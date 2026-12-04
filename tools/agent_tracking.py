"""v3.8 index-only upgrade: reuse the installed Tracking controls on the agent's own orders."""
from build_mobile_update import js, replace_exact as patch


def upgraded_grid(html):
    editor, end = 'function I2({agent:e}){', 'function H2({size:e=44}){'
    before = 'function PvAdminTrackingCell({value, style, onSave, onCopy, onView}) {'
    main = 'function t_({cancelledOnly:__pvAnn=!1}={}){'
    if any(html.count(anchor) != 1 for anchor in (before, main, editor, end)) or 'usePvAgentTracking(' in html:
        raise ValueError('Expected the paginated agent editor and matching click-to-track grid; no output written')

    # Both views use ONE renderer, with the same editor on admin calls only.
    a, b = html.index(before), html.index(main, html.index(before))
    cell = patch(html[a:b], before, 'function PvTrackingField({value, style, onSave, onCopy, onView, card=false}) {')
    cell = patch(cell, "  const saved = String(value ?? '').trim();\n  const code = ['—','–','-'].includes(saved) ? '' : saved;",
                 '  const code = pvSavedTracking(value);')
    cell = patch(cell, 'if (original !== null)', 'if (onSave && original !== null)')
    # Same pencil/spacing as COMONDES, but a native disabled control when
    # editing isn't allowed (no handler, no tab stop and no write callback).
    cell = patch(cell, "title: 'Modifier le tracking',\n        'aria-label': 'Modifier le tracking', onClick: start,",
                 "disabled: !onSave, title: onSave ? 'Modifier le tracking' : 'تعديل الرقم خاص بالأدمين فالطلبيات المنشورة',\n"
                 "        'aria-label': 'Modifier le tracking', onClick: onSave ? start : undefined,")
    cell = patch(cell, "} else {\n    content = s.jsx('button'", "} else if (onSave) {\n    content = s.jsx('button'")
    cell = patch(cell, "  return s.jsx('td'", "  if (card) return s.jsx(PvTrackingCard, {children:content});\n  return s.jsx('td'")
    html = html[:a] + cell + html[b:]
    html = patch(html, 's.jsx(PvAdminTrackingCell,{value:se.tracking,', 's.jsx(PvTrackingField,{value:se.tracking,')
    html = patch(html, "title:'Suivre sur Digylog : ' + code, 'aria-haspopup':'dialog', onClick:()=>onView(code)",
                 "disabled:!onView, title:onView ? 'Suivre sur Digylog : ' + code : 'التتبّع متاح من بعد نشر الطلبية', "
                 "'aria-haspopup':onView ? 'dialog' : undefined, onClick:()=>onView?.(code)")

    # A live sync can remove/reassign the selected row or replace its code
    # while a status reply is in flight. Hide, cancel and forget that dialog.
    # An existing main-grid caller without a scope behaves just as before.
    html = patch(html, 'function usePvParcelViewer() {', 'function usePvParcelViewer(inScope) {')
    fn = '  const open=async(orderId, tracking)=>{'
    html = patch(html, fn, '''  const allowed=!view || !inScope || inScope(view.orderId, view.tracking);
  ee.useEffect(()=>{ if (!allowed) close(); }, [allowed]);
''' + fn + '\n    if (inScope && !inScope(orderId, tracking)) { close(); return; }')
    html = patch(html, 'return {open, dialog:view && s.jsx(PvParcelDialog,', 'return {open, dialog:allowed && view && s.jsx(PvParcelDialog,')

    a, b = html.index(editor), html.index(end, html.index(editor))
    page = html[a:b]
    pager = 'const pager=pvUseAgentPage(E,n,v,y,_);'
    page = patch(page, pager, pager + 'const tracking=usePvAgentTracking(h,n,pager.rows,D==="orders",Y);')
    page = patch(page, ',pager.nav,w?s.jsxs(', ',tracking.dialog,tracking.notice,pager.nav,w?s.jsxs(')
    page = patch(page, '"Produit","Suivie","UPSEL"', '"Produit","Suivie","Tracking","UPSEL"')
    page = patch(page, ',220,110,55,95,75,38]', ',220,110,125,55,95,75,38]')
    upsell = 's.jsx("td",{className:"border border-slate-400 p-0",children:s.jsx("input",{type:"number",value:H.upsell,'
    page = patch(page, upsell, 'tracking.field(H,O),' + upsell)
    origin = 's.jsxs("label",{className:"col-span-2 text-[10px] font-bold text-slate-400",children:["📣 Origin"'
    page = patch(page, origin, 'tracking.field(H,null,true),' + origin)
    html = html[:a] + js('agent-tracking.js') + page + html[b:]
    style = '<style id="pv-clickable-tracking">'
    return patch(html, style, '<style id="pv-agent-tracking-v38">' + js('agent-tracking.css') + '</style>\n' + style)


if __name__ == '__main__':
    # Apply only the checked changes to a reviewed, compatible private grid.
    import argparse
    import os
    from pathlib import Path
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--index', type=Path, required=True, help='Private installed paginated grid')
    ap.add_argument('--output', type=Path, required=True, help='A NEW private HTML file (not in the web root)')
    args = ap.parse_args()
    data = upgraded_grid(args.index.read_bytes().decode()).encode()
    with os.fdopen(os.open(args.output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'wb') as f:
        f.write(data)
