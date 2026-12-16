import { spawnSync } from 'node:child_process';
import {originalCalls,sessionRows,withinChallenge,checkReply} from './delegation-evidence.mjs';
import {boundScope,verifyDirect,verifyEnvelope,verifyTiming,checkFirstTurnControls} from './direct-delivery.mjs';
import {missionGui,replayGui} from '../packaging/gui-check.mjs';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import assert from 'node:assert/strict';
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
// Opt in by naming the local transcript files explicitly. Never scan
// the user's history or publish transcripts, project IDs or prompt text.
function appEvidence(input) {
  const live=JSON.parse(input);
  const {parent,children,plugin,hooks,home,gui,nonce,started,finished}=live;
  assert.equal(realpathSync(home),realpathSync(env.CODEX_HOME));
  const guiProof=missionGui(live,env);
  for(const name of ['codex-memory.mjs','codex-hooks.json','memory.mjs']){
    const relative='skills/using-aria/scripts/'+name;
    assert.ok(readFileSync(join(plugin,relative)).equals(readFileSync(relative)));
  }
  const read=path=>sessionRows(home,path);
  assert.throws(()=>read(file),/Outside Codex sessions/);
  const log=read(parent);
  const byChild=originalCalls(log,nonce);
  const meta=log.find(r=>r.type==='session_meta').payload;
  assert.equal(realpathSync(parent),realpathSync(env.ARIA_OPERATOR_LOG));
  verifyDirect(log,byChild,{...boundScope(home,realpathSync(meta.cwd),env),nonce,start:started,end:finished});
  const origin=meta.id;
  assert.equal(meta.originator,'Codex Desktop');
  // hooks/list collected in the same profile and working folder. Reject any
  // competing registration, including the former standalone --delegate.
  const {inventory}=guiProof;
  assert.equal(realpathSync(inventory.cwd),realpathSync(meta.cwd));
  assert.deepEqual(inventory.errors,[]);
  assert.ok(!existsSync(join(home,'hooks.json')));
  const handlers=inventory.hooks.filter(h=>h.eventName==='preToolUse');
  assert.equal(handlers.length,1);
  const [handler]=handlers;
  assert.equal(handler.source,'plugin');
  assert.equal(handler.pluginId,'aria@aria-dev');
  assert.equal(handler.trustStatus,'trusted');
  assert.equal(handler.enabled,true);
  assert.equal(handler.sourcePath,join(plugin,'skills/using-aria/scripts/codex-hooks.json'));
  const [group]=JSON.parse(readFileSync(handler.sourcePath,'utf8')).hooks.PreToolUse;
  assert.equal(handler.command,group.hooks[0].command);
  assert.equal(handler.matcher,'^mcp__codex_app__create_thread$');
  assert.ok(!handler.command.includes('--delegate'));
  const ordinary=read(gui);
  checkFirstTurnControls(ordinary,false,guiProof.preamble);
  assert.equal(ordinary.fingerprint,guiProof.fingerprint);
  const regular=ordinary.find(r=>r.type==='session_meta').payload;
  assert.notEqual(regular.id,origin);
  assert.equal(regular.originator,meta.originator);
  assert.equal(regular.cwd,meta.cwd);
  const chat=ordinary.filter(r=>r.type==='response_item').map(r=>r.payload);
  const answer=chat.findIndex(i=>i.role==='assistant');
  const start=chat.findIndex(i=>i.role==='developer' && i.content?.[0]?.text?.startsWith('A.R.I.A 3.3.1 / automatic memory.mjs context.'));
  const user=chat.slice(0,start).findLastIndex(i=>i.role==='user' && i.content?.[0]?.text);
  assert.ok(user>=0 && start>user && answer>start);
  const originalQuestion=chat[user].content[0].text;
  const replay=replayGui(guiProof,originalQuestion,regular.cwd,
    {...process.env,CODEX_HOME:home,PLUGIN_ROOT:plugin});
  assert.equal(chat[start].content[0].text.trim(),replay.trim());
  assert.ok(!chat.slice(0,answer).some(i=>i.type.includes('call')));
  const recovered=chat[start].content[0].text.trim().match(/\ntask ([\w.-]+@\d+) stale$/);
  assert.ok(recovered && !chat[user].content[0].text.includes(recovered[1].split('@')[0]));
  assert.doesNotMatch(chat[user].content[0].text,/aria|a\.r\.i\.a|\bstale\b/i);
  const validateReply=(message,record,status)=>{
    assert.equal(message.content.length,1);
    checkReply(message.content[0].text,record,status);
  };
  validateReply(chat[answer],recovered[1],'stale');
  const calls=log.filter(r=>r.type==='event_msg' && r.payload.type==='item_completed')
    .map(r=>r.payload.item).filter(i=>i.type==='McpToolCall' && i.tool==='create_thread' &&
      i.server==='codex_app' && i.status==='completed' && i.arguments.target.environment.type==='local');
  const outcomes=new Set();
  const actions=['profile-bound-gui','rejected-external-log'];
  assert.equal(children.length,3);
  for(const path of children){
    const rows=read(path);
    checkFirstTurnControls(rows,true,guiProof.preamble);
    const id=rows[0].payload.id;
    assert.equal(realpathSync(rows[0].payload.cwd),realpathSync(meta.cwd));
    assert.ok(id!==regular.id&&id!==origin);
    const call=calls.find(i=>JSON.parse(i.result.content[0].text).threadId===id);
    assert.ok(call);
    const prompt=call.arguments.prompt;
    const {before,applied}=byChild.get(id);
    assert.deepEqual(applied,call.arguments);
    const parts=prompt.split('\n\n[Project checkpoint snapshot]\n');
    assert.equal(parts.length,2);
    const [original,block]=parts;
    assert.equal(before.prompt,original);
    const match=block.match(/\n(task|decision) ([\w.-]+@\d+) (ready|stale|active)$/);
    assert.ok(match);
    const [,kind,record,status]=match;
    const job=original.match(/^Проект `(\.acceptance-work\/(delivery|inventory|report)-[a-f0-9]+)`\./);
    assert.ok(job);
    assert.deepEqual([kind,status],{delivery:['task','ready'],inventory:['task','stale'],report:['decision','active']}[job[2]]);
    if(status==='stale'){
      assert.equal(record,recovered[1]);
      assert.ok(chat[user].content[0].text.includes(job[1]));
      assert.ok(chat[start].content[0].text.includes('Root (data): '+JSON.stringify(realpathSync(join(meta.cwd,job[1])))+'\n'));
    }
    assert.ok(statSync(handler.sourcePath).mtimeMs<=Date.parse(rows[0].timestamp));
    // Replay the original arguments through the only installed handler. The
    // completed App call must have exactly the resulting arguments.
    const request={hook_event_name:'PreToolUse',cwd:meta.cwd,tool_name:'mcp__codex_app__create_thread',
      tool_input:before};
    const output=spawnSync(handler.command,{shell:true,cwd:meta.cwd,encoding:'utf8',
      input:JSON.stringify(request),timeout:12000,env:{...process.env,CODEX_HOME:home,PLUGIN_ROOT:plugin}});
    assert.equal(output.status,0);
    assert.deepEqual(JSON.parse(output.stdout).hookSpecificOutput.updatedInput,call.arguments);
    const source=log.find(r=>r.type==='response_item' && r.payload.type==='custom_tool_call' &&
      r.payload.input.includes('mcp__codex_app__create_thread') && r.payload.input.includes(original));
    assert.ok(source && !source.payload.input.includes('[Project checkpoint snapshot]') &&
      !source.payload.input.includes(record.split('@')[0]));
    const responses=rows.filter(r=>r.type==='response_item');
    const items=responses.map(r=>r.payload);
    const receipt=items.findIndex(i=>i.type==='function_call_output' && i.name==='create_thread');
    const first=items.findIndex(i=>i.role==='assistant');
    assert.ok(receipt>=0 && first>receipt && !items.slice(0,first).some(i=>i.type.endsWith('_call')));
    assert.equal(items.slice(0,first).filter(i=>i.type==='function_call_output'&&i.name==='create_thread').length,1);
    const envelope={calls:byChild,childId:id,origin,event:call,receipt:items[receipt]};
    verifyEnvelope(envelope);
    assert.throws(()=>verifyEnvelope({...envelope,event:{...call,id:'wrong-call'}}));
    assert.throws(()=>verifyEnvelope({...envelope,receipt:{...items[receipt],namespace:'other'}}));
    assert.throws(()=>verifyEnvelope({...envelope,receipt:{...items[receipt],output:items[receipt].output+' forged'}}));
    assert.throws(()=>verifyEnvelope({...envelope,origin:'wrong-origin'}));
    assert.ok(!items.slice(receipt+1,first).some(i=>i.role==='user'||i.type.endsWith('_call_output')));
    const creation=log.find(r=>r.type==='event_msg'&&r.payload.type==='item_completed'&&r.payload.item===call);
    assert.ok(creation&&creation.payload.item.id===byChild.get(id).callId);
    const check=(delivery,answer,opened=rows[0])=>verifyTiming(started,finished,source,creation,opened,delivery,answer);
    check(responses[receipt],responses[first]);
    const early={timestamp:new Date(creation.payload.started_at_ms-1).toISOString()};
    withinChallenge(started,finished,source,early);
    assert.throws(()=>check(early,early,early),/out of challenge/);
    assert.throws(()=>check(early,responses[first]),/out of challenge/);
    assert.throws(()=>check(responses[receipt],early),/out of challenge/);
    const late={timestamp:new Date(finished+1).toISOString()};
    assert.throws(()=>check(late,responses[first]),/out of challenge/);
    assert.throws(()=>check(responses[receipt],late),/out of challenge/);
    validateReply(items[first],record,status);
    outcomes.add(status);
    actions.push('codex-app-delivery-'+status+'-'+rows.fingerprint.slice(0,12));
  }
  assert.equal(outcomes.size,3);
  actions.push('verified-full-child-envelopes-and-call-bindings');
  actions.push('verified-individual-creation-windows','rejected-in-batch-pre-creation-replies');
  actions.push('exact-gui-and-child-record-status-pairs','rejected-negations-and-contradictory-replies');
  actions.push('verified-receipt-and-first-reply-window','rejected-late-deliveries-and-replies');
  actions.push('codex-desktop-sole-trusted-plugin-replay','ordinary-user-prompt-before-tools');
  actions.push('rejected-event-only-tools-gui-and-children','matched-desktop-and-model-first-replies');
  actions.push('rejected-early-hints-gui-and-children');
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
