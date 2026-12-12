import {execFileSync,spawnSync} from 'node:child_process';
import {cpSync,mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const env={...process.env};
for(const key of Object.keys(env))if(/^ARIA_PROJECT_|^ARIA_TEST_PLUGIN$/i.test(key))delete env[key];
assert.ok(env.ARIA_PREVIOUS,'Set ARIA_PREVIOUS to an extracted 2.4.0 plugin');
env.ARIA_PREVIOUS=resolve(env.ARIA_PREVIOUS);
const tmp=mkdtempSync(join(tmpdir(),'aria-300-gate-'));
try{
 const dest=join(tmp,'build'),cwd=join(dest,'payload');
 execFileSync('pwsh',['-NoProfile','-NonInteractive','-File','tests/packaging/check.ps1','-Destination',dest],{env,stdio:'inherit'});
 const digest=createHash('sha256').update(readFileSync(join(dest,'aria-3.0.0.zip'))).digest('hex');
 const actions=['rebuild-and-verify','sha256-'+digest];
 for(const p of ['.codex-plugin/plugin.json','.claude-plugin/plugin.json','package.json']){
   assert.equal(JSON.parse(readFileSync(join(cwd,p))).version,'3.0.0');
 }
 const tests=readdirSync('tests',{recursive:true}).filter(p=>p.endsWith('.test.mjs')).sort();
 assert.equal(tests.length,11);
 // Only inject the test harness. Every relative runtime import now resolves inside the ZIP.
 for(const p of tests)cpSync(join('tests',p),join(cwd,'tests',p),{force:false,errorOnExist:true});
 const result=spawnSync(process.execPath,['--test','--test-concurrency=3','--test-reporter=tap',...tests.map(p=>join('tests',p))],
  {cwd,env,encoding:'utf8',timeout:270000});
 if(result.error)throw result.error;
 process.stdout.write(result.stdout);process.stderr.write(result.stderr);
 assert.equal(result.status,0);
 const value=key=>Number(result.stdout.match(new RegExp('^# '+key+' (\\d+)\\r?$','m'))?.[1]);
 for(const key of ['fail','cancelled','skipped','todo'])assert.equal(value(key),0,key);
 assert.equal(value('tests'),107);
 assert.equal(value('pass'),107);
 actions.push('test-extracted-zip');
 if(process.env.ARIA_PROJECT_REPORT_PATH)writeFileSync(process.env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
  schema_version:1,verification_id:process.env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:process.env.ARIA_PROJECT_CANDIDATE_DIGEST,
  cases:[{id:'installed',status:'passed',actual:String(value('pass')),actions}]
 }));
}finally{rmSync(tmp,{force:true,recursive:true})}
