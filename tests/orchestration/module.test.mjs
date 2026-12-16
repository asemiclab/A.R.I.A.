import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,renameSync,symlinkSync,readFileSync,writeFileSync,mkdirSync,existsSync,rmSync,readdirSync} from 'node:fs';
import {join,dirname} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync,spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const script=fileURLToPath(new URL('../../skills/orchestrating-agents/scripts/orchestrator.mjs',import.meta.url));
const team={schemaVersion:1,teamId:'dev',teamVersion:'1.0.0',libraryVersion:'1.0.0',roles:['manager','monitor','developer','qa'],specializations:[]};
const task=(id,after=[])=>({id,after,goal:'implement '+id,role:'developer',reviewerRole:'qa',worker:'dev-'+id,reviewer:'review-'+id,
  scope:['out/'+id],inputs:['spec'],checks:['ok','failure'],resources:[],authorized:true,example:'spec',schema:'spec'});
const tasks=[task('A'),task('B'),task('C',['A','B'])];
function fixture(t,sharedHome){
 const home=sharedHome??mkdtempSync(join(tmpdir(),'aria-320-home-'));
 if(!sharedHome)t.after(()=>rmSync(home,{recursive:true,force:true}));
 const cwd=mkdtempSync(join(tmpdir(),'aria-320-'));
 t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 const file=(name,value)=>{mkdirSync(dirname(join(cwd,name)),{recursive:true});writeFileSync(join(cwd,name),value)};
 const git=(...args)=>execFileSync('git',args,{cwd});
 git('init','-q');file('spec','initial');git('add','spec');git('-c','user.name=local','-c','user.email=test@localhost','commit','-qm','spec');
 const call=(op,input={},expected=0,actor='manager')=>{
   const r=spawnSync(process.execPath,[script,op,'--json'],{cwd,input:JSON.stringify({projectId:'demo',...input}),encoding:'utf8',
     env:{...process.env,CODEX_HOME:home,CODEX_THREAD_ID:actor,ARIA_AGENT_ID:actor}});
   assert.equal(r.status,expected,op+' '+(r.stderr||r.stdout).slice(0,600));
   return JSON.parse(r.stdout);
 };
 const attach=(extra={},expected=0)=>call('team-attach',{team,expectedRevision:0,...extra},expected);
 const begin=(extra={})=>call('begin',{goal:'demo',tasks,capacity:3,...extra});
 return {cwd,home,call,file,attach,begin};
}
test('personal library saves approved teams, never suggestions or project context',t=>{
 const a=fixture(t),b=fixture(t,a.home),c=fixture(t);
 const root=join(a.home,'a.r.i.a._skills');
 const documents=[{source:'private-brief',text:'frontend'}];
 a.call('team-propose',{documents});
 assert.equal(existsSync(root),false);
 assert.deepEqual(a.call('profile-list').profiles,[]);
 assert.equal(existsSync(root),false);
 a.attach({documents});
 const file=join(root,'dev','1.0.0.json');
 assert.deepEqual(JSON.parse(readFileSync(file,'utf8')),team);
 assert.deepEqual(a.call('profile-show',{profileId:'DEV'}).team,team);
 assert.equal(a.call('profile-list').profiles.length,1);
 assert.deepEqual(c.call('profile-list').profiles,[]);
 const from=b.call('team-attach',{profileId:'dev',expectedRevision:0});
 assert.deepEqual(from.team,team);
 assert.equal(from.mode,'idle');
 a.call('team-detach',{expectedRevision:1});
 assert.deepEqual(a.call('profile-show',{profileId:'dev'}).team,team);
});
test('personal library pins versions, rejects replacement and prevents unintended writes',t=>{
 const a=fixture(t),b=fixture(t,a.home);
 a.attach({saveProfile:false});
 assert.deepEqual(a.call('profile-list').profiles,[]);
 a.call('profile-save');
 a.call('profile-save',{team});
 const next={...team,roles:[...team.roles,'architect']};
 assert.equal(b.attach({team:next},2).reasonCode,'PROFILE_VERSION_CONFLICT');
 assert.equal(b.call('team-show').team,null);
 for(const teamVersion of ['1.0.10','1.0.2']) a.call('profile-save',{team:{...next,teamVersion}});
 assert.equal(a.call('profile-show',{profileId:'dev'}).team.teamVersion,'1.0.10');
 assert.deepEqual(a.call('team-show').team,team);
 assert.deepEqual(b.call('team-attach',{profileId:'dev',profileVersion:'1.0.0',expectedRevision:0}).team,team);
 assert.equal(a.call('profile-list').profiles.length,3);
 a.call('profile-show',{profileId:'../dev'},2);
 a.call('profile-show',{profileId:'dev',profileVersion:'../other'},2);
 a.call('profile-save',{team:{...next,teamId:'bad',history:['task']}},2);
 a.call('team-attach',{team:{...team,teamId:'stale'},expectedRevision:0},2);
 a.call('team-attach',{team:{...team,teamId:'guest'},expectedRevision:1},2,'outsider');
 assert.equal(a.call('profile-list').profiles.length,3);
});
test('personal library rejects redirected folders and invalid files',t=>{
 const a=fixture(t);
 const root=join(a.home,'a.r.i.a._skills');
 mkdirSync(root);
 const target=join(a.home,'other');
 mkdirSync(target);
 symlinkSync(target,join(root,'dev'),'junction');
 a.call('profile-save',{team},2);
 assert.deepEqual(readdirSync(target),[]);
 mkdirSync(join(root,'other'));
 writeFileSync(join(root,'other','1.0.0.json'),JSON.stringify(team));
 a.call('profile-show',{profileId:'other'},2);
 a.call('profile-save',{team:{...team,teamId:'good'}});
 const list=a.call('profile-list');
 assert.equal(list.profiles.length,1);
 assert.equal(list.invalid.length,2);
});
test('AT-19/20/22 propose and bind without changing shared library',t=>{
 const {call,attach,cwd}=fixture(t);
 const prompt={documents:[{source:'brief',text:'React frontend. Unknown file format.'}]};
 const p=call('team-propose',prompt);assert.deepEqual(call('team-propose',prompt),p);
 assert.ok(p.team.specializations.some(x=>x.id==='frontend'));assert.ok(p.gaps.length);
 assert.equal(existsSync(join(cwd,'.aria')),false);
 const a=attach(); assert.equal(attach().revision,a.revision);
 for(const bad of [{libraryVersion:'2.0.0'},{roles:['manager']},{specializations:[{id:'monitor',base:'developer',focus:'write'}]},{roles:[...team.roles,'architect']}]){
   call('team-attach',{expectedRevision:a.revision,team:{...team,...bad}},2);
 }
 const view=call('team-show');assert.equal(view.library.length,11);assert.deepEqual(view.team,team);
 call('team-show',{projectId:'another'},2);
});
test('AT-03/04 preview graph and readiness without authorizing work',t=>{
 const {call,cwd}=fixture(t);
 const view=call('plan',{tasks});assert.deepEqual(view.eligible,['A','B']);
 assert.deepEqual(view.batch,[]);assert.equal(existsSync(join(cwd,'.aria')),false);
 for(const bad of [[task('A'),task('A')],[task('A',['X'])],[task('A',['B']),task('B',['A'])]])call('plan',{tasks:bad},2);
});
test('AT-05/06/14/21 assignments reserve resources and survive restart',t=>{
 const {call,attach,begin}=fixture(t);attach();begin();
 const a=call('next').packet,b=call('next').packet;
 assert.deepEqual([a.taskId,b.taskId],['A','B']);assert.notEqual(a.dispatchId,b.dispatchId);
 call('next',{},2);call('pause');call('next',{},2);
 assert.equal(call('resume').active.length,2);
 call('next',{},2);assert.equal(call('team-detach',{expectedRevision:1}).switchPending,true);
 call('next',{},2);
});

import {queue} from '../../skills/orchestrating-agents/scripts/planner.mjs';
import {observe,usage} from '../../skills/orchestrating-agents/scripts/observe.mjs';
import {parseCSV,registry,writeCSV,patchCSV} from '../../skills/orchestrating-agents/scripts/registry.mjs';
import {execute} from '../../skills/verification-before-completion/scripts/workflow.mjs';
const ref=p=>({dispatchId:p.dispatchId,packetDigest:p.packetDigest});
const receipt=(p,extra={})=>({...ref(p),agentId:p.worker,runId:p.runId,taskId:p.taskId,attempt:p.attempt,outcome:'review',
 changedPaths:p.scope,evidenceRefs:['local check'],next:'review',...extra});
const ack=(call,p)=>call('ack',ref(p),0,p.worker);
const finish=(call,p)=>call('result',receipt(p),0,p.worker);
test('AT-01/05/06 parallel worker processes enforce owner, evidence and revision',t=>{
 const {call,attach,begin,file}=fixture(t);attach();begin();
 const a=call('next').packet,b=call('next').packet;
 call('ack',ref(a),2,'intruder');ack(call,a);ack(call,b);
 assert.ok(ack(call,a).duplicate);
 file('out/A','a');file('out/B','b');
 call('result',receipt(a,{attempt:0}),2,a.worker);
 call('result',receipt(a,{changedPaths:['out/B']}),2,a.worker);
 finish(call,a);finish(call,b);assert.ok(finish(call,b).duplicate);
 call('next',{},2);
 const report=call('report');
 assert.equal(report.progress.accepted,0);assert.deepEqual(report.queue.blocked,['C']);
 call('accept',{...ref(a),reviewer:a.reviewer,approval:{by:a.worker,decision:'accept',reference:'self'}},2);
});
test('AT-04/05 priority and conflicts: nested paths, reads, shared resources and capacity',()=>{
 const a=task('A'),b={...task('B'),priority:2};
 for(const change of [{scope:['out/A/child']},{inputs:['OUT/A']},{resources:['port:1']}]){
   const q=queue([{...a,resources:['PORT:1']},{...b,...change}],team,{capacity:2});
   assert.deepEqual(q.batch,['B']);assert.ok(q.waiting.A.includes('BUSY:B'));
 }
 assert.deepEqual(queue([a,b],team,{capacity:1}).batch,['B']);
 assert.deepEqual(queue([a,b],team,{capacity:2}).batch,['B','A']);
 assert.deepEqual(queue([a,{...b,after:['A']}],team,{verified:['A','B'],stale:['A']}).invalidated,['A','B']);
});
test('AT-07/12 changed input or unclaimed file blocks completion',t=>{
 const {call,attach,begin,file}=fixture(t);attach();begin();
 const p=call('next').packet;ack(call,p);file('out/A','a');file('spec','new');
 assert.match(call('result',receipt(p),2,p.worker).message,/STALE/);
 file('spec','initial');file('unexpected','do not delete');
 assert.match(call('result',receipt(p),2,p.worker).message,/DIFF/);
 call('result',receipt(p,{outcome:'failed',reason:'retry'}),0,p.worker);
 const retry=call('next').packet;ack(call,retry);
 assert.equal(call('result',receipt(retry),2,retry.worker).reasonCode,'DIFF_MISMATCH');
});
test('AT-09/10/15 observer thresholds, independent read, outage and usage',t=>{
 const {call,attach,begin,cwd}=fixture(t);attach();begin();
 const dir=join(cwd,'.aria/orchestration'),before=readdirSync(dir);
 assert.equal(call('monitor',{},0,'observer').mode,'running');assert.deepEqual(readdirSync(dir),before);
 const zero='2026-01-01T00:00:00Z',s={mode:'running',run:{id:'r',managerAt:zero,intervalMinutes:15,attempts:[]}};
 const at=m=>Date.parse(zero)+m*60000;
 assert.equal(observe(s,at(29)).alerts.length,0);
 assert.equal(observe(s,at(30)).alerts[0].severity,'request-status');
 const alarm=observe(s,at(45)).alerts[0];assert.equal(alarm.notify,'owner');
 assert.equal(observe(s,at(46),[alarm.key]).fresh.length,0);
 s.run.attempts=[{phase:'running',packet:{dispatchId:'a'},progressAt:zero,expectedEnd:new Date(at(60)).toISOString()}];
 assert.equal(observe(s,at(50)).alerts.length,1);s.run.attempts[0].unavailable=true;
 assert.equal(observe(s,at(50)).alerts[1].severity,'unavailable');
 const event={turnId:'one',source:'log',input:28,cached:20,output:2};
 assert.equal(usage([event,event]).knownTokens,30);
 assert.throws(()=>usage([event,{...event,input:30}]));
});
test('AT-11 release requires a human decision, preserves partial files and excludes old results',t=>{
 const {call,file,cwd,attach,begin}=fixture(t);attach();begin({capacity:1});
 const a=call('next').packet;ack(call,a);file('out/A','partial');
 call('pause');call('resume');call('resume');call('next',{},2);
 call('release',{...ref(a),reason:'lost'},2);
 call('release',{...ref(a),reason:'stopped',stopped:true,approval:{decision:'release',by:'owner',reference:'test decision'}});
 const b=call('next').packet;assert.equal(b.attempt,2);assert.notEqual(b.dispatchId,a.dispatchId);
 call('result',receipt(a),2,a.worker);assert.equal(readFileSync(join(cwd,'out/A'),'utf8'),'partial');
});
test('AT-12 repeated errors halt even when the configured attempt budget is higher',t=>{
 const {call,attach,begin}=fixture(t);attach();begin({tasks:[{...task('A'),maxAttempts:4}]});
 for(let i=0;i<2;i++){
   const p=call('next').packet;ack(call,p);
   call('result',receipt(p,{outcome:'failed',reason:'same defect'}),0,p.worker);
 }
 call('next',{},2);assert.equal(call('report').tasks[0].phase,'blocked');
});
test('AT-03/13 CSV preserves quoting, BOM and foreign edits',t=>{
 const {cwd,file}=fixture(t);
 const csv='\ufeff"ID";"Задача";"Тест";"Критерий готовности";"Предшественники";"Статус";"Прочее"\r\nP12a;"Поле; ""А""\nкарта";T01;OK;;Запланировано;untouched\r\n';
 file('tasks.csv',csv);
 const path=join(cwd,'tasks.csv'),r=registry(path);
 assert.equal(r.tasks[0].goal,'Поле; "А"\nкарта');
 assert.throws(()=>parseCSV(csv+'"x'),/QUOTE/);
 const newText=patchCSV(r,'P12a',{'Статус':'В работе'});
 assert.equal(newText,csv.replace('Запланировано','"В работе"'));
 file('tasks.csv',csv+' ');assert.throws(()=>writeCSV(cwd,path,r.sha256,newText));
 assert.equal(readFileSync(path,'utf8'),csv+' ');
 file('tasks.csv',csv);writeCSV(cwd,path,r.sha256,newText);writeCSV(cwd,path,r.sha256,newText);
 assert.equal(readFileSync(path,'utf8'),newText);
});
test('AT-14/18 detach leaves history, prevents new work, project and journal tampering rejected',t=>{
 const {call,attach,cwd,file}=fixture(t);attach();
 const result=call('team-detach',{expectedRevision:1});
 assert.equal(result.team,null);call('begin',{goal:'demo',tasks},2);
 call('team-attach',{expectedRevision:2,team});assert.equal(call('team-show').revision,3);
 const name='.aria/orchestration/00000001.json';file(name,readFileSync(join(cwd,name),'utf8').replace('"dev"','"forged"'));
 assert.equal(call('monitor',{},2).status,'unavailable');
});

test('AT-01 future outputs are pending, not stale, until prerequisites are accepted',t=>{
 const {call,attach,begin}=fixture(t);attach();
 begin({tasks:[task('A'),{...task('C',['A']),inputs:['out/A']}]});
 const r=call('report');
 assert.deepEqual(r.queue.blocked,['C']);assert.deepEqual(r.queue.invalidated,[]);
 assert.equal(r.tasks[1].phase,'planned');
});

import {hash} from '../../skills/verification-before-completion/scripts/contract.mjs';
const csvHeader='ID;Задача;Предшественники;Тест;Критерий готовности;Статус;Исполнитель;Проверяющий;Блокер;Следующая проверка;Сборка;Ссылка на протокол\n';
const csvRow=(k,after='')=>k+';implement '+k+';'+after+';T01;example;Запланировано;;;;;;\n';
test('AT-04/13 live CSV block and reassignment invalidate both next and ack',t=>{
 const {call,attach,begin,file,cwd}=fixture(t);attach();
 const csv=csvHeader+csvRow('A');file('tasks.csv',csv);
 for(const initial of ['Заблокировано','Принято']){
   const x=fixture(t);
   x.attach({saveProfile:false});x.file('tasks.csv',csv.replace('Запланировано',initial));
   x.begin({tasks:[task('A')],registry:{path:join(x.cwd,'tasks.csv')}});
   x.call('next',{},2);
   x.file('tasks.csv',csv.replace('implement A','changed contract'));
   x.call('next',{},2);
   x.file('tasks.csv',csv);
   const p=x.call('next').packet;
   assert.equal(p.taskId,'A');ack(x.call,p);
 }
 begin({tasks:[task('A')],registry:{path:join(cwd,'tasks.csv')}});
 file('tasks.csv',csv.replace('Запланировано','Заблокировано'));
 call('next',{},2);
 file('tasks.csv',csv);const a=call('next').packet;
 file('tasks.csv',csv.replace('Запланировано;','Запланировано;another'));
 assert.match(call('ack',ref(a),2,a.worker).message,/ASSIGNMENT/);
 file('tasks.csv',csv);ack(call,a);
 const p=call('sync',{taskId:'A',apply:true});
 assert.equal(p.synchronized,false);assert.equal(readFileSync(join(cwd,'tasks.csv'),'utf8'),csv);
});
test('AT-11/13 interrupted CSV intent admits explicit no-write reconciliation',t=>{
 const {call,attach,cwd,file}=fixture(t);attach();
 const path=join(cwd,'tasks.csv');file('tasks.csv',csvHeader+csvRow('A'));
 const dir='.aria/orchestration/',prev=JSON.parse(readFileSync(join(cwd,dir+'00000001.json')));
 const event={...prev.event,seq:2,previous:prev.sha256,kind:'intent',transaction:{csv:{path,before:'old',after:'new'}}};
 file(dir+'00000002.json',JSON.stringify({event,sha256:hash(event)}));
 const report=call('report');
 assert.equal(report.reasonCode,'RECOVERY_REQUIRED');
 call('resume',{},2);call('resume',{discardPendingSync:true,expectedHash:'unseen'},2);
 call('resume',{discardPendingSync:true,expectedHash:report.currentHash});
 assert.equal(call('report').mode,'idle');assert.equal(registry(path).sha256,report.currentHash);
});
test('AT-08/12 actual check, fixture review, reviewer receipt, delegated revocation and changed predecessor',async t=>{
 const {call,attach,begin,file,cwd}=fixture(t);
 const csv=csvHeader.trimEnd()+';Фактический финиш\n'+csvRow('A').trimEnd()+';\n'+csvRow('C','A').trimEnd()+';\n';
 file('tasks.csv',csv);
 // Local deterministic reviewer for protocol tests only. Not a real independent review.
 const verify=async p=>{
   const k=p.taskId;
   const check=await execute(cwd,['check',k]);
   assert.equal(check.status,'needs_review');
   const review=await execute(cwd,['review',k,'codex'],async (provider,packet)=>{
     assert.equal(packet.sources['out/'+k],k);
     return {digest:packet.digest,assessments:[{id:'rule',implementation:true,adequate:true,reason:'synthetic protocol fixture'}],
       findings:[],resolutions:[]};
   });
   assert.equal(review.ready,true);
   const payload={...ref(p),digest:review.digest,reviewer:p.reviewer,reference:'fixture review',
     approval:{decision:'accept',by:'owner',reference:'fixture decision'}};
   assert.equal(call('accept',payload,2).reasonCode,'INDEPENDENT_ATTESTATION_REQUIRED');
   call('attest',payload,2,'other');
   call('attest',payload,2,p.worker);
   call('attest',payload,0,p.reviewer);
   return payload;
 };
 file('checker.cjs',[
   "const fs=require('node:fs'),e=process.env,[k,c]=process.argv.slice(2);",
   "const value=fs.readFileSync('out/'+k,'utf8');",
   "const actual=String(c==='ok'?value===k:value!=='wrong');",
   "fs.writeFileSync(e.ARIA_PROJECT_REPORT_PATH,JSON.stringify({schema_version:1,verification_id:e.ARIA_PROJECT_VERIFICATION_ID,",
   "candidate_digest:e.ARIA_PROJECT_CANDIDATE_DIGEST,cases:[{id:c,actual,status:'passed',actions:[c]}]}));"
 ].join('\n'));
 file('external',Buffer.from([1,0,2]));
 for(const k of ['A','C']){
   file(k+'.json',JSON.stringify({task:k,inputs:['external'],envKeys:['ARIA_TEST_ENV'],requirements:[{id:'rule',expected:k,files:['out/'+k]}],
     checks:['ok','failure'].map(c=>({id:c,argv:['node','checker.cjs',k,c],files:['checker.cjs'],
       cases:[{id:c,requirement:'rule',expected:'true',actions:[c]}]}))}));
   await execute(cwd,['plan',k+'.json']);
 }
 attach();begin({tasks:[{...task('A'),internal:true},task('C',['A'])],registry:{path:join(cwd,'tasks.csv'),allowWrite:true},
  delegation:{projectId:'demo',by:'lead',reference:'trial',tasks:['A'],expires:'2099-01-01T00:00:00Z'}});
 const a=call('next').packet;ack(call,a);file('out/A','A');finish(call,a);
 const prior=await verify(a);
 const unchanged=await execute(cwd,['check','A']);
 assert.equal(unchanged.digest,prior.digest);
 assert.equal(unchanged.ready,false);
 assert.equal(unchanged.status,'needs_review');
 assert.equal(call('attest',prior,2,a.reviewer).reasonCode,'FRESH_REVIEW_REQUIRED');
 assert.equal(call('accept',prior,2).reasonCode,'FRESH_REVIEW_REQUIRED');
 const first=await verify(a);call('revoke');
 assert.equal(call('accept',{...first,approval:{by:'lead',decision:'accept',reference:'trial'}},2).reasonCode,'NO_VALID_DELEGATION');
 call('accept',first,2,a.worker);
 call('accept',first);
 const checker=readFileSync(join(cwd,'checker.cjs'),'utf8');
 file('checker.cjs','throw Error()');
 assert.equal(call('report').progress.accepted,0);call('next',{},2);
 file('checker.cjs',checker);
 file('external',Buffer.from([1,0,3]));
 assert.equal(call('report').progress.accepted,0);call('next',{},2);
 file('external',Buffer.from([1,0,2]));
 const prev=process.env.ARIA_TEST_ENV;
 try{
   process.env.ARIA_TEST_ENV='changed';
   assert.equal(call('report').progress.accepted,0);
 }finally{if(prev===undefined)delete process.env.ARIA_TEST_ENV;else process.env.ARIA_TEST_ENV=prev}
 const c=call('next').packet;ack(call,c);file('out/C','C');finish(call,c);
 const next=await verify(c);
 file('tasks.csv',csv.replace('example','changed'));
 assert.equal(call('accept',next,2).reasonCode,'CHANGED_CONTRACT');
 file('tasks.csv',csv);
 assert.equal(call('accept',next).mode,'complete');
 // Simulate process death after the last memory event, before the state commit.
 const journal=join(cwd,'.aria/orchestration');
 const last=join(journal,readdirSync(journal).filter(p=>p.endsWith('.json')).sort().at(-1));
 const final=JSON.parse(readFileSync(last)).event;
 assert.equal(final.kind,'commit');assert.equal(final.operation,'accept');
 assert.equal(final.state.mode,'complete');
 renameSync(last,last+'.held');
 assert.equal(call('report').reasonCode,'RECOVERY_REQUIRED');
 assert.equal(call('resume',{},2,a.worker).reasonCode,'MANAGER_REQUIRED');
 assert.equal(call('report').reasonCode,'RECOVERY_REQUIRED');
 assert.equal(call('resume',{runId:'wrong'},2).reasonCode,'STALE_RUN');
 assert.equal(call('report').reasonCode,'RECOVERY_REQUIRED');
 const recovered=call('resume',{runId:final.state.run.id});
 assert.equal(recovered.reconciled,true);assert.equal(recovered.mode,'complete');
 assert.equal(recovered.progress.accepted,2);
 assert.equal(JSON.parse(readFileSync(last)).event.operation,'reconcile');
 assert.equal(call('resume',{},2).reasonCode,'TEAM_OR_RUN_CLOSED');
 assert.equal(call('report').progress.accepted,2);
 // A closed run can still sync its registry. Interrupt before and after the replace.
 const path=join(cwd,'tasks.csv');
 for(const applied of [false,true]){
   const original=readFileSync(path);
   const request={taskId:'C',apply:true,expectedHash:registry(path).sha256,build:'test',protocol:'fixture'};
   const sync=call('sync',request);
   assert.notEqual(sync.after,request.expectedHash);
   const record=join(journal,readdirSync(journal).filter(p=>p.endsWith('.json')).sort().at(-1));
   assert.equal(JSON.parse(readFileSync(record)).event.operation,'sync');
   renameSync(record,record+'.held');
   if(!applied)file('tasks.csv',original);
   assert.equal(call('report').reasonCode,'RECOVERY_REQUIRED');
   const result=call('resume');
   assert.equal(result.mode,'complete');assert.equal(result.progress.accepted,2);
   assert.equal(result.reconciled,true);
   assert.equal(JSON.parse(readFileSync(record)).event.kind,applied?'commit':'abort');
   assert.equal(registry(path).sha256,applied?sync.after:request.expectedHash);
   assert.equal(result.tasks.find(t=>t.id==='C').synchronized,applied);
   assert.equal(call('resume',{},2).reasonCode,'TEAM_OR_RUN_CLOSED');
 }
 const handoff={decision:'transfer',by:'owner',reference:'fixture'};
 call('transfer',{handoff},2,a.worker);
 assert.equal(call('transfer',{handoff},0,'fresh').mode,'complete');
 file('out/A','stale');assert.equal(call('report').mode,'stale');assert.equal(call('report').progress.accepted,0);
});

test('AT-17 P02 cannot stand in for the full portal test',t=>{
 const {call,attach,begin,file,cwd}=fixture(t);attach();
 file('tasks.csv',csvHeader+csvRow('P02'));
 const registry={path:join(cwd,'tasks.csv')};
 const request={goal:'P02',registry,tasks:[task('P02')]};
 assert.equal(call('begin',request,2).reasonCode,'P02_INTERIM_DECISION_REQUIRED');
 begin({registry,tasks:[{...task('P02'),interimDecision:'fixture only'}]});
 assert.equal(call('report').progress.accepted,0);
});
test('AT-13 explicit sync requires current preimage, preserves assignments, and is repeatable',t=>{
 const {call,attach,begin,file,cwd}=fixture(t);attach();
 const path=join(cwd,'tasks.csv'),initial=csvHeader+csvRow('A');file('tasks.csv',initial);
 begin({tasks:[task('A')],registry:{path,allowWrite:true}});
 const a=call('next').packet;ack(call,a);
 const {expectedHash}=call('sync',{taskId:'A'});
 file('tasks.csv',initial.replace(';;;;;;',';;;note;;;'));
 const req={taskId:'A',apply:true,expectedHash};
 assert.equal(call('sync',req,2).reasonCode,'REGISTRY_CONFLICT');
 req.expectedHash=registry(path).sha256;
 // Staging before the first sync cannot become a new authorization either.
 execFileSync('git',['add','--','tasks.csv'],{cwd});
 assert.equal(call('sync',req,2).reasonCode,'REGISTRY_INDEX_CHANGED');
 assert.equal(registry(path).sha256,req.expectedHash);
 execFileSync('git',['restore','--staged','--','tasks.csv'],{cwd});
 assert.ok(call('sync',req).synchronized);
 assert.ok(call('sync',req).synchronized);
 assert.ok(readFileSync(path,'utf8').includes('note'));
 assert.ok(call('report').tasks[0].synchronized);
});
test('AT-18/19 isolated core profiles and SessionStart restore without executing a job',t=>{
 const a=fixture(t),b=fixture(t);
 const skill=join(dirname(script),'..');
 const makeTeam=(teamId,ids)=>({...team,teamId,specializations:ids.map(id=>({id,base:'developer',focus:id}))});
 const first=makeTeam('one',['parser']);
 const second=makeTeam('two',['layout','search','export','reports']);
 a.attach({team:first});b.attach({team:second});
 assert.deepEqual(a.call('team-show').team,first);
 assert.deepEqual(b.call('team-show').team,second);
 const hook=join(skill,'../using-aria/scripts/codex-memory.mjs');
 const start=spawnSync(process.execPath,[hook],{cwd:b.cwd,encoding:'utf8',
   input:JSON.stringify({hook_event_name:'SessionStart',cwd:b.cwd,source:'startup'})});
 assert.match(start.stdout,/orchestrating-agents report/);
 assert.equal(a.call('report').mode,'idle');assert.equal(b.call('report').mode,'idle');
});
test('AT-05/15 resource limits block new delivery and do not invent costs',t=>{
 const {call,attach,begin}=fixture(t);attach();begin({tokenLimit:10});
 assert.equal(call('heartbeat',{samples:[{source:'example',turnId:'one',input:6,output:4}]}).knownTokens,10);
 assert.equal(call('next',{},2).reasonCode,'TOKEN_LIMIT');
 assert.equal(call('report').active.length,0);
});

test('AT-13 repeated block sync is idempotent and never reopens a blocked task',t=>{
 const {call,attach,begin,file,cwd}=fixture(t);attach();
 const path=join(cwd,'tasks.csv');file('tasks.csv',csvHeader+csvRow('A'));
 begin({tasks:[task('A')],registry:{path,allowWrite:true}});
 const a=call('next').packet;ack(call,a);
 call('result',receipt(a,{outcome:'blocked',reason:'external data'}),0,a.worker);
 const request={taskId:'A',apply:true,expectedHash:registry(path).sha256,nextCheck:'2026-12-19'};
 const first=call('sync',request);
 assert.equal(call('sync',request).after,first.after);
 assert.equal(call('report').tasks[0].phase,'blocked');
 call('sync',{...request,nextCheck:'2026-12-20'},2);
 call('next',{},2);
});
test('AT-02/14 manager calls are bound to the operator, with explicit handoff',t=>{
 const {call,attach,begin}=fixture(t);attach();begin();
 call('pause');
 for(const actor of ['dev-A','monitor','review-A','unknown'])call('resume',{},2,actor);
 call('resume',{handoff:{decision:'transfer',by:'owner',reference:'fixture'}},2,'dev-A');
 call('resume',{handoff:{decision:'transfer',by:'owner',reference:'fixture'}},0,'new-manager');
 call('next',{},2);call('next',{},2,'monitor');call('next',{},0,'new-manager');
 call('team-detach',{expectedRevision:1},0,'new-manager');
 const handoff={decision:'transfer',by:'owner',reference:'fixture'};
 assert.equal(call('transfer',{handoff},0,'other').switchPending,true);
 call('next',{},2,'other');
});
test('AT-07 every changed output must reach review',t=>{
 const {call,attach,begin,file}=fixture(t);attach();begin({tasks:[{...task('A'),scope:['out']}]});
 const a=call('next').packet;ack(call,a);
 file('out/A','a');file('out/extra','x');
 call('result',receipt(a,{changedPaths:['out/A','out/extra'],files:['out/A']}),2,a.worker);
});
test('AT-11 a cancelled peer freezes just its own partial changes',t=>{
 const {call,attach,begin,file}=fixture(t);attach();begin();
 const a=call('next').packet,b=call('next').packet;ack(call,a);ack(call,b);
 file('out/A','partial');file('out/B','b');
 call('result',receipt(a,{outcome:'failed',reason:'stopped'}),0,a.worker);
 file('out/A','later');call('result',receipt(b),2,b.worker);
 file('out/A','partial');finish(call,b);
 const second=fixture(t);
 second.attach();second.begin({tasks:[{...task('A'),scope:['out']}]});
 const first=second.call('next').packet;ack(second.call,first);
 second.file('out/unverified','partial');
 second.call('result',receipt(first,{outcome:'failed',reason:'interrupted'}),0,first.worker);
 const retry=second.call('next').packet;ack(second.call,retry);second.file('out/A','final');
 second.call('result',receipt(retry,{changedPaths:['out/A']}),2,retry.worker);
 second.call('result',receipt(retry,{changedPaths:['out/A','out/unverified']}),0,retry.worker);
});
test('AT-03/13 recheck complete CSV graph, exact assignments and in-project sync',t=>{
 const {call,attach,begin,file,cwd}=fixture(t);attach();
 const initial=csvHeader+csvRow('A'),path=join(cwd,'tasks.csv');file('tasks.csv',initial);
 begin({tasks:[task('A')],registry:{path,allowWrite:true}});
 file('tasks.csv',initial+csvRow('N','X'));call('next',{},2);
 file('tasks.csv',initial);const a=call('next').packet;ack(call,a);
 call('sync',{taskId:'A',apply:true,expectedHash:registry(path).sha256});
 const saved=readFileSync(path,'utf8');
 file('tasks.csv',saved.replace('dev-A','').replace('review-A',''));
 assert.equal(call('report').tasks[0].synchronized,false);
 file('out/A','a');call('result',receipt(a),2,a.worker);
 file('tasks.csv',saved);
 const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'});
 git('add','--','tasks.csv');
 assert.equal(readFileSync(path,'utf8'),saved);
 assert.equal(git('diff','--cached','--name-only').trim(),'tasks.csv');
 const staged=git('ls-files','--stage','--','tasks.csv');
 // An idempotent retry must not replace the original authorization.
 call('sync',{taskId:'A',apply:true,expectedHash:registry(path).sha256});
 assert.equal(call('result',receipt(a),2,a.worker).reasonCode,'DIFF_MISMATCH');
 assert.equal(git('ls-files','--stage','--','tasks.csv'),staged);
 // Restore only the temporary fixture's index, retaining the authorized CSV.
 git('restore','--staged','--','tasks.csv');
 finish(call,a);
});
test('AT-22 retain sources and missing skills when owner removes a proposed role',t=>{
 const {call,attach}=fixture(t);
 const documents=[{source:'brief',text:'React frontend and unknown data format'}];
 const {team}=call('team-propose',{documents});
 attach({team:{...team,specializations:[]},documents});
 const view=call('team-show');
 assert.equal(view.mode,'idle');
 assert.ok(view.analysis.gaps.some(g=>g.role==='frontend'));
 assert.ok(view.analysis.gaps.some(g=>g.source==='brief'));
 assert.deepEqual(view.analysis.sources.frontend,['brief']);
});
test('AT-11 hard exit after durable intent preserves lock, blocks duplicates and recovers twice',t=>{
 const {call,attach,begin,cwd,file}=fixture(t);attach();begin();
 const a=call('next').packet;
 file('.aria/crash.cjs',[
  "const fs=require('node:fs'),rename=fs.renameSync;",
  "fs.renameSync=(a,b)=>{rename(a,b);if(b.endsWith('00000004.json'))process.exit(88)};",
  "require('node:module').syncBuiltinESMExports();"
 ].join('\n'));
 const r=spawnSync(process.execPath,['--require','./.aria/crash.cjs',script,'ack'],{cwd,
  input:JSON.stringify({projectId:'demo',...ref(a)}),env:{...process.env,CODEX_THREAD_ID:a.worker,ARIA_AGENT_ID:a.worker}});
 assert.equal(r.status,88);
 assert.equal(call('report').reasonCode,'RECOVERY_REQUIRED');
 const lock=join(cwd,'.aria/orchestration/.lock');
 assert.equal(readFileSync(lock,'utf8'),String(r.pid));
 assert.equal(call('resume',{},2).reasonCode,'EEXIST');
 // Only remove our own dead fixture PID after the OS reported its exit.
 rmSync(lock);
 assert.deepEqual(call('resume').active,[a.dispatchId]);
 assert.deepEqual(call('resume').active,[a.dispatchId]);
 ack(call,a);assert.equal(call('next').packet.taskId,'B');
});
test('AT-07 integration rejects two individually valid incompatible outputs and reruns',async t=>{
 const {cwd,file}=fixture(t);
 file('left','v1');file('right','v2');
 file('check.cjs',[
  "const fs=require('fs'),e=process.env,read=f=>fs.readFileSync(f,'utf8');",
  "const actual=read('left')===read('right')?'match':'drift';",
  "fs.writeFileSync(e.ARIA_PROJECT_REPORT_PATH,JSON.stringify({schema_version:1,verification_id:e.ARIA_PROJECT_VERIFICATION_ID,",
  "candidate_digest:e.ARIA_PROJECT_CANDIDATE_DIGEST,cases:[{id:'pair',actual,status:'passed',actions:['join']}]}));"
 ].join('\n'));
 file('pair.json',JSON.stringify({task:'pair',requirements:[{id:'rule',expected:'same version',files:['left','right']}],
   checks:[{id:'joint',argv:['node','check.cjs'],files:['check.cjs'],
    cases:[{id:'pair',requirement:'rule',expected:'match',actions:['join']}]}]}));
 await execute(cwd,['plan','pair.json']);
 for(const path of ['left','right'])assert.match(readFileSync(join(cwd,path),'utf8'),/^v[12]$/);
 const failed=await execute(cwd,['check','pair']);
 assert.equal(failed.ready,false);assert.equal(failed.rows[0].status,'failed');
 file('right','v1');
 const repeat=await execute(cwd,['check','pair']);
 assert.notEqual(failed.digest,repeat.digest);assert.equal(repeat.status,'needs_review');
});

function desktop(t){
 const f=fixture(t),{call,cwd}=f;
 f.attach({saveProfile:false});
 const thread=(id,preview='')=>({kind:'codex',id,hostId:'local',cwd,preview,status:{type:'idle'}});
 const project={projectId:'desktop-demo',hostId:'local',projectKind:'local',path:cwd};
 const members=[{id:'dev-A',role:'developer',name:'Разработчик'},{id:'review-A',role:'qa',name:'Тестировщик'}];
 const open=(extra={},code=0)=>call('chat-open',{project,thread:thread('manager'),members,...extra},code);
 const prepare=member=>call('chat-prepare',{member});
 function connect(member){
   const {create}=prepare(member);
   const target=thread('chat-'+member,create.prompt);
   const input={member,thread:target};
   call('chat-bind',input);
   return input;
 }
 return {...f,members,open,thread,prepare,connect};
}
test('visible team: ten named chats and one manager, stable after restart, no implicit replacement',t=>{
 const {call,open,members,connect,prepare}=desktop(t);
 for(let i=3;i<=10;i++)members.push({id:'dev'+i,role:'developer',name:'Инженер '+i});
 const args={members};
 assert.match(open(args).manager.title,/👑.*Управляющий/);
 for(const {id} of members){
   const input=connect(id);
   call('chat-bind',input);
   call('chat-check',input);
   call('chat-check',{...input,thread:{...input.thread,status:{type:'active'}}},2);
   assert.equal(prepare(id).create,undefined);
 }
 const view=open(args);
 assert.equal(view.members.length,10);
 assert.equal(new Set(view.members.map(m=>m.title)).size,10);
 assert.equal(new Set(view.members.map(m=>m.threadId)).size,10);
 assert.deepEqual(call('chat-list',{projectId:undefined},0,'other').manager,view.manager);
 call('chat-list',{projectId:'another'},2);
 call('chat-open',{members:[]},2);
 assert.equal(call('report').chats.members[9].threadId,'chat-dev10');
 call('chat-open',{members:[]},2,'other');
 call('transfer',{handoff:{decision:'transfer',by:'owner',reference:'case'}},2,'chat-dev10');
 call('team-detach',{expectedRevision:1});
 assert.equal(call('report').chats,undefined);
});
test('visible team: lost creation receipt, wrong host, wrong thread, duplicate and cancelled creation',t=>{
 const {call,thread,open,prepare}=desktop(t);
 open({thread:thread('other')},2);
 open();
 const member='dev-A',{create}=prepare(member);
 assert.equal(prepare(member).nextAction,'reconcile-creation');
 for(const change of [{hostId:'remote'},{id:'manager'},{cwd:tmpdir()},{preview:'other'},{archived:true}]){
   call('chat-bind',{member,thread:{...thread('w',create.prompt),...change}},2);
 }
 call('chat-reset',{member},2);
 const creationId=call('chat-list').members[0].creationId;
 call('chat-reset',{member,creationId,confirmedAbsent:true,reference:'checked history'});
 const newer=prepare(member);
 call('chat-reset',{member,creationId,confirmedAbsent:true,reference:'old check'},2);
 assert.notEqual(newer.create.prompt,create.prompt);
 call('chat-bind',{member,thread:thread('w',create.prompt)},2);
 call('chat-bind',{member,thread:thread('w',newer.create.prompt)});
 const q=prepare('review-A');
 call('chat-bind',{member:'review-A',thread:thread('w',q.create.prompt)},2);
});
test('visible team routes packets and reviews to actual threads only, no automatic resend',async t=>{
 const {call,open,connect,file,cwd,prepare}=desktop(t);
 file('check.cjs',`const fs=require('node:fs'),e=process.env,c=process.argv[2];
 const data=fs.readFileSync('out/A','utf8');
 const actual=String(c==='ok'?data==='result':data!=='bad');
 fs.writeFileSync(e.ARIA_PROJECT_REPORT_PATH,JSON.stringify({schema_version:1,
 verification_id:e.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:e.ARIA_PROJECT_CANDIDATE_DIGEST,
 cases:[{id:c,actual,status:'passed',actions:[c]}]}));`);
 file('A.json',JSON.stringify({task:'A',requirements:[{id:'rule',expected:'result',files:['out/A']}],
   checks:['ok','failure'].map(c=>({id:c,argv:['node','check.cjs',c],files:['check.cjs'],
     cases:[{id:c,requirement:'rule',expected:'true',actions:[c]}]}))}));
 await execute(cwd,['plan','A.json']);
 open();call('begin',{goal:'demo',tasks:[task('A')]});
 call('next',{},2);
 connect('dev-A');connect('review-A');
 const {packet:p,delivery}=call('next');
 assert.equal(delivery.threadId,'chat-dev-A');
 assert.ok(delivery.prompt.includes(p.dispatchId));
 call('next',{},2);
 assert.equal(call('report').tasks[0].phase,'issuing');
 call('ack',ref(p),2,p.worker);
 assert.deepEqual(call('chat-inbox',{},0,'chat-dev-A').packets,[p]);
 call('ack',ref(p),0,'chat-dev-A');
 call('progress',{...ref(p),evidence:'spec read'},0,'chat-dev-A');
 assert.equal(call('report').chats.members[0].phase,'running');
 call('chat-reset',{member:p.worker,creationId:call('chat-list').members[0].creationId,confirmedAbsent:true,reference:'missing'},2);
 file('out/A','result');
 call('result',receipt(p),0,'chat-dev-A');
 const review=call('chat-review',ref(p));
 assert.equal(review.delivery.threadId,'chat-review-A');
 call('chat-review',ref(p),2);
 assert.equal(call('chat-inbox',{},0,'chat-review-A').packets[0].taskId,'A');
 assert.equal(call('attest',ref(p),2,p.reviewer).reasonCode,'INDEPENDENT_REVIEWER_REQUIRED');
 // Protocol fixture only. Changing accepted evidence must invalidate both chat titles.
 assert.equal((await execute(cwd,['check','A'])).status,'needs_review');
 const reviewed=await execute(cwd,['review','A','codex'],async (_,packet)=>({
   digest:packet.digest,assessments:[{id:'rule',implementation:true,adequate:true,reason:'synthetic protocol fixture'}],
   findings:[],resolutions:[]}));
 const accepted={...ref(p),digest:reviewed.digest,reviewer:p.reviewer,reference:'fixture',
   approval:{decision:'accept',by:'owner',reference:'fixture'}};
 call('attest',accepted,0,'chat-review-A');
 call('accept',accepted);
 assert.equal(call('chat-list').members[0].phase,'accepted');
 file('out/A','bad');
 const report=call('report');
 assert.equal(report.tasks[0].phase,'stale');
 assert.deepEqual(call('chat-list',{},0,'other').members,report.chats.members);
 assert.equal(prepare('dev-A').member.phase,'stale');
 assert.equal(call('chat-inbox',{},0,'chat-review-A').mode,'stale');
 assert.ok(report.chats.members.every(m=>m.phase==='stale'&&m.title.startsWith('🟠')));
});
