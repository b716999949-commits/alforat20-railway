import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {DatabaseSync} from 'node:sqlite';
import {randomUUID,randomBytes,pbkdf2Sync} from 'node:crypto';
import {createGate,bodyLimit} from '../security.mjs';
const root=resolve(import.meta.dirname,'..'), password='Isolated-Test-Only-'+randomUUID();
const dir=mkdtempSync(join(tmpdir(),'alfurat-test-')), dbPath=join(dir,'store.sqlite3');
let proc,log='',db;
const base='http://127.0.0.1:18470';
async function start(){proc=spawn(process.execPath,['server.mjs'],{cwd:root,env:{...process.env,PORT:'18470',FURAT_DB_PATH:dbPath,ADMIN_PASSWORD:password}});proc.stdout.on('data',b=>log+=b);proc.stderr.on('data',b=>log+=b);for(let i=0;i<150;i++){try{if((await fetch(base+'/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,40));}throw Error(log);}
async function stop(){if(!proc||proc.exitCode!==null)return;await new Promise(r=>{proc.once('exit',r);proc.kill('SIGTERM');});}
async function req(path,{method='GET',body,cookie,headers={}}={}){const r=await fetch(base+path,{method,headers:{Origin:base,...(body!==undefined?{'Content-Type':'application/json'}:{}),...(cookie?{Cookie:cookie}:{}),...headers},...(body!==undefined?{body:typeof body==='string'?body:JSON.stringify(body)}:{})});const text=await r.text();let data;try{data=JSON.parse(text)}catch{}return {status:r.status,headers:r.headers,text,data};}
const order=(id,qty=1)=>({customer_name:'اختبار معزول',phone:'700000000',city:'صنعاء',address:'عنوان اختبار',payment_method:'عند الاستلام',items:[{id,quantity:qty}]});
await test('isolated store regression and security',async t=>{
 try{
 await start();db=new DatabaseSync(dbPath);
 let owner,customer,second,productId;
 await t.test('health, defensive headers and sensitive source paths',async()=>{
  const r=await req('/');assert.equal(r.status,200);assert.match(r.headers.get('content-security-policy'),/script-src 'self'/);assert.equal(r.headers.get('x-frame-options'),'DENY');assert.match(r.text,/v63-interface.css\?v=80/);assert.match(r.text,/v63-interface.js\?v=80/);assert.match(r.text,/v63-store cinema-v8/);
  const css=await req('/static/v63-interface.css?v=80');assert.equal(css.status,200);assert.match(css.text,/cinema-v8/);
  const js=await req('/static/v63-interface.js?v=80');assert.equal(js.status,200);assert.match(js.text,/furat_cinema_motion/);assert.doesNotThrow(()=>new Function(js.text));
  for(const path of ['/server.mjs','/worker.mjs','/.git/config','/runtime/server.mjs','/alfurat-site.tar.gz','/local-data/store.sqlite3','/static/%2e%2e/server.mjs'])assert.equal((await req(path)).status,404,path);
 });
 await t.test('all sensitive APIs reject anonymous and forged identity headers',async()=>{
  for(const path of ['/api/admin/data','/api/admin/me','/api/admin/backup','/api/admin/security','/api/v5/admin/overview','/api/v6/overview','/api/account']){
   const r=await req(path,{headers:{'oai-authenticated-user-id':'store_owner','oai-authenticated-user-email':'owner@alfurat.internal'}});assert.equal(r.status,401,path);
  }
 });
 await t.test('login refuses cross origin, missing Origin and incorrect password',async()=>{
  assert.equal((await req('/api/auth/owner',{method:'POST',body:{password},headers:{Origin:'https://evil.example'}})).status,403);
  assert.equal((await req('/api/auth/owner',{method:'POST',body:{password},headers:{Origin:''}})).status,403);
  assert.equal((await req('/api/auth/owner',{method:'POST',body:{password:'wrong'}})).status,401);
  const r=await req('/api/auth/owner',{method:'POST',body:{password}});assert.equal(r.status,200);const c=r.headers.get('set-cookie');assert.match(c,/Secure; HttpOnly; SameSite=Lax/);owner=c.split(';')[0];
 });
 await t.test('catalog, pages, assets and range support',async()=>{
  const r=await req('/api/catalog');assert.equal(r.data.products.length,23);productId=r.data.products[0].id;
  for(const path of ['/account','/admin','/access','/pro','/max','/compare','/services','/policies','/api/v5/public','/api/v6/public','/product/'+productId])assert.equal((await req(path)).status,200,path);
  const unified=await req('/admin');assert.match(unified.text,/id="unified-nav"/);assert.match(unified.text,/id="section-unified-pro"/);assert.match(unified.text,/id="section-unified-max"/);
  for(const [url,location] of [['/pro','/admin#ops-overview'],['/max','/admin#branch-stock'],['/static/admin.html','/admin'],['/admin.html','/admin'],['/pro.html','/admin#ops-overview'],['/max.html','/admin#branch-stock']]){const r=await fetch(base+url,{redirect:'manual'});assert.equal(r.status,302,url);assert.equal(r.headers.get('location'),location,url);}
  for(const path of ['/static/unified-admin.js','/static/admin.js','/static/v5-pro.js','/static/v6-admin.js']){const r=await req(path);assert.equal(r.status,200,path);assert.doesNotThrow(()=>new Function(r.text),path);}

  const range=await req('/static/assets/reels/m60-plus.mp4',{headers:{Range:'bytes=0-15'}});assert.equal(range.status,206);assert.equal(range.headers.get('content-length'),'16');
  assert.equal((await req('/static/assets/reels/m60-plus.mp4',{headers:{Range:'bytes=999999999-'}})).status,416);
 });
 await t.test('customer hashes, roles and isolation',async()=>{
  for(const [email,set] of [['test1@example.test',v=>customer=v],['test2@example.test',v=>second=v]]){const r=await req('/api/auth/register',{method:'POST',body:{email,password}});assert.equal(r.status,200);set(r.headers.get('set-cookie').split(';')[0]);}
  assert.match(db.prepare('SELECT password_hash FROM login_accounts LIMIT 1').get().password_hash,/^v7:[a-f0-9]{64}$/);
  assert.equal((await req('/api/admin/data',{cookie:customer})).status,403);
  assert.equal((await req('/api/v6/overview',{cookie:customer})).status,403);
  assert.equal((await req('/api/v5/admin/overview',{cookie:customer})).status,401);
 });
 await t.test('legacy customer hash upgrades without losing account',async()=>{
  const salt=randomBytes(32).toString('hex'),hash=pbkdf2Sync(password,Buffer.from(salt,'hex'),100000,32,'sha256').toString('hex');
  db.prepare('INSERT INTO login_accounts VALUES(?,?,?,?)').run('old-user','old@example.test',salt,hash);
  const r=await req('/api/auth/login',{method:'POST',body:{email:'old@example.test',password}});assert.equal(r.status,200);assert.match(db.prepare("SELECT password_hash FROM login_accounts WHERE id='old-user'").get().password_hash,/^v7:/);
 });
 await t.test('CSRF blocks admin writes and excessive/chunked body',async()=>{
  for(const origin of ['', 'https://evil.example'])assert.equal((await req('/api/admin/settings',{method:'PUT',body:{store_name:'blocked'},cookie:owner,headers:{Origin:origin}})).status,403);
  assert.equal((await req('/api/auth/login',{method:'POST',body:'x'.repeat(5000)})).status,413);
  assert.equal((await req('/api/orders',{method:'POST',body:'x'.repeat(70000)})).status,413);
 });
 await t.test('server computes price; idempotency avoids duplicate stock reservations',async()=>{
  db.prepare('UPDATE products SET stock=10,price=100 WHERE id=?').run(productId);
  const key=randomUUID(),payload={...order(productId,2),total:1};
  const first=await req('/api/orders',{method:'POST',cookie:customer,body:payload,headers:{'Idempotency-Key':key}});
  assert.equal(first.status,200,first.text);assert.equal(first.data.total,200);
  const repeat=await req('/api/orders',{method:'POST',cookie:customer,body:payload,headers:{'Idempotency-Key':key}});assert.equal(repeat.data.order_id,first.data.order_id);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(productId).stock,8);
  assert.equal((await req('/api/orders',{method:'POST',cookie:customer,body:order(productId,3),headers:{'Idempotency-Key':key}})).status,409);
  const mine=await req('/api/account',{cookie:customer}),other=await req('/api/account',{cookie:second});assert.equal(mine.data.orders.length,1);assert.equal(other.data.orders.length,0);
  assert.equal((await req('/api/v5/customer/ticket',{method:'POST',cookie:second,body:{order_id:first.data.order_id,kind:'استفسار',description:'unauthorized'}})).status,404);
 });
 await t.test('invalid products, SQL input, negative quantities and duplicate cart rejected',async()=>{
  for(const items of [[{id:productId,quantity:-1}],[{id:"' OR 1=1--",quantity:1}],[{id:productId,quantity:1},{id:productId,quantity:1}],[null]])assert.equal((await req('/api/orders',{method:'POST',body:{...order(productId),items}})).status,422);
  assert.equal(db.prepare('SELECT count(*) n FROM products').get().n,23);
 });
 await t.test('parallel checkout never oversells and cancellation restores once',async()=>{
  db.prepare('UPDATE products SET stock=2 WHERE id=?').run(productId);
  const results=await Promise.all(Array.from({length:6},()=>req('/api/orders',{method:'POST',body:order(productId),headers:{'Idempotency-Key':randomUUID()}})));
  const ok=results.filter(r=>r.status===200);assert.equal(ok.length,2,JSON.stringify(results.map(r=>r.status)));assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(productId).stock,0);
  const id=ok[0].data.order_id;
  for(let i=0;i<2;i++)assert.equal((await req('/api/v5/admin/tracking',{method:'POST',cookie:owner,body:{id,status:'ملغي',tracking:''}})).status,200);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(productId).stock,1);
  assert.equal((await req('/api/v5/admin/tracking',{method:'POST',cookie:owner,body:{id,status:'مكتمل',tracking:''}})).status,422);
 });
 await t.test('stored content escaped in custom page and CSP blocks inline scripts',async()=>{
  db.prepare('INSERT INTO v5_pages VALUES(?,?,?,?,1)').run('xss-test','<script>alert(1)</script>','<img src=x onerror=alert(1)>','info');
  const r=await req('/p/xss-test');assert.match(r.text,/&lt;script&gt;/);assert.ok(!r.text.includes('<img src=x'));
 });
 await t.test('staff login and role enforcement',async()=>{
  const create=await req('/api/v5/admin/staff',{method:'POST',cookie:owner,body:{name:'اختبار',username:'seller-test',password,role:'seller'}});assert.equal(create.status,200,create.text);
  const login=await req('/api/v5/staff/login',{method:'POST',body:{username:'seller-test',password}});assert.equal(login.status,200);const cookie=login.headers.get('set-cookie').split(';')[0];
  assert.equal((await req('/api/v5/admin/overview',{cookie})).status,200);
  assert.equal((await req('/api/v5/admin/overview',{cookie})).data.role,'seller');
  assert.equal((await req('/api/admin/data',{cookie})).status,401);
  assert.equal((await req('/api/v6/overview',{cookie})).status,401);
  assert.equal((await req('/api/v5/admin/payment',{method:'POST',cookie,body:{id:'x',state:'verified'}})).status,403);
  assert.equal((await req('/api/v6/overview',{cookie})).status,401);
 });
 await t.test('admin product CRUD and upload validation',async()=>{
  const payload={name:'منتج اختبار',category:'اختبار',price:250,stock:4};
  const create=await req('/api/admin/products',{method:'POST',cookie:owner,body:payload});assert.equal(create.status,200,create.text);const id=create.data.id;
  assert.equal((await req('/api/admin/products/'+id,{method:'PUT',cookie:owner,body:{...payload,price:350}})).status,200);
  assert.equal((await req('/api/admin/products/'+id,{method:'PUT',cookie:owner,body:{...payload,image_url:'javascript:alert(1)'}})).status,422);
  assert.equal((await req('/api/admin/upload',{method:'POST',body:{data:'bad'}})).status,401);
  assert.equal((await req('/api/admin/upload',{method:'POST',cookie:owner,body:{data:'data:image/png;base64,PHNjcmlwdD4='}})).status,422);
  const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG9cAAAAASUVORK5CYII=';
  const image=await req('/api/admin/upload',{method:'POST',cookie:owner,body:{data:'data:image/png;base64,'+png}});assert.equal(image.status,200,image.text);const uploaded=await req(image.data.url);assert.equal(uploaded.headers.get('content-type'),'image/png');assert.equal(uploaded.headers.get('x-content-type-options'),'nosniff');
  assert.equal((await req('/api/admin/products/'+id,{method:'DELETE',cookie:owner,body:{}})).status,200);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM products').get().n,23);
 });
 await t.test('coupon and delivery totals come from database',async()=>{
  db.prepare('UPDATE products SET stock=20,price=100 WHERE id=?').run(productId);
  db.prepare("INSERT INTO v4_coupons VALUES('SAVE10','percent',10,0,'',1)").run();
  assert.equal((await req('/api/v5/admin/delivery',{method:'POST',cookie:owner,body:{city:'تجربة',fee:25,enabled:true}})).status,200);
  const quote=await req('/api/v4/quote',{method:'POST',body:{items:[{id:productId,quantity:2}],coupon:'SAVE10',delivery_region:'تجربة'}});assert.equal(quote.data.total,205,quote.text);assert.equal(quote.data.discount,20);
 });
 await t.test('branch inventory, point of sale and cancellation conserve stock',async()=>{
  const result=await req('/api/v6/branch',{method:'POST',cookie:owner,body:{name:'فرع اختبار',address:'عنوان'}});assert.equal(result.status,200,result.text);
  const branch=db.prepare("SELECT id FROM v6_branches WHERE name='فرع اختبار'").get().id;
  assert.equal((await req('/api/v6/allocation',{method:'POST',cookie:owner,body:{branch_id:branch,product_id:productId,qty:3}})).status,200);
  const sale=await req('/api/v6/sale',{method:'POST',cookie:owner,body:{branch_id:branch,customer:'اختبار',payment_method:'عند الاستلام',items:[{id:productId,quantity:2}]}});assert.equal(sale.status,200,sale.text);assert.equal(sale.data.total,200);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(productId).stock,18);
  assert.equal(db.prepare('SELECT qty FROM v6_stock WHERE branch_id=?').get(branch).qty,1);
  const cancel=await req('/api/v5/admin/tracking',{method:'POST',cookie:owner,body:{id:sale.data.id,status:'ملغي',tracking:''}});assert.equal(cancel.status,200,cancel.text);
  assert.equal(db.prepare('SELECT stock FROM products WHERE id=?').get(productId).stock,20);assert.equal(db.prepare('SELECT qty FROM v6_stock WHERE branch_id=?').get(branch).qty,3);
 });
 await t.test('financial balances cannot be over-collected',async()=>{
  assert.equal((await req('/api/v6/money',{method:'POST',cookie:owner,body:{kind:'receivable',party:'اختبار',amount:100,note:''}})).status,200);
  assert.equal((await req('/api/v6/money',{method:'POST',cookie:owner,body:{kind:'collection',party:'اختبار',amount:101,note:''}})).status,422);
  assert.equal((await req('/api/v6/money',{method:'POST',cookie:owner,body:{kind:'collection',party:'اختبار',amount:100,note:''}})).status,200);
 });
 await t.test('private transfer proof is never publicly accessible',async()=>{
  const placed=await req('/api/orders',{method:'POST',cookie:customer,body:{...order(productId),payment_method:'تحويل بنكي / محفظة'}});assert.equal(placed.status,200,placed.text);
  const payload={order_id:placed.data.order_id,mime:'image/png',base64:'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aG9cAAAAASUVORK5CYII='};
  assert.equal((await req('/api/v5/customer/proof',{method:'POST',cookie:second,body:payload})).status,422);
  assert.equal((await req('/api/v5/customer/proof',{method:'POST',cookie:customer,body:payload})).status,200);
  const path='/api/v5/admin/proof?id='+placed.data.order_id;assert.equal((await req(path)).status,401);assert.equal((await req(path,{cookie:customer})).status,401);
  const proof=await req(path,{cookie:owner});assert.equal(proof.status,200);assert.match(proof.headers.get('content-disposition'),/attachment/);
 });
 await t.test('verified backup, recovery and restart preserve data',async()=>{
  const security=await req('/api/admin/security',{cookie:owner});assert.equal(security.data.databaseCheck,'ok');assert.ok(security.data.backup.lastSuccess);
  const before=db.prepare('SELECT COUNT(*) n FROM orders').get().n;db.close();await stop();await start();db=new DatabaseSync(dbPath);
  assert.equal(db.prepare('SELECT COUNT(*) n FROM orders').get().n,before);
  const file=join(dir,'v7-backups','before-v7.sqlite3');assert.ok(existsSync(file));const copy=new DatabaseSync(file,{readOnly:true});assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');assert.equal(copy.prepare('SELECT COUNT(*) n FROM orders').get().n,before);copy.close();
 });
 await t.test('burst traffic is throttled while health remains responsive',async()=>{
  const normal=[];for(let i=0;i<4;i++)normal.push(...await Promise.all(Array.from({length:16},async()=>{const start=performance.now();const r=await req('/api/catalog');return {status:r.status,ms:performance.now()-start};})));
  assert.ok(normal.every(r=>r.status===200));
  const status={};const timings=[];let cursor=0;
  await Promise.all(Array.from({length:32},async()=>{while(cursor++<1000){const start=performance.now();const r=await req('/api/catalog');status[r.status]=(status[r.status]||0)+1;timings.push(performance.now()-start);}}));
  assert.ok(status[429]>0);assert.ok(!status[500]&&!status[503]);const start=performance.now();assert.equal((await req('/health')).status,200);const healthMs=performance.now()-start;
  normal.sort((a,b)=>a.ms-b.ms);timings.sort((a,b)=>a-b);
  console.log('LOAD_RESULT',JSON.stringify({concurrency:32,baseline64P95Ms:Math.round(normal[Math.floor(normal.length*.95)].ms),burst:1000,status,healthMs:Math.round(healthMs)}));
 });
 }finally{if(db?.isOpen)db.close();await stop();rmSync(dir,{recursive:true,force:true});}
});
await test('bounded rate limiter and route-specific budgets',()=>{let clock=0;const gate=createGate({maxEntries:2,clock:()=>clock});assert.ok(gate.take('a',2,1000));assert.ok(gate.take('a',2,1000));assert.equal(gate.take('a',2,1000),false);assert.ok(gate.take('b',1,1000));assert.equal(gate.take('c',1,1000),false);clock=1001;assert.ok(gate.take('c',1,1000));assert.ok(gate.size<=2);assert.equal(bodyLimit('/api/auth/owner'),4096);assert.equal(bodyLimit('/api/orders'),65536);});
