import {ensure} from '../../verification-before-completion/scripts/contract.mjs';

export function usage(samples=[]){
 const unique=new Map();
 for(const x of samples){
   ensure(x&&typeof x.turnId==='string'&&x.turnId&&typeof x.source==='string'&&x.source,'USAGE_SOURCE_REQUIRED');
   for(const k of ['input','output'])ensure(Number.isSafeInteger(x[k])&&x[k]>=0,'INVALID_TOKENS');
   ensure((x.cached??0)>=0&&(x.cached??0)<=x.input,'INVALID_CACHE');
   const previous=unique.get(x.turnId);
   ensure(!previous||previous.input===x.input&&previous.output===x.output,'CONFLICTING_TURN');
   unique.set(x.turnId,x);
 }
 const rows=[...unique.values()];
 return {knownTokens:rows.reduce((n,x)=>n+x.input+x.output,0),turns:rows.length,
   sources:[...new Set(rows.map(x=>x.source))],coverage:'observed-turns-only'};
}
export function observe(s,now=Date.now(),seen=[]){
 const r=s.run,alerts=[],fresh=[];
 if(!r)return {mode:s.mode,alerts,fresh,monitoring:'manual'};
 const period=r.intervalMinutes*60000;
 function inspect(id,at,until,unknown=false){
   const age=now-Math.max(Date.parse(at),Date.parse(until)||0);
   const severity=unknown?'unavailable':age>=3*period?'critical':age>=2*period?'request-status':null;
   if(!severity)return;
   const key=[r.id,id,severity,at].join(':');
   const entry={id,key,severity,lastProgress:at,notify:id==='manager'?'owner':'manager'};
   alerts.push(entry);
   if(!seen.includes(key))fresh.push(entry);
 }
 if(s.mode==='running')inspect('manager',r.managerAt);
 for(const a of r.attempts)if(['issuing','running'].includes(a.phase))
   inspect(a.packet.dispatchId,a.progressAt,a.expectedEnd,a.unavailable);
 return {mode:s.mode,alerts,fresh,monitoring:'manual',managerAt:r.managerAt,intervalMinutes:r.intervalMinutes};
}
export function metrics(r){
 const last=new Map(r.attempts.map(a=>[a.packet.taskId,a]));
 return {...usage(r.samples),durationMs:Math.max(0,Date.parse(r.endedAt??new Date().toISOString())-Date.parse(r.startedAt)),
   retries:r.attempts.length-last.size,errors:r.attempts.filter(a=>a.phase==='failed').length,
   activeWorkers:r.attempts.filter(a=>a.phase==='running').length};
}
