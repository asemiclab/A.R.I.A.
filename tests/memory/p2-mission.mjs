import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const file=fileURLToPath(new URL('./p2.test.mjs',import.meta.url));
// Acceptance must always measure the sources bound to this packet. Direct
// node --test invocations may still select the separately installed ZIP.
const testEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='ARIA_TEST_PLUGIN'));
// An invalid override here is a deployment error. Ensure the test runner
// starts from the reviewed checkout, also when invoked outside its root.
const cwd=fileURLToPath(new URL('../../',import.meta.url));
const run=spawnSync(process.execPath,['--test','--test-reporter=tap',file],{cwd,env:testEnv,encoding:'utf8',timeout:170000});
if(run.error) throw run.error;
process.stdout.write(run.stdout);
process.stderr.write(run.stderr);
const cases=[];
for(let n=17;n<=23;n++) {
  const label='ARIA-'+n;
  const passed=run.stdout.split(/\r?\n/).some(line=>
    /^ok \d+ - (ARIA-\d+) /.exec(line)?.[1]===label && !/# (SKIP|TODO)/i.test(line));
  cases.push({id:'C'+n,status:passed?'passed':'failed',actual:passed?'pass':'fail',actions:passed?[label]:[]});
}
const env=process.env;
if(env.ARIA_PROJECT_REPORT_PATH) writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
  schema_version:1,verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,cases
}));
process.exitCode=run.status===0 && cases.every(c=>c.status==='passed') ? 0 : 1;
