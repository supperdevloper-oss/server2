// Shared with the main grid. A display ID, receipt, phone number or routing
// state is NOT a Tracking. Keep significant zeros and the saved letter case.
function pvSavedTracking(value) {
  const code = String(value ?? '').trim();
  return ['—','–','-'].includes(code) ? '' : code;
}

// A card is not a table: never mount a <td> in the mobile form or nest
// buttons in a label. Read/copy stay available even on a locked, delivered row.
function PvTrackingCard({children}) {
  return s.jsxs('div', {role:'group', 'aria-label':'Tracking', 'data-field':'tracking',
    className:'pv-agent-mobile-track col-span-2 min-w-0 rounded-lg', style:{pointerEvents:'auto'}, children:[
      s.jsx('span', {lang:'fr', children:'Tracking'}), children || s.jsx('div', {className:'pv-track-empty', 'aria-hidden':true})
    ]});
}

async function pvCopyParcelCode(code) {
  try { await navigator.clipboard.writeText(code); return true; } catch {}
  const field = document.createElement('textarea'), previous = document.activeElement;
  try {
    field.readOnly = true; field.value = code; field.style.cssText = 'position:fixed;left:-9999px;top:0';
    document.body.append(field); field.select(); field.setSelectionRange(0, code.length);
    return document.execCommand('copy');
  } catch { return false; }
  finally { field.remove(); previous?.focus?.({preventScroll:true}); }
}

// One viewer per agent page, not per row. Only the visible order's actual id
// and Tracking go to the existing click-only status action. No carrier reads
// on render, copy, page/period changes or sync, and no new user write path.
function usePvAgentTracking(user, agent, rows, ordersTab, update) {
  const admin = user?.role === 'admin';
  const onSheet = !!agent.trim() && (admin || user?.role === 'user' && __pvAgentEq(user.agent, agent));
  const visible = row => onSheet && !row._del && __pvAgentEq(row.agent, agent);
  const viewer = usePvParcelViewer((id, code) => ordersTab && rows.some(row =>
    row.id === id && visible(row) && !row._d && pvSavedTracking(row.tracking) === code));
  const [notice, setNotice] = ee.useState(null);
  ee.useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), 2400);
    return () => clearTimeout(timer);
  }, [notice]);
  async function copy(code) { setNotice({ok:await pvCopyParcelCode(code)}); }
  return {dialog:viewer.dialog, notice:notice && s.jsx('div', {role:'status', dir:'rtl', className:'pv-agent-copy-note',
    children:notice.ok ? 'تم نسخ رقم التتبع' : 'ما تنسخش الرقم. تقدر تحدّدو وتنسخو يدوياً.'}),
    field(row, style, card = false) {
      const same = visible(row), published = same && !row._d;
      return s.jsx(PvTrackingField, {value:same ? row.tracking : '', style, card, onCopy:copy,
        onView:published ? code => viewer.open(row.id, code) : undefined,
        // Showing a field to a user is not permission to change it. A real
        // admin in Work Team still uses the normal single-field order editor.
        onSave:admin && published ? code => update(row.id, 'tracking', code) : undefined});
    }
  };
}
