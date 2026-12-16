// Real four-minute AT-10 run. The receiver is outside the monitored repository.
import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {createHash} from 'node:crypto';
import {writeFileSync,mkdtempSync,readFileSync,readdirSync,statSync} from 'node:fs';
import {resolve,join} from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {runtime,observerStamp} from './live-proof.mjs';
const initial=runtime();
const dest=mkdtempSync(resolve('.aria','watch-')),cwd=join(dest,'project');
const cli=resolve('skills/orchestrating-agents/scripts/orchestrator.mjs');
const git=(...args)=>execFileSync('git',args,{cwd});
execFileSync('git',['init','-q',cwd]);
writeFileSync(join(cwd,'spec'),'AT10');
git('add','spec');git('-c','user.name=trial','-c','user.email=test@localhost','commit','-qm','AT10');
const snapshot=()=>createHash('sha256').update(JSON.stringify(readdirSync(cwd,{recursive:true}).sort()
 .filter(p=>!p.startsWith('.git')&&statSync(join(cwd,p)).isFile()).map(p=>[p,readFileSync(join(cwd,p),'hex')]))).digest('hex');
const env={...process.env,ARIA_AGENT_ID:'manager',CODEX_THREAD_ID:'lab-manager'};
const run=(op,data)=>JSON.parse(execFileSync(process.execPath,[cli,op],{cwd,env,input:JSON.stringify({projectId:'demo',...data})}));
run('team-attach',{saveProfile:false,team:{schemaVersion:1,teamId:'example',teamVersion:'1.0.0',libraryVersion:'1.0.0',roles:['manager','monitor','developer','qa'],specializations:[]},expectedRevision:0});
run('begin',{goal:'AT-10',intervalMinutes:1,tasks:[{id:'a',goal:'task a',after:[]}]});
const before=snapshot(),rows=[],receipts=[];
const child=spawn(process.execPath,[cli,'watch'],{cwd,windowsHide:true,env:{...env,ARIA_AGENT_ID:'monitor',CODEX_THREAD_ID:'lab-monitor'}});
const done=once(child,'close');
child.stdin.end(JSON.stringify({projectId:'demo',ticks:5}));
console.log(dest);
for await(const line of createInterface({input:child.stdout})){
 const data=JSON.parse(line);
 const receipt={received:new Date().toISOString(),data};
 writeFileSync(join(dest,'receipt-'+data.tick+'.json'),JSON.stringify(receipt),{flag:'wx'});
 console.log(data.tick,data.at,data.fresh.map(a=>a.severity));
 rows.push(data);receipts.push(receipt);
}
assert.equal((await done)[0],0);
const after=snapshot();
assert.equal(before,after);
assert.deepEqual(rows.map(x=>x.fresh.map(a=>a.severity)),[[],[],['request-status'],['critical'],[]]);
assert.equal(rows[3].fresh[0].notify,'owner');
assert.equal(rows[4].alerts[0].severity,'critical');
assert.equal(runtime(),initial);
const proof={runtime:initial,before,after,rows,head:git('rev-parse','HEAD').toString().trim()};
writeFileSync(join(dest,'proof.json'),JSON.stringify(proof),{flag:'wx'});
console.log(observerStamp(dest,proof,receipts));