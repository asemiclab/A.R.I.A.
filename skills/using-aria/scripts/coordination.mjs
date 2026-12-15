import {lstatSync, realpathSync} from 'node:fs';
import {join, relative, sep} from 'node:path';
import {ensure,fields,hash,id,text} from '../../verification-before-completion/scripts/contract.mjs';
import {workspaceFiles} from '../../verification-before-completion/scripts/snapshot.mjs';
import {capture,evidencePath,resume,tasks} from './tasks.mjs';
import {identify} from './actor.mjs';

const latest=(events,key)=>events.findLast(e=>e.kind==='task' && e.id===key);
const fold=path=>path.normalize('NFC').toLowerCase();
const under=(path,dir)=>fold(path)===fold(dir)||fold(path).startsWith(fold(dir)+'/');
const touches=(a,b)=>under(a,b)||under(b,a);
const includes=(scope,path)=>scope.some(dir=>process.platform==='win32'
  ? under(path,dir) : path===dir || path.startsWith(dir+'/'));
const conflict=(a,b)=>a.some(x=>b.some(y=>touches(x,y)));
const pending=events=>tasks(events).filter(e=>e.action==='start');
const topicDigest=(events,topic)=>hash(events.filter(e=>e.kind==='decision' && e.topic===topic));
const scopeDigest=(files,scope)=>hash([...files].filter(([p,f])=>f.content && includes(scope,p))
  .map(([path,f])=>[path,f.content]));
const fingerprint=(files,scope)=>[...files].filter(([p])=>!scope || includes(scope,p))
  .map(([p,f])=>[p,f.change]);

function owner() {
  const {client,threadId,sessionId,agentId}=identify();
  ensure(threadId || sessionId || agentId,'Set ARIA_AGENT_ID when no client session is available');
  return {client,threadId,sessionId:threadId?null:sessionId,agentId};
}
function paths(list) {
  ensure(Array.isArray(list) && list.length>0 && list.length<=512,'Expected 1..512 paths');
  for(const p of list) evidencePath(p);
  ensure(new Set(list.map(fold)).size===list.length,'Duplicate paths');
  return [...list].sort();
}
function scopePaths(root,list) {
  const scope=paths(list);
  for(const [i,path] of scope.entries()) {
    ensure(!scope.slice(0,i).some(p=>touches(p,path)),'Redundant scope: '+path);
    ensure(!touches('docs/aria/memory',path),'Memory journal is reserved');
    let current=root;
    for(const part of path.split('/')) {
      current=join(current,part);
      const stat=lstatSync(current,{throwIfNoEntry:false});
      if(!stat) break;
      ensure(!stat.isSymbolicLink(),'Linked scope: '+path);
      const actual=relative(root,realpathSync.native(current)).split(sep).join('/');
      ensure(fold(actual)===fold(relative(root,current).split(sep).join('/')),'Aliased scope: '+path);
    }
  }
  return scope;
}
function parameterDigest(value) {
  return hash(value===undefined ? null : text(value,'parameters'));
}
function state(root,events) {
  let files;
  return {root,events,files:()=>files??=workspaceFiles(root),checked:new Set()};
}

// A closed task remains historical fact. Reuse and dependency readiness always
// need a fresh check, even for an accepted task and its indirect prerequisites.
function currentBinding(s,event) {
  const b=event.binding;
  ensure(b,'No coordinated result: '+event.id);
  ensure(topicDigest(s.events,event.topic)===b.decisions,'Changed decisions: '+event.id);
  ensure(hash(capture(s.root,b.inputs.map(f=>f.path)))===hash(b.inputs),'Changed inputs: '+event.id);
  ensure(scopeDigest(s.files(),b.scope)===b.output,'Changed output scope: '+event.id);
  ensure(hash(capture(s.root,event.files.map(f=>f.path)))===hash(event.files),'Changed result: '+event.id);
  for(const dep of b.dependencies) dependency(s,dep.id,dep.revision);
}
function dependency(s,key,revision) {
  const result=latest(s.events,key);
  ensure(result?.action==='done' && result.approval?.decision==='accept' && result.binding,
    'Dependency must have an accepted coordinated result: '+key);
  ensure(revision===undefined || revision===result.revision,'Dependency revision changed: '+key);
  if(!s.checked.has(key)) {
    s.checked.add(key);
    try { currentBinding(s,result); }
    catch(error) { throw new Error('Dependency '+key+' is stale: '+error.message); }
  }
  return {id:key,revision:result.revision};
}
function start(s,data) {
  fields(data,['id','topic','expectedRevision','scope','inputs','parameters','dependsOn'],'start');
  const current=latest(s.events,id(data.id));
  ensure(!current || current.action==='cancel'||current.action==='checkpoint','Task already active or done');
  ensure(data.expectedRevision===(current?.revision??0),'Stale revision');
  ensure(typeof data.topic==='string' && /^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(data.topic),'Invalid topic');
  ensure(!current || current.topic===data.topic,'Task topic cannot change');
  const scope=scopePaths(s.root,data.scope);
  const names=paths(data.inputs);
  ensure(!conflict(scope,names),'Inputs must be outside write scope');
  for(const other of pending(s.events)) {
    ensure(!conflict(scope,other.scope),'Write overlap with '+other.id+' '+JSON.stringify(other.owner));
    ensure(!conflict(scope,other.inputs.map(x=>x.path)) && !conflict(other.scope,names),
      'Input/write overlap with '+other.id);
  }
  const deps=data.dependsOn??[];
  ensure(Array.isArray(deps)&&deps.length===new Set(deps).size&&!deps.includes(data.id),'Invalid dependencies');
  const dependencies=deps.map(key=>dependency(s,id(key)));
  return {kind:'task',action:'start',id:data.id,revision:data.expectedRevision+1,topic:data.topic,
    owner:owner(),scope,inputs:capture(s.root,names),parameters:parameterDigest(data.parameters),
    decisions:topicDigest(s.events,data.topic),dependencies,baseline:fingerprint(s.files())};
}

function scopeReport(s,task,exceptions) {
  ensure(task?.action==='start','No active claim');
  const before=new Map(task.baseline);
  const after=s.files();
  const inside=[],outside=[],parallel=[];
  // Peer scopes are reported separately. Paths cannot prove which process wrote them.
  const since=s.events.slice(s.events.indexOf(task)+1).filter(e=>e.kind==='task' && e.action==='start');
  const activeAtStart=pending(s.events.slice(0,s.events.indexOf(task)));
  const peers=[];
  for(const claim of [...activeAtStart,...since]) {
    if(claim.id===task.id) continue;
    const end=s.events.find(e=>e.kind==='task' && e.id===claim.id && e.revision===claim.revision+1);
    const frozen=end && exceptions?.partials?.get(claim.id+'@'+claim.revision);
    if(end && !end.binding && !frozen) continue;
    const initial=since.includes(claim)?new Map(claim.baseline):before;
    const final=end ? new Map(end.binding?.verifiedScope??frozen) : null;
    peers.push({initial,final,scope:claim.scope});
  }
  // Replay every reservation in journal order. The end of one must match
  // the start of the next. Include verified additions subsequently deleted.
  // A retry inherits the unfinished outputs of the first claim. Peer accounting
  // still starts at the most recent reservation, only own outputs accumulate.
  const baseline=exceptions?.firstClaim ? new Map(exceptions.firstClaim.baseline) : before;
  const paths=new Set([...baseline.keys(),...before.keys(),...after.keys()]);
  for(const peer of peers) if(peer.final) for(const path of peer.final.keys()) paths.add(path);
  for(const path of [...paths].sort()) {
    const observed=after.get(path)?.change;
    const original=before.get(path);
    if(includes(task.scope,path)) {
      if(baseline.get(path)!==observed) inside.push(path);
      continue;
    }
    let expected=original, continuous=true;
    for(const peer of peers) {
      if(!includes(peer.scope,path)) continue;
      if(peer.initial.get(path)!==expected) { continuous=false; break; }
      expected=peer.final ? peer.final.get(path) : observed;
    }
    if(exceptions?.registry?.path===path && exceptions.registry.change===observed) parallel.push(path);
    else if(!continuous || expected!==observed) outside.push(path);
    else if(original!==observed) parallel.push(path);
  }
  return {id:task.id,inside,outside,parallel,ok:outside.length===0};
}

export function coordinate(root,events,action,data,exceptions) {
  const s=state(root,events);
  if(action==='start') return start(s,data);
  if(action==='scope') return scopeReport(s,latest(events,id(data)),exceptions);
  if(action==='reuse') {
    fields(data,['id','inputs','parameters'],'reuse');
    const event=latest(events,id(data.id));
    const requested=paths(data.inputs);
    const parameters=parameterDigest(data.parameters);
    try {
      ensure(event?.action==='done' && event.approval?.decision==='accept' && event.binding,'Result not accepted');
      ensure(event.binding.parameters===parameters &&
        hash(event.binding.inputs.map(f=>f.path))===hash(requested),'Input contract differs');
      currentBinding(s,event);
      return {id:data.id,reusable:true,revision:event.revision,result:event.files};
    } catch (error) { return {id:data.id,reusable:false,reason:error.message}; }
  }
  ensure(['verify','cancel','release'].includes(action),'Unknown operation');
  const extras={verify:['files','confirmation'],cancel:['reason'],release:['reason','approval']};
  fields(data,['id','expectedRevision',...extras[action]],action);
  const task=latest(events,id(data.id));
  ensure(task?.action==='start' && task.revision===data.expectedRevision,'Stale or inactive claim');
  const base={kind:'task',id:task.id,topic:task.topic,revision:task.revision+1};
  if(action==='release') {
    const approval=data.approval;
    fields(approval,['by','reference','decision'],'approval');
    ensure(approval.decision==='release','Explicit release required');
    text(approval.by,'approval.by');
    text(approval.reference,'approval.reference');
    return {...base,action:'cancel',previousOwner:task.owner,reason:text(data.reason,'reason'),approval};
  }
  ensure(hash(owner())===hash(task.owner),'Only the claim owner can finish this run');
  if(action==='cancel') return {...base,action,reason:text(data.reason,'reason')};
  const report=scopeReport(s,task,exceptions);
  for(const dep of task.dependencies) dependency(s,dep.id,dep.revision);
  ensure(report.ok,'Changes outside scope: '+report.outside.join(', '));
  const names=paths(data.files);
  if(exceptions)ensure(report.inside.every(p=>names.includes(p)),'INCOMPLETE_OUTPUTS');
  ensure(names.every(p=>includes(task.scope,p)),'Outputs outside scope');
  const checkpoint={...base,action:'checkpoint',stage:'verified',next:'awaiting_approval',
    files:capture(root,names),confirmation:text(data.confirmation,'confirmation'),
    binding:{scope:task.scope,inputs:task.inputs,parameters:task.parameters,dependencies:task.dependencies,
      decisions:task.decisions,output:scopeDigest(s.files(),task.scope),
      verifiedScope:fingerprint(s.files(),task.scope),parallel:report.parallel}};
  currentBinding(s,checkpoint);
  return checkpoint;
}

export function resumeContext(root,events,topic) {
  // Lazily take one file inventory per request, never share the dependency
  // traversal state between tasks or cache workspaces across CLI calls.
  const shared=state(root,events);
  return tasks(events,topic).map(({id,topic})=>({
    id,topic,...resumeWork(root,events,id,shared.files)
  }));
}

export function resumeWork(root,events,key,inventory) {
  const status=resume(root,events,key);
  const current=latest(events,key);
  if(!current.binding) return status;
  try {
    const s=state(root,events);
    if(inventory) s.files=inventory;
    currentBinding(s,current);
    return {...status,current:true};
  } catch(error) {
    return {...status,current:false,status:current.action==='done'?'done':'stale',
      checkpoint:null,reason:error.message};
  }
}
export function checkCompletion(root,events,key) {
  const event=latest(events,key);
  if(event?.binding) currentBinding(state(root,events),event);
}
