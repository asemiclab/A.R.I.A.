import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync, execFileSync } from 'node:child_process';
import { execute } from '../../skills/verification-before-completion/scripts/workflow.mjs';

const cli = fileURLToPath(new URL('../../skills/verification-before-completion/scripts/acceptance.mjs', import.meta.url));
const checker = `
const { writeFileSync } = require('node:fs');
const env = process.env;
const mode = process.argv[2];
if (mode === 'absent') process.exit(0);
if (mode === 'change') writeFileSync('sum.cjs','module.exports = () => 0');
if (mode === 'fail') process.exit(7);
if (mode === 'hang') setTimeout(()=>{},10000);
const actual = mode === 'pretend' ? '0' : String(require('./sum.cjs')([]));
const event = {id:'empty',actual, status: mode==='skip' ? 'skipped':'passed', actions:mode==='no-action'?[]:['sum([])']};
if (mode==='bad-actions') event.actions.push(null);
if (mode==='contradict') event.error='invalid';
writeFileSync(env.ARIA_PROJECT_REPORT_PATH, JSON.stringify({
  schema_version:1, verification_id:mode==='old'?'old':env.ARIA_PROJECT_VERIFICATION_ID,
  candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
  cases:mode==='duplicate'?[event,event]:[event]
}));
console.log('ran empty case');
`;

function setup(t, mode='ok') {
  const root = mkdtempSync(join(tmpdir(), 'ARIA контроль '));
  t.after(() => rmSync(root, {recursive:true,force:true}));
  const write = (file, value) => writeFileSync(join(root,file),value);
  const git = (...args) => execFileSync('git',args,{cwd:root});
  git('init','-q');
  git('config','core.autocrlf','false');
  write('sum.cjs', 'module.exports = list => list.reduce((a,b)=>a+b,0);');
  write('check.cjs',checker);
  const contract = {task:'SUM-1',requirements:[
    {id:'R_EMPTY',expected:'Empty sum is 0',files:['sum.cjs']},
    {id:'R_UI',expected:'Readable',files:['sum.cjs'],manual:'Inspect result text'}
  ],checks:[{id:'unit',files:['check.cjs'],argv:['node','check.cjs',mode],timeoutMs:mode==='hang'?500:10000,
    cases:[{id:'empty',requirement:'R_EMPTY',expected:'0',actions:['sum([])']}]}]};
  const record=()=>write('contract.json',JSON.stringify(contract));
  record();
  git('add','.');
  git('-c','user.name=ARIA','-c','user.email=test@example.invalid','commit','-qm','base');
  const run = (...args) => spawnSync(process.execPath,[cli,...args,'--json'],{cwd:root,encoding:'utf8'});
  const call = (code,...args) => {
    const result = run(...args);
    assert.equal(result.status,code,result.stderr+result.stdout);
    return JSON.parse(result.stdout);
  };
  return {root,write,record,contract,run,call,plan:()=>call(0,'plan','contract.json')};
}

function approve(p) {
  return {digest:p.digest,assessments:p.requirements.map(({id})=>({id,implementation:true,adequate:true,reason:'Covered by the supplied source and measurement'})),findings:[],resolutions:[]};
}

test('no omissions in plan, no duplicate IDs, no unsafe implementation paths',t=>{
  const x=setup(t);
  for (const edit of [c=>c.checks=[],c=>c.checks[0].cases[0].requirement='unknown',
    c=>c.requirements.push(c.requirements[0]),c=>c.requirements[0].files=['../other'],
    c=>c.checks[0].cases[0].actions=[],c=>c.task='../outside',c=>c.requirements[0].expected=' ']) {
    const c=structuredClone(x.contract);
    edit(c);
    x.write('bad.json',JSON.stringify(c));
    assert.equal(x.run('plan','bad.json').status,1);
  }
  x.plan();
  assert.equal(x.call(2,'status','SUM-1').ready,false);
});

test('mixed workflow, manual binding, clean review input and stale checks',async t=>{
  const x=setup(t);
  x.plan();
  const checked=x.call(2,'check','SUM-1');
  assert.equal(checked.rows[0].status,'passed');
  assert.equal(checked.rows[1].status,'manual');
  const ctx=fileURLToPath(new URL('../../skills/using-aria/scripts/context.mjs',import.meta.url));
  const find=()=>spawnSync(process.execPath,[ctx,'check','SUM-1','unit','ran empty'],{cwd:x.root,encoding:'utf8'});
  const cached=JSON.parse(find().stdout);
  assert.equal(cached.sha256,checked.logs[0].sha256);
  assert.equal(cached.stale,false);assert.equal(cached.literalMatches,1);
  x.write('sum.cjs','changed');
  assert.match(find().stderr,/stale/);
  x.write('sum.cjs','module.exports = list => list.reduce((a,b)=>a+b,0);');
  assert.equal(x.run('observe','SUM-1','R_UI','pass','looks good','wrong').status,1);
  x.call(2,'observe','SUM-1','R_UI','pass','looks good',checked.digest);
  await execute(x.root,['review','SUM-1','codex'],async (provider,p)=>{
    assert.equal(provider,'codex');
    assert.match(p.sources['check.cjs'],/require/);
    assert.equal(p.sources['contract.json'],undefined);
    assert.ok(!JSON.stringify(p).includes('looks good'));
    return approve(p);
  });
  assert.equal(x.call(0,'status','SUM-1').ready,true);
  x.write('new-file.txt','changed');
  assert.equal(x.call(2,'status','SUM-1').status,'stale');
  x.contract.requirements[0].expected='New request';
  x.record();
  assert.equal(x.call(2,'status','SUM-1').ready,false);
  assert.equal(x.run('check','SUM-1').status,1);
  x.plan();
  assert.equal(x.call(2,'status','SUM-1').ready,false);
  assert.ok(x.call(0,'history','SUM-1').length>=5);
});

test('Alpha false positive, required disposition after fix and failed re-review',async t=>{
  const x=setup(t,'pretend');
  x.write('sum.cjs','module.exports = () => 99;');
  x.plan();
  const checked=x.call(2,'check','SUM-1');
  assert.equal(checked.rows[0].status,'passed');
  const review = fn=>execute(x.root,['review','SUM-1','codex'],async (_,p)=>fn(p));
  await review(p=>{
    const report=approve(p);
    report.assessments[0].adequate=false;
    report.findings=[{id:'F1',requirement:'R_EMPTY',path:'check.cjs',line:10,problem:'fabricated empty input'}];
    return report;
  });
  assert.equal(x.call(2,'status','SUM-1').findings.length,1);
  x.write('sum.cjs','module.exports = () => 0;');
  x.write('check.cjs',checker.replace("mode === 'pretend' ? '0' : ", ''));
  const fixed=x.call(2,'check','SUM-1');
  x.call(2,'observe','SUM-1','R_UI','pass','visible',fixed.digest);
  await assert.rejects(review(approve));
  await assert.rejects(review(p=>({...approve(p),digest:'wrong'})));
  await assert.rejects(review(p=>({...approve(p),assessments:[]})));
  await assert.rejects(review(p=>({...approve(p),approved:false,resolutions:[{id:'F1',resolved:true,reason:'ok'}]})));
  assert.equal(x.call(2,'status','SUM-1').findings.length,1);
  await review(p=>{
    assert.equal(p.previousFindings.length,1);
    return {...approve(p),resolutions:[{id:p.previousFindings[0].id,resolved:true,reason:'Real call now present'}]};
  });
  assert.equal(x.call(0,'status','SUM-1').ready,true);
  const repeated=await review(p=>({...approve(p),findings:[
    {id:'F1',requirement:'R_EMPTY',path:'check.cjs',line:1,problem:'a different defect'}]}));
  assert.notEqual(repeated.findings[0].id,'F1');
  await assert.rejects(review(()=>{throw Error('offline')}));
  assert.equal(x.call(2,'status','SUM-1').ready,false);
});

for (const mode of ['absent','fail','old','duplicate','no-action','skip','change','hang','wrong','bad-actions','contradict']) {
  test('check blocks stale, partial or failed execution: '+mode,t=>{
    const x=setup(t,mode);
    if(mode==='wrong') x.write('sum.cjs','module.exports = () => 99;');
    x.plan();
    const result=x.call(2,'check','SUM-1');
    assert.equal(result.ready,false);
    assert.notEqual(result.rows[0].status,'passed');
    if (mode==='skip') assert.equal(result.rows[0].checks[0].status,'skipped');
    assert.equal(x.call(2,'status','SUM-1').ready,false);
  });
}

test('a change during measurement remains invalid after reverting the file',async t=>{
  const x=setup(t,'change');
  x.plan();
  const original=readFileSync(join(x.root,'sum.cjs'));
  x.call(2,'check','SUM-1');
  x.write('sum.cjs',original);
  assert.equal(x.call(2,'status','SUM-1').rows[0].status,'failed');
  await assert.rejects(execute(x.root,['review','SUM-1','codex'],async (_,p)=>approve(p)));
});

test('manual-only criterion named constructor needs a real observation every run',async t=>{
  const x=setup(t);
  x.contract.checks=[];
  x.contract.requirements=[{...x.contract.requirements[1],id:'constructor'}];
  x.record();
  x.plan();
  const check=x.call(2,'check','SUM-1');
  const review=()=>execute(x.root,['review','SUM-1','codex'],async (_,p)=>approve(p));
  assert.equal((await review()).ready,false);
  x.call(0,'observe','SUM-1','constructor','pass','observed',check.digest);
  x.call(2,'check','SUM-1');
  assert.equal((await review()).ready,false);
});

test('evidence tampering is detected',t=>{
  const x=setup(t);
  x.plan();
  x.call(2,'check','SUM-1');
  const folder=join(x.root,'.aria','acceptance','SUM-1');
  const file=readdirSync(folder).filter(n=>n.endsWith('.json')).sort().at(-1);
  const path=join(folder,file);
  const text=readFileSync(path,'utf8');
  x.write(path.slice(x.root.length+1),text.replace('R_EMPTY','TAMPER'));
  assert.notEqual(x.run('status','SUM-1').status,0);
  assert.match(x.run('status','SUM-1').stderr,/integrity|invalid|поврежд/i);
});
