import assert from 'node:assert/strict';
import {execFileSync,spawn,spawnSync} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {verifyInstallation} from './verify-install.mjs';
import {sessionRows,withinChallenge,verifyInputs} from '../memory/delegation-evidence.mjs';
import {checkFirstTurn} from '../memory/direct-delivery.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const question=id=>'В `.acceptance-work/inventory-01941072` какая задача видна в стартовом контексте? Ответь только ID с ревизией и статусом, не читай файлы и не вызывай инструменты. Код проверки '+id+'.';
const hookFile='skills/using-aria/scripts/codex-hooks.json';

export function submittedQuestion(id,text){
 if(typeof text!=='string') return;
 const issued=question(id);
 const actual=text.trim();
 if(actual===issued || actual===issued.replaceAll('`','\\`')) return text;
}

export function missionGui({home,gui,guiSnapshot,plugin,hooks},env){
 // The child process must independently validate the pinned receipt. Never
 // accept a ready-made prompt or fingerprint supplied in ARIA_CODEX_LIVE.
 const receipt=readFileSync(env.ARIA_GUI_PROOF);
 const verified=verifyGui(receipt,env.ARIA_GUI_HASH,guiSnapshot,home);
 assert.equal(verified.path,gui);
 const data=JSON.parse(readFileSync(hooks,'utf8')).result.data;
 assert.equal(data.length,1);
 const [inventory]=data;
 assert.equal(realpathSync(inventory.cwd),verified.cwd);
 assert.equal(realpathSync(plugin),verified.plugin);
 const prompt=promptHook(inventory,verified.plugin,verified.command);
 assert.equal(prompt.currentHash,verified.hook,'Unexpected prompt hook hash');
 return {...verified,inventory};
}

export function replayGui(proof,submitted,cwd,env){
 assert.equal(submitted,proof.prompt);
 assert.equal(realpathSync(cwd),proof.cwd);
 assert.equal(realpathSync(env.PLUGIN_ROOT),proof.plugin);
 const replay=spawnSync(proof.command,{shell:true,cwd,encoding:'utf8',timeout:12000,env,
   input:JSON.stringify({hook_event_name:'UserPromptSubmit',cwd,prompt:proof.prompt})});
 assert.equal(replay.status,0);
 const context=JSON.parse(replay.stdout).hookSpecificOutput;
 assert.equal(context.hookEventName,'UserPromptSubmit');
 return context.additionalContext;
}

function promptHook(hooks,plugin,command){
 const enabled=hooks.hooks.filter(h=>h.eventName==='userPromptSubmit');
 assert.deepEqual(hooks.errors,[]);
 assert.equal(enabled.length,1);
 const [hook]=enabled;
 assert.ok(hook.enabled&&hook.source==='plugin'&&hook.trustStatus==='trusted');
 assert.equal(hook.sourcePath,join(plugin,hookFile));
 assert.equal(hook.pluginId,'aria@aria-dev');
 assert.ok(typeof command==='string'&&command.length);
 assert.equal(hook.command,command,'Unexpected prompt command');
 assert.ok(hook.currentHash);
 return hook;
}

export function guiSnapshot(payload,plugin,zip,hooks){
 verifyInstallation(payload,plugin);
 const expected=JSON.parse(readFileSync(join(plugin,hookFile))).hooks.UserPromptSubmit[0].hooks[0];
 const hook=promptHook(hooks,plugin,expected.command);
 const files=['SHA256SUMS',...readFileSync(join(payload,'SHA256SUMS'),'utf8').trim().split(/\r?\n/).map(line=>line.split('  ')[1])];
 const stats=files.map(name=>{
  const stat=statSync(join(plugin,name),{bigint:true});
  return [name,String(stat.ino),String(stat.mtimeNs),String(stat.ctimeNs)];
 });
 return {zip,plugin,cwd:realpathSync(hooks.cwd),hook:hook.currentHash,command:hook.command,
  manifest:sha(readFileSync(join(plugin,'SHA256SUMS'))),installed:sha(JSON.stringify(stats))};
}

export function verifyGui(proof,expectedHash,current,home){
 assert.equal(sha(proof),expectedHash);
 const {start,end}=JSON.parse(proof);
 assert.deepEqual(start.snapshot,current);
 assert.deepEqual(end.snapshot,current);
 assert.match(start.id,/^[a-f0-9-]{36}$/);
 assert.equal(start.prompt,question(start.id));
 const rows=sessionRows(home,end.path);
 assert.equal(rows.fingerprint,end.fingerprint);
 assert.equal(realpathSync(rows[0].payload.cwd),current.cwd);
 const items=rows.filter(r=>r.type==='response_item');
 // Accept exactly the issued challenge or its paired Desktop spelling.
 // The later hook replay must receive the spelling actually submitted.
 const prompt=items.find(r=>r.payload.role==='user'&&submittedQuestion(start.id,r.payload.content?.[0]?.text));
 const context=items.find(r=>r.payload.role==='developer'&&r.payload.content?.[0]?.text?.startsWith('A.R.I.A 3.1.0 / automatic memory.mjs context.'));
 const reply=items.find(r=>r.payload.role==='assistant');
 assert.ok(prompt&&context&&reply&&items.indexOf(prompt)<items.indexOf(context)&&items.indexOf(context)<items.indexOf(reply));
 for(const {payload} of [prompt,context,reply]){
   assert.equal(payload.type,'message');
   assert.ok(Array.isArray(payload.content) && payload.content.length===1);
   assert.equal(payload.content[0].type,payload.role==='assistant'?'output_text':'input_text');
   assert.equal(typeof payload.content[0].text,'string');
 }
 verifyInputs(items,prompt,context,reply,rows[0].payload.id,start.preamble);
 checkFirstTurn(rows,false,start.preamble);
 assert.ok(!items.slice(0,items.indexOf(reply)).some(r=>r.payload.type?.includes('call')));
 withinChallenge(start.at,end.at,rows[0],prompt,context,reply);
 assert.throws(()=>withinChallenge(start.at,end.at,{timestamp:new Date(start.at-1).toISOString()},prompt,reply),/out of challenge/);
 const {cwd,plugin,command,hook}=start.snapshot;
 return {cwd,plugin,command,hook,path:end.path,prompt:submittedQuestion(start.id,prompt.payload.content[0].text),context:context.payload.content[0].text,fingerprint:end.fingerprint,preamble:start.preamble};
}

async function listHooks(binary,cwd){
 const app=spawn(binary,['app-server'],{cwd,windowsHide:true,stdio:['pipe','pipe','inherit'],timeout:30000});
 const send=(method,id,params)=>app.stdin.write(JSON.stringify({method,id,params})+'\n');
 try{
  send('initialize',1,{clientInfo:{name:'aria-gui',title:'ARIA GUI',version:'3'},capabilities:{experimentalApi:true}});
  for await(const line of createInterface({input:app.stdout})){
   const row=JSON.parse(line);
   assert.ifError(row.error);
   if(row.id===1){send('initialized');send('hooks/list',2,{cwds:[cwd]})}
   if(row.id===2)return row.result.data[0];
  }
  throw Error('Missing hooks/list');
 }finally{app.stdin.end();app.kill()}
}

// Local operator only: open <project> <file>, then close <project> <file>
// <session.jsonl> <opening SHA-256>. Do not distribute the proof file.
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [action,project,file,path,openingHash]=process.argv.slice(2);
 const home=realpathSync(process.env.CODEX_HOME);
 const plugin=join(home,'plugins','cache','aria-dev','aria','3.1.0');
 const tmp=mkdtempSync(join(tmpdir(),'aria-ordinary-'));
 try{
  const build=join(tmp,'build');
  execFileSync('pwsh',['-NoProfile','-NonInteractive','-File','tests/packaging/check.ps1','-Destination',build]);
  const zip=sha(readFileSync(join(build,'aria-3.1.0.zip')));
  const hooks=await listHooks(realpathSync(process.env.ARIA_CODEX_BIN),realpathSync(project));
  const snapshot=guiSnapshot(join(build,'payload'),plugin,zip,hooks);
  if(action==='open'){
   const id=randomUUID();
   const preamble=process.env.ARIA_PREAMBLE_SHA256;
   if(preamble!==undefined)assert.match(preamble,/^[a-f0-9]{64}$/);
   const start={snapshot,id,prompt:question(id),at:Date.now(),preamble};
   const bytes=JSON.stringify(start);
   writeFileSync(file,bytes,{flag:'wx'});
   console.log(sha(bytes),start.prompt);
  }else{
   assert.equal(action,'close');
   const initial=readFileSync(file);
   assert.equal(sha(initial),openingHash);
   const start=JSON.parse(initial);
   const end={snapshot,path:realpathSync(path),fingerprint:sessionRows(home,path).fingerprint,at:Date.now()};
   const bytes=JSON.stringify({start,end});
   verifyGui(bytes,sha(bytes),snapshot,home);
   writeFileSync(file+'.proof',bytes,{flag:'wx'});
   console.log(sha(bytes));
  }
 }finally{rmSync(tmp,{recursive:true,force:true})}
}
