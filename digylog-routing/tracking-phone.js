// Separate screen: no settings poll, routing activation, carrier lookup or
// automatic save. File/secret/plan live only while this page is open.
function pvOpenPhoneFill() {
  document.querySelector('h1').textContent='عمّر Tracking بالتليفون';document.title='Tracking بالتليفون · CRM';
  $('routeIntro').textContent='الفحص كيشمل كاع الطلبيات المنشورة فالـCRM حتى القديمة، ماشي غير اللي باينين فالشاشة. ما غادي تتصيفط حتى طلبية.';
  $('phoneLink').hidden=$('fillLink').hidden=$('load').hidden=true;$('phoneFill').hidden=false;
  const file=$('phoneFile'),owner=$('phoneOwner'),scan=$('phoneScan'),save=$('phoneApply'),msg=$('phoneMsg'),filter=$('phoneFilter');
  const fileErrors={
    'no-phone':'ما لقيناش عمود التليفون. اختار ملف Extraire الأصلي فيه Tél أو Téléphone، ماشي Tracking-CRM.csv.',
    'no-tracking':'ما لقيناش عمود Traking أو Tracking. اختار تصدير الطلبيات من Digylog.',
    'not-carrier':'هاد الملف تصدير ديال CRM. اختار الملف اللي هبط من Extraire فـDigylog.',
    headers:'العناوين ما كتبيّنش جدول واحد بعمود تليفون واحد وعمود Tracking واحد. استعمل التصدير الأصلي بلا تعديل.',
    rows:'تقسيم سطور CSV ماشي واحد. اختار الملف الأصلي كما هبط بلا نسخ أو لصق.',
    formula:'لقينا صيغة حسابية فالأعمدة المعنية. اختار ملف القيم الأصلي بلا تعديل.',
    'phone-format':'شكل خانة التليفون ما تقراش بأمان. اختار الملف الأصلي قبل أي تعديل فـExcel.',
    'numeric-code':'صيغة رقمية ما كتضمنش حروف وأصفار Tracking. اختار ملف Digylog الأصلي بلا إعادة حفظ.',
    merged:'فالملف خانات مدموجة فالأعمدة المعنية. ما وزّعناش الرقم على طلبيات أخرى.',
    sheets:'خاص ملف ديال جدول طلبيات واحد. ما جمعناش أوراق مختلفة.',store:'عمود المتجر فيه قيمة ما تقراتش. استعمل الملف الأصلي.',
    limit:'الحد 10 000 سطر فملف واحد. ما درناش مطابقة بلائحة ناقصة.',size:'الملف فارغ أو كبير بزاف (الحد 16 MiB).',
    width:'عرض الجدول كبير بزاف. اختار تصدير الطلبيات.',empty:'الملف فيه غير العناوين بلا طلبيات.',
    workbook:'ما تقراش الملف. اختار Excel أو CSV الأصلي، ماشي صورة ولا ملف محمي.',
    worker:'ما خدمش قارئ Excel. تأكّد أن digylog-phone-reader.js مرفوع حدا الصفحة وعاود الفحص.'
  };
  const labels={ready:'جاهزة',saved:'تحفّظات دابا',existing:'مسجّلة من قبل',absent:'التليفون ما كاينش فالملف',
    'bad-phone':'تليفون CRM ناقص أو ماشي رقم واحد واضح','crm-many':'أكثر من طلبية فـCRM بنفس التليفون',
    'file-many':'أكثر من Tracking لنفس التليفون (معروضين حتى لـ3)','file-incomplete':'سطر فـDigylog ناقص أو فيه أكثر من تليفون',
    'shared-code':'نفس Tracking منسوب لأكثر من تليفون أو لسطر ناقص','existing-different':'المسجّل مختلف؛ خلّيناه كيف ما هو','existing-many':'كاين Tracking مسجّل وأكثر من شحنة بنفس التليفون؛ ما بدّلناهش',
    conflict:'Tracking منسوب لطلبية أخرى أو الوصل مختلف','store-check':'المتجر مختلف','row-check':'سطر CRM غير واضح',
    'not-tracking':'القيمة ماشي كود تتبّع مستقل','source-check':'خاص التحقق من المصدر','in-flight':'كاينة محاولة إرسال جارية',
    'receipt-check':'وصل سابق ما تطابقش','legacy-conflict':'كاين كود مختلف فحقل قديم'};
  const isReview=k=>!['ready','saved','existing','absent'].includes(k);
  let plan=null,working=false,rev=0,page=0,cancelRead=null,demoSource=null;
  function controls(){file.disabled=working||!!demoSource;owner.readOnly=working||!!demoSource;scan.disabled=working;
    save.disabled=working||!plan?.counts.ready;$('phoneAccept').hidden=!plan?.counts.ready;}
  function invalidate(){rev++;plan=null;page=0;if(cancelRead)cancelRead();$('phoneResult').hidden=msg.hidden=true;$('phoneRows').replaceChildren();controls();}
  function draw(){
    const c=plan.counts,review=Object.entries(c).reduce((n,[k,v])=>n+(isReview(k)?v:0),0);
    $('phoneTotal').textContent='تفحصات '+plan.items.length+' طلبية منشورة فالـCRM.';
    $('phoneCounts').textContent=(c.saved?'تحفّظات دابا: '+c.saved+' · ':'')+'جاهزة: '+(c.ready||0)+' · مسجّلة: '+(c.existing||0)+' · بلا مطابقة: '+(c.absent||0)+' · للمراجعة: '+review;
    $('phoneStats').textContent='فالملف: '+plan.file.rows+' سطر، منهم '+plan.file.incomplete+' ناقص أو غير صالح. '+plan.file.outside+' تليفون عندو Tracking وما كاينش فالـCRM.';
    save.textContent='حفظ '+(c.ready||0)+' فعمود Tracking';$('phoneResult').hidden=false;controls();
    const items=plan.items.filter(r=>filter.value==='all'||(filter.value==='review'?isReview(r[2]):r[2]===filter.value));
    const last=Math.max(0,Math.ceil(items.length/25)-1);page=Math.max(0,Math.min(page,last));
    const body=$('phoneRows');body.replaceChildren();
    for(const [suffix,code,state] of items.slice(page*25,page*25+25)){
      const tr=body.insertRow();[suffix?'••• '+suffix:'—',code||'—',labels[state]||'للمراجعة'].forEach((text,i)=>{const td=tr.insertCell();td.textContent=text;if(i<2)td.dir='ltr';});
    }
    $('phonePage').textContent=items.length?(page+1)+' / '+(last+1):'ما كاين حتى سطر فهاد المجموعة';$('phonePrev').disabled=page===0;$('phoneNext').disabled=page===last;
  }
  function read(bytes){return new Promise((resolve,reject)=>{
    const w=new Worker('digylog-phone-reader.js?v=35');
    function finish(result,error){clearTimeout(timer);w.terminate();cancelRead=null;if(error)reject(new Error(error));else resolve(result);}
    const timer=setTimeout(()=>finish(null,'القراءة طولات. ما استعملناش ملف ناقص.'),45000);
    cancelRead=()=>finish(null,'توقف الفحص.');w.onerror=e=>{e.preventDefault();finish(null,fileErrors.worker);};
    w.onmessage=({data:j})=>j.ok&&j.phoneVersion===1&&Array.isArray(j.phones)?finish(j.phones):finish(null,fileErrors[j.why]||fileErrors.workbook);
    w.postMessage(bytes,[bytes]);
  });}
  async function preview(){
    if(working)return;invalidate();const version=rev,f=file.files[0];
    if(!owner.value.trim()){say(msg,'دخل كود المالك هنا فموقعك.',false);owner.focus();return;}
    if(!f&&!demoSource){say(msg,'اختار ملف الطلبيات الأصلي من Digylog.',false);file.focus();return;}
    if(f&&(!f.size||f.size>16*1048576)){say(msg,fileErrors.size,false);return;}
    working=true;controls();say(msg,'كنقرا الملف وكنقارن التليفونات بلا حفظ…',true);
    try{
      let phones=demoSource;if(!phones){const bytes=await f.arrayBuffer();if(rev!==version)return;phones=await read(bytes);}
      if(rev!==version)return;const j=await call('phone-preview',{phones,ownerCode:owner.value.trim()});if(rev!==version)return;
      if(j.phoneVersion!==1||!j.counts||!j.file||!Array.isArray(j.items)||typeof j.proof!=='string')throw new Error('خاص api.php ديال تحديث Tracking بالتليفون فنفس المجلد.');
      plan={...j,phones};filter.value=j.counts.ready?'ready':'review';draw();
      say(msg,j.counts.ready?'الفحص سالا. ما تحفّظ والو حتى تضغط على زر الحفظ.':'ما لقيناش Tracking جديد بمطابقة وحيدة. شوف النتائج لتحت؛ ما تبدّل والو.',true);
    }catch(e){if(rev===version){invalidate();say(msg,e.message||fileErrors.worker,false);}}
    finally{working=false;controls();}
  }
  scan.onclick=preview;owner.oninput=invalidate;file.onchange=()=>{invalidate();if(file.files[0]&&owner.value.trim())preview();};
  save.onclick=async()=>{
    if(save.disabled||!plan)return;const {phones,until,proof,counts}=plan,version=rev;working=true;controls();say(msg,'كنراجع المطابقات مرة أخيرة وكنحفظ…',true);
    try{
      const j=await call('phone-apply',{phones,until,proof,confirmed:true,ownerCode:owner.value.trim()});if(version!==rev)return;
      if(j.written!==counts.ready)throw new Error('عدد المطابقات المحفوظة ما تأكّدش.');
      for(const r of plan.items)if(r[2]==='ready')r[2]='saved';counts.saved=j.written;counts.ready=0;
      delete plan.phones;delete plan.proof;file.value='';if(!demoSource)owner.value='';filter.value='saved';page=0;draw();
      say(msg,'تحفّظ '+j.written+' فعمود Tracking. رجع للـCRM → ADMIN → COMONDES باش تشوف الأرقام من بعد المزامنة.',true);
    }catch(e){if(rev===version){invalidate();say(msg,(e.message||'الحفظ ما تأكدش.')+' عاود «فحص بلا حفظ» قبل أي محاولة.',false);}}
    finally{working=false;controls();}
  };
  filter.onchange=()=>{page=0;draw();};$('phonePrev').onclick=()=>{page--;draw();};$('phoneNext').onclick=()=>{page++;draw();};
  window.addEventListener('pagehide',()=>{invalidate();file.value='';if(!demoSource)owner.value='';});
  /* @phone-demo */
  controls();
}
