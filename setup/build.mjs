import {execFileSync} from 'node:child_process'
import {createHash} from 'node:crypto'
import {copyFileSync,mkdirSync,mkdtempSync,readdirSync,readFileSync,writeFileSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {fileURLToPath} from 'node:url'
import {deflateRawSync,crc32} from 'node:zlib'
import assert from 'node:assert/strict'
import {pathToFileURL} from 'node:url'
export const dir=fileURLToPath(new URL('.',import.meta.url)), root=resolve(dir,'..')
export const output=join(root,'dist','setup-stable')
export const win='ARIA-3.2.0-Windows-x64.exe',mac='ARIA-3.2.0-macOS-Universal.zip'
export const sha=b=>createHash('sha256').update(b).digest('hex')
export const portable=win.replace(/\.exe$/,'.zip')
const png=n=>readFileSync(join(dir,'icons',n+'.png'))
const fatInt=n=>{const b=Buffer.alloc(4);b.writeUInt32BE(n);return b}
function icons(work){
 const sizes=[16,32,48,64,128,256], list=sizes.map(png)
 const ico=Buffer.alloc(6+16*list.length)
 ico.writeUInt16LE(1,2);ico.writeUInt16LE(list.length,4)
 let offset=ico.length
 list.forEach((b,i)=>{
  const at=6+16*i
  ico[at]=ico[at+1]=sizes[i]%256;ico.writeUInt16LE(1,at+4);ico.writeUInt16LE(32,at+6)
  ico.writeUInt32LE(b.length,at+8);ico.writeUInt32LE(offset,at+12);offset+=b.length
 })
 writeFileSync(join(work,'aria.ico'),Buffer.concat([ico,...list]))
 writeFileSync(join(work,'aria.manifest'),'<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0"><assemblyIdentity version="3.2.0.1" processorArchitecture="amd64" name="AsemicLab.ARIA.Setup" type="win32"/><trustInfo xmlns="urn:schemas-microsoft-com:asm.v3"><security><requestedPrivileges><requestedExecutionLevel level="asInvoker" uiAccess="false"/></requestedPrivileges></security></trustInfo></assembly>')
 const rsrc=process.env.RSRC || (process.env.GOPATH?join(process.env.GOPATH,'bin','rsrc.exe'):'rsrc')
 execFileSync(rsrc,['-arch','amd64','-ico','aria.ico','-manifest','aria.manifest','-o','icon_windows_amd64.syso'],{cwd:work})
 const chunks=Buffer.concat(['icp4','icp5','icp6','ic07','ic08','ic09','ic10'].map((s,i)=>{
  const b=png(16<<i);return Buffer.concat([Buffer.from(s),fatInt(8+b.length),b])
 }))
 return Buffer.concat([Buffer.from('icns'),fatInt(8+chunks.length),chunks])
}
function universal(binaries){
 const align=n=>Math.ceil(n/16384)*16384
 let offset=16384
 const table=binaries.map(b=>{
  assert.equal(b.readUInt32LE(),0xfeedfacf)
  const entry=[b.readUInt32LE(4),b.readUInt32LE(8),offset,b.length,14]
  offset=align(offset+b.length);return entry
 })
 const result=Buffer.alloc(table.at(-1)[2]+table.at(-1)[3])
 Buffer.concat([0xcafebabe,2,...table.flat()].map(fatInt)).copy(result)
 binaries.forEach((b,i)=>b.copy(result,table[i][2]))
 return result
}
// Small fixed-size ZIP with UNIX permissions for Archive Utility.
function archive(entries,prefix='A.R.I.A. Setup.app/Contents/'){
 const files=[],index=[];let offset=0
 for(const [path,b] of Object.entries(entries)){
  const name=Buffer.from(prefix+path),data=deflateRawSync(b,{level:9})
  const h=Buffer.alloc(30);h.writeUInt32LE(0x04034b50);h.writeUInt16LE(20,4);h.writeUInt16LE(0x800,6)
  h.writeUInt16LE(8,8);h.writeUInt16LE(0x2821,12);h.writeUInt32LE(crc32(b),14);h.writeUInt32LE(data.length,18)
  h.writeUInt32LE(b.length,22);h.writeUInt16LE(name.length,26)
  const record=Buffer.alloc(46);record.writeUInt32LE(0x02014b50);record.writeUInt16LE(0x0314,4);h.copy(record,6,4)
  record.writeUInt32LE(path.startsWith('MacOS/')?0x81ed0000:0x81a40000,38);record.writeUInt32LE(offset,42)
  files.push(h,name,data);index.push(record,name);offset+=30+name.length+data.length
 }
 const tail=Buffer.alloc(22),central=Buffer.concat(index);tail.writeUInt32LE(0x06054b50)
 tail.writeUInt16LE(index.length/2,8);tail.writeUInt16LE(index.length/2,10);tail.writeUInt32LE(central.length,12);tail.writeUInt32LE(offset,16)
 return Buffer.concat([...files,central,tail])
}
const plist=Buffer.from('<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">\n<plist version="1.0"><dict>'+
 Object.entries({CFBundleExecutable:'ARIA-Setup',CFBundleDisplayName:'A.R.I.A. Setup',CFBundleName:'A.R.I.A. Setup',CFBundleIdentifier:'ru.asemic.aria.setup',CFBundlePackageType:'APPL',CFBundleIconFile:'ARIA.icns',CFBundleShortVersionString:'3.2.0',CFBundleVersion:'3201',LSMinimumSystemVersion:'13.0'}).map(([k,v])=>'<key>'+k+'</key><string>'+v+'</string>').join('')+'<key>LSUIElement</key><true/></dict></plist>')
export function prepare(){
 mkdirSync(output,{recursive:true})
 const work=mkdtempSync(join(root,'dist','setup-work-'))
 for(const n of readdirSync(dir).filter(n=>n.endsWith('.go')||n==='go.mod'||n==='index.html'))copyFileSync(join(dir,n),join(work,n))
 copyFileSync(join(root,'assets/mark.svg'),join(work,'mark.svg'))
 execFileSync('pwsh',['-NoProfile','-File','scripts/package-local.ps1','-OutputDirectory',work],{cwd:root,stdio:'inherit'})
 const payload=readFileSync(join(work,'aria-3.2.0.zip'))
 assert.ok(readFileSync(join(work,'main.go'),'utf8').includes(sha(payload)),'Unreviewed payload')
 writeFileSync(join(work,'payload.zip'),payload)
 return work
}
export function build(work){
 const icon=icons(work)
 function compile(GOOS,GOARCH){
  const to=join(work,GOOS+'-'+GOARCH+(GOOS==='windows'?'.exe':''))
  execFileSync('go',['build','-buildvcs=false','-trimpath','-ldflags','-s -w'+(GOOS==='windows'?' -H=windowsgui':''),'-o',to,'.'],{cwd:work,env:{...process.env,CGO_ENABLED:'0',GOOS,GOARCH},stdio:'inherit'})
  return readFileSync(to)
 }
 const exe=compile('windows','amd64'),macho=universal(['amd64','arm64'].map(a=>compile('darwin',a)))
 const zip=archive({'Info.plist':plist,'Resources/ARIA.icns':icon,'MacOS/ARIA-Setup':macho})
 const windowsArchive=archive({[win]:exe},'')
 writeFileSync(join(output,portable),windowsArchive)
 const sums=sha(exe)+'  '+win+'\n'+sha(zip)+'  '+mac+'\n'+sha(windowsArchive)+'  '+portable+'\n'
 writeFileSync(join(output,win),exe);writeFileSync(join(output,mac),zip);writeFileSync(join(output,'SHA256SUMS'),sums)
 const html=readFileSync(join(dir,'download.html'),'utf8').replace('<!-- BRAND -->',readFileSync(join(work,'mark.svg'),'utf8'))
 for(const name of [win,mac,'SHA256SUMS'])assert.ok(html.includes('href="'+name+'"'))
 writeFileSync(join(output,'download.html'),html)
 console.log(output,sums)
}
if(pathToFileURL(process.argv[1]).href===import.meta.url){
 const work=prepare()
 try{build(work)}finally{rmSync(work,{recursive:true,force:true})}
}
