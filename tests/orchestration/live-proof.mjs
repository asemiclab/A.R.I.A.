import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

import {sessionRows} from '../memory/delegation-evidence.mjs';
const root=fileURLToPath(new URL('../..',import.meta.url));
const json=path=>JSON.parse(readFileSync(path,'utf8'));
const sha=data=>createHash('sha256').update(data).digest('hex');
export function runtime(){
 const paths=readFileSync(join(root,'scripts/local-package-files.txt'),'utf8').trim().split(/\r?\n/)
   .filter(p=>p.endsWith('.mjs'));
 return sha(JSON.stringify(paths.map(p=>[p,sha(readFileSync(join(root,p)))])));
}
// Local evidence, not authentication. Thread participation is also checked by the operator.
export function liveProof(){
 const env=process.env,tag=env.ARIA_TRIAL,watch=env.ARIA_WATCH;
 assert.match(tag,/^trial(?:-\d+)?$/);assert.match(watch,/^watch-[a-zA-Z0-9]+$/);
 const trial=join(root,'.aria',tag),dest=join(root,'.aria',watch);
 const fingerprint=runtime();
 assert.equal(json(join(trial,'.aria/runtime.json')),fingerprint);
 const view=JSON.parse(execFileSync(process.execPath,['tests/orchestration/trial.mjs','report'],{cwd:root}));
 assert.equal(view.mode,'complete');assert.equal(view.progress.accepted,3);
 const dir=join(trial,'.aria/orchestration');
 const events=readdirSync(dir).filter(p=>p.endsWith('.json')).sort().map(p=>json(join(dir,p)).event);
 const {manager,run}=events.at(-1).state;
 const ids=new Set([manager.threadId]);
 const checks=[];
 const log=sessionRows(env.CODEX_HOME,env.ARIA_TRIAL_REVIEW_LOG);
 const meta=log[0].payload;
 assert.equal(meta.source.subagent.thread_spawn.parent_thread_id,manager.threadId);
 assert.notEqual(meta.id,manager.threadId);
 assert.deepEqual(run.attempts.map(a=>a.packet.taskId),['A','B','C']);
 assert.deepEqual(run.attempts[2].packet.dependsOn,['A','B']);
 for(const a of run.attempts){
   const q=a.attestation;
   assert.equal(a.phase,'accepted');assert.equal(q.digest,a.digest);
   assert.equal(q.provider,'codex');assert.notEqual(q.actor.threadId,a.actor.threadId);
   ids.add(a.actor.threadId);ids.add(q.actor.threadId);
   const worker=a.actor.threadId,folder=dirname(env.ARIA_TRIAL_REVIEW_LOG);
   assert.match(worker,/^[a-f0-9-]{36}$/);
   const files=readdirSync(folder).filter(n=>n.endsWith('-'+worker+'.jsonl'));
   assert.equal(files.length,1,'Missing or ambiguous Desktop worker session');
   const records=sessionRows(env.CODEX_HOME,join(folder,files[0]));
   assert.equal(records[0].payload.id,worker);
   assert.equal(records[0].payload.source.subagent.thread_spawn.parent_thread_id,manager.threadId);
   for(const [op,phase] of [['ack','running'],['result','review']]){
     const commits=events.filter(e=>e.kind==='commit'&&e.operation===op&&e.actor.threadId===worker&&
       e.state.run.attempts.some(v=>v.packet.dispatchId===a.packet.dispatchId&&v.actor?.threadId===worker&&v.phase===phase));
     assert.equal(commits.length,1);
     const at=Date.parse(commits[0].at);
     const actions=records.filter(e=>e.type==='event_msg'&&e.payload.type==='item_completed'&&
       e.payload.thread_id===worker&&e.payload.item?.type==='CommandExecution'&&
       e.payload.item.exit_code===0&&e.payload.item.status==='completed'&&
       e.payload.started_at_ms<=at&&at<=e.payload.completed_at_ms&&
       e.payload.item.command.at(-1).includes("ARIA_TRIAL='"+tag+"'")&&
       e.payload.item.command.at(-1).trim().endsWith('node tests/orchestration/trial.mjs '+op+' '+a.packet.taskId)&&
       ["operation: '"+op+"'","status: 'ok'","phase: '"+phase+"'"].every(t=>e.payload.item.aggregated_output.includes(t)));
     assert.equal(actions.length,1,'Missing worker command '+op+' '+a.packet.taskId);
     checks.push(sha(JSON.stringify(actions[0])));
   }
   const proof=json(join(trial,'.aria/acceptance',a.packet.taskId,q.review)).event;
   assert.equal(proof.digest,a.digest);assert.equal(proof.type,'reviewed');
   assert.ok(proof.report.assessments.every(r=>r.implementation&&r.adequate));
   assert.equal(q.actor.threadId,meta.id);
   assert.notEqual(a.actor.threadId,manager.threadId);
   const attested=events.find(e=>e.kind==='commit'&&e.operation==='attest'&&
     e.actor.threadId===meta.id&&e.state.run.attempts.some(v=>v.attestation?.digest===a.digest));
   assert.ok(attested);
   const calls=log.filter(e=>e.type==='event_msg'&&e.payload.type==='item_completed'&&
     e.payload.thread_id===meta.id&&e.payload.item?.type==='CommandExecution'&&
     e.payload.item.exit_code===0&&e.payload.item.status==='completed'&&
     e.payload.started_at_ms<=Date.parse(proof.at)&&Date.parse(attested.at)<=e.payload.completed_at_ms&&
     e.payload.item.command.at(-1).includes(tag)&&
     e.payload.item.command.at(-1).includes(JSON.stringify(proof.report))&&
     e.payload.item.command.at(-1).includes('trial.mjs review '+a.packet.taskId)&&
     e.payload.item.aggregated_output.includes('attested: true'));
   assert.equal(calls.length,1,'Missing direct review command in the independent Desktop session');
   checks.push(sha(JSON.stringify(calls[0])));
   checks.push(sha(JSON.stringify([a.packet.dispatchId,a.actor,q,proof])));
 }
 assert.equal(ids.size,5);
 for(const id of ids)assert.match(id,/^[a-f0-9-]{36}$/);
 const evidence=observerEvidence(dest,fingerprint,sessionRows(env.CODEX_HOME,env.ARIA_WATCH_LOG));
 return ['runtime-'+fingerprint,'independent-threads-'+ids.size,'accepted-ABC-'+sha(JSON.stringify(checks)),...evidence];
}

// The Desktop execution record is independent of the writable project receipts.
export function observerStamp(dest,proof,receipts){
 const script=sha(readFileSync(join(root,'tests/orchestration/watch.mjs')));
 return 'AT10 '+JSON.stringify({dest,script,runtime:proof.runtime,watch:'orchestrator.mjs watch',
   digest:sha(JSON.stringify([proof,receipts]))});
}
// Separate Windows processes can quantize the same delivery one millisecond
// apart. This allowance applies only to the per-message clock comparison.
// Strict order, duration, runtime and the independent execution stamp remain mandatory.
function verifyReceiptTimes(receipts){
 assert.equal(receipts.length,5);
 for(const [i,{received,data}] of receipts.entries()){
   assert.equal(data.tick,i+1);assert.equal(data.intervalMinutes,1);
   const sent=Date.parse(data.at),read=Date.parse(received);
   assert.ok(Number.isFinite(sent)&&Number.isFinite(read)&&read>=sent-1,'Observer clock discrepancy exceeds 1 ms');
   if(i){
     assert.ok(sent-Date.parse(receipts[i-1].data.at)>=59000);
     assert.ok(read>Date.parse(receipts[i-1].received),'Receipts out of order');
   }
 }
}
export function verifyObserver(dest,proof,receipts,fingerprint,log){
 assert.equal(proof.runtime,fingerprint);
 for(const key of ['before','after'])assert.match(proof[key],/^[a-f0-9]{64}$/);
 assert.equal(proof.before,proof.after);
 assert.deepEqual(receipts.map(r=>r.data),proof.rows);
 assert.deepEqual(proof.rows.map(r=>r.fresh.map(a=>a.severity)),[[],[],['request-status'],['critical'],[]]);
 assert.equal(proof.rows[3].fresh[0].notify,'owner');
 assert.equal(proof.rows[4].alerts[0].severity,'critical');
 const first=Date.parse(receipts[0].data.at),last=Date.parse(receipts[4].received);
 assert.ok(last-Date.parse(receipts[0].received)>=239000);
 verifyReceiptTimes(receipts);
 const stamp=observerStamp(dest,proof,receipts);
 const matches=log.filter(({type,payload:p})=>type==='event_msg'&&p.type==='item_completed'&&
   p.thread_id===log[0].payload.id&&p.item?.type==='CommandExecution'&&
   p.item.status==='completed'&&p.item.exit_code===0&&
   Number.isSafeInteger(p.started_at_ms)&&p.started_at_ms<=first&&
   Number.isSafeInteger(p.completed_at_ms)&&last<=p.completed_at_ms&&
   p.item.command.at(-1).trim()==='node tests/orchestration/watch.mjs'&&
   p.item.aggregated_output?.trim().split(/\r?\n/).at(-1)===stamp);
 assert.equal(matches.length,1,'Missing or ambiguous Desktop observer execution');
 return sha(JSON.stringify(matches[0]));
}
export function observerEvidence(dest,fingerprint,log){
 const proof=json(join(dest,'proof.json'));
 const receipts=[1,2,3,4,5].map(i=>json(join(dest,'receipt-'+i+'.json')));
 const verify=(p=proof,r=receipts,l=log)=>verifyObserver(dest,p,r,fingerprint,l);
 const execution=verify();
 for(const value of [undefined,'bad','0'.repeat(64)]){
   assert.throws(()=>verify({...proof,before:value,after:value}));
 }
 assert.throws(()=>verify(proof,receipts,[]),/Missing or ambiguous/);
 assert.throws(()=>verify({...proof,runtime:'0'.repeat(64)}));
 const edited=structuredClone(receipts);
 edited[1].received=edited[2].received;
 assert.throws(()=>verify(proof,edited),/Receipts out of order/);
 const at=Date.parse(edited[1].data.at);
 edited[1].received=new Date(at-2).toISOString();
 assert.throws(()=>verify(proof,edited),/exceeds 1 ms/);
 edited[1].received=new Date(at-1).toISOString();
 verifyReceiptTimes(edited);
 // A plausible but edited receipt must still fail the external stamp check.
 if(edited[1].received===receipts[1].received)edited[1].received=new Date(at).toISOString();
 assert.throws(()=>verify(proof,edited),/Missing or ambiguous/);
 assert.throws(()=>verify(proof,receipts.slice(0,4)),assert.AssertionError);
 return ['observer-five-receipts-'+sha(JSON.stringify(receipts)),'observer-execution-'+execution];
}
