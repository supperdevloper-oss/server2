"""Upgrade the compiled v3 sync path. Leave historical installers reproducible."""
import re

from build_mobile_update import js, replace_exact as patch, replace_section


def device_index(html):
    badge = replace_section(js('pv-cache-guard.js'), '  function paint() {', '  function boot()', js('device-badge-paint.js'))
    badge = patch(badge, "version: 'mobile-sync-1'", "version: 'device-sync-3.3.1'")
    html = patch(html, '<script src="pv-cache-guard.js?v=mobile-sync-1"></script>', '<script>\n' + badge + '</script>')
    # Share the existing deployment token; don't add a second literal or
    # let a protected read start any of the application's writing modules.
    token = re.search(r'const N4=b4,w4=y4,Rd=("[^"\n]+"),sg=\[', html)
    if not token:
        raise ValueError('Unsupported sync bootstrap')
    html = patch(html, token[0], 'const N4=b4,w4=y4,sg=[')
    html = patch(html, '<script src="push.js?v=106" defer></script>', '<meta name="pv-push-asset" content="push.js?v=106">')
    html = patch(html, "(function () {\n  'use strict';\n  const BIG = new Set(['paraveda_orders_v5']);",
                 'const Rd=' + token[1] + ';\n' + js('protected-orders.js') +
                 "(async () => {\ntry { await (async function () {\n  'use strict';\n" + js('device-db.js') + js('entry-space.js') + js('entry-journal.js'))
    html = replace_section(html, '  const mem = new Map();', '/* ===== PV-STORAGE:END ===== */',
                           js('device-reconcile.js') + js('device-store.js') +
                           '})(); } catch (err) { pvProtectedOrders(Rd,err); return; }\n')
    html = patch(html, '  pvMounted = true;', '''  pvMounted = true;
  const pushAsset=document.querySelector('meta[name=pv-push-asset]');
  if (pushAsset) {const script=document.createElement('script');script.src=pushAsset.content;document.head.append(script);}''')
    html = patch(html, 'pvProtectLocalEdits();\npvRefresh();', 'pvProtectLocalEdits();\npvRefresh();\n})();')
    html = patch(html, '<style id="pv-parcel-dialog-style">', '<style id="pv-device-recovery-style">' + js('protected-orders.css') + '</style><style id="pv-parcel-dialog-style">')
    html = patch(html, 'function pvRefresh() {', 'function pvRefresh() {\n  window.PVDevice.checkpoint();')
    html = patch(html, 'function __pvStatus(s){', '''window.__pvUnsynced=()=>!!(wl.size||__pvPending.size||__pvOutbox.size);
window.__pvKeepLocalKey=k=> __pvIsPending(k) || (window.__pvUnsynced() && /^(pv_outbox_|pv_pending_keys|pv_followup_|pv_rowdig_|ct_)/.test(k));
function __pvStatus(s){''')
    html = patch(html, "    if (!payload || payload.key !== key || !('d' in payload)) {\n      __pvUnmarkOutbox(key);", """    if (!payload || typeof payload!=='object' || payload.key !== key || !('d' in payload)) {
      if (localStorage.getItem('pv_outbox_'+key)!==null) {
        // Malformed is not acknowledged. Preserve its bytes and never post
        // the downloaded value in its place.
        __pvOutbox.add(key); window.__pvOutboxUnreadable=true; __pvStatus('offline'); continue;
      }
      __pvUnmarkOutbox(key);""")
    # If the user edits a second row while an older payload is in flight,
    # checkpoint the newer list + pending marker together. An ACK may retire
    # only its own work, including after an interrupted startup replay.
    html = patch(html, 'function aa(e){\n  __pvMarkPending(e);', '''function aa(e){
  __pvMarkPending(e);
  if(wl.has(e)||__pvOutbox.has(e)) localStorage.setItem('pv_followup_'+e,'1');
  __pvStatus('saving');''')
    # Start the network write after the device transaction, not after a single
    # put request. If the browser rejects storage, still try to save online
    # and keep the explicit volatile warning; don't manufacture an ACK.
    html = patch(html, '    fetch("api.php",{method:"POST",cache:"no-store",keepalive:body.length<60000,',
                 '    window.PVDevice.checkpoint().then(()=>fetch("api.php",{method:"POST",cache:"no-store",keepalive:body.length<60000,')
    html = patch(html, 'headers:{"Content-Type":"application/json","X-Sync-Token":Rd},body})\n    .then(async c=>',
                 'headers:{"Content-Type":"application/json","X-Sync-Token":Rd},body}))\n    .then(async c=>')
    html = patch(html, '  let p=null;\n  try{p=__pvPayload(e)}catch(err){}', '''  let p=null;
  try{
    if(__pvOutbox.has(e)){
      const previous=JSON.parse(localStorage.getItem('pv_outbox_'+e));
      if(previous && previous.key===e && 'd' in previous){ __pvPost(e,previous); return; }
      throw new Error('invalid-outbox');
    }
    p=__pvPayload(e);
  }catch(err){__pvStatus('offline');return}''')
    html = patch(html, '  __pvMarkOutbox(e,p);\n  __pvPost(e,p);', "  localStorage.removeItem('pv_followup_'+e);\n  __pvMarkOutbox(e,p);\n  __pvPost(e,p);")
    html = patch(html, '      __pvUnmarkOutbox(e);\n      __pvUnmarkPending(e);', '''      __pvUnmarkOutbox(e);
      if(localStorage.getItem('pv_followup_'+e)==='1'){
        localStorage.removeItem('pv_followup_'+e);
        __pvMarkPending(e); queueMicrotask(()=>aa(e));
      }else __pvUnmarkPending(e);''')
    html = patch(html, '  if(!p){__pvUnmarkPending(e);__pvUnmarkOutbox(e);return}',
                 "  if(!p){__pvUnmarkPending(e);__pvUnmarkOutbox(e);localStorage.removeItem('pv_followup_'+e);__pvStatus('saved');return}")
    html = replace_section(html, 'function __pvRepairStorage(){', 'const Kj=', '''async function __pvRepairStorage(){
  // A render error is not authority to delete another pending key or outbox.
  if(await window.PVDevice.checkpoint()) location.reload();
  else alert('ما تحفّظاتش نسخة فالهاتف. خلّي الصفحة مفتوحة ومتّصلة.');
}
''')
    return html
