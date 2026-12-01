/* Projection of an ORIGINAL carrier export. Extra columns (including any
 * merchant reference, names and addresses) never leave the local worker. */
pvTableWorker(({LIMIT,stop,norm,txt,empty,token,validCode,utf8})=>{
  const aliases=names=>new Set(names.map(norm));
  const phones=aliases(['Tél','Téléphone','Tel client','Téléphone client','Téléphone du client','Tél destinataire','Téléphone destinataire','Téléphone du destinataire','N° de téléphone','Numéro téléphone','Numéro de téléphone','GSM','Mobile','Phone','Phone number','الهاتف','رقم الهاتف']);
  const tracking=aliases(['Traking','Tracking','Tracking number','Numéro de suivi','N° de suivi','Code de suivi','رقم التتبع']);
  const stores=aliases(['Store','Boutique','Store name','Nom boutique']);
  const matches=(names,set)=>names.flatMap((n,i)=>set.has(n)?[i]:[]);
  function header(cells){
    if(cells.some(c=>c?.f!=null||c?.F!=null))stop('formula');
    const names=cells.map(c=>norm(txt(c))),p=matches(names,phones),t=matches(names,tracking),s=matches(names,stores);
    if(!p.length)stop('no-phone');if(!t.length)stop('no-tracking');
    if(p.length!==1||t.length!==1||s.length>1||names.some(n=>/^(?:tel|telephone|phone)[12]$/.test(n)))stop('headers');
    if(names.includes('idcmd')&&names.includes('id'))stop('not-carrier');
    return {p:p[0],t:t[0],s:s[0]};
  }
  function sink(cols){
    const phonesFile=[];
    return {
      row(cells){
        if(phonesFile.length>=LIMIT)stop('limit');
        const pc=cells[cols.p],p=token(pc),t=token(cells[cols.t]),sc=cells[cols.s];
        // A second table can reorder every column (including a header like Ref 1).
        if(cells.some(c=>phones.has(norm(txt(c))))&&cells.some(c=>tracking.has(norm(txt(c)))))stop('headers');
        // A local 9-digit subscriber number formatted as 0XXXXXXXXX is exact;
        // other custom masks, rounded numbers and formulas are not evidence.
        if(p.hold&&!(pc.z==='0000000000'&&/^[5-8][0-9]{8}$/.test(p.v)))stop('phone-format');
        if(t.hold||cells[cols.t]?.t==='n'&&t.v.length>15||/^\d+(?:[.,]\d+)?e[+-]?\d+$/i.test(t.v))stop('numeric-code');
        let store=txt(sc).trim();if(empty(store))store='';
        if(sc?.f!=null||sc?.F!=null)stop('formula');
        if(sc?.v!=null&&typeof sc.v!=='string'||/[\x00-\x1f\x7f]/.test(store)||utf8.encode(store).length>180)stop('store');
        // Strip annotations, not the boundary between two numbers. PHP alone
        // canonicalizes the phone and holds ambiguous/invalid half-pairs.
        const phone=p.v.replace(/[^0-9٠-٩۰-۹０-９+.()\p{Zs}/,;|-]+/gu,'/');
        if(utf8.encode(phone).length>180)stop('phone-format');
        phonesFile.push([phone,validCode(t.v)&&!/^0+$/.test(t.v)?t.v:'',store]);
      },
      done(){if(!phonesFile.length)stop('empty');return {phoneVersion:1,phones:phonesFile};}
    };
  }
  return {header,sink};
});
