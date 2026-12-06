"""Convert the checked v3.8 agent order list from 50-row pages to one list."""
from build_mobile_update import js, replace_section

START = 'function pvUseAgentPage(filtered, agent, search, inRange, duplicatesOnly) {'
END = 'const Zc="paraveda_worktimes_v1"'


def unpaged_index(html):
    if html.count(START) != 1 or html.count(END) != 1:
        raise ValueError('Unsupported agent list layout; no output written')
    a, b = html.index(START), html.index(END)
    old = html[a:b]
    if 'const size = 50, total = filtered.length;' not in old or 'filtered.slice(start, end)' not in old:
        raise ValueError('Expected the current 50-row agent pager; no output written')
    if html.count('const pager=pvUseAgentPage(E,n,v,y,_);') != 1:
        raise ValueError('Expected the checked I2 agent view; no output written')
    if html.count('function usePvAgentTracking(user, agent, rows, ordersTab, update) {') != 1:
        raise ValueError('Expected the v3.8 Tracking view; no output written')
    if 'const tracking=usePvAgentTracking(h,n,pager.rows,D==="orders",Y);' not in html:
        raise ValueError('Expected the matching v3.8 Tracking scope; no output written')

    replacement = js('agent-pages.js') + '\n\n'
    updated = replace_section(html, START, END, replacement)
    a, b = updated.index(START), updated.index(END)
    new = updated[a:b]
    if 'rows: filtered' not in new or 'nav: null' not in new or 'filtered.slice(' in new:
        raise ValueError('The generated list is not the checked single-page implementation')
    return updated


if __name__ == '__main__':
    import argparse
    import os
    from pathlib import Path

    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument('--index', type=Path, required=True, help='Private installed v3.8 index.html')
    ap.add_argument('--output', type=Path, required=True, help='A new private index.html, outside the web root')
    args = ap.parse_args()
    data = unpaged_index(args.index.read_bytes().decode()).encode()
    with os.fdopen(os.open(args.output, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600), 'wb') as f:
        f.write(data)
