// Agent Commandes only. The filtered list belongs to the caller; keep every
// matching order mounted in one continuous, scrollable view on desktop and phone.
// The helper name/shape are retained for compatibility with the v3.8 Tracking patch.
function pvUseAgentPage(filtered, agent, search, inRange, duplicatesOnly) {
  const pane = ee.useRef(null);
  function scrollToTop() {
    // On desktop keep the sheet's horizontal position; on phone the pane
    // itself scrolls. A filter change should reveal the first matching order.
    const el = pane.current?.querySelector('.pv-vscroll') || pane.current;
    if (el) el.scrollTop = 0;
  }
  ee.useLayoutEffect(scrollToTop, [agent, search, inRange, duplicatesOnly]);
  return {rows: filtered, start: 0, nav: null, pane, first: scrollToTop};
}
