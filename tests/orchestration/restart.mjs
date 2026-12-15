// AT-17 instrumentation control. Never substitutes for a real project build.
import {DatabaseSync} from 'node:sqlite';
import {fork} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
const [role,path]=process.argv.slice(2);
if(role==='service'){
 const db=new DatabaseSync(path);
 db.exec('CREATE TABLE IF NOT EXISTS farms(name TEXT PRIMARY KEY)');
 const server=createServer((req,res)=>{
   if(req.method==='POST')db.prepare('INSERT INTO farms VALUES(?)').run('Fixture');
   res.end(JSON.stringify(db.prepare('SELECT name FROM farms').all()));
 });
 server.listen(0,'127.0.0.1',()=>process.send(server.address().port));
 process.on('message',()=>server.close(()=>{db.close();process.disconnect()}));
}else if(role==='worker'){
 const db=new DatabaseSync(path,{readOnly:true});
 process.send(db.prepare('SELECT count(*) n FROM farms').get().n);db.close();process.disconnect();
}else{
 const dir=mkdtempSync(resolve('.aria','restart-'));
 async function boot(path,create){
   const app=fork(new URL(import.meta.url),['service',path],{windowsHide:true});
   const stop=once(app,'exit');
   try{
     const [port]=await once(app,'message');
     const call=async method=>(await fetch('http://127.0.0.1:'+port,{method,signal:AbortSignal.timeout(3000)})).json();
     const before=await call('GET');
     const after=create?await call('POST'):before;
     const job=fork(new URL(import.meta.url),['worker',path],{windowsHide:true});
     const done=once(job,'exit'),[count]=await once(job,'message');
     assert.equal((await done)[0],0);
     return {pid:app.pid,worker:job.pid,before,after,count};
   }finally{app.send('stop');assert.equal((await stop)[0],0)}
 }
 const file=join(dir,'fixture.sqlite');
 const initial=await boot(file,true);
 const lost=await boot(join(dir,'empty.sqlite'),false);
 const restored=await boot(file,false);
 const intact=x=>x.count===1&&x.after.length===1&&x.after[0].name==='Fixture';
 assert.equal(initial.before.length,0);assert.ok(intact(initial));
 assert.equal(intact(lost),false);assert.ok(intact(restored));
 assert.notEqual(initial.pid,restored.pid);
 const proof={synthetic:true,portalAccepted:false,initial,lost,restored};
 writeFileSync(join(dir,'proof.json'),JSON.stringify(proof));console.log(dir,proof);
}