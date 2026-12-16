#!/usr/bin/env node
import {setTimeout as delay} from 'node:timers/promises';
import {ensure,id} from '../../verification-before-completion/scripts/contract.mjs';
import {listProfiles,loadProfile,saveProfile} from './profiles.mjs';
import {propose,library} from './team.mjs';
import {queue,validateTasks} from './planner.mjs';
import {registry} from './registry.mjs';
import {transact,discoverProject} from './store.mjs';
import {perform} from './engine.mjs';

const read=['chat-check','chat-list','chat-inbox','report','monitor','team-show'];
const write=['team-start','chat-open','chat-prepare','chat-bind','chat-reset','chat-review','transfer','team-attach','team-detach','begin','priority','next','ack','progress','availability',
 'result','attest','accept','sync','pause','stop','resume','heartbeat','revoke','release'];
const [operation]=process.argv.slice(2);
let projectId=null;
async function input(){
 let size=0;const chunks=[];
 for await(const b of process.stdin){size+=b.length;ensure(size<=2*1024*1024,'INPUT_LIMIT');chunks.push(b);}
 return JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
}
// Bounded local scheduler. No writing in the observed project and no automatic restart.
async function watch(x){
 const seen=new Set(),ticks=x.ticks;
 projectId=id(x.projectId);
 ensure(Number.isInteger(ticks)&&ticks>=1&&ticks<=96,'INVALID_TICKS');
 let interval=15;
 for(let tick=1;tick<=ticks;tick++){
   let observation;
   try{
     observation=await transact('monitor',x,false,ctx=>perform(ctx,'monitor',{seen:[...seen]}));
     if(observation.intervalMinutes)interval=observation.intervalMinutes;
     if(!observation.fresh)throw Error(observation.reasonCode??'NO_DATA');
   }catch(e){
     const key='unavailable:'+(e.code||e.message.split(' ')[0]);
     observation={status:'unavailable',fresh:seen.has(key)?[]:[{key,severity:'unavailable',notify:'owner'}]};
   }
   for(const a of observation.fresh)seen.add(a.key);
   console.log(JSON.stringify({schemaVersion:1,projectId,tick,at:new Date().toISOString(),interval,
     status:'ok',...observation,monitoring:'bounded',channel:'stdout'}));
   if(tick<ticks)await delay(interval*60000);
 }
}
async function run(x){
 if(operation==='chat-list'&&x.projectId===undefined){
   x.projectId=discoverProject();
   if(!x.projectId)return {members:[],manager:null};
 }
 if(operation==='profile-list')return listProfiles();
 if(operation==='profile-show')return {team:loadProfile(x.profileId,x.profileVersion)};
 if(operation==='profile-save'&&x.team!==undefined)return {profile:saveProfile(x.team)};
 projectId=id(x.projectId);
 if(operation==='profile-save'){
   const view=await transact('team-show',x,false,ctx=>perform(ctx,'team-show',x));
   ensure(view.team,'NO_TEAM');
   return {profile:saveProfile(view.team)};
 }
 if(operation==='team-propose')return propose(projectId,x.documents);
 if(operation==='inspect')return {library,adapter:'codex-manager',dispatch:'requires-host-confirmation',monitoring:'manual',node:process.version};
 if(operation==='plan'){
   const csv=x.registry?registry(x.registry.path):null;
   const tasks=csv?.tasks??x.tasks;
   validateTasks(tasks);
   const preview=queue(tasks,null,{verified:x.simulateAccepted??[],stale:x.simulateStale??[]});
   return {...preview,previewOnly:true,sha256:csv?.sha256,count:tasks.length,simulation:!!x.simulateAccepted};
 }
 ensure(write.includes(operation)||read.includes(operation),'UNKNOWN_OPERATION');
 return transact(operation,x,write.includes(operation)&&!(operation==='sync'&&!x.apply),ctx=>perform(ctx,operation,x));
}
try{
 const data=await input();
 if(operation==='watch')await watch(data);
 else {
 const body=await run(data);
 console.log(JSON.stringify({schemaVersion:1,projectId,operation,status:'ok',reasonCode:null,nextAction:null,evidenceRefs:[],...body}));
 }
}catch(e){
 process.exitCode=e instanceof SyntaxError||e.code&&e.code!=='EEXIST'?1:2;
 const message=e instanceof SyntaxError?'INVALID_JSON':e.message;
 console.log(JSON.stringify({schemaVersion:1,projectId,operation,status:operation==='monitor'?'unavailable':'blocked',
  reasonCode:e.code||message.split(' ')[0],message,nextAction:'inspect',evidenceRefs:[]}));
}
