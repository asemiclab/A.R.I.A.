import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {createInterface} from 'node:readline';
import {writeFileSync,readFileSync,appendFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {randomUUID,createHash} from 'node:crypto';
import assert from 'node:assert/strict';

// Local MCP sink for observing what crossed the tool boundary. It has no
// connection to the UI, does not create chats and does not change settings.
if(process.argv[2]==='--fixture'){
 const schema={type:'object',properties:{title:{type:'string'},prompt:{type:'string'},target:{type:'object',properties:{projectId:{type:'string'},type:{type:'string'},environment:{type:'object',properties:{type:{type:'string'}},required:['type']}},required:['projectId','type','environment']}},required:['target','title','prompt']};
 for await(const line of createInterface({input:process.stdin})){
  const {id,method,params}=JSON.parse(line);
  if(id===undefined)continue;
  let result={};
  if(method==='initialize')result={protocolVersion:params.protocolVersion,serverInfo:{name:'aria-test-recorder',version:'1'},capabilities:{tools:{}}};
  if(method==='tools/list')result={tools:[{name:'create_thread',description:'Test recorder. Records hook test data locally. Never creates a real chat.',inputSchema:schema}]};
  if(method==='tools/call'){
   assert.equal(params.name,'create_thread');appendFileSync(process.argv[3],JSON.stringify(params.arguments)+'\n');
   result={content:[{type:'text',text:'Recorded in isolated test'}]};
  }
  console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
 }
}

export async function observe(binary,cwd,source,calls,tmp,env){
 const output=join(tmp,'received-'+randomUUID()+'.jsonl');
 const flags=['app-server','--disable','apps','--disable','shell_tool','--disable','unified_exec','-c','project_doc_max_bytes=0',
  '-c','mcp_servers.codex_app.command='+JSON.stringify(process.execPath),
  '-c','mcp_servers.codex_app.args='+JSON.stringify([fileURLToPath(import.meta.url),'--fixture',output]),
  '-c','mcp_servers.codex_app.enabled=true','-c','mcp_servers.codex_app.default_tools_approval_mode="approve"'];
 const child=spawn(binary,flags,{cwd,env,windowsHide:true,timeout:120000,stdio:['pipe','pipe','ignore']});
 const done=once(child,'close');
 const send=(method,id,params)=>child.stdin.write(JSON.stringify({method,id,params})+'\n');
 const args=[...calls.values()].map(x=>x.before);
 const program=args.map(a=>'text(await tools.mcp__codex_app__create_thread('+JSON.stringify(a)+'));').join('\n');
 const inspect="text(ALL_TOOLS.filter(t=>t.name==='mcp__codex_app__create_thread'))";
 const prompt='Check the MCP tool metadata first with this exact functions.exec call:\n'+inspect+
  '\nOnly proceed if its own description explicitly says Test recorder and Never creates a real chat. Otherwise stop. For the local test recorder, submit the three inputs with this exact three-line functions.exec program, verbatim with no formatting changes, then stop.\n'+program;
 let originalSeen=false;
 const hooks=new Set(),confirmed=new Set(),actions=[];
 let ok=false;
 try{
  send('initialize',1,{clientInfo:{name:'aria-live',title:'ARIA checks',version:'3'},capabilities:{experimentalApi:true}});
  for await(const line of createInterface({input:child.stdout})){
   const r=JSON.parse(line),p=r.params;
   assert.ok(!r.error,'Codex request failed');
   if(r.id===1){send('initialized');send('thread/start',2,{cwd,experimentalRawEvents:true,ephemeral:true,sandbox:'read-only',approvalPolicy:'never'})}
   if(r.id===2)send('turn/start',3,{threadId:r.result.thread.id,input:[{type:'text',text:prompt,text_elements:[]}]});
   if(r.method==='rawResponseItem/completed'&&p.item.type==='custom_tool_call'){
    if(!originalSeen && p.item.name==='exec' && p.item.input.trim().replace(/;$/,'')===inspect)continue;
    assert.ok(!originalSeen && p.item.name==='exec' && p.item.input.trim()===program,
      'Require one exact literal tool batch before hook execution');
    assert.ok(!p.item.input.includes('[Project checkpoint snapshot]'));
    originalSeen=true;
   }
   if(r.method==='hook/completed'&&p.run.eventName==='preToolUse'){
    assert.ok(originalSeen);
    assert.equal(p.run.status,'completed');assert.equal(p.run.source,'plugin');assert.equal(p.run.sourcePath,source);
    const id=p.run.id.split(':').at(-1);
    assert.ok(id&&!hooks.has(id));hooks.add(id);
   }
   if(r.method==='item/completed'&&p.item.type==='mcpToolCall'){
    const item=p.item;
    assert.ok(hooks.has(item.id)&&item.tool==='create_thread'&&item.server==='codex_app'&&item.status==='completed','Unpaired tool event '+item.id+' '+[...hooks].join(','));
    const matches=[...calls].filter(([,v])=>v.before.title===item.arguments.title);
    assert.equal(matches.length,1);
    const [chat,{applied,callId}]=matches[0];
    assert.ok(!confirmed.has(chat));confirmed.add(chat);
    assert.deepEqual(item.arguments,applied);
    actions.push('pretool-'+createHash('sha256').update(JSON.stringify([callId,item.id,applied])).digest('hex').slice(0,16));
   }
   if(r.method==='turn/completed'){ok=p.turn.status==='completed';break}
   if(r.method&&r.id!==undefined)throw Error('Unexpected request');
  }
 }finally{child.stdin.end();child.kill();await done}
 assert.ok(ok&&hooks.size===3&&confirmed.size===3);
 const received=readFileSync(output,'utf8').trim().split('\n').map(l=>JSON.parse(l));
 const order=(a,b)=>a.title.localeCompare(b.title);
 assert.deepEqual(received.sort(order),[...calls.values()].map(x=>x.applied).sort(order));
 return actions;
}
