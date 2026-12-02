// The regular CRM, Tracking pages and sender have no new timer. The owner can
// watch the FIRST sweep here; the CLI schedule needs no browser or session.
function pvOpenSuivie(){
  document.title='مزامنة Suivie · CRM';document.querySelector('h1').textContent='مزامنة Suivie: Livrée وRetour';
  $('routeIntro').textContent='كنقراو آخر حالة من Digylog بنفس Tracking، لجميع طلبيات الـCRM المنشورة حتى القديمة. غير Livrée أو Retour كيتكتبو فـSuivie. لا إرسال لا تبديل فـTracking أو Statut.';
  for(const id of ['svLink','phoneLink','fillLink','load'])$(id).hidden=true;$('svScreen').hidden=false;
  const owner=$('svOwner'),key=$('svKey'),msg=$('svMsg');let state=null,working=false,timer=0,gone=false;
  const hints={'suivie-busy':'دفعة أخرى كتتفحص دابا؛ تسنّى شوية.', 'suivie-scope':'خاص الموافقة على مزامنة جميع Tracking ديال هاد الحساب.',
    'crm-busy':'الـCRM كيسجّل تعديل آخر. هاد الدفعة غادي تعاود تتفحص.', 'suivie-input':'الطلب ما تقبلش. تأكّد أن api.php وهاد الصفحة من نفس التحديث.', 'suivie-save':'الكتابة فالـCRM ما تأكداتش؛ الدفعة غادي تتفحص من جديد.',
    'carrier-auth':'Digylog رفض المفتاح. استعمل Jeton ديال نفس الحساب عندو صلاحية قراءة تاريخ وحالة الشحنات.',
    'carrier-response':'جواب Digylog ما كانش لائحة حالات معروفة. ما اعتمدناش هاد الدفعة.', 'key-changed':'الـJeton ديال الهوست تبدّل. راجع الحساب وعاود فعّل Suivie.',
    'carrier-unavailable':'ما وصلناش لـDigylog. ما تبدلات حتى حالة بهاد الجواب.', 'carrier-not-found':'Digylog ما لقا تاريخ الشحنة أو مسار القراءة.',
    'batch-large':'جواب Digylog كبير بزاف.', 'no-digylog-token':'خاص Jeton API ديال نفس حساب Digylog بصلاحية القراءة.'};
  const hint=k=>hints[k]||errors[k]||'العملية ما تأكداتش. راجع الاتصال وعاود تحديث النتيجة.';
  const date=t=>new Date(t*1000).toLocaleString('fr-MA');
  function controls(){for(const id of ['svEnable','svPause','svRefresh'])$(id).disabled=working;owner.readOnly=working||owner.dataset.demo==='1';key.disabled=working||key.dataset.demo==='1';}
  function render(j){
    state=j;$('svForm').hidden=false;const a=j.coverage,c=j.counts;
    say($('svState'),!j.enabled?'مزامنة Suivie موقوفة.':j.issue?(j.held?'خاص التدخل: ':'توقف مؤقت: ')+hint(j.issue)+(j.held?'':' غادي نعاودو أوتوماتيكياً.'):'مزامنة Suivie مفعّلة. الفحص كيدوز بالدفعات.',!j.enabled||!j.issue);
    const pace=j.pace;
    $('svPace').textContent='الهدف: '+pace.target+' طلبية فالدقيقة. '+(pace.minute?'فدقيقة '+date(pace.minute)+' تفحص '+pace.checked+'، وتبدّل Suivie ديال '+pace.written+'.':'ما تسجّلات حتى دفعة بهاد التحديث دابا.')+(j.cronRecent?' Cron هو اللي كيفحص؛ هاد الصفحة غير كتعرض النتيجة.':'');
    $('svCoverage').textContent='فالـCRM: '+a.published+' طلبية منشورة · '+a.eligible+' عندها Tracking قابل للفحص · '+a.without+' بلا Tracking · '+a.review+' للمراجعة (Tracking أو سطر غير واضح).';
    $('svProgress').textContent='فهاد الدورة: تفحص '+c.checked+' · تبدّل لـLivrée: '+c.delivered+' · تبدّل لـRetour: '+c.returned+' · مسجّل صحيح: '+c.same+' · حالة أخرى: '+c.other+' · بلا تأكيد: '+c.unverified+' · تبدّل السطر أثناء الفحص: '+c.changedRow+'.';
    $('svWhen').textContent=(j.lastAt?'آخر دفعة: '+date(j.lastAt)+'. ':'')+(j.completed?'آخر دورة كاملة: '+date(j.completed)+'.':'ما سالات حتى دورة كاملة من بعد هاد التفعيل.');
    $('svSchedule').hidden=!j.enabled;$('svPause').hidden=!j.enabled;$('svKeyBox').hidden=$('svEnable').hidden=j.enabled&&!j.held;
    $('svKeyHint').textContent=j.hasToken?'كاين مفتاح فالهوست. خلّي الخانة خاوية إلا بغيتي تستعملو.':'فـDigylog → Configuration de l’API → Copier le jeton للتطبيق ديال نفس الحساب، ولصقو هنا فقط. ما تحتاجش Webhook.';
    $('svCommand').value=j.command;$('svCron').textContent=j.cronAt?'آخر اتصال من Cron ديال الاستضافة: '+date(j.cronAt)+(j.cronRecent?'.':' · الاتصال قديم. راجع واش المهمة باقية مفعّلة فالاستضافة.'):'ما شفنا حتى اتصال من Cron دابا. بلا Cron، الفحص كيستمر غير وهاد الصفحة محلولة.';
  }
  async function run(op){
    if(working||gone)return;clearTimeout(timer);
    if((op==='step'||op==='watch') && document.hidden){schedule(10);return;}
    if(['enable','pause'].includes(op)&&!owner.value.trim()){say(msg,'دخل كود المالك فهاد الموقع فقط.',false);owner.focus();schedule();return;}
    working=true;controls();if(op!=='step')msg.hidden=true;
    try{
      const body={action:'digylog_suivie',op:op==='watch'?'view':op,adminId};
      if(op==='enable'||op==='pause')Object.assign(body,{ownerCode:owner.value.trim(),revision:state.revision});
      if(op==='enable')Object.assign(body,{scope:'all-tracked-final-v1',apiToken:key.value.trim()});
      const r=await fetch('api.php?suivie=1',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Sync-Token':SYNC},body:JSON.stringify(body)});
      const j=await r.json();if(gone)return;if(j.skipped||j.ok&&(j.suivieVersion!==1||!j.pace?.target))throw new Error('رفع api.php ديال v3.6.1 فنفس مجلد هاد الصفحة، بلا إعادة التفعيل.');
      if(!r.ok||j.ok!==true)throw new Error(hint(j.err));render(j);
      if(op==='enable'||op==='pause'){if(owner.dataset.demo!=='1')owner.value='';key.value='';say(msg,op==='enable'?'تأكّد الاتصال وتفعّلات مزامنة Suivie.':'توقف تحديث Suivie. ما تبدّلاتش إعدادات الإرسال.',true);}
      else if(op==='step')msg.hidden=true;
      schedule();
    }catch(e){if(!gone){say(msg,e.message||hint('connection'),false);if(!state){$('svState').textContent='تعذّر تحميل الحالة. حدّث الصفحة.';}schedule(15);}}
    finally{working=false;controls();}
  }
  function schedule(wait){clearTimeout(timer);if(!gone&&state?.enabled&&!state.held)timer=setTimeout(()=>run(state.cronRecent?'watch':'step'),1000*(wait??(state.cronRecent?15:Math.max(state.lastAt?4:1,Math.min(60,state.retry)))));}
  $('svCopy').onclick=async()=>{try{await navigator.clipboard.writeText($('svCommand').value);say(msg,'تنسخ أمر Cron.',true);}catch{$('svCommand').select();say(msg,'الأمر تحدّد. دير Copier.',true);}};
  $('svEnable').onclick=()=>run('enable');$('svPause').onclick=()=>run('pause');$('svRefresh').onclick=()=>run('view');
  window.addEventListener('pagehide',()=>{gone=true;clearTimeout(timer);if(owner.dataset.demo!=='1')owner.value='';key.value='';});
  window.addEventListener('pageshow',e=>{if(e.persisted){gone=false;run('view');}});
  /* @suivie-demo */
  run('view');
}
