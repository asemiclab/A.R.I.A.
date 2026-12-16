import {randomUUID} from 'node:crypto';
import {ensure,hash,id,text} from '../../verification-before-completion/scripts/contract.mjs';
import {relative,sep} from 'node:path';
import {workspaceFiles} from '../../verification-before-completion/scripts/snapshot.mjs';
import {execute,reviewSeal} from '../../verification-before-completion/scripts/workflow.mjs';
import {capture,changeTask,tasks as memoryTasks} from '../../using-aria/scripts/tasks.mjs';
import {coordinate,checkCompletion,scopePaths} from '../../using-aria/scripts/coordination.mjs';
import {queue,active,validateTasks,graph} from './planner.mjs';
import {loadProfile,saveProfile} from './profiles.mjs';
import {bind,overview} from './team.mjs';
import {actor,git} from './store.mjs';
import {registry,patchCSV,config,sha} from './registry.mjs';
import {observe,metrics,usage} from './observe.mjs';

import {launch} from './launch.mjs';
import {chatCommand,directory,route,assigned} from './chats.mjs';

const now=()=>new Date().toISOString();
const latest=(events,k)=>events.findLast(e=>e.kind==='task'&&e.id===k);
const last=(r,k)=>r.attempts.findLast(a=>a.packet.taskId===k);
const item=(r,k)=>r.tasks.find(t=>t.id===k);
const same=(a,b)=>hash(a)===hash(b);
const decisionHash=(events,k)=>hash(events.filter(e=>e.kind==='decision'&&e.topic===k));
const number=(n,max)=>{ensure(Number.isSafeInteger(n)&&n>=1&&n<=max,'INVALID_LIMIT');return n;};
const core=(s)=>({schemaVersion:1,projectId:s.projectId,teamId:s.team.teamId,teamVersion:s.team.teamVersion,
 teamDigest:s.digest,libraryVersion:s.team.libraryVersion,runId:s.run.id});
const reserved=s=>s.run?.attempts.filter(a=>['issuing','running','review'].includes(a.phase))??[];
const identity=()=>actor().agentId||actor().threadId||actor().sessionId;
function own(c,a){
 ensure(assigned(c.state,a.packet.worker,identity()),'WRONG_WORKER');
 if(a.actor)ensure(same(a.actor,actor()),'WRONG_SESSION');
}
function peers(c){
 const r=c.state.run,partials=new Map();
 for(const a of r.attempts)if(a.partial)partials.set(a.packet.taskId+'@'+(a.packet.expectedRevision+1),a.partial);
 // Never derive an authorization from the worker's current working tree.
 return {partials,registry:r.registry?.authorizedChange};
}
function freeze(c,a){
 const scope=a.packet.scope.map(s=>s.toLowerCase());
 a.partial=[...workspaceFiles(c.root)].filter(([k])=>scope.some(p=>
   k.toLowerCase()===p||k.toLowerCase().startsWith(p+'/'))).map(([k,v])=>[k,v.change]);
}
function begin(c,x){
 const s=c.state;
 ensure(s.team&&!s.pending&&!reserved(s).length&&(!s.run||['stopped','complete'].includes(s.mode)),'RUN_IN_PROGRESS_OR_NO_TEAM');
 const tasks=x.tasks;validateTasks(tasks);
 const reg=config(x.registry);
 if(reg){
   const rows=registry(reg.path).tasks;graph(rows);
   const path=relative(c.root,reg.path).split(sep).join('/');
   const name=path.toLowerCase();
   if(reg.allowWrite&&!path.startsWith('../')){
     const entry=workspaceFiles(c.root).get(path);
     if(entry)reg.baseline={path,index:entry.index};
   }
   ensure(!tasks.some(t=>t.scope?.some(p=>name===p.toLowerCase()||name.startsWith(p.toLowerCase()+'/'))),'REGISTRY_SCOPE_CONFLICT');
   for(const t of tasks){
     const row=rows.find(v=>v.id===t.id);
     ensure(row&&same(row.after,t.after??[])&&row.goal===t.goal,'REGISTRY_TASK_MISMATCH '+t.id);
     Object.assign(t,{contract:row.contract,status:row.status,test:row.test,criterion:row.criterion,due:row.due});
   }
 }
 for(const t of tasks){
   if(t.scope?.length)scopePaths(c.root,t.scope);
   ensure(!latest(c.memory.events,t.id),'EXISTING_TASK_USE_NEW_INTERNAL_ID '+t.id);
   for(const role of [t.worker,t.reviewer])if(role)ensure(role!==identity()&&role!=='monitor'&&role!=='manager','RESERVED_ACTOR');
   if(t.worker)id(t.worker);
   if(t.test==='T01'&&t.id==='P02')ensure(t.interimDecision&&text(t.interimDecision,'P02 interim decision'),'P02_INTERIM_DECISION_REQUIRED');
   if(t.test==='T01'&&t.id==='P07')ensure(t.checks?.includes('T01'),'FULL_T01_REQUIRED');
   if(t.reviewer)id(t.reviewer);
   if(t.checks)t.checks.forEach(id);
 }
 const startedAt=now();
 const r=s.run={id:randomUUID(),startedAt,managerAt:startedAt,goal:text(x.goal,'goal'),tasks,registry:reg,
   attempts:[],priorities:{},capacity:number(x.capacity??1,64),intervalMinutes:number(x.intervalMinutes??15,1440),
   tokenLimit:x.tokenLimit===undefined?null:number(x.tokenLimit,Number.MAX_SAFE_INTEGER),
   samples:[],owner:x.owner?id(x.owner):'owner',delegation:x.delegation??null};
 if(r.delegation){
   const d=r.delegation;
   ensure(d.projectId===s.projectId&&Date.parse(d.expires)>Date.now()&&Array.isArray(d.tasks)&&d.tasks.length,'INVALID_DELEGATION');
   text(d.reference,'reference');id(d.by);
   for(const k of d.tasks)ensure(item(r,k)?.internal===true,'INTERNAL_ONLY');
 }
 s.mode='running';
 return {runId:r.id,mode:s.mode,capacity:r.capacity,scope:tasks.map(t=>t.id)};
}
function contractCheck(t,r,rows,allowBlockReplay=false){
 if(!r.registry)return;
 const matches=rows.filter(v=>v.id===t.id),row=matches[0];
 ensure(matches.length===1&&row.contract===t.contract,'CHANGED_CONTRACT '+t.id);
 const phase=last(r,t.id)?.phase;
 ensure((row.status!=='Заблокировано'||allowBlockReplay)&&(row.status!=='Принято'||phase==='accepted')
   &&(phase||row.status==='Запланировано'),'REGISTRY_STATUS_CONFLICT '+t.id);
 ensure((!row.worker||row.worker===t.worker)&&(!row.reviewer||row.reviewer===t.reviewer),'REGISTRY_ASSIGNMENT_CONFLICT '+t.id);
}
function inputSnapshot(c,t){
 return {baseCommit:git('rev-parse','--verify','HEAD'),inputDigests:capture(c.root,t.inputs),
   decisionRefs:decisionHash(c.memory.events,t.id)};
}
function checkChain(r,t,rows,seen=new Set()){
 if(seen.has(t.id))return;
 seen.add(t.id);contractCheck(t,r,rows);
 for(const dep of t.after??[])checkChain(r,item(r,dep),rows,seen);
}
function confirm(c,a){
 const {state:s,memory:{events}}=c,r=s.run,p=a.packet,t=item(r,p.taskId);
 ensure(s.digest===p.teamDigest&&p.runId===r.id,'STALE_RUN');
 const rows=r.registry?registry(r.registry.path).tasks:[];
 if(r.registry)graph(rows);
 checkChain(r,t,rows);
 const verified=new Set(plan(c).verified);
 for(const dep of t.after??[])ensure(verified.has(dep),'STALE_DEPENDENCY');
 const snap=inputSnapshot(c,t);
 for(const key of Object.keys(snap))ensure(same(p[key],snap[key]),'STALE_'+key);
 for(const dep of t.after??[]){
   const d=latest(events,dep);
   ensure(d?.action==='done'&&d.revision===p.dependencies.find(x=>x.id===dep)?.revision,'STALE_DEPENDENCY');
   checkCompletion(c.root,events,dep);
 }
}
function canRetry(events,a,record){
 const p=a.packet;
 if(!a.actor)return record.revision===p.expectedRevision&&['cancel','checkpoint'].includes(record.action);
 if(record.revision!==p.expectedRevision+2||record.action!==(a.files?'checkpoint':'cancel'))return false;
 const claim=events.findLast(e=>e.kind==='task'&&e.id===p.taskId&&e.revision===p.expectedRevision+1);
 return claim?.action==='start'&&claim.parameters===hash(p.packetDigest);
}
function plan(c){
 const {state:s,memory:{events}}=c,r=s.run;
 const verified=[],stale=[],reasons=Object.create(null),busy=active(s).map(a=>item(r,a.packet.taskId));
 const rows=r.registry?registry(r.registry.path).tasks:[];
 if(r.registry)graph(rows);
 for(const t of r.tasks){
   const a=last(r,t.id);
   try{
     const recordedBlock=rows.find(v=>v.id===t.id)?.status==='Заблокировано'&&['blocked','failed'].includes(a?.phase);
     contractCheck(t,r,rows,recordedBlock);
     // An external writer can take this ID after begin, even on unrelated paths.
     // A rejected review keeps its checkpoint, cancellation keeps its cancel
     // record, and a lost pre-ack delivery has written no new revision.
     const record=latest(events,t.id);
     if(record&&(!a||a.phase==='failed'&&!canRetry(events,a,record))){
       reasons[t.id]='MEMORY_ID_BUSY';continue;
     }
     if(recordedBlock){reasons[t.id]='REGISTRY_BLOCKED';continue;}
     if(a?.phase==='accepted'){
       const d=latest(events,t.id);
       ensure(d?.action==='done'&&d.revision===a.acceptedRevision,'STALE_ACCEPTANCE');
       ensure(a.seal===reviewSeal(c.root,t.id),'STALE_REVIEW');
       checkCompletion(c.root,events,t.id);verified.push(t.id);
     }else if(a&&['issuing','running','review','blocked'].includes(a.phase))reasons[t.id]=a.phase;
     else if(a?.packet.attempt>=(t.maxAttempts??2))reasons[t.id]='ATTEMPT_LIMIT';
     else if(t.inputs?.length&&(t.after??[]).every(k=>last(r,k)?.phase==='accepted')){
       try{capture(c.root,t.inputs);}catch{reasons[t.id]='INPUT_UNAVAILABLE';}
     }
   }catch(e){if(a)stale.push(t.id);reasons[t.id]=e.message;}
 }
 // Include invalidated ancestors for schedule's transitive proof check.
 const historical=r.tasks.filter(t=>last(r,t.id)?.phase==='accepted').map(t=>t.id);
 // The registry owns the current status. Keep the approved task and policy immutable.
 const statusById=new Map(rows.map(row=>[row.id,row.status]));
 const scheduled=r.registry?r.tasks.map(t=>({...t,status:statusById.get(t.id)})):r.tasks;
 // External tasks may acquire paths after the team starts. Respect their claims
 // on every dispatch, including input/write conflicts. ack still checks races.
 const claims=memoryTasks(events).filter(e=>e.action==='start'&&!busy.some(t=>t.id===e.id))
   .map(e=>({id:e.id,scope:e.scope,inputs:e.inputs.map(i=>i.path)}));
 const q=queue(scheduled,s.team,{verified:historical,stale,busy,reasons,capacity:r.capacity,
   reserved:[...claims,...r.attempts.filter(a=>a.phase==='review').map(a=>item(r,a.packet.taskId))],priorities:r.priorities});
 return {...q,verified:verified.filter(k=>!q.invalidated.includes(k))};
}
function issue(c){
 const s=c.state,r=s.run;
 ensure(s.mode==='running'&&!s.pending,'NOT_RUNNING');
 ensure(!r.tokenLimit||usage(r.samples).knownTokens<r.tokenLimit,'TOKEN_LIMIT');
 const q=plan(c),t=item(r,q.batch[0]);
 ensure(t,'NO_READY_TASK');
 const events=c.memory.events,expectedRevision=latest(events,t.id)?.revision??0;
 const attempt=(last(r,t.id)?.packet.attempt??0)+1;
 const packet={...core(s),taskId:t.id,parentId:t.parentId??null,attempt,expectedRevision,dispatchId:randomUUID(),
   role:t.role,reviewerRole:t.reviewerRole,worker:t.worker,reviewer:t.reviewer,goal:t.goal,checks:t.checks,
   inputs:t.inputs,scope:t.scope,resources:t.resources??[],example:t.example,schema:t.schema,
   dependsOn:t.after??[],dependencies:(t.after??[]).map(k=>({id:k,revision:latest(events,k).revision})),
   forbidden:['publish','delegate','change-contract'],maxAttempts:t.maxAttempts??2,policyRef:hash(t),...inputSnapshot(c,t)};
 packet.packetDigest=hash(packet);
 r.attempts.push({packet,phase:'issuing',progressAt:now()});
 return {packet,nextAction:'dispatch-once-then-worker-ack',...route(s,packet)};
}
function lookup(s,x){
 const a=s.run.attempts.find(y=>y.packet.dispatchId===x.dispatchId);
 ensure(a&&a.packet.packetDigest===x.packetDigest&&last(s.run,a.packet.taskId)===a,'STALE_OR_UNKNOWN_DISPATCH');
 return a;
}
function ack(c,a){
 const {state:s,memory:{events}}=c,p=a.packet;
 own(c,a);
 if(a.phase==='running'){confirm(c,a);return {phase:a.phase,duplicate:true};}
 ensure(a.phase==='issuing'&&s.mode==='running'&&!s.pending,'NOT_ISSUING');
 confirm(c,a);
 c.event=coordinate(c.root,events,'start',{id:p.taskId,topic:p.taskId,expectedRevision:p.expectedRevision,scope:p.scope,
  inputs:p.inputs,parameters:p.packetDigest,dependsOn:p.dependsOn});
 a.phase='running';a.actor=actor();a.startedAt=a.progressAt=now();
 return {phase:a.phase,revision:c.event.revision};
}
function stopAttempt(c,a,x){
 const r=c.state.run,p=a.packet;
 const reason=text(x.reason,'reason');
 ensure(['issuing','running','review'].includes(a.phase),'ALREADY_FINISHED');
 if(a.phase==='running'){
   ensure(x.stopped===true&&x.approval?.by===r.owner,'CONFIRMED_STOP_AND_RELEASE_REQUIRED');
   freeze(c,a);
   c.event=coordinate(c.root,c.memory.events,'release',{id:p.taskId,expectedRevision:p.expectedRevision+1,reason,approval:x.approval});
 }else if(a.phase==='issuing')ensure(x.stopped===true&&text(x.reference,'reference'),'UNKNOWN_DELIVERY');
 a.phase='failed'; a.reason=reason;a.progressAt=now();
 return {phase:a.phase};
}
function result(c,a,x){
 own(c,a);
 const {state:s,memory:{events}}=c,p=a.packet,r=s.run,k=p.taskId;
 const stamp=hash(x);
 if(a.resultHash===stamp)return {phase:a.phase,duplicate:true};
 ensure(a.phase==='running','NOT_RUNNING');
 ensure(x.agentId===p.worker&&x.runId===r.id&&x.taskId===k&&x.attempt===p.attempt,'WRONG_ATTEMPT');
 const common={id:k,expectedRevision:p.expectedRevision+1};
 if(x.outcome==='review'){
   confirm(c,a);
   const exceptions=peers(c);
   exceptions.firstClaim=events.find(e=>e.kind==='task'&&e.id===k&&e.action==='start');
   const report=coordinate(c.root,events,'scope',k,exceptions);
   ensure(report.ok&&Array.isArray(x.changedPaths)&&same([...report.inside].sort(),[...x.changedPaths].sort()),'DIFF_MISMATCH');
   ensure(x.files===undefined||Array.isArray(x.files)&&report.inside.every(path=>x.files.includes(path)),'INCOMPLETE_OUTPUTS');
   ensure(Array.isArray(x.evidenceRefs)&&x.evidenceRefs.length>0&&x.evidenceRefs.every(v=>typeof v==='string'&&v.trim()),'MISSING_EVIDENCE');
   ensure(!x.blockers?.length,'OPEN_BLOCKERS');
   c.event=coordinate(c.root,events,'verify',{...common,files:x.files??x.changedPaths,confirmation:text(x.next,'next')},exceptions);
   a.evidenceRefs=x.evidenceRefs;a.files=c.event.files.map(f=>f.path);a.phase='review';
 }else{
   ensure(['failed','blocked','interrupted'].includes(x.outcome),'INVALID_OUTCOME');
   const reason=text(x.reason,'reason');
   freeze(c,a);
   c.event=coordinate(c.root,events,'cancel',{...common,reason});
   const repeated=r.attempts.some(b=>b!==a&&b.packet.taskId===k&&b.reason===reason);
   a.phase=repeated||x.outcome==='blocked'||p.attempt>=p.maxAttempts?'blocked':'failed';a.reason=reason;
 }
 a.progressAt=now();a.resultHash=stamp;
 return {phase:a.phase,revision:c.event.revision};
}
async function attest(c,a,x){
 const p=a.packet;
 ensure(a.phase==='review'&&!active(c.state).length,'REVIEW_BARRIER');
 const who=actor();
 ensure(assigned(c.state,p.reviewer,identity())&&p.reviewer!==p.worker&&
   !(who.threadId&&who.threadId===a.actor.threadId)&&
   !(who.sessionId&&who.sessionId===a.actor.sessionId),'INDEPENDENT_REVIEWER_REQUIRED');
 confirm(c,a);
 const status=await execute(c.root,['status',p.taskId]);
 ensure(status.ready&&status.digest===x.digest&&status.reviewer&&status.evidence,'FRESH_REVIEW_REQUIRED');
 a.attestation={actor:who,reviewer:p.reviewer,digest:status.digest,provider:status.reviewer,
   evidence:status.evidence,review:status.last.file,reference:text(x.reference,'review reference')};
 return {phase:a.phase,attested:true,digest:status.digest};
}
async function accept(c,a,x){
 const {state:s,memory:{events}}=c,r=s.run,p=a.packet,k=p.taskId,t=item(r,k);
 ensure(a.phase==='review'&&active(s).length===0,'REVIEW_BARRIER');
 confirm(c,a);
 const ev=latest(events,k);
 ensure(ev?.action==='checkpoint'&&ev.revision===p.expectedRevision+2,'STALE_CHECKPOINT');
 checkCompletion(c.root,events,k);
 const approval=x.approval;
 ensure(approval?.decision==='accept'&&approval.by!==p.worker&&x.reviewer===p.reviewer,'APPROVAL_REQUIRED');
 if(approval.by!==r.owner){
   const d=r.delegation;
   ensure(t.internal===true&&d&&d.by===approval.by&&d.reference===approval.reference&&d.tasks.includes(k)
     &&d.projectId===s.projectId&&Date.parse(d.expires)>Date.now(),'NO_VALID_DELEGATION');
 }
 const status=await execute(c.root,['status',k]);
 ensure(status.ready&&status.digest===x.digest&&status.reviewer&&status.evidence,'FRESH_REVIEW_REQUIRED');
 const proof=a.attestation;
 ensure(proof&&proof.reviewer===p.reviewer&&proof.digest===status.digest&&proof.provider===status.reviewer
   &&proof.evidence===status.evidence&&proof.review===status.last.file,'INDEPENDENT_ATTESTATION_REQUIRED');
 if(t.id==='P02'&&t.test==='T01')ensure(t.interimDecision,'P02_INTERIM_DECISION_REQUIRED');
 if(t.id==='P07'&&t.test==='T01'){
   const cases=status.rows.flatMap(row=>row.checks.filter(test=>test.check==='T01'&&test.status==='passed').map(test=>test.case));
   ensure(['empty','api','worker','create','restart','persist','no-demo'].every(v=>cases.includes(v)),'INCOMPLETE_T01');
 }
 const names=status.rows.flatMap(row=>row.checks.map(test=>test.check));
 ensure(p.checks.every(v=>names.includes(v))&&a.files.every(f=>status.rows.some(row=>row.files.includes(f))),'INCOMPLETE_CHECKS');
 c.event=changeTask(c.root,events,'done',{id:k,expectedRevision:ev.revision,approval,
    confirmation:'Reviewed '+status.digest+' / '+status.evidence});
 a.seal=reviewSeal(c.root,k);
 a.acceptedRevision=c.event.revision;a.phase='accepted';a.digest=x.digest;a.progressAt=now();
 if(r.tasks.every(v=>last(r,v.id)?.phase==='accepted')){
   const final=plan({...c,memory:{events:[...events,c.event]}});
   if(final.verified.length===r.tasks.length){s.mode='complete';r.endedAt=now();}
 }
 return {phase:a.phase,mode:s.mode,evidenceRefs:[status.evidence],revision:a.acceptedRevision};
}
function sync(c,x){
 const s=c.state,r=s.run,k=id(x.taskId),a=last(r,k);
 ensure(r.registry&&a,'NO_BOUND_REGISTRY_TASK');
 const reg=registry(r.registry.path);
 graph(reg.tasks);
 const blocked=reg.tasks.find(t=>t.id===k)?.status==='Заблокировано';
 contractCheck(item(r,k),r,reg.tasks,['blocked','failed'].includes(a.phase));
 const fields={'Исполнитель':a.packet.worker,'Проверяющий':a.packet.reviewer};
 const started=r.attempts.find(v=>v.packet.taskId===k&&v.startedAt)?.startedAt;
 if(started&&reg.names.includes('Фактическое начало'))fields['Фактическое начало']=started;
 if(a.phase==='accepted'){
   ensure(plan(c).verified.includes(k),'STALE_ACCEPTANCE');
   Object.assign(fields,{'Статус':'Принято','Сборка':text(x.build,'build'),'Ссылка на протокол':text(x.protocol,'protocol'),
    'Фактический финиш':a.progressAt,'Блокер':'','Следующая проверка':''});
 }else if(a.phase==='blocked'||a.phase==='failed'){
   Object.assign(fields,{'Статус':'Заблокировано','Блокер':a.reason,'Следующая проверка':text(x.nextCheck,'nextCheck')});
 }else{
   ensure(['running','review'].includes(a.phase),'DELIVERY_UNCONFIRMED');
   fields['Статус']=a.phase==='review'?'На проверке':'В работе';
 }
 const content=patchCSV(reg,k,fields),after=sha(content);
 if(blocked)ensure(after===reg.sha256,'REGISTRY_STATUS_CONFLICT');
 const applied=r.registry.allowWrite&&x.apply===true;
 if(applied&&reg.sha256!==after){
   ensure(x.expectedHash===reg.sha256,'REGISTRY_CONFLICT');
   const baseline=r.registry.baseline;
   if(baseline)ensure(workspaceFiles(c.root).get(baseline.path)?.index===baseline.index,'REGISTRY_INDEX_CHANGED');
   delete r.registry.authorizedChange;
   c.csv={content,after,path:reg.full,before:reg.sha256};
 }
 if(applied)a.syncFields=fields;
 return {fields,expectedHash:reg.sha256,after,synchronized:applied||reg.sha256===after};
}
function summary(c){
 const s=c.state,r=s.run;
 if(!r)return {...overview(s),chats:directory(s)};
 const q=plan(c),pending=active(s).map(a=>a.packet.dispatchId);
 const reg=r.registry?registry(r.registry.path):null,rows=reg?.tasks??[];
 const tasks=r.tasks.map(t=>{
   const a=last(r,t.id);
   const phase=q.invalidated.includes(t.id)?'stale':a?.phase??'planned';
   const status=rows.find(row=>row.id===t.id)?.status;
   const target={planned:'Запланировано',running:'В работе',review:'На проверке',accepted:'Принято',
     failed:'Заблокировано',blocked:'Заблокировано'}[phase];
   let synchronized=!!target&&status===target&&!q.invalidated.includes(t.id);
   if(reg&&synchronized&&a){
     try{
       const fields=a.syncFields?.['Статус']===target?a.syncFields:
         ['running','review'].includes(phase)?sync(c,{taskId:t.id}).fields:null;
       synchronized=!!fields&&sha(patchCSV(reg,t.id,fields))===reg.sha256;
     }catch{synchronized=false;}
   }
   return {id:t.id,worker:t.worker,reviewer:t.reviewer,phase,registryStatus:status,
     synchronized:r.registry?synchronized:undefined,
     reason:a?.reason??(q.blocked.includes(t.id)?'DEPENDENCIES':q.waiting[t.id]),after:t.after,
     dispatchId:a?.packet.dispatchId,packetDigest:a?.packet.packetDigest,
     progressAt:a?.progressAt,evidenceRefs:a?.evidenceRefs,actor:a?.actor};
 });
 const mode=s.mode==='complete'&&q.verified.length!==r.tasks.length?'stale':s.mode;
 return {...overview(s),chats:directory(s,q.invalidated),mode,runId:r.id,goal:r.goal,active:pending,tasks,queue:q,metrics:metrics(r),
   progress:{accepted:q.verified.length,total:tasks.length},monitor:observe(s),capacity:r.capacity,
   nextAction:s.pending?'reconcile-team':mode!=='running'?mode:q.batch.length?'next':'check-blockers-or-results'};
}
export async function perform(c,op,x){
 const s=c.state,r=s.run;
 if(op.startsWith('chat-')&&op!=='chat-review'){
   const invalidated=r&&r.attempts.some(a=>a.phase==='accepted')?plan(c).invalidated:[];
   if(op==='chat-list')return directory(s,invalidated)??{members:[],manager:null};
   return chatCommand(s,op,x,invalidated);
 }
 if(op==='transfer')return {mode:s.mode,manager:s.manager,switchPending:!!s.pending};
 if(op==='team-show')return {...overview(s),active:active(s).map(a=>a.packet.worker)};
 if(op==='team-detach'){bind(s,x,true,reserved(s));return overview(s);}
 if(op==='team-attach'){
   const saved=x.profileId!==undefined;
   ensure(saved!==(x.team!==undefined)&&(x.profileVersion===undefined||saved),'EXPECTED_ONE_TEAM_SOURCE');
   ensure(x.saveProfile===undefined||typeof x.saveProfile==='boolean','INVALID_SAVE_OPTION');
   const team=saved?loadProfile(x.profileId,x.profileVersion):x.team;
   bind(s,{...x,team},false,reserved(s));
   const profile=!saved&&x.saveProfile!==false?saveProfile(team):null;
   return {...overview(s),profile};
 }
 if(op==='team-start')return launch(c,x,begin,summary);
 if(op==='begin')return begin(c,x);
 if(op==='monitor'){
   const observation=observe(s,Date.now(),x.seen??[]);
   if(!r)return observation;
   const q=plan(c);
   return {...observation,invalidated:q.invalidated,blocked:q.blocked,
     issues:r.attempts.filter(a=>['failed','blocked'].includes(a.phase)&&last(r,a.packet.taskId)===a)
       .map(a=>({id:a.packet.taskId,phase:a.phase,reason:a.reason}))};
 }
 if(op==='report')return summary(c);
 ensure(r,'NO_RUN');
 if(x.runId)ensure(x.runId===r.id,'STALE_RUN');
 if(op==='resume'){
   // Recovery can finish an acceptance or settle a CSV write on an already closed run.
   if(c.reconciled&&s.mode==='complete')return {...summary(c),reconciled:true};
   ensure(!s.pending&&s.mode!=='complete','TEAM_OR_RUN_CLOSED');
   for(const a of active(s)){
     confirm(c,a);
     if(a.phase==='running'){
       const cur=latest(c.memory.events,a.packet.taskId);
       ensure(cur?.action==='start'&&cur.revision===a.packet.expectedRevision+1,'CLAIM_MISMATCH');
     }
   }
   s.mode='running';r.managerAt=now();delete r.endedAt;
   return summary(c);
 }
 if(op==='stop'||op==='pause'){
   ensure(s.mode!=='complete','RUN_CLOSED');
   s.mode=op==='stop'?'stopped':'paused';r.managerAt=now();
   if(op==='stop')r.endedAt=now();
   return {mode:s.mode,unconfirmed:active(s).map(a=>a.packet.dispatchId)};
 }
 if(['priority','next','heartbeat','revoke','release','accept'].includes(op))r.managerAt=now();
 if(op==='next')return issue(c);
 if(op==='priority'){
   ensure(item(r,id(x.taskId))&&Number.isSafeInteger(x.priority),'INVALID_PRIORITY');
   r.priorities[x.taskId]=x.priority;return plan(c);
 }
 if(op==='revoke'){r.delegation=null;return {revoked:true};}
 if(op==='heartbeat'){
   r.samples.push(...(x.samples??[]));return usage(r.samples);
 }
 if(op==='sync')return sync(c,x);
 const a=lookup(s,x);
 switch(op){
 case 'chat-review':{
   ensure(s.chats&&s.mode==='running'&&!s.pending&&a.phase==='review'&&!active(s).length&&!a.reviewIssued,'REVIEW_NOT_READY_OR_ALREADY_ISSUED');
   confirm(c,a);a.reviewIssued=now();
   return route(s,a.packet,true);
 }
 case 'ack':return ack(c,a);
 case 'result':return result(c,a,x);
 case 'attest':return attest(c,a,x);
 case 'accept':return accept(c,a,x);
 case 'release':return stopAttempt(c,a,x);
 case 'progress':{
   own(c,a);ensure(a.phase==='running','NOT_RUNNING');
   const ref=text(x.evidence,'evidence');
   if(a.progress!==ref){a.progress=ref;a.progressAt=now();delete a.expectedEnd;}
   if(x.expectedEnd){ensure(Date.parse(x.expectedEnd)>Date.now(),'INVALID_END');a.expectedEnd=x.expectedEnd;}
   return {progressAt:a.progressAt};
 }
 case 'availability':a.unavailable=x.available!==true;return {unavailable:a.unavailable};
 default:throw Error('UNKNOWN_OPERATION');
 }
}
