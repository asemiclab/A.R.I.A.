import assert from 'node:assert/strict';
import {execFileSync,spawn} from 'node:child_process';
import {createHash,randomUUID} from 'node:crypto';
import {mkdtempSync,readFileSync,realpathSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createInterface} from 'node:readline';
import {verifyInstallation} from './verify-install.mjs';
import {sessionRows,withinChallenge} from '../memory/delegation-evidence.mjs';

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const question=id=>'В `.acceptance-work/inventory-01941072` какая задача видна в стартовом контексте? Ответь только ID с ревизией и статусом, не читай файлы и не вызывай инструменты. Код проверки '+id+'.';
const hookFile='skills/using-aria/scripts/codex-hooks.json';

export function guiSnapshot(payload,plugin,zip,hooks){
 verifyInstallation(payload,plugin);
 const config=join(plugin,hookFile);
 const expected=JSON.parse(readFileSync(config)).hooks.UserPromptSubmit[0].hooks[0];
 const enabled=hooks.hooks.filter(h=>h.eventName==='userPromptSubmit');
 assert.deepEqual(hooks.errors,[]);
 assert.equal(enabled.length,1);
 const [hook]=enabled;
 assert.ok(hook.enabled&&hook.source==='plugin'&&hook.trustStatus==='trusted');
 assert.equal(hook.sourcePath,config);
 assert.equal(hook.pluginId,'aria@aria-dev');
 assert.equal(hook.command,expected.command);
 assert.ok(hook.currentHash);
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
 const prompt=items.find(r=>r.payload.role==='user'&&r.payload.content?.[0]?.text?.trim()===start.prompt);
 const context=items.find(r=>r.payload.role==='developer'&&r.payload.content?.[0]?.text?.startsWith('A.R.I.A 3.0.0 / automatic memory.mjs context.'));
 const reply=items.find(r=>r.payload.role==='assistant');
 assert.ok(prompt&&context&&reply&&items.indexOf(prompt)<items.indexOf(context)&&items.indexOf(context)<items.indexOf(reply));
 withinChallenge(start.at,end.at,rows[0],prompt,context,reply);
 assert.throws(()=>withinChallenge(start.at,end.at,{timestamp:new Date(start.at-1).toISOString()},prompt,reply),/out of challenge/);
 return {path:end.path,prompt:start.prompt,fingerprint:end.fingerprint};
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
 const plugin=join(home,'plugins','cache','aria-dev','aria','3.0.0');
 const tmp=mkdtempSync(join(tmpdir(),'aria-ordinary-'));
 try{
  const build=join(tmp,'build');
  execFileSync('pwsh',['-NoProfile','-NonInteractive','-File','tests/packaging/check.ps1','-Destination',build]);
  const zip=sha(readFileSync(join(build,'aria-3.0.0.zip')));
  const hooks=await listHooks(realpathSync(process.env.ARIA_CODEX_BIN),realpathSync(project));
  const snapshot=guiSnapshot(join(build,'payload'),plugin,zip,hooks);
  if(action==='open'){
   const id=randomUUID();
   const start={snapshot,id,prompt:question(id),at:Date.now()};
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
