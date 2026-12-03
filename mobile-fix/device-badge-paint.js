  function paint() {
    if (!badge) return;
    var device = window.__pvDeviceState, pending = window.__pvUnsynced?.() || false;
    var text, color;
    if (device === 'protected') {
      text = 'نسخة السيرفر · قراءة فقط'; color = '#92400e';
    } else if (window.__pvOutboxUnreadable) {
      text = '⚠️ تعديل معلّق ما تقراش — ما تمسحش البيانات'; color = '#991b1b';
    } else if (device === 'volatile') {
      text = '⚠️ ما تحفّظاتش نسخة فالهاتف — خليه مفتوح ومتّصل'; color = '#991b1b';
    } else if (device === 'writing') {
      text = '⏳ كيتحفظ فالهاتف…'; color = '#92400e';
    } else if (pending) {
      text = 'محفوظ فالهاتف · فانتظار تأكيد السيرفر'; color = '#92400e';
    } else if (state === 'offline' || state === 'read-error') {
      text = '⚠️ ما تأكداتش المزامنة — تحقق من الشبكة'; color = '#991b1b';
    } else if (state === 'saved' && device === 'ready') {
      text = '✅ محفوظ ومتزامن'; color = '#0f172a';
    } else {
      text = state === 'saving' ? '⏳ كيتسجل…' : '⏳ كنحمّلو الداتا…'; color = '#92400e';
    }
    if (window.PVDevice?.entry) {
      badge.title = 'CRM 3.7.1 · التعديلات الجديدة فمساحة مستقلة. النسخة المحلية القديمة باقية بلا مسح ولا إرسال. ما تعاودش تدخل طلبية معلّقة.';
      if (state === 'saved' && device === 'ready' && !pending) text += ' · النسخة القديمة معزولة';
    }
    badge.textContent = text; badge.style.background = color;
    badge.dataset.device = device || 'loading'; badge.dataset.pending = String(pending);
  }
  window.addEventListener('pv:device-status', paint);
