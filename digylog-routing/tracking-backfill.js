// Dedicated ?tracking view. No settings pump, writes on load, contacts with
// a carrier, server file upload, localStorage staging or automatic retries.
function pvOpenTrackingFill() {
  document.querySelector('h1').textContent='استرجاع Tracking للطلبيات القديمة';
  document.title='استرجاع Tracking · CRM';
  $('routeIntro').textContent='كنطابقو بالـNum الأصلي فقط. ما كنصيفطو لا طلبيات لا بونات، وما كنبدلو لا Suivie لا رقم مسجّل.';
  $('fillLink').hidden=true; $('load').hidden=true; $('trackingFill').hidden=false;
  const file=$('fillFile'), text=$('fillText'), owner=$('fillOwner'), scan=$('fillScan'), save=$('fillApply'),
    confirm=$('fillConfirm'), filter=$('fillFilter'), msg=$('fillMsg');
  const maxBytes=8*1024*1024, maxPairs=10000;
  let result=null, page=0, working=false;
  const inputError=()=>new Error('راجع تنسيق الملف: خاص عنوان واحد Num وعنوان واحد Tracking. CSV أو TSV بنص كامل وبنفس عدد الأعمدة فنفس اللائحة.');
  // Strict delimited text, including quoted separators/newlines and doubled quotes.
  // Extract just the reference columns; never forward names/phones/the raw file.
  function* records(s,sep) {
    let fields=[], value='', quoted=false, closed=false;
    for (let i=0;i<s.length;i++) {
      const c=s[i];
      if (quoted) {
        if (c!=='"') value+=c;
        else if (s[i+1]==='"') { value+='"'; i++; }
        else { quoted=false; closed=true; }
      } else if (c===sep) { fields.push(value); value=''; closed=false; }
      else if (c==='\r'||c==='\n') {
        if(c==='\r' && s[i+1]==='\n')i++;
        fields.push(value); if(fields.length>1 || value.trim())yield fields;
        fields=[]; value=''; closed=false;
      } else if (c==='"' && !value && !closed) quoted=true;
      else if (closed || c==='"') throw inputError();
      else value+=c;
    }
    if(quoted) throw inputError();
    fields.push(value); if(fields.length>1 || value.trim())yield fields;
  }
  function parse(s) {
    s=s.replace(/^\uFEFF/,'').replace(/^sep=[,;\t]\r?\n/i,''); if (!s.trim()) throw inputError();
    const norm=x=>x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s_-]/g,'');
    const names=[['num','ordernum','externalreference','clientreference','referenceclient'],['tracking','traking','trackingnumber','numerodesuivi'],['store','boutique','storename']];
    const head=s.trimStart().split(/[\r\n]/,1)[0]; let opts=null;
    for(const sep of [',',';','\t']) {
      let header; try {header=records(head,sep).next().value?.map(norm);} catch {continue;}
      if(!header)continue;
      const idx=names.map(list=>header.map((k,i)=>list.includes(k)?i:-1).filter(i=>i>=0));
      if(idx[0].length!==1||idx[1].length!==1||idx[2].length>1)continue;
      if(opts)throw inputError(); opts={sep,cols:header.length,n:idx[0][0],t:idx[1][0],store:idx[2][0]};
    }
    if(!opts)throw inputError();
    const iter=records(s,opts.sep); iter.next(); const pairs=[];
    for(const r of iter){
      if(r.length!==opts.cols)throw inputError();
      if(pairs.length>=maxPairs)throw new Error('اللائحة فوق 10 000 سطر. ما تحفّظ والو.');
      const n=r[opts.n].trim(),t=r[opts.t].trim(); // no Number(), prefix stripping, rounding or fuzzy matching
      const pair=[/^[1-9]\d{0,19}$/.test(n)?n:'',/^[a-z0-9_-]{3,80}$/i.test(t)?t:''];
      if(opts.store!==undefined)pair.push(r[opts.store].trim()); pairs.push(pair);
    }
    if(!pairs.length)throw inputError(); return pairs;
  }
  async function source() {
    const f=file.files[0];
    if(!f && !text.value.trim())return []; // deliberately scan receipts without a file
    if(f && text.value.trim())throw new Error('اختار إما الملف وإما اللصق، ماشي بجوج.');
    if((f?f.size:text.value.length)>maxBytes)throw new Error('الحد 8 MiB. خذ غير عمودي Num وTracking من اللائحة كاملة.');
    if(!f)return parse(text.value);
    if(!/\.(csv|tsv|txt)$/i.test(f.name))throw inputError();
    const bytes=new Uint8Array(await f.arrayBuffer());
    const encoding=bytes[0]===255&&bytes[1]===254?'utf-16le':bytes[0]===254&&bytes[1]===255?'utf-16be':'utf-8';
    let content; try {content=new TextDecoder(encoding,{fatal:true}).decode(bytes);} catch {throw inputError();}
    return parse(content);
  }
  const labels={ready:'جاهزة',already:'مسجّلة من قبل',missing:'بلا مصدر مطابق',unknown:'Num ما كاينش فالـCRM',excluded:'مسودة أو محذوفة',invalid:'Num أو Tracking غير صالح',conflict:'تعارض فالـNum أو Tracking','existing-conflict':'الرقم المسجّل مختلف أو مستعمل','invalid-crm-num':'السطر فالـCRM بلا Num صالح','duplicate-num':'Num مكرر فالـCRM','reference-as-code':'Num مكرر فبلاصة Tracking. راجع الكود الأصلي','source-check':'خاص مراجعة المصدر','store-check':'المتجر ما تطابقش','receipt-check':'الوصل ما تطابقش','legacy-conflict':'كاين رقم آخر فالمعطيات القديمة'};
  const manual=k=>!['ready','already','missing'].includes(k);
  function button(){save.disabled=working||!result?.counts.ready||!confirm.checked;}
  function clear(){ result=null; confirm.checked=false; $('fillResult').hidden=true; $('fillRows').replaceChildren(); button(); }
  function lock(on){working=on;scan.disabled=confirm.disabled=on;file.disabled=on||file.dataset.demo==='1';text.readOnly=on||text.dataset.demo==='1';owner.readOnly=on||owner.dataset.demo==='1';button();}
  function draw(){
    $('fillMissing').disabled=!result.counts.missing;
    const items=result.items.filter(r=>filter.value==='all'||(filter.value==='review'?manual(r[2]):r[2]===filter.value));
    const last=Math.max(0,Math.ceil(items.length/25)-1);page=Math.max(0,Math.min(page,last));
    const body=$('fillRows');body.replaceChildren();
    for(const [n,t,state,src] of items.slice(page*25,page*25+25)){
      const tr=body.insertRow(), origin=state==='invalid'?'سطر الملف '+src:['—','وصل CRM','لائحة Digylog','وصل + لائحة'][src];
      [n||'—',t||'—',origin,labels[state]||'خاص المراجعة'].forEach((v,i)=>{const td=tr.insertCell();td.textContent=v;if(i<2)td.dir='ltr';});
    }
    $('fillPage').textContent=(page+1)+' / '+(last+1);$('fillPrev').disabled=page===0;$('fillNext').disabled=page===last;
  }
  $('fillMissing').onclick=()=>{
    if(!result?.counts.missing)return;
    const nums=result.items.filter(r=>r[2]==='missing').map(r=>r[0]);
    const url=URL.createObjectURL(new Blob(['Num\r\n'+nums.join('\r\n')+'\r\n'],{type:'text/plain;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='CRM-Num-sans-tracking.txt';document.body.append(a);a.click();a.remove();
    setTimeout(()=>URL.revokeObjectURL(url),1500);
  };
  $('fillPrev').onclick=()=>{page--;draw();};$('fillNext').onclick=()=>{page++;draw();};filter.onchange=()=>{page=0;draw();};
  text.oninput=file.onchange=owner.oninput=()=>{clear();msg.hidden=true;};confirm.onchange=button;
  scan.onclick=async()=>{
    if(working)return;clear();lock(true);say(msg,'كنفحص الأرقام بلا حفظ…',true);
    try{
      if(!owner.value.trim())throw new Error(errors['owner-code']);
      const pairs=await source(),j=await call('tracking-preview',{pairs,ownerCode:owner.value.trim()});
      if(!Array.isArray(j.items)||!j.counts||typeof j.proof!=='string')throw new Error('خاص api.php ديال تحديث استرجاع Tracking فنفس المجلد.');
      result={...j,pairs};filter.value='all';page=0;draw();const c=j.counts;
      const review=Object.entries(c).reduce((n,[k,v])=>n+(manual(k)?v:0),0);
      $('fillCounts').textContent='جاهزة: '+(c.ready||0)+' · مسجّلة: '+(c.already||0)+' · بلا مصدر: '+(c.missing||0)+' · نتائج للمراجعة: '+review;
      $('fillResult').hidden=false;say(msg,'الفحص كمل. ما تحفّظ حتى تغيير.'+(c.missing?' اللي بلا وصل محتاج لائحة Digylog فيها Num وTracking.':''),true);
    }catch(e){say(msg,e.message||'الفحص ما كملش.',false);}finally{lock(false);}
  };
  save.onclick=async()=>{
    if(save.disabled || working)return;const {pairs,proof,until}=result;clear();lock(true);say(msg,'كنحفظ غير المطابقات اللي راجعتي…',true);
    try{
      const j=await call('tracking-apply',{pairs,proof,until,confirmed:true,ownerCode:owner.value.trim()});
      if(!Number.isInteger(j.written))throw new Error('الحفظ ما تأكدش. عاود الفحص قبل أي محاولة.');
      if(!owner.dataset.demo)owner.value=''; file.value=''; if(!text.dataset.demo)text.value='';
      say(msg,'تحفّظ Tracking فـ '+j.written+' طلبية. رجع للـCRM؛ الأرقام غادي تبان مع المزامنة.',true);
    }catch(e){say(msg,(e.message||'الحفظ ما تأكدش.')+' عاود «فحص بلا حفظ».',false);}finally{lock(false);}
  };
}
