// A blank editable Tracking cell isn't a send result. Render the last saved
// row, not an optimistic copy or an inference from the table's orange button.
const pvRouteListeners = new Set();
let pvRouteViewSeq=0, pvRouteSeen=null, pvRouteMode='unknown', pvRouteHold='', pvRouteWorker='';
function pvRouteNotify() { ++pvRouteViewSeq; for (const f of pvRouteListeners) f(); }
function pvRouteSubscribe(f) { pvRouteListeners.add(f); return ()=>pvRouteListeners.delete(f); }
const pvRouteSeq=()=>pvRouteViewSeq;
const pvRouteBlank=v=>['','—','–','-'].includes(String(v??'').trim());
function pvRouteShape(o) {
  return JSON.stringify(['nom','telephone','adresse','ville','produit','qte','prix','originLead','agent'].map(k=>
    k==='qte'||k==='prix' ? Number(o[k])||0 : String(o[k]??'').trim().replace(/\s+/g,' ')));
}
function pvRouteSee(snapshot,epoch,version,hold) {
  const mode=version!=='3.3' ? 'api-version' : epoch==='off' ? 'off' : /^[0-9a-f]{24}$/.test(epoch)?'on':'api-version';
  const changed=mode!==pvRouteMode || hold!==pvRouteHold;
  pvRouteMode=mode; pvRouteHold=hold;
  if (snapshot) {
    const seen=new Map();
    for (const o of __pvUnwrap(snapshot[BIG].d)) {
      if (!pvRouteLive(o) || !pvRouteBlank(o.tracking)) continue;
      const j=o._pvRoute||{};
      seen.set(String(o.id),{shape:pvRouteShape(o),state:j.state,reason:j.reason,store:j.store,
        carried:!!o.dlSent || ['livraison','dateExp','dateLiv'].some(k=>!pvRouteBlank(o[k]))});
    }
    pvRouteSeen=seen;
  }
  if (changed || snapshot) pvRouteNotify();
}
function pvRouteTickStatus(error) {
  if (pvRouteWorker!==error) { pvRouteWorker=error; pvRouteNotify(); }
}
function pvRouteLabel(o) {
  const id=String(o.id), info=pvRouteSeen?.get(id);
  const safe=r=>typeof r==='string' && /^[a-z0-9-]{1,48}$/i.test(r)?r:'';
  const why=safe(info?.reason), suffix=why?' · '+why:'';
  if (!pvRouteSeen) return 'حالة السيرفر ما تأكداتش';
  if (!info || info.shape!==pvRouteShape(o)) return 'فانتظار تأكيد حفظ السطر';
  if (info.state==='review') return 'خاص التحقق فـDigylog'+suffix;
  if (info.carried || info.state==='created') return 'كاين أثر تتبّع فالـCRM · ما تعاودش الإرسال';
  if (pvRouteMode==='api-version') return 'نسخة API ديال الربط ما تأكداتش';
  if (pvRouteHold) return 'الربط موقوف · '+safe(pvRouteHold);
  if (pvRouteMode==='off') return 'الإرسال التلقائي موقوف';
  if (info.state==='blocked') return 'ما تصيفطاتش'+suffix;
  if (info.state==='waiting') return why==='editing'?'فانتظار الخروج من الخانة':'راجع معلومات الطلبية'+suffix;
  if (pvRouteWorker) return 'تعذّرت معالجة الطابور · '+pvRouteWorker;
  return (info.state==='queued'?'فالطابور':'محفوظة · فانتظار الفحص')+(info.store?' · '+info.store:'');
}
function PvRouteNote({row}) {
  if (!pvRouteLive(row) || !pvRouteBlank(row.tracking)) return null;
  return s.jsxs('small',{className:'pv-route-note',dir:'auto',title:'آخر حالة حسب النسخة المحفوظة فالسيرفر',
    children:[s.jsx('bdi',{dir:'ltr',children:'Num '+row.id}),s.jsx('span',{children:pvRouteLabel(row)})]});
}
