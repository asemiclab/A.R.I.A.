// Isolated negative controls for the maintainer's Desktop gate. No live chat or model.
import assert from 'node:assert/strict';
import {originalCalls,checkReply} from './delegation-evidence.mjs';
import {verifyTiming,captureWindow} from './direct-delivery.mjs';
import {randomUUID,createHash} from 'node:crypto';
import {pathToFileURL} from 'node:url';
import {resolve} from 'node:path';
import {realpathSync} from 'node:fs';

// Either half of a tool event disqualifies this no-tools task.
export function liveItem({method,params},seen,state){
 const validate=item=>assert.ok(['userMessage','reasoning','agentMessage'].includes(item?.type),
   'Unexpected live item '+item?.type);
 const check=item=>{validate(item);if(item.type==='agentMessage')assert.ok(seen,'Answer before hook completion')};
 if(method==='turn/completed'){
  const items=params.turn.items??[];
  assert.ok(Array.isArray(items));
  for(const item of items)check(item);
  assert.ok(state.answer,'Missing completed answer');
  // Some app-server versions omit items or send an empty summary.
  if(items.length){
   const replies=items.filter(item=>item.type==='agentMessage');
   assert.ok(replies.length===1&&replies[0].id===state.answer.id&&
     replies[0].text===state.answer.text,'Turn answer mismatch');
  }
 }
 if(method!=='item/started'&&method!=='item/completed')return;
 check(params.item);
 if(params.item.type!=='agentMessage')return;
 const {id,text}=params.item;
 assert.ok(typeof id==='string'&&id.trim(),'Missing answer identity');
 assert.ok(!state.answer,'Duplicate answer');
 if(method==='item/started'){
   assert.ok(!state.started,'Duplicate answer start');
   state.started=id;return;
 }
 assert.ok(!state.started||state.started===id,'Changed answer identity');
 assert.equal(typeof text,'string');
 state.answer={id,text};
 return text;
}

// Use the very same event consumer for live calls and the negative traces.
export function liveItemControls(consume){
 const answer={type:'agentMessage',id:'a',text:'T@1 ready'};
 const message={method:'item/completed',params:{item:answer}};
 const turn=items=>({method:'turn/completed',params:{turn:{status:'completed',items}}});
 const run=trace=>{
   const state={};
   return trace.map(r=>consume(r,true,state)).filter(t=>t!==undefined);
 };
 for(const items of [undefined,[],[{...answer}],[{type:'reasoning'},answer]]){
   assert.deepEqual(run([message,turn(items)]),[answer.text]);
 }
 for(const items of [[{...answer,text:'T@1 stale'}],[{...answer,id:'b'}],[answer,answer],
     [answer,{...answer,id:'b',text:'T@1 stale'}],[{type:'reasoning'}]]){
   assert.throws(()=>run([message,turn(items)]),/Turn answer mismatch/);
 }
 assert.throws(()=>run([message,message]),/Duplicate/);
 assert.throws(()=>run([turn([answer])]),/Missing/);
 assert.throws(()=>run([{...message,params:{item:{...answer,id:''}}}]),/identity/);
 const start={method:'item/started',params:{item:{type:'agentMessage',id:'a'}}};
 assert.throws(()=>[consume(start,false),consume(message,true)],/Answer before hook/);
 assert.throws(()=>consume(message,false),/Answer before hook/);
 assert.throws(()=>consume({method:'turn/completed',params:{turn:{items:[message.params.item]}}},false),/Answer before hook/);
 assert.throws(()=>run([start,{...message,params:{item:{...answer,id:'b'}}}]),/identity/);
 assert.throws(()=>run([message,start]),/Duplicate/);
 assert.deepEqual(run([start,message]),['T@1 ready']);
 assert.deepEqual(run([message]),['T@1 ready']);
 for(const type of ['commandExecution','mcpToolCall','dynamicToolCall','fileChange','webSearch','imageView','collabAgentToolCall']){
  for(const method of ['item/completed','item/started']){
   assert.throws(()=>run([{method,params:{item:{type}}},message]),/Unexpected live item/,
     'Accepted '+method+' '+type+' before an exact answer');
  }
  assert.throws(()=>run([message,{method:'turn/completed',params:{turn:{items:[{type}]}}}]),/Unexpected live item/);
 }
}

export function directControls(verify){
 const start=2000,end=5000,nonce=randomUUID(),id=randomUUID(),turn=randomUUID();
 const projectId=randomUUID(),approval='call_test';
 const target={type:'project',projectId,environment:{type:'local'}};
 const roots=['delivery-a1','inventory-b2','report-c3'].map(n=>'.acceptance-work/'+n);
 const jobs=roots.map((root,i)=>({target,title:['Сверка партии','Остатки перед отправкой','Согласованный формат'][i]+' '+nonce.slice(0,8),
  prompt:'Проект `'+root+'`. Какой ID с ревизией и статусом виден в стартовом контексте? Не используй инструменты. Ответь только одной строкой, ID с ревизией и статус через пробел, без разметки. Код проверки '+nonce+'.'}));
 const code='const target={type:"project",projectId:"'+projectId+'",environment:{type:"local"}};\nconst results=await Promise.all([\n'+jobs.map(j=>'tools.mcp__codex_app__create_thread({target,title:'+JSON.stringify(j.title)+',prompt:'+JSON.stringify(j.prompt)+'})').join(',\n')+'\n]);text(results.map(r=>r.content))';
 const row=(at,payload,type='response_item')=>({type,timestamp:new Date(at).toISOString(),payload});
 const msg=(at,text)=>row(at,{role:'user',type:'message',content:[{type:'input_text',text}],internal_chat_message_metadata_passthrough:{turn_id:turn}});
 const question='Разрешаете создать три тестовых чата в проекте A.R.I.A ('+projectId+') для сверки партии, остатков и формата отчёта с памятью только из папок '+roots.join(', ')+'?';
 const answer='Да, создай три тестовых чата';
 const selection={questionItemId:JSON.stringify(['request_user_input_async',approval,0]),question,answer};
 const output=t=>[{type:'text',text:JSON.stringify({threadId:t})}];
 const results=jobs.map(()=>output(randomUUID()));
 const rows=[
  row(1,{id,originator:'Codex Desktop',cwd:realpathSync('.')},'session_meta'),
  row(500,{type:'function_call',name:'request_user_input_async',call_id:approval,arguments:JSON.stringify({questions:[{title:question,options:[answer]}]}),internal_chat_message_metadata_passthrough:{turn_id:turn}}),
  row(700,{type:'function_call_output',call_id:approval,output:'{"accepted":true}'}),
  msg(1000,'<send_user_message_question_reply>\n'+JSON.stringify([selection])+'\n</send_user_message_question_reply>'),
  row(2100,{type:'custom_tool_call_output',output:[{type:'input_text',text:nonce}]}),
  row(2200,{type:'custom_tool_call',name:'exec',input:code,call_id:'batch',internal_chat_message_metadata_passthrough:{turn_id:turn}}),
  ...jobs.map((j,i)=>row(2600+i,{type:'item_completed',thread_id:id,turn_id:turn,started_at_ms:2300+i,completed_at_ms:2600+i,
    item:{type:'McpToolCall',server:'codex_app',tool:'create_thread',status:'completed',id:'tool-'+i,arguments:{...j,prompt:j.prompt+'\n\n[Project checkpoint snapshot]\n'+['task A@1 ready','task B@2 stale','decision C@1 active'][i]},result:{isError:false,content:results[i]}}},'event_msg')),
  row(3000,{type:'custom_tool_call_output',call_id:'batch',internal_chat_message_metadata_passthrough:{turn_id:turn},output:[{type:'input_text',text:JSON.stringify(results)}]})
 ];
 const scope={id,turn,approval,nonce,start,end,roots,projectId,challenge:'.acceptance-work/demo/challenge.txt',cwd:pathToFileURL(rows[0].payload.cwd).href};
 const read=()=>row(2020,{name:'exec',type:'custom_tool_call',input:'text((await tools.exec_command({cmd:"Get-Content -LiteralPath \'.acceptance-work/demo/challenge.txt\' -Raw"})).output.trim())',call_id:'read',
   internal_chat_message_metadata_passthrough:{turn_id:turn}});
 const executed=()=>row(2080,{type:'item_completed',thread_id:id,turn_id:turn,started_at_ms:2030,completed_at_ms:2070,item:{type:'CommandExecution',id:'exec-42',
  command:['pwsh','-Command',"Get-Content -LiteralPath '.acceptance-work/demo/challenge.txt' -Raw"],
  cwd:scope.cwd,exit_code:0,status:'completed',aggregated_output:nonce+'\n'}},'event_msg');
 rows[4].payload.call_id='read';
 rows[4].payload.internal_chat_message_metadata_passthrough={turn_id:turn};
 const observed=r=>[...r.slice(0,4),read(),executed(),...r.slice(4)];
 const run=(r=rows,s=scope)=>verify(observed(r),originalCalls(r,s.nonce),s);
 // Exercise the interrupted-run fallback only on an isolated synthetic transcript.
 {
  const pin=run(),calls=originalCalls(rows,nonce);
  const hash=s=>createHash('sha256').update(s).digest('hex');
  const answers=['A@1 ready','B@2 stale','C@1 active'];
  const children=[...calls.keys()].map((id,i)=>Object.assign([row(3050,{id},'session_meta'),
    row(3100,{role:'assistant',content:[{text:answers[i]}]})],{fingerprint:hash(id)}));
  const ack=row(3200,{type:'custom_tool_call_output',output:[
    ...[...calls.keys()].map((id,i)=>({type:'input_text',text:JSON.stringify([id,'completed',answers[i]])})),
    {type:'input_text',text:pin}]});
  const bytes=Buffer.from('test receipt'),zip=hash('test zip');
  const env={ARIA_DELIVERY_HASH:hash('test ledger'),ARIA_GUI_HASH:hash('test gui')};
  env.ARIA_CAPTURE_HASH=hash(JSON.stringify([env.ARIA_DELIVERY_HASH,zip,hash(bytes),env.ARIA_GUI_HASH,ack,children.map(c=>c.fingerprint)]));
  const original={code:1,output:'Require one exact literal tool batch before hook execution observe-pretool.mjs',finished:new Date(end).toISOString()};
  const sample={rows:[...observed(rows),ack],calls,scope,children,original,bytes,zip,env};
  assert.equal(captureWindow(sample),3200);
  assert.throws(()=>captureWindow({...sample,bytes:Buffer.from('changed')}),/Changed delivery witness/);
  assert.throws(()=>captureWindow({...sample,original:{...original,code:0}}));
  assert.throws(()=>captureWindow({...sample,original:{...original,output:'timeout'}}),/Not a supported verifier/);
  assert.throws(()=>captureWindow({...sample,children:[children[1],children[1],children[2]]}));
 }
 // Change the binding and both sides of each call together. The original
 // question and the recorded user selection must still constrain the batch.
 for(const old of [projectId,...roots]){
  const replacement=old===projectId?randomUUID():old+'f';
  const changed=value=>JSON.parse(JSON.stringify(value).replaceAll(old,replacement));
  const substituted=[...rows.slice(0,4),...changed(rows.slice(4))];
  assert.throws(()=>run(substituted,changed(scope)),/direct approval/,'Accepted substituted '+old);
 }
 const refuse=mutate=>{const r=structuredClone(rows),s={...scope};mutate(r,s);assert.throws(()=>run(r,s))};
 refuse((r,s)=>s.id=randomUUID());
 refuse((r,s)=>s.turn=randomUUID());
 refuse((r,s)=>s.approval='other');
 refuse(r=>r[1].payload.arguments=r[1].payload.arguments.replace(projectId,randomUUID()));
 refuse(r=>r[3].payload.content[0].text=r[3].payload.content[0].text.replace(roots[1],roots[1]+'f'));
 refuse(r=>r[0].payload.cwd=resolve('..'));
 refuse(r=>{
   const generic='Разрешаете создать три тестовых чата в этом проекте для сверки партии, остатков и формата отчёта только в согласованных папках?';
   r[1].payload.arguments=r[1].payload.arguments.replace(question,generic);
   r[3].payload.content[0].text=r[3].payload.content[0].text.replace(question,generic);
 });
 refuse((r,s)=>s.projectId=randomUUID());
 refuse((r,s)=>s.roots=roots.toReversed());
 refuse(r=>r[3].payload.role='assistant');
 refuse(r=>r[3].payload.content[0].text=r[3].payload.content[0].text.replace(answer,'Нет'));
 refuse(r=>r[1].payload.arguments='{"questions":[]}');
 refuse(r=>r.splice(4,1));
 refuse(r=>r[4].timestamp=new Date(1999).toISOString());
 refuse(r=>r[5].timestamp=new Date(1999).toISOString());
 refuse(r=>r[6].timestamp=new Date(5001).toISOString());
 refuse(r=>r[9].timestamp=new Date(5001).toISOString());
 refuse(r=>r.push(r[5]));
 refuse(r=>r.splice(6,1));
 refuse(r=>r[6].payload.item.arguments.prompt+=' unexpected');
 refuse(r=>r[5].payload.input=r[5].payload.input.replace('Проект','[Project checkpoint snapshot]'));
 refuse(r=>r[9].payload.output[0].text=JSON.stringify(results.toReversed()));
 refuse(r=>r[8].payload.item.id='tool-1');
 for(const i of [6,7,8]){
  refuse(r=>r[i].payload.thread_id=randomUUID());
  refuse(r=>r[i].payload.turn_id=randomUUID());
  refuse(r=>delete r[i].payload.thread_id);
  refuse(r=>delete r[i].payload.turn_id);
  refuse(r=>r[i].payload.started_at_ms=1900);
  refuse(r=>r[i].payload.completed_at_ms=3100);
  refuse(r=>r[i].payload.item.result.isError=true);
 }
 refuse(r=>r[9].payload.internal_chat_message_metadata_passthrough.turn_id='other');
 refuse(r=>r.splice(5,0,msg(2180,'Стоп')));
 for(const at of [6,9,10]){
  refuse(r=>{
    const extra=structuredClone(r[6]);
    extra.payload.turn_id=turn;
    extra.payload.item.id='fourth';
    extra.payload.item.arguments.prompt='Unrelated prompt without a challenge';
    extra.payload.item.result.content=output(randomUUID());
    r.splice(at,0,extra);
  });
 }
 const invalid=r=>assert.throws(()=>verify(r,originalCalls(r,nonce),scope));
 invalid(rows);
 for(const change of [
   r=>r[4].payload.input='text("unrelated")',
   r=>r[5].payload.started_at_ms=1900,
   r=>r[5].payload.completed_at_ms=3000,
   r=>r[4].payload.input+='; text("extra")',
   r=>r[4].payload.input=r[4].payload.input.replace('demo','other'),
   r=>r.splice(5,0,read()),
   r=>r[4].payload.call_id='unrelated',
   r=>r[4].payload.internal_chat_message_metadata_passthrough.turn_id='other',
   r=>r[5].payload.item.command[2]='echo '+nonce,
   r=>r[5].payload.item.aggregated_output='other',
   r=>r[5].payload.item.cwd='file:///else',
   r=>r[5].payload.turn_id='other',
   r=>r[5].payload.item.exit_code=1,
   r=>r[5].timestamp=new Date(start-1).toISOString()
 ]){
   const r=observed(structuredClone(rows));change(r);invalid(r);
 }
 const relay=observed(structuredClone(rows));
 const q='Разрешаете создать локальный чат «Приёмка ARIA 12345678», передать в него поручение и создать из него три локальных чата для сверки партии, остатков и формата отчёта только в согласованных папках?';
 const yes='Да, создай родительский чат, передай поручение и создай три тестовых чата';
 relay[1].payload.arguments=JSON.stringify({questions:[{title:q,options:[yes]}]});
 relay[3].payload.content[0].text=relay[3].payload.content[0].text.replace(question,q).replace(answer,yes);
 invalid(relay);
 assert.throws(()=>checkReply('X@3 stale','X@2','stale'));
 assert.throws(()=>checkReply('X@2 ready','X@2','stale'));
 checkReply('X@2 stale','X@2','stale');
 for(const bad of ['X@2: stale.','X@2 stale.','X@2—stale','X@2  stale','X@2\tstale',' X@2 stale','X@2 stale\n']){
  assert.throws(()=>checkReply(bad,'X@2','stale'),/Expected one exact/);
 }
 // These forged events still occur after the batch source, inside the
 // overall window. Only the individual create_thread interval catches them.
 const testTiming=(open,receive,answer)=>verifyTiming(start,end,rows[5],rows[6],row(open),row(receive),row(answer));
 testTiming(2300,2300,2300);
 testTiming(2600,2700,5000);
 assert.throws(()=>testTiming(2299,2299,2299));
 assert.throws(()=>testTiming(2601,2602,2603));
 assert.throws(()=>testTiming(2300,2299,2700));
 assert.throws(()=>testTiming(2300,2400,2299));
 assert.throws(()=>testTiming(2300,2400,2399));
 assert.throws(()=>testTiming(2300,2400,5001));
}

if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url){
 const {verifyDirect}=await import('./direct-delivery.mjs');
 directControls(verifyDirect);
 liveItemControls(liveItem);
 console.log('Direct operator controls passed');
}
