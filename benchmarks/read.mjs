// Expose one fixed fixture, never a path, shell or code execution parameter.
import {createInterface} from 'node:readline';
import {readFileSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
const [arm,ctx,cm]=process.argv.slice(2);
const data=readFileSync('input.txt','utf8');
function source(query){
 if(!query)return data;
 if(typeof query!=='string'||query.length>100||/[\r\n\0]/.test(query))throw Error('Use a short literal');
 if(arm==='aria310'){
  const r=spawnSync(process.execPath,[ctx,'lookup','input.txt',query],{encoding:'utf8',windowsHide:true,timeout:12000});
  if(r.status)throw Error('Lookup failed');
  return r.stdout;
 }
 if(arm==='context'){
  const calls=[{id:1,method:'initialize',params:{protocolVersion:'2025-03-26',capabilities:{},clientInfo:{name:'compare',version:'1'}}},{method:'notifications/initialized'},{id:2,method:'tools/call',params:{name:'ctx_search',arguments:{queries:[query]}}}];
  const r=spawnSync(process.execPath,[cm,'--agent','codex'],{input:calls.map(c=>JSON.stringify({jsonrpc:'2.0',...c})).join('\n')+'\n',env:{...process.env,HOME:process.cwd(),USERPROFILE:process.cwd()},encoding:'utf8',windowsHide:true,timeout:12000});
  const reply=r.stdout.trim().split('\n').map(l=>JSON.parse(l)).find(a=>a.id===2)?.result;
  if(!reply?.content||reply.isError)throw Error('Search failed');
  return reply.content.map(x=>x.text).join('\n');
 }
 return data.split('\n').filter(l=>l.toLowerCase().includes(query.toLowerCase())).join('\n')||'No hits';
}
for await(const line of createInterface({input:process.stdin})){
 const {id,method,params}=JSON.parse(line);
 if(id==null)continue;
 let result={};
 if(method==='initialize')result={protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'fixture',version:'1'}};
 if(method==='tools/list')result={tools:[{name:'inspect',description:'Read the task fixture. Omit query for full text. Supply one literal keyword to retrieve matching passages from a large input. Repeat for follow-up evidence.',inputSchema:{type:'object',properties:{query:{type:'string',maxLength:100}},additionalProperties:false},annotations:{readOnlyHint:true}}]};
 if(method==='tools/call'){
  try{result={content:[{type:'text',text:source(params.arguments?.query)}]}}
  catch{result={content:[{type:'text',text:'Fixture adapter error'}],isError:true}}
 }
 console.log(JSON.stringify({jsonrpc:'2.0',id,result}));
}
