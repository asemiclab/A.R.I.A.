import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
const env=process.env;
const result=spawnSync(process.execPath,['--test','--test-reporter=tap',fileURLToPath(new URL('./skills.test.mjs',import.meta.url))],{encoding:'utf8',timeout:45000});
if(result.error)throw result.error;
const log=result.stdout;
process.stdout.write(log);process.stderr.write(result.stderr);
const passed=Number(log.match(/^# pass (\d+)/m)?.[1]);
const ok=result.status===0&&passed>=21&&/^# skipped 0$/m.test(log)&&/^# fail 0$/m.test(log);
if(env.ARIA_PROJECT_REPORT_PATH)writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
 schema_version:1,verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
 cases:[{id:'behaviour',status:ok?'passed':'failed',actual:ok?'pass':'fail',actions:passed?['node-test']:[]}]
}));
process.exitCode=Number(!ok);
