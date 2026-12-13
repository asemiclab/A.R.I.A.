import {createHash,randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {closeSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,renameSync,rmdirSync,unlinkSync,writeFileSync,writeSync,realpathSync} from 'node:fs';
import {resolveExecutable} from '../../verification-before-completion/scripts/snapshot.mjs';

export const limit=16*1024*1024;
const age=7*86400000;
export const sha=data=>createHash('sha256').update(data).digest('hex');
const valid=id=>/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);
const stat=p=>lstatSync(p,{throwIfNoEntry:false});
export function folder(root,create=false) {
 let dir=realpathSync.native(root);
 for(const part of ['.aria','context']){
  dir=join(dir,part);
  if(!stat(dir)){
   if(!create)return;
   try{mkdirSync(dir,{mode:0o700})}catch(e){if(e.code!=='EEXIST')throw e}
  }
  if(!stat(dir)?.isDirectory())throw Error('Unsafe context folder');
 }
 if(create){
  const ignore=join(dir,'.gitignore');
  if(!stat(ignore))exclusive(dir,()=>{
   if(stat(ignore))return;
   const tmp=join(dir,'.ignore-'+randomUUID());
   try{
    writeFileSync(tmp,'*\n',{flag:'wx',mode:0o600});
    if(!stat(ignore))renameSync(tmp,ignore);
   }finally{if(stat(tmp)?.isFile())unlinkSync(tmp)}
  });
  if(!stat(ignore)?.isFile()||stat(ignore).size!==2||readFileSync(ignore,'utf8')!=='*\n')throw Error('Unsafe context ignore file');
 }
 return dir;
}
export function localFile(path,max) {
 const s=stat(path);
 if(!s?.isFile()||s.nlink!==1||s.size>max)throw Error('Unavailable or unsafe local data');
 return readFileSync(path);
}
export function pathFor(root,id,ext){
 if(!valid(id))throw Error('Invalid log ID');
 const dir=folder(root);
 if(!dir)throw Error('No local logs');
 return join(dir,id+ext);
}
const contention=e=>['ENOENT','EEXIST','ENOTEMPTY','EPERM','EACCES','EBUSY'].includes(e.code);
function dead(pid){
 try{process.kill(Number(pid),0);return false}catch(e){return e.code==='ESRCH'}
}
// Publish a nonempty lock directory in one rename. Only the exact owner
// token can be removed, so competing recoveries cannot evict a new owner.
function recover(lock){
 try{
  const s=stat(lock);
  if(!s)return;
  if(!s.isDirectory())throw Error('Unsafe retention lock');
  const names=readdirSync(lock);
  if(names.length===1){
   const owner=names[0],pid=owner.split('-')[0];
   if(!/^[1-9]\d{0,9}$/.test(pid)||!valid(owner.slice(pid.length+1))||!dead(pid))return;
   unlinkSync(join(lock,owner));
  }
  // rmdir only succeeds for an empty lock, never for a new owner.
  if(names.length<=1)rmdirSync(lock);
 }catch(e){if(!contention(e))throw e}
}
function exclusive(dir,action){
 const token=process.pid+'-'+randomUUID(),stage=join(dir,'.pending-'+token),lock=join(dir,'.retention');
 mkdirSync(stage,{mode:0o700});
 let owned=false;
 try{
  writeFileSync(join(stage,token),'',{flag:'wx',mode:0o600});
  const wait=new Int32Array(new SharedArrayBuffer(4)),until=performance.now()+15000;
  for(;;){
   try{renameSync(stage,lock);owned=true;break}
   catch(e){
    if(!contention(e))throw e;
    if(performance.now()>=until)throw Error('Timed out waiting for log retention');
    recover(lock);
    Atomics.wait(wait,0,0,5);
   }
  }
  return action();
 }finally{
  // Withdraw the whole directory before unlinking the token. On Windows,
  // racing two rmdir calls against the live lock can otherwise return EPERM.
  if(owned)renameSync(lock,stage);
  try{unlinkSync(join(stage,token))}catch(e){if(e.code!=='ENOENT')throw e}
  rmdirSync(stage);
 }
}
function discard(root,id){
 for(const ext of ['.log','.json']){
  const p=pathFor(root,id,ext);
  if(stat(p)?.isFile())unlinkSync(p);
 }
}
export function remove(root,id){
 const dir=folder(root);
 if(dir)exclusive(dir,()=>discard(root,id));
}
// Active writers stage bytes separately until they have closed the file.
function sweepParts(dir,names,all=false){
 for(const name of names){
  const [id,pid,ext,...rest]=name.split('.');
  if(rest.length||ext!=='part'||!valid(id)||!/^[1-9]\d{0,9}$/.test(pid))continue;
  const path=join(dir,name),s=stat(path);
  if(s?.isFile()&&(all||Date.now()-s.mtimeMs>age)&&dead(pid))unlinkSync(path);
 }
}
export function purgeAll(root){
 const dir=folder(root);
 if(!dir)return 0;
 return exclusive(dir,()=>{
  const entries=readdirSync(dir,{withFileTypes:true});
  sweepParts(dir,entries.map(e=>e.name),true);
  const ids=new Set();
  for(const entry of entries){
   if(!entry.isFile() || !/\.(?:json|log)$/.test(entry.name))continue;
   const id=entry.name.slice(0,entry.name.lastIndexOf('.'));
   if(valid(id))ids.add(id);
  }
  for(const id of ids)discard(root,id);
  return ids.size;
 });
}
export function list(root){return inventory(root)}
function inventory(root,publish){
 const dir=folder(root);
 if(!dir)return [];
 const rows=[],names=new Set(readdirSync(dir));
 for(const name of names){
  const id=name.slice(0,-5);
  if(!name.endsWith('.json')||!valid(id))continue;
  const s=stat(join(dir,name));
  if(!s?.isFile())continue;
  if(Date.now()-s.mtimeMs>age){if(publish)discard(root,id);continue}
  rows.push({id,at:s.mtimeMs,bytes:stat(join(dir,id+'.log'))?.size??0});
 }
 // On coarse clocks metadata timestamps tie. Only read sidecars for a tie
 // or to advance the counter while holding the publication lock.
 const orders=new Map();
 function order(row){
  if(!row)return 0;
  if(!orders.has(row)){
   let n;
   try{n=JSON.parse(localFile(join(dir,row.id+'.json'),32768)).order}catch{}
   orders.set(row,Number.isSafeInteger(n)&&n>0?n:0);
  }
  return orders.get(row);
 }
 rows.sort((a,b)=>b.at-a.at||order(b)-order(a)||a.id.localeCompare(b.id));
 if(publish){
  let bytes=publish(order(rows[0])+1);
  for(const [i,r] of rows.entries()){
   bytes+=r.bytes;
   if(i>=63||bytes>8*limit)discard(root,r.id);
  }
  for(const name of names){
   if(name.endsWith('.log')&&valid(name.slice(0,-4))&&!names.has(name.slice(0,-4)+'.json')){
    const p=join(dir,name),s=stat(p);
    if(s?.isFile()&&Date.now()-s.mtimeMs>age&&!stat(p.slice(0,-4)+'.json'))unlinkSync(p);
   }
  }
  sweepParts(dir,names);
 }
 return rows;
}
export function metadata(root,id) {
 const path=pathFor(root,id,'.json');
 if(Date.now()-stat(path)?.mtimeMs>age)throw Error('Expired log');
 const r=JSON.parse(localFile(path,32768));
 if(r.id!==id||r.root!==sha(realpathSync.native(root)))throw Error('Foreign log');
 return r;
}
export function load(root,id) {
 const info=metadata(root,id);
 const data=localFile(pathFor(root,id,'.log'),limit);
 if(sha(data)!==info.sha256||data.length!==info.bytes)throw Error('Log integrity mismatch');
 return {info,data};
}
export function mask(text){
 return text.replace(/(?:authorization|token|password|secret|api[_-]?key)\s*["']?\s*[:=]\s*.*/gi,'[redacted]')
  .replace(/\b(?:sk-|gh[pousr]_|github_pat_)[a-zA-Z0-9_-]{8,}/g,'[redacted]');
}
export function summary(data){
 const text=data.toString('utf8');
 const errors=[];
 let count=0;
 for(const match of text.matchAll(/^.*(?:\b(?:err(?:or)?s?|fail(?:ed|ure)?|fatal|exception|panic)\b|ошибк|сбой).*$/gim)){
  count++;
  if(errors.length<5)errors.push(mask(match[0]).slice(0,240));
 }
 return {errorLines:count,errors,tail:mask(text.slice(Math.max(0,text.lastIndexOf('\n',Math.max(0,text.length-1000))))).slice(-360)};
}
export function writer(root){
 const dir=folder(root,true);
 const id=randomUUID(), path=join(dir,id+'.log');
 const part=join(dir,id+'.'+process.pid+'.part');
 const fd=openSync(part,'wx',0o600);
 const hash=createHash('sha256');
 let bytes=0,closed=false;
 return {
  write(chunk){
   if(closed)throw Error('Capture closed');
   if(bytes+chunk.length>limit)throw Error('Вывод превышает 16 МиБ');
   for(let i=0;i<chunk.length;)i+=writeSync(fd,chunk,i,chunk.length-i);
   bytes+=chunk.length;
   hash.update(chunk);
  },
  finish(extra,readBack=false){
   if(closed)throw Error('Capture closed');
   closeSync(fd);closed=true;
   const info={...extra,id,bytes,sha256:hash.digest('hex'),root:sha(realpathSync.native(root)),
    thread:process.env.CODEX_THREAD_ID?sha(process.env.CODEX_THREAD_ID):null,at:Date.now()};
   const meta=join(dir,id+'.json');
   try{
    return exclusive(dir,()=>{
     if(!stat(part)?.isFile()||stat(path)||stat(meta))throw Error('Capture removed or replaced during recording');
     renameSync(part,path);
     try{
      inventory(root,order=>{
       writeFileSync(meta,JSON.stringify({...info,order}),{flag:'wx',mode:0o600});
       return bytes;
      });
      const log={id,bytes,sha256:info.sha256};
      // Another process may evict this entry immediately after unlock.
      // Pin the verified bytes for the caller's first result only.
      return readBack?{log,snapshot:load(root,id)}:log;
     }catch(e){discard(root,id);throw e}
    });
   }finally{if(stat(part)?.isFile())unlinkSync(part)}
  },
  abort(){if(!closed){closeSync(fd);closed=true}if(stat(part)?.isFile())unlinkSync(part)}
 };
}
export async function collect(root,argv,env,timeoutMs,extra={},format){
 const file=resolveExecutable(root,argv[0]);
 const sink=writer(root);
 try{
  const result=await new Promise((resolve,reject)=>{
   const child=spawn(file,argv.slice(1),{cwd:root,windowsHide:true,detached:process.platform!=='win32',
    stdio:['ignore','pipe','pipe'],env});
   let error='';
   function stop(reason){
    if(error)return;
    error=reason;
    if(child.pid && process.platform==='win32'){
     spawnSync(join(process.env.SystemRoot,'System32','taskkill.exe'),['/pid',String(child.pid),'/T','/F'],
      {windowsHide:true,stdio:'ignore',timeout:4000});
    }else if(child.pid){try{process.kill(-child.pid,'SIGKILL')}catch{}}
    child.kill('SIGKILL');child.stdout.destroy();child.stderr.destroy();
   }
   const timer=setTimeout(()=>stop('Превышено время проверки'),timeoutMs);
   for(const stream of [child.stdout,child.stderr]){
    stream.on('data',data=>{if(!error)try{sink.write(data)}catch(e){stop(e.message)}});
    stream.on('error',e=>stop(e.message));
   }
   child.once('error',e=>{error||=e.message});
   child.once('close',(code,signal)=>{
    clearTimeout(timer);
    if(error)reject(Error(error));else resolve({code,signal,error});
   });
  });
  const {log,snapshot}=sink.finish({...extra,code:result.code,signal:result.signal,commandHash:sha(JSON.stringify(argv))},true);
  const {data}=snapshot;
  const output=format?format(snapshot):data.length<=4000?mask(data.toString('utf8')):JSON.stringify(summary(data));
  return {...result,log,output};
 }catch(e){sink.abort();throw e}
}
