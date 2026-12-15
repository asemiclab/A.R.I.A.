import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { ensure, filePath, hash, id, text, validate, validateReview } from './contract.mjs';
import { readSource, snapshot, declaredInputs } from './snapshot.mjs';
import { runCheck } from './checks.mjs';
import { runReview } from './reviewer.mjs';

function readPlan(root, path) {
  let name=root;
  for (const part of filePath(path).split('/')) {
    name=join(name,part);
    ensure(!lstatSync(name).isSymbolicLink(),'Недопустимая ссылка на план');
  }
  const stat=lstatSync(name);
  ensure(stat.isFile() && stat.size<=1024*1024,'План должен быть файлом до 1 МиБ');
  return validate(JSON.parse(readFileSync(name,'utf8').replace(/^\uFEFF/,'')));
}

function folder(root, task, create) {
  let dir=root;
  for (const part of ['.aria','acceptance',id(task)]) {
    dir=join(dir,part);
    if (create && !existsSync(dir)) {
      try { mkdirSync(dir,{mode:0o700}); } catch (e) { if (e.code!=='EEXIST') throw e; }
    }
    ensure(lstatSync(dir).isDirectory(),'Небезопасный путь к журналу');
    if (part==='acceptance' && create && !existsSync(join(dir,'.gitignore'))) {
      writeFileSync(join(dir,'.gitignore'), '*\n', {flag:'wx'});
    }
  }
  return dir;
}

function apply(state,event) {
  switch (event.type) {
    case 'plan':
      Object.assign(state,{plan:event.plan,path:event.path,run:null,observations:Object.create(null),review:null});
      break;
    case 'checking':
      Object.assign(state,{run:null,observations:Object.create(null),review:null});
      break;
    case 'checked':
      state.run=event;
      break;
    case 'observed':
      state.observations[event.requirement]=event;
      break;
    case 'reviewing':
      state.review=null;
      break;
    case 'reviewed':
      state.review=event;
      state.findings=event.outstanding;
      break;
    default: throw new Error('Неизвестный тип записи');
  }
}

function journal(dir) {
  const state={findings:[]};
  const history=[];
  let previous=null;
  const next=()=>String(history.length+1).padStart(8,'0')+'.json';
  function retain(record, file) {
    ensure(record.event.previous===previous && record.hash===hash(record.event),'Нарушена целостность (integrity) '+file);
    previous=record.hash;
    apply(state,record.event);
    const {at,type,digest,report,provider}=record.event;
    history.push({file,at,type,digest,provider,findings:state.findings.map(f=>f.id),resolutions:report?.resolutions});
  }
  for (const file of readdirSync(dir).filter(f=>f.endsWith('.json')).sort()) {
    const path=join(dir,file);
    ensure(file===next() && lstatSync(path).isFile(),'Invalid history '+file);
    retain(JSON.parse(readFileSync(path,'utf8')),file);
  }
  function append(type, data) {
    const file=next();
    const event={type,at:new Date().toISOString(),previous,...data};
    const record={event,hash:hash(event)};
    const tmp=join(dir,randomUUID()+'.tmp');
    writeFileSync(tmp,JSON.stringify(record),{flag:'wx',mode:0o600});
    ensure(!existsSync(join(dir,file)),'Конкурирующая запись');
    renameSync(tmp,join(dir,file));
    retain(record,file);
  }
  return {state,history,append};
}

// Later parallel tasks legitimately change the workspace. Bind only the reviewed
// sources, check files, plan and review record for downstream dependency checks.
export function reviewSeal(root,task) {
  const {state,history}=journal(folder(root,task,false));
  const plan=readPlan(root,state.path);
  ensure(state.review&&hash(plan)===hash(state.plan),'STALE_PLAN');
  const files=new Set([...plan.requirements,...plan.checks].flatMap(v=>v.files??[]));
  const extra=plan.inputs?.length||plan.envKeys?.length?{inputs:declaredInputs(root,plan)}:{};
  return hash({plan,...extra,review:state.review,last:history.at(-1),
    files:[...files].map(path=>[path,readSource(root,path,state.run.snapshot)])});
}

function current(root,state) {
  ensure(hash(readPlan(root,state.path))===hash(state.plan),'Изменились условия. Зафиксируйте новую версию плана.');
  return snapshot(root,state.plan);
}

function checkResults(state, requirement) {
  const results=[];
  for (const check of state.plan.checks) {
    const run=state.run?.measurements.find(m=>m.id===check.id);
    for (const c of check.cases.filter(c=>c.requirement===requirement)) {
      const match=run?.cases.find(m=>m.id===c.id);
      let status=match?.status??'unchecked';
      if (run && (run.code!==0 || run.error) && status!=='skipped') status='failed';
      results.push({check:check.id,case:c.id,expected:c.expected,actual:match?.actual,
        missing:match?.missing,status,code:run?.code,error:run?.error});
    }
  }
  return results;
}

function summarize(root,state,history) {
  const {plan,run,review,observations,findings}=state;
  let stale='';
  if (run) {
    try {
      if (current(root,state).digest!==run.digest) stale='Изменились файлы, Git или окружение';
    } catch (e) { stale=e.message; }
  }
  const rows=plan.requirements.map(req=>{
    const checks=checkResults(state,req.id);
    const assessment=review?.report.assessments.find(a=>a.id===req.id);
    const observation=observations[req.id];
    let status='passed';
    if (stale) status='stale';
    else if (checks.some(c=>c.status==='failed') || observation?.verdict==='fail') status='failed';
    else if (findings.some(f=>f.requirement===req.id)) status='changes_requested';
    else if (req.manual && (observation?.verdict!=='pass' || observation.digest!==run?.digest)) status='manual';
    else if (checks.some(c=>c.status!=='passed')) status='unchecked';
    return {id:req.id,expected:req.expected,files:req.files,status,checks,manual:req.manual,
      observation:observation?.note,assessment};
  });
  const ready=!!run && !!review && review.digest===run.digest && !findings.length
    && rows.every(r=>r.status==='passed' && r.assessment?.implementation && r.assessment?.adequate);
  const last=history.at(-1);
  const status=stale?'stale':ready?'ready':!run?'unchecked':findings.length?'changes_requested':
    rows.some(r=>r.status==='failed' || r.status==='unchecked')?'blocked':!review?'needs_review':'manual';
  const evidence=history.findLast(e=>e.type==='checked' && e.digest===run?.digest);
  return {task:plan.task,status,ready,stale,digest:run?.digest,head:run?.snapshot.head,
    logs:run?.measurements.filter(m=>m.log).map(m=>({check:m.id,...m.log})),
    plan:state.path,reviewer:review?.provider,rows,findings,last,evidence:evidence?.file};
}

function packetFor(root,state) {
  const {plan,run,findings}=state;
  const paths=new Set([...plan.requirements,...plan.checks].flatMap(item=>item.files));
  const sources=Object.fromEntries([...paths].map(path=>[path,readSource(root,path,run.snapshot)]));
  const measurements=run.measurements.map(({id,cases,code,error})=>({id,cases,code,error}));
  return {digest:run.digest,requirements:plan.requirements,checks:plan.checks,measurements,sources,
    previousFindings:findings};
}

async function change(root,log,args,plan,reviewer) {
  const {append,state}=log;
  const [action,target,option,verdict,note,digest]=args;
  if (action==='plan') {
    if (hash(state.plan??null)!==hash(plan) || target!==state.path) append('plan',{plan,path:target});
    return;
  }
  if (action==='status') return;
  if (action==='check') {
    append('checking',{});
    const before=current(root,state);
    const measurements=[];
    for (const check of state.plan.checks) {
      const result=await runCheck(root,check,before.digest);
      measurements.push(result);
      try {
        if (current(root,state).digest!==before.digest) {
          result.error='Входы изменились во время проверки. Повторите запуск.';
          break;
        }
      } catch (e) {
        result.error=e.message;
        break;
      }
    }
    append('checked',{digest:before.digest,snapshot:before,measurements});
    return;
  }
  const {run}=state;
  ensure(run && current(root,state).digest===run.digest,'Требуется новый запуск check');
  if (action==='observe') {
    ensure(state.plan.requirements.some(r=>r.id===option && r.manual),'Требуется ручной критерий');
    ensure(['pass','fail'].includes(verdict) && run.digest===digest,'Неверный результат или снимок');
    append('observed',{requirement:option,verdict,note:text(note,'наблюдение'),digest});
    return;
  }
  ensure(['codex','claude'].includes(option),'Выберите codex или claude');
  ensure(state.plan.requirements.every(r=>checkResults(state,r.id).every(c=>c.status==='passed')),
    'Сначала устраните ошибки и пропуски автоматических проверок');
  append('reviewing',{provider:option,digest:run.digest});
  const packet=packetFor(root,state);
  const report=await reviewer(option,packet);
  const outstanding=validateReview(report,packet);
  // The provider may reuse a local label after closure. Journal IDs remain unique.
  const past=new Set(log.history.flatMap(entry=>entry.findings));
  const reserved=new Set(outstanding.map(f=>f.id));
  for (const finding of report.findings) {
    if (!past.has(finding.id)) continue;
    let n=1;
    while (past.has('F'+n) || reserved.has('F'+n)) n++;
    finding.id='F'+n;
    reserved.add(finding.id);
  }
  ensure(current(root,state).digest===run.digest,'Снимок устарел во время ревью');
  append('reviewed',{provider:option,digest:run.digest,report,outstanding});
}

export async function execute(root,args,reviewer=runReview) {
  const [action,target]=args;
  const arity={plan:2,check:2,observe:6,review:3,status:2,history:2};
  ensure(Object.hasOwn(arity,action) && args.length===arity[action],'Используйте --help для списка команд');
  const plan=action==='plan'?readPlan(root,target):undefined;
  const task=plan?.task??id(target);
  const dir=folder(root,task,!!plan);
  const lock=join(dir,'.lock');
  try {
    writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600});
  } catch (e) {
    if (e.code==='EEXIST') throw new Error('Задача занята. Проверьте владельца блокировки '+lock);
    throw e;
  }
  try {
    const log=journal(dir);
    ensure(plan || log.state.plan?.task===task,'Сначала зафиксируйте план задачи');
    if (action==='history') return log.history;
    await change(root,log,args,plan,reviewer);
    return summarize(root,log.state,log.history);
  } finally { unlinkSync(lock); }
}
