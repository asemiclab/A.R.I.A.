import {spawnSync} from 'node:child_process';
import {writeFileSync} from 'node:fs';
const r=spawnSync(process.execPath,['--test','--test-reporter=tap','tests/orchestration/module.test.mjs'],{encoding:'utf8'});
process.stdout.write(r.stdout||'');process.stderr.write(r.stderr||'');
const passed=r.status===0 && /^# tests 33\s*$/m.test(r.stdout) && /^# pass 33\s*$/m.test(r.stdout) && /^# skipped 0\s*$/m.test(r.stdout);
import {liveProof} from './live-proof.mjs';
const env=process.env;
const evidence=passed?liveProof():[];
writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({schema_version:1,
  verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
  cases:[{id:'module',status:passed?'passed':'failed',actual:passed?'passed':'failed',actions:['suite',...evidence]}]}));
if(!passed)process.exitCode=1;
