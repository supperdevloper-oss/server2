// Agent Commandes only. The caller has already applied the agent, period,
// search and duplicate filters. Never replace or persist the full order list.
function pvUseAgentPage(filtered, agent, search, inRange, duplicatesOnly) {
  const size = 50, total = filtered.length;
  const pages = Math.max(1, Math.ceil(total / size));
  const [index, setIndex] = ee.useState(0);
  const page = Math.min(index, pages - 1);
  const start = page * size, end = Math.min(start + size, total);
  // A deletion/sync may remove the last page. Clamp now, and don't jump back
  // to a stale index if the result grows again. Ordinary edits keep the page.
  ee.useLayoutEffect(() => { setIndex(i => Math.min(i, pages - 1)); }, [pages]);
  ee.useLayoutEffect(() => { setIndex(0); }, [agent, search, inRange, duplicatesOnly]);

  const pane = ee.useRef(null);
  function scrollToTop() {
    // On desktop keep the sheet's horizontal position; on phone the pane
    // itself scrolls. The pager sits outside both scrolling regions.
    const el = pane.current?.querySelector('.pv-vscroll') || pane.current;
    if (el) el.scrollTop = 0;
  }
  ee.useLayoutEffect(scrollToTop, [page, agent, search, inRange, duplicatesOnly]);

  const button = (label, target, text = label) => s.jsx('button', {
    type: 'button', title: label, 'aria-label': label,
    disabled: target < 0 || target >= pages || target === page, onClick: () => setIndex(target),
    className: 'rounded-lg border border-slate-300 bg-white px-2 py-1.5 text-xs font-bold text-slate-700 hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-25',
    children: text
  });
  const nav = total > 0 && s.jsxs('nav', {dir: 'rtl', 'aria-label': 'صفحات الطلبيات',
    className: 'flex shrink-0 flex-wrap items-center justify-center gap-2 border-b border-slate-200 bg-slate-50 px-2 py-1 text-xs text-slate-700', children: [
      s.jsxs('span', {className: 'whitespace-nowrap', children: [
        s.jsx('bdi', {dir: 'ltr', children: (start + 1) + '–' + end}), ' من ', total, ' طلبية'
      ]}),
      s.jsxs('div', {className: 'flex items-center gap-1', children: [
        pages > 2 && button('الصفحة الأولى', 0, '»'), button('السابق', page - 1),
        s.jsxs('span', {'aria-live': 'polite', 'aria-atomic': true, className: 'whitespace-nowrap px-1 font-bold', children: [
          'الصفحة ', s.jsx('bdi', {dir: 'ltr', children: (page + 1) + ' / ' + pages})
        ]}),
        button('التالي', page + 1), pages > 2 && button('الصفحة الأخيرة', pages - 1, '«')
      ]})
    ]});
  return {rows: filtered.slice(start, end), start, nav, pane, first() { setIndex(0); scrollToTop(); }};
}
