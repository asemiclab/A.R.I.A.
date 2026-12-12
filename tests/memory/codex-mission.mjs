import { spawnSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
const file=fileURLToPath(new URL('codex.test.mjs',import.meta.url));
const testEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='ARIA_TEST_PLUGIN'));
const result=spawnSync(process.execPath,['--test',file],{env:testEnv,stdio:'inherit',timeout:90000});
if(result.error) throw result.error;
const env=process.env;
const ok=result.status===0;
if(env.ARIA_PROJECT_REPORT_PATH) writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
  schema_version:1,verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
  cases:[{id:'runtime',status:ok?'passed':'failed',actual:ok?'pass':'fail',actions:['test-run']}]
}));
process.exitCode=ok?0:1;
