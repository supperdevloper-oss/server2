/* Standalone, local preparation for the installed v3.4/v3.4.1 import form.
 * SheetJS CE is bundled in this worker at build time. No network, CRM access,
 * persistent storage or credentials. Only projected CSV and counts leave it. */
pvTableWorker(({LIMIT,stop,norm,txt,empty,token,validCode,utf8})=>{
  const refNames=['num','order','ordernum','num de la commande','numéro de la commande','référence client','référence externe','client reference','external reference'].map(norm);
  const trackNames=['tracking','traking','tracking number','numéro de suivi','n° de suivi','code de suivi'].map(norm);
  const storeNames=['store','boutique','store name','nom boutique'].map(norm);
  function header(cells) {
    if(cells.some(c=>c?.f!=null||c?.F!=null))stop('formula');
    const names=cells.map(c=>norm(txt(c)));
    const find=aliases=>names.flatMap((n,i)=>aliases.includes(n)?[i]:[]);
    const n=find(refNames),t=find(trackNames),s=find(storeNames);
    if(!t.length||!n.length)stop(!t.length?'no-tracking':'no-order');
    if(n.length!==1||t.length!==1||s.length>1)stop('headers');
    // Only Digylog's recognizable export may call its external Num just Order.
    // Never use BL, Ref 1, phone, visible ID, filename or array position instead.
    if(names[n[0]]==='order'&&!(names.includes('type')&&names.includes('bl')&&s.length))stop('no-order');
    return {n:n[0],t:t[0],s:s[0]};
  }
  const validId=v=>/^[1-9][0-9]{0,19}$/.test(v);
  const unsafe=v=>/^[=+@\-＝＋－＠]/.test(v)&&!empty(v);
  const quote=v=>'"'+v.replace(/"/g,'""')+'"';
  function sink(cols) {
    let rows=0,complete=0,held=0;const lines=[];
    function emit(n,t,s){
      if(lines.length>=LIMIT)stop('limit');
      const r=[n,t];if(cols.s!==undefined)r.push(s);lines.push(r.map(quote).join(';'));
    }
    return {
      row(cells){
        if(++rows>LIMIT)stop('limit');
        const nr=token(cells[cols.n]),tc=cells[cols.t],tr=token(tc),sc=cells[cols.s];
        // A custom display mask could denote a *different* tracking (e.g.
        // 000007 instead of 7). Do not erase that ownership claim or invent digits.
        if(tc?.t==='n'&&tr.hold)stop('numeric-code');
        // Reject a second header, even if the next table reorders columns.
        if(!validId(nr.v)){
          const keys=cells.map(c=>norm(txt(c)));
          if(keys.some(n=>refNames.includes(n))&&keys.some(n=>trackNames.includes(n)))stop('headers');
        }
        let store=txt(sc).trim();if(empty(store))store='';
        if(sc?.f!=null||sc?.F!=null)stop('formula');
        if(sc?.v!=null&&typeof sc.v!=='string'||unsafe(store)||/[\x00-\x1f\x7f]/.test(store)||utf8.encode(store).length>180)stop('store');
        if(/^[0-9]+(?:[.,][0-9]+)?e[+-]?[0-9]+$/i.test(tr.v))stop('numeric-code');
        const id=validId(nr.v)?nr.v:'',code=validCode(tr.v)?tr.v:'';
        if(unsafe(code))stop('formula'); // not even a formula-like CSV field for Excel
        if(nr.hold||tr.hold){
          held++;
          // Preserve each identifiable half as a SEPARATE claim. Uncertainty
          // must never become a pair or silently release a duplicate owner.
          if(id)emit(id,'',store);if(code)emit('',code,store);if(!id&&!code)emit('','',store);
        }else{
          if(id&&code&&id!==code)complete++;
          emit(id,code,store); // keep duplicates and malformed half-pairs for server-wide reconciliation
        }
      },
      done(){
        if(!rows)stop('empty');if(!complete)stop(held?'precision':'no-pairs');
        return {rows,complete,held,csv:'\uFEFFNum;Tracking'+(cols.s!==undefined?';Store':'')+'\r\n'+lines.join('\r\n')+'\r\n'};
      }
    };
  }
  return {header,sink};
});
