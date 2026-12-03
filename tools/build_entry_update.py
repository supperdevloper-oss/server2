"""Compose/verify the v3.7.1 entry fix on an installed v3.7 grid + stock admin shell."""
from build_mobile_update import ROOT, js, replace_exact as patch, replace_section as section


def entry_checks(html):
    html = patch(html, "version: 'device-sync-3.3.1'", "version: 'device-sync-3.7.1'")
    html = patch(html, 'd[String(r.id)]=__pvRowHash(r)', 'd[String(r.id)]=pvEntryDigest(r)')
    html = patch(html, 'd[String(r.id)]!==__pvRowHash(r)||pvRouteNeedsCommit(r.id)', 'pvEntryDirty(d[String(r.id)],r)||pvRouteNeedsCommit(r.id)')
    html = patch(html, 'async function pvReadSnapshot()', js('entry-access.js') + '\nasync function pvReadSnapshot()')
    html = patch(html, '    __pvCheckSkew(response);\n    pvRouteObserve(response, data);', '    pvEntrySnapshot(data);\n    __pvCheckSkew(response);\n    pvRouteObserve(response, data);')
    html = patch(html, 'pvProtectLocalEdits();\npvRefresh();', 'if (window.PVDevice.entry) {window.PVDevice.syncKeys=new Set(sg);window.PVDevice.dirtyRows=__pvBuildDelta;window.PVDevice.allowUser=pvEntryAllows;}\npvProtectLocalEdits();\npvRefresh();')
    html = patch(html, '    applied.forEach(key => lg.get(key)?.());', "    if (window.PVDevice.entry && !$c && !(await window.PVDevice.checkpoint())) throw Error('ما تحفّظاتش مساحة الخدمة الجديدة. راجع المساحة المتاحة بلا مسح بيانات الموقع.');\n    applied.forEach(key => lg.get(key)?.());")
    html = patch(html, 'networkError && pvHasOfflineCopy()', 'networkError && !window.PVDevice.entry && pvHasOfflineCopy()')
    html = patch(html, 'const loc=__pvMergeOrders(nd,c);', 'const loc=window.PVDevice.entry&&!$c?{changed:false}:__pvMergeOrders(nd,c);')
    html = patch(html, 'let __lu=JSON.parse(localStorage.getItem(a)||"[]");', 'let __lu=window.PVDevice.entry?[]:JSON.parse(localStorage.getItem(a)||"[]");')
    html = patch(html, 'return k4}),[i,c]', 'return window.PVDevice.entry?[]:k4}),[i,c]')
    html = patch(html, 'd=>d.id===i&&!d._del)||null,u=ee.useMemo', 'd=>d.id===i&&!d._del&&pvEntryAllows(d))||null,u=ee.useMemo')
    html = patch(html, 'if(b._del)return!1;const y=b.role==="admin"', 'if(b._del||!pvEntryAllows(b))return!1;const y=b.role==="admin"')
    html = patch(html, 'const v2=v.filter(x=>!x._del);', 'const v2=v.filter(x=>!x._del);if(window.PVDevice.entry)return JSON.stringify(q)===JSON.stringify(v2)?q:v2;')
    login = 'sm:p-10",children:['
    html = patch(html, login, login + 'window.PVDevice.entry&&s.jsx("p",{className:"mb-4 rounded-lg bg-slate-50 p-2 text-sm text-slate-700",children:"CRM 3.7.1 · دخل بحسابك العادي. النسخة القديمة معزولة فهاد الجهاز؛ ما تعاودش تدخل طلبية معلّقة."}),')
    # A legacy tab's raw storage event is not from the isolated namespace.
    return patch(html, 'if(e.key===f0&&e.newValue)', 'if(!window.PVDevice.entry&&e.key===f0&&e.newValue)')


def installed_index(html):
    # Only these fragments, not a fresh donor with different deployment settings.
    html = section(html, 'function paint() {\n    if (!badge)', '  function boot() {\n    badge =', js('device-badge-paint.js'))
    html = section(html, '// Last resort only: the device', '(async () => {\ntry { await (async function', js('protected-orders.js'))
    html = section(html, '// Shared by the grid and the settings page.', "  const MARK = 'PK1|';", js('device-db.js') + js('entry-space.js') + js('entry-journal.js') + '\n')
    html = section(html, '// Inside the awaited storage bootstrap', '})(); } catch (err) { pvProtectedOrders(Rd,err); return; }', js('device-store.js'))
    return entry_checks(html)


def installed_admin(html):
    html = section(html, '// Shared by the grid and the settings page.', '        const SYNC = ', (ROOT / 'mobile-fix/device-db.js').read_text() + '\n')
    start, end = "          const keys=['paraveda_session_v1'", '          const sid=pair[0]'
    source = (ROOT / 'digylog-routing/admin.html').read_text()
    return section(html, start, end, source[source.index(start):source.index(end)])


if __name__ == '__main__':
    # Local path for reviewed, compatible site customizations. Never overwrite
    # a live input or publish a plaintext site-specific bundle.
    import argparse
    import os
    from pathlib import Path
    ap = argparse.ArgumentParser(description=__doc__)
    source = ap.add_mutually_exclusive_group(required=True)
    source.add_argument('--index', type=Path, help='Private installed stock-layout grid')
    source.add_argument('--admin', type=Path, help='Private installed stock-layout Digylog admin shell')
    ap.add_argument('--output', required=True, type=Path, help='New private HTML file outside the web root')
    args = ap.parse_args()
    text = (args.index or args.admin).read_bytes().decode()
    if 'pvEntryChoice' in text:
        ap.error('Entry workspace is already installed')
    result = (installed_index if args.index else installed_admin)(text).encode()
    with os.fdopen(os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as f:
        f.write(result)
