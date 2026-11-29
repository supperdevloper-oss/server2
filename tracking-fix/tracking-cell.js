// ADMIN / COMONDES only. Use the order's own value, never a carrier lookup.
function PvAdminTrackingCell({value, style, onSave, onCopy}) {
  const code = String(value ?? '').trim();
  // null = display mode. Keep the value at focus time so leaving an untouched
  // editor cannot overwrite a newer value received from the server.
  const [original, edit] = ee.useState(null);
  const start = () => edit(code);
  let content;

  if (original !== null) {
    content = s.jsx('input', {
      type: 'text', className: 'pv-track-empty', autoFocus: true, dir: 'ltr',
      autoComplete: 'off', spellCheck: false, 'aria-label': 'Numéro de tracking',
      placeholder: 'Tracking', defaultValue: original,
      onKeyDown: e => {
        if (e.nativeEvent.isComposing || !['Enter', 'Escape'].includes(e.key)) return;
        e.preventDefault();
        if (e.key === 'Escape') e.currentTarget.value = original;
        e.currentTarget.blur();
      },
      onBlur: e => {
        const next = e.currentTarget.value.trim();
        edit(null);
        if (next !== original && next !== code) onSave(next);
      }
    });
  } else if (code) {
    content = s.jsxs('div', {className: 'pv-track-wrap', dir: 'ltr', children: [
      s.jsxs('button', {type: 'button', className: 'pv-track-link', style: {paddingInline: 2},
        title: 'Copier le tracking : ' + code, onClick: () => onCopy(code), children: [
          s.jsx('span', {style: {fontFamily: 'ui-monospace, monospace', whiteSpace: 'normal',
            overflowWrap: 'anywhere'}, children: code}),
          s.jsxs('svg', {className: 'pv-track-out', 'aria-hidden': true, width: 9, height: 9,
            viewBox: '0 0 16 16', fill: 'currentColor', children: [
              s.jsx('rect', {x: 1, y: 1, width: 9, height: 10, rx: 1.5, opacity: 0.6}),
              s.jsx('rect', {x: 5, y: 5, width: 9, height: 10, rx: 1.5})
            ]})
        ]}),
      s.jsx('button', {type: 'button', className: 'pv-track-edit', title: 'Modifier le tracking',
        'aria-label': 'Modifier le tracking', onClick: start,
        children: s.jsxs('svg', {'aria-hidden': true, width: 13, height: 13, viewBox: '0 0 16 16',
          stroke: '#69441d', strokeLinejoin: 'round', children: [
            s.jsx('path', {d: 'm2 4.8 2.8-2.8 8.1 8.1 1.5 4.4-4.3-1.6Z', fill: '#f8ba40'}),
            s.jsx('path', {d: 'm3.5 6.2 2.8-2.8m3.8 9.5 2.8-2.8', fill: 'none'})
          ]})})
    ]});
  } else {
    content = s.jsx('button', {type: 'button', className: 'pv-track-empty text-slate-400',
      title: 'Ajouter un numéro de tracking', onClick: start, children: 'Tracking'});
  }
  return s.jsx('td', {className: 'pv-track-cell', 'data-field': 'tracking',
    style: {...style, minWidth: 125}, children: content});
}
