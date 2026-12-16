import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {tmpdir} from 'node:os';
const ids=["orchestrating-agents","brainstorming","writing-plans","executing-plans","test-driven-development","systematic-debugging","verification-before-completion","requesting-code-review","receiving-code-review","subagent-driven-development","dispatching-parallel-agents","using-git-worktrees","finishing-a-development-branch","writing-skills","diagnosing-aria","using-aria"];
const prompts=[["Подключи команду проекта","Show project team","Переведи «Подключи команду проекта»"],["Проработай варианты и уточни требования","Explore options for a new app","объясни термин"],["Составь план разработки","Build a plan for the migration","обсуди идею"],["Выполни план по шагам","Execute the implementation plan","планируй релиз"],["Напиши тесты до реализации","Drive this change with TDD","покажи статус"],["Разберись почему падает импорт","Debug an intermittent timeout","проведи ревью"],["Проверь готовность к приёмке","Verify completion of this task","уточни требования"],["Запроси независимое ревью","Request a code review","исправь ошибку"],["Разбери замечания ревьюера","Evaluate reviewer feedback","настрой ветку"],["Делегируй задачу исполнителю","Delegate one isolated change","разбери замечания"],["Распредели работу параллельно","Dispatch parallel tasks","проверь результат"],["Создай изолированное рабочее дерево Git","Prepare a worktree","опиши решение"],["Заверши ветку перед слиянием","Finish the branch","создай тест"],["Создай навык для импорта","Author a new skill","диагностика сессии"],["Диагностика сессии и расход токенов","Diagnose this session","продолжи работу"],["На чём остановились","Resume this project","составь план"]];
const root=new URL('../',import.meta.url);
const read=file=>readFileSync(new URL(file,root),'utf8');
test('the installed catalog is complete and unambiguous',()=>{
  assert.deepEqual(readdirSync(new URL('skills/',root)).sort(),ids.slice().sort());
  for(const name of ids){
    const text=read('skills/'+name+'/SKILL.md');
    assert.ok(text.startsWith('---\nname: '+name+'\ndescription: '));
    assert.match(text,/## Example/);assert.match(text,/## Evidence/);
    assert.ok(text.length<4200 && text.length>650);
    assert.doesNotMatch(text,/superpowers|Jesse Vincent|2\.4\.0/i);
  }
});
for(const [i,id] of ids.entries()) test('routing '+id,async()=>{
  const {route}=await import('../skills/using-aria/scripts/guide.mjs');
  const [ru,en,miss]=prompts[i];
  for(const s of [ru,en]){
    const result=route(s);
    assert.equal(result.skill,id,s);
    assert.equal(result.authorization,false,s);
  }
  assert.notEqual(route(miss).skill,id);
});
test('negative instructions suppress side effects and irrelevant work',async()=>{
 const {route}=await import('../skills/using-aria/scripts/guide.mjs');
 assert.equal(route('Объясни почему падает импорт, ничего не меняй').readOnly,true);
 assert.equal(route('Only explain, do not edit or publish').readOnly,true);
 assert.equal(route('translate a sentence').skill,null);
 for(const prompt of ['Покажи мои профили','Подключи профиль demo','Сохрани профиль команды','List team profiles','Создай чаты агентов','Где управляющий чат?','Show agent chats','Покажи чаты команды']){
  assert.equal(route(prompt).skill,'orchestrating-agents');
  assert.equal(route(prompt).authorization,false);
 }
 for(const prompt of ['Проверь навык. Не изменяй файлы.','Проверь навык. Файлы не изменяй.','Ничего не изменяйте, проверьте готовность.']){
  assert.equal(route(prompt).readOnly,true);
  assert.equal(route(prompt).authorization,false);
 }
 for(const prompt of ['Переведи на русский текст «Create a skill for weekly reports».','Translate "Review product briefs" into Spanish.']){
  assert.equal(route(prompt).skill,null);
 }
 assert.equal(route('Переведи «debug». Составь план разработки.').skill,'writing-plans');
 assert.equal(route('Проверь, когда активируется навык проверки брифа. Файлы не меняй.').skill,'writing-skills');
 assert.equal(route('Do not delegate. Explain the issue.').skill,null);
 for(const s of ['publish this now','Просто поясни','Заверши ветку, ничего не меняй','Delegate the change']){
  assert.equal(route(s).authorization,false);
 }
});
test('plan rejects cycles, omissions, aliases, empty scope and duplicate IDs',async()=>{
 const {schedule}=await import('../skills/using-aria/scripts/guide.mjs');
 const row=(id,scope,after=[])=>({id,scope:[scope],after,proof:'observe row count',covers:[id]});
 const a=row('A','src'),b=row('B','SRC/lib'),c=row('C','docs'),d=row('D','test',['A']);
 const all=[a,b,c,d],doc={requirements:['A','B','C','D'],steps:all};
 assert.deepEqual(schedule(doc).batch,['A','C']);
 assert.deepEqual(schedule(doc).collisions,[['A','B']]);
 assert.deepEqual(schedule({...doc,verified:['A']}).batch,['B','C','D']);
 assert.deepEqual(schedule({...doc,verified:['A'],stale:['A']}).batch,['A','C']);
 assert.deepEqual(schedule({...doc,verified:['A','D'],stale:['A']}).invalidated,['A','D']);
 for(const change of [{after:['D']},{after:['X']},{scope:['a/../b']},{scope:['C:/x']},{scope:[]},{proof:' '},{covers:['missing']},{id:'B'}]){
   assert.throws(()=>schedule({...doc,steps:[{...a,...change},b,c,d]}));
 }
 assert.throws(()=>schedule({...doc,requirements:['A','B','C','D','E']}));
 assert.throws(()=>schedule({...doc,verified:['Z']}));
 assert.throws(()=>schedule({...doc,stale:['Z']}));
 assert.throws(()=>schedule({...doc,verified:['D','D'],stale:['D']}));
 assert.throws(()=>schedule({...doc,verified:['D']}));
 // Validate the claimed verification history first, then revoke stale proofs.
 const chain={requirements:['A','B','C'],steps:[a,row('B','lib',['A']),row('C','docs',['B'])]};
 const denied={order:['A','B','C'],batch:['A'],collisions:[],invalidated:['B','C'],blocked:['B','C'],complete:false};
 assert.deepEqual(schedule({...chain,verified:[],stale:['B']}),denied);
 for(const verified of [['B'],['B','C']])for(const stale of [[],['B'],['A']]){
  assert.throws(()=>schedule({...chain,verified,stale}),/Unverified predecessor of B/);
 }
 assert.deepEqual(schedule({...chain,verified:['A','B','C'],stale:['B']}).batch,['B']);
 assert.equal(schedule({...chain,verified:['A','B','C']}).complete,true);
});
test('diagnosis counts observed actions, never infers missing usage or discloses payloads',async()=>{
 const {diagnose}=await import('../skills/using-aria/scripts/guide.mjs');
 const item={type:'item.completed',item:{type:'command_execution',command:'SECRET_42',exit_code:1}};
 const start={type:'turn.started'};
 const completed={type:'turn.completed',usage:{input_tokens:123,cached_input_tokens:10,output_tokens:4}};
 const rows=[start,item,item,completed,start,{type:'turn.failed'},start];
 const result=diagnose(rows);
 assert.equal(result.actions,2);assert.equal(result.turns,2);assert.equal(result.unclosed,1);
 assert.equal(result.repeats,1);assert.equal(result.failedActions,2);
 assert.equal(result.knownTokens,127);assert.equal(result.completeUsage,false);
 assert.equal(diagnose([]).knownTokens,null);assert.doesNotMatch(JSON.stringify(result),/SECRET/);
 const mcp={type:'item.completed',item:{type:'mcp_tool_call',tool:'search',server:'local',arguments:{query:'SECRET'},status:'completed'}};
 assert.deepEqual(diagnose([start,mcp,mcp,completed]),{
  actions:2,failedActions:0,repeats:1,turns:1,unclosed:0,knownTokens:127,completeUsage:true
 });
 assert.equal(diagnose([start,completed,start]).completeUsage,false);
 assert.equal(diagnose([start,{type:'turn.completed'}]).completeUsage,false);
});
test('control test rejects false green, wrong failure and still-broken code',async()=>{
 const {discriminate}=await import('../skills/using-aria/scripts/guide.mjs');
 const e={caseId:'zero',check:'abc',baseline:{status:'fail',cause:'empty'},candidate:{status:'pass'},mutant:{status:'fail',cause:'empty'},expectedFailure:'empty'};
 assert.ok(discriminate(e).sensitive);
 for(const bad of [{baseline:{status:'pass'}},{mutant:{status:'fail',cause:'timeout'}},{candidate:{status:'skipped'}},{mutant:{status:'pass'}}])assert.equal(discriminate({...e,...bad}).sensitive,false);
});
test('all four public commands parse stdin outside the plugin root',()=>{
 const file=fileURLToPath(new URL('skills/using-aria/scripts/guide.mjs',root));
 const cli=(cmd,data)=>JSON.parse(execFileSync(process.execPath,[file,cmd],{
  cwd:tmpdir(),input:typeof data==='string'?data:JSON.stringify(data),encoding:'utf8'
 }));
 assert.deepEqual(cli('route',{prompt:'debug the parser'}),{skill:'systematic-debugging',readOnly:false,authorization:false});
 const step=(id,after=[])=>({id,after,covers:[id],scope:[id],proof:'check output'});
 const plan={requirements:['A','B'],steps:[step('A'),step('B',['A'])]};
 assert.deepEqual(cli('schedule',plan),{order:['A','B'],batch:['A'],collisions:[],invalidated:[],blocked:['B'],complete:false});
 assert.deepEqual(cli('schedule',{...plan,verified:['A']}).batch,['B']);
 const failure={status:'fail',cause:'empty'};
 const probe={caseId:'zero',check:'abc',baseline:failure,candidate:{status:'pass'},mutant:failure,expectedFailure:'empty'};
 assert.deepEqual(cli('control',probe),{sensitive:true,missing:[]});
 assert.deepEqual(cli('control',{...probe,mutant:{status:'pass'}}),{sensitive:false,missing:['detects']});
 const rows=[{type:'turn.started'},{type:'item.completed',item:{type:'command_execution',exit_code:1,command:'PRIVATE'}},
  {type:'turn.completed',usage:{input_tokens:17,output_tokens:3}},{type:'turn.started'}];
 assert.deepEqual(cli('diagnose',rows.map(row=>JSON.stringify(row)).join('\r\n')),{
  actions:1,failedActions:1,repeats:0,turns:1,unclosed:1,knownTokens:20,completeUsage:false
 });
});
