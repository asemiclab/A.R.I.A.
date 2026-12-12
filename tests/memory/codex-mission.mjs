import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
const file=fileURLToPath(new URL('codex.test.mjs',import.meta.url));
const testEnv=Object.fromEntries(Object.entries(process.env).filter(([k])=>k.toUpperCase()!=='ARIA_TEST_PLUGIN'));
function run(bin,args,env) {
  const result=spawnSync(bin,args,{cwd:fileURLToPath(new URL('../../',import.meta.url)),
    env,stdio:'inherit',timeout:90000});
  if(result.error) throw result.error;
  return result.status===0;
}
function checkPackage() {
  const out=mkdtempSync(join(tmpdir(),'aria build '));
  const plugin=join(out,'installed');
  try {
    const build=`
      $ErrorActionPreference='Stop'
      & ./scripts/package-local.ps1 -OutputDirectory $env:ARIA_BUILD
      $zip=Get-Item -Path (Join-Path $env:ARIA_BUILD 'aria-*.zip')
      [IO.Compression.ZipFile]::ExtractToDirectory($zip.FullName,$env:ARIA_TEST_PLUGIN)
      foreach ($line in (Get-Content -LiteralPath (Join-Path $env:ARIA_TEST_PLUGIN 'SHA256SUMS'))) {
        if ($line -cnotmatch '^([a-f0-9]{64})  (.+)$') { throw 'Malformed checksum' }
        $path=Join-Path $env:ARIA_TEST_PLUGIN $Matches[2]
        if ((Get-FileHash -LiteralPath $path).Hash -ne $Matches[1]) { throw 'Checksum mismatch' }
      }`;
    const packaged={...testEnv,ARIA_BUILD:out,ARIA_TEST_PLUGIN:plugin};
    return run('pwsh',['-NoProfile','-NonInteractive','-Command',build],packaged) &&
      run(process.execPath,['--test',file],packaged);
  } finally { rmSync(out,{recursive:true,force:true}); }
}
const env=process.env;
const ok=run(process.execPath,['--test',file],testEnv) && checkPackage();
if(env.ARIA_PROJECT_REPORT_PATH) writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
  schema_version:1,verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
  cases:[{id:'runtime',status:ok?'passed':'failed',actual:ok?'pass':'fail',actions:['test-run']}]
}));
process.exitCode=ok?0:1;
