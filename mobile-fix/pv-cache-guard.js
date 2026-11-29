/* The PHP request is already network-only. Retry the read, not the entire
   origin's cache/worker registrations. Push registration remains in push.js. */
(function () {
  'use strict';
  var badge, state = 'loading';
  function refresh() {
    if (window.__pvForceRefresh) return window.__pvForceRefresh();
  }
  function paint() {
    if (!badge) return;
    var memoryOnly = window.__pvStorageOK === false;
    var messages = {
      loading: '⏳ كنحمّلو الداتا…', saving: '⏳ كيتسجل…', saved: '✅ محفوظ',
      offline: '⚠️ ما تأكدش الحفظ — تحقق من الشبكة',
      'read-error': '⚠️ تعذّرت المزامنة — عاود المحاولة'
    };
    badge.textContent = memoryOnly && state === 'saved'
      ? '⚠️ التخزين المحلي عامر — بقا متصل' : messages[state] || messages.loading;
    badge.style.background = memoryOnly || state === 'offline' || state === 'read-error'
      ? '#991b1b' : state === 'saving' ? '#92400e' : '#0f172a';
  }
  function boot() {
    badge = document.createElement('button');
    badge.id = 'pv-sync-badge';
    badge.type = 'button';
    badge.dir = 'rtl';
    badge.title = 'عاود جلب الداتا من السيرفر بلا مسح التخزين المحلي';
    badge.style.cssText = 'position:fixed;bottom:10px;left:10px;z-index:100001;border:0;' +
      'border-radius:999px;cursor:pointer;color:white;padding:4px 10px;font:11px/1.6 system-ui';
    badge.onclick = refresh;
    document.body.appendChild(badge);
    paint();
  }
  window.addEventListener('pv:sync-status', function (event) {
    state = event.detail.state;
    paint();
  });
  // Keep the old manual helper usable. Only explicitly named CRM asset caches
  // are eligible; neither this action nor ordinary refresh touches localStorage.
  window.PVCache = {version: 'mobile-sync-1', refresh: refresh, purge: async function () {
    if (window.caches) {
      const names = await caches.keys();
      await Promise.all(names.filter(n => /^paraveda-v\d+$/.test(n)).map(n => caches.delete(n)));
    }
    return refresh();
  }};
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
