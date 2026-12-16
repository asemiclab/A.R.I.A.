import {randomUUID} from 'node:crypto';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {mkdirSync,lstatSync,openSync,fsyncSync,writeFileSync,readFileSync,renameSync,
 closeSync,unlinkSync,readdirSync,realpathSync} from 'node:fs';
import {ensure,hash,id} from '../../verification-before-completion/scripts/contract.mjs';
import {readJournal,appendEvent} from '../../using-aria/scripts/memory-store.mjs';
import {identify} from '../../using-aria/scripts/actor.mjs';
import {registry,writeCSV} from './registry.mjs';
import {workspaceFiles} from '../../verification-before-completion/scripts/snapshot.mjs';

export const root=realpathSync.native('.');
export function git(...args){
 const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k)));
 return execFileSync('git',['-c','core.fsmonitor=false',...args],{env:{...env,GIT_OPTIONAL_LOCKS:'0'},
   windowsHide:true,stdio:['ignore','pipe','pipe'],encoding:'utf8'}).trim();
}
export function checkRoot(){
 ensure(realpathSync.native(git('rev-parse','--show-toplevel'))===root,'GIT_ROOT_REQUIRED');
}
export function actor(){
 const a=identify();return {agentId:a.agentId,threadId:a.threadId,sessionId:a.threadId?null:a.sessionId};
}
function folder(write){
 let path=root;
 for(const name of ['.aria','orchestration']){
   path=join(path,name);
   if(write)try{mkdirSync(path,{mode:0o700});}catch(e){if(e.code!=='EEXIST')throw e;}
   const stat=lstatSync(path,{throwIfNoEntry:false});
   if(!stat)return null;
   ensure(stat.isDirectory()&&!stat.isSymbolicLink(),'INVALID_STATE_PATH');
 }
 if(write&&!lstatSync(join(path,'.gitignore'),{throwIfNoEntry:false}))writeFileSync(join(path,'.gitignore'),'*\n',{flag:'wx'});
 return path;
}
function regular(path){
 const stat=lstatSync(path);
 ensure(stat.isFile()&&stat.nlink===1&&stat.size<=12*1024*1024,'INVALID_RECORD');
 return readFileSync(path,'utf8');
}
const name=n=>String(n).padStart(8,'0')+'.json';
// Bind the exception to the actual synchronized bytes and the original index.
function sealCSV(state,csv){
 const reg=state.run?.registry,baseline=reg?.baseline;
 if(!baseline)return;
 const entry=workspaceFiles(root).get(baseline.path);
 if(entry&&entry.index===baseline.index&&entry.digest===csv.after){
   reg.authorizedChange={path:baseline.path,change:entry.change};
 }
}
function journal(dir,projectId){
 let seq=0,previous=null,transaction=null;
 const initial={projectId,root,revision:0,versions:{},team:null,digest:null,run:null,mode:'idle'};
 let state=initial;
 const files=dir?readdirSync(dir).filter(n=>n.endsWith('.json')).sort():[];
 function replay({event,sha256}){
   ensure(event.schemaVersion===1&&event.seq===seq+1&&event.previous===previous&&hash(event)===sha256,'DAMAGED_HISTORY');
   ensure(event.projectId===projectId&&event.root===root,'PROJECT_MISMATCH');
   if(event.kind==='intent')transaction=event.transaction;
   else{
     if(event.kind==='commit')state=event.state;
     else ensure(event.kind==='abort','UNKNOWN_STATE');
     transaction=null;
   }
   previous=sha256;seq++;
 }
 for(const file of files){
   ensure(file===name(seq+1),'MISSING_EVENT');
   replay(JSON.parse(regular(join(dir,file))));
 }
 function save(kind,operation,data){
   const event={schemaVersion:1,projectId,root,seq:seq+1,previous,at:new Date().toISOString(),actor:actor(),kind,operation,...data};
   const record={event,sha256:hash(event)};
   const bytes=JSON.stringify(record);
   ensure(Buffer.byteLength(bytes)<=12*1024*1024,'RECORD_LIMIT');
   const tmp=join(dir,randomUUID()+'.tmp'),dest=join(dir,name(seq+1));
   const fd=openSync(tmp,'wx',0o600);
   try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
   ensure(!lstatSync(dest,{throwIfNoEntry:false}),'WRITE_RACE');
   renameSync(tmp,dest);
   const readback=regular(dest);ensure(readback===bytes,'READBACK_FAILED');replay(JSON.parse(readback));
 }
 function recover(input){
   const x=transaction;
   let applied=false;
   if(x.csv){
     const current=registry(x.csv.path).sha256;
     if(![x.csv.before,x.csv.after].includes(current)){
       ensure(input.discardPendingSync===true&&input.expectedHash===current,'REGISTRY_RECONCILIATION_REQUIRED');
       save('abort','preserve-external-edit',{observedHash:current});return;
     }
     applied=current===x.csv.after;
     if(applied)sealCSV(x.state,x.csv);
   }else{
     const events=readJournal(root).events;
     applied=hash(events[x.position]??null)===x.eventHash;
   }
   save(applied?'commit':'abort','reconcile',applied?{state:x.state}:{});
 }
 return {get state(){return state;},get pending(){return transaction;},get seq(){return seq;},save,recover};
}
export function discoverProject(){
 checkRoot();
 const dir=folder(false);
 if(!dir||!lstatSync(join(dir,name(1)),{throwIfNoEntry:false}))return null;
 return id(JSON.parse(regular(join(dir,name(1)))).event.projectId);
}
function authorize(state,op,input){
 if(['chat-check','chat-list','chat-inbox','report','monitor','team-show'].includes(op))return;
 if(['ack','progress','result','attest'].includes(op)){
   const who=actor(),m=state.manager;
   ensure(m&&!(who.threadId&&who.threadId===m.threadId)&&!(who.sessionId&&who.sessionId===m.sessionId),'SEPARATE_SESSION_REQUIRED');
   return;
 }
 const who=actor(),key=who.agentId||who.threadId||who.sessionId;
 ensure(key&&key!=='monitor','MANAGER_REQUIRED');
 if(!state.manager){
   ensure(['team-attach','team-start'].includes(op)&&!state.run,'MANAGER_REQUIRED');
   state.manager=who;return;
 }
 if(hash(who)===hash(state.manager))return;
 const r=state.run,approval=input.handoff;
 if(state.chats)ensure(who.threadId&&!state.chats.members.some(m=>m.threadId===who.threadId),'INDEPENDENT_MANAGER_REQUIRED');
 ensure(['resume','begin','team-attach','team-detach','release','transfer'].includes(op)&&approval?.decision==='transfer'
   &&approval.by===(r?.owner??'owner')&&typeof approval.reference==='string'&&approval.reference.trim()
   &&!r?.tasks.some(t=>[t.worker,t.reviewer].includes(key))
   &&!r?.attempts.some(a=>[a.actor,a.attestation?.actor].some(v=>v&&
     ((who.threadId&&who.threadId===v.threadId)||(who.sessionId&&who.sessionId===v.sessionId)))),'MANAGER_REQUIRED');
 state.handoff={from:state.manager,to:who,approval};state.manager=who;
}
// A cooperating writer never steals a lock. A hard crash requires operator verification.
export async function transact(operation,input,write,perform){
 const projectId=id(input.projectId);
 checkRoot();
 const dir=folder(write),lock=dir&&join(dir,'.lock');
 if(write)writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});
 try{
   const log=journal(dir,projectId);
   let reconciled=false;
   if(log.pending){
     if(!write&&['monitor','report'].includes(operation)){
       const csv=log.pending.csv;
       return {mode:'recovery',status:'blocked',reasonCode:'RECOVERY_REQUIRED',nextAction:'resume',
         pendingSync:!!csv,currentHash:csv?registry(csv.path).sha256:null,priorMode:log.state.mode};
     }
     ensure(write&&operation==='resume','RECOVERY_REQUIRED');
     authorize(structuredClone(log.state),operation,input);
     if(input.runId)ensure(input.runId===log.pending.state.run?.id,'STALE_RUN');
     const sync=!!log.pending.csv;
     log.recover(input);
     // Both commit and abort resolve the pending intent. Exceptions still block recovery.
     reconciled=true;
     if(sync&&input.discardPendingSync===true)return {mode:log.state.mode,nextAction:'report',reconciled:true};
   }
   const state=structuredClone(log.state),memory=readJournal(root);
   if(operation==='transfer')ensure(state.manager&&input.handoff,'HANDOFF_REQUIRED');
   authorize(state,operation,input);
   const context={state,memory,root,seq:log.seq,reconciled};
   const response=await perform(context);
   if(!write)return response;
   const {event,csv}=context;
   if(event||csv){
     const transaction=event?{position:memory.events.length,eventHash:hash(event),state}:
       {csv:{path:csv.path,before:csv.before,after:csv.after},state};
     log.save('intent',operation,{transaction});
     if(event)appendEvent(root,memory,event,event.action);
     else {writeCSV(dir,csv.path,csv.before,csv.content);sealCSV(state,csv);}
   }
   if(event||csv||hash(state)!==hash(log.state))log.save('commit',operation,{state});
   return response;
 }finally{if(write)unlinkSync(lock);}
}
