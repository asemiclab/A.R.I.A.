// The Desktop manager extracts contracts from the project. This transaction plans
// work and chat identities only. No shell, host I/O, implicit approval or delivery.
import {ensure,hash,id,text} from '../../verification-before-completion/scripts/contract.mjs';
import {propose,base,bind,library} from './team.mjs';
import {loadProfile} from './profiles.mjs';
import {missing} from './planner.mjs';
import {directory,chatCommand} from './chats.mjs';
import {git} from './store.mjs';

const names={developer:'Разработка',frontend:'Frontend',backend:'Backend',audio:'Аудио',gis:'GIS',
 architect:'Архитектор',devops:'DevOps',qa:'Тестирование','code-reviewer':'Ревью',
 'technical-writer':'Документация','product-analyst':'Аналитика','ui-ux-designer':'Дизайн',
 'security-reviewer':'Безопасность'};
const reviewRoles=['qa','code-reviewer'];
const workRole=r=>r&&!['manager','monitor',...reviewRoles].includes(r);
function canonical(value){
 if(Array.isArray(value))return value.map(canonical);
 if(value&&typeof value==='object')return Object.fromEntries(Object.keys(value).sort().map(k=>[k,canonical(value[k])]));
 return value;
}
function chooseTeam(s,x){
 if(s.team){
   ensure((x.profileId===undefined||id(x.profileId).toLowerCase()===s.team.teamId.toLowerCase())&&
     (x.profileVersion===undefined||x.profileVersion===s.team.teamVersion),'TEAM_CONFLICT');
   return 'attached';
 }
 const key=x.profileId??s.projectId;
 let team,source='profile';
 try{team=loadProfile(key,x.profileVersion);}
 catch(e){
   if(e.message!=='PROFILE_NOT_FOUND'||x.profileId!==undefined||x.profileVersion!==undefined)throw e;
   source='project';
   team=propose(s.projectId,[...(x.documents??[]),...x.tasks.map(t=>({source:id(t.id),text:text(t.goal,'goal')}))]).team;
   // Codex can identify disciplines not covered by the keyword heuristics.
   for(const role of ['developer',...x.tasks.map(t=>t.role).filter(Boolean)]){
     if(base(team,role))continue;
     if(library.includes(role))team.roles.push(role);
     else team.specializations.push({id:id(role),base:'developer',focus:role});
   }
   // Generated teams never reserve a personal projectId@version.
   team.teamId='auto-'+hash(canonical(team)).slice(0,32);
 }
 bind(s,{team,documents:x.documents,expectedRevision:s.revision},false,[]);
 return source;
}
function discipline(team,t){
 if(t.role!==undefined)return t.role;
 const matches=propose('task',[{source:id(t.id),text:text(t.goal,'goal')}]).team;
 const words=new Set(t.goal.toLowerCase().split(/[^\p{L}\p{N}-]+/u));
 const specialties=team.specializations.filter(r=>workRole(r.base)&&words.has(r.id));
 const roles=[...specialties.map(r=>r.id),...matches.specializations.map(r=>r.id),...matches.roles];
 const match=roles.find(r=>workRole(base(team,r)));
 if(match)return match;
 if(base(team,'developer'))return 'developer';
 const choices=team.specializations.filter(r=>r.base==='developer');
 ensure(!matches.specializations.length&&choices.length===1,'ROLE_REQUIRED '+t.id);
 return choices[0].id;
}
function assign(s,x){
 const team=s.team,reviewerRole=reviewRoles.find(r=>team.roles.includes(r));
 const counts=new Map();
 return x.tasks.map(t=>{
   const role=discipline(team,t);
   ensure(workRole(base(team,role)),'ROLE_UNAVAILABLE '+t.id);
   const n=(counts.get(role)??0)+1;counts.set(role,n);
   const slot=(n-1)%(x.capacity??4)+1;
   const existing=s.chats?.members.filter(m=>m.role===role)[slot-1];
   const worker=t.worker??existing?.id??id(role.slice(0,70)+'-'+slot);
   const assigned={...t,role,worker,reviewerRole:t.reviewerRole??reviewerRole,
     reviewer:t.reviewer??s.chats?.members.find(m=>m.role===(t.reviewerRole??reviewerRole))?.id??'review-'+(t.reviewerRole??reviewerRole),
     authorized:t.authorized===undefined?true:t.authorized};
   ensure(t.status===undefined||t.status==='Запланировано','REGISTRY_RECONCILIATION_REQUIRED '+t.id);
   const problems=missing(assigned,team);
   ensure(!problems.length,problems[0]+' '+t.id);
   return assigned;
 });
}
function roster(s,queue){
 const members=(s.chats?.members??[]).map(({id,role,name})=>({id,role,name}));
 const needed=new Set();
 function add(key,role){
   needed.add(key);
   const old=members.find(m=>m.id===key);
   if(old){ensure(old.role===role,'ROSTER_CONFLICT');return;}
   const serial=members.filter(m=>m.role===role).length+1;
   const title=Object.hasOwn(names,role)?names[role]:role.slice(0,38);
   members.push({id:key,role,name:title+(serial>1?' '+serial:'')});
 }
 for(const tid of queue.batch){
   const t=s.run.tasks.find(t=>t.id===tid);
   add(t.worker,t.role);add(t.reviewer,t.reviewerRole);
 }
 ensure(members.length,'NO_READY_TASK');
 return {members,needed};
}
export function launch(c,x,begin,summary){
 const s=c.state;
 ensure(x.permissions?.createChats===true&&x.permissions?.sendAssignments===true,'DESKTOP_PERMISSION_REQUIRED');
 ensure(!s.pending,'TEAM_SWITCH_PENDING');
 ensure(!['paused','stopped'].includes(s.mode),'EXPLICIT_RESUME_REQUIRED');
 ensure(!x.runId||x.runId===s.run?.id,'STALE_RUN');
 const startDigest=hash(canonical([x.goal,x.tasks,x.registry,x.capacity,x.intervalMinutes,x.tokenLimit]));
 const fresh=!s.run||s.mode==='complete'&&x.tasks!==undefined&&s.run.startDigest!==startDigest;
 if(fresh){
   ensure(Array.isArray(x.tasks)&&x.tasks.length>0&&x.tasks.length<=500,'TASKS_REQUIRED');
   ensure(!x.runId,'STALE_RUN');
   git('rev-parse','--verify','HEAD');
 }
 const source=chooseTeam(s,x);
 if(fresh){
   const tasks=assign(s,x);
   const identities=new Map();
   for(const t of tasks)for(const [key,role] of [[t.worker,t.role],[t.reviewer,t.reviewerRole]]){
     ensure(!identities.has(key)||identities.get(key)===role,'ROSTER_CONFLICT');identities.set(key,role);
   }
   begin(c,{tasks,goal:x.goal,registry:x.registry,capacity:x.capacity??Math.min(4,tasks.length),
     intervalMinutes:x.intervalMinutes,tokenLimit:x.tokenLimit});
   s.run.startDigest=startDigest;
 }else{
   ensure(s.run.startDigest&&s.chats,'EXISTING_RUN_USE_REPORT');
   if(x.tasks===undefined)ensure(['capacity','registry','intervalMinutes','tokenLimit','documents'].every(k=>x[k]===undefined),'RUN_CONFLICT');
   ensure(x.tasks===undefined||s.run.startDigest===startDigest,'RUN_CONFLICT');
   ensure(x.goal===undefined||x.goal===s.run.goal,'RUN_CONFLICT');
 }
 const view=summary(c);
 if(view.mode!=='running')return view;
 if(fresh)ensure(view.queue.batch.length,'NO_READY_TASK');
 const {members,needed}=roster(s,view.queue);
 chatCommand(s,'chat-open',{project:x.project,thread:x.thread,label:x.label??s.chats?.label,members},view.queue.invalidated);
 const chats=directory(s,view.queue.invalidated);
 const participants=chats.members.filter(m=>needed.has(m.id));
 const nextAction=participants.some(m=>m.connection==='pending')?'reconcile-creation':
   participants.some(m=>m.connection==='missing')?'chat-prepare':participants.length?'chat-check':'report';
 return {...view,chats,teamSource:source,participants:participants.map(m=>m.id),nextAction};
}
