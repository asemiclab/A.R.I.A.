#!/usr/bin/env node
import {execFileSync} from 'node:child_process';
import {lstatSync,realpathSync} from 'node:fs';
import {join,relative} from 'node:path';
import {collect,limit,list,load,localFile,mask,metadata,purgeAll,remove,sha,summary,writer} from './capture.mjs';
import {filePath} from '../../verification-before-completion/scripts/contract.mjs';
const root=realpathSync.native(process.cwd());
const [action,...args]=process.argv.slice(2);
const budget=Number(process.env.ARIA_CONTEXT_BUDGET??4096);
function check(ok,message='Invalid arguments'){if(!ok)throw Error(message)}
function number(s,max){
 check(/^\d+$/.test(s)&&Number(s)<=max);
 return Number(s);
}
function source(name){
 let path=root;
 for(const part of filePath(name).split('/')){
  check(!/^(?:\.aria|\.env(?:\..*)?|\.npmrc|\.netrc|\.ssh|credentials.*|id_rsa.*|.*\.(?:key|pem|pfx))$/i.test(part),'Sensitive path');
  path=join(path,part);
  check(!lstatSync(path).isSymbolicLink(),'Unsafe source');
 }
 const data=localFile(path,limit);
 check(!data.includes(0),'Expected UTF-8 text');
 return data;
}
function status(info){
 let stale=null;
 if(info.file){
  try{stale=sha(source(info.file))!==info.sha256}catch{stale=true}
 }
 return {id:info.id,bytes:info.bytes,sha256:info.sha256,code:info.code,signal:info.signal,
  digest:info.digest,stale};
}
function preview({data,info}){
 return {...status(info),...summary(data)};
}
function captureFile(name){
 const data=source(name);
 const sink=writer(root);
 try{sink.write(data);return preview(sink.finish({file:name},true).snapshot)}
 catch(e){sink.abort();throw e}
}
function validCommand(argv){
 check(Array.isArray(argv)&&argv.length&&argv[0]&&argv.every(v=>typeof v==='string'&&!v.includes('\0')));
}
async function run(argv){
 validCommand(argv);
 const result=await collect(root,argv,process.env,120000,{},preview);
 if(result.code!==0)process.exitCode=result.code||1;
 return result.output;
}
// FTS5 operates on verified bytes only. No project-supplied database is opened.
// Literal matches are retained even for paths, partial words and long lines.
async function search(id,query,direct=false){
 check(typeof query==='string'&&query.trim()&&query.length<=200);
 const {data,info}=direct?{data:source(id)}:load(root,id),text=data.toString('utf8');
 const terms=query.match(/[\p{L}\p{N}_]+/gu)??[];
 const hits=[];
 let backend='literal',count=0;
 const pattern=new RegExp(query.replace(/[.*+?^\x24{}()|[\]\\]/g,'\\$&'),'giu');
 for(const m of text.matchAll(pattern)){
  count++;
  if(hits.length>=12)continue;
  if(direct){
   const start=text.lastIndexOf('\n',m.index-1)+1;
   const end=text.indexOf('\n',m.index);
   const line=mask(text.slice(start,end<0?undefined:end));
   hits.push({text:line.slice(Math.max(0,m.index-start-110),m.index-start+query.length+170)});
  }else hits.push({offset:m.index,text:mask(text.slice(Math.max(0,m.index-110),m.index+query.length+170))});
 }
 if(direct)return {literalMatches:count,hits};
 if(!count&&terms.length){
  const sqlite=await import('node:sqlite').catch(()=>null);
  if(sqlite){
   const db=new sqlite.DatabaseSync(':memory:');
   try{
    db.exec('CREATE VIRTUAL TABLE chunks USING fts5(body); BEGIN');
    const insert=db.prepare('INSERT INTO chunks(body) VALUES (?)');
    for(let i=0;i<text.length;i+=1600)insert.run(text.slice(i,i+1800));
    db.exec('COMMIT');
    const expr=terms.slice(0,12).map(t=>'"'+t+'"').join(' AND ');
    const rows=db.prepare("SELECT rowid, snippet(chunks,0,'','','...',32) AS excerpt FROM chunks WHERE chunks MATCH ? ORDER BY rank LIMIT 12").all(expr);
    for(const row of rows)hits.push({offset:(row.rowid-1)*1600,text:mask(row.excerpt).slice(0,480)});
    backend='fts5';
   }finally{db.close()}
  }
 }
 return {...status(info),backend,literalMatches:count,hits};
}
async function main(){
 check(Number.isInteger(budget)&&budget>=1024&&budget<=65536,'Invalid budget (1024..65536)');
 if(action==='--help'||!action)return {commands:['run -- executable args...','batch (stdin JSON argv arrays)','lookup file query','index file','search ID query','check TASK CHECK query','read ID byteOffset byteCount','resume [ID]','stats','purge ID|all']};
 const git=execFileSync('git',['rev-parse','--show-toplevel'],{cwd:root,windowsHide:true,encoding:'utf8'});
 check(relative(root,realpathSync.native(git.trimEnd()))==='','Run from Git root');
 const [id,q,n]=args;
 if(action==='lookup'&&args.length===2)return search(id,q,true);
 if(action==='index'&&args.length===1)return captureFile(id);
 if(action==='run'&&id==='--')return run(args.slice(1));
 if(action==='batch'&&!args.length){
  let input='';
  process.stdin.setEncoding('utf8');
  for await(const chunk of process.stdin){input+=chunk;check(input.length<=65536)}
  const batch=JSON.parse(input);
  check(Array.isArray(batch)&&batch.length>0&&batch.length<=8);
  batch.forEach(validCommand);
  const results=[];
  for(const argv of batch){
   try{results.push(await run(argv))}
   catch(e){process.exitCode=1;results.push({error:mask(e.message).slice(0,240)})}
  }
  return {results};
 }
 if(action==='check'&&args.length===3){
  const {execute}=await import('../../verification-before-completion/scripts/workflow.mjs');
  const current=await execute(root,['status',id]);
  check(!current.stale&&current.digest,'Missing or stale check');
  const log=current.logs?.find(row=>row.check===q);
  check(log,'No retained log for this check');
  const result=await search(log.id,n);
  check(result.sha256===log.sha256&&result.digest===current.digest,'Check log integrity mismatch');
  return {...result,stale:false,taskStatus:current.status};
 }
 if(action==='search'&&args.length===2)return search(id,q);
 if(action==='resume'&&args.length===1)return preview(load(root,id));
 if(action==='read'&&args.length===3){
  const {data,info}=load(root,id),offset=number(q,data.length);
  const part=data.subarray(offset,offset+number(n,65536));
  return {...status(info),offset,text:mask(part.toString('utf8'))};
 }
 if(action==='purge'&&args.length===1){
  if(id==='all')return {removed:purgeAll(root)};
  remove(root,id);
  return {removed:1};
 }
 if(action==='stats'&&!args.length){
  const items=list(root);
  return {sources:items.length,rawBytes:items.reduce((a,b)=>a+b.bytes,0),budget};
 }
 if(action==='resume'&&!args.length){
  const recent=[];
  for(const {id} of list(root).slice(0,10))recent.push(status(metadata(root,id)));
  return {recent};
 }
 throw Error('See context.mjs --help');
}
function encode(value){
 const size=()=>Buffer.byteLength(JSON.stringify(value))+1;
 const top=value.results??[value];
 if(size()>budget){
  value.truncated=true;
  for(const r of top){
   if(r.hits)while(r.hits.length>1&&size()>budget)r.hits.pop();
   if(r.errors)while(r.errors.length>1&&size()>budget)r.errors.pop();
   if(size()>budget)delete r.tail;
   if(r.text&&size()>budget){
    let lo=0,hi=r.text.length;
    const full=r.text;
    while(lo<hi){
     const m=Math.ceil((lo+hi)/2);
     r.text=full.slice(0,m);
     if(size()<=budget)lo=m;else hi=m-1;
    }
    r.text=full.slice(0,lo);
   }
  }
  if(value.recent)while(value.recent.length&&size()>budget)value.recent.pop();
  if(size()>budget&&value.results)value.results=top.map(r=>({id:r.id,code:r.code,error:r.error?'failed':undefined}));
  if(size()>budget&&value.hits?.length)value.hits[0].text=value.hits[0].text.slice(0,100);
  if(size()>budget)value={id:value.id,code:value.code,stale:value.stale,truncated:true};
 }
 return JSON.stringify(value);
}
try{console.log(encode(await main()))}
catch(e){console.error(mask(e.message).slice(0,400));process.exitCode=1}
