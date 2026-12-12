import {execFileSync,spawnSync,spawn} from 'node:child_process';
import {cpSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,realpathSync,rmSync,writeFileSync} from 'node:fs';
import {createInterface} from 'node:readline';
import {once} from 'node:events';
import {desktop} from './release-desktop.mjs';
import {tmpdir} from 'node:os';
import {join,resolve} from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
const env={...process.env};
for(const key of Object.keys(env))if(/^ARIA_PROJECT_|^ARIA_TEST_PLUGIN$/i.test(key))delete env[key];
assert.ok(env.ARIA_PREVIOUS,'Set ARIA_PREVIOUS to an extracted 2.4.0 plugin');
env.ARIA_PREVIOUS=resolve(env.ARIA_PREVIOUS);
assert.ok(env.ARIA_CODEX_BIN,'Set ARIA_CODEX_BIN to the Codex executable');
const binary=realpathSync(env.ARIA_CODEX_BIN);
async function install(payload,base){
 const home=join(base,'codex'),cwd=join(base,'project');
 mkdirSync(home);mkdirSync(cwd);
 const isolated={...env,CODEX_HOME:home};
 const options={cwd,env:isolated,timeout:60000,windowsHide:true};
 execFileSync(binary,['plugin','marketplace','add',payload],options);
 execFileSync(binary,['plugin','add','aria@aria-dev'],options);
 const installed=join(home,'plugins','cache','aria-dev','aria','3.0.0');
 for(const line of readFileSync(join(payload,'SHA256SUMS'),'utf8').trim().split(/\r?\n/)){
  const [hex,file]=line.split('  ');
  assert.equal(createHash('sha256').update(readFileSync(join(installed,file))).digest('hex'),hex,file);
 }
 const child=spawn(binary,['app-server'],{...options,stdio:['pipe','pipe','inherit']});
 const done=once(child,'close');
 const send=(method,id,params)=>child.stdin.write(JSON.stringify({method,id,params})+'\n');
 const lines=createInterface({input:child.stdout});
 const source=join(installed,'skills','using-aria','scripts','codex-hooks.json');
 const expected=JSON.parse(readFileSync(source)).hooks;
 const verified=new Set();
 try{
  send('initialize',1,{clientInfo:{name:'aria-check',title:'ARIA package test',version:'3'},capabilities:{experimentalApi:true}});
  for await(const line of lines){
   const r=JSON.parse(line);
   assert.ifError(r.error);
   if(r.id===1){send('initialized');send('hooks/list',2,{cwds:[cwd]});send('skills/list',3,{cwds:[cwd],forceReload:true})}
   if(r.id===2){
    const inventory=r.result.data[0];
    assert.deepEqual(inventory.errors,[]);
    const hooks=inventory.hooks.filter(h=>h.pluginId==='aria@aria-dev');
    assert.equal(hooks.length,3);
    for(const name of ['SessionStart','UserPromptSubmit','PreToolUse']){
     const h=hooks.find(x=>x.eventName===name[0].toLowerCase()+name.slice(1));
     assert.ok(h?.enabled && h.source==='plugin');
     assert.equal(realpathSync(h.sourcePath),realpathSync(source));
     assert.equal(h.command,expected[name][0].hooks[0].command);
     assert.equal(h.matcher??null,expected[name][0].matcher??null);
    }
    verified.add('hooks');
   }
   if(r.id===3){
    const skills=r.result.data[0].skills.filter(s=>s.enabled&&s.name.startsWith('aria:'));
    const catalog=readdirSync(join(payload,'skills')).map(name=>'aria:'+name);
    assert.deepEqual(skills.map(s=>s.name).sort(),catalog.sort());
    for(const s of skills)assert.equal(realpathSync(s.path),realpathSync(join(installed,'skills',s.name.slice(5),'SKILL.md')));
    verified.add('skills');
   }
   if(verified.size===2)break;
  }
  assert.equal(verified.size,2);
 }finally{child.stdin.end();child.kill();await done}
 console.log('Verified Codex installation, 15 skills and 3 registered hooks in a fresh profile');
}
const tmp=mkdtempSync(join(tmpdir(),'aria-300-gate-'));
try{
 const dest=join(tmp,'build'),cwd=join(dest,'payload');
 execFileSync('pwsh',['-NoProfile','-NonInteractive','-File','tests/packaging/check.ps1','-Destination',dest],{env,stdio:'inherit'});
 const digest=createHash('sha256').update(readFileSync(join(dest,'aria-3.0.0.zip'))).digest('hex');
 await install(cwd,tmp);
 const actions=['rebuild-and-verify','codex-install-and-list','sha256-'+digest,...await desktop(binary,cwd,env,tmp)];
 for(const p of ['.codex-plugin/plugin.json','.claude-plugin/plugin.json','package.json']){
   assert.equal(JSON.parse(readFileSync(join(cwd,p))).version,'3.0.0');
 }
 const tests=readdirSync('tests',{recursive:true}).filter(p=>p.endsWith('.test.mjs')).sort();
 assert.equal(tests.length,11);
 // Only inject the test harness. Every relative runtime import now resolves inside the ZIP.
 for(const p of tests)cpSync(join('tests',p),join(cwd,'tests',p),{force:false,errorOnExist:true});
 const result=spawnSync(process.execPath,['--test','--test-concurrency=3','--test-reporter=tap',...tests.map(p=>join('tests',p))],
  {cwd,env,encoding:'utf8',timeout:270000});
 if(result.error)throw result.error;
 process.stdout.write(result.stdout);process.stderr.write(result.stderr);
 assert.equal(result.status,0);
 const value=key=>Number(result.stdout.match(new RegExp('^# '+key+' (\\d+)\\r?$','m'))?.[1]);
 for(const key of ['fail','cancelled','skipped','todo'])assert.equal(value(key),0,key);
 assert.equal(value('tests'),107);
 assert.equal(value('pass'),107);
 actions.push('test-extracted-zip');
 if(process.env.ARIA_PROJECT_REPORT_PATH)writeFileSync(process.env.ARIA_PROJECT_REPORT_PATH,JSON.stringify({
  schema_version:1,verification_id:process.env.ARIA_PROJECT_VERIFICATION_ID,candidate_digest:process.env.ARIA_PROJECT_CANDIDATE_DIGEST,
  cases:[{id:'installed',status:'passed',actual:String(value('pass')),actions}]
 }));
}finally{rmSync(tmp,{force:true,recursive:true})}
