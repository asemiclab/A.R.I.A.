import {randomUUID} from 'node:crypto';
import {realpathSync} from 'node:fs';
import {relative,isAbsolute,sep} from 'node:path';
import {ensure,id,text,fields} from '../../verification-before-completion/scripts/contract.mjs';
import {actor} from './store.mjs';
import {base} from './team.mjs';

// The host executes returned operations. No Desktop database access or writes to profiles.
const icons={idle:'⚪',issuing:'📨',running:'🟢',review:'🔎',accepted:'✅',failed:'🔴',blocked:'🔴',
 stale:'🟠',paused:'⏸',stopped:'⏹',unavailable:'🔴'};
const open=a=>['issuing','running','review'].includes(a.phase);
const row=(s,key)=>s.chats.members.find(m=>m.id===key);
const involved=(a,key)=>[a.packet.worker,a.packet.reviewer].includes(key);
const marker=m=>'A.R.I.A. #'+m.creationId;
function label(v){
 ensure(typeof v==='string'&&/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._()#+-]{0,47}$/u.test(v)&&v===v.trim(),'INVALID_CHAT_NAME');
 return v;
}
function verify(thread,path){
 ensure(thread?.kind==='codex'&&thread.hostId==='local'&&thread.archived!==true&&!thread.archivedAt
   &&!['archived','deleted'].includes(thread.status?.type)&&isAbsolute(thread.cwd)
   &&realpathSync.native(thread.cwd)===path,'WRONG_DESKTOP_THREAD');
 return id(thread.id);
}
function manager(s){
 return {threadId:s.manager.threadId,title:'👑 A.R.I.A. | Управляющий · '+s.chats.label};
}
function describe(s,m,invalidated){
 const attempts=s.run?.attempts??[];
 const a=attempts.findLast(a=>open(a)&&a.packet.worker===m.id)
   ??attempts.findLast(a=>a.phase==='review'&&a.reviewIssued&&a.packet.reviewer===m.id)
   ??attempts.findLast(a=>a.packet.worker===m.id||a.reviewIssued&&a.packet.reviewer===m.id);
 const taskId=a?.packet.taskId;
 const phase=!a?'idle':invalidated.includes(taskId)?'stale':a.unavailable?'unavailable':
   open(a)&&['paused','stopped'].includes(s.mode)?s.mode:a.phase;
 const title=icons[phase]+' A.R.I.A. | '+String(m.number).padStart(2,'0')+' '+m.name+' · '+s.chats.label;
 return {...m,title,phase,taskId,progress:a?.progress,reason:a?.reason,
   connection:m.threadId?'bound':m.creationId?'pending':'missing'};
}
export function directory(s,invalidated=[]){
 if(!s.chats)return;
 return {desktopProjectId:s.chats.projectId,hostId:'local',manager:manager(s),
   members:s.chats.members.map(m=>describe(s,m,invalidated))};
}
function configure(s,{project,thread,members,label:caption},invalidated){
 ensure(s.team&&!s.pending&&s.manager.threadId,'DESKTOP_MANAGER_REQUIRED');
 ensure(project?.hostId==='local'&&project.projectKind==='local'&&isAbsolute(project.path),'LOCAL_PROJECT_REQUIRED');
 const path=realpathSync.native(project.path),rel=relative(path,s.root);
 ensure(!isAbsolute(rel)&&rel.split(sep)[0]!=='..'&&verify(thread,path)===s.manager.threadId,'PROJECT_MISMATCH');
 const projectId=id(project.projectId);
 ensure(Array.isArray(members)&&members.length>0&&members.length<=64,'EXPECTED_1_TO_64_AGENTS');
 const names=new Set(['manager','monitor']);
 const roster=members.map((m,i)=>{
   fields(m,['id','role','name'],'member');
   const key=id(m.id);
   ensure(!names.has(key)&&key!==s.manager.threadId&&base(s.team,m.role)&&m.role!=='manager','INVALID_MEMBER');
   names.add(key);
   return {id:key,role:m.role,name:label(m.name),number:i+1};
 });
 const name=caption===undefined?s.projectId:label(caption);
 if(s.chats){
   ensure(s.chats.projectId===projectId&&s.chats.path===path,'PROJECT_MISMATCH');
   // Never silently recycle a slot for a different identity or role.
   ensure(s.chats.members.every((m,i)=>roster[i]?.id===m.id&&roster[i].role===m.role),'ROSTER_CONFLICT');
   roster.forEach((m,i)=>Object.assign(m,{...s.chats.members[i],name:m.name}));
 }else ensure(!s.run?.attempts.some(open),'ACTIVE_NATIVE_DISPATCH');
 s.chats={projectId,path,label:name,members:roster};
 return directory(s,invalidated);
}
export function chatCommand(s,op,x,invalidated){
 if(op==='chat-open')return configure(s,x,invalidated);
 ensure(s.chats,'NO_CHAT_TEAM');
 if(op==='chat-inbox'){
   const self=s.chats.members.find(m=>m.threadId&&m.threadId===actor().threadId);
   ensure(self,'UNBOUND_THREAD');
   const packets=(s.run?.attempts??[]).filter(a=>open(a)&&(a.packet.worker===self.id||
     a.phase==='review'&&a.reviewIssued&&a.packet.reviewer===self.id)).map(a=>a.packet);
   return {member:self.id,manager:manager(s),packets,mode:s.mode==='complete'&&invalidated.length?'stale':s.mode};
 }
 const m=row(s,id(x.member));
 ensure(m,'UNKNOWN_MEMBER');
 if(op==='chat-prepare'){
   const view=describe(s,m,invalidated);
   if(m.threadId)return {member:view,nextAction:'reuse'};
   if(m.creationId)return {member:view,nextAction:'reconcile-creation'};
   m.creationId=randomUUID();
   const prompt=marker(m)+'\nВы — '+m.name+' ('+m.id+', '+m.role+'). Проект '+s.projectId+', Git: '+s.root+
     '. Управляющий — '+manager(s).title+' ('+s.manager.threadId+'). Подтвердите готовность. Дождитесь отдельного поручения. Не меняйте файлы и не делегируйте работу.';
   return {create:{title:view.title,prompt,target:{type:'project',projectId:s.chats.projectId,environment:{type:'local'}}},nextAction:'create-once'};
 }
 if(op==='chat-bind'||op==='chat-check'){
   const threadId=verify(x.thread,s.chats.path);
   ensure(m.creationId&&x.thread.preview?.split(/\r?\n/)[0]===marker(m),'CREATION_RECEIPT_REQUIRED');
   ensure((!m.threadId||m.threadId===threadId)&&threadId!==s.manager.threadId&&
     !s.chats.members.some(n=>n!==m&&n.threadId===threadId),'THREAD_CONFLICT');
   if(op==='chat-check'){
     ensure(m.threadId===threadId&&x.thread.status?.type==='idle','CHAT_BUSY_OR_UNBOUND');
     return describe(s,m,invalidated);
   }
   m.threadId=threadId;
   return describe(s,m,invalidated);
 }
 ensure(op==='chat-reset'&&m.creationId&&x.creationId===m.creationId&&x.confirmedAbsent===true&&text(x.reference,'history check'),'CHECK_HISTORY_FIRST');
 ensure(!s.run?.attempts.some(a=>open(a)&&involved(a,m.id)),'ACTIVE_DISPATCH');
 delete m.threadId;delete m.creationId;
 return {nextAction:'chat-prepare'};
}
export function assigned(s,key,identity){
 return s.chats?!!actor().threadId&&row(s,key)?.threadId===actor().threadId:key===identity;
}
export function route(s,p,review=false){
 if(!s.chats)return {};
 const worker=row(s,p.worker),reviewer=row(s,p.reviewer);
 ensure(worker?.threadId&&reviewer?.threadId&&worker.role===p.role&&reviewer.role===p.reviewerRole,'CHAT_BINDING_REQUIRED');
 const target=review?reviewer:worker;
 const prompt='A.R.I.A. '+s.projectId+' / '+p.taskId+' / '+p.dispatchId+'\nGit: '+s.root+
   '. Прочитайте chat-inbox через orchestrator.mjs из навыка orchestrating-agents. Сверьте dispatchId и packetDigest '+p.packetDigest+
   '. '+(review?'Независимо проверьте результат по контракту. Используйте attest только при наличии доказательств.':
   'Подтвердите через ack до изменений. Выполните только порученную задачу, сообщите progress и result.')+
   ' Не делегируйте. Управляющий — '+manager(s).title+' ('+s.manager.threadId+').';
 return {delivery:{hostId:'local',threadId:target.threadId,prompt},nextAction:review?'send-review-once':'send-once-then-worker-ack'};
}
