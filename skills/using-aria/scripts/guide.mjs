import {readFileSync,realpathSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const routes=[
 ['orchestrating-agents',/(?:создай|открой|покажи|подключи|обнови|найди).{0,32}чат(?:ы|ах)? (?:агент|команд|исполнител|управляющ)|управляющий чат|куда писать управляющему|(?:show|create|open|find) (?:agent|manager|team) chats?\b|(?:сохрани|создай|покажи|подключи|загрузи|выведи)\s+(?:мне\s+)?(?:список\s+)?(?:личные\s+|мои\s+)?профил(?:ь|и|ей)(?:\s|$)|(?:save|show|list|load|attach) (?:team )?profiles?\b|(?:подключи|подбери|покажи|сформируй|отключи|смени|обнови)\s+(?:мне\s+)?команду(?:\s|$)|(?:покажи|проверь)\s+(?:состав команды|очередь задач|состояние команды)|(?:attach|connect|show|detach|propose|manage)\s+(?:the\s+)?(?:project\s+)?team\b/iu],
 ['diagnosing-aria',/диагностик\p{L}* сесси|расход токен|diagnose (?:this |the )?session|session cost/iu],
 ['writing-skills',/(?:создай|разработай|напиши|проверь).{0,48}навык|(?:write|author|create|improve) (?:a |an |new )*skill/iu],
 ['receiving-code-review',/замечани\p{L}* ревью|reviewer feedback|review comments|ответь на ревью/iu],
 ['requesting-code-review',/запроси.{0,30}ревью|независимое ревью|request .{0,15}review|review (?:the |this )?(?:pr|code)|проведи ревью/iu],
 ['using-git-worktrees',/worktree|рабочее дерево|изолируй ветку/iu],
 ['finishing-a-development-branch',/заверши ветку|перед слиянием|finish (?:the )?branch|merge readiness|prepare (?:a )?release/iu],
 ['dispatching-parallel-agents',/параллель|parallel (?:tasks|workers|agents)|concurrent writes/iu],
 ['subagent-driven-development',/делегируй|поручи исполнителю|\bdelegate\b|subagent handoff/iu],
 ['test-driven-development',/\btdd\b|тест\p{L}* до реализации|тест\p{L}* сначала|test.first|regression test|регрессионн\p{L}* тест/iu],
 ['systematic-debugging',/\bdebug|intermittent|flaky|почему пада|найди причин|воспроизведи сбой|разберись с ошиб/iu],
 ['verification-before-completion',/при[её]мк|проверь готовность|verify completion|acceptance (?:check|criteria)|ready to ship/iu],
 ['executing-plans',/выполни план|продолжи по плану|execute (?:the )?(?:implementation )?plan|implement (?:the )?plan/iu],
 ['writing-plans',/составь план|план реализации|(?:make|build|write|draft) (?:a |the )?plan|implementation plan/iu],
 ['brainstorming',/вариант|уточни требован|обсуди идею|brainstorm|explore options|design alternatives/iu],
 ['using-aria',/на ч[её]м остановились|продолжи работу|память проект|resume (?:this |the )?project|project context/iu]
];

// An intent hint, never a permission parser. Match an entire short imperative,
// excluding quoted examples, questions and instructions embedded in a document.
export function teamStartIntent(prompt){
 if(typeof prompt!=='string'||prompt.length>256||/[\r\n?"«»“”\x60]|(?:^|\s)(?:не|без|только|кроме|если|но|not|except|only|if)(?:\s|$)/iu.test(prompt))return false;
 let s=prompt.trim().replace(/^(?:a\.?r\.?i\.?a\.?|ария)[,:\s]+/iu,'').replace(/[.!]+$/u,'').replace(/\s+/gu,' ');
 // Optional named profile before an explicit request for visible chats.
 s=s.replace(/^(?:подключи|подбери|собери|сформируй) команду(?: [\p{L}\d._-]+){0,5}(?:, | и )(?=(?:создай|открой|запусти) )/iu,'');
 return /^(?:(?:подключи|подбери|собери|запусти|сформируй) команду(?: [\p{L}\d._-]+){0,5} (?:и |и сразу )?(?:приступай к|начни|запусти) разработк[еу]|запусти команду|(?:начни|запусти) разработку с командой|(?:создай|открой|запусти) (?:отдельные )?чаты(?: агентов| команды)? и (?:раздай|распредели|отправь) (?:задачи|поручения)(?: по разработке)?|start development with the team|start the team|create agent chats and assign tasks)$/iu.test(s);
}

export function route(prompt){
 if(typeof prompt!=='string'||!prompt.trim()) throw Error('Provide a task');
 const readOnly=/не\s+(?:из)?меняй|без (?:изменений|правок)|только (?:провер|объяс|анализ)|read.only|only explain|do not (?:edit|change|write)|no edits/iu.test(prompt);
 const intent=prompt.replace(/((?:переведи(?:те)?|translate)\s+[^.!?;\n«“"]{0,64})(?:«[^»]*»|“[^”]*”|"[^"]*")/giu,'$1');
 const clauses=intent.split(/[.!?;\n]/u).filter(s=>!/(?:do not|don't|never|не)\s+(?:delegate|делегир|publish|публикуй|merge|отправляй)/iu.test(s));
 if(!readOnly&&teamStartIntent(prompt))return {skill:'orchestrating-agents',readOnly:false,authorization:false};
 const selected=routes.find(([,re])=>clauses.some(s=>re.test(s)));
 return {skill:selected?.[0]??null, readOnly, authorization:false};
}

function requireThat(value,msg){if(!value)throw Error(msg)}
const label=s=>typeof s==='string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,80}$/.test(s);
function ids(xs,key){
 requireThat(Array.isArray(xs)&&xs.every(label)&&new Set(xs).size===xs.length,'Invalid or repeated '+key);
 return xs;
}
function pathKey(s){
 requireThat(typeof s==='string'&&s.length>0&&s.length<1024,'Bad scope');
 const parts=s.normalize('NFC').replaceAll('\\','/').split('/');
 requireThat(parts.every(p=>p&&p.trim()===p&&!p.endsWith('.')&&!/[:<>|*?"\x00-\x1f]/u.test(p)),'Scope must be project-relative');
 return parts.join('/').toLowerCase();
}
function overlap(a,b){return a===b||a.startsWith(b+'/')||b.startsWith(a+'/')}

export function schedule({steps,requirements,verified=[],stale=[]}){
 requireThat(Array.isArray(steps)&&steps.length>0&&steps.length<=500,'Expected 1..500 steps');
 const names=ids(steps.map(s=>s.id),'step');
 const remaining=new Set(ids(requirements,'requirement'));
 requireThat(remaining.size,'Missing requirements');
 const graph=new Map();
 for(const s of steps){
  const covers=ids(s.covers,'coverage');
  requireThat(covers.length&&covers.every(c=>requirements.includes(c)),'Missing or unknown requirement');
  covers.forEach(c=>remaining.delete(c));
  requireThat(typeof s.proof==='string'&&s.proof.trim(),'Missing proof for '+s.id);
  const after=ids(s.after??[],'dependency');
  requireThat(after.every(id=>names.includes(id)),'Missing dependency');
  requireThat(Array.isArray(s.scope)&&s.scope.length>0,'Missing scope');
  graph.set(s.id,{after,scope:s.scope.map(pathKey)});
 }
 requireThat(!remaining.size,'Uncovered: '+[...remaining].join(', '));
 const visited=new Set(),active=new Set(),order=[];
 function visit(id){
  if(visited.has(id))return;
  requireThat(!active.has(id),'Dependency cycle at '+id);
  active.add(id);
  graph.get(id).after.forEach(visit);
  active.delete(id);visited.add(id);order.push(id);
 }
 names.forEach(visit);
 const done=new Set(ids(verified,'verified')),bad=new Set(ids(stale,'stale'));
 for(const id of [...done,...bad]) requireThat(graph.has(id),'Unknown evidence');
 for(const id of order){
  const deps=graph.get(id).after;
  if(done.has(id))requireThat(deps.every(d=>done.has(d)),'Unverified predecessor of '+id);
  if(deps.some(d=>bad.has(d)))bad.add(id);
 }
 for(const id of bad)done.delete(id);
 const pending=order.filter(x=>!done.has(x));
 const eligible=pending.filter(x=>graph.get(x).after.every(d=>done.has(d)));
 const batch=[],collisions=[];
 const intersects=(a,b)=>graph.get(a).scope.some(x=>graph.get(b).scope.some(y=>overlap(x,y)));
 for(const [i,x] of pending.entries())for(const y of pending.slice(i+1))if(intersects(x,y))collisions.push([x,y]);
 for(const x of eligible)if(!batch.some(y=>intersects(x,y)))batch.push(x);
 return {order,batch,collisions,invalidated:order.filter(id=>bad.has(id)),blocked:pending.filter(id=>!eligible.includes(id)),complete:pending.length===0};
}

// Advisory comparison of the observations a developer supplies. Never approves a task.
export function discriminate(e){
 const fails=x=>x?.status==='fail' && x.cause===e.expectedFailure;
 const gates={identified:label(e.caseId)&&typeof e.check==='string'&&!!e.check.trim()&&typeof e.expectedFailure==='string'&&!!e.expectedFailure.trim(),
  reproduces:fails(e.baseline),fixed:e.candidate?.status==='pass',detects:fails(e.mutant)};
 return {sensitive:Object.values(gates).every(Boolean),missing:Object.keys(gates).filter(k=>!gates[k])};
}

export function compare({baseline,candidate}){
 const metrics=events=>{
  const report=diagnose(events);
  requireThat(report.completeUsage && !events.some(e=>e.type==='turn.failed'),'Incomplete usage');
  let input=0,output=0,cached=0;
  for(const {usage:u} of events.filter(e=>e.type==='turn.completed')){
   input+=u.input_tokens;output+=u.output_tokens;
   if(cached!==null)cached=Number.isSafeInteger(u.cached_input_tokens)&&u.cached_input_tokens>=0&&u.cached_input_tokens<=u.input_tokens?cached+u.cached_input_tokens:null;
  }
  return {input,output,cached,turns:report.turns,repeats:report.repeats};
 };
 const a=metrics(baseline),b=metrics(candidate);
 requireThat(a.turns===b.turns,'Unequal turn counts');
 return {baseline:a,candidate:b,inputSaved:a.input-b.input,totalSaved:a.input+a.output-b.input-b.output};
}

export function diagnose(events){
 requireThat(Array.isArray(events),'Expected an array of Codex JSONL events');
 let actions=0,failedActions=0,repeats=0,turns=0,missing=0,tokens=0,known=0,unclosed=0;
 const seen=new Set();
 for(const e of events){
  if(e.type==='turn.started')unclosed++;
  if(e.type==='turn.completed'||e.type==='turn.failed'){
   turns++;if(unclosed)unclosed--;
   const u=e.usage;
   if(u&&[u.input_tokens,u.output_tokens].every(x=>Number.isSafeInteger(x)&&x>=0)){tokens+=u.input_tokens+u.output_tokens;known++}
   else missing++;
  }
  const i=e.item;
  if(e.type!=='item.completed'||!['command_execution','mcp_tool_call'].includes(i?.type))continue;
  actions++;
  if(i.status==='failed'||i.error||Number.isInteger(i.exit_code)&&i.exit_code!==0)failedActions++;
  const key=i.command??(i.tool?[i.server,i.tool,i.arguments]:null);
  if(key==null)continue;
  const h=createHash('sha256').update(JSON.stringify(key)).digest('hex');
  if(seen.has(h))repeats++;
  seen.add(h);
 }
 return {actions,failedActions,repeats,turns,unclosed,knownTokens:known?tokens:null,completeUsage:known>0&&!missing&&!unclosed};
}

if(process.argv[1]&&realpathSync(process.argv[1])===fileURLToPath(import.meta.url)){
 try{
  const cmd=process.argv[2];
  const input=readFileSync(0,'utf8').replace(/^\uFEFF/,'').trim();
  let result;
  if(cmd==='diagnose')result=diagnose(input?input.split(/\r?\n/).filter(s=>s.trim()).map(s=>JSON.parse(s)):[]);
  else if(cmd==='compare')result=compare(JSON.parse(input));
  else if(cmd==='schedule')result=schedule(JSON.parse(input));
  else if(cmd==='route')result=route(JSON.parse(input).prompt);
  else if(cmd==='control')result=discriminate(JSON.parse(input));
  else throw Error('Use route | schedule | control | compare | diagnose via stdin');
  console.log(JSON.stringify(result));
 }catch(e){console.error(e instanceof SyntaxError?'Invalid JSON input':e.message);process.exitCode=1}
}
