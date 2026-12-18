const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const path=require('node:path');
const source=fs.readFileSync(path.join(__dirname,'../downloads/Paraveda-CRM-Orders-ReadOnly.gs'),'utf8');

const MAIN_HEADERS=['date','date','CONFIRMATION','Remarques','ID','Nom& Prénom','Téléphone','Ville','Adress','Qte','Prix','Produit','Suivie','UPSELL','CAROUSELL','AGENT','LINK','CAROUSELL'];
const SOURCE_HEADERS=['id','dateCreation','dateConfirmation','statut','remarques','idCmd','nom','telephone','ville','adresse','qte','prix','produit','livraison','upsell','carousell','agent','link','carosellFlag','originLead','commission','fees','livreur','tracking','dateExp','dateLiv','motif'];
function makeRow(id,overrides={}){
  const values=[id,'2026-09-25','2026-09-26','Confirmé','=1+1','00123','Aicha',612345678,'Casablanca','Centre',2,145.5,'Produit A','Livrée',0,'','Meryam','','','','','','','','','',''];
  return Object.assign(values,overrides);
}
function makeHarness({sourceRows=[makeRow(123)],sourceHeader='id',sourceHeaders=SOURCE_HEADERS,formula='=IMPORTDATA("https://paraveda.store/api.php?export=csv&token=REDACTED&gscheck=1")',targetHeaders=MAIN_HEADERS,existingTarget={},rejectValidationAtH18=false,rejectValidationAtAgent=false,sourceColumns=null}={}){
  const headerRow=Array.from(sourceHeaders);headerRow[0]=sourceHeader;
  const sourceColumnCount=sourceColumns??headerRow.length;
  const writes=[];const tabsCreated=[];const props={};const cells=new Map();
  let mainLastRow=9,sourceLastRow=1+sourceRows.length;
  let formulaAtA9=formula,maxMainRows=100,maxMainColumns=26;
  let validationsActive=rejectValidationAtH18||rejectValidationAtAgent,validationClearCount=0,validationRestoreCount=0;
  const strictCells=[];
  if(rejectValidationAtH18)strictCells.push({row:18,col:8});
  if(rejectValidationAtAgent)strictCells.push({row:9,col:16});
  const key=(r,c)=>`${r}:${c}`;
  targetHeaders.forEach((v,i)=>cells.set(key(8,i+1),v));
  for(const [pos,val] of Object.entries(existingTarget)){
    const [r,c]=pos.split(':').map(Number);cells.set(key(r,c),val);mainLastRow=Math.max(mainLastRow,r);
  }
  const target={
    getName:()=> 'COMONDES',getSheetId:()=>820928737,getLastRow:()=>mainLastRow,getLastColumn:()=>targetHeaders.length,
    getMaxRows:()=>maxMainRows,getMaxColumns:()=>maxMainColumns,
    insertRowsAfter:(_after,n)=>{maxMainRows+=n;},insertColumnsAfter:(_after,n)=>{maxMainColumns+=n;},
    getRange(row,col,numRows=1,numCols=1){return{
      getFormula:()=>row===9&&col===1?formulaAtA9:'',
      getDisplayValue:()=>String(cells.get(key(row,col))||''),
      getValues:()=>Array.from({length:numRows},(_,ri)=>Array.from({length:numCols},(_,ci)=>cells.get(key(row+ri,col+ci))??'')),
      getDisplayValues:()=>Array.from({length:numRows},(_,ri)=>Array.from({length:numCols},(_,ci)=>{
        const rr=row+ri,cc=col+ci;
        if(rr===9&&cc===1&&formulaAtA9)return '#REF!';
        const v=cells.get(key(rr,cc));return v instanceof Date?v.toISOString().slice(0,10):v==null?'':String(v);
      })),
      getDataValidations(){
        const matrix=Array.from({length:numRows},()=>Array(numCols).fill(null));
        strictCells.forEach(cell=>{
          if(row<=cell.row&&row+numRows>cell.row&&col<=cell.col&&col+numCols>cell.col)
            matrix[cell.row-row][cell.col-col]=`strict:${cell.row}:${cell.col}`;
        });
        return matrix;
      },
      clearDataValidations(){validationClearCount++;validationsActive=false;return this;},
      setDataValidations(matrix){
        if(matrix.flat().some(rule=>typeof rule==='string'&&rule.startsWith('strict:'))){
          validationsActive=true;validationRestoreCount++;
        }
        return this;
      },
      setNumberFormat(){return this;},
      setValues(matrix){
        const hitsStrictCell=strictCells.some(cell=>row<=cell.row&&row+numRows>cell.row&&col<=cell.col&&col+numCols>cell.col);
        if(validationsActive&&hitsStrictCell) throw new Error('validation rejected destination cell');
        const copy=Array.from(matrix,line=>Array.from(line));writes.push({sheet:'COMONDES',row,col,numRows,numCols,values:copy});
        copy.forEach((line,ri)=>line.forEach((v,ci)=>cells.set(key(row+ri,col+ci),v)));
        if(row===9&&col===1)formulaAtA9='';mainLastRow=Math.max(mainLastRow,row+copy.length-1);return this;}
    };}
  };
  const sourceValue=(rr,cc)=>rr===1?(headerRow[cc-1]??''):(sourceRows[rr-2]?.[cc-1]??'');
  const sourceSheet={
    getName:()=> 'CRM_COMMANDES',getLastRow:()=>sourceLastRow,getLastColumn:()=>sourceColumnCount,getMaxRows:()=>1000,getMaxColumns:()=>sourceColumnCount,
    getRange(row,col,numRows=1,numCols=1){return{
      getDisplayValue:()=>String(sourceValue(row,col)??''),
      getValues:()=>Array.from({length:numRows},(_,ri)=>Array.from({length:numCols},(_,ci)=>sourceValue(row+ri,col+ci))),
      getDisplayValues:()=>Array.from({length:numRows},(_,ri)=>Array.from({length:numCols},(_,ci)=>{
        const v=sourceValue(row+ri,col+ci);return v instanceof Date?v.toISOString().slice(0,10):v==null?'':String(v);
      }))
    };}
  };
  const ss={getSheetByName:name=>name==='CRM_COMMANDES'?sourceSheet:name==='COMONDES'?target:null,
    getSpreadsheetTimeZone:()=> 'Africa/Casablanca',toast(){},flush(){},
    insertSheet(){tabsCreated.push('insert');throw new Error('must not insert tabs');},
    deleteSheet(){tabsCreated.push('delete');throw new Error('must not delete tabs');}};
  const docProps={getProperty:k=>Object.prototype.hasOwnProperty.call(props,k)?props[k]:null,setProperty:(k,v)=>{props[k]=String(v);},deleteProperty:k=>{delete props[k];}};
  const context=vm.createContext({SpreadsheetApp:{getActiveSpreadsheet:()=>ss,flush(){}},
    PropertiesService:{getDocumentProperties:()=>docProps},
    Utilities:{parseDate:(v,_tz,fmt)=>{
      if(fmt==='yyyy-MM-dd')return new Date(v+'T00:00:00Z');
      const [day,month,year]=v.split('/');return new Date(`${year}-${month}-${day}T00:00:00Z`);
    }},
    Logger:{log(){} }});
  vm.runInContext(source,context,{filename:'Paraveda-CRM-Orders-ReadOnly.gs'});
  return{context,writes,props,cells,sourceSheet,target,tabsCreated,get formula(){return formulaAtA9;},
    get validationClearCount(){return validationClearCount;},get validationRestoreCount(){return validationRestoreCount;},
    setSourceRows(rows){sourceRows=rows;sourceLastRow=1+rows.length;}};
}
function expectCode(fn,code){let e;try{fn();}catch(err){e=err;}assert.ok(e,`expected PV_${code}`);assert.equal(e.message,`PV_${code}`);}

test('one manual function copies CRM_COMMANDES B:N into COMONDES A9:M without API, token, menus, triggers, or new tabs',()=>{
  const h=makeHarness();
  assert.equal(h.context.pvROCopyOrdersToMain(),1);
  assert.equal(h.writes.length,2);assert.equal(h.writes[0].sheet,'COMONDES');
  assert.equal(h.writes[0].row,9);assert.equal(h.writes[0].col,1);assert.equal(h.writes[0].numCols,13);
  assert.equal(h.writes[1].row,9);assert.equal(h.writes[1].col,16);assert.equal(h.writes[1].numCols,1);
  const out=h.writes[0].values[0];
  assert.equal(out[0].toISOString().slice(0,10),'2026-09-25');
  assert.equal(out[1].toISOString().slice(0,10),'2026-09-26');
  assert.equal(out[2],'Confirmé');assert.equal(out[3],"'=1+1");assert.equal(out[4],'00123');
  assert.equal(out[5],'Aicha');assert.equal(out[6],'612345678');assert.equal(out[9],2);assert.equal(out[10],145.5);
  assert.equal(out[11],'Produit A');assert.equal(out[12],'Livrée');
  assert.equal(h.writes[1].values[0][0],'Meryam');
  assert.equal(h.formula,'');assert.equal(h.props.pvro_copy_to_comondes_last_rows_v1,'1');
  assert.deepEqual(h.tabsCreated,[]);assert.equal(/UrlFetchApp|X-Sync-Token|createMenu|newTrigger/.test(source),false);
});

test('keeps each CRM agent aligned with its corresponding order row',()=>{
  const first=makeRow(1),second=makeRow(2);
  first[16]='Agent CRM A';second[16]='Agent CRM B';
  const h=makeHarness({sourceRows:[first,second]});
  assert.equal(h.context.pvROCopyOrdersToMain(),2);
  assert.equal(h.writes[1].col,16);
  assert.deepEqual(h.writes[1].values,[['Agent CRM A'],['Agent CRM B']]);
});

test('accepts CRM header labels that differ after the ID anchor',()=>{
  const sourceHeaders=[...SOURCE_HEADERS];
  sourceHeaders[1]='Créée le';sourceHeaders[2]='Confirmée le';sourceHeaders[3]='Statut commande';
  const h=makeHarness({sourceHeaders});
  assert.equal(h.context.pvROCopyOrdersToMain(),1);
  assert.equal(h.writes[0].values[0][0].toISOString().slice(0,10),'2026-09-25');
  assert.equal(h.writes[1].values[0][0],'Meryam');
});

test('finds source and destination AGENT fields by their headers, not assumed column letters',()=>{
  const sourceHeaders=[...SOURCE_HEADERS];sourceHeaders[16]='link';sourceHeaders[18]='agent';
  const targetHeaders=[...MAIN_HEADERS];targetHeaders[15]='LINK';targetHeaders[16]='AGENT';
  const row=makeRow(7);row[16]='';row[18]='Agent CRM S';
  const h=makeHarness({sourceRows:[row],sourceHeaders,targetHeaders});
  assert.equal(h.context.pvROCopyOrdersToMain(),1);
  assert.equal(h.writes[1].col,17);
  assert.deepEqual(h.writes[1].values,[['Agent CRM S']]);
});

test('clears a stale destination AGENT when the corresponding CRM row has no agent',()=>{
  const row=makeRow(9);row[16]='';
  const h=makeHarness({sourceRows:[row],existingTarget:{'9:16':'Outdated Agent'}});
  assert.equal(h.context.pvROCopyOrdersToMain(),1);
  assert.equal(h.cells.get('9:16'),'');
});

test('temporarily bypasses city and AGENT dropdowns, copies the CRM agent, then restores both rules',()=>{
  const rows=Array.from({length:10},(_,i)=>makeRow(i+1));
  const h=makeHarness({sourceRows:rows,rejectValidationAtH18:true,rejectValidationAtAgent:true});
  assert.equal(h.context.pvROCopyOrdersToMain(),10);
  assert.equal(h.writes.length,2);
  assert.equal(h.writes[0].values.length,10);
  assert.equal(h.cells.get('18:8'),'Casablanca');
  assert.equal(h.cells.get('9:16'),'Meryam');
  assert.equal(h.validationClearCount,2);
  assert.equal(h.validationRestoreCount,2);
});

test('uses the documented Q source field if CRM_COMMANDES omits the AGENT header',()=>{
  const sourceHeaders=[...SOURCE_HEADERS];sourceHeaders[16]='';
  const h=makeHarness({sourceHeaders});
  assert.equal(h.context.pvROCopyOrdersToMain(),1);
  assert.equal(h.writes[1].col,16);
  assert.equal(h.writes[1].values[0][0],'Meryam');
});

test('refuses to write if the documented source AGENT column is absent or ambiguous',()=>{
  const missing=makeHarness({sourceColumns:16});
  expectCode(()=>missing.context.pvROCopyOrdersToMain(),'CRM_AGENT_COLUMN_NOT_FOUND');
  assert.equal(missing.writes.length,0);
  const duplicateHeaders=[...SOURCE_HEADERS];duplicateHeaders[18]='agent';
  const duplicate=makeHarness({sourceHeaders:duplicateHeaders});
  expectCode(()=>duplicate.context.pvROCopyOrdersToMain(),'CRM_AGENT_HEADER_AMBIGUOUS');
  assert.equal(duplicate.writes.length,0);
});

test('refuses to write when COMONDES has no unique AGENT header beyond A:M',()=>{
  const missing=makeHarness({targetHeaders:MAIN_HEADERS.slice(0,15)});
  expectCode(()=>missing.context.pvROCopyOrdersToMain(),'AGENT_HEADER_NOT_FOUND');
  assert.equal(missing.writes.length,0);
  const duplicateHeaders=[...MAIN_HEADERS];duplicateHeaders[16]='AGENT';
  const duplicate=makeHarness({targetHeaders:duplicateHeaders});
  expectCode(()=>duplicate.context.pvROCopyOrdersToMain(),'AGENT_HEADER_AMBIGUOUS');
  assert.equal(duplicate.writes.length,0);
});

test('keeps the main tab unchanged if the CRM_COMMANDES source is empty',()=>{
  const h=makeHarness({sourceRows:[]});
  expectCode(()=>h.context.pvROCopyOrdersToMain(),'CRM_COMMANDES_HAS_NO_ORDERS');
  assert.equal(h.writes.length,0);assert.ok(h.formula.includes('IMPORTDATA'));assert.deepEqual(h.tabsCreated,[]);
});

test('refuses an unrelated source tab or mismatched main headers before writing',()=>{
  const wrongSource=makeHarness({sourceHeader:'dateCreation'});
  expectCode(()=>wrongSource.context.pvROCopyOrdersToMain(),'CRM_COMMANDES_HEADERS_NOT_MATCHED');
  assert.equal(wrongSource.writes.length,0);
  const wrongTarget=makeHarness({targetHeaders:['id','date','','','','','','','','','','','']});
  expectCode(()=>wrongTarget.context.pvROCopyOrdersToMain(),'COMONDES_HEADERS_NOT_MATCHED');
  assert.equal(wrongTarget.writes.length,0);
});

test('does not mistake old formulas/dropdown cells for order rows or block a valid source snapshot',()=>{
  const h=makeHarness({sourceRows:Array.from({length:3},(_,i)=>makeRow(i+1)),formula:'',existingTarget:{'40:2':'dropdown-chip'}});
  h.props.pvro_copy_to_comondes_last_rows_v1='100';
  assert.equal(h.context.pvROCopyOrdersToMain(),3);
  assert.equal(h.writes.length,2);
  assert.equal(h.writes[0].values.length,100);
  assert.equal(h.writes[1].values.length,100);
  assert.equal(h.writes[0].values[0][4],'00123');
  assert.equal(h.writes[1].values[0][0],'Meryam');
  assert.ok(h.writes[0].values.slice(3).every(row=>row.every(v=>v==='')));
  assert.ok(h.writes[1].values.slice(3).every(row=>row.every(v=>v==='')));
  assert.equal(h.props.pvro_copy_to_comondes_last_rows_v1,'3');
});

test('a shorter subsequent copy blanks only its previously managed A:M tail',()=>{
  const h=makeHarness({sourceRows:[makeRow(1),makeRow(2)]});
  assert.equal(h.context.pvROCopyOrdersToMain(),2);
  h.writes.length=0;h.setSourceRows([makeRow(1)]);
  assert.equal(h.context.pvROCopyOrdersToMain(),1);
  assert.equal(h.writes.length,2);assert.equal(h.writes[0].values.length,2);assert.equal(h.writes[1].values.length,2);
  assert.ok(h.writes[0].values[1].every(v=>v===''));
  assert.equal(h.writes[1].values[1][0],'');
  assert.equal(h.props.pvro_copy_to_comondes_last_rows_v1,'1');
});
