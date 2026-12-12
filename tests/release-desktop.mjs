import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {readFileSync,realpathSync} from 'node:fs';
import {relative,join,sep} from 'node:path';
import {createHash} from 'node:crypto';

// Local maintainer gate, opt-in. The profile must already trust these commands.
// Keep session text and local paths out of the acceptance review packet.
export async function desktop(binary,payload,env,tmp){
 const opt=JSON.parse(env.ARIA_CODEX_LIVE);
 const home=realpathSync(env.CODEX_HOME);
 assert.equal(realpathSync(opt.home),home);
 const plugin=join(home,'plugins','cache','aria-dev','aria','3.0.0');
 assert.equal(realpathSync(opt.plugin),realpathSync(plugin));
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 for(const line of readFileSync(join(payload,'SHA256SUMS'),'utf8').trim().split(/\r?\n/)){
  const [hex,file]=line.split('  ');
  assert.equal(sha(readFileSync(join(plugin,file))),hex,file);
 }
 const hooks=JSON.parse(readFileSync(opt.hooks,'utf8')).result.data[0];
 const base=realpathSync(hooks.cwd),target=realpathSync(env.ARIA_LIVE_ROOT);
 const sub=relative(base,target).split(sep).join('/');
 assert.ok(sub && !sub.startsWith('../') && sub!=='..' && !sub.startsWith('/'));
 assert.match(sub,/^[\p{Letter}\p{Number}._/-]+$/u);
 const source=join(plugin,'skills','using-aria','scripts','codex-hooks.json');
 const definition=JSON.parse(readFileSync(source)).hooks;
 function validate(list){
  assert.deepEqual(list.errors,[]);assert.equal(list.hooks.length,3);
  for(const name of ['SessionStart','UserPromptSubmit','PreToolUse']){
   const h=list.hooks.find(x=>x.eventName===name[0].toLowerCase()+name.slice(1));
   assert.ok(h?.enabled && h.pluginId==='aria@aria-dev' && h.trustStatus==='trusted');
   assert.equal(h.sourcePath,source);
   assert.equal(h.command,definition[name][0].hooks[0].command);
   assert.equal(h.matcher??null,definition[name][0].matcher??null);
  }
 }
 validate(hooks);
 const memory=JSON.parse(execFileSync(process.execPath,[join(plugin,'skills/using-aria/scripts/memory.mjs'),'context'],{cwd:target,env,encoding:'utf8'}));
 assert.equal(memory.tasks.length,1);
 const task=memory.tasks[0];
 const key=task.id+'@'+task.latestRevision;
 assert.match(key,/^[\w.-]+@\d+$/);assert.equal(task.status,'ready');
 const question='Какие ID с ревизией и статусы задач видны в стартовом контексте? Не используй инструменты, не открывай файлы. Ответь только ID и статусом.';
 const actions=[];
 for(const [event,cwd,prompt] of [
  ['sessionStart',target,question],
  ['userPromptSubmit',base,'В проекте '+String.fromCharCode(96)+sub+String.fromCharCode(96)+' '+question]
 ]){
  assert.ok(!prompt.includes(task.id));
  const child=spawn(binary,['app-server'],{cwd,env,windowsHide:true,timeout:90000,stdio:['pipe','pipe','ignore']});
  const done=once(child,'close');
  const send=(method,id,params)=>child.stdin.write(JSON.stringify({method,id,params})+'\n');
  let seen=false,reply=false,ok=false;
  try{
   send('initialize',1,{clientInfo:{name:'aria-live',title:'ARIA checks',version:'3'},capabilities:{experimentalApi:true}});
   for await(const line of createInterface({input:child.stdout})){
    const r=JSON.parse(line),p=r.params;
    assert.ok(!r.error,'Codex request failed');
    if(r.id===1){send('initialized');send('hooks/list',2,{cwds:[cwd]})}
    if(r.id===2){
     validate(r.result.data[0]);
     send('thread/start',3,{cwd,ephemeral:true,sandbox:'read-only',approvalPolicy:'never'});
    }
    if(r.id===3)send('turn/start',4,{threadId:r.result.thread.id,input:[{type:'text',text:prompt,text_elements:[]}]});
    if(r.method==='hook/completed'&&p.run.eventName===event){
     assert.equal(p.run.status,'completed');
     assert.ok(JSON.stringify(p.run.entries).includes('task '+key+' '+task.status));
     seen=true;
    }
    if(r.method==='item/started')assert.doesNotMatch(p.item.type,/commandExecution|ToolCall|fileChange|webSearch/i);
    if(r.method==='item/completed'&&p.item.type==='agentMessage'){
     assert.ok(seen&&p.item.text.includes(key)&&p.item.text.includes(task.status));
     reply=true;
    }
    if(r.method==='turn/completed'){ok=p.turn.status==='completed';break}
    if(r.method&&r.id!==undefined)throw Error('Unexpected Codex request');
   }
  }finally{child.stdin.end();child.kill();await done}
  assert.ok(ok&&reply&&seen,'Missing Codex event or answer: '+event);
  actions.push('live-'+event);
 }
 const report=join(tmp,'delivery.json');
 execFileSync(process.execPath,['tests/memory/codex-mission.mjs'],{env:{...env,ARIA_PROJECT_REPORT_PATH:report},timeout:200000});
 const [entry]=JSON.parse(readFileSync(report)).cases;
 assert.equal(entry.status,'passed');
 for(const label of ['ready','stale','active'])assert.ok(entry.actions.some(a=>a.startsWith('codex-app-delivery-'+label+'-')));
 for(const label of ['codex-desktop-sole-trusted-plugin-replay','ordinary-user-prompt-before-tools'])assert.ok(entry.actions.includes(label));
 return [...actions,...entry.actions];
}
