import {output,win,sha} from './build.mjs'
import {mkdirSync,copyFileSync,mkdtempSync,readFileSync,readdirSync} from 'node:fs'
import {spawn} from 'node:child_process'
import {once} from 'node:events'
import {tmpdir} from 'node:os'
import {join,dirname,resolve} from 'node:path'
import assert from 'node:assert/strict'
for(const scenario of ['clean','upgrade']){
const dir=mkdtempSync(join(tmpdir(),'aria-smoke-'))
const env={...process.env,CODEX_HOME:join(dir,'профиль Codex'),LOCALAPPDATA:join(dir,'local')}
const exe=join(output,win),expected=sha(readFileSync(exe))
assert.equal(readFileSync(join(output,'SHA256SUMS'),'utf8').split(' ')[0],expected)
const manager=join(env.LOCALAPPDATA,'Asemic Lab','ARIA','ARIA-Setup.exe')
const previous=process.env.ARIA_SETUP_PRIOR_EXE||resolve('../../../1.release/3.3.0/Installers/ARIA-3.3.0-Windows-x64.exe')
assert.equal(sha(readFileSync(previous)),'da7dbb3a5c907a7d3710d8df352d60a2c0b1a7c2308b382023f5dd2a2dacc95a')
mkdirSync(dirname(manager),{recursive:true})
if(scenario==='upgrade')copyFileSync(previous,manager)
for(const bin of [exe,manager]){
 assert.equal(sha(readFileSync(bin)),expected)
 const child=spawn(bin,['--local-url'],{cwd:dir,env,windowsHide:true,stdio:['ignore','pipe','inherit']})
 const done=once(child,'close')
 try{
  const [data]=await once(child.stdout,'data',{signal:AbortSignal.timeout(10000)})
  const url=new URL(data.toString().trim())
  assert.equal(url.hostname,'127.0.0.1')
  let s
 const call=async(name)=>{
   const r=await fetch(url.origin+'/api/'+name,{method:'POST',headers:{Origin:url.origin,'X-Aria-Token':url.hash.slice(1),'X-Aria-Scan':s?.ScanID||'','X-Aria-Backup':s?.BackupID||''},signal:AbortSignal.timeout(60000)})
   assert.equal(r.status,200);const obj=await r.json();assert.ok(!obj.Error,obj.Error);return obj
  }
  assert.match(await (await fetch(url.origin)).text(),/A\.R\.I\.A\./)
  s=await call('check')
  assert.equal(s.Home,env.CODEX_HOME);assert.equal(s.Manager,manager);assert.ok(s.Ready)
  if(bin===exe){
   assert.equal(s.Current,'')
   const result=await call('install');assert.equal(result.Warning,'');assert.equal(result.Current,'3.3.1')
   assert.equal(result.ExpectedSkills,16);assert.deepEqual(result.Inventory,{Hooks:3,Skills:16,Trusted:0})
   assert.deepEqual(readdirSync(join(env.CODEX_HOME,'a.r.i.a._skills')),[])
   console.log('Native installation verified with empty team library',result.Inventory)
  }else{
   assert.equal(s.Current,'3.3.1');assert.ok(s.Active&&s.Embedded)
   console.log('Installed manager verified')
  }
  await call('close')
  assert.equal((await done)[0],0)
 }finally{if(child.exitCode===null)child.kill()}
}
console.log('PASS',scenario,expected)
}
