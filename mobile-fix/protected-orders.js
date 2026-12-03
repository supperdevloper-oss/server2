// Last resort only: the device might contain unacknowledged work we cannot
// read or reconcile. Don't mount the writing providers, restore sessions,
// replay either queue, subscribe to push, or tick the carrier. The server
// remains accessible. Use the same live accounts, never the bundle's seeds.
function pvProtectedOrders(sync, problem) {
  const issues={
    'entry-unavailable':'مساحة الحفظ المستقلة ما متاحاش دابا. ما بدّلناهاش بمساحة خاوية.',
    'db-unavailable':'المتصفح ما عطاش الوصول للنسخة المحلية.', 'db-read':'قراية النسخة المحلية ما كملاتش.',
    'two-queues':'كاينين جوج نسخ مختلفين فيهم تعديلات معلّقة.', 'other-copies':'كاين اختلاف فالنسخ المحلية ما قدرناش نحسموه.',
    'incomplete-queue':'كاين تعديل معلّق ما قدرناش نحدّدو النسخة ديالو.', 'local-read':'ما قدرناش نستعملو تخزين هاد المتصفح.',
    'hold-failed':'ما تحفّظاتش نسخة الأمان المحلية. ما عوّضنا حتى نسخة.', 'hold-full':'كاينين نسخ محمية من قبل. ما كتبناش فوقهم.'
  };
  const code=Object.prototype.hasOwnProperty.call(issues,problem?.message)?problem.message:'local-read';
  window.__pvDeviceState='protected';window.__pvStorageOK=false;
  window.__pvForceRefresh=()=>location.reload();dispatchEvent(new Event('pv:device-status'));
  const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!==undefined)n.textContent=text;if(cls)n.className=cls;return n;};
  const btn=(label,action)=>{const b=el('button',label);b.type='button';b.onclick=action;return b;};
  const main=el('main');main.id='pv-protected-orders';main.dir='rtl';
  main.append(el('small','Paraveda CRM · 3.7.1'),el('h1','الطلبيات المحفوظة فالسيرفر'),
    el('p',issues[code]+' خَلّينا بيانات الجهاز كيف ما هي. هنا كتبان غير الطلبيات اللي تأكّدات فالسيرفر. ما تمسحش بيانات الموقع وما تعاودش تدخل طلبية معلّقة. إلا بقات الحماية، عطِي للمسؤول غير كود التشخيص اللي لتحت.'),
    el('small','تشخيص: '+code),btn('عاود فتح CRM العادي',()=>location.reload()));
  const panel=el('section');main.append(panel);document.getElementById('root').replaceChildren(main);
  const clean=x=>String(x??'').trim(), agentKey=x=>clean(x).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/\s+/g,' ');
  function login() {
    const form=el('form'), user=el('input'), pass=el('input'), submit=el('button','دخول للقراءة فقط'), msg=el('p');
    user.placeholder='اسم المستخدم';user.setAttribute('aria-label',user.placeholder);user.autocomplete='username';user.required=true;
    pass.type='password';pass.placeholder='كلمة المرور';pass.setAttribute('aria-label',pass.placeholder);pass.autocomplete='current-password';pass.required=true;
    msg.setAttribute('role','status');submit.type='submit';form.append(user,pass,submit,msg);panel.replaceChildren(form);
    form.onsubmit=async event=>{
      event.preventDefault();if(submit.disabled)return;submit.disabled=true;msg.textContent='كنقرا النسخة ديال السيرفر…';
      const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),45000);
      try {
        const res=await fetch('api.php?_='+Date.now(),{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Sync-Token':sync,Accept:'application/json'},signal:controller.signal});
        if(!res.ok)throw Error('server');const data=await res.json();
        const rows=k=>{const e=data?.[k];let a=e?.d;for(let i=0;i<5&&a&&!Array.isArray(a)&&typeof a==='object'&&typeof a.t==='number'&&'d' in a&&Object.keys(a).length<=2;i++)a=a.d;
          if(!Number.isFinite(e?.t)||e.t<0||!Array.isArray(a))throw Error('server');return a;};
        const all=rows('paraveda_orders_v5'),name=clean(user.value).toLowerCase();
        const matches=rows('paraveda_users_v1').filter(u=>u&&!u._del&&['admin','user'].includes(u.role)&&typeof u.username==='string'&&name!==''&&
          (u.username.toLowerCase()===name || (u.role==='admin'&&['admin','admin@paraveda.ma'].includes(name))) && u.password===pass.value && pass.value!=='');
        if(matches.length!==1){msg.textContent='اسم المستخدم أو كلمة المرور غير صحيحين.';return;}
        const me=matches[0];
        const mine=agentKey(me.agent), fields=['id','nom','agent','statut','livraison','tracking'];
        const permitted=all.filter(o=>o&&!o._del&&!o._d&&(me.role==='admin'||(mine&&agentKey(o.agent)===mine)))
          .map(o=>fields.map(k=>clean(o[k])));
        pass.value='';show(permitted);
      } catch {msg.textContent='ما وصلاتش نسخة صحيحة من السيرفر. تأكّد من الاتصال وعاود الدخول.';}
      finally {clearTimeout(timer);submit.disabled=false;}
    };
  }
  function show(rows) {
    const search=el('input'),count=el('p'),wrap=el('div',undefined,'pv-r-scroll'),table=el('table'),head=table.createTHead().insertRow(),body=table.createTBody();
    search.type='search';search.placeholder='بحث بالاسم أو Num أو Tracking';search.setAttribute('aria-label',search.placeholder);
    for(const s of ['Num','الزبون','الوكيلة','Statut','Suivie','Tracking'])head.append(el('th',s));
    let page=0;const prev=btn('السابق',()=>{page--;paint();}),next=btn('التالي',()=>{page++;paint();});
    function paint(){const q=clean(search.value).toLowerCase(),list=q?rows.filter(r=>r.some(v=>v.toLowerCase().includes(q))):rows;
      const pages=Math.max(1,Math.ceil(list.length/25));page=Math.max(0,Math.min(pages-1,page));body.replaceChildren();
      for(const row of list.slice(page*25,page*25+25)){const tr=body.insertRow();for(const v of row)tr.insertCell().textContent=v||'—';}
      count.textContent='طلبيات: '+list.length+' · '+(page+1)+' / '+pages;prev.disabled=page===0;next.disabled=page+1===pages;}
    search.oninput=()=>{page=0;paint();};wrap.append(table);panel.replaceChildren(btn('تسجيل الخروج',login),search,count,wrap,prev,next);paint();
  }
  login();
}
