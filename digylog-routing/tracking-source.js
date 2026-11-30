// Parse the ORIGINAL export locally. A naked "ID" is not the merchant's Num.
// yd(rows, 'commandes-filtrees') uses Object.keys(rows[0]) as the header and
// quotes every value. Only that native schema can use lowercase id (never idCmd).
async function pvFillReadTable(input) {
  const bad=()=>new Error('راجع تنسيق الملف: خاص جدول واحد بالعناوين وبنفس عدد الأعمدة. ما تحفّظ والو.');
  function* records(s,sep) {
    let fields=[], value='', quoted=false, closed=false;
    for(let i=0;i<s.length;i++) {
      const c=s[i];
      if(quoted) {
        if(c!=='"')value+=c;
        else if(s[i+1]==='"'){value+='"';i++;}
        else {quoted=false;closed=true;}
      } else if(c===sep){fields.push(value);value='';closed=false;}
      else if(c==='\r'||c==='\n'){
        if(c==='\r'&&s[i+1]==='\n')i++;
        fields.push(value);if(fields.length>1||value.trim())yield fields;
        fields=[];value='';closed=false;
      } else if(c==='"'&&!value&&!closed)quoted=true;
      else if(closed||c==='"')throw bad();
      else value+=c;
    }
    if(quoted)throw bad();fields.push(value);if(fields.length>1||value.trim())yield fields;
  }
  const norm=x=>x.trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s._°º\-]/g,'');
  const nums=['num','ordernum','externalreference','clientreference','referenceclient','referenceexterne','votrereference','numero commande client','رقم الطلبية عند البائع'].map(norm);
  const codes=['tracking','traking','trackingnumber','numerodesuivi','n° de suivi','code suivi','code de suivi','code tracking','رقم التتبع'].map(norm);
  const shops=['store','boutique','storename','nom boutique'].map(norm);
  const s=input.replace(/^\uFEFF/,'').trimStart().replace(/^sep=[,;\t]\r?\n/i,'');
  const first=s.split(/[\r\n]/,1)[0], layouts=[];let hasCode=false,hasNum=false;
  for(const sep of [',',';','\t']) {
    let raw;try{raw=records(first,sep).next().value?.map(k=>k.trim());}catch{continue;}
    if(!raw||raw.length<2)continue;
    const names=raw.map(norm), find=list=>names.flatMap((k,i)=>list.includes(k)?[i]:[]);
    const n=find(nums), t=find(codes), store=find(shops);
    hasCode||=t.length>0;hasNum||=n.length>0;
    // No guessing from the filename, row values, phone, row position or ID label.
    const native=['id','idCmd','agent','nom','telephone','produit','statut','livraison'].every(k=>raw.includes(k));
    if(!native&&(!n.length||!t.length))continue;
    if(t.length>1||n.length>1||store.length>1)throw bad();
    if(native&&['id','idCmd','dateCreation','agent','nom','telephone','produit','ville','adresse','_d','_del','_u'].some(k=>find([norm(k)]).length>1))throw bad();
    if(native && (n.length||t.length&&raw[t[0]]!=='tracking'))throw bad();
    layouts.push({kind:native?'crm':'seller',sep,raw,n:native?raw.indexOf('id'):n[0],t:t[0],shop:store[0]});
  }
  if(layouts.length>1)throw bad();
  if(!layouts.length){
    if(hasCode&&!hasNum)throw new Error('كاين Tracking ولكن ما بانش Num الأصلي. ID ولا idCmd بوحدو ما كيحدّدش الطلبية. خذ لائحة فيها مرجع البائع مع كود التتبّع.');
    if(hasNum&&!hasCode)throw new Error('كاين Num ولكن ما كاينش عمود Tracking. هاد اللائحة ما فيهاش أرقام التتبّع.');
    throw bad();
  }
  const {kind,sep,raw,n,t,shop}=layouts[0], native=kind==='crm', pairs=[],seen=new Set();
  const normField=v=>String(v??'').replace(/\s+/gu,' ').trim();
  // Same descriptor in pv_fill_csv_signature(). Verify a CRM export against
  // the actual live row on the server; never send the name, phone or address.
  const fields=['dateCreation','agent','nom','telephone','produit','ville','adresse'].map(k=>raw.indexOf(k));
  const clock=raw.indexOf('_u'),flags=['_d','_del'].map(k=>raw.indexOf(k)); const enc=new TextEncoder();
  let count=0,blanks=0,pending=[];
  const iter=records(s,sep);iter.next();
  for(const r of iter){
    if(r.length!==raw.length)throw bad();
    if(++count>10000)throw new Error('اللائحة فوق 10 000 سطر. ما تحفّظ والو.');
    const ref=r[n].trim(), val=t===undefined?'':r[t].trim();
    if((nums.includes(norm(ref))||codes.includes(norm(ref))||ref==='id') && (codes.includes(norm(val))||nums.includes(norm(val))))throw bad(); // a second, possibly reordered header
    // The CRM renderer serializes id through JS Number. A larger *native*
    // integer cannot be trusted, even if Excel happens to display all its digits.
    let id=/^[1-9]\d{0,19}$/.test(ref)?ref:'';
    if(native && (id.length>16||id.length===16&&id>'9007199254740991'))id='';
    if(native&&id){if(seen.has(id))throw new Error('Num مكرر داخل تصدير الـCRM. ما تحفّظ والو؛ استعمل الأصل من نفس الـCRM.');seen.add(id);}
    // A blank native field is an absence, NOT a carrier claim. It must not
    // cancel the order's verified receipt. An invalid NONblank half still blocks.
    if(native&&['','-','–','—'].includes(val)){blanks++;continue;}
    const pair=[id,/^[a-z0-9_-]{3,80}$/i.test(val)?val:''];
    if(native||shop!==undefined){const store=shop===undefined?'':r[shop].trim();pair.push(['—','–','-'].includes(store)?'':store);}
    if(native){
      if(!globalThis.crypto?.subtle)throw new Error('حلّ رابط HTTPS ديال الـCRM باش نتأكدو من مطابقة سطور التصدير.');
      const values=fields.map(k=>normField(r[k]));values[0]=values[0].slice(0,10);
      const marked=flags.some(k=>!['','0','false'].includes(String(r[k]??'').trim()));
      const bytes=enc.encode(JSON.stringify(['pv-crm-csv/1',id,...values,marked?'1':'0']));
      const at=/^\d{1,14}$/.test(r[clock]??'')?r[clock]:'0';
      pending.push(crypto.subtle.digest('SHA-256',bytes).then(b=>pair.push(Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join(''),at)));
      if(pending.length===64){await Promise.all(pending);pending=[];}
    }
    pairs.push(pair);
  }
  if(!count)throw new Error('الملف فيه العناوين فقط. ما فيه حتى سطر ديال طلبية.');
  await Promise.all(pending);
  return {kind,pairs,count,blanks};
}
