import fs from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {arms,task,score} from './tasks.mjs';
const hash=x=>createHash('sha256').update(x).digest('hex');
const folder=process.argv[2];
const rows=[],miss=[];
for(let i=0;i<10;i++)for(let j=0;j<5;j++){
 const t=task(i,j);
 const group=[];
 for(const arm of arms){
  const id=t.name+'-'+j+'-'+arm,dir=join(folder,id),file=join(dir,'result.json');
  if(!fs.existsSync(file)){miss.push(id);continue}
  const r=JSON.parse(fs.readFileSync(file));
  assert.equal(r.inputHash,hash(t.data));
  assert.equal(r.arm,arm);assert.equal(r.id,id);
  const runs=fs.readdirSync(dir).filter(p=>p.startsWith('run-'));
  const logs=runs.map(p=>join(dir,p,'events.jsonl')).filter(p=>fs.existsSync(p)).map(p=>fs.readFileSync(p,'utf8').trim().split('\n').filter(Boolean).map(l=>JSON.parse(l)));
  const e=logs.findLast(l=>l.at(-1)?.type==='turn.completed');
  assert.ok(e);
  const items=e.filter(e=>e.type==='item.completed').map(x=>x.item);
  assert.equal(items.findLast(x=>x.type==='agent_message')?.text??'',r.answer);
  const calls=items.filter(x=>x.type==='mcp_tool_call');
  assert.ok(calls.every(c=>c.tool==='inspect'&&c.status==='completed'&&!c.result?.isError));
  assert.equal(calls.length,r.calls);
  const {input_tokens:a,cached_input_tokens:b,output_tokens:c}=e.at(-1).usage;
  assert.deepEqual([a,b,c],[r.input,r.cached,r.output]);
  const grade=score(t,r.answer);
  assert.equal(r.ok,grade.ok&&r.calls>0);
  for(const key of ['passed','killed','falseGo','missed','falsePositives'])assert.equal(r[key],grade[key]);
  const retry=e.filter(x=>x.type==='error').length;
  rows.push({...r,retry,attempts:runs.length});group.push(r);
 }
 assert.ok(new Set(group.map(r=>r.promptHash)).size<=1);
}
if(miss.length){console.log('Complete',rows.length,'missing',miss.length,'first',miss.slice(0,6));process.exit(2)}
const cols='id arm scenario j ok prep modelMs ms input cached output payload calls repeats retry attempts passed killed missed falsePositives falseGo question inputHash promptHash skillHash'.split(' ');
const csv=[cols,...rows.map(r=>cols.map(c=>r[c]??''))].map(values=>values.join(',')).join('\n')+'\n';
fs.writeFileSync(join(folder,'results.csv'),csv);
fs.writeFileSync(join(folder,'answers.json'),JSON.stringify(rows.map(({id,answer})=>({id,answer})),null,2));
console.log(hash(csv));
