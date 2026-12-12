import { readFileSync, readdirSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { spawnSync, execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import assert from 'node:assert/strict';

const skills=new URL('../../skills/',import.meta.url);
const read=path=>readFileSync(new URL(path,skills),'utf8');

test('existing workflows carry the acceptance contract to both implementation paths and final status',()=>{
  assert.equal(readdirSync(skills,{withFileTypes:true}).filter(e=>e.isDirectory()).length,15);
  for (const name of ['brainstorming','writing-plans','executing-plans','subagent-driven-development',
    'finishing-a-development-branch','verification-before-completion']) {
    const skill=read(name+'/SKILL.md');
    assert.match(skill,/references\/acceptance\.md/,name);
    assert.match(skill,/acceptance\.mjs/,name);
  }
  const doc=read('verification-before-completion/references/acceptance.md').replaceAll('\r\n','\n');
  const example=JSON.parse(doc.match(/```json\n([\s\S]*?)\n```/)[1]);
  assert.equal(example.task,'SUM-1');
  for(const action of ['check','status','review','observe','history']) assert.ok(doc.includes(action+' SUM-1'));
});

test('the published example runs from an empty repository and a manual observation cannot replace review',t=>{
  const root=mkdtempSync(join(tmpdir(),'aria docs '));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  execFileSync('git',['init','-q'],{cwd:root});
  const base=new URL('verification-before-completion/',skills);
  const cli=fileURLToPath(new URL('scripts/acceptance.mjs',base));
  const doc=readFileSync(new URL('references/acceptance.md',base),'utf8').replaceAll('\r\n','\n');
  const blocks=[...doc.matchAll(/```(?:json|js)\n([\s\S]*?)\n```/g)].map(m=>m[1]);
  function run(exit,...args) {
    const r=spawnSync(process.execPath,[cli,...args,'--json'],{encoding:'utf8',cwd:root});
    assert.equal(r.status,exit,r.stderr || r.stdout);
    return JSON.parse(r.stdout);
  }
  writeFileSync(join(root,'acceptance.json'),blocks[0]);
  assert.equal(run(0,'plan','acceptance.json').status,'unchecked');
  writeFileSync(join(root,'sum.cjs'),blocks[1]);
  writeFileSync(join(root,'verify.cjs'),blocks[2]);
  const check=run(2,'check','SUM-1');
  assert.equal(check.status,'needs_review');
  assert.equal(check.rows[0].checks[0].actual,'0');
  assert.equal(check.rows[1].status,'manual');
  const observed=execFileSync(process.execPath,['sum.cjs'],{cwd:root,encoding:'utf8'}).trim();
  assert.equal(observed,'0');
  assert.equal(run(2,'observe','SUM-1','R_READ','pass','fixture: '+observed,check.digest).ready,false);
  assert.equal(run(2,'status','SUM-1').status,'needs_review');
  assert.equal(run(0,'history','SUM-1').at(-1).type,'observed');
});
