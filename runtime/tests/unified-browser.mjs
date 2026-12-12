import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {chromium} from 'playwright-core';
const dir=mkdtempSync(join(tmpdir(),'furat-unified-browser-')),password='Isolated-UI-Test-'+randomUUID();
const base='http://localhost:18790';
const proc=spawn(process.execPath,['server.mjs'],{cwd:resolve(import.meta.dirname,'..'),env:{...process.env,PORT:'18790',FURAT_DB_PATH:join(dir,'store.sqlite3'),ADMIN_PASSWORD:password}});
let log='',browser;
proc.stdout.on('data',b=>log+=b);proc.stderr.on('data',b=>log+=b);
const errors=[];
async function ready(){for(let i=0;i<200;i++){try{if((await fetch(base+'/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,50));}throw Error(log);}
const visible=(page,selector)=>page.locator(selector).first().waitFor({state:'visible',timeout:12000});
const monitor=page=>page.on('pageerror',e=>errors.push(e.message));
const click=async(page,key,section)=>{await page.locator('[data-unified-key="'+key+'"]').click();await visible(page,'#section-'+section+'.active');assert.equal(new URL(page.url()).hash,'#'+key);};
try{
 await ready();browser=await chromium.launch({executablePath:process.env.CHROME_BIN||'/usr/bin/google-chrome',headless:true,args:['--no-sandbox']});
 const ownerContext=await browser.newContext({viewport:{width:1360,height:900},reducedMotion:'reduce'});const owner=await ownerContext.newPage();monitor(owner);
 await owner.goto(base+'/access?mode=owner',{waitUntil:'domcontentloaded'});await visible(owner,'#owner-login');assert.equal(new URL(owner.url()).pathname,'/admin');
 await owner.locator('#owner-login input[name=password]').fill(password);await owner.locator('#owner-login button').click();await visible(owner,'#admin-app');
 assert.equal(new URL(owner.url()).pathname,'/admin');assert.equal(ownerContext.pages().length,1);
 assert.equal(await owner.locator('#login-screen').isVisible(),false);assert.equal(await owner.locator('#session-check').isVisible(),false);
 await owner.route('**/api/v5/admin/overview',async route=>{await new Promise(r=>setTimeout(r,700));await route.continue();});
 await owner.reload({waitUntil:'domcontentloaded'});assert.equal(await owner.locator('#login-screen').isVisible(),false);await visible(owner,'#admin-app');await owner.unroute('**/api/v5/admin/overview');
 await owner.route('**/api/admin/data',route=>route.fulfill({status:503,contentType:'application/json',body:JSON.stringify({detail:'temporary error'})}));
 await owner.reload({waitUntil:'domcontentloaded'});await visible(owner,'#session-retry');assert.equal(await owner.locator('#login-screen').isVisible(),false);
 await owner.unroute('**/api/admin/data');await owner.locator('#session-retry').click();await visible(owner,'#admin-app');assert.equal(await owner.locator('#login-screen').isVisible(),false);
 await visible(owner,'[data-unified-key="branch-stock"]');assert.equal(await owner.locator('#unified-nav button').count(),30);assert.match(await owner.locator('#unified-role').innerText(),/مالك/);
 for(const key of ['dashboard','products','orders','customers','sales','settings','studio','loyalty','facebook','videos','import','backup','github'])await click(owner,key,key);
 for(const key of ['overview','pos','inventory','shipping','products','campaign','design','support','security']){await click(owner,'ops-'+key,'unified-pro');await visible(owner,'#pro-content .pro-card');}
 for(const [key,title] of [['stock','إضافة فرع'],['sale','بيع من الفرع'],['serial','تسجيل جهاز'],['money','دفتر الذمم المستقلة'],['repair','استلام جهاز للصيانة'],['marketing','ربط فيديو بمنتج'],['design','استوديو الهاتف V6'],['reports','التقارير والطباعة']]){await click(owner,'branch-'+key,'unified-max');await owner.locator('#max-content h2').filter({hasText:title}).first().waitFor({state:'visible',timeout:12000});}
 await owner.locator('#unified-search').fill('الصيانة');assert.equal(await owner.locator('#unified-nav button:visible').count(),1);await owner.locator('#unified-search').fill('');
 await owner.goto(base+'/max');await visible(owner,'#section-unified-max.active');assert.equal(new URL(owner.url()).pathname,'/admin');assert.equal(new URL(owner.url()).hash,'#branch-stock');
 const create=await owner.evaluate(async password=>{const r=await fetch('/api/v5/admin/staff',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name:'UI seller',username:'ui-seller',password,role:'seller'})});return r.status;},password);assert.equal(create,200);
 const staffContext=await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce'});const staff=await staffContext.newPage();monitor(staff);
 await staff.goto(base+'/pro',{waitUntil:'domcontentloaded'});await visible(staff,'#pro-login');await staff.locator('#pro-login summary').click();await staff.locator('#staff-login input[name=username]').fill('ui-seller');await staff.locator('#staff-login input[name=password]').fill(password);await staff.locator('#staff-login button').click();
 await visible(staff,'#admin-app');assert.equal(await staff.locator('#unified-nav button').count(),4);assert.equal(await staff.locator('[data-unified-key="branch-stock"]').count(),0);
 await staff.locator('#sidebar-toggle').click();await visible(staff,'#sidebar.open');await click(staff,'ops-pos','unified-pro');assert.equal(await staff.locator('#sidebar.open').count(),0);await visible(staff,'#pos-add');
 await staff.goto(base+'/admin#branch-stock');await visible(staff,'#section-unified-pro.active');assert.equal(await staff.locator('#max-app').isVisible(),false);
 const forbidden=await staff.evaluate(async()=>[await fetch('/api/admin/data').then(r=>r.status),await fetch('/api/v6/overview').then(r=>r.status)]);assert.deepEqual(forbidden,[401,401]);
 await staff.locator('#sidebar-toggle').click();await staff.locator('#logout').click();await staff.waitForURL(base+'/');await staff.goto(base+'/admin');await visible(staff,'#pro-login');
 assert.deepEqual(errors,[]);console.log('Browser: owner, all 30 destinations, mobile seller, redirects, authorization, search, logout passed');
}finally{await browser?.close();proc.kill('SIGTERM');await new Promise(r=>{if(proc.exitCode!==null)r();else proc.once('exit',r)});rmSync(dir,{recursive:true,force:true});}
