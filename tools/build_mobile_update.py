#!/usr/bin/env python3
"""Build a code-only FTP overlay from the shipped bundle; never extract the site dump."""
import argparse
from pathlib import Path
from zipfile import ZIP_DEFLATED, ZipFile, ZipInfo

ROOT = Path(__file__).resolve().parents[1]
SOURCE = ROOT / 'mobile-fix'


def js(name):
    return (SOURCE / name).read_text(encoding='utf-8').strip() + '\n'


def replace_exact(s, before, after, count=1):
    if s.count(before) != count:
        raise ValueError(f'Unsupported source version near {before[:65]!r}; no output written')
    return s.replace(before, after)


def replace_section(s, start, end, replacement):
    if s.count(start) != 1 or s.count(end) != 1:
        raise ValueError(f'Unsupported source section: {start}')
    a = s.index(start)
    return s[:a] + replacement + s[s.index(end, a + len(start)):]


def fix_index(s, *, plan=None):
    # The public offline installer gets the same checked operations, NOT the
    # original HTML, matched section contents, or deployment-specific settings.
    def replace(text, before, after, count=1):
        result = replace_exact(text, before, after, count)
        if plan is not None:
            plan.append(['replace', before, after, count])
        return result

    def section(text, start, end, replacement):
        result = replace_section(text, start, end, replacement)
        if plan is not None:
            plan.append(['section', start, end, replacement])
        return result

    s = replace(s, 'pv-cache-guard.js?v=106', 'pv-cache-guard.js?v=mobile-sync-1')
    s = section(s, 'async function __pvFetchSnap(bust)', 'function __pvqTick()', js('read-snapshot.js'))
    s = section(s, 'async function __pvFlushStartup()', '/* ── v3.107: البنات', js('replay.js'))
    s = replace(s, 'let xp=!1;', '')  # retired polling lock
    # Check pending before touching ct. Legacy PHP data can have a zero epoch.
    s = replace(s, 'if(i.t>0&&c>=i.t){c=i.t-1;try{localStorage.setItem(vd(a),String(c))}catch(err){}}',
                'if(i.t>=0&&c>=i.t)c=i.t-1;')
    s = replace(s, 'if(__pvAgentRunning)return;', 'if(!$c||__pvAgentRunning)return;')
    s = replace(s, '      __pvEtag=null;', '      pvInvalidateSnapshot();', 2)  # write ACKs
    s = replace(s, 'function __pvPost(e,p){', 'function __pvPost(e,p,replay=false){')
    s = section(s, '      wl.delete(e);\n      __pvCheckSkew(c);', '      /* إلا السيرفر قال', '''      __pvCheckSkew(c);
      if(!c.ok)throw new Error('HTTP '+c.status);
      const j=await c.json();
      if(!j || j.ok!==true || !Number.isFinite(j.t))throw new Error('Missing write acknowledgement');
      wl.delete(e);
      const t=j.t, noop=['same','empty-delta','ghost'].includes(j.noop);
''')
    s = replace(s, '.catch(()=>{wl.delete(e);__pvStatus("offline");setTimeout(()=>aa(e),2e3);resolve(!1)});',
                '.catch(()=>{wl.delete(e);__pvStatus("offline");if(!replay)setTimeout(()=>aa(e),2e3);resolve(!1)});')
    s = replace(s, '  if(wl.has(e)){setTimeout', '  if(pvReplaying.has(e)){pvEditedDuringReplay.add(e);return}\n  if(wl.has(e)){setTimeout')

    # The existing storage guard already keeps large orders in RAM. Keep the
    # other keys readable too (e.g. users if a full mobile cache rejects setItem).
    s = replace(s, '  const dirty = new Set();', '  const volatileValues = new Map();\n  const dirty = new Set();')
    s = replace(s, '    try { _set.call(this, key, val); }', '''    if (this === localStorage) volatileValues.delete(key);
    try { _set.call(this, key, val); }''')
    s = replace(s, "        console.error('[CRM] quota full:', key, retryErr);", """        volatileValues.set(key, String(val));
        window.__pvStorageOK = false;
        console.warn('[CRM] memory-only cache:', key);""")
    s = replace(s, 'window.__pvStorageOK = true;\n      ', 'window.__pvStorageOK = !volatileValues.size && !dirty.size;\n      ', 2)
    s = replace(s, '  Storage.prototype.removeItem = function (key) {', '''  Storage.prototype.removeItem = function (key) {
    if (this === localStorage) volatileValues.delete(key);''')
    s = replace(s, '    const v = _get.call(this, key);', '''    if (this === localStorage && volatileValues.has(key)) return volatileValues.get(key);
    if (this === localStorage && BIG.has(key) && mem.has(key)) return mem.get(key);
    const v = _get.call(this, key);''')
    s = replace(s, '    if (mem.has(key)) return mem.get(key);\n    if (v == null)', '    if (v == null)')

    s = replace(s, '/* ===== PV-SYNC:END ===== */', '/* ===== PV-SYNC:END ===== */\n' + js('orders-ui.js'))
    # These providers used to enqueue their initializer as a local edit even on
    # an offline mount. Keep the existing effects for *changes* after mount.
    for key, state in [('qu', 'a'), ('Xu', 'c'), ('Yu', 'n'), ('pd', 'h'), ('gd', 'b')]:
        s = replace(s, f'ee.useEffect(()=>{{try{{localStorage.setItem({key},JSON.stringify({state}))',
                    f'pvUseChanges({state},()=>{{try{{localStorage.setItem({key},JSON.stringify({state}))')
        s = replace(s, f'aa({key})}},[{state}])', f'aa({key})}})')
    s = replace(s, 'ee.useEffect(()=>{L4(u),aa("paraveda_history_v1")},[u])',
                'pvUseChanges(u,()=>{L4(u),aa("paraveda_history_v1")})')
    s = replace(s, 'useState(n.period||"today")', 'useState(n.period||"all")')
    s = replace(s, '!q.length&&s.jsx("div",{className:"p-8 text-center text-slate-400",children:"لا توجد نتائج للبحث"})',
                '!q.length&&s.jsx(PvEmptyOrders,{outsidePeriod:!iv.length&&e.some(o=>(String(o.statut??"").trim()==="Annulé")===__pvAnn),fallback:e.length?"لا توجد نتائج للبحث":"ما كايناش طلبيات فهاد اللائحة."})')
    s = replace(s, '!E.length&&s.jsxs("div",{className:"p-8 text-center text-slate-400",children:["Aucune commande pour ",n]})',
                '!E.length&&s.jsx(PvEmptyOrders,{outsidePeriod:!L.total&&a.some(o=>__pvAgentEq(o.agent,n)),fallback:"Aucune commande pour "+n})', 2)
    s = replace(s, 'return D==="total"||D==="remarque"', 'const cards=pvUseCardPage(E.length,n,v,y,_);return D==="total"||D==="remarque"')
    s = replace(s, 'space-y-2.5 overflow-auto p-2.5",children:[E.map((H,ae)=>',
                'space-y-2.5 overflow-auto p-2.5",children:[cards.nav,E.slice(cards.start,cards.end).map((H,ae)=>')
    s = replace(s, 'children:ae+1}),H._d?', 'children:cards.start+ae+1}),H._d?')
    s = replace(s, 'Promise.race([S4(),new Promise(e=>setTimeout(e,2500))]).then(()=>{v4.createRoot(document.getElementById("root")).render(s.jsx(ee.StrictMode,{children:s.jsx(qj,{children:s.jsx(Yj,{})})}))});',
                '\n' + js('boot.js'))
    return s


def build(archive, output, index=None):
    if output.resolve() == archive.resolve() or (index and output.resolve() == index.resolve()):
        raise ValueError('Output must not overwrite the original')
    # Explicit allowlist: no nested legacy site, JSON, journals, keys, or backups.
    with ZipFile(archive) as src:
        html = index.read_text(encoding='utf-8') if index else src.read('public_html/index.html').decode()
        files = {'index.html': fix_index(html), 'pv-cache-guard.js': js('pv-cache-guard.js')}
    write_overlay(output, files)


def write_overlay(output, files):
    with ZipFile(output, 'w') as out:
        for name, text in files.items():
            entry = ZipInfo(name, (2026, 11, 29, 0, 0, 0))  # reproducible release date
            entry.external_attr = 0o100644 << 16
            out.writestr(entry, text.encode(), compress_type=ZIP_DEFLATED, compresslevel=9)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--archive', type=Path, default=ROOT / 'public_html1.zip')
    parser.add_argument('--index', type=Path, help='Use a copy of the live index.html (e.g. deployment-specific settings)')
    parser.add_argument('--output', type=Path, default=ROOT / 'crm-mobile-update.zip')
    args = parser.parse_args()
    build(args.archive, args.output, args.index)
    print(f'{args.output.name}: index.html + pv-cache-guard.js only')
