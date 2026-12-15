// AT-15. Opt-in synthetic CLI comparison. No tools, project data, or model-generated code.
import {spawn} from 'node:child_process';
import {mkdirSync, mkdtempSync, writeFileSync} from 'node:fs';
import {join, resolve} from 'node:path';
import assert from 'node:assert/strict';
const dest=resolve('.aria', 'at15-'+Date.now());
const input={A:[72,-18,14],B:[13,21,-4],C:[97,-53,18],D:[30,31,9],E:[18,15,-9],F:[83,-46,-6]};
const ids=Object.keys(input);
const model='gpt-6.2-sol';
if(!process.env.ARIA_CODEX_BIN||process.argv[2]!=='--run') throw Error('Explicit --run and ARIA_CODEX_BIN required');
mkdirSync(dest,{recursive:true});
const env=Object.fromEntries(['PATH','SystemRoot','USERPROFILE','HOME','APPDATA','LOCALAPPDATA','TEMP','TMP','TMPDIR','LANG','XDG_CONFIG_HOME','CODEX_HOME'].filter(k=>process.env[k]).map(k=>[k,process.env[k]]));
const args=['exec','--ephemeral','--ignore-user-config','--skip-git-repo-check','--sandbox','read-only','--json','-m',model,'--enable','skip_host_skill_discovery',
 ...['approval_policy="never"','model_reasoning_effort="low"','suppress_unstable_features_warning=true','project_doc_max_bytes=0','skills.include_instructions=false','skills.bundled.enabled=false','web_search="disabled"'].flatMap(c=>['-c',c]),
 ...['plugins','hooks','apps','memories','shell_tool','unified_exec','multi_agent','multi_agent_v2','computer_use','in_app_browser','image_generation','view_image'].flatMap(f=>['--disable',f]),'-'];
async function agent(role,request,calls){
 const started=Date.now(),cwd=mkdtempSync(join(dest,role+'-'));
 const child=spawn(process.env.ARIA_CODEX_BIN,args,{env,cwd,timeout:100000,windowsHide:true});
 let output='';
 child.stdout.setEncoding('utf8').on('data',s=>output+=s);
 child.stderr.resume();
 child.stdin.on('error',()=>{}).end('Synthetic exercise. Return only raw JSON. No tools. '+request);
 const code=await new Promise((ok,fail)=>{child.on('error',fail);child.on('close',ok)});
 const events=output.trim().split(/\r?\n/).filter(Boolean).map(s=>JSON.parse(s));
 const usage=events.find(e=>e.type==='turn.completed')?.usage;
 const thread=events.find(e=>e.type==='thread.started')?.thread_id;
 const answers=events.filter(e=>e.type==='item.completed'&&e.item?.type==='agent_message');
 const raw=answers.at(-1)?.item.text;
 calls.push({thread,role,code,usage,ms:Date.now()-started,raw});
 if(code||!thread||!raw)throw Error('CLI error '+JSON.stringify(events.filter(e=>e.type==='error').slice(-1)).slice(0,200));
 assert(!events.some(e=>e.type==='item.completed'&&e.item.type!=='agent_message'&&e.item.type!=='reasoning'));
 return JSON.parse(raw);
}
const runs=[];
for(const order of [[1,2,3],[2,3,1],[3,1,2]])for(const n of order){
 const started=Date.now(),calls=[],row={n,calls,retries:0,correct:0};
 try{
  const split=n===1?[ids]:await agent('manager','Partition '+JSON.stringify(ids)+' evenly between '+n+' workers, preserving order. Return a JSON array of '+n+' arrays of IDs.',calls);
  assert.equal(split.length,n);assert.deepEqual(split.flat(),ids);
  const responses=await Promise.allSettled(split.map(async(group,i)=>{
   assert.equal(group.length,6/n);
   const answer=await agent('worker'+i,'For each stock ID sum its signed movements. Return one JSON object mapping each ID to [sum, sum less than 32 as a JSON boolean]. Data '+JSON.stringify(Object.fromEntries(group.map(id=>[id,input[id]]))),calls);
   assert.deepEqual(Object.keys(answer).sort(),group);
   for(const id of group){
    const sum=input[id].reduce((a,b)=>a+b);
    if(JSON.stringify(answer[id])===JSON.stringify([sum,sum<32]))row.correct++;
   }
  }));
  for(const result of responses)if(result.status==='rejected')throw result.reason;
 }catch(e){row.error=e.message.slice(0,240)}
 row.ms=Date.now()-started;
 row.complete=calls.length===(n===1?1:n+1)&&calls.every(c=>Number.isInteger(c.usage?.input_tokens)&&Number.isInteger(c.usage?.output_tokens));
 for(const k of ['input_tokens','output_tokens','cached_input_tokens'])row[k]=calls.reduce((s,c)=>s+(c.usage?.[k]||0),0);
 runs.push(row);
 const summary=[1,2,3].map(mode=>{
  const list=runs.filter(r=>r.n===mode);
  return {mode,count:list.length,passed:list.filter(r=>r.correct===6&&!r.error).length,complete:list.filter(r=>r.complete).length,...Object.fromEntries(['ms','input_tokens','output_tokens','cached_input_tokens'].map(k=>[k,list.map(r=>r[k]).sort((a,b)=>a-b)[1]]))};
 });
 writeFileSync(join(dest,'results.json'),JSON.stringify({input,model,runs,summary},null,2));
 console.log(dest,n,row.ms,row.correct,row.error??'');
 if(!row.complete)process.exit(2);
 if(runs.length===9)console.log(summary);
}
