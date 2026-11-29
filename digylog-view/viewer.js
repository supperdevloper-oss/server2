// Only a human click/refresh starts a lookup. No mounting effect, polling,
// cache, write outbox or carrier credential in the browser.
function PvParcelNumber({code, onView, onCopy}) {
  return s.jsxs(s.Fragment, {children: [
    s.jsx('button', {type:'button', className:'pv-track-link', style:{paddingInline:2},
      title:'Suivre sur Digylog : ' + code, 'aria-haspopup':'dialog', onClick:()=>onView(code),
      children:s.jsx('span', {style:{fontFamily:'ui-monospace, monospace',whiteSpace:'normal',overflowWrap:'anywhere'}, children:code})}),
    s.jsx('button', {type:'button', className:'pv-track-edit', style:{width:16,color:'#075cc9'},
      'aria-label':'Copier le tracking', title:'Copier le tracking : ' + code, onClick:()=>onCopy(code),
      children:s.jsxs('svg', {'aria-hidden':true,width:10,height:10,viewBox:'0 0 16 16',fill:'currentColor',children:[
        s.jsx('rect',{x:1,y:1,width:9,height:10,rx:1.5,opacity:.6}),s.jsx('rect',{x:5,y:5,width:9,height:10,rx:1.5})]})})
  ]});
}

const pvParcelErrors = {
  'old-api':'نسخة api.php اللي فالهوست مازال فيها التتبّع مطفي. رفع api.php ديال هاد التحديث حدا index.html.',
  'token':'الـCRM ما قبلش طلب القراءة. تأكّد أن index.html وapi.php من نفس التحديث.',
  'bad-tracking':'رقم التتبّع أو معرّف الطلبية ما صالحش.',
  'tracking-not-in-crm':'هاد الرقم ما مسجّلش فالهوست لهاد الطلبية. إلا عدّلتيه دابا، تسنّى حتى يتحفظ وعاود جرّب.',
  'ambiguous-tracking':'هاد الرقم مسجّل لأكثر من طلبية. راجع الأرقام قبل التتبّع.',
  'wrong-parcel':'الرقم اللي رجّعات Digylog مختلف. ما عرضناش بيانات ديال طلبية أخرى.',
  'no-digylog-token':'مفتاح API ديال Digylog ناقص فالهوست. خاصّو يكون فإعدادات السيرفر، ماشي فالواجهة.',
  'carrier-auth':'Digylog ما قبلاتش المفتاح أو الصلاحيات (401/403). راجع مفتاح API ديال نفس حساب البائع فالهوست.',
  'carrier-not-found':'Digylog ما لقاتش هاد الرقم فحساب البائع. تأكّد من Tracking ومن الحساب.',
  'carrier-busy':'Digylog طلبات نتمهّلو (429). تسنّى شوية وعاود جرّب.',
  'host-no-curl':'خاص إضافة PHP cURL تكون مفعّلة فالهوست باش يتاصل بـDigylog.',
  'carrier-unavailable':'الاتصال من الهوست لـDigylog ما نجحش دابا. عاود جرّب؛ هادشي بوحدو ما كيعنيش أن المفتاح سالا.',
  'carrier-response':'جواب Digylog ما كانش بالصيغة المنتظرة.',
  'no-status':'Digylog ما رجّعات حتى سطاطي لهاد الرقم.',
  'timeout':'Digylog ما جاوباتش فالوقت المحدّد. عاود جرّب.',
  'network':'ما قدرناش نتاصلو بـapi.php. راجع الاتصال بالرّيزو والهوست.'
};

function pvParcelError(reason) {
  return typeof reason==='string' && Object.prototype.hasOwnProperty.call(pvParcelErrors,reason)
    ? pvParcelErrors[reason] : pvParcelErrors['carrier-response'];
}

function PvParcelDialog({view, close, reload}) {
  const ref=ee.useRef(null);
  ee.useEffect(()=>{
    const el=ref.current;
    if (el.showModal) el.showModal(); else el.setAttribute('open','');
    return ()=>{ if (el.open && el.close) el.close(); };
  },[]);
  const order=view.order, info=(label,value)=>s.jsxs('div',{className:'pv-dl-field',children:[
    s.jsx('span',{children:label}),s.jsx('b',{dir:'auto',children:value})]});
  const body=view.loading ? s.jsxs('div',{className:'pv-dl-loading',role:'status',children:[
    s.jsx('i',{'aria-hidden':true}), 'كنجيبو الحالة من Digylog…']}) : view.error ?
    s.jsxs('div',{className:'pv-dl-error',role:'alert',children:[s.jsx('b',{children:'ما قدرناش نعرضو التتبّع'}),
      s.jsx('span',{children:pvParcelError(view.error)})]}) :
    s.jsxs(s.Fragment,{children:[
      s.jsxs('div',{className:'pv-dl-status',children:[s.jsx('span',{children:order.source==='historics'?'آخر حالة فالسجل ديال Digylog':'الحالة عند Digylog'}),
        s.jsx('strong',{dir:'auto',children:order.status})]}),
      s.jsxs('div',{className:'pv-dl-grid',children:[info('آخر مركز مذكور', order.location || 'ما مذكورش'),
        info('تاريخ التحديث عند الناقل',order.updatedAt || 'ما مذكورش')]}),
      s.jsxs('section',{className:'pv-dl-products',children:[s.jsx('h3',{children:'مراحل التتبّع · من الجديد للقديم'}),
        order.history.length ? s.jsx('ol',{children:order.history.map((event,i)=>s.jsxs('li',{className:'pv-dl-ref',children:[
          s.jsx('b',{dir:'auto',children:event.status}),s.jsxs('small',{dir:'auto',children:[event.location, event.location && event.date ? ' · ' : '',event.date]})]},i))}) :
        s.jsx('p',{className:'pv-dl-empty',children:order.historyIssue ? 'الحالة باينة، ولكن سجل المراحل ما تحمّلش. '+pvParcelError(order.historyIssue) : 'Digylog ما رجّعاتش مراحل لهاد الرقم.'})]})
    ]});
  return ox.createPortal(s.jsxs('dialog',{ref,className:'pv-dl-card pv-parcel-dialog',dir:'rtl','aria-labelledby':'pv-parcel-title',
    onCancel:e=>{e.preventDefault();close();}, children:[
      s.jsxs('header',{className:'pv-dl-head',children:[s.jsxs('div',{children:[s.jsx('div',{className:'pv-dl-kicker',children:'DIGYLOG · SUIVI'}),
        s.jsx('h2',{id:'pv-parcel-title',children:view.tracking})]}), s.jsx('button',{type:'button',className:'pv-dl-close',autoFocus:true,'aria-label':'Fermer le suivi',onClick:close,children:'×'})]}),
      s.jsxs('div',{className:'pv-dl-body',children:[body,s.jsxs('footer',{className:'pv-dl-foot',children:[
        s.jsx('span',{children:'قراءة فقط · حالة الطلبية فالـCRM ما كتبدّلش'}),
        s.jsx('button',{type:'button',className:'pv-dl-refresh',disabled:!!view.loading,onClick:reload,children:'تحديث التتبّع'})]})]})
    ]}),document.body);
}

function usePvParcelViewer() {
  const [view,setView]=ee.useState(null), active=ee.useRef(null);
  const cancel=()=>{ const previous=active.current; active.current=null; previous?.abort(); };
  ee.useEffect(()=>()=>cancel(),[]);
  const close=()=>{cancel();setView(null);};
  const open=async(orderId, tracking)=>{
    cancel(); const controller=new AbortController(); active.current=controller;
    const base={orderId,tracking}; setView({...base,loading:true});
    const timer=setTimeout(()=>controller.abort(),25000);
    try {
      const r=await fetch('api.php',{method:'POST',cache:'no-store',credentials:'same-origin',signal:controller.signal,
        headers:{'Content-Type':'application/json','X-Sync-Token':Rd},body:JSON.stringify({action:'digylog_order_status',orderId,tracking})});
      let j; try { j=await r.json(); } catch (e) { if(controller.signal.aborted)throw e; j=null; }
      if (active.current!==controller) return;
      const order=j?.order;
      if (r.ok && j?.ok===true && order?.tracking === tracking.toUpperCase() && typeof order.status==='string' && order.status && Array.isArray(order.history)) {
        setView({...base,order});
      } else {
        const reason=(j?.skipped || j?.err==='unknown-action') ? 'old-api' : j?.err || (r.status===403 ? 'token' : 'carrier-response');
        setView({...base,error:reason});
      }
    } catch {
      if (active.current===controller) setView({...base,error:controller.signal.aborted ? 'timeout':'network'});
    } finally { clearTimeout(timer); if(active.current===controller)active.current=null; }
  };
  return {open, dialog:view && s.jsx(PvParcelDialog,{view,close,reload:()=>open(view.orderId,view.tracking)})};
}
