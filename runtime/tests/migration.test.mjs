import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {mkdtempSync,mkdirSync,rmSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {tmpdir} from 'node:os';
import {DatabaseSync} from 'node:sqlite';
const runtime=resolve(import.meta.dirname,'..');
await test('upgrade actual V6.3 archive database and restore the pre-upgrade copy',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'furat-migrate-')),old=join(dir,'old'),data=join(dir,'data');mkdirSync(old);mkdirSync(data);
 execFileSync('tar',['-xzf',resolve(runtime,'../alfurat-site.tar.gz'),'-C',old]);
 const dbPath=join(data,'alfurat-v3.sqlite3'),origin='http://127.0.0.1:18472';let proc;
 async function stop(){if(proc&&proc.exitCode===null)await new Promise(r=>{proc.once('exit',r);proc.kill('SIGTERM')});}
 async function start(cwd){proc=spawn(process.execPath,['server.mjs'],{cwd,env:{...process.env,PORT:'18472',FURAT_DB_PATH:dbPath,ADMIN_PASSWORD:'Migration-Test-Password-Only-2026'},stdio:'pipe'});let log='';proc.stderr.on('data',b=>log+=b);for(let i=0;i<150;i++){try{if((await fetch(origin+'/health')).ok)return;}catch{}await new Promise(r=>setTimeout(r,30));}throw Error(log);}
 try{
  await start(old);await stop();let db=new DatabaseSync(dbPath);
  db.prepare("UPDATE products SET price=54321 WHERE id='furat_m60_plus'").run();
  db.prepare("INSERT INTO customers VALUES(?,?,?,?,?,?,?,?)").run('migration-customer','keep@example.test','عميل محفوظ','700000000','صنعاء','عنوان','2026-01-01','2026-01-01');
  db.prepare('INSERT INTO image_chunks VALUES(?,?,?,?)').run('a'.repeat(32)+'.png',0,'image/png',Buffer.from([137,80,78,71,13,10,26,10]));
  const names=db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(x=>x.name);
  const before=Object.fromEntries(names.map(n=>[n,db.prepare('SELECT COUNT(*) n FROM "'+n+'"').get().n]));db.close();
  await start(runtime);await stop();db=new DatabaseSync(dbPath);
  for(const n of names)assert.equal(db.prepare('SELECT COUNT(*) n FROM "'+n+'"').get().n,before[n],n);
  assert.equal(db.prepare("SELECT price FROM products WHERE id='furat_m60_plus'").get().price,54321);
  assert.equal(db.prepare('PRAGMA quick_check').get().quick_check,'ok');db.close();
  const copy=new DatabaseSync(join(data,'v7-backups','before-v7.sqlite3'),{readOnly:true});assert.equal(copy.prepare('PRAGMA quick_check').get().quick_check,'ok');for(const n of names)assert.equal(copy.prepare('SELECT COUNT(*) n FROM "'+n+'"').get().n,before[n],n);copy.close();
 }finally{await stop();rmSync(dir,{recursive:true,force:true});}
});
