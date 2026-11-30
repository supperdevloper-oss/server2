// Separate from the settings pump. No call on load, retry, carrier traffic,
// dispatch or status transition. Only a deliberate save button can write.
function pvOpenTrackingFill() {
  document.querySelector('h1').textContent='استرجاع Tracking للطلبيات القديمة';
  document.title='استرجاع Tracking · CRM';
  $('routeIntro').textContent='كل رقم كيمشي للطلبية ديالو. ما كيتبدّل حتى Tracking مسجّل وما كتعاود تتصيفط حتى طلبية.';
  $('fillLink').hidden=true; $('load').hidden=true; $('trackingFill').hidden=false;
  const file=$('fillFile'), text=$('fillText'), owner=$('fillOwner'), quick=$('fillQuick'), scan=$('fillScan'), save=$('fillApply'),
    reset=$('fillReset'), filter=$('fillFilter'), msg=$('fillMsg'), maxBytes=8*1024*1024;
  let plan=null,page=0,working=false,serial=0;
  const supplied=()=>!!file.files[0]||!!text.value.trim();
  const labels={ready:'جاهزة',saved:'تحفّظات',already:'مسجّلة من قبل',missing:'بلا مصدر مطابق',unknown:'Num ما كاينش فالـCRM',excluded:'مسودة أو محذوفة',invalid:'Num أو Tracking غير صالح',conflict:'تعارض فالـNum أو Tracking','existing-conflict':'الرقم المسجّل مختلف أو مستعمل','invalid-crm-num':'السطر فالـCRM بلا Num صالح','duplicate-num':'Num مكرر فالـCRM','reference-as-code':'Num مكرر فبلاصة Tracking','not-tracking':'تعاود ID أو التليفون فبلاصة Tracking','source-check':'خاص مراجعة المصدر','store-check':'المتجر ما تطابقش','receipt-check':'الوصل ما تطابقش','legacy-conflict':'كاين رقم آخر فالمعطيات القديمة','csv-check':'تصدير الـCRM ما طابقش نفس الطلبية','csv-cleared':'خانة Tracking تخوات من بعد هاد التصدير'};
  const manual=k=>!['ready','saved','already','missing'].includes(k);
  function controls(){
    quick.hidden=supplied();reset.hidden=!supplied();
    quick.disabled=scan.disabled=reset.disabled=working;file.disabled=working||file.dataset.demo==='1';
    text.readOnly=working||text.dataset.demo==='1';owner.readOnly=working||owner.dataset.demo==='1';
    save.disabled=working||!plan?.counts.ready;$('fillAccept').hidden=!plan?.counts.ready;
  }
  function invalidate(){serial++;plan=null;page=0;filter.value='all';$('fillResult').hidden=true;$('fillRows').replaceChildren();msg.hidden=true;controls();}
  function draw(){
    const c=plan.counts, review=Object.entries(c).reduce((n,[k,v])=>n+(manual(k)?v:0),0);
    $('fillCounts').textContent=(c.saved?'تحفّظات دابا: '+c.saved+' · ':'')+'جاهزة: '+(c.ready||0)+' · مسجّلة: '+(c.already||0)+' · بلا مصدر: '+(c.missing||0)+' · للمراجعة: '+review;
    $('fillMissing').hidden=!c.missing;$('fillResult').hidden=false;controls();
    const items=plan.items.filter(r=>filter.value==='all'||(filter.value==='review'?manual(r[2]):r[2]===filter.value));
    const last=Math.max(0,Math.ceil(items.length/25)-1);page=Math.max(0,Math.min(page,last));
    const body=$('fillRows');body.replaceChildren();
    for(const [n,t,state,src] of items.slice(page*25,page*25+25)){
      const tr=body.insertRow(),origin=state==='invalid'?'سطر اللائحة '+src:[(src&1)&&'وصل CRM',(src&2)&&'لائحة Digylog',(src&4)&&'تصدير CRM'].filter(Boolean).join(' + ')||'—';
      [n||'—',t||'—',origin,labels[state]||'خاص المراجعة'].forEach((v,i)=>{const td=tr.insertCell();td.textContent=v;if(i<2)td.dir='ltr';});
    }
    $('fillPage').textContent=(page+1)+' / '+(last+1);$('fillPrev').disabled=page===0;$('fillNext').disabled=page===last;
  }
  async function source(){
    const f=file.files[0];if(!f&&!text.value.trim())return {kind:'receipts',pairs:[]};
    if(f&&text.value.trim())throw new Error('اختار إما الملف وإما اللصق، ماشي بجوج.');
    if((f?f.size:new Blob([text.value]).size)>maxBytes)throw new Error('الحد 8 MiB للائحة. ما تحفّظ والو.');
    if(!f)return pvFillReadTable(text.value);
    if(!/\.(csv|tsv|txt)$/i.test(f.name))throw new Error('اختار CSV أو TSV، أو لصق الجدول بالعناوين.');
    const bytes=new Uint8Array(await f.arrayBuffer());
    const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
    let content;try{content=new TextDecoder(encoding,{fatal:true}).decode(bytes);}catch{
      if(encoding!=='utf-8')throw new Error('الملف ما تقراش كنص. استعمل CSV الأصلي.');
      content=new TextDecoder('windows-1252').decode(bytes); // French spreadsheet exports
    }
    if(content.includes('\0'))throw new Error('الملف ما تقراش كنص. اختار CSV الأصلي أو لصق الجدول بالعناوين.');
    return pvFillReadTable(content);
  }
  const nextStep=c=>c.missing?' باقي '+c.missing+' بلا مصدر. خاصهم لائحة نفس حساب Digylog فيها Num وTracking.':'';
  async function write(current,rev){
    if(!current?.counts.ready||serial!==rev)return;
    say(msg,'كنحفظ غير الأرقام المطابقة…',true);
    const {pairs,proof,until}=current;
    const j=await call('tracking-apply',{pairs,proof,until,confirmed:true,ownerCode:owner.value.trim()});
    if(serial!==rev)return;
    if(j.written!==current.counts.ready)throw new Error('عدد الأرقام اللي تحفّظات ما تأكدش. دير فحص بلا حفظ.');
    // Keep the missing references available after saving; consume the proof.
    current.items=current.items.map(r=>r[2]==='ready'?[r[0],r[1],'saved',r[3]]:r);
    current.counts.saved=j.written;current.counts.ready=0;delete current.proof;delete current.pairs;
    if(!owner.dataset.demo)owner.value='';file.value='';text.value='';draw();
    say(msg,'تحفّظ Tracking فـ '+j.written+' طلبية. الأرقام غادي تبان فالـCRM مع المزامنة.'+nextStep(current.counts),true);
  }
  async function run(localWrite){
    if(working || (localWrite&&supplied()))return;
    invalidate();if(!owner.value.trim()){say(msg,'دخل كود المالك فهاد الموقع.',false);owner.focus();return;}
    const rev=serial;working=true;controls();say(msg,'كنفحص الأرقام بلا إرسال…',true);
    try{
      const input=await source();if(serial!==rev)return;
      const j=await call('tracking-preview',{pairs:input.pairs,ownerCode:owner.value.trim()});if(serial!==rev)return;
      if(!Array.isArray(j.items)||!j.counts||typeof j.proof!=='string')throw new Error('خاص api.php ديال استرجاع Tracking فنفس المجلد.');
      if(input.kind==='crm'&&input.pairs.length&&j.fillVersion!==2)throw new Error('رفع api.php ديال v3.4.1 حدا هاد الصفحة. ما تحفّظ والو.');
      plan={...j,pairs:input.pairs};draw();
      if(localWrite&&input.kind==='receipts'&&j.counts.ready){await write(plan,rev);return;}
      const hint=input.kind==='crm'?(input.pairs.length?'تعرّفنا على تصدير الـCRM. '+input.blanks+' سطر فالملف بلا Tracking. ':'هاد CSV ديال الـCRM ما فيه حتى Tracking مسجّل؛ تفحصات الوصولات بلا الملف. '):'';
      say(msg,hint+(j.counts.ready?'لقينا '+j.counts.ready+' مطابقة جاهزة. ما تحفّظ والو حتى تضغط على الحفظ.':'ما كاين حتى رقم جديد مطابق باش يتحفّظ.')+nextStep(j.counts),true);
    }catch(e){if(serial===rev){invalidate();say(msg,(e.message||'العملية ما تأكداتش.')+(localWrite?' تقدر تدير «فحص بلا حفظ».':''),false);}}
    finally{working=false;controls();}
  }
  quick.onclick=()=>run(true);scan.onclick=()=>run(false);
  save.onclick=async()=>{
    if(save.disabled||!plan)return;const current=plan,rev=serial;working=true;controls();
    try{await write(current,rev);}catch(e){if(serial===rev){invalidate();say(msg,(e.message||'الحفظ ما تأكدش.')+' عاود «فحص بلا حفظ».',false);}}
    finally{working=false;controls();}
  };
  $('fillMissing').onclick=()=>{
    if(!plan?.counts.missing)return;
    const nums=plan.items.filter(r=>r[2]==='missing').map(r=>r[0]);
    const url=URL.createObjectURL(new Blob(['Num\r\n'+nums.join('\r\n')+'\r\n'],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='CRM-Num-sans-tracking.txt';document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  $('fillPrev').onclick=()=>{page--;draw();};$('fillNext').onclick=()=>{page++;draw();};filter.onchange=()=>{page=0;draw();};
  reset.onclick=()=>{file.value=text.value='';invalidate();quick.focus();};
  text.oninput=owner.oninput=invalidate;
  file.onchange=()=>{invalidate();if(file.files.length && owner.value.trim())run(false);}; // preview only
  window.addEventListener('pagehide',()=>{invalidate();if(!owner.dataset.demo)owner.value='';});
  /* @fill-demo */
  controls();
}
