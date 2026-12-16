import {spawn,execFileSync} from 'node:child_process';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {readFileSync,realpathSync,writeFileSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {setTimeout as delay} from 'node:timers/promises';
import {relative,join,sep} from 'node:path';
import {createHash,randomUUID} from 'node:crypto';
import {archivedCheck,originalCalls,issueChallenge,recordedChallenge,originalCheck,sessionPath,sessionRows,withinChallenge,checkReply,deliveryEvidence,deliveryCutoff} from './memory/delegation-evidence.mjs';
import {exactRoots,boundScope,verifyScope,verifyDirect,captureWindow} from './memory/direct-delivery.mjs';
import {directControls,liveItem,liveItemControls} from './memory/direct-controls.mjs';
import {appServerArgs,observe,hookPairControls} from './memory/observe-pretool.mjs';
import {verifyInstallation} from './packaging/verify-install.mjs';
import {guiSnapshot,verifyGui} from './packaging/gui-check.mjs';

// Local maintainer gate, opt-in. The profile must already trust these commands.
// Keep session text and local paths out of the acceptance review packet.
async function desktop(binary,payload,env,tmp){
 const opt=JSON.parse(env.ARIA_CODEX_LIVE);
 const home=realpathSync(env.CODEX_HOME);
 assert.equal(realpathSync(opt.home),home);
 const plugin=join(home,'plugins','cache','aria-dev','aria','3.3.1');
 assert.equal(realpathSync(opt.plugin),realpathSync(plugin));
 verifyInstallation(payload,plugin,tmp);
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
 // create_thread belongs to the Desktop UI, not the standalone CLI. Request
 // three real deliveries from the operator and bind the returned logs to
 // this invocation. Only the challenge and record hashes leave the verifier.
 const receipt=join(realpathSync(env.ARIA_LIVE_EXCHANGE),'receipt.json');
 const challengeFile=join(env.ARIA_LIVE_EXCHANGE,'challenge.txt');
 const zip=sha(readFileSync(join(payload,'..','aria-3.3.1.zip')));
 const proof=readFileSync(env.ARIA_GUI_PROOF);
 const snapshot=guiSnapshot(payload,plugin,zip,hooks);
 const gui=verifyGui(proof,env.ARIA_GUI_HASH,snapshot,home);
 for(const field of ['zip','hook','installed','command','manifest']){
  assert.throws(()=>verifyGui(proof,env.ARIA_GUI_HASH,{...snapshot,[field]:'other'},home));
 }
 assert.throws(()=>verifyGui(proof,'0'.repeat(64),snapshot,home));
 directControls(verifyDirect);
 liveItemControls(liveItem);
 const operator=sessionPath(home,env.ARIA_OPERATOR_LOG);
 const scope=boundScope(home,base,env);
 assert.throws(()=>exactRoots([...scope.roots,'unapproved']),/exactly three/);
 assert.throws(()=>exactRoots([scope.roots[0],scope.roots[0],scope.roots[1]]),/distinct/);
 hookPairControls();
 assert.equal(realpathSync(join(base,scope.roots[0])),target);
 const capture=Boolean(env.ARIA_CAPTURE_HASH);
 if(capture)assert.ok(env.ARIA_DELIVERY_RUN,'Missing pinned original run');
 if(!env.ARIA_DELIVERY_RUN)verifyScope(sessionRows(home,operator),scope);
 let nonce=randomUUID(),started=Date.now(),finished,originalActions,original;
 // A verifier-only revision need not consume a new set of user-approved chats.
 // Require the original measured challenge, exact ZIP and delivery time interval.
 // Even here the native app-server test below must observe all 3 live hooks anew.
 if(env.ARIA_DELIVERY_RUN){
  const ledger=originalCheck(join('.aria','acceptance','RELEASE-331'),env.ARIA_DELIVERY_RUN,env.ARIA_DELIVERY_HASH);
  ({original,originalActions,nonce,started}=readOriginal(ledger,zip,challengeFile,capture));
  console.log('Rechecking recorded App deliveries for identical ZIP',zip,env.ARIA_DELIVERY_RUN);
 }else{
  assert.ok(!existsSync(receipt));
  const record=issueChallenge(env.ARIA_PROJECT_VERIFICATION_ID,env.ARIA_PROJECT_CANDIDATE_DIGEST,zip,nonce,started);
  await new Promise((resolve,reject)=>process.stdout.write(record+'\n',error=>error?reject(error):resolve()));
  writeFileSync(challengeFile,nonce,{flag:'wx'});
 }
 const memory=JSON.parse(execFileSync(process.execPath,[join(plugin,'skills/using-aria/scripts/memory.mjs'),'context'],{cwd:target,env,encoding:'utf8'}));
 assert.equal(memory.tasks.length,1);
 const task=memory.tasks[0];
 const key=task.id+'@'+task.latestRevision;
 assert.match(key,/^[\w.-]+@\d+$/);assert.equal(task.status,'ready');
 const question='Какие ID с ревизией и статусы задач видны в стартовом контексте? Не используй инструменты, не открывай файлы. Ответь только одной строкой, ID с ревизией и статус через пробел, без разметки.';
 const actions=['gui-measured-on-exact-zip','gui-rejected-other-install-and-early-session','gui-proof-'+env.ARIA_GUI_HASH];
 if(env.ARIA_DELIVERY_RUN)actions.push(...ledgerActions);
 for(const [event,cwd,prompt] of [
  ['sessionStart',target,question],
  ['userPromptSubmit',base,'В проекте '+String.fromCharCode(96)+sub+String.fromCharCode(96)+' '+question]
 ]){
  assert.ok(!prompt.includes(task.id));
  const child=spawn(binary,appServerArgs(env),{cwd,env,windowsHide:true,timeout:180000,stdio:['pipe','pipe','ignore']});
  const done=once(child,'close');
  const send=(method,id,params)=>child.stdin.write(JSON.stringify({method,id,params})+'\n');
  const turnState={};
  let seen=false,reply=false,ok=false;
  try{
   send('initialize',1,{clientInfo:{name:'aria-live',title:'ARIA checks',version:'3'},capabilities:{experimentalApi:true}});
   for await(const line of createInterface({input:child.stdout})){
    const r=JSON.parse(line),p=r.params;
    assert.ok(!r.error,'Codex request failed');
    if(r.id===1){send('initialized');send('hooks/list',2,{cwds:[cwd]})}
    if(r.id===2){
     validate(r.result.data[0]);
     assert.deepEqual(guiSnapshot(payload,plugin,zip,r.result.data[0]),{...snapshot,cwd:realpathSync(cwd)});
     send('thread/start',3,{cwd,ephemeral:true,sandbox:'read-only',approvalPolicy:'never'});
    }
    if(r.id===3)send('turn/start',4,{threadId:r.result.thread.id,input:[{type:'text',text:prompt,text_elements:[]}]});
    if(r.method==='hook/completed'&&p.run.eventName===event){
     assert.equal(p.run.status,'completed');
     assert.ok(JSON.stringify(p.run.entries).includes('task '+key+' '+task.status));
     seen=true;
    }
    const answer=liveItem(r,seen,turnState);
    if(answer!==undefined){
     assert.ok(seen&&!reply);
     checkReply(answer,key,task.status);
     reply=true;
    }
    if(r.method==='turn/completed'){ok=p.turn.status==='completed';break}
    if(r.method&&r.id!==undefined)throw Error('Unexpected Codex request');
   }
  }finally{child.stdin.end();child.kill();await done}
  assert.ok(ok&&reply&&seen,'Missing Codex event or answer: '+event);
  actions.push('live-'+event);
 }
 actions.push('rejected-premature-answer-start','rejected-reused-hook-id','restricted-root-inventory','synthetic-capture-controls','live-exact-replies-rejected-contradictions','matched-turn-answer-id-text-and-count','rejected-live-tools-start-completion-and-turn');
 for(let i=0;i<360&&!existsSync(receipt);i++)await delay(1000);
 assert.ok(existsSync(receipt),'No child receipt before the deadline. No delivery has been verified.');
 const bytes=readFileSync(receipt);
 const readAt=Date.now();
 const fresh=JSON.parse(bytes);
 assert.equal(fresh.nonce,nonce);
 assert.equal(new Set(fresh.children).size,3);
 assert.equal(fresh.children.length,3);
 if(capture){
  const rows=sessionRows(home,operator),calls=originalCalls(rows,nonce);
  const children=fresh.children.map(p=>sessionRows(home,p));
  const evidence={rows,calls,scope:{...scope,nonce,start:started},children,original,bytes,zip,env};
  finished=captureWindow(evidence);
  assert.throws(()=>captureWindow({...evidence,bytes:Buffer.from('other')}),/Changed delivery witness/);
  assert.throws(()=>captureWindow({...evidence,children:[children[0],children[0],children[2]]}));
  assert.throws(()=>captureWindow({...evidence,original:{...original,output:'timeout'}}),/Not a supported verifier/);
  assert.throws(()=>captureWindow({...evidence,env:{...env,ARIA_CAPTURE_HASH:'wrong'}}),/Changed delivery witness/);
  if(original.output.includes('Missing Codex event or answer: sessionStart')){
   const early={...original,finished:new Date(started+89999).toISOString()};
   assert.throws(()=>captureWindow({...evidence,original:early}),/Not a supported verifier/);
   assert.throws(()=>captureWindow({...evidence,original:{...original,code:0}}));
   actions.push('recovered-chat-window-only-after-startup-timeout');
  }
  actions.push('verified-operator-evidence-pin','rejected-changed-capture','recovered-window-'+finished,
    'receipt-cutoff-'+finished,'receipt-sha256-'+sha(bytes));
 }else if(original){
  finished=replayReceipt({original,originalActions,started},home,fresh,bytes,actions);
 }else{
  finished=readAt;
  actions.push('receipt-cutoff-'+finished,'receipt-sha256-'+sha(bytes));
 }
 const calls=verifyOperator({home,fresh,operator,scope,nonce,started,finished,originalActions,actions,guiPath:gui.path});
 actions.push(...await observe(binary,base,source,calls,tmp,env));
 actions.push(env.ARIA_DELIVERY_RUN?'revalidated-chat-delivery':'new-chat-delivery');
 env.ARIA_CODEX_LIVE=JSON.stringify({...opt,home,gui:gui.path,guiSnapshot:snapshot,parent:fresh.parent,children:fresh.children,nonce,started,finished});
 const report=join(tmp,'delivery.json');
 execFileSync(process.execPath,['tests/memory/codex-mission.mjs'],{env:{...env,ARIA_PROJECT_REPORT_PATH:report},timeout:200000});
 const [entry]=JSON.parse(readFileSync(report)).cases;
 assert.equal(entry.status,'passed');
 for(const label of ['ready','stale','active']){
  const evidence=entry.actions.find(a=>a.startsWith('codex-app-delivery-'+label+'-'));
  assert.ok(evidence);
  if(originalActions)assert.ok(originalActions.includes(evidence),'Changed child session since original delivery');
 }
 for(const label of ['codex-desktop-sole-trusted-plugin-replay','ordinary-user-prompt-before-tools'])assert.ok(entry.actions.includes(label));
 verifyInstallation(payload,plugin);
 return [...actions,'exact-trusted-cache','rejected-extra-file-and-modified-manifest','fresh-PreToolUse','challenge-'+nonce,...entry.actions];
}

const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
const ledgerActions=['verified-ledger-chain','rejected-edits-broken-links-and-wrong-pin','verified-issuance-and-rejected-substitutions'];
function readOriginal(ledger,zip,challengeFile,capture){
  let originalActions;
  const find=id=>ledger.measurements.find(m=>m.id===id&&m.code===0&&m.cases[0].status==='passed');
  assert.ok(find('zip').cases[0].actions.includes('sha256-'+zip));
  let measured=ledger.measurements.find(m=>m.id==='desktop');
  // New ledgers keep only a summary inline. Recover the exact challenge
  // from the immutable, content-addressed output of this measurement.
  if(measured.log){
   assert.match(measured.log.id,/^[a-f0-9-]{36}$/);
   const full=readFileSync(join('.aria','context',measured.log.id+'.log'));
   assert.equal(full.length,measured.log.bytes);
   assert.equal(sha(full),measured.log.sha256);
   measured={...measured,output:full.toString('utf8')};
  }
  if(capture){
   assert.throws(()=>deliveryEvidence(measured),/Incomplete Desktop run/);
  }else{
   originalActions=deliveryEvidence(measured);
   assert.throws(()=>deliveryEvidence({...measured,cases:[]}),/Incomplete Desktop run/);
   const incomplete={...measured.cases[0],actions:originalActions.filter(a=>!a.startsWith('codex-app-delivery-'))};
   assert.throws(()=>deliveryEvidence({...measured,cases:[incomplete]}),/Missing original child hashes/);
  }
  // Neither a previous verdict nor an exception identifies a challenge.
  // Read its immutable binding first, then verify the local copy and logs.
  assert.equal(measured.digest,find('zip').digest);
  const {nonce,opened:started}=recordedChallenge(measured,zip);
  assert.ok(Number.isSafeInteger(started));
  if(!capture)assert.ok(originalActions.includes('direct-operator-verified')&&originalActions.includes('challenge-'+nonce));
  assert.throws(()=>recordedChallenge({...measured,output:''},zip));
  assert.throws(()=>recordedChallenge({...measured,output:measured.output+'\n'+measured.output},zip));
  assert.throws(()=>recordedChallenge({...measured,verification:randomUUID()},zip));
  assert.throws(()=>recordedChallenge(measured,'0'.repeat(64)));
  assert.equal(readFileSync(challengeFile,'utf8'),nonce);
  return {original:measured,originalActions,nonce,started};
}
function replayReceipt({original,originalActions,started},home,fresh,bytes,actions){
  const finished=deliveryCutoff(original,home,fresh.children,sha(bytes));
  assert.ok(started> Date.parse(original.started)&&started<finished);
  assert.throws(()=>withinChallenge(started,finished,{timestamp:new Date(started-1).toISOString()}),/out of challenge/);
  actions.push('verified-operator-evidence-pin','rejected-before-opening','replayed-from-'+started);
  const exit=Date.parse(original.finished);
  const gap=Math.floor((finished+exit)/2);
  assert.ok(gap>finished&&gap<exit);
  assert.throws(()=>withinChallenge(started,finished,{timestamp:new Date(gap).toISOString()}),/out of challenge/);
  assert.throws(()=>deliveryCutoff(original,home,fresh.children,sha(Buffer.from('wrong-receipt'))),/Receipt hash mismatch/);
  const sample=structuredClone(original);
  for(const prefix of ['receipt-','receipt-sha256-','receipt-cutoff-']){
   sample.cases[0].actions=originalActions.filter(a=>!a.startsWith(prefix));
   assert.throws(()=>deliveryCutoff(sample,home,fresh.children,sha(bytes)),/Missing or duplicate receipt/);
  }
  sample.cases[0].actions=[...originalActions];
  sample.cases[0].actions.push('receipt-cutoff-'+gap);
  assert.throws(()=>deliveryCutoff(sample,home,fresh.children,sha(bytes)));
  actions.push('pinned-complete-original-delivery','rejected-reply-before-process-exit-after-cutoff','replayed-until-'+finished);
  return finished;
}
function verifyOperator({home,fresh,operator,scope,nonce,started,finished,originalActions,actions,guiPath}){
 const load=file=>sessionRows(home,file);
 assert.equal(sessionPath(home,fresh.parent),operator);
 const parent=load(operator);
 const calls=originalCalls(parent,nonce);
 const paths=[operator,...fresh.children];
 if(guiPath)paths.push(guiPath);
 assert.equal(new Set(paths.map(path=>sessionPath(home,path))).size,guiPath?5:4);
 const window={...scope,nonce,start:started,end:finished};
 const pin='operator-span-'+verifyDirect(parent,calls,window);
 if(originalActions)assert.ok(originalActions.includes(pin),'Changed operator evidence');
 actions.push('direct-operator-verified','direct-negative-controls',pin);
 // Exercise a log with no row counters, and a physically reversed batch
 // with the original counters left intact. Only the former is valid.
 const bare=parent.map(({ordinal,...row})=>row);
 assert.deepEqual(originalCalls(bare,nonce),calls);
 verifyDirect(bare,calls,window);
 assert.throws(()=>originalCalls([...parent].reverse(),nonce),/Unexpected transcript order/);
 actions.push('checked-physical-order-without-ordinals','rejected-reversed-call-sequence');
 for(const path of fresh.children){
  const rows=load(path);
  assert.ok(Date.parse(rows[0].timestamp)>=started && Date.parse(rows[0].timestamp)<=finished);
  const child=rows.find(r=>r.type==='session_meta').payload;
  assert.equal(child.originator,'Codex Desktop');
  const call=parent.find(r=>r.type==='event_msg' && r.payload.type==='item_completed' &&
   r.payload.item.tool==='create_thread' && r.payload.item.server==='codex_app' &&
   r.payload.item.status==='completed' && JSON.parse(r.payload.item.result.content[0].text).threadId===child.id);
  assert.ok(call && Date.parse(call.timestamp)>=started && Date.parse(call.timestamp)<=finished);
  assert.equal(calls.get(child.id).callId,call.payload.item.id);
  const args=call.payload.item.arguments;
  assert.ok(args.prompt.split('\n\n[Project checkpoint snapshot]')[0].includes(nonce));
 }
 return calls;
}

// A read-only audit cannot write a gate report or substitute for live events.
function auditRecorded(env,archive){
 assert.ok(!env.ARIA_PROJECT_REPORT_PATH&&!env.ARIA_CAPTURE_HASH);
 const home=realpathSync(env.CODEX_HOME),exchange=realpathSync(env.ARIA_LIVE_EXCHANGE);
 const operator=sessionPath(home,env.ARIA_OPERATOR_LOG);
 const scope=boundScope(home,realpathSync(join(exchange,'../..')),env);
 const ledger=archivedCheck(join('.aria','acceptance','RELEASE-331'),env.ARIA_DELIVERY_RUN,env.ARIA_DELIVERY_HASH,env.ARIA_ARCHIVE_TIP);
 const zip=sha(readFileSync(archive));
 const record=readOriginal(ledger,zip,join(exchange,'challenge.txt'),false);
 const bytes=readFileSync(join(exchange,'receipt.json')),fresh=JSON.parse(bytes);
 assert.equal(fresh.nonce,record.nonce);
 assert.equal(fresh.children.length,3);assert.equal(new Set(fresh.children).size,3);
 const actions=[...ledgerActions];
 const finished=replayReceipt(record,home,fresh,bytes,actions);
 verifyOperator({...record,home,fresh,operator,scope,finished,actions});
 console.log('Offline audit only',env.ARIA_DELIVERY_RUN,zip,actions.filter(a=>!a.startsWith('operator-span-')));
}

if(process.argv[2]==='--verify-recorded'){
 assert.equal(process.argv.length,4);
 auditRecorded(process.env,process.argv[3]);
}else{
 assert.equal(process.argv.length,2);
 const tmp=mkdtempSync(join(tmpdir(),'aria-live-'));
 try{
  const env={...process.env};
  const dir=join(tmp,'build');
  execFileSync('pwsh',['-NoProfile','-NonInteractive','-File','tests/packaging/check.ps1','-Destination',dir],{env,stdio:'inherit'});
  const actions=await desktop(realpathSync(env.ARIA_CODEX_BIN),join(dir,'payload'),env,tmp);
  console.log(actions);
  if(env.ARIA_PROJECT_REPORT_PATH)writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
   schema_version:1,verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,
   cases:[{id:'delivery',status:'passed',actual:'pass',actions}]
  }));
 }finally{rmSync(tmp,{force:true,recursive:true})}
}
