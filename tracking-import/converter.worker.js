/* Standalone, local preparation for the installed v3.4/v3.4.1 import form.
 * SheetJS CE is bundled in this worker at build time. No network, CRM access,
 * persistent storage or credentials. Only projected CSV and counts leave it. */
(() => {
  'use strict';
  const LIMIT=10000, COLS=256, MiB=1048576, utf8=new TextEncoder();
  class InputError extends Error {}
  const stop=key=>{throw new InputError(key);};
  const norm=s=>String(s??'').trim().toLowerCase().normalize('NFD').replace(/[\u0300-\u036f\s._°º-]/g,'');
  const refNames=['num','order','ordernum','num de la commande','numéro de la commande','référence client','référence externe','client reference','external reference'].map(norm);
  const trackNames=['tracking','traking','tracking number','numéro de suivi','n° de suivi','code de suivi'].map(norm);
  const storeNames=['store','boutique','store name','nom boutique'].map(norm);
  const txt=c=>typeof c==='string'?c:typeof c?.v==='string'?c.v:'';
  const empty=v=>['','–','—','-'].includes(v);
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
  // Bound the workbook before handing normal XLSX deflation to the reader.
  function checkZip(a) {
    const v=new DataView(a.buffer,a.byteOffset,a.byteLength),end=a.length-22;
    const u16=i=>v.getUint16(i,true),u32=i=>v.getUint32(i,true);
    let p=end;for(;p>=Math.max(0,end-65535);p--)if(u32(p)===0x06054b50&&p+22+u16(p+20)===a.length)break;
    if(p<0||p<end-65535||u16(p+4)||u16(p+6)||u16(p+8)!==u16(p+10))stop('workbook');
    const count=u16(p+10);let cur=u32(p+16),sum=0;
    if(count>1024||cur+u32(p+12)!==p)stop('workbook');
    for(let i=0;i<count;i++){
      if(cur+46>p||u32(cur)!==0x02014b50||(u16(cur+8)&1)||![0,8].includes(u16(cur+10)))stop('workbook');
      const size=u32(cur+24);sum+=size;
      if(size>40*MiB||sum>64*MiB)stop('size');
      cur+=46+u16(cur+28)+u16(cur+30)+u16(cur+32);
    }
    if(cur!==p)stop('workbook');
  }
  function* records(text,sep) {
    let row=[],value='',quoted=false,closed=false;
    const field=()=>{if(row.length>=COLS)stop('width');row.push(value);value='';closed=false;};
    for(let i=0;i<text.length;i++){
      const c=text[i];
      if(quoted){
        if(c!=='"')value+=c;
        else if(text[i+1]==='"'){value+='"';i++;}else{quoted=false;closed=true;}
      }else if(c===sep){field();}
      else if(c==='\n'||c==='\r'){
        if(c==='\r'&&text[i+1]==='\n')i++;
        field();if(row.some(v=>v.trim()))yield row;row=[];
      }else if(c==='"'&&!value&&!closed){quoted=true;}
      else if(c==='"'||closed){stop('rows');}else value+=c;
    }
    if(quoted)stop('rows');field();if(row.some(v=>v.trim()))yield row;
  }
  function readText(a) {
    const enc=a[0]===255&&a[1]===254?'utf-16le':a[0]===254&&a[1]===255?'utf-16be':'utf-8';
    try{return new TextDecoder(enc,{fatal:true}).decode(a).replace(/^\uFEFF/,'');}
    catch{if(enc==='utf-8')return new TextDecoder('windows-1252').decode(a);stop('encoding');}
  }
  // Keep the literal text of a cell; never synthesize digits from a formatted
  // number, formula, cached result or scientific-notation string. For numeric
  // Excel cells we can only use plain integers with demonstrably intact digits.
  function token(cell) {
    if(typeof cell==='string')return {v:cell.trim()};
    if(!cell)return {v:''};
    if(cell.f!=null||cell.F!=null)stop('formula');
    if((cell.t==='s'||cell.t==='str')&&typeof cell.v==='string')return {v:cell.v.trim()};
    if(cell.t!=='n'||!Number.isSafeInteger(cell.v)||cell.v<0)return {v:'',hold:cell.t==='n'};
    const v=String(cell.v),plain=['General','0','@'].includes(cell.z||'General');
    return {v,hold:!plain||(v.length>15&&/^0+$/.test(v.slice(15)))};
  }
  const validId=v=>/^[1-9][0-9]{0,19}$/.test(v);
  const validCode=v=>/^[A-Za-z0-9_-]{3,80}$/.test(v)&&/[A-Za-z0-9]/.test(v)&&!['TRACKING','TRAKING','NULL','UNDEFINED','NAN','NONE','AUCUN','PENDING','EN-ATTENTE'].includes(v.toUpperCase());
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
  function csv(s){
    s=s.trimStart().replace(/^sep=[,;\t]\r?\n/i,'');
    if(s.includes('\0'))stop('encoding');
    const head=s.split(/[\r\n]/,1)[0];let layout=null,reason='headers';
    for(const sep of [',',';','\t']){
      let fields,cols;try{fields=records(head,sep).next().value;if(!fields||fields.length<2)continue;cols=header(fields);}
      catch(e){if(e instanceof InputError)reason=e.message;continue;}
      if(layout)stop('headers');layout={sep,cols,width:fields.length};
    }
    if(!layout)stop(reason);
    const result=sink(layout.cols),it=records(s,layout.sep);it.next();
    for(const r of it){if(r.length!==layout.width)stop('rows');result.row(r);}
    return result.done();
  }
  function workbook(input,type){
    const book=XLSX.read(input,{type,raw:true,cellNF:true,cellText:false,cellHTML:false,cellFormula:true,nodim:true,sheetStubs:true,bookVBA:false,dense:false});
    const sheets=book.SheetNames.map(n=>book.Sheets[n]).filter(s=>s&&s['!ref']);
    if(sheets.length!==1)stop('sheets');const sheet=sheets[0],range=XLSX.utils.decode_range(sheet['!ref']);
    if(range.e.r-range.s.r>LIMIT)stop('limit');if(range.e.c-range.s.c+1>COLS)stop('width');
    const letters=Array.from({length:range.e.c-range.s.c+1},(_,i)=>XLSX.utils.encode_col(range.s.c+i));
    const row=r=>letters.map(l=>sheet[l+(r+1)]),cols=header(row(range.s.r));
    for(const m of sheet['!merges']||[]){
      if(m.s.r<=range.s.r||[cols.n,cols.t,cols.s].some(i=>i!==undefined&&i+range.s.c>=m.s.c&&i+range.s.c<=m.e.c))stop('merged');
    }
    const result=sink(cols);
    for(let r=range.s.r+1;r<=range.e.r;r++){
      const cells=row(r);if(cells.some(c=>c&&(c.v!=null&&c.v!==''||c.f!=null||c.F!=null)))result.row(cells);
    }
    return result.done();
  }
  self.onmessage=e=>{
    try {
      const a=new Uint8Array(e.data);if(!a.length||a.length>16*MiB)stop('size');
      let out;
      if(a[0]===0x50&&a[1]===0x4b){checkZip(a);out=workbook(a,'array');}
      else if(a[0]===0xd0&&a[1]===0xcf&&a[2]===0x11&&a[3]===0xe0)out=workbook(a,'array');
      else {
        if((a[0]===0x89&&a[1]===0x50)||(a[0]===0xff&&a[1]===0xd8)||(a[0]===0x25&&a[1]===0x50))stop('workbook');
        const s=readText(a).trimStart();
        if(/^<(?:\?xml\b|workbook\b|html\b|table\b|!doctype\s+html\b)/i.test(s)){
          // Legacy 'Excel' exports can be SpreadsheetML or a single HTML table.
          if(/<!ENTITY|<!DOCTYPE[^>]*\[/i.test(s))stop('workbook');
          if((s.match(/<table\b/gi)||[]).length>1&&!/<(?:\w+:)?Worksheet\b/.test(s))stop('sheets');
          out=workbook(s,'string');
        }else out=csv(s);
      }
      self.postMessage({ok:true,...out});
    }catch(e){self.postMessage({ok:false,why:e instanceof InputError?e.message:'workbook'});}
  };
})();
