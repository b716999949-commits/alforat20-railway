import {DatabaseSync, backup} from 'node:sqlite';
import {existsSync, mkdirSync, chmodSync, renameSync, rmSync, statfsSync, readdirSync} from 'node:fs';
import {dirname,join} from 'node:path';

export function backupManager(db,dbPath) {
  const dir=join(dirname(dbPath),'v7-backups');
  mkdirSync(dir,{recursive:true,mode:0o700});
  let running=false;
  const state={lastSuccess:null,lastError:null};
  function validate(file){const copy=new DatabaseSync(file,{readOnly:true});try{if(copy.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Backup integrity failed');}finally{copy.close();}}
  async function save(name){
    if(running)throw Error('Backup already running');
    const file=join(dir,name);
    if(existsSync(file)){validate(file);state.lastSuccess=name;return file;}
    const size=db.prepare('PRAGMA page_count').get().page_count*db.prepare('PRAGMA page_size').get().page_size;
    const space=statfsSync(dir);
    if(space.bavail*space.bsize<Math.max(16*1024*1024,size*2))throw Error('Insufficient disk for a verified backup');
    running=true;const temp=file+'.tmp';rmSync(temp,{force:true});
    try{await backup(db,temp);chmodSync(temp,0o600);validate(temp);renameSync(temp,file);state.lastSuccess=name;state.lastError=null;return file;}
    catch(e){rmSync(temp,{force:true});state.lastError='Backup failed';throw e;}
    finally{running=false;}
  }
  async function daily(){
    if(running)return;
    try{await save('daily-'+new Date().toISOString().slice(0,10)+'.sqlite3');
      const old=readdirSync(dir).filter(n=>/^daily-\d{4}-\d{2}-\d{2}\.sqlite3$/.test(n)).sort();
      for(const n of old.slice(0,-3))rmSync(join(dir,n));
    }catch{state.lastError='Backup failed; check disk space';console.warn(state.lastError);}
  }
  return {save,daily,state};
}
