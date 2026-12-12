import {userInfo} from 'node:os';
import {ensure} from '../../verification-before-completion/scripts/contract.mjs';

// Environment values are attribution hints, never authenticated identities.
export function identify() {
  const sources={};
  function value(field,...keys) {
    for(const key of keys) {
      const v=process.env[key];
      if(v && /^[A-Za-z0-9._:@-]{1,200}$/.test(v)) {
        sources[field]=key;
        return v;
      }
    }
    sources[field]=null;
    return null;
  }
  const threadId=value('threadId','CODEX_THREAD_ID');
  // An inherited shell can carry both clients' variables. A Codex thread
  // identifies its client. Two session IDs alone do not identify the caller.
  const codex=Boolean(process.env.CODEX_SESSION_ID);
  const claude=Boolean(process.env.CLAUDE_SESSION_ID);
  const client=threadId ? 'codex' : codex===claude ? null : codex ? 'codex' : 'claude';
  const sessionId=value('sessionId',...(client ? [client==='codex'?'CODEX_SESSION_ID':'CLAUDE_SESSION_ID']:[]));
  const agentId=value('agentId','ARIA_AGENT_ID',...(client==='codex'?['CODEX_AGENT_ID']:[]));
  const model=value('model',...(client ? [client==='codex'?'CODEX_MODEL':'ANTHROPIC_MODEL']:[]));
  let osUser=null;
  try { osUser=userInfo().username; } catch { /* an anonymous runtime */ }
  return {type:client?'agent':null,client,agentId,threadId,sessionId,model,osUser,
    pid:process.pid,version:'2.4.0',sources:{...sources,osUser:osUser?'os.userInfo':null,
      pid:'process.pid',version:'plugin',client:client?'environment':null,type:client?'environment':null}};
}

export function audit(records,args) {
  const filters=new Map();
  if(args.length && !args[0].startsWith('--')) filters.set('id',args.shift());
  while(args.length) {
    const key=args.shift();
    ensure(['--agent','--thread','--session','--today'].includes(key) && !filters.has(key),'Invalid audit filter');
    const value=key==='--today'?new Date().toISOString().slice(0,10):args.shift();
    ensure(value && !value.startsWith('--'),'Missing audit filter');
    filters.set(key,value);
  }
  return records.filter(({at,event,actor})=>{
    const values={id:event.id,'--today':at?.slice(0,10),'--agent':actor?.agentId,
      '--thread':actor?.threadId,'--session':actor?.sessionId};
    return [...filters].every(([key,v])=>values[key]===v);
  }).map(({sequence,at,event,actor,operation})=>{
    const details=publicEvent(event);
    return {sequence,at,actor:actor??null,operation:operation??event.action??null,event:details};
  });
}

export function publicEvent(event) {
  const {baseline,...details}=event;
  if(event.binding) {
    const {verifiedScope,...binding}=event.binding;
    details.binding=binding;
  }
  return details;
}
