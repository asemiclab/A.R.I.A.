import {portable,prepare,build,win,mac,sha,root,output} from './build.mjs'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import assert from 'node:assert/strict'
import {inflateRawSync,crc32} from 'node:zlib'
const work=prepare()
const env={...process.env,ARIA_SETUP_STABLE:process.env.ARIA_SETUP_STABLE||resolve(root,'../../../1.release/3.2.0/Installers/aria-3.2.0.zip'),ARIA_SETUP_LEGACY:process.env.ARIA_SETUP_LEGACY||resolve(root,'../../Installers/releases/3.0.0/aria-3.0.0.zip'),ARIA_SETUP_ORIGINAL:process.env.ARIA_SETUP_ORIGINAL||resolve(root,'../../../1.release/3.1.0/Installers/aria-3.1.0.zip'),ARIA_SETUP_RC6:process.env.ARIA_SETUP_RC6||resolve(root,'../../Installers/releases/3.1.0-rc.6/aria-3.1.0.zip')}
assert.equal(sha(readFileSync(env.ARIA_SETUP_LEGACY)),'085fcb9d3a4d6f88e2e81659e66fdfec80908afc9574bc2373f4a63fa978bf6d')
const payload=readFileSync(join(work,'payload.zip'))
assert.equal(sha(payload),'ce13b1e30c50214837d68377a94e50bc39579aaa9d8b49c53ff561769d21ef6d')
assert.equal(sha(readFileSync(env.ARIA_SETUP_ORIGINAL)),'ac1c1323e1bd0548d0d8261e514fae9c6e1578ca9b747222bfbdd1cf08929278')
function verifyMac(z){
 const end=z.length-22
 assert.equal(z.readUInt32LE(end),0x06054b50)
 assert.equal(z.readUInt16LE(end+10),3)
 let at=z.readUInt32LE(end+16)
 const files=new Map()
 for(let i=0;i<3;i++){
  assert.equal(z.readUInt32LE(at),0x02014b50)
  const p=z.readUInt32LE(at+42),n=z.readUInt16LE(at+28)
  const name=z.toString('utf8',at+46,at+46+n)
  assert.equal(z.toString('utf8',p+30,p+30+n),name)
  assert.ok(name.startsWith('A.R.I.A. Setup.app/Contents/'))
  const mode=z.readUInt32LE(at+38)>>>16
  assert.equal(mode,name.endsWith('/ARIA-Setup')?0o100755:0o100644)
  const data=inflateRawSync(z.subarray(p+30+n,p+30+n+z.readUInt32LE(at+20)))
  assert.equal(crc32(data),z.readUInt32LE(at+16))
  files.set(name.split('/Contents/')[1],data);at+=46+n
 }
 assert.equal(at,end)
 assert.match(files.get('Info.plist').toString(),/CFBundleExecutable<\/key><string>ARIA-Setup<\/string>/)
 assert.equal(files.get('Resources/ARIA.icns').toString('ascii',0,4),'icns')
 const fat=files.get('MacOS/ARIA-Setup')
 assert.equal(fat.readUInt32BE(),0xcafebabe);assert.equal(fat.readUInt32BE(4),2)
 for(const [i,name,cpu,sub] of [[8,'amd64',0x01000007,3],[28,'arm64',0x0100000c,0]]){
  assert.equal(fat.readUInt32BE(i),cpu);assert.equal(fat.readUInt32BE(i+4),sub)
  const start=fat.readUInt32BE(i+8),length=fat.readUInt32BE(i+12)
  assert.equal(start%16384,0);assert.equal(fat.readUInt32BE(i+16),14)
  const b=fat.subarray(start,start+length)
  assert.equal(b.readUInt32LE(),0xfeedfacf);assert.equal(b.readUInt32LE(4),cpu);assert.equal(b.readUInt32LE(12),2)
  assert.equal(sha(b),sha(readFileSync(join(work,'darwin-'+name))))
  assert.ok(b.includes(payload))
  let p=32,minOS
  for(let j=0;j<b.readUInt32LE(16);j++){
   if(b.readUInt32LE(p)===0x32){
    assert.equal(b.readUInt32LE(p+8),1,'macOS platform')
    minOS=b.readUInt32LE(p+12)
   }
   p+=b.readUInt32LE(p+4)
  }
  assert.equal(minOS,0x0d0000)
  console.log('Mach-O',name,length,'macOS 13 minimum')
 }
}
try{
 execFileSync(process.execPath,['setup/wizard-test.mjs'],{cwd:root,env,stdio:'inherit'})
 execFileSync('go',['test','-count=1','-v','.'],{cwd:work,env,stdio:'inherit'})
 build(work)
 const exe=readFileSync(join(output,win)),z=readFileSync(join(output,mac))
 const pe=exe.readUInt32LE(60)
 assert.equal(exe.readUInt32LE(pe),0x4550);assert.equal(exe.readUInt16LE(pe+4),0x8664);assert.equal(exe.readUInt16LE(pe+24+68),2)
 assert.ok(exe.includes(payload)&&exe.includes(Buffer.from('asInvoker'))&&exe.includes(readFileSync(join(root,'setup/icons/32.png'))))
 verifyMac(z)
 const portableBytes=readFileSync(join(output,portable))
 const nameSize=portableBytes.readUInt16LE(26)
 assert.equal(portableBytes.readUInt16LE(portableBytes.length-12),1)
 assert.equal(portableBytes.toString('utf8',30,30+nameSize),win)
 assert.deepEqual(inflateRawSync(portableBytes.subarray(30+nameSize,30+nameSize+portableBytes.readUInt32LE(18))),exe)
 assert.equal(readFileSync(join(output,'SHA256SUMS'),'utf8'),sha(exe)+'  '+win+'\n'+sha(z)+'  '+mac+'\n'+sha(portableBytes)+'  '+portable+'\n')
 execFileSync(process.execPath,['setup/smoke.mjs'],{cwd:root,env,stdio:'inherit',timeout:240000})
 const actions=['windows-archive','native-smoke','windows-exe','universal-mac','dependencies','upgrade-rollback','real-codex','update-integrity','wizard']
 if(env.ARIA_PROJECT_REPORT_PATH)writeFileSync(env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({schema_version:1,verification_id:env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:env.ARIA_PROJECT_CANDIDATE_DIGEST,cases:[{id:'SETUP',status:'passed',actual:'pass',actions}]}))
 console.log('Verified',actions)
}finally{rmSync(work,{recursive:true,force:true})}
