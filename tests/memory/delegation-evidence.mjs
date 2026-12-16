import assert from 'node:assert/strict';
import {readFileSync,readdirSync,lstatSync,realpathSync} from 'node:fs';
import {join,basename,sep} from 'node:path';
import {hash} from '../../skills/verification-before-completion/scripts/contract.mjs';
import {createHash} from 'node:crypto';

// Count from the beginning of the model stream, not from the measured
// input. Desktop prepends one workspace envelope with two text parts.
export function preambleHash(content,thread,items=[]){
 assert.match(thread,/^[a-f0-9-]{36}$/);
 // Only the workspace root for this chat changes between sibling chats.
 const [instructions,environment]=content;
 // An array preserves the position of each substitution without giving
 // any literal placeholder in the original text a special meaning.
 // Pin the ordered instructions and tool declarations from a separate,
 // previously checked Desktop session. No text is learned from the reply.
 const developers=items.filter(r=>r.payload.role==='developer').map(({payload:p})=>{
   if(p.type==='additional_tools')return [p.type,p.tools];
   assert.equal(p.type,'message','Unexpected Desktop preamble');
   return [p.type,p.content.map(part=>({...part,text:part.text.split(thread)}))];
 });
 const canonical=JSON.stringify([instructions,{...environment,text:environment.text.split(thread)},developers]);
 return createHash('sha256').update(canonical).digest('hex');
}
export function verifyInputs(items,input,source,reply,thread,pin){
 const end=items.indexOf(reply),start=items.indexOf(input);
 assert.ok(start>=0&&start<=items.indexOf(source)&&items.indexOf(source)<end);
 const earlier=items.slice(0,end);
 const users=earlier.filter(x=>x.payload.role==='user'&&x!==input);
 const bootstrap=users[0]?.payload.content;
 const valid=users.length===0||(users.length===1&&items.indexOf(users[0])<start&&
   users[0].payload.type==='message'&&Array.isArray(bootstrap)&&bootstrap.length===2&&
   bootstrap.every(p=>p.type==='input_text'&&typeof p.text==='string')&&
   /^# AGENTS\.md instructions for [^\r\n]+\r?\n[\s\S]*<\/INSTRUCTIONS>$/u.test(bootstrap[0].text)&&
   /^<environment_context>\r?\n[\s\S]*<\/environment_context>$/u.test(bootstrap[1].text));
 assert.ok(valid,'Unexpected user input before first reply');
 const answer=reply.payload.content[0].text;
 const pair=/^([\w.-]+)@\d+ (?:ready|stale|active)$/.exec(answer);
 assert.ok(pair,'Invalid first answer');
 const id=pair[1].toLowerCase();
 const hits=earlier.filter(x=>JSON.stringify(x.payload).toLowerCase().includes(id));
 assert.ok(hits.length===1&&hits[0]===source,'Unexpected record source before first reply');
 const extra=earlier.filter(x=>x!==source&&x.payload.role==='developer');
 assert.ok(extra.every(x=>items.indexOf(x)<start),'Unexpected Desktop preamble after request');
 assert.ok(earlier.every(x=>x.payload.type!=='message'||['user','developer'].includes(x.payload.role)),
   'Unexpected message before first reply');
 if(users.length){
   assert.equal(preambleHash(bootstrap,thread,extra),pin,'Unexpected Desktop preamble');
 }else assert.ok(!pin&&!extra.length,'Unexpected Desktop preamble');
 if(source.payload.role==='developer')assert.equal(source.payload.content.length,1,'Unexpected context parts');
 const data=source.payload.content?.[0]?.text??source.payload.output;
 assert.ok(data.includes(answer),'Missing record in the measured input');
}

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
  assert.equal(value,record+' '+status,'Expected one exact record and status');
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

// Reply times cannot authenticate a receipt. Both fields must be pinned.
export function deliveryCutoff(measured,home,children,receiptHash){
 const actions=deliveryEvidence(measured);
 const stamps=actions.filter(a=>a.startsWith('receipt-cutoff-'));
 const hashes=actions.filter(a=>a.startsWith('receipt-sha256-'));
 assert.ok(stamps.length===1&&hashes.length===1,'Missing or duplicate receipt evidence');
 assert.match(receiptHash,/^[a-f0-9]{64}$/);
 assert.equal(hashes[0],'receipt-sha256-'+receiptHash,'Receipt hash mismatch');
 assert.match(stamps[0],/^receipt-cutoff-[1-9]\d*$/);
 const cutoff=Number(stamps[0].slice('receipt-cutoff-'.length));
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
 assert.ok(Number.isSafeInteger(cutoff)&&lastReply<=cutoff);
 assert.ok(cutoff>=Date.parse(measured.started)&&cutoff<Date.parse(measured.finished));
 return cutoff;
}

// Read each event once, including all successors of the challenge. A second
// anchor comes from the operator's original check receipt, outside this read.
function checkedEvent(entries,name,pin,archiveTip){
 let previous=null,selected;
 for(const [index,[file,record]] of entries.entries()){
  assert.equal(file,String(index+1).padStart(8,'0')+'.json','Ledger gap');
  assert.equal(record.event.previous,previous,'Broken ledger link');
  assert.equal(record.hash,hash(record.event),'Modified ledger event');
  previous=record.hash;
  if(file===name)selected=record;
 }
 if(archiveTip===undefined){
  assert.equal(entries.at(-1)?.[1].event.type,'checking','Missing current check');
 }else{
  // Closed ledgers are for offline audit only. Never synthesize a checking event.
  assert.match(archiveTip,/^[a-f0-9]{64}$/);
  assert.equal(previous,archiveTip,'Different ledger tip');
  assert.ok(['checked','reviewed'].includes(entries.at(-1)[1].event.type),'Unfinished ledger');
 }
 assert.equal(entries[0][1].event.plan.task,'RELEASE-330');
 assert.equal(selected?.event.type,'checked');
 assert.equal(selected.hash,pin,'Different original check');
 const event=selected.event;
 assert.equal(event.digest,event.snapshot.digest);
 assert.deepEqual(event.measurements.map(m=>m.id),['zip','desktop']);
 for(const m of event.measurements)assert.equal(m.digest,event.digest);
 return event;
}
export function originalCheck(dir,name,pin){
 return checkChain(dir,name,pin);
}
export function archivedCheck(dir,name,pin,tip){
 assert.match(tip,/^[a-f0-9]{64}$/);
 return checkChain(dir,name,pin,tip);
}
function checkChain(dir,name,pin,tip){
 assert.match(name,/^\d{8}\.json$/);
 assert.match(pin,/^[a-f0-9]{64}$/);
 const entries=readdirSync(dir).filter(f=>f.endsWith('.json')).sort().map(file=>{
  const path=join(dir,file);
  assert.ok(lstatSync(path).isFile());
  return [file,JSON.parse(readFileSync(path,'utf8'))];
 });
 const verify=(rows,anchor)=>checkedEvent(rows,name,anchor,tip);
 const result=verify(entries,pin);
 if(tip!==undefined){
  assert.throws(()=>checkedEvent(entries,name,pin),/Missing current check/);
  const wrong=(tip[0]==='0'?'1':'0')+tip.slice(1);
  assert.throws(()=>checkedEvent(entries,name,pin,wrong),/Different ledger tip/);
 }
 // Check the verifier itself on isolated in-memory copies of actual evidence.
 const copy=structuredClone(entries);
 const changed=copy.find(([file])=>file===name)[1];
 changed.event.measurements[1].finished='2099-01-01T00:00:00Z';
 assert.throws(()=>verify(copy,pin),/Modified ledger event/);
 changed.hash=hash(changed.event);
 assert.throws(()=>verify(copy,pin),/Broken ledger link|Different ledger tip/);
 assert.throws(()=>verify(entries,'wrong'),/Different original check/);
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

// Fail closed on any other sender grammar. The App tool code is untrusted:
// parse literals without evaluating JS. Promise.all preserves request order.
export function originalCalls(rows,nonce){
 const sources=rows.filter(r=>r.type==='response_item'&&r.payload.type==='custom_tool_call'&&r.payload.input?.includes(nonce)&&r.payload.input.includes('tools.mcp__codex_app__create_thread('));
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
 const results=JSON.parse(output[0].payload.output.find(b=>b.text?.startsWith('[[')).text);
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
