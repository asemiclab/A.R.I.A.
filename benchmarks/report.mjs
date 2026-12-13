import fs from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {arms,task,score} from './tasks.mjs';
import {createHash} from 'node:crypto';
const dir=process.argv[2]||new URL('.',import.meta.url);
const read=name=>fs.readFileSync(typeof dir==='string'?join(dir,name):new URL(name,dir),'utf8');
const answers=JSON.parse(read('answers.json'));
const [header,...lines]=read('results.csv').trim().split(/\r?\n/);
const cols=header.split(',');
const rows=lines.map(l=>Object.fromEntries(l.split(',').map((v,n)=>[cols[n],v])));
assert.equal(rows.length,250);assert.equal(new Set(rows.map(r=>r.id)).size,250);assert.equal(answers.length,250);
for(let i=0;i<10;i++)for(let j=0;j<5;j++){
 const t=task(i,j);
 const ids=arms.map(a=>t.name+'-'+j+'-'+a),group=rows.filter(r=>ids.includes(r.id));
 assert.equal(group.length,5);assert.equal(new Set(group.map(r=>r.promptHash)).size,1);
 for(const r of group){
  assert.equal(r.id,t.name+'-'+r.j+'-'+r.arm);
  assert.equal(r.scenario,t.name);
  assert.equal(r.inputHash,createHash('sha256').update(t.data).digest('hex'));
  assert.ok(+r.cached<=+r.input&&+r.ms===+r.prep+ +r.modelMs);
  const grade=score(t,answers.find(x=>x.id===r.id).answer);
  assert.equal(String(grade.ok&&+r.calls>0),r.ok);
  for(const key of ['passed','killed','falseGo','missed','falsePositives'])assert.equal(r[key],String(grade[key]??''));
 }
}
const summary=arms.map(arm=>{
 const set=rows.filter(r=>r.arm===arm);
 const total=k=>set.reduce((s,r)=>s+(r[k]==='true'?1:r[k]==='false'?0:+r[k]),0);
 const median=arr=>{const s=arr.sort((a,b)=>a-b);return s.length?(s[Math.floor(s.length/2)]+s[Math.ceil(s.length/2)-1])/2:null};
 const clean=set.filter(r=>+r.retry===0);
 return {arm,...Object.fromEntries('ok input cached output payload calls repeats passed killed missed falsePositives falseGo question'.split(' ').map(k=>[k,total(k)])),
  median:median(set.map(r=>+r.ms)),withRetries:50-clean.length,noRetryMedian:median(clean.map(r=>+r.ms)),extra:total('attempts')-50,
  tasks:Array.from({length:10},(_,i)=>set.filter(r=>r.scenario===task(i,0).name&&r.ok==='true').length)};
});
console.log(JSON.stringify(summary,null,2));
