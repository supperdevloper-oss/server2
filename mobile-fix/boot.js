const pvRoot = v4.createRoot(document.getElementById('root'));
let pvMounted = false;
function pvMountCRM() {
  if (pvMounted) return;
  pvMounted = true;
  pvRoot.render(s.jsx(ee.StrictMode, {children: s.jsx(qj, {children: s.jsx(Yj, {})})}));
}
function pvShowBoot(error) {
  if (pvMounted) return;
  const networkError = error && (error.name === 'TypeError' || error.name === 'AbortError');
  const reason = !error ? '' : error.name === 'AbortError' ? 'السيرفر تأخر فالجواب.'
    : error.name === 'SyntaxError' ? 'جواب السيرفر ناقص أو ماشي JSON.'
    : networkError ? 'تأكد من الاتصال بالإنترنت.' : error.message;
  pvRoot.render(s.jsx('main', {dir: 'rtl', className: 'grid min-h-screen place-items-center p-4',
    children: s.jsxs('section', {id: 'pv-boot', className: 'text-center', children: [
      s.jsx('strong', {role: 'status', children: error ? 'ما قدرناش نحمّلو الداتا من السيرفر.' : 'كنحمّلو الطلبيات من السيرفر…'}),
      error && s.jsx('p', {children: reason + ' غادي نعاودو المحاولة تلقائياً.'}),
      error && s.jsx('button', {type: 'button', className: 'm-2 rounded-lg border px-3 py-2', onClick: pvRefresh, children: 'عاود المحاولة'}),
      networkError && pvHasOfflineCopy() && s.jsx('button', {type: 'button', className: 'm-2 rounded-lg border px-3 py-2',
        onClick: () => { pvMountCRM(); __pvStatus('offline'); }, children: 'فتح آخر نسخة فهاد الجهاز بلا اتصال'})
    ]})}));
}
// Never mount data-writing providers with seed users / [] on a timer.
// A warm device may explicitly reopen its own non-empty cache when offline.
pvProtectLocalEdits();
pvRefresh();
