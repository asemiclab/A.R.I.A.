import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const r=spawnSync(process.execPath,['--test','--test-reporter=tap','tests/orchestration/start.test.mjs'],{encoding:'utf8',windowsHide:true});
if(r.error)throw r.error;
process.stdout.write(r.stdout);process.stderr.write(r.stderr);
const passed=r.status===0&&/^# tests 13\s*$/m.test(r.stdout)&&/^# pass 13\s*$/m.test(r.stdout)&&/^# skipped 0\s*$/m.test(r.stdout);
const env=process.env;
if(env.ARIA_PROJECT_REPORT_PATH)writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({schema_version:1,
 verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
 cases:[{id:'cli',status:passed?'passed':'failed',actual:passed?'passed':'failed',actions:['suite']}]}));
if(!passed)process.exitCode=1;
