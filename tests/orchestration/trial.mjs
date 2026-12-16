// Manual AT-01 exercise. Only operates in a new disposable repository under .aria.
import {execFileSync} from 'node:child_process';
import {writeFileSync,mkdirSync,readFileSync,realpathSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';
import {runtime} from './live-proof.mjs';
const root=fileURLToPath(new URL('../..',import.meta.url));
const label=process.env.ARIA_TRIAL??'trial';
assert.match(label,/^trial(?:-[0-9]+)?$/);
const dir=join(root,'.aria',label);
const cli=join(root,'skills/orchestrating-agents/scripts/orchestrator.mjs');
const [action,k]=process.argv.slice(2);
const save=(name,data)=>writeFileSync(join(dir,name),data,{flag:'wx'});
const packet=k=>JSON.parse(readFileSync(join(dir,'.aria',k+'.json')));
function run(op,data={},worker){
 return JSON.parse(execFileSync(process.execPath,[cli,op,'--json'],{cwd:dir,encoding:'utf8',
   env:worker?{...process.env,ARIA_AGENT_ID:worker}:process.env,
   input:JSON.stringify({projectId:'training',...data})}));
}
function issue(){
 const {packet:p}=run('next');
 save('.aria/'+p.taskId+'.json',JSON.stringify(p,null,2));
 console.log(p);
}
assert.ok(lstatSync(join(root,'.aria')).isDirectory());
if(action==='init'){
 mkdirSync(dir);
 const git=(...args)=>execFileSync('git',args,{cwd:dir});
 git('init','-q');
 save('spec','A: export function twice(n) = n*2. B: export function plusOne(n) = n+1. C: compose plusOne(twice(n)). All ES modules. Throw TypeError on non-finite input.\n');
 const tasks=['A','B','C'].map(k=>({id:k,after:k==='C'?['A','B']:[],goal:'Implement '+k+' in '+k+'.mjs as specified',
   worker:'worker-'+k,reviewer:'reviewer',role:'developer',reviewerRole:'qa',scope:[k+'.mjs'],
   inputs:k==='C'?['spec','A.mjs','B.mjs']:['spec'],checks:['valid','invalid'],internal:true,authorized:true,example:'spec',schema:'spec'}));
 save('check.mjs',String.raw`import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const [k,check]=process.argv.slice(2),env=process.env;
const mod=await import('./'+k+'.mjs');
const f=mod[{A:'twice',B:'plusOne',C:'compose'}[k]];
assert.equal(typeof f,'function');
if(check==='valid'){
 for(const n of [0,-5,2.5])assert.equal(f(n),k==='A'?n*2:k==='B'?n+1:n*2+1);
 }else{
 const bad=['1',NaN,Infinity,null];
 if(k==='C')bad.push(Number.MAX_VALUE,-Number.MAX_VALUE);
 for(const n of bad)assert.throws(()=>f(n),TypeError);
}
if(env.ARIA_PROJECT_REPORT_PATH)writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
 schema_version:1,verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
 cases:[{id:check,status:'passed',actual:'passed',actions:[check]}]}));
`);
 for(const t of tasks)save(t.id+'.json',JSON.stringify({task:t.id,requirements:[{id:'rule',expected:t.goal,files:t.scope}],
   checks:t.checks.map(v=>({id:v,argv:['node','check.mjs',t.id,v],files:['check.mjs','spec'],
   cases:[{id:v,expected:'passed',requirement:'rule',actions:[v]}]}))}));
 git('add','.');git('-c','user.name=trial','-c','user.email=trial@localhost','commit','-qm','AT-01');
 run('team-attach',{saveProfile:false,expectedRevision:0,team:{schemaVersion:1,teamId:'trial',teamVersion:'1.0.0',libraryVersion:'1.0.0',
   roles:['manager','monitor','developer','qa'],specializations:[]}});
 run('begin',{goal:'AT-01 isolated fixture',tasks,capacity:2,owner:'fixture-owner'});
 save('.aria/runtime.json',JSON.stringify(runtime()));
 issue();issue();
}else{
 assert.ok(lstatSync(dir).isDirectory());
 assert.equal(JSON.parse(readFileSync(join(dir,'.aria/runtime.json'))),runtime());
 if(action==='issue')issue();
 else if(['report','monitor'].includes(action))console.log(JSON.stringify(run(action),null,2));
 else{
   assert.match(k,/^[ABC]$/);const p=packet(k);
   const ids={dispatchId:p.dispatchId,packetDigest:p.packetDigest};
   if(action==='ack')console.log(run('ack',ids,p.worker));
   else if(action==='review'){
     const {execute}=await import('../../skills/verification-before-completion/scripts/workflow.mjs');
     const decision=JSON.parse(readFileSync(0,'utf8').replace(/^\uFEFF/,''));
     const result=await execute(dir,['review',k,'codex'],async(_provider,packet)=>{
       assert.equal(packet.digest,decision.digest);return decision;
     });
     assert.ok(result.ready);
     console.log(run('attest',{...ids,digest:result.digest,reference:'AT-01 independent Codex subagent review '+result.last.file},p.reviewer));
   }
   else if(action==='accept'){
     // No authority over real projects. This fixture accepts only a reviewed trial task.
     const {execute}=await import('../../skills/verification-before-completion/scripts/workflow.mjs');
     const state=await execute(dir,['status',k]);
     assert.ok(state.ready);
     console.log(run('accept',{...ids,digest:state.digest,reviewer:p.reviewer,approval:{
       by:'fixture-owner',reference:'synthetic AT-01 only',decision:'accept'}}));
   }
   else if(action==='result'){
     for(const check of p.checks)execFileSync(process.execPath,['check.mjs',k,check],{cwd:dir});
     console.log(run('result',{...ids,runId:p.runId,taskId:k,attempt:p.attempt,agentId:p.worker,outcome:'review',
       changedPaths:p.scope,evidenceRefs:['check.mjs valid','check.mjs invalid'],next:'independent review'},p.worker));
   }else throw Error('Unsupported action');
 }
}
