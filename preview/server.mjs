import {createServer} from 'node:http';
import {readFileSync} from 'node:fs';
import {extname} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createDemo} from './runtime.mjs';

const {files,php}=await createDemo({showcase:true});
const phoneExample=JSON.stringify(JSON.parse(readFileSync(new URL('./phone-example.json',import.meta.url))));
const mime={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.json':'application/json',
  '.css':'text/css','.wasm':'application/wasm','.png':'image/png'};
const actions=new Set(['ping','add_agent','remove_agent','quick_order','returns_list','returns_scan','returns_control','returns_restock','digylog_order_status','digylog_route_settings','digylog_route_work','digylog_suivie']);
const sendError=(res,status,msg)=>{res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false,err:msg}))};
let inFlight=0;
const server=createServer(async (req,res)=>{
  res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Referrer-Policy','same-origin');res.setHeader('X-Robots-Tag','noindex, nofollow');
  res.setHeader('Content-Security-Policy',"default-src 'self'; script-src 'self' 'unsafe-inline' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'self'");
  try {
    const url=new URL(req.url,'http://preview.invalid');
    if(url.pathname!=='/app/api.php') {
      if(req.method!=='GET'&&req.method!=='HEAD')return sendError(res,405,'method');
      const file=files.get(url.pathname); if(!file)return sendError(res,404,'not-found');
      res.writeHead(200,{'Content-Type':mime[extname(url.pathname)||'.html'],'Content-Length':file.length});
      return res.end(req.method==='HEAD'?undefined:file);
    }
    if(!['GET','POST'].includes(req.method))return sendError(res,405,'method');
    if(inFlight>=24)return sendError(res,429,'busy');
    inFlight++;
    try {
      // No webhooks, push subscriptions, restores, real carrier calls, etc.
      for(const k of url.searchParams.keys())if(url.searchParams.getAll(k).length!==1||!['_','t','token','action','export','tracking-fill','suivie'].includes(k))return sendError(res,400,'preview-query');
      if(url.searchParams.has('action')&&url.searchParams.get('action')!=='boutique_names')return sendError(res,400,'preview-action');
      if(url.searchParams.has('export')&&!['adspend','perf','orders','version'].includes(url.searchParams.get('export')))return sendError(res,400,'preview-export');
      let body;
      if(req.method==='POST') {
        if(!req.headers['content-type']?.startsWith('application/json'))return sendError(res,415,'json-required');
        const chunks=[];let bytes=0;
        for await(const part of req){bytes+=part.length;if(bytes>1024*1024)return sendError(res,413,'too-large');chunks.push(part)}
        body=Buffer.concat(chunks);let parsed;try{parsed=JSON.parse(body.toString('utf8'))}catch{return sendError(res,400,'bad-json')}
        if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))return sendError(res,400,'bad-body');
        if((parsed.op==='phone-preview'||parsed.op==='phone-apply'||Object.hasOwn(parsed,'phones')) &&
           (parsed.ownerCode!=='preview-owner-code-only'||JSON.stringify(parsed.phones)!==phoneExample))return sendError(res,403,'demo-example-only');
        if(parsed.action==='digylog_suivie' && (parsed.apiToken||('ownerCode' in parsed && parsed.ownerCode!=='preview-owner-code-only')||(parsed.op==='one'&&parsed.tracking!=='DEMO-1022')))return sendError(res,403,'demo-example-only');
        if(parsed.action&&!actions.has(parsed.action))return sendError(res,400,'preview-action');
      } else if(!req.headers['if-none-match']&&!url.searchParams.has('action')&&req.headers.referer) {
        const ref=new URL(req.headers.referer,'http://preview.invalid');if(ref.searchParams.get('slow')==='1')await wait(3500);
      }
      const headers={};
      for(const k of ['content-type','x-sync-token','if-none-match','sec-fetch-site'])if(typeof req.headers[k]==='string')headers[k]=req.headers[k];
      const result=await php.run({scriptPath:'/demo/api.php',relativeUri:'/api.php'+url.search,method:req.method,headers,body});
      // Forward only the same-origin snapshot protocol, no PHP source or diagnostics.
      for(const k of ['content-type','etag','x-crm-time','x-crm-date','x-pv-digylog','x-pv-route-version','x-pv-route-hold','content-disposition'])if(result.headers[k]?.[0])res.setHeader(k,result.headers[k][0]);
      res.writeHead(result.httpStatusCode);res.end(result.bytes);
    } finally {inFlight--;}
  } catch {
    if(!res.headersSent)sendError(res,500,'preview-error');else res.end();
  }
});
server.requestTimeout=30000;server.headersTimeout=20000;
server.listen(Number(process.env.PORT||4173),'0.0.0.0',()=>console.log('CRM preview ready — PHP 8.3, synthetic in-memory store.'));
