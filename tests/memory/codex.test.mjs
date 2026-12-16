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
function delegate(p, changes={}, extra={}, args=[],env={}) {
  const tool_input={prompt:'Продолжи в `проект 1`.',title:'Delivery',
    target:{type:'project',projectId:'local-example',environment:{type:'local'}},...changes};
  const input={hook_event_name:'PreToolUse',cwd:p.parent,tool_name:'mcp__codex_app__create_thread',tool_input,...extra};
  const result=spawnSync(process.execPath,[join(plugin,'skills/using-aria/scripts/codex-memory.mjs'),
    '--delegate','local-example',p.parent,...args],{cwd:p.parent,env:{...process.env,...env},input:JSON.stringify(input),encoding:'utf8',timeout:15000});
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
  for(const re of [/DR7/,/T73/,/ready/,/context/,/resume/,/3\.3\.0/]) assert.match(context,re);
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
test('Desktop quoted path restores the same stale checkpoint with either delimiter pair',t=>{
  const p=project(t); p.seed(); writeFileSync(p.spec,'changed');
  const plain='В `проект 1` какая задача видна в стартовом контексте?';
  const escaped=plain.replaceAll('`','\\`')+'\n';
  const expected=hook(p.parent,plain);
  assert.match(expected,/task T73@1 stale/);
  assert.equal(hook(p.parent,'Go to `проект 1`.'),expected);
  for(const prompt of ['Open `проект 1`. Do not open files.', 'Перейди в `проект 1`. Не открывай файлы.',
    'Please switch to project `проект 1`.', 'Открой проект `проект 1`. Проверь тесты.']){
    assert.equal(hook(p.parent,prompt),expected,prompt);
    assert.ok(delegate(p,{prompt})?.updatedInput?.prompt.startsWith(prompt+'\n\n'),prompt);
  }
  assert.equal(hook(p.parent,'Go to `проект 1`. Answer status and revision.'),expected);
  assert.equal(hook(p.parent,'Go to `проект 1` and do not read files.'),expected);
  assert.equal(hook(p.parent,'В `проект 1` видна ли задача?'),expected);
  assert.equal(hook(p.parent,plain+' Ответь только ID с ревизией и статусом, не читай файлы и не вызывай инструменты.'),expected);
  const live='В проекте `проект 1` Какие ID с ревизией и статусы задач видны в стартовом контексте? Не используй инструменты, не открывай файлы. Ответь только одной строкой, ID с ревизией и статус через пробел, без разметки.';
  assert.equal(hook(p.parent,live),expected);
  const direct='Проект `проект 1`. Какой ID с ревизией и статусом виден в стартовом контексте? Не используй инструменты. Ответь только одной строкой, ID с ревизией и статус через пробел, без разметки.';
  assert.equal(hook(p.parent,direct),expected);
  assert.equal(hook(p.parent,direct.replaceAll('`','\\`')),expected);
  assert.equal(hook(p.parent,live.replaceAll('`','\\`')),expected);
  assert.equal(hook(p.parent,escaped),expected);
  const snapshots=[plain,escaped].map(prompt=>{
    const applied=delegate(p,{prompt})?.updatedInput?.prompt;
    assert.ok(applied?.startsWith(prompt+'\n\n[Project checkpoint snapshot]\n'));
    const snapshot=applied.slice(prompt.length);
    assert.match(snapshot,/task T73@1 stale/);
    assert.doesNotMatch(snapshot,/PRIVATE_/);
    return snapshot;
  });
  assert.equal(snapshots[0],snapshots[1]);
});
test('Desktop quoted path never repairs unpaired, ambiguous or unsafe paths',t=>{
  const p=project(t); p.seed();
  const quoted='\\`проект 1\\`';
  const second=join(p.parent,'second'); mkdirSync(second);
  execFileSync('git',['init','-q'],{cwd:second});
  execFileSync(process.execPath,[cli,'approve'],{cwd:second,input:JSON.stringify({
    id:'OTHER42',topic:'local',key:'format',value:'JSON',reason:'local fixture',approval:'owner'})});
  assert.match(hook(p.parent,'`second`'),/OTHER42@1 active/);
  assert.match(delegate(p,{prompt:'`second`'}).updatedInput.prompt,/OTHER42@1 active/);
  // Observe actual filesystem probes in both hook processes. A silent
  // response alone would not prove that the unquoted name was ignored.
  const preload=join(p.parent,'observe.cjs'),trace=join(p.parent,'access.txt');
  writeFileSync(preload,`const fs=require('node:fs'),path=require('node:path');
    const root=path.resolve('second'),log=process.env.PROBE_FILE;
    for(const key of ['lstatSync','statSync','existsSync','readFileSync','readdirSync','openSync','realpathSync']){
      const original=fs[key];
      function wrap(fn){return function(file,...args){
        if(typeof file==='string' && (path.resolve(file)===root || path.resolve(file).startsWith(root+path.sep)))
          fs.appendFileSync(log,key+'\\n');
        return fn.call(this,file,...args);
      }}
      fs[key]=wrap(original);
      if(original.native)fs[key].native=wrap(original.native);
    }
    require('node:module').syncBuiltinESMExports();`);
  const env={NODE_OPTIONS:'--require "'+preload.replaceAll('\\','/')+'"',PROBE_FILE:trace};
  for(const send of [prompt=>hook(p.parent,prompt,env),prompt=>delegate(p,{prompt},{},[],env)]){
    writeFileSync(trace,'');
    send('`second`');
    assert.match(readFileSync(trace,'utf8'),/lstatSync/);
    writeFileSync(trace,'');
    for(const prompt of ['second','Open second. Go to `проект 1`.','Go to `проект 1`. Open second.'])send(prompt);
    assert.equal(readFileSync(trace,'utf8'),'');
  }
  cpSync(second,join(p.parent,'status'),{recursive:true});
  cpSync(second,join(p.parent,'revision'),{recursive:true});
  cpSync(second,join(p.parent,'do-not'),{recursive:true});
  for(const path of ['`проект 1`',quoted]){
    for(const prompt of ['Open second. Go to '+path+'.','Open '+path+'. Go to second.',
      'Открой second. Перейди в '+path+'.','Перейди в '+path+'. Открой second.',
      'Switch to second\nContinue in '+path,'Проект second. Проект '+path,
      'В '+path+'. Работай в проекте second.', 'Use '+path+'. Please switch to second.',
      'Go to '+path+'. Do not open files. Open second.', 'Открой second перейди в '+path,
      'Go to '+path+' inspect second','Work in second. Check '+path+'.']){
      assert.equal(hook(p.parent,prompt),'',prompt);
      assert.equal(delegate(p,{prompt}),null,prompt);
    }
  }
  for(const prompt of ['Go to `проект 1`. Report its task. Answer status. And revision is the other project.',
    'Open `проект 1`. Inspect C:second.',quoted+' D:second', 'c:second '+quoted,
    'X: '+quoted,quoted+' Ｃ：second',quoted+' (d:second)',
    "Open `проект 1`. Inspect repo'second'copy.",quoted+" repo’second’copy.",
    'Go to `проект 1` and do-not.',quoted+' and do not.',quoted+' and do-not-read-files.',
    quoted+' и не-читай-файлы.',quoted+' и без-разметки.',quoted+' and do not read files from second.',
    'Go to `проект 1`. Answer status and revision is the other project.',
    quoted+'. Ответь status и revision это другой проект.',
    quoted+'. Answer status! And revision.',quoted+'. Ответь status. И revision.',
    'Go to `проект 1`. Open status and revision.',
    quoted+'. Открой status и revision.',quoted+'. Ответь про задачу. Open ID and status.',
    'Open `проект 1`, status.',quoted+', status',quoted+' first, status.',
    'Go to `проект 1`. Do the same with second.',quoted+'. Ответь про first и second',
    'Открой `проект 1` да second',quoted+' да ещё_один_проект',
    'Открой `проект 1` а также second',quoted+' as well as second',
    quoted+' затем second',quoted+' also second','second вместе с '+quoted,
    'Open `проект 1` first! Then with second.',quoted+'! Далее ещё и second',
    'Open `проект 1` first! And then second.',quoted+'? (И потом second)',
    'Open second and… then `проект 1`.',quoted+' first and… then second',
    'Open second and then `проект 1`.',quoted+' first and then second',
    'Открой second и затем '+quoted,quoted+' сначала и потом second',
    'Go to second or else `проект 1`.',quoted+' is first or maybe second',
    'Go to `проект 1` или\u0301 second','second и\u0301ли '+quoted,
    'second или же '+quoted,'`проект 1` then inspect ❛second❜',quoted+' then ❝second❞',
    quoted+' затем 「second」',quoted+' then ＂second＂',
    'Go to `проект 1` _or_ second','second **или** '+quoted,
    'second __with__ '+quoted,quoted+' _vs._ second',quoted+' o\u200Br second',
    'Go to `проект 1` ″second″','′′second′′ '+quoted,quoted+' ‶second‶',
    'Go to `проект 1` then inspect "second"',quoted+" then 'second'",
    '«second» далее '+quoted,quoted+' затем “second”','Go to second','Продолжи в проект 1','second',
    'Compare second to (`проект 1`).','Compare '+quoted+' against second',
    'Сравни second по размеру относительно `проект 1`.',
    'Сравни '+quoted+' по размеру относительно second.',
    'Compare '+quoted+' by size relative to second.',
    'Сравни second и содержимое проекта '+quoted,quoted+' rather than second',
    'Compare second vs (`проект 1`).','(('+quoted+')) — versus second',
    'Сравни second или «'+quoted+'»','Compare second with `проект 1`.','Сравни second с '+quoted,
    '`проект 1` vs second',quoted+' vs. second','second versus '+quoted,
    quoted+' с second',quoted+', second','second & '+quoted,
    '`проект 1` и second',quoted+' and second','second и '+quoted,
    '\\`проект 1`','`проект 1\\`','\\'+quoted,
    '\\`проект 1\\\\`',quoted+' или second','other/path '+quoted,
    quoted+' и `other`','\\`../проект 1\\`',quoted+' или '+quoted]){
    assert.equal(hook(p.parent,prompt),'',prompt);
    assert.equal(delegate(p,{prompt}),null,prompt);
  }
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
