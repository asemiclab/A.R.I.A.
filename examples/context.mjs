// Real CLI calls. Only the temporary directory is modified.
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const cwd=mkdtempSync(join(tmpdir(),'aria-log-demo-'));
const env={...process.env,ARIA_CONTEXT_BUDGET:'4096'};
for(const k of Object.keys(env))if(/^GIT_/i.test(k))delete env[k];
const cli=fileURLToPath(new URL('../skills/using-aria/scripts/context.mjs',import.meta.url));
const call=(...args)=>JSON.parse(execFileSync(process.execPath,[cli,...args],{cwd,env,encoding:'utf8'}));
try{
 execFileSync('git',['init','-q'],{cwd,env});
 const file=join(cwd,'build.txt');
 const data='ok\n'.repeat(250000)+'FAIL order-42 expected 90 got 89\n'+'ok\n'.repeat(250000);
 writeFileSync(file,data);
 const hit=call('lookup','build.txt','order-42');
 assert.equal(hit.literalMatches,1);assert.ok(!existsSync(join(cwd,'.aria')));
 console.log('lookup   '+hit.hits[0].text);
 const r=call('index','build.txt');assert.equal(r.bytes,Buffer.byteLength(data));
 assert.equal(r.stale,false);console.log('index    '+r.bytes+' bytes, '+r.errorLines+' error line');
 const result=call('search',r.id,'order-42');
 assert.equal(result.literalMatches,1);assert.equal(result.sha256,r.sha256);
 console.log('search   1 match, SHA-256 verified');
 writeFileSync(file,'all tests passed\n');
 assert.equal(call('resume',r.id).stale,true);
 console.log('resume   stale after the source changed');
 call('purge',r.id);assert.equal(call('stats').sources,0);
 console.log('purge    0 logs retained');
}finally{rmSync(cwd,{recursive:true,force:true})}
