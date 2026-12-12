import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readdirSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const cli = process.argv[2] || fileURLToPath(new URL('../../skills/using-aria/scripts/memory.mjs', import.meta.url));
const root = mkdtempSync(join(tmpdir(), 'aria-p1-mission-'));
const cases = [];
function invoke(code, command, argument) {
  const args = [cli, command];
  if (typeof argument === 'string') args.push(argument);
  const result = spawnSync(process.execPath, args, {cwd: root, encoding: 'utf8',
    input: typeof argument === 'object' ? JSON.stringify(argument) : undefined, timeout: 15000});
  assert.equal(result.status, code, result.stderr || result.stdout || String(result.error));
  if (code !== 1) return JSON.parse(result.stdout);
}
function measured(id,actual) {
  cases.push({id, status:'passed', actual, actions:[id]});
}
try {
  execFileSync('git', ['init','--quiet'], {cwd:root});
  const first = {id:'D1',topic:'storage',key:'engine',value:'SQLite',reason:'Offline use',approval:'Owner, decision 42'};
  invoke(1,'approve',{...first, approval:''});
  assert.deepEqual(invoke(0,'context','storage').decisions, []);
  invoke(0,'approve',first);
  const folder = join(root,'docs','aria','memory');
  const persisted = readFileSync(join(folder,readdirSync(folder).find(name=>name.endsWith('.json'))),'utf8');
  const saved = JSON.parse(persisted).record.event;
  assert.deepEqual(saved,{...first,kind:'decision',revision:1,previous:null,state:'active'});
  measured('decisions',saved.id+'@'+saved.revision+':'+saved.value);

  invoke(0,'replace',{id:'D1',expectedRevision:1,value:'Postgres',reason:'Now shared',approval:'Owner, decision 43'});
  invoke(1,'revoke',{id:'D1',expectedRevision:1,reason:'Stale request',approval:'Old chat'});
  assert.equal(invoke(0,'check',{topic:'storage',key:'engine',value:'Postgres'}).conflicts.length,0);
  const conflict = invoke(2,'check',{topic:'storage',key:'engine',value:'MySQL'}).conflicts;
  assert.equal(conflict.length,1);
  assert.equal(conflict[0].id,'D1');
  assert.equal(conflict[0].revision,2);
  assert.equal(invoke(0,'check',{topic:'frontend',key:'engine',value:'MySQL'}).conflicts.length,0);
  measured('conflicts',conflict[0].id+'@'+conflict[0].revision+':'+conflict[0].value);

  writeFileSync(join(root,'spec.txt'),'agreed');
  writeFileSync(join(root,'unit.txt'),'tested');
  const task = {id:'T1', topic:'storage', stage:'spec', next:'implement', confirmation:'Confirmed spec review', files:['spec.txt'], expectedRevision:0};
  invoke(0,'checkpoint',task);
  invoke(0,'checkpoint',{...task, expectedRevision:1,stage:'tests',next:'review',files:['spec.txt','unit.txt'],confirmation:'Test run 15'});
  const context = invoke(0,'context','storage');
  assert.deepEqual(context.decisions.map(d=>[d.id,d.value,d.revision]),[['D1','Postgres',2]]);
  assert.deepEqual(context.tasks.map(t=>[t.id,t.stage,t.next]),[['T1','tests','review']]);
  assert.deepEqual(invoke(0,'context','frontend').tasks,[]);
  const decision = context.decisions[0];
  const pending = context.tasks[0];
  measured('context',decision.id+'@'+decision.revision+'+'+pending.id+'@'+pending.revision+':'+pending.next);

  const ready = invoke(0,'resume','T1');
  assert.equal(ready.status,'ready');
  assert.equal(ready.checkpoint.stage,'tests');
  writeFileSync(join(root,'unit.txt'),'changed');
  const stale = invoke(2,'resume','T1');
  assert.equal(stale.status,'stale');
  assert.ok(stale.changed.includes('unit.txt'));
  assert.deepEqual(stale.changedDecisions,[]);
  assert.equal(stale.checkpoint.stage,'spec');
  const restored = invoke(0,'context','storage').tasks[0];
  assert.deepEqual([restored.status,restored.revision,restored.stage,restored.next,restored.changed],
    ['stale',1,'spec','implement',['unit.txt']]);
  rmSync(join(root,'spec.txt'));
  const invalid = invoke(2,'resume','T1');
  assert.equal(invalid.checkpoint,null);
  assert.deepEqual(invalid.changedDecisions,[]);
  const noEvidence = invoke(0,'context','storage').tasks[0];
  assert.deepEqual([noEvidence.status,noEvidence.stage,noEvidence.next],['stale',null,null]);
  invoke(1,'done',{id:'T1',expectedRevision:2,confirmation:'Obsolete run'});
  writeFileSync(join(root,'spec.txt'),'agreed');
  writeFileSync(join(root,'unit.txt'),'tested');
  invoke(0,'done',{id:'T1',expectedRevision:2,confirmation:'User accepted',approval:{by:'owner',reference:'review 1',decision:'accept'}});
  const finished = invoke(0,'resume','T1');
  assert.equal(finished.status,'done');
  assert.deepEqual(invoke(0,'context','storage').tasks,[]);
  measured('resume',[ready.checkpoint.stage,stale.checkpoint.stage,invalid.checkpoint?.stage ?? 'none',finished.status].join('>'));

  const second = {...task,id:'T2'};
  invoke(0,'checkpoint',second);
  invoke(0,'approve',{...first,id:'D2',topic:'frontend'});
  assert.equal(invoke(0,'resume','T2').status,'ready');
  invoke(0,'revoke',{id:'D1',expectedRevision:2,reason:'Retired',approval:'Owner, decision 44'});
  const outdated = invoke(2,'resume','T2');
  assert.equal(outdated.status,'stale');
  assert.equal(outdated.checkpoint,null);
  assert.deepEqual(outdated.changed,[]);
  assert.deepEqual(outdated.changedDecisions,[{id:'D1',revision:3,state:'revoked'}]);
  const reopened = invoke(0,'context','storage').tasks[0];
  assert.deepEqual([reopened.id,reopened.status,reopened.next],['T2','stale',null]);
  assert.deepEqual(reopened.changedDecisions,outdated.changedDecisions);
  invoke(1,'done',{id:'T2',expectedRevision:1,confirmation:'Obsolete decision'});
  invoke(0,'checkpoint',{...second,expectedRevision:1,confirmation:'Checked after withdrawal'});
  assert.equal(invoke(0,'resume','T2').status,'ready');
  invoke(0,'done',{id:'T2',expectedRevision:2,confirmation:'Verified again',approval:{by:'owner',reference:'review 2',decision:'accept'}});
  const history=invoke(0,'history','D1');
  assert.deepEqual(history.map(d=>[d.revision,d.previous,d.state]),[[1,null,'active'],[2,1,'active'],[3,2,'revoked']]);
  assert.deepEqual(history.map(d=>[d.topic,d.key,d.value,d.reason,d.approval]),[
    ['storage','engine','SQLite','Offline use','Owner, decision 42'],
    ['storage','engine','Postgres','Now shared','Owner, decision 43'],
    ['storage','engine','Postgres','Retired','Owner, decision 44']
  ]);
  assert.deepEqual(invoke(0,'context','storage').decisions,[]);
  measured('history',history.map(entry=>entry.revision+':'+entry.state).join(','));

  if(process.env.ARIA_PROJECT_REPORT_PATH) writeFileSync(process.env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
    schema_version:1, verification_id:process.env.ARIA_PROJECT_VERIFICATION_ID,
    candidate_digest:process.env.ARIA_PROJECT_CANDIDATE_DIGEST, cases
  }));
  console.log('PASS',cases.map(c=>c.id).join(', '));
} finally { rmSync(root,{recursive:true,force:true}); }
