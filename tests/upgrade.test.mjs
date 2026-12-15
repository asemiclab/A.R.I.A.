import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync,execFileSync} from 'node:child_process';
import {readFileSync,mkdtempSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {lstatSync} from 'node:fs';
const root=process.env.ARIA_TEST_PLUGIN||fileURLToPath(new URL('../',import.meta.url));
const scripts='skills/using-aria/scripts';
const legacy=process.env.ARIA_PREVIOUS;
// SHA256SUMS from the archived 2.4.0 package (try6). Verify before running legacy code.
function verifyLegacy(dir){
 const expected=new Map([['SHA256SUMS','ef63aa0ac3f0f964812fd56d783bd989cb44b55ea5689a8966007d833ca6f191']]);
 const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
 assert.equal(lstatSync(dir).isDirectory(),true,'legacy directory');
 assert.ok(lstatSync(join(dir,'SHA256SUMS')).isFile(),'legacy manifest');
 const manifest=readFileSync(join(dir,'SHA256SUMS'));
 assert.equal(sha(manifest),expected.get('SHA256SUMS'),'legacy 2.4.0 manifest digest');
 for(const line of manifest.toString('utf8').trimEnd().split(/\r?\n/)){
  const [digest,name]=line.split('  ');
  assert.ok(name&&!expected.has(name),'legacy entry');
  expected.set(name,digest);
 }
 assert.equal(expected.size,110);
 function visit(prefix){
  for(const entry of readdirSync(join(dir,prefix),{withFileTypes:true})){
   const name=prefix+entry.name;
   if(entry.isDirectory()){visit(name+'/');continue}
   assert.ok(entry.isFile()&&expected.has(name),'unexpected legacy path '+name);
   assert.equal(sha(readFileSync(join(dir,name))),expected.get(name),'legacy content '+name);
   expected.delete(name);
  }
 }
 visit('');
 assert.equal(expected.size,0,'incomplete legacy package');
}
test('Codex primary prompt hints are read-only, scoped and free of original prompt content',t=>{
 const cwd=mkdtempSync(join(tmpdir(),'aria3-'));
 t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 const call=prompt=>spawnSync(process.execPath,[join(root,scripts,'codex-memory.mjs')],{cwd,input:JSON.stringify({cwd,hook_event_name:'UserPromptSubmit',prompt}),encoding:'utf8'}).stdout;
 assert.equal(call('translate cheese'),'');
 assert.equal(call('debug issue'),'');
 execFileSync('git',['init','-q'],{cwd});
 const output=call('Debug a timeout, do not edit SECRET_456');
 assert.match(output,/systematic-debugging/);
 assert.match(output,/read-only/);
 assert.doesNotMatch(output,/SECRET_456/);
 assert.equal(call('debug in ' + String.fromCharCode(96)+'other'+String.fromCharCode(96)+' or src/lib'),'');
 assert.equal(call('translate cheese'),'');
 assert.deepEqual(readdirSync(cwd),['.git']);
});
test('read real 2.4.0 decision and unfinished task without rewriting old history',{skip:!legacy},t=>{
 verifyLegacy(legacy);
 const cwd=mkdtempSync(join(tmpdir(),'aria compatibility '));
 t.after(()=>rmSync(cwd,{recursive:true,force:true}));
 execFileSync('git',['init','-q'],{cwd});
 const memory=(dir,action,arg)=>spawnSync(process.execPath,[join(dir,scripts,'memory.mjs'),action,...(typeof arg==='string'?[arg]:[])],{cwd,input:typeof arg==='object'?JSON.stringify(arg):undefined,encoding:'utf8'});
 assert.match(memory(legacy,'--help').stdout,/2\.4\.0/);
 assert.match(memory(root,'--help').stdout,/3\.2\.0/);
 writeFileSync(join(cwd,'price'),'12');
 assert.equal(memory(legacy,'approve',{id:'D1',topic:'bill',key:'unit',value:'RUB',reason:'local',approval:'owner test'}).status,0);
 assert.equal(memory(legacy,'checkpoint',{id:'T1',topic:'bill',expectedRevision:0,files:['price'],stage:'price stored',confirmation:'fixture checked',next:'invoice'}).status,0);
 const folder=join(cwd,'docs/aria/memory');
 const snap=()=>readdirSync(folder).map(p=>readFileSync(join(folder,p),'hex'));
 const before=snap();
 assert.equal(before.length,2);
 const context=JSON.parse(memory(root,'context').stdout);
 assert.equal(context.decisions[0].id,'D1');assert.equal(context.tasks[0].status,'ready');
 writeFileSync(join(cwd,'price'),'13');
 assert.equal(memory(root,'resume','T1').status,2);
 assert.deepEqual(snap(),before);
 assert.equal(memory(root,'checkpoint',{id:'T1',topic:'bill',expectedRevision:1,files:['price'],stage:'corrected',confirmation:'verified 13',next:'invoice'}).status,0);
 assert.deepEqual(snap().slice(0,2),before);
 assert.equal(memory(root,'resume','T1').status,0);
});
