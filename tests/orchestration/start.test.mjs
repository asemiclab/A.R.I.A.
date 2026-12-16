import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,existsSync,mkdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {route} from '../../skills/using-aria/scripts/guide.mjs';
const cli=fileURLToPath(new URL('../../skills/orchestrating-agents/scripts/orchestrator.mjs',import.meta.url));
const hook=fileURLToPath(new URL('../../skills/using-aria/scripts/codex-memory.mjs',import.meta.url));
const task=(id,goal,after=[])=>({id,goal,scope:['out/'+id],inputs:['brief'],after,
 checks:['happy','failure'],example:'brief#example',schema:'brief#schema'});
const team={schemaVersion:1,libraryVersion:'1.0.0',teamId:'sample',teamVersion:'1.0.0',
 roles:['manager','monitor','code-reviewer'],specializations:[{id:'video',base:'developer',focus:'Rendering'}]};
const thread=(id,cwd)=>({id,cwd,kind:'codex',hostId:'local',status:{type:'idle'}});
function fixture(t){
 const home=mkdtempSync(join(tmpdir(),'auto331-')),cwd=join(home,'nested');
 t.after(()=>rmSync(home,{force:true,recursive:true}));
 mkdirSync(cwd);writeFileSync(join(cwd,'brief'),'specification');
 const git=(...args)=>execFileSync('git',args,{cwd,windowsHide:true});
 git('init','-q');git('add','brief');git('-c','user.name=test','-c','user.email=test@localhost','commit','-qm','initial');
 const env={...process.env,CODEX_HOME:home,CODEX_THREAD_ID:'leader',ARIA_AGENT_ID:'leader'};
 const call=(op,input={},expected=0,who='leader')=>{
  const r=spawnSync(process.execPath,[cli,op],{cwd,input:JSON.stringify({projectId:'sample',...input}),
    encoding:'utf8',env:{...env,CODEX_THREAD_ID:who,ARIA_AGENT_ID:who},windowsHide:true});
  assert.equal(r.status,expected,op+' '+(r.stderr||r.stdout).slice(0,350));
  return JSON.parse(r.stdout);
 };
 const start=(extra={},code=0)=>call('team-start',{project:{hostId:'local',projectKind:'local',projectId:'desktop',path:home},
   thread:thread('leader',home),permissions:{createChats:true,sendAssignments:true},...extra},code);
 const plan={goal:'ship app',tasks:[task('ui','React frontend'),task('api','FastAPI backend'),task('ops','Docker deploy',['api'])]};
 const prompt=p=>execFileSync(process.execPath,[hook],{cwd:home,env,input:JSON.stringify({cwd:home,hook_event_name:'UserPromptSubmit',prompt:p}),encoding:'utf8'});
 return {call,start,plan,home,prompt};
}
test('short launch routes even from a non-Git Desktop parent, never grants authority',t=>{
 const {prompt}=fixture(t);
 for(const p of ['ARIA, подключи команду Примера и приступай к разработке','ARIA, запусти команду','ARIA, создай чаты и раздай задачи',
  'ARIA, подключи команду Примера, создай чаты и раздай задачи',
  'A.R.I.A., создай чаты агентов и раздай задачи по разработке','ARIA, start development with the team']){
   const choice=route(p);assert.equal(choice.skill,'orchestrating-agents');assert.equal(choice.authorization,false);
   const v=prompt(p);assert.match(v,/team-start/);assert.ok(!v.includes('Примера'));
 }
 for(const p of ['Покажи команду','ARIA, не запускай команду','Переведи «ARIA, запусти команду»',
  'Как запустить команду?','ARIA, запусти команду, но только анализ','ARIA, запусти команду?'])
   assert.doesNotMatch(prompt(p),/team-start/);
});
test('new project gets visible participants for ready work only, without saving a personal profile',t=>{
 const {start,plan,home,call}=fixture(t),s=start(plan);
 assert.equal(s.chats.manager.threadId,'leader');assert.match(s.chats.manager.title,/👑/);
 assert.deepEqual(s.chats.members.map(m=>m.role).sort(),['backend','frontend','qa']);
 assert.deepEqual(s.queue.batch,['api','ui']);assert.deepEqual(s.queue.blocked,['ops']);
 assert.equal(s.nextAction,'chat-prepare');assert.equal(existsSync(join(home,'a.r.i.a._skills')),false);
 assert.equal(call('next',{},2).reasonCode,'CHAT_BINDING_REQUIRED');
 assert.equal(call('report').active.length,0);
});
test('same command reuses pending and bound chats, real inbox and ack target only the assigned thread',t=>{
 const {start,plan,call,home}=fixture(t),s=start(plan);
 const threads=new Map();
 for(const m of s.chats.members){
   const {create}=call('chat-prepare',{member:m.id});assert.equal(create.target.projectId,'desktop');
   const state=start();assert.equal(state.runId,s.runId);assert.equal(state.nextAction,'reconcile-creation');
   const receipt={...thread('t-'+m.id,home),preview:create.prompt};threads.set(m.id,receipt);
   call('chat-bind',{member:m.id,thread:receipt});
 }
 const again=start(plan);assert.equal(again.nextAction,'chat-check');assert.equal(again.runId,s.runId);
 assert.equal(again.chats.members.length,3);
 const ids=[];
 for(const id of again.queue.batch){
   const m=again.tasks.find(v=>v.id===id).worker,th=threads.get(m);
   call('chat-check',{member:m,thread:th});
   const {packet,delivery}=call('next');assert.equal(delivery.threadId,th.id);ids.push(packet.dispatchId);
   assert.equal(call('chat-inbox',{},0,th.id).packets[0].dispatchId,packet.dispatchId);
   assert.equal(call('ack',packet,0,th.id).phase,'running');
 }
 assert.equal(new Set(ids).size,2);assert.equal(start().queue.batch.length,0);
 assert.equal(call('next',{},2).reasonCode,'NO_READY_TASK');
});
test('automatic profile lookup pins the attached version and uses its specialist and reviewer',t=>{
 const {call,start}=fixture(t);call('profile-save',{team});
 assert.equal(start({goal:'site',tasks:[task('W','React frontend')]},2).reasonCode,'ROLE_REQUIRED');
 const s=start({goal:'film',tasks:[task('A','video rendering')]});
 assert.deepEqual(s.chats.members.map(m=>m.role).sort(),['code-reviewer','video']);
 call('profile-save',{team:{...team,teamVersion:'1.1.0'}});
 assert.equal(start().team.teamVersion,'1.0.0');
 assert.equal(start({profileId:'other'},2).reasonCode,'TEAM_CONFLICT');
});
test('missing permissions or ambiguous project leave no team or run',t=>{
 const {call,start,plan,home}=fixture(t);
 for(const permissions of [undefined,{sendAssignments:true},{createChats:true}, {createChats:true,sendAssignments:'yes'}])
   assert.equal(start({...plan,permissions},2).reasonCode,'DESKTOP_PERMISSION_REQUIRED');
 assert.equal(start({...plan,thread:thread('foreign',home)},2).reasonCode,'PROJECT_MISMATCH');
 assert.equal(start({...plan,profileId:'missing'},2).reasonCode,'PROFILE_NOT_FOUND');
 assert.equal(call('team-show').team,null);assert.equal(call('chat-list').manager,null);
});
test('no invented objective, task or authorization when work is underspecified',t=>{
 const {start,plan,call}=fixture(t);
 assert.equal(start({},2).reasonCode,'TASKS_REQUIRED');
 for(const patch of [{checks:[]},{scope:['out','out/A']},{authorized:false},{role:'manager'},{inputs:['missing']}]){
   start({...plan,tasks:[{...plan.tasks[0],...patch}]},2);
   assert.equal(call('team-show').team,null);
 }
});
test('ten tasks of one discipline get ten workers and a separate review chat, limited by capacity',t=>{
 const {start}=fixture(t);
 const s=start({goal:'build',tasks:Array.from({length:10},(_,i)=>task('T'+i,'Implement module')),capacity:10});
 assert.equal(s.queue.batch.length,10);
 assert.equal(s.chats.members.filter(m=>m.role==='developer').length,10);
 assert.equal(new Set(s.chats.members.map(m=>m.name)).size,11);
 assert.equal(new Set(s.tasks.map(t=>t.reviewer)).size,1);
});
test('no automatic takeover, replacement of active work or restart after pause',t=>{
 const {start,call,plan}=fixture(t);const s=start(plan);
 assert.equal(start({...plan,goal:'different'},2).reasonCode,'RUN_CONFLICT');
 assert.equal(call('team-start',{permissions:{createChats:true,sendAssignments:true}},2,'stranger').reasonCode,'MANAGER_REQUIRED');
 call('pause',{runId:s.runId,reason:'owner'});assert.equal(start({},2).reasonCode,'EXPLICIT_RESUME_REQUIRED');
 assert.equal(call('report').mode,'paused');
});
test('same output path stays serialized, host planning can specify a project-specific discipline',t=>{
 const {start,call}=fixture(t);call('team-attach',{team,expectedRevision:0,saveProfile:false});
 const s=start({goal:'film',tasks:[{...task('A','Render'),role:'video'},{...task('B','Render'),role:'video',scope:['out/A']} ]});
 assert.equal(s.queue.batch.length,1);assert.equal(s.chats.members.length,2);
 assert.match(s.queue.waiting.B.join(','),/BUSY/);
});

test('active claims in shared memory block conflicting assignments before launch and before dispatch',t=>{
 const {start,home,call,plan}=fixture(t);
 const memory=fileURLToPath(new URL('../../skills/using-aria/scripts/memory.mjs',import.meta.url));
 const claim=(key,scope,inputs)=>execFileSync(process.execPath,[memory,'start'],{cwd:join(home,'nested'),
  env:{...process.env,CODEX_HOME:home,CODEX_THREAD_ID:'earlier',ARIA_AGENT_ID:'legacy'},
  input:JSON.stringify({id:key,topic:key,scope,inputs,expectedRevision:0})});
 writeFileSync(join(home,'nested','seed'),'input');
 claim('old',['out/ui'],['seed']);
 const first=start(plan);
 assert.deepEqual(first.queue.batch,['api']);
 assert.ok(first.queue.waiting.ui.includes('BUSY:old'));
 claim('parallel',['out/api'],['brief']);
 assert.deepEqual(call('report').queue.batch,[]);
 assert.equal(call('next',{},2).reasonCode,'NO_READY_TASK');
 assert.equal(call('report').active.length,0);
 for(const path of ['out/api','separate']){
   const same=fixture(t);
   same.start({goal:'app',tasks:[task('api','backend')]});
   execFileSync(process.execPath,[memory,'start'],{cwd:join(same.home,'nested'),
     env:{...process.env,CODEX_HOME:same.home,CODEX_THREAD_ID:'earlier'},
     input:JSON.stringify({id:'api',topic:'api',scope:[path],inputs:['brief'],expectedRevision:0})});
   const q=same.call('report').queue;
   assert.deepEqual(q.batch,[]);assert.ok(q.waiting.api.includes('MEMORY_ID_BUSY'));
   assert.equal(same.call('next',{},2).reasonCode,'NO_READY_TASK');
 }
 const b=fixture(t);
 const m=(scope,inputs)=>execFileSync(process.execPath,[memory,'start'],{cwd:join(b.home,'nested'),
  env:{...process.env,CODEX_HOME:b.home,CODEX_THREAD_ID:'another'},input:JSON.stringify({id:'job',topic:'job',scope,inputs,expectedRevision:0})});
 writeFileSync(join(b.home,'nested','other'),'note');
 writeFileSync(join(b.home,'nested','nonoverlap'),'fresh');
 m(['brief'],['other']);
 assert.equal(b.start(b.plan,2).reasonCode,'NO_READY_TASK');
 assert.equal(b.start({...b.plan,tasks:[{...task('N','module'),scope:['other'],inputs:['nonoverlap']}]},2).reasonCode,'NO_READY_TASK');
});
test('retries preserve policy, ignore field order and refuse work already assigned',t=>{
 const {start,plan}=fixture(t);
 for(const status of ['В работе','На проверке','Принято','Заблокировано'])
   assert.equal(start({...plan,tasks:[{...plan.tasks[0],status}]},2).reasonCode,'REGISTRY_RECONCILIATION_REQUIRED');
 const run=start(plan);
 assert.equal(start({...plan,tasks:plan.tasks.map(v=>Object.fromEntries(Object.entries(v).reverse()))}).runId,run.runId);
 for(const diff of [{capacity:1},{tokenLimit:3},{intervalMinutes:9},{registry:{path:'new.csv'}}])
   assert.equal(start({runId:run.runId,...diff},2).reasonCode,'RUN_CONFLICT');
});

test('automatic team identities cannot take a personal key or lock out a different roster',t=>{
 const {start,call}=fixture(t),a=start({goal:'ui',tasks:[task('ui','React frontend')]});
 assert.notEqual(a.team.teamId,'sample');
 assert.equal(start({profileId:'sample',profileVersion:'1.0.0'},2).reasonCode,'TEAM_CONFLICT');
 call('team-detach',{expectedRevision:a.revision});
 const b=start({goal:'server',tasks:[task('db','Postgres backend')]});
 assert.notEqual(a.team.teamId,b.team.teamId);assert.ok(b.chats.members.some(m=>m.role==='backend'));
 call('team-detach',{expectedRevision:b.revision});
 call('profile-save',{team});
 assert.equal(start({goal:'video',tasks:[task('v','video')] }).team.teamId,'sample');
});

test('review corrections and a lost delivery keep the last owned checkpoint retryable',t=>{
 const {start,home,call}=fixture(t);
 const first=start({goal:'change',tasks:[{...task('job','backend'),maxAttempts:3}]});
 for(const m of first.chats.members){
   const {create}=call('chat-prepare',{member:m.id});
   call('chat-bind',{member:m.id,thread:{...thread('t-'+m.id,home),preview:create.prompt}});
 }
 const {packet:p}=call('next'),who='t-'+p.worker;
 call('ack',p,0,who);
 mkdirSync(join(home,'nested','out'));writeFileSync(join(home,'nested','out/job'),'one');
 call('result',{...p,agentId:p.worker,outcome:'review',changedPaths:p.scope,evidenceRefs:['checks'],next:'review'},0,who);
 call('release',{...p,reason:'needs changes'});
 assert.deepEqual(call('report').queue.batch,['job']);
 const retry=call('next').packet;
 assert.equal(retry.attempt,2);assert.equal(retry.expectedRevision,2);
 call('release',{...retry,stopped:true,reference:'delivery confirmed absent',reason:'no delivery'});
 const third=call('next').packet;
 assert.equal(third.attempt,3);assert.equal(third.expectedRevision,2);
 assert.equal(call('ack',third,0,who).phase,'running');
});
