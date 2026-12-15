// Offline process benchmark. No model calls, no estimates of model performance or cost.
import {spawn,execFileSync} from 'node:child_process';
import {writeFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {once} from 'node:events';
import assert from 'node:assert/strict';
const cli=fileURLToPath(new URL('../../skills/orchestrating-agents/scripts/orchestrator.mjs',import.meta.url));
const tasks=['A','B','C'].map((id,i)=>({id,goal:'compute '+id,after:[],role:'developer',worker:'worker-'+id,
 reviewerRole:'qa',reviewer:'test',scope:[id+'.txt'],inputs:['spec'],checks:['ok','failure'],maxAttempts:1,
 schema:'spec',example:'spec',authorized:true}));
const team={schemaVersion:1,teamId:'sample',teamVersion:'1.0.0',libraryVersion:'1.0.0',
 roles:['manager','monitor','developer','qa'],specializations:[]};
async function trial(capacity){
 const cwd=mkdtempSync(join(tmpdir(),'aria-320-timing-'));
 const call=(op,input={},worker)=>JSON.parse(execFileSync(process.execPath,[cli,op,'--json'],
  {cwd,encoding:'utf8',env:worker?{...process.env,ARIA_AGENT_ID:worker}:process.env,
   input:JSON.stringify({projectId:'timing',...input})}));
 try{
   const git=(...args)=>execFileSync('git',args,{cwd});
   git('init','-q');writeFileSync(join(cwd,'spec'),'Sum integers from 1 to 1000');
   git('add','spec');git('-c','user.name=local','-c','user.email=local@localhost','commit','-qm','spec');
   const start=performance.now();
   call('team-attach',{saveProfile:false,team,expectedRevision:0});call('begin',{goal:'sum',tasks,capacity});
   for(let i=0;i<tasks.length;i+=capacity){
     const batch=tasks.slice(i,i+capacity).map(()=>{
       const p=call('next').packet,ref={dispatchId:p.dispatchId,packetDigest:p.packetDigest};
       call('ack',ref,p.worker);return {p,ref};
     });
     const jobs=batch.map(({p})=>once(spawn(process.execPath,['-e',
       "let n=0;for(let i=1;i<=1000;i++)n+=i;require('node:fs').writeFileSync(process.argv[1],String(n))",p.scope[0]],
        {cwd,windowsHide:true}),'exit'));
     for(const [code] of await Promise.all(jobs))assert.equal(code,0);
     for(const {p,ref} of batch){
       assert.equal(readFileSync(join(cwd,p.scope[0]),'utf8'),'500500');
       call('result',{...ref,runId:p.runId,taskId:p.taskId,attempt:p.attempt,agentId:p.worker,outcome:'review',
         changedPaths:p.scope,evidenceRefs:['sum=500500'],next:'review'},p.worker);
     }
   }
   const r=call('report');assert.equal(r.tasks.filter(t=>t.phase==='review').length,3);
   return {capacity,ms:Math.round(performance.now()-start),correct:3,retries:r.metrics.retries,errors:r.metrics.errors,tokens:null};
 }finally{rmSync(cwd,{recursive:true,force:true,maxRetries:3});}
}
const samples=[];
for(const order of [[1,2,3],[2,3,1],[3,1,2]])for(const n of order)samples.push(await trial(n));
const medianMs=[1,2,3].map(n=>samples.filter(s=>s.capacity===n).map(s=>s.ms).sort((a,b)=>a-b)[1]);
console.log(JSON.stringify({kind:'offline CLI to review only',node:process.version,samples,medianMs},null,2));
