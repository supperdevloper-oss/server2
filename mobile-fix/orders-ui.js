// Persist user changes, not useState initializers (including offline mounts).
function pvUseChanges(value, save) {
  const previous = ee.useRef(value);
  ee.useEffect(() => {
    if (previous.current === value) return;
    previous.current = value;
    save();
  }, [value]);
}

function PvEmptyOrders({outsidePeriod, fallback}) {
  const {period, label, setPeriod} = Tn();
  const filtered = period !== 'all' && outsidePeriod;
  return s.jsxs('div', {dir: 'rtl', className: 'p-4 text-center text-slate-600',
    style: {width: 'min(100%, calc(100vw - 16px))', position: 'sticky', left: 0}, children: [
      s.jsx('p', {children: filtered ? 'ما كايناش طلبيات فالفترة «' + label + '».' : fallback}),
      filtered && s.jsx('button', {type: 'button', className: 'mt-2 rounded-lg border px-3 py-2',
        onClick: () => setPeriod('all'), children: 'عرض جميع الفترات'})
    ]});
}

// Each agent card contains a complete edit form. Don't mount thousands of
// inputs/selects when a phone opens its migrated history for the first time.
function pvUseCardPage(total, agent, search, dateFilter, duplicatesOnly) {
  const size = 25;
  const [index, setIndex] = ee.useState(0);
  ee.useEffect(() => { setIndex(0); }, [agent, search, dateFilter, duplicatesOnly]);
  const pages = Math.max(1, Math.ceil(total / size));
  const page = Math.min(index, pages - 1);
  const nav = pages === 1 ? null : s.jsxs('nav', {dir: 'rtl', 'aria-label': 'صفحات الطلبيات',
    className: 'flex items-center justify-center gap-2 p-2', children: [
      s.jsx('button', {type: 'button', disabled: page === 0, onClick: () => setIndex(page - 1), children: 'السابق'}),
      s.jsx('span', {children: (page + 1) + ' / ' + pages}),
      s.jsx('button', {type: 'button', disabled: page === pages - 1, onClick: () => setIndex(page + 1), children: 'التالي'})
    ]});
  return {start: page * size, end: (page + 1) * size, nav};
}
