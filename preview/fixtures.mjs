// No production snapshots or backups. Deterministic IDs and relative dates
// let desktop and phone exercise the same date, one-page agent list and role filters.
export function makeFixtures(accounts,showcase=false) {
  const now=Date.now(), day=n=>new Date(now-n*864e5).toLocaleDateString('sv-SE',{timeZone:'Africa/Casablanca'});
  const agents=[accounts[1].agent,'Atelier Démo B'];
  const products=[['Carnet Démo',95],['Coffret Démo',160],['Sac Démo',120]];
  const cities=['Casablanca','Rabat','Tanger'];
  const rows=Array.from({length:36}, (_,i)=>{
    const id=1001+i, [produit,prix]=products[i%3], confirmed=i%5!==4, dateCreation=day(i%8);
    return {id,idCmd:`DEMO-${id}`,nom:`Client Démo ${String(i+1).padStart(2,'0')}`,
      agent:agents[i<28?0:1],produit,prix,qte:1,ville:cities[i%3],adresse:'عنوان تجريبي فقط',
      telephone:'',originLead:['Facebook','Appel','TikTok'][i%3],statut:confirmed?'Confirmé':'Appel-1',
      livraison:!confirmed?'':['Livrée','Expédier vers','Retour',''][i%4],tracking:confirmed&&i%4!==3?`DEMO-${id}`:'',
      dateCreation,dateConfirmation:confirmed?dateCreation:'',_u:now-i,commission:20};
  });
  // Fictional accounts representing the five requested desks; keep the existing 36-row demo.
  const desks=['Nadia','Somia','Hafida','Hajar','Meryam'];
  for(const o of rows) if (!o.tracking) o.telephone='0600000000'; // fake transport exclusively
  rows[34].agent='Nadia'; // #1035 is an Appel-1 suitable for a confirmation demo
  if(showcase){
    // Four fictitious, already-published table rows: enable once, don't edit any row.
    desks[1]='somiya';
    rows[34].telephone='0600000035';rows[35].telephone='0600000036'; // synthetic phone import example only
    for(const o of rows)if(o.statut==='Confirmé'&&!o.tracking&&!o.livraison)o.originLead='';
    ['Meryam','Hafida','somiya','Nadia'].forEach((agent,i)=>Object.assign(rows[28+i],{
      idCmd:'1',agent,statut:'Confirmé',tracking:'',livraison:'',originLead:'Leader',telephone:'0600000000',prix:i===1?250:190,qte:i===1?2:1
    }));
    // Exactly one 25-parcel Suivie sweep in the shared showcase. Display IDs
    // are NOT parcel codes. Keep the sender, receipt and phone examples blank.
    for(const o of rows)if(o.tracking)o.idCmd=`CMD-${o.id}`;
    for(const o of rows.slice(0,28).filter(o=>!o.tracking).slice(0,7))o.tracking=`COLIS-${o.id}`;
    // More than 100 synthetic agent orders verify one continuous list. Older,
    // unsubmitted fixtures keep the 36 published orders and carrier examples unchanged.
    for(let i=0;i<75;i++)rows.push({...rows[0],id:2001+i,idCmd:`DRAFT-${i+1}`,nom:`Brouillon Démo ${i+1}`,
      dateCreation:day(14),dateConfirmation:'',statut:'',livraison:'',tracking:'',telephone:'',_d:1});
  }
  const demoUsers=desks.map((agent,i)=>({id:9010+i,role:'user',username:'demo-desk-'+(i+1),password:'preview-only',agent}));
  const data={paraveda_users_v1:[...accounts,...demoUsers], paraveda_orders_v5:rows,paraveda_agent_names_v1:agents,
    paraveda_catalog_v1:products.map(([nom,prix])=>({nom,prix})),paraveda_villes_v2:cities.map(nom=>({nom,prix:20})),
    paraveda_history_v1:[],paraveda_worktimes_v1:[],paraveda_adspend_v1:[],paraveda_chat_v1:[],
    paraveda_perfrows_v1:[],paraveda_livraison_v1:[],paraveda_remarques_v1:[],paraveda_avances_v1:[],
    paraveda_returns_v1:[],paraveda_return_audit_v1:[],custom_sheets_v1:{},'sheet_pièce':[]};
  return Object.fromEntries(Object.entries(data).map(([key,d])=>[key,{t:now,d}]));
}

// Transport fixtures only: the demo still goes through the real PHP auth,
// order lookup, history parser and projection. No network or carrier account.
export function demoCarrier(rows,showcase=false) {
  const routes={};
  for(const row of rows.filter(o=>o.tracking)) {
    const tracking=row.tracking, [status,hub]=row.id%3===0 ? ['Retournée','Hub Rabat'] :
      row.id%3===1 ? ['En cours de livraison','Hub Tanger'] : [showcase?'Livrée *':'Livrée','Hub Casablanca'];
    const date=n=>new Date(Date.now()-n*864e5).toISOString().slice(0,10);
    routes[`/order/${tracking}/infos`]=[200,{traking:tracking,status,updatedAt:date(0)}];
    routes[`/historics?trackings=${tracking}`]=[200,{[tracking]:tracking.startsWith('COLIS-')?[]:[
      {type:'Changement Status','new value':'Reçu',date:date(2),location:'Hub Démo'},
      {type:'Changement Status','new value':'En transit',date:date(1),location:hub},
      {type:'Changement Status','new value':status,date:date(0),location:hub}
    ]}];
    if(showcase && tracking==='DEMO-1022') { // synthetic example for the one-parcel check
      const day=date(1);routes[`/order/${tracking}/infos`]=[200,{status:'Livrée *',updatedAt:day+'T01:18:25Z'}];
      routes[`/historics?trackings=${tracking}`]=[200,{[tracking]:[
        {type:'Changement Status',date:day+'T10:02:09Z','new value':'Livrée *',location:'Livrée au client'},
        {type:'Changement Status',date:day+'T09:53:02Z','new value':'Confirmé par livreur *'}]}];
    }
  }
  return routes;
}
