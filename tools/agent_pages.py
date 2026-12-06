"""Checked index-only upgrade: render every filtered agent order in one scrollable list."""
from build_mobile_update import js, replace_exact as patch


def agent_index(html):
    # Both agent logins and the admin's agent drilldown render I2. Refuse an
    # unknown layout rather than replacing generic .map calls in other sheets.
    start, end = 'function I2({agent:e}){', 'function H2({size:e=44}){'
    if html.count(start) != 1 or html.count(end) != 1 or html.count('pvUseCardPage(') != 2:
        raise ValueError('Unsupported agent orders layout')
    a, b = html.index(start), html.index(end, html.index(start))
    editor = html[a:b]
    editor = patch(editor, 'const cards=pvUseCardPage(E.length,n,v,y,_);', 'const pager=pvUseAgentPage(E,n,v,y,_);')
    editor = patch(editor, ',w?s.jsxs("div",{dir:"rtl",className:"flex-1 space-y-2.5 overflow-auto p-2.5",children:[cards.nav,E.slice(cards.start,cards.end).map(',
                   ',pager.nav,w?s.jsxs("div",{ref:pager.pane,dir:"rtl",className:"flex-1 space-y-2.5 overflow-auto p-2.5",children:[pager.rows.map(')
    editor = patch(editor, 'children:cards.start+ae+1', 'children:pager.start+ae+1')
    editor = patch(editor, 's.jsx("div",{className:"flex-1 overflow-hidden",children:s.jsxs(No,',
                   's.jsx("div",{ref:pager.pane,className:"flex-1 overflow-hidden",children:s.jsxs(No,')
    editor = patch(editor, 's.jsx("tbody",{children:E.map(', 's.jsx("tbody",{children:pager.rows.map(')
    editor = patch(editor, 'children:[ae+1,b(H)?', 'children:[pager.start+ae+1,b(H)?')
    editor = patch(editor, 'B2(H,ae)', 'B2(H,pager.start+ae)', 2)
    editor = patch(editor, 'onClick:F,title:"إضافة طلبية جديدة"', 'onClick:()=>{pager.first();F()},title:"إضافة طلبية جديدة"')
    html = html[:a] + editor + html[b:]
    legacy = js('orders-ui.js')  # leave earlier installers reproducible
    return patch(html, legacy[legacy.index('// Each agent card'):], js('agent-pages.js'))


if __name__ == '__main__':
    # For a customized site, patch a private copy of its installed index
    # locally. Never overwrite the input or an existing output on failure.
    import argparse
    import os
    from pathlib import Path
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--index', type=Path, required=True, help='Private copy of the installed v3.3.2 grid')
    ap.add_argument('--output', type=Path, required=True, help='New private HTML file, not inside a web root')
    args = ap.parse_args()
    result = agent_index(args.index.read_bytes().decode()).encode()
    with os.fdopen(os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600), 'wb') as f:
        f.write(result)
