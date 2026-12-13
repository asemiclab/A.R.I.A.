import {readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const path=process.argv[2]?resolve(process.argv[2],'results.csv'):new URL('results.csv',import.meta.url);
const [header,...lines]=readFileSync(path,'utf8').trim().split(/\r?\n/);
const cols=header.split(',');
const rows=lines.map(line=>Object.fromEntries(line.split(',').map((v,i)=>[cols[i],v])));
const pairs=rows.filter(r=>r.arm==='aria300').map(r=>{
  const newer=rows.filter(n=>n.arm==='aria310' && n.j===r.j && n.scenario===r.scenario);
  assert.equal(newer.length,1);
  assert.equal(r.promptHash,newer[0].promptHash);
  assert.equal(r.inputHash,newer[0].inputHash);
  return [r,newer[0]];
});
assert.equal(pairs.length,50);
assert.equal(new Set(pairs.map(([r])=>r.id)).size,50);
for(const [group,list] of Object.entries({all:pairs,clean:pairs.filter(([a,b])=>+a.retry===0&&+b.retry===0)})){
  const d=list.map(([a,b])=>+b.ms- +a.ms).sort((a,b)=>a-b);
  const mid=(d.length-1)/2;
  console.log({group,pairs:d.length,faster:d.filter(v=>v<0).length,tied:d.filter(v=>v===0).length,
    medianDeltaMs:d.length?(d[Math.floor(mid)]+d[Math.ceil(mid)])/2:null});
}
for(const s of new Set(pairs.map(([r])=>r.scenario))){
  const input=[0,1].map(i=>pairs.filter(([r])=>r.scenario===s).reduce((sum,p)=>sum+ +p[i].input,0));
  console.log(s,...input);
}
