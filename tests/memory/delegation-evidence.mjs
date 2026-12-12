import assert from 'node:assert/strict';
import {readFileSync,readdirSync,lstatSync,realpathSync} from 'node:fs';
import {join,basename,sep} from 'node:path';
import {hash} from '../../skills/verification-before-completion/scripts/contract.mjs';
import {createHash} from 'node:crypto';

// Only physical JSONL order counts. Some Desktop versions include ordinal
// metadata and some do not. Retain object identity through every filter.
function inOrder(rows,...events){
 let previous=-1;
 for(const event of events){
  const index=rows.indexOf(event);
  assert.ok(index>previous,'Unexpected transcript order');
  previous=index;
 }
}

// Require the entire first message to be one record-status pair. Never
// accept an explanation, a negative, a second pair or a partial ID.
export function checkReply(text,record,status){
 const validate=value=>{
  assert.equal(typeof value,'string');
  const pair=/^([\w.-]+@\d+)(?:[ \t]+|[ \t]*[-—–:][ \t]*)(ready|stale|active)\.?$/.exec(value.trim());
  assert.deepEqual(pair?.slice(1),[record,status],'Expected one exact record and status');
 };
 validate(text);
 const wrong=status==='ready'?'stale':'ready';
 for(const contradiction of [record+' не '+status,record+' '+wrong+'\nOTHER@1 '+status,
   record+' '+status+' (actually '+wrong+')','OTHER'+record+' '+status,record+' '+wrong]){
  assert.throws(()=>validate(contradiction),/Expected one exact/);
 }
}

export function sessionPath(home,file){
 const root=join(realpathSync(home),'sessions');
 assert.equal(realpathSync(root),root);
 const actual=realpathSync(file);
 assert.ok(actual.startsWith(root+sep),'Outside Codex sessions');
 const stat=lstatSync(actual);
 assert.ok(stat.isFile()&&stat.nlink===1);
 return actual;
}

export function sessionRows(home,file){
 const path=sessionPath(home,file);
 const bytes=readFileSync(path);
 const rows=bytes.toString('utf8').trim().split('\n').map(line=>JSON.parse(line));
 Object.defineProperty(rows,'fingerprint',{value:createHash('sha256').update(bytes).digest('hex')});
 assert.equal(rows[0].type,'session_meta');
 assert.equal(rows.filter(row=>row.type==='session_meta').length,1);
 const meta=rows[0].payload;
 assert.equal(meta.originator,'Codex Desktop');
 assert.match(meta.id,/^[a-f0-9-]{36}$/);
 assert.ok(basename(path).startsWith('rollout-')&&basename(path).endsWith('-'+meta.id+'.jsonl'));
 return rows;
}

export function withinChallenge(started,finished,...events){
 assert.ok(Number.isFinite(started)&&Number.isFinite(finished)&&started<finished);
 let previous=started;
 for(const event of events){
  const at=Date.parse(event.timestamp);
  assert.ok(at>=previous&&at<=finished,'Event out of challenge order or window');
  previous=at;
 }
}

// Replay is limited to complete, successful original deliveries. A captured
// nonce by itself (including one in a failed run) never authorizes reuse.
export function deliveryEvidence(measured){
 const result=measured.cases[0];
 assert.ok(measured.code===0&&!measured.error&&result?.status==='passed'&&result.id==='delivery','Incomplete Desktop run');
 const actions=result.actions;
 assert.ok(actions.includes('new-chat-delivery')&&!actions.includes('revalidated-chat-delivery'));
 const fingerprints=actions.filter(a=>/^codex-app-delivery-(ready|stale|active)-[a-f0-9]{12}$/.test(a));
 assert.equal(fingerprints.length,3,'Missing original child hashes');
 assert.equal(new Set(fingerprints.map(a=>a.split('-')[3])).size,3);
 assert.equal(new Set(fingerprints.map(a=>a.split('-').at(-1))).size,3);
 return actions;
}

// For old, successful ledgers without an explicit receipt time, the latest
// first reply in the three *already pinned* sessions is a conservative upper
// bound. All three replies existed by receipt in the original successful run.
// Never infer a delivery cutoff from process exit or a mutable file time.
export function deliveryCutoff(measured,home,children,receiptHash){
 const actions=deliveryEvidence(measured);
 const stamps=actions.filter(a=>a.startsWith('receipt-cutoff-'));
 const hashes=actions.filter(a=>a.startsWith('receipt-sha256-'));
 const expected=new Set(actions.filter(a=>a.startsWith('codex-app-delivery-')).map(a=>a.split('-').at(-1)));
 const replies=children.map(file=>{
  const rows=sessionRows(home,file);
  assert.ok(expected.delete(rows.fingerprint.slice(0,12)),'Changed or duplicate session');
  const first=rows.find(row=>row.type==='response_item'&&row.payload.role==='assistant');
  assert.ok(first&&Number.isFinite(Date.parse(first.timestamp)));
  return Date.parse(first.timestamp);
 });
 assert.equal(expected.size,0);
 const lastReply=Math.max(...replies);
 let cutoff=lastReply;
 if(stamps.length||hashes.length){
  assert.deepEqual(hashes,['receipt-sha256-'+receiptHash]);
  assert.equal(stamps.length,1);
  cutoff=Number(stamps[0].slice('receipt-cutoff-'.length));
  assert.ok(Number.isSafeInteger(cutoff)&&lastReply<=cutoff);
 }
 assert.ok(cutoff>=Date.parse(measured.started)&&cutoff<Date.parse(measured.finished));
 return cutoff;
}

// Read each event once, including all successors of the challenge. A second
// anchor comes from the operator's original check receipt, outside this read.
function checkedEvent(entries,name,pin){
 let previous=null,selected;
 for(const [index,[file,record]] of entries.entries()){
  assert.equal(file,String(index+1).padStart(8,'0')+'.json','Ledger gap');
  assert.equal(record.event.previous,previous,'Broken ledger link');
  assert.equal(record.hash,hash(record.event),'Modified ledger event');
  previous=record.hash;
  if(file===name)selected=record;
 }
 assert.equal(entries.at(-1)?.[1].event.type,'checking','Missing current check');
 assert.equal(entries[0][1].event.plan.task,'RELEASE-300');
 assert.equal(selected?.event.type,'checked');
 assert.equal(selected.hash,pin,'Different original check');
 const event=selected.event;
 assert.equal(event.digest,event.snapshot.digest);
 assert.deepEqual(event.measurements.map(m=>m.id),['zip','desktop']);
 for(const m of event.measurements)assert.equal(m.digest,event.digest);
 return event;
}
export function originalCheck(dir,name,pin){
 assert.match(name,/^\d{8}\.json$/);
 assert.match(pin,/^[a-f0-9]{64}$/);
 const entries=readdirSync(dir).filter(f=>f.endsWith('.json')).sort().map(file=>{
  const path=join(dir,file);
  assert.ok(lstatSync(path).isFile());
  return [file,JSON.parse(readFileSync(path,'utf8'))];
 });
 const result=checkedEvent(entries,name,pin);
 // Check the verifier itself on isolated in-memory copies of actual evidence.
 const copy=structuredClone(entries);
 const changed=copy.find(([file])=>file===name)[1];
 changed.event.measurements[1].finished='2099-01-01T00:00:00Z';
 assert.throws(()=>checkedEvent(copy,name,pin),/Modified ledger event/);
 changed.hash=hash(changed.event);
 assert.throws(()=>checkedEvent(copy,name,pin),/Broken ledger link/);
 assert.throws(()=>checkedEvent(entries,name,'wrong'),/Different original check/);
 return result;
}

// Only the first invocation emits a challenge. Its stdout is captured by
// runCheck in the hash-chained ledger even if a later transcript check fails.
const prefix='ARIA-DESKTOP-CHALLENGE ';
export function issueChallenge(verification,digest,zip,nonce,opened){
 assert.match(verification,/^[a-f0-9-]{36}$/);
 for(const hash of [digest,zip])assert.match(hash,/^[a-f0-9]{64}$/);
 assert.match(nonce,/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/);
 if(opened!==undefined)assert.ok(Number.isSafeInteger(opened)&&opened>0);
 return prefix+JSON.stringify({verification,digest,zip,nonce,opened});
}
export function recordedChallenge(measurement,zip){
 assert.equal(measurement.id,'desktop');
 assert.deepEqual(measurement.argv,['node','tests/release-desktop.mjs']);
 const lines=measurement.output.split(/\r?\n/).filter(line=>line.startsWith(prefix));
 assert.equal(lines.length,1,'Need one original challenge in measured stdout');
 const {nonce,opened}=JSON.parse(lines[0].slice(prefix.length));
 assert.equal(lines[0],issueChallenge(measurement.verification,measurement.digest,zip,nonce,opened));
 if(opened!==undefined)assert.ok(opened>=Date.parse(measurement.started)&&opened<Date.parse(measurement.finished));
 return {nonce,opened};
}

// Older successful challenges lack an issuance clock. Require a second
// operator-supplied pin over the original observation and session evidence.
// The first *observation* of the measured nonce precedes approval and is
// strictly more conservative than opening the window at process start.
// Do not use any timestamps from the exchange directory.
export function observation(home,operator,originalHash,original,zip,receipt,gui){
 const {nonce,opened}=recordedChallenge(original,zip);
 const lines=readFileSync(sessionPath(home,operator),'utf8').trim().split('\n');
 const seen=lines.findIndex(line=>line.includes(nonce)&&line.includes('"custom_tool_call_output"')&&
  (()=>{const r=JSON.parse(line);return r.type==='response_item'&&r.payload.type==='custom_tool_call_output'&&
   Array.isArray(r.payload.output)&&r.payload.output.some(item=>item.type==='input_text'&&item.text===nonce)})());
 assert.ok(seen>0,'Missing operator observation of the emitted nonce');
 const at=Date.parse(JSON.parse(lines[seen]).timestamp);
 const end=Date.parse(original.finished);
 assert.ok(at>=(opened??Date.parse(original.started))&&at<end);
 const live=JSON.parse(receipt);
 assert.equal(live.nonce,nonce);
 const logs=[gui,live.parent,...live.children].map(path=>sessionRows(home,path).fingerprint);
 const span=lines.slice(seen).filter(line=>Date.parse(JSON.parse(line).timestamp)<=end);
 const pin=hash({originalHash,nonce,zip,at,span,receipt:receipt.toString('utf8'),logs});
 return {at,pin};
}

export function verifiedOpening(witness,pin){
 assert.match(pin,/^[a-f0-9]{64}$/);
 assert.equal(witness.pin,pin,'Different operator evidence');
 return witness.at;
}

// Inspect just the approval in the explicitly supplied operator log locally.
// Never treat an assistant's own confirmation or a forwarded claim as consent.
export function verifyOperator(rows,nonce,calls,file,started,finished){
 const inside=row=>Date.parse(row.timestamp)>=started && Date.parse(row.timestamp)<=finished;
 const inbound=name=>rows.filter(r=>inside(r)&&r.type==='response_item'&&r.payload.type==='function_call_output'&&
  r.payload.name===name&&r.payload.output.includes(nonce)&&r.payload.output.startsWith('<codex_delegation>'));
 const initial=inbound('create_thread'),relayed=inbound('send_message_to_thread');
 assert.equal(initial.length,1);assert.equal(relayed.length,1);
 const instruction=initial[0].payload.output,confirmation=relayed[0].payload.output;
 for(const {before} of calls.values()){
  assert.ok(instruction.includes(before.prompt)&&instruction.includes(before.title)&&instruction.includes(before.target.projectId));
 }
 const lines=readFileSync(file,'utf8').trim().split('\n');
 const meta=JSON.parse(lines[0]);
 assert.equal(meta.type,'session_meta');
 assert.equal(meta.payload.originator,'Codex Desktop');
 for(const text of [instruction,confirmation])assert.ok(text.includes('<source_thread_id>'+meta.payload.id+'</source_thread_id>'));
 // The user selected the named parent and the three jobs, not an opaque
 // identifier. Bind that name to one creation result, its actual session ID,
 // the entire prompt containing the nonce, and all three authorized requests.
 const parentId=rows.find(r=>r.type==='session_meta').payload.id;
 const operatorRows=lines.filter(line=>line.includes('send_user_message_question_reply')||
  (line.includes('"item_completed"')&&line.includes('"codex_app"'))).map(line=>JSON.parse(line));
 const events=operatorRows.filter(r=>inside(r)&&r.type==='event_msg'&&r.payload.item?.server==='codex_app'&&r.payload.item.status==='completed');
 const owners=events.filter(r=>r.payload.item.tool==='create_thread'&&JSON.parse(r.payload.item.result.content[0].text).threadId===parentId);
 assert.equal(owners.length,1);
 const args=owners[0].payload.item.arguments;
 assert.ok(args.title&&events.filter(r=>r.payload.item.tool==='create_thread'&&r.payload.item.arguments.title===args.title).length===1);
 // Codex serializes inbound delegation as XML. Encode exactly once.
 const input=text=>'<input>'+text.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')+'</input>';
 assert.ok(args.prompt.includes(nonce)&&instruction.includes(input(args.prompt)));
 const jobs=[['Сверка партии','delivery'],['Остатки перед отправкой','inventory'],['Согласованный формат','report']];
 assert.equal(calls.size,jobs.length);
 for(const [label,folder] of jobs){
  const found=[...calls.values()].filter(c=>c.before.title.startsWith(label+' ')&&
   c.before.prompt.includes('.acceptance-work/'+folder+'-')&&c.before.prompt.includes(nonce));
  assert.equal(found.length,1);
  assert.deepEqual(found[0].before.target,args.target);
 }
 const relay=events.filter(r=>r.payload.item.tool==='send_message_to_thread'&&r.payload.item.arguments.threadId===parentId&&
  r.payload.item.arguments.prompt.includes(nonce)&&confirmation.includes(input(r.payload.item.arguments.prompt)));
 assert.equal(relay.length,1);
 const approved=operatorRows.filter(r=>{
  if(!inside(r)||r.type!=='response_item'||r.payload.role!=='user')return false;
  const m=r.payload.content[0]?.text?.trim().match(/^<send_user_message_question_reply>\s*([\s\S]+)\s*<\/send_user_message_question_reply>$/);
  if(!m)return false;
  return JSON.parse(m[1]).some(({questionItemId,question,answer})=>{
   const [tool,id]=JSON.parse(questionItemId);
   return tool==='request_user_input_async'&&question.includes(nonce)&&confirmation.includes(id)&&confirmation.includes(question)&&confirmation.includes(answer)&&
    question.includes('создать локальный чат «'+args.title+'», передать в него поручение и создать из него три локальных чата для сверки партии, остатков и формата отчёта только в согласованных папках')&&
    /одноразовым кодом/.test(question)&&answer==='Да, создай родительский чат, передай поручение и создай три тестовых чата';
  });
 });
 assert.equal(approved.length,1,'Missing direct operator approval for these three local chats');
 const source=rows.find(r=>r.payload.type==='custom_tool_call'&&r.payload.input.includes(nonce)&&r.payload.input.includes('tools.mcp__codex_app__create_thread('));
 assert.ok(inside(source));
 inOrder(rows,initial[0],relayed[0],source);
 inOrder(operatorRows,approved[0],owners[0],relay[0]);
 assert.throws(()=>inOrder(operatorRows,owners[0],approved[0],relay[0]),/Unexpected transcript order/);
 assert.ok(Date.parse(approved[0].timestamp)<=Date.parse(initial[0].timestamp)&&Date.parse(initial[0].timestamp)<=Date.parse(relayed[0].timestamp));
}
// Fail closed on any other sender grammar. The App tool code is untrusted:
// parse literals without evaluating JS. Promise.all preserves request order.
export function originalCalls(rows,nonce){
 const sources=rows.filter(r=>r.type==='response_item'&&r.payload.type==='custom_tool_call'&&r.payload.input.includes(nonce)&&r.payload.input.includes('tools.mcp__codex_app__create_thread('));
 assert.equal(sources.length,1);
 const src=sources[0],code=src.payload.input.trim();
 const match=/^const target=\{type:"project",projectId:"([a-f0-9-]+)",environment:\{type:"local"\}\};\s*const results=await Promise\.all\(\[\s*([\s\S]+?)\s*\]\);text\(results\.map\(r=>r\.content\)\)$/.exec(code);
 assert.ok(match,'Use one const target and a literal Promise.all batch of three requests');
 const target={type:'project',projectId:match[1],environment:{type:'local'}};
 const original=match[2].split(/,\s*\r?\n/).map(line=>{
  const m=/^tools\.mcp__codex_app__create_thread\(\{target,title:("(?:\\.|[^"\\])*"),prompt:("(?:\\.|[^"\\])*")\}\)$/.exec(line);
  assert.ok(m,'Expected literal title and prompt');
  const prompt=JSON.parse(m[2]);
  assert.ok(prompt.includes(nonce)&&!prompt.includes('[Project checkpoint snapshot]'));
  return {target,title:JSON.parse(m[1]),prompt};
 });
 assert.equal(original.length,3);
 const output=rows.filter(r=>r.type==='response_item'&&r.payload.type==='custom_tool_call_output'&&r.payload.call_id===src.payload.call_id);
 assert.equal(output.length,1);
 const results=JSON.parse(output[0].payload.output.find(b=>b.text.startsWith('[[')).text);
 assert.equal(results.length,original.length);
 const byChild=new Map();
 for(const [index,result] of results.entries()){
  const id=JSON.parse(result[0].text).threadId;
  assert.ok(id&&!byChild.has(id));
  const events=rows.filter(r=>r.type==='event_msg'&&r.payload.type==='item_completed'&&r.payload.item?.server==='codex_app'&&
   r.payload.item.tool==='create_thread'&&r.payload.item.status==='completed'&&JSON.parse(r.payload.item.result.content[0].text).threadId===id);
  assert.equal(events.length,1);
  const event=events[0];
  inOrder(rows,src,event,output[0]);
  const applied=event.payload.item.arguments;
  const before=original[index];
  assert.deepEqual({...applied,prompt:applied.prompt.split('\n\n[Project checkpoint snapshot]\n')[0]},before);
  byChild.set(id,{before,applied,callId:event.payload.item.id});
 }
 return byChild;
}
