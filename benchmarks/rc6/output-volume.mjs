// Offline comparison of stdout, with no model or network calls.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import {mkdtempSync,rmSync,readFileSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {performance} from 'node:perf_hooks';

const sha=x=>createHash('sha256').update(x).digest('hex');
const bytes=s=>Buffer.byteLength(s,'utf8');
const pct=(raw,sent)=>100*(raw-sent)/raw;
const median=values=>{
 const sorted=values.toSorted((a,b)=>a-b);
 assert.ok(sorted.length);
 return (sorted[Math.floor((sorted.length-1)/2)]+sorted[Math.floor(sorted.length/2)])/2;
};
export function measure(id,raw,replies){
 const sent=replies.reduce((n,r)=>n+bytes(r),0);
 return {id,raw:bytes(raw),sent,calls:replies.length,savedPct:pct(bytes(raw),sent)};
}
export function rollup(rows){
 const sum=k=>rows.reduce((n,r)=>n+r[k],0);
 const raw=sum('raw'),sent=sum('sent');
 return {n:rows.length,raw,sent,calls:sum('calls'),medianPct:median(rows.map(r=>r.savedPct)),savedPct:pct(raw,sent)};
}
const formats={
 build:(i,key,v)=>key?'ERROR '+key+' compilation stopped at src/unit'+i+'.ts code='+v:'INFO compiled src/unit'+i+'.ts elapsed='+i%73+'ms',
 api:(i,key,v)=>JSON.stringify({request:key||'req'+i,status:key?503:200,route:'/orders/'+i,trace:v||String(i*31)}),
 tests:(i,key,v)=>key?'not ok '+i+' - '+key+' expected 10 actual '+v:'ok '+i+' - validate argument '+i+' passed',
 audit:(i,key,v)=>key?'СБОЙ '+key+' расхождение в заказе '+i+' сумма='+v:'Проверка заказа '+i+' завершена, сумма совпала',
 history:(i,key,v)=>sha(String(i)).slice(0,10)+' '+(key?'fix '+key+' for issue '+v:'update docs for module '+i)
};
export function fixture(kind,size){
 const row=formats[kind],lines=[];
 let n=0;
 while(n<size){
   const line=row(lines.length);
   n+=bytes(line)+1;
   lines.push(line);
 }
 const records=[0,Math.floor(lines.length/2),lines.length-1].map((at,j)=>{
   const key='CASE'+['FIRST','MIDDLE','LAST'][j];
   const value=sha([kind,size,at].join('/')).slice(0,8);
   const line=lines[at]=row(at,key,value);
   return {key,line};
 });
 return {raw:lines.join('\n')+'\n',records};
}
export function validate(responses,records){
 assert.equal(responses.length,records.length);
 responses.forEach((r,i)=>{
  assert.equal(r.literalMatches,1);
  assert.equal(r.hits.length,1);
  assert.ok(r.hits[0].text.includes(records[i].line),'Missing or changed target line');
 });
}
function run(plugin,regression){
 const ctx=join(plugin,'skills/using-aria/scripts/context.mjs');
 const hashes=Object.fromEntries(['context.mjs','capture.mjs','../../verification-before-completion/scripts/contract.mjs']
   .map(name=>[name,sha(readFileSync(resolve(ctx,'..',name)))]));
 const sizes=[1024,4096,12288,32768,65536,131072,262144,1048576];
 const rows=[],samples=[];
 const env={...process.env};
 delete env.ARIA_CONTEXT_BUDGET;
 const temp=mkdtempSync(join(tmpdir(),'aria-output-'));
 try{
  for(let trial=1;trial<=3;trial++){
   const cwd=mkdtempSync(join(temp,'project-'));
   const options={cwd,env,timeout:30000,windowsHide:true,encoding:'utf8',maxBuffer:4*1024*1024};
   execFileSync('git',['init','-q'],options);
   const call=(...args)=>execFileSync(process.execPath,[ctx,...args],options);
   for(const kind of Object.keys(formats))for(const size of sizes){
    const id=kind+'-'+size;
    const {raw,records}=fixture(kind,size);
    const file=id+'.txt';
    writeFileSync(join(cwd,file),raw);
    const record=(mode,outputs,t0)=>{
     samples.push({...measure(id,raw,outputs),trial,mode,kind,size,inputHash:sha(raw),ms:performance.now()-t0});
    };
    let t0=performance.now();
    const one=call('lookup',file,records[1].key);
    validate([JSON.parse(one)],[records[1]]);
    record('lookup',[one],t0);
    t0=performance.now();
    const index=call('index',file);
    const info=JSON.parse(index);
    assert.equal(info.sha256,sha(raw));
    assert.equal(info.bytes,bytes(raw));
    const queries=records.map(r=>call('search',info.id,r.key));
    const answers=queries.map(s=>JSON.parse(s));
    validate(answers,records);
    assert.ok(answers.every(a=>a.stale===false&&a.sha256===info.sha256));
    record('index+3',[index,...queries],t0);
    // Size of a direct exact-line filter, when the key is known in advance.
    const filter=raw.split('\n').filter(l=>l.includes(records[1].key));
    assert.deepEqual(filter,[records[1].line]);
    samples.push({...measure(id,raw,[filter[0]+'\n']),trial,mode:'filter',kind,size,inputHash:sha(raw)});
   }
   if(regression){
    const raw=readFileSync(regression,'utf8');
    const file='regression.txt';
    writeFileSync(join(cwd,file),raw);
    const t0=performance.now();
    const output=call('run','--',process.execPath,'-e',"process.stdout.write(require('node:fs').readFileSync('regression.txt'))");
    const result=JSON.parse(output);
    assert.equal(result.sha256,sha(raw));
    for(const fact of ['# tests 127','# pass 127','# fail 0','# skipped 0']){
      assert.ok(raw.includes(fact)&&result.tail.includes(fact));
    }
    samples.push({...measure('zip-rc6',raw,[output]),trial,mode:'run',kind:'real',inputHash:sha(raw),ms:performance.now()-t0});
   }
  }
 }finally{rmSync(temp,{recursive:true,force:true})}
 for(const sample of samples.filter(s=>s.trial===1)){
  const group=samples.filter(s=>s.mode===sample.mode&&s.id===sample.id);
  assert.equal(group.length,3);
  assert.ok(group.every(s=>s.inputHash===sample.inputHash&&s.raw===sample.raw&&s.sent===sample.sent));
  const {ms,trial,...row}=sample;
  rows.push({...row,medianMs:ms===undefined?undefined:median(group.map(s=>s.ms))});
 }
 const summary={};
 for(const mode of ['lookup','index+3','filter']){
  const selected=rows.filter(s=>s.mode===mode);
  assert.equal(selected.length,40);
  summary[mode]={all:rollup(selected),large:rollup(selected.filter(r=>r.raw>=10240)),small:rollup(selected.filter(r=>r.raw<10240))};
 }
 if(regression)summary.real=rows.find(r=>r.mode==='run');
 return {node:process.version,platform:process.platform,arch:process.arch,hashes,sizes,trials:3,summary,rows,samples};
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const [, ,plugin,out,regression]=process.argv;
 const result=run(resolve(plugin),regression&&resolve(regression));
 writeFileSync(out,JSON.stringify(result,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify(result.summary,null,2));
}
