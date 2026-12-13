import {output,win,sha} from './build.mjs'
import {mkdtempSync,readFileSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import assert from 'node:assert/strict'
const dir=mkdtempSync(join(tmpdir(),'aria-smoke-'))
const env={...process.env,CODEX_HOME:join(dir,'профиль Codex'),LOCALAPPDATA:join(dir,'local')}
const exe=join(output,win),expected=sha(readFileSync(exe))
assert.equal(readFileSync(join(output,'SHA256SUMS'),'utf8').split(' ')[0],expected)
const manager=join(env.LOCALAPPDATA,'Asemic Lab','ARIA','ARIA-Setup.exe')
for(const bin of [exe,manager]){
 assert.equal(sha(readFileSync(bin)),expected)
 const child=spawn(bin,['--local-url'],{cwd:dir,env,stdio:['ignore','pipe','inherit']})
 const done=once(child,'close')
 try{
  const [data]=await once(child.stdout,'data',{signal:AbortSignal.timeout(10000)})
  const url=new URL(data.toString().trim())
  assert.equal(url.hostname,'127.0.0.1')
  const call=async(name)=>{
   const r=await fetch(url.origin+'/api/'+name,{method:'POST',headers:{Origin:url.origin,'X-Aria-Token':url.hash.slice(1)},signal:AbortSignal.timeout(60000)})
   assert.equal(r.status,200);const obj=await r.json();assert.ok(!obj.Error,obj.Error);return obj
  }
  assert.match(await (await fetch(url.origin)).text(),/A\.R\.I\.A\./)
  const s=await call('check')
  assert.equal(s.Home,env.CODEX_HOME);assert.equal(s.Manager,manager);assert.ok(s.Ready)
  if(bin===exe){
   assert.equal(s.Current,'')
   const result=await call('install');assert.equal(result.Warning,'');assert.equal(result.Current,'3.1.0')
   assert.deepEqual(result.Inventory,{Hooks:3,Skills:15,Trusted:0})
   console.log('Native installation verified',result.Inventory)
  }else{
   assert.equal(s.Current,'3.1.0');assert.ok(s.Active&&s.Embedded)
   console.log('Installed manager verified')
  }
  await call('close')
  assert.equal((await done)[0],0)
 }finally{if(child.exitCode===null)child.kill()}
}
console.log('PASS',expected)
