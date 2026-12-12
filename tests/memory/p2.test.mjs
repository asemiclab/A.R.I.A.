import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync, readFileSync, readdirSync, unlinkSync, realpathSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { tmpdir } from 'node:os';

const cli=join(process.env.ARIA_TEST_PLUGIN || fileURLToPath(new URL('../../',import.meta.url)),
  'skills/using-aria/scripts/memory.mjs');
const approval={by:'Owner',reference:'Local signoff 17',decision:'accept'};
const plan=(id='A',scope=['src'],dependsOn=[])=>({
  id,expectedRevision:0,topic:'report',scope,inputs:['spec'],parameters:'CSV',dependsOn
});
const verify=(id='A',file='src/result')=>({id,expectedRevision:1,files:[file],confirmation:'tests passed'});
const done=(id='A')=>({id,expectedRevision:2,approval,confirmation:'Owner accepted this revision'});
const reuse={id:'A',inputs:['spec'],parameters:'CSV'};
function fixture(t) {
  const cwd=mkdtempSync(join(tmpdir(),'aria P2 '));
  t.after(()=>rmSync(cwd,{recursive:true,force:true}));
  const git=(...args)=>execFileSync('git',args,{cwd});
  git('init','-q');
  const put=(name,data='one')=>{const f=join(cwd,name);mkdirSync(dirname(f),{recursive:true});writeFileSync(f,data)};
  put('spec'); put('src/result'); put('notes');
  const env=(thread)=>({...process.env,CODEX_THREAD_ID:thread,CODEX_SESSION_ID:'s-'+thread,ARIA_AGENT_ID:'worker-'+thread});
  function run(action,data,expected=0,thread='alpha') {
    const r=spawnSync(process.execPath,[cli,...action.split(' ')],{cwd,env:env(thread),encoding:'utf8',
      input:data===undefined ? undefined : JSON.stringify(data),timeout:20000});
    assert.equal(r.status,expected,action+' '+(r.stderr||r.stdout||r.error));
    return expected===1 ? r.stderr : JSON.parse(r.stdout);
  }
  function race(id) {
    return new Promise((resolve,reject)=>{
      const p=spawn(process.execPath,[cli,'start'],{cwd,env:env(id),stdio:['pipe','ignore','pipe']});
      p.on('error',reject);p.on('close',resolve);p.stdin.end(JSON.stringify(plan(id,['race'])));
    });
  }
  const finish=(id='A',dir='src',deps=[])=>{
    run('start',plan(id,[dir],deps));put(dir+'/result','verified');
    run('verify',verify(id,dir+'/result'));run('done',done(id));
  };
  return {cwd,git,put,run,race,finish};
}

test('ARIA-17 overlapping claims, owner checks, release and real process contention',async t=>{
  const {run,race}=fixture(t);
  run('start',plan('A',['src/db']));
  assert.match(run('start',plan('B',['src']),1,'beta'),/overlap.*A/i);
  assert.match(run('start',plan('C',['SRC/DB/x']),1,'beta'),/overlap/i);
  run('start',plan('B',['src/db2']),0,'beta');
  assert.equal(run('context').tasks.find(x=>x.id==='A').status,'active');
  assert.match(run('cancel',{id:'A',expectedRevision:1,reason:'other'},1,'beta'),/owner/i);
  run('cancel',{id:'A',expectedRevision:1,reason:'no longer needed'});
  run('start',plan('C',['src/db/x']),0,'beta');
  assert.deepEqual((await Promise.all([race('R1'),race('R2')])).sort(),[0,1]);
  assert.equal(run('audit').filter(x=>x.event.id.startsWith('R')).length,1);
});

test('a stranded claim can only be released by a separate recorded decision for that revision',t=>{
  const {run}=fixture(t);
  run('start',plan());
  const release={id:'A',expectedRevision:1,reason:'Session terminated',approval:{...approval,decision:'release'}};
  run('release',{...release,approval},1,'beta');
  run('release',{...release,expectedRevision:0},1,'beta');
  assert.equal(run('context').tasks[0].status,'active');
  const event=run('release',release,0,'beta');
  assert.equal(event.previousOwner.threadId,'alpha');
  assert.equal(run('audit A --thread beta')[0].operation,'release');
  assert.equal(run('resume A').status,'cancelled');
  run('start',{...plan(),expectedRevision:2},0,'beta');
  run('verify',verify(),1);
});

test('ARIA-18 missing, unaccepted and stale transitive dependencies block work',t=>{
  const {run,put,finish}=fixture(t);
  const dependent=plan('B',['docs/report'],['A']);
  assert.match(run('start',dependent,1),/dependency/i);
  run('start',plan());run('verify',verify());
  assert.match(run('start',dependent,1),/dependency/i);
  run('done',done());finish('B','docs/report',['A']);
  run('start',plan('C',['other'],['B']));
  put('src/result','changed');put('other/file');
  assert.match(run('verify',verify('C','other/file'),1),/dependency/i);
  assert.match(run('start',plan('D',['fourth'],['B']),1),/dependency/i);
  assert.equal(run('reuse',{...reuse,id:'B'},2).reusable,false);
});

test('ARIA-19 reuse binds full inputs, parameters, decisions and produced bytes',t=>{
  if(process.env.ARIA_PROJECT_REPORT_PATH) {
    const source=fileURLToPath(new URL('../../skills/using-aria/scripts/memory.mjs',import.meta.url));
    assert.equal(realpathSync(cli),realpathSync(source),'acceptance must use the reviewed CLI');
  }
  const {run,put,finish,cwd,git}=fixture(t);
  finish();
  assert.equal(run('reuse',reuse).reusable,true);
  git('add','src/result');
  assert.equal(run('reuse',reuse).reusable,true);
  for(const delta of [{parameters:'JSON'},{inputs:['notes']},{inputs:['spec','notes']}]) {
    const miss=run('reuse',{...reuse,...delta},2);assert.equal(miss.reusable,false);assert.ok(!miss.result);
  }
  put('spec','changed');assert.equal(run('reuse',reuse,2).reusable,false);put('spec');
  put('src/extra');assert.equal(run('reuse',reuse,2).reusable,false);
  unlinkSync(join(cwd,'src/extra'));
  assert.equal(run('reuse',reuse).reusable,true);
  run('approve',{id:'D',topic:'report',key:'format',value:'JSON',approval:'owner',reason:'new'});
  assert.equal(run('reuse',reuse,2).reusable,false);
});

test('a late or cancelled peer cannot retroactively excuse an out-of-scope edit',t=>{
  const {run,put}=fixture(t);
  run('start',plan());
  put('notes','outside first');
  run('start',plan('B',['notes']),0,'beta');
  assert.deepEqual(run('scope A',undefined,2).outside,['notes']);
  run('cancel',{id:'B',expectedRevision:1,reason:'stopping'},0,'beta');
  assert.deepEqual(run('scope A',undefined,2).outside,['notes']);
});

test('parallel claims report disjoint changes and do not conceal later edits',t=>{
  const {run,put}=fixture(t);
  run('start',plan());
  run('start',plan('B',['lib']),0,'beta');
  put('lib/data','peer');
  assert.deepEqual(run('scope A').parallel,['lib/data']);
  run('verify',verify('B','lib/data'),0,'beta');
  assert.deepEqual(run('scope A').parallel,['lib/data']);
  put('lib/data','after verify');
  assert.deepEqual(run('scope A',undefined,2).outside,['lib/data']);
});

test('inputs cannot be claimed for write and managed work cannot bypass verification',t=>{
  const {run}=fixture(t);
  run('start',plan());
  assert.match(run('start',{...plan('B',['lib']),inputs:['src/result']},1,'beta'),/overlap/i);
  assert.match(run('checkpoint',{id:'A',expectedRevision:1,topic:'report',files:['spec'],stage:'ready',next:'done',confirmation:'ok'},1),/verify/);
  assert.match(run('verify',verify(),1,'beta'),/owner/i);
  assert.match(run('verify',verify('A','notes'),1),/outside/i);
  assert.match(run('start',plan('C',['../src']),1),/путь/i);
});

test('ARIA-20 detect staged-only, new, deleted and modified paths while allowing pre-existing edits',t=>{
  const {run,put,git,cwd}=fixture(t);
  put('kept');put('gone');put('dirty');git('add','kept','dirty');put('dirty','pre-existing edit');
  run('start',plan());
  put('src/output');put('new');put('notes','two');unlinkSync(join(cwd,'gone'));
  put('kept','staged');git('add','kept');put('kept');
  const state=run('scope A',undefined,2);
  assert.deepEqual(state.outside,['gone','kept','new','notes']);
  assert.deepEqual(state.inside,['src/output']);
  assert.match(run('verify',verify(),1),/outside/i);
  assert.equal(run('resume A').status,'active');
});

test('ARIA-21 actor comes from runtime and is covered by the journal digest',t=>{
  const {run,cwd}=fixture(t);
  const who=run('whoami');
  assert.equal(who.threadId,'alpha');assert.equal(who.sessionId,'s-alpha');
  assert.equal(who.sources.threadId,'CODEX_THREAD_ID');assert.ok(who.pid>0);
  assert.match(run('start',{...plan(),actor:{threadId:'forged'}},1),/actor/i);
  run('start',plan());
  const file=join(cwd,'docs/aria/memory/00000001.json');
  const doc=JSON.parse(readFileSync(file));
  assert.equal(doc.record.actor.agentId,'worker-alpha');assert.equal(doc.record.schema,2);
  doc.record.actor.threadId='forged';writeFileSync(file,JSON.stringify(doc));
  assert.match(run('audit',undefined,1),/integrity/i);
});

test('ARIA-22 audit filters and legacy history preserve immutable records',t=>{
  const {run,cwd,put}=fixture(t);
  const record={schema:1,sequence:1,at:'2025-01-02T09:00:00.000Z',previous:null,
    event:{kind:'decision',id:'OLD',topic:'past',key:'test',state:'active',revision:1,value:'legacy'}};
  const first=JSON.stringify({record,sha256:createHash('sha256').update(JSON.stringify(record)).digest('hex')});
  put('docs/aria/memory/00000001.json',first);
  run('start',plan());run('verify',verify());run('done',done(),0,'beta');
  assert.equal(run('audit OLD')[0].actor,null);
  assert.equal(run('audit --thread alpha').length,2);
  assert.equal(run('audit A --agent worker-beta')[0].event.action,'done');
  assert.deepEqual(run('history A').map(x=>x.action),['start','checkpoint','done']);
  assert.equal(run('history OLD')[0].value,'legacy');
  assert.equal(readFileSync(join(cwd,'docs/aria/memory/00000001.json'),'utf8'),first);
  assert.ok(run('audit A').every(r=>r.at&&r.actor&&r.sequence));
});

test('ARIA-23 a passing report alone cannot close a task or authorize reuse',t=>{
  const {run,put,cwd}=fixture(t);
  run('start',plan());
  assert.match(run('done',{...done(),expectedRevision:1},1),/verified|checkpoint/i);
  run('verify',verify());
  assert.equal(run('resume A').acceptance,'pending');
  assert.equal(run('reuse',reuse,2).reusable,false);
  const count=()=>readdirSync(join(cwd,'docs/aria/memory')).length;
  for(const bad of [undefined,{}, {...approval,decision:'reject'},{...approval,reference:' '}]) {
    run('done',{...done(),approval:bad},1);
  }
  run('done',{...done(),expectedRevision:1},1);
  put('spec','different');run('done',done(),1);put('spec');
  assert.equal(count(),2);
  const receipt=run('done',done());
  assert.equal(receipt.approval.reference,approval.reference);
  assert.equal(receipt.acceptedRevision,2);
  assert.equal(run('resume A').acceptance,'accepted');
  assert.equal(run('context').tasks.length,0);
});

test('context uses one fresh workspace inventory for all pending results',t=>{
  const {run,put,cwd}=fixture(t);
  for(const key of ['first','second','third']) {
    run('start',plan(key,[key]));
    put(key+'/out');
    run('verify',verify(key,key+'/out'));
  }
  const trace=join(cwd,'.git','trace.json');
  const read=()=>JSON.parse(execFileSync(process.execPath,[cli,'context'],{
    cwd,encoding:'utf8',env:{...process.env,GIT_TRACE2_EVENT:trace}
  })).tasks;
  assert.deepEqual(read().map(task=>task.status),['ready','ready','ready']);
  const calls=()=>readFileSync(trace,'utf8').trim().split(/\r?\n/).map(line=>JSON.parse(line))
    .filter(e=>e.event==='start' && e.argv.includes('ls-files')).length;
  assert.equal(calls(),1);
  put('third/new');
  assert.deepEqual(read().map(task=>task.status),['ready','ready','stale']);
  assert.equal(calls(),2);
});

test('ARIA-20 sequential reservations must form one chain, not a choice of historical results',t=>{
  const {run,put}=fixture(t);
  put('lib/data','v0');
  run('start',plan());
  for(const name of ['B','C']) {
    run('start',plan(name,['lib']),0,name);
    put('lib/data',name);
    run('verify',verify(name,'lib/data'),0,name);
  }
  assert.deepEqual(run('scope A').parallel,['lib/data']);
  put('lib/data','B');
  assert.deepEqual(run('scope A',undefined,2).outside,['lib/data']);
  assert.match(run('verify',verify(),1),/outside/i);
});

test('ARIA-21 reported and persisted actor never mixes client metadata',t=>{
  const {cwd,run}=fixture(t);
  const mixed={...process.env,CODEX_THREAD_ID:'codex-thread',CLAUDE_SESSION_ID:'foreign-session',
    ANTHROPIC_MODEL:'foreign-model',CODEX_AGENT_ID:'codex-agent'};
  for(const key of ['CODEX_SESSION_ID','CODEX_MODEL','ARIA_AGENT_ID']) delete mixed[key];
  const call=(cmd,input)=>JSON.parse(execFileSync(process.execPath,[cli,cmd],{cwd,env:mixed,
    input:JSON.stringify(input),encoding:'utf8'}));
  const actor=call('whoami');
  call('start',plan());
  for(const a of [actor,run('audit A')[0].actor]) {
    assert.equal(a.client,'codex');assert.equal(a.threadId,'codex-thread');
    assert.equal(a.sessionId,null);assert.equal(a.model,null);
    assert.equal(a.sources.sessionId,null);assert.equal(a.sources.model,null);
  }
  delete mixed.CODEX_THREAD_ID;
  mixed.CODEX_MODEL='foreign-codex-model';
  const claude=call('whoami');
  assert.equal(claude.client,'claude');assert.equal(claude.sessionId,'foreign-session');
  assert.equal(claude.model,'foreign-model');assert.equal(claude.agentId,null);
  mixed.CODEX_SESSION_ID='also-set';
  const ambiguous=call('whoami');
  assert.equal(ambiguous.client,null);assert.equal(ambiguous.sessionId,null);
  assert.equal(ambiguous.model,null);assert.equal(ambiguous.sources.sessionId,null);
  delete mixed.CODEX_SESSION_ID;
  delete mixed.CLAUDE_SESSION_ID;
  const unknown=call('whoami');
  assert.equal(unknown.client,null);assert.equal(unknown.model,null);
});

test('a later deletion cannot erase the last verified addition from the audit of a live claim',t=>{
  const {run,put,cwd}=fixture(t);
  run('start',plan());
  run('start',plan('B',['lib']),0,'beta');
  put('lib/data','new');
  run('verify',verify('B','lib/data'),0,'beta');
  unlinkSync(join(cwd,'lib/data'));
  assert.deepEqual(run('scope A',undefined,2).outside,['lib/data']);
});

test('a changed dependency remains stale for every task during shared context reads',t=>{
  const {run,put,finish}=fixture(t);
  finish();
  for(const name of ['B','C']) {
    run('start',plan(name,[name],['A']));
    put(name+'/data');
    run('verify',verify(name,name+'/data'));
  }
  put('src/result','stale');
  assert.deepEqual(run('context').tasks.map(task=>task.status),['stale','stale']);
});

test('schema 1 closed task keeps its legacy status and cannot be reused as a P2 approval',t=>{
  const {run,put,cwd}=fixture(t);
  let previous=null;
  for(const [i,action] of ['checkpoint','done'].entries()){
    const n=i+1;
    const event={kind:'task',action,id:'LEGACY',topic:'report',revision:n,stage:'ok',next:'check',
      confirmation:'old',files:[{path:'spec',sha256:createHash('sha256').update('one').digest('hex')}]};
    const record={schema:1,sequence:n,previous,at:'2025-01-02T09:00:00.000Z',event};
    const sha256=createHash('sha256').update(JSON.stringify(record)).digest('hex');
    put('docs/aria/memory/0000000'+n+'.json',JSON.stringify({record,sha256}));
    previous=sha256;
  }
  assert.equal(run('resume LEGACY').acceptance,'legacy');
  assert.equal(run('reuse',{...reuse,id:'LEGACY'},2).reusable,false);
  assert.match(run('start',plan('B',['lib'],['LEGACY']),1),/dependency/i);
  assert.equal(run('audit LEGACY')[1].actor,null);
});
