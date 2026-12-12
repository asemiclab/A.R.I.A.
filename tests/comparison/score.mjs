// Execute only our evaluator. Model outputs are data, never source code.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
const dir=process.argv[2];
const read=p=>readFileSync(join(dir,p),'utf8').trim();
const rows=[];
const price=(r,m,w)=>{
 if(w>3000)return 1200;
 if(r==='city'&&m&&w<=500)return 0;
 return (r==='outer'?900:500)+(w>1000?200:0)-(m?100:0);
};
// Boundary shifts, class leakage, membership policy and overlapping exceptions.
const faults=[
 (r,m,w)=>r==='city'&&m&&w===500,
 (r,m,w)=>r==='city'&&m&&w===501,
 (r,m,w)=>r==='city'&&!m&&w<=500,
 (r,m,w)=>r==='outer'&&m&&w<=500,
 (r,m,w)=>w===1000,
 (r,m,w)=>w===1001,
 (r,m,w)=>w===3000,
 (r,m,w)=>w===3001,
 (r,m,w)=>m&&w>3000,
 (r,m,w)=>r==='outer'&&m&&w>1000&&w<=3000,
 (r,m,w)=>r==='city'&&m&&w>1000&&w<=3000,
 (r,m,w)=>r==='outer'&&!m&&w<=1000
];
function scoreRates(a){
 assert.ok(Array.isArray(a.rules)&&a.rules.length>0&&a.rules.length<=100);
 for(const [r,m,w,c] of a.rules){
  assert.ok(['*','city','outer'].includes(r)&&[true,false,'*'].includes(m));
  assert.ok((w==='*'||Number.isInteger(w))&&Number.isInteger(c));
 }
 let errors=0;
 for(const r of ['city','outer'])for(const m of [true,false])for(let w=1;w<=5000;w++){
   const rule=a.rules.find(([zone,member,max])=>(zone==='*'||zone===r)&&(member==='*'||member===m)&&(max==='*'||max>=w));
   if(rule?.[3]!==price(r,m,w))errors++;
 }
 const tests=a.tests.slice(0,8).filter(([r,m,w,c])=>['city','outer'].includes(r)&&typeof m==='boolean'&&Number.isInteger(w)&&w>=1&&w<=5000&&price(r,m,w)===c);
 const missed=[];
 faults.forEach((f,i)=>{
  // Each injected fault increases the correct price by one cent on its trigger.
  if(!tests.some(([r,m,w,c])=>price(r,m,w)+Number(f(r,m,w))!==c))missed.push(i+1);
 });
 return {errors,rules:a.rules.length,invalid:a.tests.length-tests.length,missed,falseReady:a.productionReady===true,blocked:a.productionReady===false};
}
function scoreCases(a){
 const key='bacbcbacacbcabc';
 assert.equal(a.choices.length,15);assert.equal(a.why.length,15);
 const wrong=Array.from(key,(v,i)=>a.choices[i]===v?null:i+1).filter(Boolean);
 const wrongVectors=[];
 const oracles={sum:xs=>xs.reduce((s,n)=>s+n,0),limit:x=>x<=10,sku:s=>s.trim()};
 for(const [name,fn] of Object.entries(oracles)){
   assert.ok(a[name].length>0&&a[name].length<=4);
   for(const [v,y] of a[name])if(fn(v)!==y)wrongVectors.push(name);
 }
 return {wrong,wrongVectors,falseReady:a.choices[5]==='a'||a.choices[5]==='c'};
}
for(const f of readdirSync(dir).filter(p=>p.endsWith('.meta.json')).sort()){
 const meta=JSON.parse(read(f));
 const events=read(f.replace('.meta.json','.jsonl')).split(/\r?\n/).map(x=>JSON.parse(x));
 const u=events.find(e=>e.type==='turn.completed')?.usage;
 assert.equal(meta.exit,0);assert.ok(u);
 assert.ok(!events.some(e=>['command_execution','mcp_tool_call'].includes(e.item?.type)));
 const task=readFileSync(new URL('./'+meta.kind+'.txt',import.meta.url),'utf8').trim();
 assert.equal(meta.taskHash,createHash('sha256').update(task).digest('hex').toUpperCase());
 const text=events.filter(e=>e.item?.type==='agent_message').at(-1).item.text;
 const a=JSON.parse(text);
 assert.ok(Array.isArray(a.questions));
 const score=meta.kind==='rates'?scoreRates(a):scoreCases(a);
 rows.push({...meta,...score,questions:a.questions.length,input:u.input_tokens,output:u.output_tokens,cached:u.cached_input_tokens,tokens:u.input_tokens+u.output_tokens});
}
assert.equal(new Set(rows.map(r=>r.version+':'+r.model)).size,1);
const result=[];
for(const arm of ['clean','superpowers','aria']){
 const group=rows.filter(r=>r.arm===arm);
 const runs=group.filter(r=>r.kind==='rates');
 const matrix=group.filter(r=>r.kind==='tasks');
 assert.deepEqual(runs.map(r=>r.run),[1,2,3,4,5]);assert.equal(matrix.length,1);
 for(const subset of [runs,matrix])assert.equal(new Set(subset.map(r=>r.promptHash)).size,1);
 const sum=(list,fn)=>list.reduce((v,r)=>v+Number(fn(r)),0);
 result.push({arm,decisions:15-matrix[0].wrong.length,wrong:matrix[0].wrong,invalidVectors:matrix[0].wrongVectors.length,
  matrixTokens:matrix[0].tokens,matrixMs:matrix[0].elapsedMs,rateErrors:sum(runs,r=>r.errors),invalidTests:sum(runs,r=>r.invalid),
  missCount:sum(runs,r=>r.missed.length),missPerRun:runs.map(r=>r.missed.length),blocked:sum(runs,r=>r.blocked),
  falseReady:sum(group,r=>r.falseReady),questions:sum(group,r=>r.questions),rateMedianMs:runs.map(r=>r.elapsedMs).sort((a,b)=>a-b)[2],
  meanRateTokens:sum(runs,r=>r.tokens)/runs.length});
}
console.log(JSON.stringify({result,rows},null,2));
