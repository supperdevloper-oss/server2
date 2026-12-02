import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {getPHPLoaderModule} from '@php-wasm/node-8-3';
import {PHP, loadPHPRuntime, setPhpIniEntries} from '@php-wasm/universal';
import {makeFixtures, demoCarrier} from './fixtures.mjs';

const here=fileURLToPath(new URL('.',import.meta.url));
export async function createDemo({restricted=true,showcase=false}={}) {
  const {api,assets}=JSON.parse(execFileSync('python3',[here+'prepare.py'],{encoding:'utf8',maxBuffer:16*1024*1024}));
  const files=new Map(Object.entries(assets).map(([n,b])=>['/app/'+n,Buffer.from(b,'base64')]));
  files.set('/app/',files.get('/app/index.html'));
  files.set('/',readFileSync(here+'index.html'));
  const php=new PHP(await loadPHPRuntime(await getPHPLoaderModule()));
  // Volatile WASM filesystem only: do NOT mount the repo, local PHP files, or
  // any hosting directory. Only the fixed script path below can be executed.
  // PHP-WASM needs its own virtual bootstrap in /internal. The domain parent
  // and the old private state path are still outside open_basedir, like the host.
  await setPhpIniEntries(php,{...(restricted?{open_basedir:'/demo:/internal'}:{}),allow_url_fopen:'0',allow_url_include:'0',disable_functions:'curl_exec,curl_multi_exec,fsockopen,pfsockopen,stream_socket_client,proc_open,popen,exec,shell_exec,system,passthru'});
  php.mkdir('/demo');php.writeFile('/demo/api.php',api);
  const accounts=JSON.parse(readFileSync(here+'accounts.json','utf8'));
  const fixtures=makeFixtures(accounts,showcase);
  php.writeFile('/demo/crm_data.json',JSON.stringify(fixtures));
  php.writeFile('/demo/.demo-carrier.json',JSON.stringify(demoCarrier(fixtures.paraveda_orders_v5.d,showcase)));
  php.writeFile('/demo/digylog_cfg.json',JSON.stringify({token:'fixture-not-a-real-key',stores:{[accounts[1].agent]:'Atelier A','Atelier Démo B':'Atelier B'}}));
  php.writeFile('/demo/.demo-routing.json',JSON.stringify({key:'fixture-not-a-real-key',
    '/stores':[200,['Inove-shop-ND','Inove-shop-SM','agent-10','Slim-Bio-HJ','Slim-Bio-MR','Atelier A','Atelier B'].map(name=>({name}))],
    '/networks':[200,[{id:1,name:'Réseau Démo'}]]}));
  // Fixtures already use current pricing. Do not run historical price migrations on them.
  for(const n of ['.city-price-cut-20261028.done','.commission-cut-20261028.done'])php.writeFile('/demo/'+n,'demo');
  if(showcase) await seedHistoricalReceipt(php,fixtures);
  return {files,php};
}

// One historical receipt for the no-file demonstration. All of this happens at
// startup in the new, offline WASM FS, using the synthetic transport ONLY.
// Stage one fixture row, mint its regular receipt, pause, and restore the full
// showcase with just that row's Tracking missing. No seed handler is exposed.
async function seedHistoricalReceipt(php,fixtures) {
  const k='paraveda_orders_v5',id=1034,rows=fixtures[k].d,source=rows.find(o=>o.id===id);
  const o={...source,agent:'Meryam',telephone:'0600000000',statut:'Confirmé',originLead:'Leader',livraison:'',tracking:''};
  php.writeFile('/demo/crm_data.json',JSON.stringify({...fixtures,[k]:{t:fixtures[k].t,d:[o]}}));
  const op=async (name,opts={})=>{
    const r=await php.run({scriptPath:'/demo/api.php',method:'POST',relativeUri:'/api.php',headers:{'Content-Type':'application/json','X-Sync-Token':'paraveda-preview-only','Sec-Fetch-Site':'same-origin'},
      body:Buffer.from(JSON.stringify({action:'digylog_route_settings',adminId:9001,op:name,ownerCode:'preview-owner-code-only',...opts}))});
    if(r.httpStatusCode!==200||!r.json.ok)throw new Error('Cannot initialize historical fixture');return r.json;
  };
  await op('enable',{scope:'all-ready-v3',stores:{},network:1,revision:''});await op('pause',{revision:(await op('get')).revision});
  const stored=JSON.parse(php.readFileAsText('/demo/crm_data.json'))[k];
  if(stored.d.length!==1||stored.d[0].tracking!=='DEMO-NEW-'+id)throw new Error('Missing synthetic receipt');
  fixtures[k]={t:Math.max(Date.now(),stored.t+1),d:rows.map(r=>r.id===id?{...stored.d[0],livraison:'Retour',tracking:''}:r)};
  php.writeFile('/demo/crm_data.json',JSON.stringify(fixtures));
}
