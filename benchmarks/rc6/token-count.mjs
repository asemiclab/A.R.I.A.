import {getEncoding} from 'js-tiktoken';
const enc=getEncoding('o200k_base');
// Separate scripted session. The CLI has no queries, line numbers or expected answers.
import {fixture,measure,rollup} from './output-volume.mjs';
import {spawnSync,execFileSync} from 'node:child_process';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,readFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {resolve,join} from 'node:path';
import {createHash} from 'node:crypto';
const [, ,plugin,out]=process.argv;
const ctx=resolve(plugin,'skills/using-aria/scripts/context.mjs');
const sha=x=>createHash('sha256').update(x).digest('hex');
const sizes=[1024,4096,12288,32768,65536,131072,262144,1048576];
const env={...process.env};
delete env.ARIA_CONTEXT_BUDGET;
const samples=[];
for(let trial=1;trial<=1;trial++){
 const cwd=mkdtempSync(join(tmpdir(),'aria-summary-'));
 try{
  execFileSync('git',['init','-q'],{cwd,windowsHide:true});
  function capture(raw,code){
   writeFileSync(join(cwd,'job.txt'),raw);
   const child=spawnSync(process.execPath,[ctx,'run','--',process.execPath,'-e',
    "process.stdout.write(require('node:fs').readFileSync('job.txt'));process.exitCode="+code],
    {cwd,env,encoding:'utf8',timeout:30000,windowsHide:true});
   assert.equal(child.status,code);
   assert.equal(child.stderr,'');
   const report=JSON.parse(child.stdout);
   assert.equal(report.sha256,sha(raw));
   assert.equal(report.code,code);
   assert.equal(report.bytes,Buffer.byteLength(raw));
   return {report,text:child.stdout};
  }
  for(const [kind,prefix] of Object.entries({build:'',audit:'',api:'Exception ',tests:'FAIL ',history:'fatal: '})){
   for(const size of sizes){
    const data=fixture(kind,size);
    let raw=data.raw;
    const expected=data.records.map(({line})=>{
     raw=raw.replace(line,prefix+line);
     return prefix+line;
    });
    const {report,text}=capture(raw,1);
    assert.deepEqual(report.errors,expected);
    assert.equal(report.errorLines,3);
    samples.push({...measure(kind+'-'+size,raw,[text]),kind,trial,inputHash:sha(raw),retained:report.errors.length,fullTokens:enc.encode(raw,[],[]).length,summaryTokens:enc.encode(text,[],[]).length});
   }
  }
  // Boundary cases kept outside the 40 commands with three explicit failures.
  const dense=capture(Array.from({length:8},(_,i)=>'ERROR file '+i+'\n').join(''),1);
  assert.equal(dense.report.errorLines,8);
  assert.equal(dense.report.errors.length,5);
  const silent=capture(fixture('tests',65536).raw,1);
  assert.equal(silent.report.errorLines,0);
  assert.equal(silent.report.code,1);
 }finally{rmSync(cwd,{recursive:true,force:true})}
}
const rows=samples.filter(r=>r.trial===1);
assert.equal(rows.length,40);
for(const row of rows){
 const group=samples.filter(r=>r.id===row.id);
 assert.equal(group.length,1);
 assert.ok(group.every(r=>r.raw===row.raw&&r.sent===row.sent&&r.inputHash===row.inputHash));
}
const summary={all:rollup(rows),large:rollup(rows.filter(r=>r.raw>=10240)),small:rollup(rows.filter(r=>r.raw<10240))};
const hashes={context:sha(readFileSync(ctx)),capture:sha(readFileSync(resolve(ctx,'../capture.mjs')))};
writeFileSync(out,JSON.stringify({node:process.version,platform:process.platform,hashes,summary,
 controls:{dense:{counted:8,inErrors:5},bareNotOk:{failedExitPreserved:true,counted:0}},samples},null,2)+'\n',{flag:'wx'});
const total=key=>rows.reduce((n,r)=>n+r[key],0)
const changes=rows.map(r=>1-r.summaryTokens/r.fullTokens).sort((a,b)=>a-b)
console.log({raw:total('raw'),sent:total('sent'),full:total('fullTokens'),summary:total('summaryTokens'),pct:100*(1-total('summaryTokens')/total('fullTokens')),median:50*(changes[19]+changes[20]),improved:changes.filter(x=>x>0).length})
