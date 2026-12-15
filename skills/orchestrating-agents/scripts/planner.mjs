import {ensure,id,text} from '../../verification-before-completion/scripts/contract.mjs';
import {schedule} from '../../using-aria/scripts/guide.mjs';
import {evidencePath} from '../../using-aria/scripts/tasks.mjs';
import {base} from './team.mjs';

export const active=s=>s.run?.attempts.filter(a=>['issuing','running'].includes(a.phase))??[];
const list=a=>Array.isArray(a)&&a.length>0&&a.every(x=>typeof x==='string'&&x.trim());
const norm=p=>p.normalize('NFC').toLowerCase();
const touches=(x,y)=>x===y||x.startsWith(y+'/')||y.startsWith(x+'/');
function overlap(a,b){return a?.some(x=>b?.some(y=>touches(norm(x),norm(y))));}
export function collide(a,b){
 return overlap(a.scope,b.scope)||overlap(a.inputs,b.scope)||overlap(a.scope,b.inputs)
  ||a.resources?.some(r=>b.resources?.map(norm).includes(norm(r)))||!!a.worker&&a.worker===b.worker;
}
export function graph(tasks,verified=[],stale=[]){
 ensure(Array.isArray(tasks)&&tasks.length>0&&tasks.length<=500,'EXPECTED_1_TO_500_TASKS');
 const index=new Map(),visiting=new Set(),done=new Set();
 for(const [i,t] of tasks.entries()){
   const ref=t.id+' line '+(t.line??i+1);
   ensure(!index.has(id(t.id)),'DUPLICATE '+ref);
   text(t.goal,'goal '+ref);
   ensure(Array.isArray(t.after??[])&&new Set(t.after).size===(t.after??[]).length,'INVALID_DEPENDENCY '+ref);
   index.set(t.id,{t,ref});
 }
 function visit({t,ref}){
   if(done.has(t.id))return;
   ensure(!visiting.has(t.id),'CYCLE '+ref);
   visiting.add(t.id);
   for(const p of t.after??[]){
     ensure(index.has(p),'UNKNOWN '+p+' from '+ref);
     visit(index.get(p));
   }
   visiting.delete(t.id);done.add(t.id);
 }
 for(const v of index.values())visit(v);
 const steps=tasks.map(t=>({id:t.id,after:t.after??[],scope:t.scope?.length?t.scope:['pending/'+t.id],
   covers:[t.id],proof:t.criterion||t.goal}));
 return schedule({steps,requirements:tasks.map(t=>t.id),verified,stale});
}
function due(t){
 if(!t.due)return Infinity;
 const s=String(t.due).replace(/^(\d\d)\.(\d\d)\.(\d{4})$/,'$3-$2-$1');
 const date=Date.parse(s);ensure(Number.isFinite(date),'INVALID_DUE '+t.id);return date;
}
export function missing(t,team){
 const problems=[];
 if(!team)problems.push('NO_TEAM');
 if(!t.worker||!t.reviewer||t.worker===t.reviewer)problems.push('INDEPENDENT_REVIEWER_REQUIRED');
 if(team&&(!base(team,t.role)||['manager','monitor','qa','code-reviewer'].includes(base(team,t.role))
   ||!['qa','code-reviewer'].includes(base(team,t.reviewerRole))))problems.push('ROLE_UNAVAILABLE');
 if(!list(t.scope)||!list(t.inputs)||!list(t.checks)||t.checks.length<2||new Set(t.checks).size<2||!t.example||!t.schema)
   problems.push('MISSING_CONTRACT');
 if(t.authorized!==true)problems.push('NO_AUTHORIZATION');
 if(t.status==='Заблокировано'||t.status==='Принято')problems.push('REGISTRY_RECONCILIATION_REQUIRED');
 return problems;
}
export function validateTasks(tasks){
 graph(tasks);
 for(const t of tasks){
   for(const p of [...(t.scope??[]),...(t.inputs??[])]){
     evidencePath(p);
     ensure(!/^(?:docs\/aria|docs)(?:\/?$)|(^|\/)\.env(?:\.|$)/i.test(p),'RESERVED_PATH');
   }
   ensure(!overlap(t.scope,t.inputs),'INPUT_OUTPUT_OVERLAP '+t.id);
   if(t.resources!==undefined)ensure(Array.isArray(t.resources)&&t.resources.every(v=>typeof v==='string'&&v.trim()),'INVALID_RESOURCES');
   if(t.priority!==undefined)ensure(Number.isSafeInteger(t.priority),'INVALID_PRIORITY');
   if(t.maxAttempts!==undefined)ensure(Number.isSafeInteger(t.maxAttempts)&&t.maxAttempts>=1&&t.maxAttempts<=10,'INVALID_LIMIT');
   due(t);
 }
}
export function queue(tasks,team,{verified=[],stale=[],busy=[],capacity=1,reasons={},reserved=[],priorities={}}={}){
 const g=graph(tasks,verified,stale);
 const eligible=g.order.filter(k=>(!verified.includes(k)||g.invalidated.includes(k))&&!g.blocked.includes(k));
 const waiting={},batch=[],used=[...busy,...reserved];
 const rank=t=>Object.hasOwn(priorities,t.id)?priorities[t.id]:t.priority??0;
 const sorted=tasks.filter(t=>eligible.includes(t.id)).sort((a,b)=>rank(b)-rank(a)||due(a)-due(b)||(a.id<b.id?-1:1));
 for(const t of sorted){
   const why=missing(t,team);
   if(reasons[t.id]&&Object.hasOwn(reasons,t.id))why.push(reasons[t.id]);
   const other=used.find(o=>o.id!==t.id&&collide(t,o));
   if(other)why.push('BUSY:'+other.id);
   if(busy.length+batch.length>=capacity)why.push('CAPACITY');
   if(why.length)waiting[t.id]=why;
   else {batch.push(t.id);used.push(t);}
 }
 return {order:g.order,eligible,blocked:g.blocked,invalidated:g.invalidated,batch,waiting};
}
