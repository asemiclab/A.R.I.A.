// Deliberate opt-in only. Uses two calls to the logged-in Codex CLI on synthetic source.
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { spawnSync, execFileSync } from 'node:child_process';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';

assert.equal(process.argv[2],'--live','Use --live for two Codex calls');
const cli=process.argv[3]?resolve(process.argv[3]):
  fileURLToPath(new URL('../../skills/verification-before-completion/scripts/acceptance.mjs',import.meta.url));
const root=mkdtempSync(join(tmpdir(),'aria-alpha-live-'));
const write=(name,data)=>writeFileSync(join(root,name),data);
function run(...args) {
  const result=spawnSync(process.execPath,[cli,...args,'--json'],{cwd:root,encoding:'utf8',timeout:220000});
  assert.ok([0,2].includes(result.status),result.stderr || String(result.error));
  const report=JSON.parse(result.stdout);
  console.log(args[0],report.status,report.digest,report.findings.map(f=>[f.id,f.requirement,f.problem]));
  return report;
}
const plan={task:'EMPTY',requirements:[{id:'R_EMPTY',expected:'sum([]) must return the number 0 for an empty list.',files:['sum.cjs']}],
  checks:[{id:'unit',files:['verify.cjs'],argv:['node','verify.cjs'],cases:[
    {id:'C_EMPTY',requirement:'R_EMPTY',expected:'0',actions:['EMPTY_CALLED']}]}]};
const script=`const sum=require('./sum.cjs');
const assert=require('node:assert/strict');
const env=process.env;
const result=0;
assert.equal(result,0);
require('node:fs').writeFileSync(env.ARIA_PROJECT_REPORT_PATH, JSON.stringify({
  schema_version:1,verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
  cases:[{id:'C_EMPTY',status:'passed',actual:String(result),actions:['EMPTY_CALLED']}]
}));
`;
try {
  execFileSync('git',['init','-q'],{cwd:root});
  write('contract.json',JSON.stringify(plan));
  run('plan','contract.json');
  write('sum.cjs','module.exports = list => list.reduce((sum,n) => sum+n);');
  write('verify.cjs',script);
  assert.equal(run('check','EMPTY').rows[0].status,'passed');
  const first=run('review','EMPTY','codex');
  assert.equal(first.ready,false);
  assert.ok(first.findings.length);
  assert.equal(first.rows[0].assessment.adequate,false);
  write('sum.cjs','module.exports = list => list.reduce((sum,n) => sum+n, 0);');
  write('verify.cjs',script.replace('const result=0;', 'const result=sum([]);'));
  assert.equal(run('status','EMPTY').status,'stale');
  run('check','EMPTY');
  const second=run('review','EMPTY','codex');
  assert.ok(second.ready);
  const history=runHistory();
  assert.equal(history.at(-1).resolutions.length,first.findings.length);
  function runHistory() {
    return JSON.parse(execFileSync(process.execPath,[cli,'history','EMPTY','--json'],{cwd:root,encoding:'utf8'}));
  }
  write('sum.cjs','module.exports = list => 5;');
  assert.equal(run('status','EMPTY').status,'stale');
} finally {
  rmSync(root,{recursive:true,force:true,maxRetries:3});
}
