import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn,spawnSync,execFileSync} from 'node:child_process';
import {once} from 'node:events';
import fs from 'node:fs';
import {syncBuiltinESMExports} from 'node:module';
import {mkdirSync,mkdtempSync,writeFileSync,readFileSync,rmSync,readdirSync,utimesSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {basename,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash,randomUUID} from 'node:crypto';
import {runCheck} from '../../skills/verification-before-completion/scripts/checks.mjs';
import {writer,list,load} from '../../skills/using-aria/scripts/capture.mjs';
import {execute} from '../../skills/verification-before-completion/scripts/workflow.mjs';

const script=fileURLToPath(new URL('../../skills/using-aria/scripts/context.mjs',import.meta.url));
function fixture(t) {
 const cwd=mkdtempSync(join(tmpdir(),'aria-ctx-'));
 t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 execFileSync('git',['init','-q'],{cwd});
 const cli=(args,input,ok=true,extra={})=>{
  const r=spawnSync(process.execPath,[script,...args],{cwd,input,encoding:'utf8',env:{...process.env,CODEX_THREAD_ID:'test',...extra}});
  assert.equal(r.status===0,ok,r.stderr||r.stdout);
  if(!ok)return r.stderr;
  return JSON.parse(r.stdout);
 };
 return {cwd,cli,dir:join(cwd,'.aria','context')};
}
function program(n,mode='ok'){
 return `const fs=require('fs'),e=process.env;
 const report={schema_version:1,verification_id:e.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:e.ARIA_PROJECT_CANDIDATE_DIGEST,cases:[{id:'a',actual:'1',actions:['run'],status:'passed'}]};
 fs.writeFileSync(e.ARIA_PROJECT_REPORT_PATH,${mode==='bad'?"'{}'":"JSON.stringify(report)"});
 process.stderr.write('x'.repeat(${n}));process.exitCode=${mode==='fail'?3:0};`;
}
function verify(root,n,mode){
 const code=program(n,mode);
 return runCheck(root,{id:'t',argv:[process.execPath,'-e',code],cases:[{id:'a',requirement:'r',actions:['run'],expected:'1'}]},'d'.repeat(64));
}
test('LOG boundary and exact stored bytes',async t=>{
 const {cwd,dir}=fixture(t);
 for(const n of [1048577,1048576]){
  const result=await verify(cwd,n);
  assert.equal(result.error,''); assert.equal(result.cases[0].status,'passed');
  assert.equal(result.log.bytes,n);
  assert.equal(result.log.sha256,createHash('sha256').update('x'.repeat(n)).digest('hex'));
  assert.equal(readFileSync(join(dir,result.log.id+'.log'),'utf8'),'x'.repeat(n));
  assert.ok(result.output.length<5000);
 }
});
test('LOG invalid evidence and command exit remain visible',async t=>{
 const {cwd}=fixture(t);
 assert.ok((await verify(cwd,1048577,'bad')).error);
 // A valid report cannot override a failing process in the acceptance decision.
 const runner=program(1048577,'fail');
 writeFileSync(join(cwd,'runner.cjs'),runner);
 writeFileSync(join(cwd,'contract.json'),JSON.stringify({
  task:'exit',requirements:[{id:'r',expected:'1',files:['runner.cjs']}],
  checks:[{id:'t',argv:[process.execPath,'runner.cjs'],files:['runner.cjs'],
    cases:[{id:'a',requirement:'r',actions:['run'],expected:'1'}]}]
 }));
 await execute(cwd,['plan','contract.json']);
 const decision=await execute(cwd,['check','exit']);
 const evidence=decision.rows[0].checks[0];
 assert.equal(evidence.code,3);
 assert.equal(evidence.actual,'1');
 assert.equal(evidence.error,'');
 assert.equal(evidence.status,'failed');
 assert.equal(decision.status,'blocked');
 assert.equal(decision.ready,false);
});
test('LOG hard limit rejects even with valid report',async t=>{
 const {cwd}=fixture(t);
 const result=await verify(cwd,16*1024*1024+1);
 assert.match(result.error,/16/);assert.deepEqual(result.cases,[]);
  // Exercise count and aggregate byte limits independently. Fix mtimes
  // so cleanup order cannot depend on the filesystem's timestamp resolution.
  for(const [count,size] of [[64,1],[8,16*1024*1024]]){
    const {cwd,dir}=fixture(t),ids=[],chunk=Buffer.alloc(size,120);
    for(let i=0;i<count;i++){
      const sink=writer(cwd);sink.write(chunk);
      const {id}=sink.finish({}); ids.push(id);
      const at=new Date(Date.now()-100000+i*1000);
      utimesSync(join(dir,id+'.json'),at,at);
    }
    assert.equal(readdirSync(dir).length,count*2+1);
    const latest=await verify(cwd,17);
    assert.equal(latest.error,'');
    const kept=[...ids.slice(1),latest.log.id].flatMap(id=>[id+'.json',id+'.log']);
    assert.deepEqual(readdirSync(dir).sort(),[...kept,'.gitignore'].sort());
  }
});
test('LOG overlapping writers keep 64 complete pairs and protect an active capture',t=>{
 const {cwd,dir}=fixture(t);
 const active=writer(cwd);
 active.write(Buffer.from('before'));
 try{
  const pending=Array.from({length:65},()=>writer(cwd));
  const sameTime=new Date(Date.now()-60000);
  const ids=pending.map((sink,i)=>{
   sink.write(Buffer.from(String(i)));
   const {id}=sink.finish({});
   utimesSync(join(dir,id+'.json'),sameTime,sameTime);
   if(i===63)assert.equal(list(cwd).length,64);
   return id;
  });
  assert.equal(list(cwd).length,64);
  assert.deepEqual(list(cwd).map(r=>r.id),ids.slice(1).reverse());
  assert.deepEqual(list(cwd).map(r=>r.id).sort(),ids.slice(1).sort());
  // Recover a lock abandoned by a process that has already exited.
  const exited=spawnSync(process.execPath,['-e','']);
  assert.equal(exited.status,0);
  mkdirSync(join(dir,'.retention'));
  writeFileSync(join(dir,'.retention',exited.pid+'-'+randomUUID()),'');
  const orphan=join(dir,randomUUID()+'.'+exited.pid+'.part');
  writeFileSync(orphan,'interrupted');utimesSync(orphan,1,1);
  active.write(Buffer.from('after'));
  const last=active.finish({});
  assert.equal(load(cwd,last.id).data.toString(),'beforeafter');
  assert.equal(list(cwd).length,64);
  assert.equal(readdirSync(dir).length,129);
 }finally{active.abort()}
});
test('LOG overlapping writers bound 128 MiB at equality and one byte over',t=>{
 const {cwd,dir}=fixture(t);
 const chunk=Buffer.alloc(16*1024*1024,65);
 const pending=Array.from({length:9},()=>writer(cwd));
 const ids=[];
 for(const sink of pending.slice(0,8)){
  sink.write(chunk);
  const {id}=sink.finish({}); ids.push(id);
  const at=new Date(Date.now()-100000+ids.length*1000);
  utimesSync(join(dir,id+'.json'),at,at);
 }
 assert.equal(list(cwd).reduce((n,r)=>n+r.bytes,0),128*1024*1024);
 pending[8].write(Buffer.from('x'));
 const latest=pending[8].finish({});
 assert.deepEqual(list(cwd).map(r=>r.id).sort(),[...ids.slice(1),latest.id].sort());
 assert.equal(list(cwd).reduce((n,r)=>n+r.bytes,0),112*1024*1024+1);
 assert.equal(readdirSync(dir).length,17);
});
test('LOG ignore file is complete when first visible',t=>{
 const {cwd,dir}=fixture(t),write=fs.writeFileSync;
 let observed=false;
 fs.writeFileSync=function(file,data,...args){
  if(data==='*\n'){
   observed=true;
   assert.notEqual(basename(file),'.gitignore','published a partially written ignore file');
  }
  return write(file,data,...args);
 };
 syncBuiltinESMExports();
 try{writer(cwd).abort()}finally{fs.writeFileSync=write;syncBuiltinESMExports()}
 assert.ok(observed);
 assert.deepEqual(readdirSync(dir),['.gitignore']);
 assert.equal(readFileSync(join(dir,'.gitignore'),'utf8'),'*\n');
 writeFileSync(join(dir,'.gitignore'),'user rules');
 assert.throws(()=>writer(cwd),/Unsafe context ignore/);
 assert.equal(readFileSync(join(dir,'.gitignore'),'utf8'),'user rules');
});
test('LOG five processes finish 100 concurrent captures and independently exceed 128 MiB',{timeout:60000},async t=>{
 for(const large of [false,true]){
 const {cwd,dir}=fixture(t);
 const url=new URL('../../skills/using-aria/scripts/capture.mjs',import.meta.url);
 const code=`
  import {writer} from ${JSON.stringify(url.href)};
  const large=${large};
  const sinks=Array.from({length:large?2:20},()=>writer(process.cwd()));
  const body=large?Buffer.alloc(16*1024*1024-5,65):Buffer.from('pid-'+process.pid);
  for(const s of sinks)s.write(body);
  process.stdin.once('data',()=>{
   for(const s of sinks){s.write(Buffer.from('-done')); s.finish({});}
   process.stdin.destroy();
  });
  console.log('ready');`;
 const workers=Array.from({length:5},()=>{
  const child=spawn(process.execPath,['--input-type=module','-e',code],{cwd,windowsHide:true});
  let errors='';
  child.stderr.on('data',c=>errors+=c);
  const exit=once(child,'close').then(([status])=>({status,errors}));
  const ready=Promise.race([once(child.stdout,'data').then(([s])=>s.toString().trim()),exit]);
  return {child,exit,ready};
 });
 try{
  for(const w of workers)assert.equal(await w.ready,'ready');
  for(const w of workers)w.child.stdin.end('go');
  for(const w of workers)assert.deepEqual(await w.exit,{status:0,errors:''});
  const kept=list(cwd);
  assert.equal(kept.length,large?8:64);
  if(large)assert.equal(kept.reduce((n,r)=>n+r.bytes,0),128*1024*1024);
  for(const r of kept){
   const data=load(cwd,r.id).data;
   if(large){
    assert.equal(data.length,16*1024*1024);
    assert.equal(data.subarray(-5).toString(),'-done');
   }else assert.match(data.toString(),/^pid-\d+-done$/);
  }
  assert.deepEqual(readdirSync(dir).sort(),['.gitignore',...kept.flatMap(r=>[r.id+'.json',r.id+'.log'])].sort());
 }finally{
  for(const w of workers)if(w.child.exitCode===null)w.child.kill();
  await Promise.all(workers.map(w=>w.exit));
 }
 }
});
test('LOG a successful check survives eviction on lock release by another process',async t=>{
 const {cwd,dir}=fixture(t),rename=fs.renameSync;
 const url=new URL('../../skills/using-aria/scripts/capture.mjs',import.meta.url);
 let evicted=false;
 // Force the precise interleaving between publication and the caller resuming.
 fs.renameSync=function(from,to){
  rename(from,to);
  if(basename(from)!=='.retention'||evicted||!readdirSync(dir).some(f=>f.endsWith('.json')))return;
  evicted=true;
  execFileSync(process.execPath,['--input-type=module','-e',`
   import {writer} from ${JSON.stringify(url.href)};
   const chunk=Buffer.alloc(16*1024*1024,65);
   for(let i=0;i<8;i++){
    const w=writer(process.cwd());w.write(chunk);w.finish({});
   }`],{cwd});
 };
 syncBuiltinESMExports();
 let result;
 try{result=await verify(cwd,1048577)}
 finally{fs.renameSync=rename;syncBuiltinESMExports()}
 assert.ok(evicted);
 assert.equal(result.error,'');
 assert.equal(result.cases[0].status,'passed');
 assert.equal(result.log.sha256,createHash('sha256').update('x'.repeat(1048577)).digest('hex'));
 assert.equal(list(cwd).some(r=>r.id===result.log.id),false);
 assert.equal(list(cwd).reduce((n,r)=>n+r.bytes,0),128*1024*1024);
});
test('INDEX search after restart, error summary, integrity and budget',t=>{
 const {cwd,cli,dir}=fixture(t);
 const text='ok line\n'.repeat(5000)+'FAIL F19 корзина\n'+'ok\n'.repeat(5000);
 writeFileSync(join(cwd,'sample.log'),text);
 const r=cli(['index','sample.log']);
 assert.match(JSON.stringify(r),/F19/);
 assert.equal(r.bytes,Buffer.byteLength(text));
 const reply=cli(['search',r.id,'корзина']);
 assert.match(JSON.stringify(reply),/F19/);
 assert.ok(Buffer.byteLength(JSON.stringify(cli(['search',r.id,'ok'],undefined,true,{ARIA_CONTEXT_BUDGET:'1024'})))<=1024);
 assert.equal(cli(['stats']).sources,1);
 const altered=text.replace('FAIL F19','FAIL X19');
 assert.notEqual(altered,text);
 assert.equal(Buffer.byteLength(altered),r.bytes);
 writeFileSync(join(dir,r.id+'.log'),altered);
 assert.match(cli(['search',r.id,'X19'],undefined,false),/integrity/i);
 writeFileSync(join(dir,r.id+'.log'),'fake');
 assert.match(cli(['search',r.id,'fake'],undefined,false),/integrity/i);
});
test('INDEX file changes and another root cannot silently reuse data',t=>{
 const {cwd,cli}=fixture(t);
 writeFileSync(join(cwd,'a.txt'),'green');
 const {id}=cli(['index','a.txt']);
 assert.equal(cli(['resume',id]).stale,false);
 writeFileSync(join(cwd,'a.txt'),'red');
 assert.equal(cli(['resume',id]).stale,true);
 fixture(t).cli(['resume',id],undefined,false);
 cli(['index','../file'],undefined,false);
 cli(['resume','../x'],undefined,false);
});
test('INDEX batch exit, purge, expiry and empty output',t=>{
 const {cli,dir}=fixture(t);
 const rows=cli(['batch'],JSON.stringify([[process.execPath,'-e',''],[process.execPath,'-e','console.log("done")']])).results;
 assert.equal(rows[0].bytes,0); assert.match(JSON.stringify(rows[1]),/done/);
 assert.match(cli(['search',rows[1].id,'done']).hits[0].text,/done/);
 const single=cli(['run','--',process.execPath,'-e','console.log("RUN_42")']);
 assert.notEqual(single.id,rows[1].id);
 assert.match(cli(['search',single.id,'RUN_42']).hits[0].text,/RUN_42/);
 cli(['purge',single.id]);
 cli(['run','--',process.execPath,'-e','process.exit(5)'],undefined,false);
 cli(['purge',rows[0].id]);cli(['resume',rows[0].id],undefined,false);
 for(const f of readdirSync(dir).filter(x=>x.startsWith(rows[1].id)))utimesSync(join(dir,f),1,1);
 cli(['run','--',process.execPath,'-e','console.log(5)']);
 cli(['resume',rows[1].id],undefined,false);
 const interrupted='43c0e0ab-e527-42e5-b637-cecdc9b554fc.log';
 writeFileSync(join(dir,interrupted),'orphan');
 writeFileSync(join(dir,'unrelated.log'),'keep');
 cli(['purge','all']);assert.equal(cli(['stats']).sources,0);
 assert.ok(!readdirSync(dir).includes(interrupted));
 assert.equal(readFileSync(join(dir,'unrelated.log'),'utf8'),'keep');
});
test('INDEX long lines, exact slice and masked summary',t=>{
 const {cwd,cli}=fixture(t);
 writeFileSync(join(cwd,'out.txt'),'a'.repeat(8000)+' MIDDLE-123 '+ 'b'.repeat(8000)+'\nERROR token=unshareable');
 const r=cli(['index','out.txt']);
 assert.doesNotMatch(JSON.stringify(r),/unshareable/);
 assert.match(JSON.stringify(cli(['search',r.id,'MIDDLE-123'])),/MIDDLE-123/);
 assert.match(JSON.stringify(cli(['read',r.id,'7999','30'])),/MIDDLE-123/);
});
test('INDEX FTS finds separated terms, punctuation stays literal',t=>{
 const {cwd,cli}=fixture(t);
 writeFileSync(join(cwd,'doc.txt'),'catalog 31 released in Moscow [tax]*');
 const {id}=cli(['index','doc.txt']);
 assert.equal(cli(['search',id,'[tax]*']).literalMatches,1);
 const result=cli(['search',id,'Moscow catalog']);
 if(+process.versions.node.split('.')[0]>=24){
  assert.equal(result.backend,'fts5');assert.match(result.hits[0].text,/catalog/);
 }
});
test('INDEX resume after compact references this thread only',t=>{
 const {cwd,cli}=fixture(t);
 writeFileSync(join(cwd,'log'),'private payload');
 const row=cli(['index','log']);
 const hook=join(script,'..','codex-memory.mjs');
 const start=session_id=>execFileSync(process.execPath,[hook],{cwd,input:JSON.stringify({cwd,hook_event_name:'SessionStart',source:'compact',session_id}),encoding:'utf8'});
 assert.ok(start('test').includes(row.id));assert.doesNotMatch(start('test'),/private payload/);
 assert.equal(start('different'),'');
});
test('INDEX explicit delegation is scoped to project and carries hash only',t=>{
 const {cwd,cli}=fixture(t);
 writeFileSync(join(cwd,'log'),'private payload');
 const row=cli(['index','log']);
 const hook=join(script,'..','codex-memory.mjs');
 const send=projectId=>execFileSync(process.execPath,[hook,'--delegate','test',cwd],{cwd,input:JSON.stringify({cwd,hook_event_name:'PreToolUse',tool_name:'mcp__codex_app__create_thread',tool_input:{target:{type:'project',environment:{type:'local'},projectId},prompt:'Investigate aria-log='+row.id}}),encoding:'utf8'});
 assert.ok(send('test').includes(row.sha256));assert.doesNotMatch(send('test'),/private payload/);
 assert.equal(send('other'),'');
});
test('INDEX token comparison covers cached tokens once and rejects partial usage',async()=>{
 const {compare}=await import('../../skills/using-aria/scripts/guide.mjs');
 const turns=n=>[{type:'turn.started'},{type:'turn.completed',usage:{input_tokens:n,output_tokens:11,cached_input_tokens:n-25}}];
 const r=compare({baseline:turns(150),candidate:turns(100)});
 assert.equal(r.inputSaved,50);assert.equal(r.totalSaved,50);assert.equal(r.candidate.cached,75);
 assert.throws(()=>compare({baseline:turns(150),candidate:[{type:'turn.started'}]}));
});
test('INDEX refuse sensitive file names, invalid budgets and malformed batch before running',t=>{
 const {cwd,cli}=fixture(t);
 writeFileSync(join(cwd,'.env'),'token=do-not-read');
 writeFileSync(join(cwd,'build.txt'),'prefix\nknown-31 error\nsuffix');
 const single=cli(['lookup','build.txt','known-31']);
 assert.equal(single.literalMatches,1);assert.match(single.hits[0].text,/known-31 error/);
 assert.doesNotMatch(single.hits[0].text,/prefix|suffix/);
 assert.match(cli(['index','.env'],undefined,false),/Sensitive/);
 cli(['stats'],undefined,false,{ARIA_CONTEXT_BUDGET:'0'});
 cli(['batch'],JSON.stringify([[process.execPath,'-v'],[]]),false);
 assert.equal(cli(['stats']).sources,0);
});
test('INDEX failed process preserve failure signal',t=>{
 const {cwd}=fixture(t);
 const r=spawnSync(process.execPath,[script,'run','--',process.execPath,'-e','console.error("FAIL stage9"); process.exitCode=9'],{cwd,encoding:'utf8'});
 assert.equal(r.status,9);assert.equal(JSON.parse(r.stdout).code,9);
 assert.match(JSON.parse(r.stdout).errors[0],/stage9/);
});
