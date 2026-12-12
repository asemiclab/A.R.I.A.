import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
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
// Opt in by naming the four local transcript files explicitly. Never scan
// the user's history or publish transcripts, project IDs or prompt text.
function appEvidence(input) {
  const {parent,children,plugin}=JSON.parse(input);
  const hash=content=>createHash('sha256').update(content).digest('hex');
  for(const name of ['codex-memory.mjs','codex-hooks.json','memory.mjs']){
    const relative='skills/using-aria/scripts/'+name;
    assert.ok(readFileSync(join(plugin,relative)).equals(readFileSync(relative)));
  }
  const read=path=>readFileSync(path,'utf8').trim().split('\n').map(line=>JSON.parse(line));
  const log=read(parent);
  const origin=log.find(r=>r.type==='session_meta').payload.id;
  const calls=log.filter(r=>r.type==='event_msg' && r.payload.type==='item_completed')
    .map(r=>r.payload.item).filter(i=>i.type==='McpToolCall' && i.tool==='create_thread' &&
      i.server==='codex_app' && i.status==='completed' && i.arguments.target.environment.type==='local');
  const outcomes=new Set();
  const actions=[];
  assert.equal(children.length,3);
  for(const path of children){
    const rows=read(path);
    const id=rows.find(r=>r.type==='session_meta').payload.id;
    const call=calls.find(i=>JSON.parse(i.result.content[0].text).threadId===id);
    assert.ok(call);
    const prompt=call.arguments.prompt;
    const [original,block]=prompt.split('\n\n[Project checkpoint snapshot]\n');
    const match=block.match(/\n(?:task|decision) ([\w.-]+@\d+) (ready|stale|active)$/);
    assert.ok(match);
    const [,record,status]=match;
    const source=log.find(r=>r.type==='response_item' && r.payload.type==='custom_tool_call' &&
      r.payload.input.includes('mcp__codex_app__create_thread') && r.payload.input.includes(original));
    assert.ok(source && !source.payload.input.includes('[Project checkpoint snapshot]') &&
      !source.payload.input.includes(record.split('@')[0]));
    const items=rows.filter(r=>r.type==='response_item').map(r=>r.payload);
    const receipt=items.findIndex(i=>i.type==='function_call_output' && i.name==='create_thread' &&
      i.output.includes('<source_thread_id>'+origin+'</source_thread_id>') &&
      i.output.includes('<input>'+prompt+'</input>'));
    const first=items.findIndex(i=>i.role==='assistant');
    assert.ok(receipt>=0 && first>receipt && !items.slice(0,first).some(i=>i.type.endsWith('_call')));
    const reply=items[first].content[0].text;
    assert.ok(reply.includes(record) && reply.includes(status));
    outcomes.add(status);
    actions.push('codex-app-delivery-'+status+'-'+hash(readFileSync(path)).slice(0,12));
  }
  assert.equal(outcomes.size,3);
  return actions;
}
const actions=['test-run'];
const ok=run(process.execPath,['--test',file],testEnv) && checkPackage();
if(ok && env.ARIA_CODEX_LIVE) actions.push(...appEvidence(env.ARIA_CODEX_LIVE));
if(env.ARIA_PROJECT_REPORT_PATH) writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
  schema_version:1,verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
  cases:[{id:'runtime',status:ok?'passed':'failed',actual:ok?'pass':'fail',actions}]
}));
process.exitCode=ok?0:1;
