import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const plugin = process.env.ARIA_TEST_PLUGIN || fileURLToPath(new URL('../../', import.meta.url));
const json = file => JSON.parse(readFileSync(join(plugin,file),'utf8'));
const cli = join(plugin,'skills/using-aria/scripts/memory.mjs');
function project(t) {
  const parent = mkdtempSync(join(tmpdir(),'codex check '));
  t.after(()=>rmSync(parent,{recursive:true,force:true}));
  const root = join(parent,'проект 1');
  mkdirSync(root);
  execFileSync('git',['init','-q'],{cwd:root});
  const run = (action,data)=>execFileSync(process.execPath,[cli,action],{cwd:root,input:JSON.stringify(data)});
  const dir = join(root,'docs/aria/memory');
  const spec = join(root,'spec');
  function seed() {
    writeFileSync(spec,'ok');
    run('approve',{id:'DR7',topic:'local',key:'format',value:'CSV',reason:'PRIVATE_REASON',approval:'owner'});
    run('checkpoint',{id:'T73',topic:'local',expectedRevision:0,stage:'initial',next:'PRIVATE_NEXT',confirmation:'accepted',files:['spec']});
  }
  return {parent,root,dir,spec,seed,run};
}

// Exercise the shipped registration and command, including paths containing spaces.
function hook(cwd,prompt,env={}) {
  const event = prompt === undefined ? 'SessionStart' : 'UserPromptSubmit';
  const config=json('.codex-plugin/plugin.json').hooks;
  assert.equal(typeof config,'string','Expected a dedicated Codex hook file');
  const groups=json(config).hooks[event];
  const handlers=groups.filter(g=>!g.matcher || new RegExp(g.matcher).test('startup')).flatMap(g=>g.hooks);
  assert.equal(handlers.length,1);
  const h=handlers[0];
  assert.equal(h.type,'command');
  const result=spawnSync(process.platform==='win32' && h.commandWindows || h.command,{
    shell:true,cwd,env:{...process.env,PLUGIN_ROOT:plugin,...env},encoding:'utf8',timeout:15000,
    input:JSON.stringify({cwd,hook_event_name:event,source:'startup',prompt})
  });
  assert.equal(result.status,0,result.stderr || String(result.error));
  if(!result.stdout.trim()) return '';
  const out=JSON.parse(result.stdout);
  assert.notEqual(out.continue,false);
  const info=out.hookSpecificOutput;
  assert.equal(info.hookEventName,event);
  return info.additionalContext;
}
test('startup invokes installed memory on a subdirectory, filters prose and leaves evidence untouched',t=>{
  const p=project(t); p.seed();
  const sub=join(p.root,'nested'); mkdirSync(sub);
  const before=()=>readdirSync(p.dir).map(name=>readFileSync(join(p.dir,name),'utf8'));
  const original=before();
  const context=hook(sub,undefined,{GIT_DIR:p.parent});
  for(const re of [/DR7/,/T73/,/ready/,/context/,/resume/,/2\.3\.0/]) assert.match(context,re);
  assert.doesNotMatch(context,/PRIVATE_|CSV/);
  assert.deepEqual(before(),original);
  assert.equal(hook(p.root,'Continue'), '');
});
test('active claims reach startup context without leaking worker or baseline details',t=>{
  const p=project(t); p.seed();
  const value={id:'CLAIM',expectedRevision:0,topic:'local',scope:['build'],inputs:['spec']};
  execFileSync(process.execPath,[cli,'start'],{cwd:p.root,input:JSON.stringify(value),
    env:{...process.env,ARIA_AGENT_ID:'unique-worker-id'}});
  const info=hook(p.root);
  assert.match(info,/CLAIM@1 active/);
  assert.doesNotMatch(info,/unique-worker-id|baseline|PRIVATE_/);
});
test('no Git or no journal is silent and creates no files',t=>{
  const p=project(t);
  assert.equal(hook(p.parent),'');
  assert.equal(hook(p.root),'');
  assert.ok(!existsSync(join(p.root,'docs')));
});
test('file changes invalidate the checkpoint and cannot authorize completion',t=>{
  const p=project(t); p.seed(); writeFileSync(p.spec,'different');
  const info=hook(p.root);
  assert.match(info,/stale/);
  assert.doesNotMatch(info,/PRIVATE_NEXT/);
});
test('new decision revokes stale evidence and excludes completed tasks',t=>{
  const p=project(t); p.seed();
  p.run('checkpoint',{id:'T74',topic:'local',expectedRevision:0,stage:'initial',next:'x',confirmation:'ok',files:['spec']});
  p.run('done',{id:'T74',expectedRevision:1,confirmation:'accepted',approval:{by:'Owner',reference:'fixture 74',decision:'accept'}});
  p.run('replace',{id:'DR7',expectedRevision:1,value:'PDF',reason:'changed',approval:'approved'});
  const info=hook(p.root);
  assert.match(info,/stale/); assert.doesNotMatch(info,/T74/);
});
test('corrupt journal explicitly warns without emitting records or taking over the session',t=>{
  const p=project(t); p.seed(); writeFileSync(join(p.dir,'00000001.json'),'PRIVATE_CORRUPT');
  const info=hook(p.root);
  assert.match(info,/unavailable/i); assert.doesNotMatch(info,/PRIVATE_|ready/);
});
test('prompt selects one explicit child repo, rejects ambiguous, escaped and linked paths',t=>{
  const p=project(t); p.seed();
  const prompt='Продолжи в `проект 1`. Ничего не меняй.';
  assert.match(hook(p.parent,prompt),/T73/);
  assert.match(hook(p.parent,'Work in `'+p.root+'`'),/T73/);
  assert.equal(hook(p.parent,'Continue'),'');
  assert.equal(hook(p.parent,'Try `../проект 1`'),'');
  const other=join(p.parent,'other'); mkdirSync(other);
  execFileSync('git',['init','-q'],{cwd:other});
  assert.equal(hook(p.parent,prompt+' Or `other`'),'');
  assert.equal(hook(other,'Use `'+p.root+'`'),'');
  symlinkSync(p.root,join(p.parent,'alias'),'junction');
  assert.equal(hook(p.parent,'Use `alias`'),'');
});
test('large journals give a bounded summary and state that results were omitted',t=>{
  const p=project(t);
  for(let i=0;i<5;i++) p.run('approve',{id:'D'+i+'x'.repeat(1200),topic:'t',key:'k'+i,value:'v',reason:'r',approval:'a'});
  const info=hook(p.root);
  assert.ok(Buffer.byteLength(info)<=4000); assert.match(info,/omitted/);
});

test('startup passes only a compact summary even if decision values exceed 8 MiB together',t=>{
  const p=project(t);
  for(let i=0;i<10;i++) p.run('approve',{id:'BIG'+i,topic:'big',key:'k'+i,value:'PRIVATE'.repeat(130000),reason:'r',approval:'a'});
  const info=hook(p.root);
  assert.match(info,/BIG9@1 active/); assert.doesNotMatch(info,/PRIVATE|unavailable/);
  const compact=execFileSync(process.execPath,[cli,'context','--summary'],{cwd:p.root,encoding:'utf8'});
  assert.ok(Buffer.byteLength(compact)<4000);
  assert.doesNotMatch(compact,/PRIVATE|approval|reason/);
});
