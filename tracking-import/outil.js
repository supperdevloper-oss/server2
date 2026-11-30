(() => {
  'use strict';
  const $=id=>document.getElementById(id),source=$('source'),msg=$('msg'),download=$('download');
  const errors={
    'no-order':'ما لقيناش Order ولا Num ديال الطلبية. اختار التصدير الأصلي اللي فيه العمود ديال مرجع البائع؛ BL وRef 1 ماشي هوما Num.',
    'no-tracking':'ما لقيناش عمود Tracking أو Traking. خاص ملف الطلبيات اللي هبط من Extraire.',
    headers:'لقينا عناوين ناقصة، متكررة أو جدول ثاني. اختار الملف الأصلي بلا لصق ولا تعديل.',
    rows:'سطور الملف النصّي ماشي بنفس التقسيم. اختار ملف Excel الأصلي من Téléchargements، ماشي النص المنسوخ.',
    formula:'كاينة صيغة حسابية فبلاصة مرجع أو Tracking أو متجر. اختار تصدير القيم الأصلي؛ ما خرجنا حتى ملف.',
    store:'اسم متجر ما تقراش كنص صالح. ما حيدناش المتجر باش ندوزو السطر؛ استعمل التصدير الأصلي.',
    sheets:'خاص ملف فيه ورقة وحدة ديال الطلبيات. ما جمعناش أوراق مختلفة.',
    merged:'كاينة خانة مدموجة فالعنوان أو فالأعمدة اللي محتاجين. ما وزعنا حتى قيمة على سطور أخرى.',
    limit:'اللائحة كتفوت الحد اللي كيقبل الـCRM (10 000 سطر). ما خرجناش ملف ناقص.',
    width:'الجدول كبير فالعرض بزاف. اختار تصدير الطلبيات الأصلي فقط.',
    size:'الملف فارغ أو كبير بزاف. اختار ملف الطلبيات الأصلي (حتى 16 MiB).',
    empty:'الورقة فيها غير العناوين. تأكد أنك اخترتي ملف Extraire اللي فيه الطلبيات.',
    'numeric-code':'شكل واحد من أرقام Tracking تبدّل بصيغة عددية. اختار ملف Extraire الأصلي بلا إعادة حفظ فـExcel؛ ما خمّناش الكود.',
    precision:'Excel مخزّن المراجع كأعداد ما نقدرش نضمن الأرقام الأخيرة ديالها. جرّب النسخة الأصلية من Téléchargements بلا ما تعاود تحفظها.',
    'no-pairs':'الملف تقرا. ولكن ما فيه حتى سطر فيه مرجع الطلبية كامل بالأرقام ومعاه Tracking صالح. ما خرجناش CSV حيث ما كايناش مطابقة نقدروا نقترحوها من هاد الملف، وما كنخمّنوش بالتليفون.',
    encoding:'الملف ما تقراش كنص. اختار ملف Excel الأصلي أو CSV بترميز UTF-8.',
    workbook:'ما تقراش ملف الطلبيات. اختار ملف Excel الأصلي غير المحمي بكود، أو CSV الأصلي، ماشي صورة.',
    browser:'تعذّرت القراءة المحلية. حلّ الأداة فـChrome أو Edge على الحاسوب، وعاود اختار الملف.',
    slow:'تعذّرت قراءة الملف كامل فالوقت المحدد. ما خرجناش ملف جزئي.'
  };
  let generation=0,job=null,csvUrl=null;
  function finish(){if(job){clearTimeout(job.timer);job.w.terminate();URL.revokeObjectURL(job.url);job=null;}}
  function reset(){
    generation++;finish();if(csvUrl)URL.revokeObjectURL(csvUrl);csvUrl=null;download.removeAttribute('href');
    $('result').hidden=msg.hidden=true;$('counts').textContent=$('held').textContent='';$('pick').classList.remove('small');$('pickLabel').textContent='اختار ملف Digylog';
  }
  function say(text,bad=false){msg.textContent=text;msg.className='msg'+(bad?' bad':'');msg.hidden=false;}
  function bad(key){finish();say(Object.hasOwn(errors,key)?errors[key]:errors.workbook,true);}
  function workerUrl(){
    const lib=Uint8Array.from(atob($('reader').textContent),c=>c.charCodeAt(0));
    return URL.createObjectURL(new Blob([lib,';\n',$('worker').textContent],{type:'text/javascript'}));
  }
  source.onchange=async()=>{
    const file=source.files[0];reset();source.value='';if(!file)return;
    if(!file.size||file.size>16*1048576){bad('size');return;}
    const id=generation;say('كنقرا الملف فهاد الجهاز…');
    try{
      const bytes=await file.arrayBuffer();if(generation!==id)return;
      const url=workerUrl();let w;try{w=new Worker(url);}catch{URL.revokeObjectURL(url);throw new Error();}
      job={w,url,timer:setTimeout(()=>{if(generation===id)bad('slow');},45000)};
      w.onerror=e=>{e.preventDefault();if(generation===id)bad('browser');};
      w.onmessage=e=>{
        if(generation!==id||job?.w!==w)return;finish();const r=e.data;
        if(!r?.ok||typeof r.csv!=='string'){bad(r?.why);return;}
        csvUrl=URL.createObjectURL(new Blob([r.csv],{type:'text/csv;charset=utf-8'}));download.href=csvUrl;
        $('counts').textContent='تقراو '+r.rows+' سطر. '+r.complete+' فيهم مرجع وكود فنفس السطر. هادا ماشي عدد «جاهزة»؛ الـCRM هو اللي غادي يراجع المطابقات.';
        $('held').hidden=!r.held;if(r.held)$('held').textContent='كاين '+r.held+' سطر فيه عدد ممكن Excel يكون قرّبو أو بدّل الشكل ديالو. ما اقترحناش هاد المطابقات.';
        msg.hidden=true;$('result').hidden=false;$('pick').classList.add('small');$('pickLabel').textContent='اختار ملف آخر';download.focus();
      };
      w.postMessage(bytes,[bytes]);
    }catch{if(generation===id)bad('browser');}
  };
  window.addEventListener('pagehide',reset);
})();
