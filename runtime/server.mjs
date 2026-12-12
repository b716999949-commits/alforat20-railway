import http from 'node:http';
import { DatabaseSync, backup } from 'node:sqlite';
import { createReadStream, existsSync, mkdirSync, statSync, realpathSync, mkdtempSync, rmSync, chmodSync, renameSync, readdirSync, statfsSync, readFileSync } from 'node:fs';
import { dirname, resolve, join, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import {securityHeaders, createGate, clientIP, bodyLimit, reject, release} from './security.mjs';
import {backupManager} from './backups.mjs';
import worker, {currentSession} from './worker.mjs';
import {initV5,createV5} from './v5.mjs';
import {initV6,createV6} from './v6.mjs';

const root = dirname(fileURLToPath(import.meta.url));
const publicDir = realpathSync(join(root,'public'));
const railway = Boolean(process.env.RAILWAY_ENVIRONMENT || process.env.RAILWAY_PROJECT_ID);
const volume = process.env.RAILWAY_VOLUME_MOUNT_PATH || (railway ? '/data' : join(root,'local-data'));
const dbPath = resolve(process.env.FURAT_DB_PATH || join(volume,'alfurat-v3.sqlite3'));
if (railway && (!existsSync(volume) || !dbPath.startsWith(resolve(volume)+sep))) throw Error('Mount persistent Railway volume at /data; keep FURAT_DB_PATH on this volume.');
if (railway && (!process.env.ADMIN_PASSWORD || process.env.ADMIN_PASSWORD.length < 20)) throw Error('Set ADMIN_PASSWORD to at least 20 characters in Railway Variables.');
mkdirSync(dirname(dbPath),{recursive:true,mode:0o700});
const existed = existsSync(dbPath);
const sqlite = new DatabaseSync(dbPath);
sqlite.exec('PRAGMA foreign_keys=ON; PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000;');
// Preserve a consistent pre-upgrade copy once; never overwrite an existing backup.
if(existed && !sqlite.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='v4_design'").get()){
  const prior=join(dirname(dbPath),'alfurat-v3-before-v4.sqlite3');
  if(!existsSync(prior)){
    const tmp=prior+'.tmp'; rmSync(tmp,{force:true});
    try {sqlite.exec('VACUUM INTO '+"'"+tmp.replaceAll("'","''")+"'"); chmodSync(tmp,0o600); renameSync(tmp,prior);}
    catch(e){rmSync(tmp,{force:true});throw Error('Pre-upgrade backup failed; existing data was not migrated');}
  }
}

const backups=backupManager(sqlite,dbPath);
if(existed)await backups.save('before-v7.sqlite3');

const normalize = value => value instanceof ArrayBuffer ? new Uint8Array(value) : typeof value==='boolean' ? Number(value) : value;
class Statement {
  constructor(sql,args=[]) { this.sql=sql; this.args=args; }
  bind(...args) { return new Statement(this.sql,args); }
  first() { return sqlite.prepare(this.sql).get(...this.args.map(normalize)) ?? null; }
  all() { return {results:sqlite.prepare(this.sql).all(...this.args.map(normalize)),success:true}; }
  run() { const result=sqlite.prepare(this.sql).run(...this.args.map(normalize)); return {success:true,meta:{changes:Number(result.changes),last_row_id:Number(result.lastInsertRowid)}}; }
}
const DB={prepare:sql=>new Statement(sql),batch(statements){sqlite.exec('BEGIN IMMEDIATE');try{const results=statements.map(statement=>statement.run());sqlite.exec('COMMIT');return results;}catch(e){sqlite.exec('ROLLBACK');throw e;}}};
// Initialize once before accepting traffic. SQLite executes the original worker seed transaction.
const types={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg','.mp4':'video/mp4','.webmanifest':'application/manifest+json; charset=utf-8','.ico':'image/x-icon'};
const pages={'/':'index.html','/admin':'admin.html','/account':'account.html','/access':'access.html','/services':'services.html','/compare':'compare.html','/policies':'policies.html'};
const ASSETS={async fetch(req){
  if (!['GET','HEAD'].includes(req.method)) return new Response('Method not allowed',{status:405});
  let urlPath;try{urlPath=decodeURIComponent(new URL(req.url).pathname);}catch{return new Response('Bad request',{status:400});}
  if(urlPath.includes('\0')||urlPath.includes('\\')||urlPath.split('/').some(p=>p==='..'||p.startsWith('.'))) return new Response('Not found',{status:404});
  const adminAliases={'/pro':'/admin#ops-overview','/max':'/admin#branch-stock','/pro.html':'/admin#ops-overview','/max.html':'/admin#branch-stock','/admin.html':'/admin','/static/admin.html':'/admin'};
  if(urlPath==='/access'&&new URL(req.url).searchParams.get('mode')==='owner')return new Response(null,{status:302,headers:{Location:'/admin','Cache-Control':'no-store'}});
  if(Object.hasOwn(adminAliases,urlPath))return new Response(null,{status:302,headers:{Location:adminAliases[urlPath],'Cache-Control':'no-store'}});
  const relative=pages[urlPath] ?? urlPath.replace(/^\/+/, '');
  const file=resolve(publicDir,relative);
  if(!file.startsWith(publicDir+sep)||!existsSync(file)||!statSync(file).isFile()||!realpathSync(file).startsWith(publicDir+sep)) return new Response('Not found',{status:404});
  const size=statSync(file).size;
  const headers=new Headers({'Content-Type':types[extname(file)]||'application/octet-stream','Content-Length':String(size),'X-Content-Type-Options':'nosniff','Cache-Control':/\.(html|js|css|webmanifest)$/.test(file)?'no-cache':'public, max-age=86400','Accept-Ranges':'bytes'});
  if(urlPath==='/admin'||urlPath==='/access'||/^\/static\/(?:unified-admin|admin|v4-admin|v5-pro|v6-admin|access|signout)\.(?:js|css)$/.test(urlPath))headers.set('Cache-Control','no-store');
  let start=0,end=size-1,status=200;
  const range=req.headers.get('range');
  if(range && size>0){const m=range.match(/^bytes=(\d*)-(\d*)$/);if(!m||(!m[1]&&!m[2]))return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});if(!m[1]){const suffix=Number(m[2]);start=Math.max(0,size-suffix);}else{start=Number(m[1]);if(m[2])end=Math.min(size-1,Number(m[2]));}if(!Number.isSafeInteger(start)||!Number.isSafeInteger(end)||start<0||start>end||start>=size)return new Response(null,{status:416,headers:{'Content-Range':`bytes */${size}`}});status=206;headers.set('Content-Range',`bytes ${start}-${end}/${size}`);headers.set('Content-Length',String(end-start+1));}
  return new Response(req.method==='HEAD'||size===0?null:Readable.toWeb(createReadStream(file,{start,end})),{status,headers});
}};
const env={DB,ASSETS,ADMIN_PASSWORD:process.env.ADMIN_PASSWORD};
sqlite.exec('CREATE TABLE IF NOT EXISTS order_requests (id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, response TEXT NOT NULL, created INTEGER NOT NULL)');
const boot=await worker.fetch(new Request('http://localhost/api/catalog'),env);
if(!boot.ok)throw Error('Database initialization failed');
function backupAt(file){const tmp=file+'.tmp';rmSync(tmp,{force:true});try{sqlite.exec('VACUUM INTO '+"'"+tmp.replaceAll("'","''")+"'");chmodSync(tmp,0o600);renameSync(tmp,file)}catch(e){rmSync(tmp,{force:true});throw e}}
if(existed&&!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='v5_config'").get()){
  const file=join(dirname(dbPath),'alfurat-before-v5.sqlite3');if(!existsSync(file))backupAt(file);
}
initV5(sqlite);
const v5=createV5(sqlite,env,currentSession);
if(existed&&!sqlite.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='v6_settings'").get()){
 const file=join(dirname(dbPath),'alfurat-before-v6.sqlite3');if(!existsSync(file))backupAt(file);
}
initV6(sqlite);const v6=createV6(sqlite,env,currentSession);
// Verified asynchronous backups do not block the event loop.
const timer=setInterval(()=>backups.daily(),3600000);timer.unref();
await backups.daily();
sqlite.exec('CREATE INDEX IF NOT EXISTS idx_sessions_expiry ON login_sessions(expires); CREATE INDEX IF NOT EXISTS idx_orders_customer_created ON orders(customer_id,created_at); CREATE INDEX IF NOT EXISTS idx_orders_status_created ON orders(status,created_at); CREATE INDEX IF NOT EXISTS idx_v6_stock_product ON v6_stock(product_id);');
const htmlEsc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pageTemplate=readFileSync(join(publicDir,'product.html'),'utf8');
const customTemplate=readFileSync(join(publicDir,'custom.html'),'utf8');
const publicOrigin=process.env.RAILWAY_PUBLIC_DOMAIN?'https://'+process.env.RAILWAY_PUBLIC_DOMAIN:'https://alfurat-mobile-v2-production.up.railway.app';

const hostFromEnv=process.env.RAILWAY_PUBLIC_DOMAIN;
const gate=createGate();
let active=0,authActive=0,bufferedBytes=0,stopping=false;
const counters={requests:0,throttled:0,errors:0};
const publicCache=new Map();
const publicPaths=new Set(['/api/catalog','/api/v5/public','/api/v6/public']);
const server=http.createServer({maxHeaderSize:16384,headersTimeout:10000,requestTimeout:30000,connectionsCheckingInterval:1000},async (incoming,outgoing)=>{
  securityHeaders(outgoing,railway);
  counters.requests++;
  let slot=false,authSlot=false,heldBytes=0;
  const free=()=>{if(slot){active--;slot=false;}if(authSlot){authActive--;authSlot=false;}};
  outgoing.once('close',free);outgoing.once('finish',free);
  try {
    const host=incoming.headers.host||'localhost';
    if(!/^[A-Za-z0-9.\-]+(?::\d{1,5})?$/.test(host)) {outgoing.writeHead(400);outgoing.end('Bad request');return;}
    const scheme=railway?'https':'http';
    const url=new URL(incoming.url||'/',`${scheme}://${host}`);
    if(url.host!==host || url.protocol!==scheme+':'){outgoing.writeHead(400);outgoing.end('Bad request');return;}
    if(url.pathname==='/health'){
      if(stopping)return reject(outgoing,503,'الخادم يعيد التشغيل',5);
      sqlite.prepare('SELECT 1').get();outgoing.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});outgoing.end(JSON.stringify({status:'ok',version:release}));return;
    }
    if(hostFromEnv&&host!==hostFromEnv)return reject(outgoing,400,'عنوان غير مسموح');
    if(stopping||active>=64){counters.throttled++;return reject(outgoing,503,'المتجر مشغول، حاول بعد لحظات',5);}
    const ip=clientIP(incoming,railway),isApi=url.pathname.startsWith('/api/');
    if(isApi&&!gate.take('api:'+ip,120,60000)){counters.throttled++;return reject(outgoing,429,'طلبات كثيرة، حاول بعد قليل',30);}
    const authRequest=url.pathname.startsWith('/api/auth/')||url.pathname==='/api/v5/staff/login';
    if(authRequest&&(!gate.take('auth:'+ip,20,900000)||authActive>=4)){
      counters.throttled++;return reject(outgoing,429,'محاولات دخول كثيرة، حاول لاحقاً',60);
    }
    if(authRequest){authActive++;authSlot=true;}
    active++;slot=true;
    if(incoming.method==='GET'&&publicPaths.has(url.pathname)){
      const hit=publicCache.get(url.pathname);
      if(hit&&hit.expires>Date.now()){outgoing.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});outgoing.end(hit.body);return;}
    }
    const headers=new Headers();
    for(const [k,v] of Object.entries(incoming.headers))if(v!==undefined&&!['connection','transfer-encoding','upgrade','expect','cf-connecting-ip','oai-authenticated-user-id','oai-authenticated-user-email'].includes(k))headers.set(k,Array.isArray(v)?v.join(', '):v);
    // Railway edge supplies the forwarding chain; use its rightmost entry, not client-controlled leftmost values.
    headers.set('CF-Connecting-IP',ip);
    const method=incoming.method||'GET';
    if(method==='GET'||method==='HEAD'){
      if(url.pathname==='/robots.txt'){outgoing.writeHead(200,{'Content-Type':'text/plain; charset=utf-8'});outgoing.end('User-agent: *\nDisallow: /admin\nDisallow: /pro\nDisallow: /max\nDisallow: /account\nDisallow: /api/\nSitemap: '+publicOrigin+'/sitemap.xml\n');return;}
      if(url.pathname==='/sitemap.xml'){const urls=['/','/policies',...sqlite.prepare('SELECT slug FROM v5_pages WHERE published=1').all().map(p=>'/p/'+encodeURIComponent(p.slug)),...sqlite.prepare('SELECT id FROM products').all().map(p=>'/product/'+encodeURIComponent(p.id))];outgoing.writeHead(200,{'Content-Type':'application/xml; charset=utf-8'});outgoing.end('<?xml version="1.0" encoding="UTF-8"?><urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">'+urls.map(p=>'<url><loc>'+htmlEsc(publicOrigin+p)+'</loc></url>').join('')+'</urlset>');return;}
      const custom=url.pathname.match(/^\/p\/([a-z0-9][a-z0-9-]{1,59})$/);if(custom){const p=sqlite.prepare('SELECT title,content FROM v5_pages WHERE slug=? AND published=1').get(custom[1]);if(!p){outgoing.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});outgoing.end('الصفحة غير موجودة');return}const content=customTemplate.replaceAll('%%TITLE%%',htmlEsc(p.title)).replaceAll('%%DESCRIPTION%%',htmlEsc(p.content.slice(0,180))).replaceAll('%%CANONICAL%%',htmlEsc(publicOrigin+url.pathname)).replace('%%CONTENT%%',htmlEsc(p.content));outgoing.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});outgoing.end(method==='HEAD'?'':content);return;}
      const match=url.pathname.match(/^\/product\/([A-Za-z0-9_-]{1,100})$/);if(match){const p=sqlite.prepare('SELECT id,name,description,price,image_url FROM products WHERE id=?').get(match[1]);if(!p){outgoing.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});outgoing.end('المنتج غير موجود');return;}const content=pageTemplate.replaceAll('%%TITLE%%',htmlEsc(p.name)).replaceAll('%%DESCRIPTION%%',htmlEsc(p.description.slice(0,220))).replaceAll('%%CANONICAL%%',htmlEsc(publicOrigin+url.pathname));outgoing.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-cache','X-Content-Type-Options':'nosniff'});outgoing.end(method==='HEAD'?'':content);return;}
    }
    let body;
    if(!['GET','HEAD'].includes(method)){
      if(isApi&&(!headers.get('content-type')?.startsWith('application/json')||headers.get('origin')!==url.origin||headers.get('sec-fetch-site')==='cross-site'))return reject(outgoing,403,'مصدر الطلب غير مسموح');
      if(['/api/admin/upload','/api/admin/import','/api/v5/customer/proof'].includes(url.pathname)){
        const session=await currentSession(new Request(url,{headers}),env);
        const expected=url.pathname==='/api/v5/customer/proof'?'customer':'admin';
        if(session?.role!==expected)return reject(outgoing,401,'تسجيل الدخول مطلوب');
      }
      const MAX=bodyLimit(url.pathname);let length=0;const chunks=[];
      if(Number(incoming.headers['content-length'])>MAX){return reject(outgoing,413,'حجم الطلب أكبر من الحد المسموح');}
      for await (const chunk of incoming){length+=chunk.length;if(length>MAX){return reject(outgoing,413,'حجم الطلب أكبر من الحد المسموح');}if(bufferedBytes+chunk.length>16*1024*1024)return reject(outgoing,503,'الرفع مشغول، حاول بعد لحظات',5);bufferedBytes+=chunk.length;heldBytes+=chunk.length;chunks.push(chunk);}body=Buffer.concat(chunks);
    }
    if(url.pathname==='/api/admin/security'&&method==='GET'){
      const owner=await currentSession(new Request(url,{headers}),env);
      if(owner?.role!=='admin')return reject(outgoing,401,'دخول المدير مطلوب');
      outgoing.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'});
      outgoing.end(JSON.stringify({release,active,counters,backup:backups.state,storage:'local-volume',databaseCheck:sqlite.prepare('PRAGMA quick_check').get().quick_check}));return;
    }
    if(url.pathname==='/api/admin/backup' && method==='GET'){
      const auth=await worker.fetch(new Request(new URL('/api/admin/me',url),{headers}),env);
      if(!auth.ok){outgoing.writeHead(auth.status,{'Content-Type':'application/json','Cache-Control':'no-store'});outgoing.end(await auth.text());return;}
      if(headers.get('sec-fetch-site')==='cross-site'){outgoing.writeHead(403);outgoing.end();return;}
      if(!gate.take('backup:'+ip,1,60000))return reject(outgoing,429,'انتظر دقيقة قبل نسخة أخرى',60);
      const temp=mkdtempSync(join(tmpdir(),'furat-backup-')); const file=join(temp,'store.sqlite3');
      try{await backup(sqlite,file);chmodSync(file,0o600);
        const stream=createReadStream(file); const clean=()=>rmSync(temp,{recursive:true,force:true});
        outgoing.on('close',()=>{stream.destroy();clean();});stream.on('error',()=>{clean();outgoing.destroy();});
        outgoing.writeHead(200,{'Content-Type':'application/octet-stream','Content-Disposition':'attachment; filename="alfurat-backup-'+new Date().toISOString().slice(0,10)+'.sqlite3"','Content-Length':statSync(file).size,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});stream.pipe(outgoing);return;
      }catch(e){rmSync(temp,{recursive:true,force:true});throw e;}
    }
    const request=new Request(url,{method,headers,body});
    let response=url.pathname.startsWith('/api/v6/')?await v6.handle(request):url.pathname.startsWith('/api/v5/')?await v5.handle(request):await worker.fetch(request,env);
    if(response.ok&&url.pathname.startsWith('/api/admin/')&&!['GET','HEAD'].includes(method)){try{const session=await currentSession(request,env);if(session?.role==='admin')v5.audit('owner',method,url.pathname.slice(0,200))}catch{}}

    if(!['GET','HEAD'].includes(method))publicCache.clear();
    if(method==='GET'&&publicPaths.has(url.pathname)&&response.ok){
      const data=await response.text();
      if(Buffer.byteLength(data)<=1024*1024)publicCache.set(url.pathname,{body:data,expires:Date.now()+2000});
      response=new Response(data,{status:response.status,headers:response.headers});
    }
    const resultHeaders=Object.fromEntries(response.headers);resultHeaders['x-content-type-options']='nosniff';
    if(response.headers.getSetCookie().length)resultHeaders['set-cookie']=response.headers.getSetCookie();
    if(url.pathname.startsWith('/api/')) resultHeaders['cache-control']='no-store';
    outgoing.writeHead(response.status,resultHeaders);
    if(!response.body||method==='HEAD'){outgoing.end();return;}
    const stream=Readable.fromWeb(response.body);outgoing.once('close',()=>stream.destroy());stream.on('error',()=>outgoing.destroy()).pipe(outgoing);
  }catch(error){counters.errors++;console.error('Request error:',error.message);if(!outgoing.headersSent)outgoing.writeHead(500,{'Content-Type':'application/json','Cache-Control':'no-store'});outgoing.end(JSON.stringify({detail:'تعذر إكمال الطلب'}));}finally{bufferedBytes-=heldBytes;}
});
server.keepAliveTimeout=5000;
server.maxRequestsPerSocket=100;
server.maxHeadersCount=80;
server.maxConnections=256;
server.setTimeout(30000,socket=>socket.destroy());
server.listen(Number(process.env.PORT||8080),'0.0.0.0',()=>console.log('Alfurat store is ready'));
for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{
  if(stopping)return;stopping=true;clearInterval(timer);
  server.close(()=>{sqlite.close();process.exit(0);});
  setTimeout(()=>{server.closeAllConnections();},10000).unref();
});
