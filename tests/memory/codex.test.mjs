import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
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

// Include evidence, new directories and Git metadata, not just journal records.
function snapshot(root) {
  return readdirSync(root,{recursive:true,withFileTypes:true}).map(entry=>{
    const file=join(entry.parentPath||entry.path,entry.name);
    return [file,entry.isFile()?readFileSync(file).toString('base64'):null];
  }).sort(([a],[b])=>a.localeCompare(b));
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
function delegate(p, changes={}, extra={}, args=[]) {
  const tool_input={prompt:'Продолжи в `проект 1`.',title:'Delivery',
    target:{type:'project',projectId:'local-example',environment:{type:'local'}},...changes};
  const input={hook_event_name:'PreToolUse',cwd:p.parent,tool_name:'mcp__codex_app__create_thread',tool_input,...extra};
  const result=spawnSync(process.execPath,[join(plugin,'skills/using-aria/scripts/codex-memory.mjs'),
    '--delegate','local-example',p.parent,...args],{cwd:p.parent,input:JSON.stringify(input),encoding:'utf8',timeout:15000});
  assert.equal(result.status,0,result.stderr||String(result.error));
  if (!result.stdout.trim()) return null;
  const out=JSON.parse(result.stdout).hookSpecificOutput;
  assert.equal(out.hookEventName,'PreToolUse');
  if (out.updatedInput) {
    assert.equal(out.permissionDecision,'allow');
    assert.deepEqual({...out.updatedInput,prompt:tool_input.prompt},tool_input);
    assert.ok(out.updatedInput.prompt.startsWith(tool_input.prompt));
  }
  return out;
}

test('binding refuses a profile inside its workspace, including through a junction',t=>{
  const p=project(t); p.seed();
  const home=join(p.root,'.codex');mkdirSync(home);
  const sub=join(p.root,'src');mkdirSync(sub);
  const link=join(p.parent,'alias');symlinkSync(home,link,'junction');
  const orig=snapshot(p.root);
  for(const [cwd,path] of [[sub,home],[sub,link],[p.root,p.root],[p.root,home],[p.root,link]]){
    for(const args of [['--bind','inside'],['--unbind']]){
      const r=spawnSync(process.execPath,[join(plugin,'skills/using-aria/scripts/codex-memory.mjs'),...args],
        {env:{...process.env,CODEX_HOME:path},cwd,encoding:'utf8'});
      assert.equal(r.status,1);
      assert.match(r.stderr,/outside the workspace/);
      assert.deepEqual(snapshot(p.root),orig);
    }
  }
});

test('plugin binding survives relocation and does not change the workspace or user hooks',t=>{
  const p=project(t); p.seed();
  const second=join(p.parent,'second');
  execFileSync('git',['init','-q',second]);
  execFileSync(process.execPath,[cli,'approve'],{cwd:second,input:JSON.stringify({
    id:'OTHER42',topic:'local',key:'format',value:'JSON',reason:'second',approval:'fixture'
  })});
  assert.match(hook(second),/OTHER42@1 active/);
  const before=snapshot(p.parent);
  const home=mkdtempSync(join(tmpdir(),'codex профиль '));
  t.after(()=>rmSync(home,{recursive:true,force:true}));
  const hooks=join(home,'hooks.json');
  writeFileSync(hooks,'{"hooks":{}}');
  const config=json(json('.codex-plugin/plugin.json').hooks).hooks;
  assert.equal(config.PreToolUse?.length,1);
  const group=config.PreToolUse[0];
  assert.equal(group.matcher,'^mcp__codex_app__create_thread$');
  const cmd=group.hooks[0].command;
  const env={...process.env,CODEX_HOME:home,PLUGIN_ROOT:plugin};
  const target={type:'project',projectId:'local-example',environment:{type:'local'}};
  function invoke(dest=target,prompt='`проект 1`',cwd=p.parent) {
    const request={cwd,hook_event_name:'PreToolUse',tool_name:'mcp__codex_app__create_thread',
      tool_input:{target:dest,prompt}};
    const raw=execFileSync(cmd,{shell:true,env,cwd,input:JSON.stringify(request),encoding:'utf8'});
    return raw.trim()?JSON.parse(raw).hookSpecificOutput.updatedInput.prompt:'';
  }
  function manage(...args) {
    return spawnSync(process.execPath,[join(env.PLUGIN_ROOT,'skills/using-aria/scripts/codex-memory.mjs'),...args],
      {env,cwd:p.parent,input:'',encoding:'utf8'});
  }
  assert.equal(invoke(),'');
  assert.equal(manage('--status').stdout.trim(),'unbound');
  assert.notEqual(manage('--bind','bad/path').status,0);
  assert.equal(manage('--bind',target.projectId).status,0);
  assert.equal(invoke(target,'`second`'),'');
  assert.equal(invoke(),'');
  assert.equal(manage('--unbind').status,0);
  assert.notEqual(manage('--bind',target.projectId,'../outside').status,0);
  assert.equal(manage('--bind',target.projectId,'проект 1').status,0);
  assert.equal(manage('--bind',target.projectId,'проект 1').status,0);
  assert.notEqual(manage('--bind',target.projectId,'second').status,0);
  assert.equal(invoke(target,'`second`'),'');
  assert.notEqual(manage('--bind','other').status,0);
  assert.equal(manage('--status').stdout.trim(),target.projectId);
  assert.match(invoke(),/T73@1 ready/);
  assert.equal(invoke({...target,projectId:'other'}),'');
  assert.equal(invoke({...target,environment:{type:'remote'}}),'');
  assert.equal(invoke(target,'`проект 1` or `../secret`'),'');
  for(const prompt of ['Continue in `проект 1` or services/orders',
    'services/orders or `проект 1`','`проект 1` или second','second or `проект 1`',
    'Сравни `проект 1` с services\\orders','`проект 1` и ../second']){
    assert.equal(invoke(target,prompt),'',prompt);
    assert.equal(hook(p.parent,prompt),'',prompt);
  }
  assert.equal(invoke(target,'Continue',p.root),'');
  env.PLUGIN_ROOT=join(home,'plugin vNext');
  for(const scripts of ['skills/using-aria/scripts','skills/verification-before-completion/scripts']){
    cpSync(join(plugin,scripts),join(env.PLUGIN_ROOT,scripts),{recursive:true});
  }
  assert.match(invoke(),/DR7@1 active/);
  assert.equal(manage('--unbind').status,0);
  assert.equal(manage('--bind',target.projectId,'second').status,0);
  assert.match(invoke(target,'`second`'),/OTHER42@1 active/);
  assert.equal(invoke(),'');
  assert.equal(manage('--unbind').status,0);
  assert.equal(invoke(),'');
  assert.equal(manage('--status').stdout.trim(),'unbound');
  assert.equal(readFileSync(hooks,'utf8'),'{"hooks":{}}');
  // The installed PreToolUse command must also support a workspace that is
  // itself a Git repository, with no child path or legacy --delegate flag.
  const rootCommand=([action,...args])=>execFileSync(process.execPath,[
    join(env.PLUGIN_ROOT,'skills/using-aria/scripts/codex-memory.mjs'),action,...args
  ],{cwd:p.root,env,encoding:'utf8'}).trim();
  assert.equal(rootCommand(['--bind',target.projectId]),target.projectId);
  const direct=invoke(target,'Continue',p.root);
  assert.match(direct,/T73@1 ready/);
  assert.match(direct,/DR7@1 active/);
  assert.doesNotMatch(direct,/OTHER42|PRIVATE_/);
  assert.equal(invoke({...target,projectId:'other'},'Continue',p.root),'');
  assert.equal(invoke(target,'Continue in services/orders',p.root),'');
  assert.equal(rootCommand(['--unbind']),'unbound');
  assert.equal(invoke(target,'Continue',p.root),'');
  assert.deepEqual(snapshot(p.parent),before);
});

test('delegation passes fresh IDs to the correct local project, preserves arguments and checks evidence again',t=>{
  const p=project(t); p.seed();
  const before=()=>snapshot(p.parent);
  const original=before();
  const first=delegate(p,{}, {},[cli]);
  assert.ok(first?.updatedInput,'Missing delegated snapshot');
  const text=first.updatedInput.prompt;
  assert.match(text,/T73@1 ready/);
  assert.match(text,/DR7@1 active/);
  assert.doesNotMatch(text,/PRIVATE_|CSV|owner|memory\.mjs|A\.R\.I\.A/i);
  assert.ok(!text.includes(p.parent));
  assert.equal(delegate(p,{prompt:text}),null);
  assert.deepEqual(before(),original);
  writeFileSync(p.spec,'changed');
  const changed=before();
  assert.match(delegate(p).updatedInput.prompt,/T73@1 stale/);
  assert.deepEqual(before(),changed);
  writeFileSync(join(p.dir,'00000001.json'),'PRIVATE_CORRUPT');
  const corrupt=before();
  const error=delegate(p);
  assert.deepEqual(before(),corrupt);
  assert.match(error.updatedInput.prompt,/unavailable/);
  assert.doesNotMatch(error.updatedInput.prompt,/T73|DR7|PRIVATE_/);
});

test('delegation ignores unrelated tools, foreign targets, missing journals and ambiguous paths',t=>{
  const p=project(t);
  assert.equal(delegate(p),null);
  p.seed();
  for(const extra of [{tool_name:'mcp__other__create_thread'},{cwd:p.root},{hook_event_name:'PostToolUse'}])
    assert.equal(delegate(p,{},extra),null);
  for(const target of [{type:'projectless'},{type:'project',projectId:'other',environment:{type:'local'}},
    {type:'project',projectId:'local-example',environment:{type:'worktree'}}])
    assert.equal(delegate(p,{target}),null);
  const other=join(p.parent,'other');mkdirSync(other);execFileSync('git',['init','-q'],{cwd:other});
  for(const prompt of ['Continue','`../проект 1`','`проект 1` or `other`'])
    assert.equal(delegate(p,{prompt}),null);
  symlinkSync(p.root,join(p.parent,'linked'),'junction');
  assert.equal(delegate(p,{prompt:'`linked`'}),null);
});

test('direct workspace accepts an ordinary Git root but skips a linked .git',t=>{
  const p=project(t); p.seed();
  const direct={...p,parent:p.root};
  assert.match(delegate(direct,{prompt:'Continue'}).updatedInput.prompt,/T73@1 ready/);
  const dir=join(p.root,'.git'),other=join(p.parent,'repo-meta');
  renameSync(dir,other);
  symlinkSync(other,dir,'junction');
  assert.equal(delegate(direct,{prompt:'Continue'}),null);
  assert.equal(delegate(p),null);
  assert.equal(hook(p.root),'');
});

test('one valid child does not excuse an unsafe or unresolved alternative',t=>{
  const p=project(t); p.seed();
  symlinkSync(p.root,join(p.parent,'linked'),'junction');
  const before=snapshot(p.root);
  for(const name of ['../outside','linked','missing',p.parent,'//host/share','too?bad']){
    const prompt='`проект 1` or `'+name+'`';
    assert.equal(delegate(p,{prompt}),null,name);
    assert.equal(hook(p.parent,prompt),'',name);
  }
  assert.deepEqual(snapshot(p.root),before);
});

test('startup invokes installed memory on a subdirectory, filters prose and leaves evidence untouched',t=>{
  const p=project(t); p.seed();
  const sub=join(p.root,'nested'); mkdirSync(sub);
  const before=()=>snapshot(p.parent);
  const original=before();
  const context=hook(sub,undefined,{GIT_DIR:p.parent});
  for(const re of [/DR7/,/T73/,/ready/,/context/,/resume/,/2\.4\.0/]) assert.match(context,re);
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
