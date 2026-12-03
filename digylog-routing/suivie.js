// The regular CRM, Tracking pages and sender have no new timer. The owner can
// watch the FIRST sweep here; the CLI schedule needs no browser or session.
function pvOpenSuivie(){
  document.title='مزامنة Suivie · CRM';document.querySelector('h1').textContent='مزامنة Suivie: Livrée وRetour';
  $('routeIntro').textContent='كنقراو آخر حالة من Digylog بنفس Tracking، لجميع طلبيات الـCRM المنشورة حتى القديمة. غير Livrée أو Retour كيتكتبو فـSuivie. لا إرسال لا تبديل فـTracking أو Statut.';
  for(const id of ['svLink','phoneLink','fillLink','load'])$(id).hidden=true;$('svScreen').hidden=false;
  const owner=$('svOwner'),key=$('svKey'),msg=$('svMsg'),tracking=$('svTracking'),proof=$('svOneResult');let state=null,working=false,timer=0,gone=false;
  const hints={'suivie-busy':'دفعة أخرى كتتفحص دابا؛ تسنّى شوية.', 'suivie-scope':'خاص الموافقة على مزامنة جميع Tracking ديال هاد الحساب.',
    'crm-busy':'الـCRM كيسجّل تعديل آخر. هاد الدفعة غادي تعاود تتفحص.', 'suivie-input':'الطلب ما تقبلش. تأكّد أن api.php وهاد الصفحة من نفس التحديث.', 'suivie-save':'الكتابة فالـCRM ما تأكداتش؛ الدفعة غادي تتفحص من جديد.',
    'carrier-auth':'Digylog رفض المفتاح. استعمل Jeton ديال نفس الحساب عندو صلاحية قراءة تاريخ وحالة الشحنات.',
    'carrier-response':'جواب Digylog ما كانش لائحة حالات معروفة. ما اعتمدناش هاد الدفعة.', 'key-changed':'الـJeton ديال الهوست تبدّل. راجع الحساب وعاود فعّل Suivie.',
    'carrier-unavailable':'ما وصلناش لـDigylog. ما تبدلات حتى حالة بهاد الجواب.', 'carrier-not-found':'Digylog ما لقا تاريخ الشحنة أو مسار القراءة.',
    'readback-mismatch':'تأكيد الحفظ فشل: السيرفر ما رجّعش نفس السطر بالحالة المنتظرة.', 'one-tracking':'دخل Tracking كامل وصالح ديال طرد واحد.',
    'batch-large':'جواب Digylog كبير بزاف.', 'no-digylog-token':'خاص Jeton API ديال نفس حساب Digylog بصلاحية القراءة.'};
  const hint=k=>hints[k]||errors[k]||'العملية ما تأكداتش. راجع الاتصال وعاود تحديث النتيجة.';
  const date=t=>new Date(t*1000).toLocaleString('fr-MA');
  function controls(){for(const id of ['svEnable','svPause','svRefresh','svOne'])$(id).disabled=working;tracking.readOnly=working||tracking.dataset.demo==='1';owner.readOnly=working||owner.dataset.demo==='1';key.disabled=working||key.dataset.demo==='1';}
  function render(j){
    state=j;$('svForm').hidden=$('svProof').hidden=false;
    $('svBuild').textContent='نسخة API اللي جاوبات: '+j.readerVersion+' · نسخة آخر اتصال Cron: '+(j.cronReader||'ما تأكداتش بهاد النسخة')+'.';const a=j.coverage,c=j.counts;
    say($('svState'),!j.enabled?'مزامنة Suivie موقوفة.':j.issue?(j.held?'خاص التدخل: ':'توقف مؤقت: ')+hint(j.issue)+(j.held?'':' غادي نعاودو أوتوماتيكياً.'):'مزامنة Suivie مفعّلة. الفحص كيدوز بالدفعات.',!j.enabled||!j.issue);
    const pace=j.pace;
    $('svPace').textContent='الهدف: '+pace.target+' طلبية فالدقيقة. '+(pace.minute?'فدقيقة '+date(pace.minute)+' تفحص '+pace.checked+'، وتبدّل Suivie ديال '+pace.written+'.':'ما تسجّلات حتى دفعة بهاد التحديث دابا.')+(j.cronRecent?' Cron هو اللي كيفحص؛ هاد الصفحة غير كتعرض النتيجة.':'');
    const day=j.cronToday;
    $('svDaily').textContent='Cron اليوم ('+day.day+' · توقيت المغرب): '+day.checked+' فحوصات آلية · تبدّل لـLivrée: '+day.delivered+' · تبدّل لـRetour: '+day.returned+'. '+(day.lastWriteAt?'آخر حفظ آلي مؤكد: '+new Date(day.lastWriteAt*1000).toLocaleTimeString('fr-MA',{timeZone:'Africa/Casablanca'})+'. ':'')+'من بعد هاد التحديث؛ الفحص الفردي والتعديل باليد ما داخلينش هنا.';
    $('svCoverage').textContent='فالـCRM: '+a.published+' طلبية منشورة · '+a.eligible+' عندها Tracking قابل للفحص · '+a.without+' بلا Tracking · '+a.review+' للمراجعة (Tracking أو سطر غير واضح).';
    $('svProgress').textContent='فهاد الدورة: تفحص '+c.checked+' · تبدّل لـLivrée: '+c.delivered+' · تبدّل لـRetour: '+c.returned+' · مسجّل صحيح: '+c.same+' · حالة أخرى: '+c.other+' · بلا تأكيد: '+c.unverified+' · تبدّل السطر أثناء الفحص: '+c.changedRow+'.';
    $('svWhen').textContent=(j.lastAt?'آخر دفعة: '+date(j.lastAt)+'. ':'')+(j.completed?'آخر دورة كاملة: '+date(j.completed)+'.':'ما سالات حتى دورة كاملة من بعد هاد التفعيل.');
    $('svSchedule').hidden=!j.enabled;$('svPause').hidden=!j.enabled;$('svKeyBox').hidden=$('svEnable').hidden=j.enabled&&!j.held;
    $('svKeyHint').textContent=j.hasToken?'كاين مفتاح فالهوست. خلّي الخانة خاوية إلا بغيتي تستعملو.':'فـDigylog → Configuration de l’API → Copier le jeton للتطبيق ديال نفس الحساب، ولصقو هنا فقط. ما تحتاجش Webhook.';
    $('svCommand').value=j.command;$('svCron').textContent=j.cronAt?'آخر اتصال من Cron ديال الاستضافة: '+date(j.cronAt)+(j.cronRecent?'.':' · الاتصال قديم. راجع واش المهمة باقية مفعّلة فالاستضافة.'):'ما شفنا حتى اتصال من Cron دابا. بلا Cron، الفحص كيستمر غير وهاد الصفحة محلولة.';
  }
  const why={
    'saved':'تحفّظ Suivie وتأكدات القيمة بقراءة جديدة من السيرفر.', 'already':'Suivie مسجّل صحيح فنفس السطر فالهوست. ما كانت حتى كتابة جديدة.',
    'nonterminal':'آخر حالة مقبولة عند Digylog ماشي Livrée ولا Retour. ما تبدّل والو.', 'unverified':'ما تأكّداتش حالة نهائية لهاد الطرد. ما تبدّل والو.',
    'not-in-crm':'هاد Tracking ما كاينش فالنسخة المقروءة من السيرفر.', 'not-published':'هاد Tracking مربوط غير بسطر مسودة أو ممسوح.',
    'alternate-only':'الرقم موجود فخانة أخرى ماشي فعمود Tracking ديال السطر.', 'row-id':'معرّف السطر فالـCRM ناقص أو مكرّر.',
    'tracking-duplicate':'هاد Tracking مربوط بأكثر من سطر أو محجوز حتى فمسودة أو سطر ممسوح.', 'tracking-conflict':'نفس السطر فيه جوج أرقام تتبّع مختلفين.',
    'not-parcel-code':'القيمة هي Num أو التليفون ديال الطلبية، ماشي Tracking صالح للفحص.', 'invalid-row':'شكل الخانات فالسطر ما كيقبلش تحديث آمن.',
    'row-changed':'تبدّل السطر أو Tracking أثناء الفحص. ما تأكّد حتى إصلاح لهاد السطر.', 'disabled':'المزامنة موقوفة. ما درنا حتى اتصال بالناقل.',
    'one-cooldown':'تستعمل الفحص الفردي هاد الدقيقة.', 'tick-end':'سالَى الوقت المسموح للقراءة قبل اكتمال الدليل.', 'incomplete':'ما كملش الفحص.',
    'history':'اعتمدنا آخر انتقال فالسجل المرتبط بهاد Tracking.', 'card':'اعتمدنا الحالة الحالية فبطاقة رجّعات نفس Tracking.',
    'star-agreement':'آخر انتقال مؤرّخ Livrée * والبطاقة ديال نفس الطلب متافقين. الوقت المعتمد هو وقت الانتقال ماشي وقت البطاقة.',
    'history-nonterminal':'السجل ما سالاش بحالة نهائية مؤكدة أحدث.', 'watermark-newer':'الوقت المسجّل من قبل أحدث من الدليل الحالي.',
    'watermark-tie':'آخر انتقال والسجل المحفوظ عندهم نفس الوقت ولكن الحالة مختلفة، بلا تأكيد كافي.', 'watermark-conflict':'البطاقة ما كتثبتش تغيير أحدث من الحالة المحفوظة.',
    'history-missing':'ما رجعش تاريخ مربوط بهاد الرقم.', 'history-empty':'ما فيه حتى انتقال حالة.', 'history-shape':'بنية السجل ما واضحةش.',
    'history-type':'نوع الحدث ما معروفش.', 'history-date':'كاين انتقال بلا تاريخ صالح.', 'history-tie':'جوج انتقالات أو كثر بلا ترتيب مؤكّد.',
    'history-duplicate':'جاو جوج تواريخ بمفاتيح كتشير لنفس الرقم.', 'history-status':'اسم أو رقم الحالة ناقص، ما معروفش أو متعارض.',
    'wrong-parcel':'الجواب فيه Tracking مختلف.', 'card-missing':'البطاقة ما توفّراتش لهاد الرقم.', 'card-denied':'Digylog ما سمحاتش بقراءة البطاقة.',
    'card-no-echo':'البطاقة ما رجعاتش رقم Tracking.', 'card-clock':'تاريخ البطاقة ما كيثبتش حالة أحدث من السجل.', 'card-date':'تاريخ البطاقة ما صالحش.',
    'card-shape':'بنية البطاقة ما واضحةش.', 'card-no-status':'البطاقة ما فيها حتى خانة ديال الحالة.', 'card-status':'حقول الحالة فالـبطاقة ناقصة، مجهولة أو متعارضة.'};
  const stateLabel=v=>v==='other'?'حالة أخرى':v==='?'?'بلا تأكيد':v||'خاوي';
  const point=p=>stateLabel(p.state)+(p.at?' · '+new Date(p.at*1000).toISOString().replace('.000Z','Z'):' · بلا وقت مؤكد');
  function showOne(tr,d){
    const explanation=k=>why[k]||hints[k]||errors[k]||k;
    const lines=[tr+' · '+explanation(d.outcome)+(d.retry?' عاود من بعد '+d.retry+' ثانية.':'')];
    if(d.before!=null)lines.push('Suivie قبل الفحص: '+stateLabel(d.before)+(d.after!=null?' · من بعد القراءة: '+stateLabel(d.after):''));
    if(d.history)lines.push('آخر حالة فالسجل: '+point(d.history)+(d.historyReason!=='ok'?' · '+explanation(d.historyReason):''));
    if(d.card)lines.push('بطاقة Digylog: '+point(d.card)+(d.cardReason!=='ok'?' · '+explanation(d.cardReason):''));
    if(d.previous)lines.push('آخر دليل محفوظ قبل الفحص: '+point(d.previous));
    if(d.decision)lines.push('القرار: '+explanation(d.decision));
    if(d.viewerKey==='different')lines.push('مفتاح العامل مختلف على مفتاح نافذة Tracking الزرقاء. تأكّد محلياً بجوج ديال نفس حساب البائع. ما تصيفط حتى مفتاح.');
    if(d.viewerKey==='not-set')lines.push('النافذة الزرقاء ما عندهاش مفتاح فالهوست.');
    lines.push('رمز النتيجة: '+[d.outcome,d.decision].filter(Boolean).join(' / '));
    say(proof,lines.join('\n'),d.outcome==='saved'||d.outcome==='already');
  }
  async function run(op){
    if(working||gone)return;clearTimeout(timer);
    if((op==='step'||op==='watch') && document.hidden){schedule(10);return;}
    const isOne=op==='one',tr=tracking.value.trim().toUpperCase(),notice=isOne?proof:msg;
    if(isOne&&!/^[A-Z0-9_-]{3,80}$/.test(tr)){say(proof,hint('one-tracking'),false);tracking.focus();schedule();return;}
    if(['enable','pause','one'].includes(op)&&!owner.value.trim()){say(notice,'دخل كود المالك فهاد الموقع فقط.',false);owner.focus();schedule();return;}
    working=true;controls();if(op!=='step')msg.hidden=true;
    if(isOne){proof.hidden=false;proof.className='msg';proof.textContent='كنفحص '+tr+' فنفس السطر…';}
    try{
      const body={action:'digylog_suivie',op:op==='watch'?'view':op,adminId};
      if(isOne)body.tracking=tr;
      if(isOne||op==='enable'||op==='pause')Object.assign(body,{ownerCode:owner.value.trim(),revision:state.revision});
      if(op==='enable')Object.assign(body,{scope:'all-tracked-final-v1',apiToken:key.value.trim()});
      const r=await fetch('api.php?suivie=1',{method:'POST',cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json','X-Sync-Token':SYNC},body:JSON.stringify(body)});
      const j=await r.json();if(gone)return;if(j.skipped||j.ok&&(j.suivieVersion!==1||!j.readerVersion||!j.cronToday?.day||!j.pace?.target))throw new Error('هاد الصفحة v3.6.4 ولكن API اللي جاوب ما فيهش تحديث الفحص الآلي. تأكّد أن api.php ديال نفس التحديث فنفس المجلد؛ ما تعاودش التفعيل.');
      if(!r.ok||j.ok!==true)throw new Error(hint(j.err));render(j);
      if(isOne){if(!j.one?.outcome)throw new Error(hint('suivie-input'));showOne(tr,j.one);if(owner.dataset.demo!=='1')owner.value='';}
      else if(op==='enable'||op==='pause'){if(owner.dataset.demo!=='1')owner.value='';key.value='';say(msg,op==='enable'?'تأكّد الاتصال وتفعّلات مزامنة Suivie.':'توقف تحديث Suivie. ما تبدّلاتش إعدادات الإرسال.',true);}
      else if(op==='step')msg.hidden=true;
      schedule();
    }catch(e){if(!gone){say(notice,e.message||hint('connection'),false);if(!state){$('svState').textContent='تعذّر تحميل الحالة. حدّث الصفحة.';}schedule(15);}}
    finally{working=false;controls();}
  }
  function schedule(wait){clearTimeout(timer);if(!gone&&state?.enabled&&!state.held)timer=setTimeout(()=>run(state.cronRecent?'watch':'step'),1000*(wait??(state.cronRecent?15:Math.max(state.lastAt?4:1,Math.min(60,state.retry)))));}
  $('svCopy').onclick=async()=>{try{await navigator.clipboard.writeText($('svCommand').value);say(msg,'تنسخ أمر Cron.',true);}catch{$('svCommand').select();say(msg,'الأمر تحدّد. دير Copier.',true);}};
  $('svOne').onclick=()=>run('one');tracking.oninput=()=>{proof.hidden=true;};
  $('svEnable').onclick=()=>run('enable');$('svPause').onclick=()=>run('pause');$('svRefresh').onclick=()=>run('view');
  window.addEventListener('pagehide',()=>{gone=true;clearTimeout(timer);proof.hidden=true;if(tracking.dataset.demo!=='1')tracking.value='';if(owner.dataset.demo!=='1')owner.value='';key.value='';});
  window.addEventListener('pageshow',e=>{if(e.persisted){gone=false;run('view');}});
  /* @suivie-demo */
  run('view');
}
