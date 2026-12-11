import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, lstatSync, readFileSync, rmSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ensure, fields, hash } from './contract.mjs';
import { resolveExecutable } from './snapshot.mjs';

const maxBytes = 1024 * 1024;

function collect(child, timeoutMs) {
  return new Promise(resolve=>{
    let error = '';
    const chunks = [];
    let size = 0;
    function stop(reason) {
      if (error) return;
      error = reason;
      if (child.pid && process.platform==='win32') {
        spawnSync(join(process.env.SystemRoot,'System32','taskkill.exe'),['/pid',String(child.pid),'/T','/F'],
          {windowsHide:true,stdio:'ignore',timeout:4000});
      } else if (child.pid) {
        try { process.kill(-child.pid,'SIGKILL'); } catch { /* Already exited. */ }
      }
      child.kill('SIGKILL');
      child.stdout.destroy();
      child.stderr.destroy();
    }
    const timer=setTimeout(()=>stop('Превышено время проверки'),timeoutMs);
    function record(data) {
      size+=data.length;
      if (size>maxBytes) stop('Вывод превышает 1 МиБ');
      else chunks.push(data);
    }
    child.stdout.on('data',record);
    child.stderr.on('data',record);
    child.on('error',e=>{error=e.message;});
    child.once('close',(code,signal)=>{
      clearTimeout(timer);
      resolve({code,signal,error,output:Buffer.concat(chunks).toString('utf8')});
    });
  });
}

function measurements(check, report, verification, digest) {
  fields(report,['schema_version','verification_id','candidate_digest','cases'],'report');
  ensure(report.schema_version===1 && report.verification_id===verification
    && report.candidate_digest===digest,'Отчёт относится к другому запуску или снимку');
  ensure(Array.isArray(report.cases) && report.cases.length===check.cases.length,
    'Неполный или избыточный состав проверок');
  return check.cases.map(item=>{
    const found=report.cases.filter(c=>c.id===item.id);
    ensure(found.length===1,'Пропуск или повтор: '+item.id);
    const c=found[0];
    fields(c,['id','actual','actions','status'],'case');
    const actions=c.actions;
    ensure(Array.isArray(actions) && actions.every(a=>typeof a==='string' && a.trim())
      && new Set(actions).size===actions.length,'Некорректные действия: '+item.id);
    const missing=item.actions.filter(action=>!actions.includes(action));
    let status='failed';
    if (c.status==='skipped') status='skipped';
    else if (c.status==='passed' && c.actual===item.expected && !missing.length) status='passed';
    return {id:item.id,requirement:item.requirement,status,expected:item.expected,
      actual:typeof c.actual==='string'?c.actual:null,actions,missing};
  });
}

export async function runCheck(root, check, digest) {
  const temp=mkdtempSync(join(tmpdir(),'aria-case-'));
  const verification=randomUUID();
  const reportPath=join(temp,'result.json');
  const result={id:check.id,argv:check.argv,verification,digest,started:new Date().toISOString(),cases:[]};
  try {
    const child=spawn(resolveExecutable(root,check.argv[0]),check.argv.slice(1),{
      cwd:root,windowsHide:true,detached:process.platform!=='win32',stdio:['ignore','pipe','pipe'],
      env:{...process.env,ARIA_PROJECT_REPORT_PATH:reportPath,ARIA_PROJECT_VERIFICATION_ID:verification,
        ARIA_PROJECT_CANDIDATE_DIGEST:digest}
    });
    Object.assign(result,await collect(child,check.timeoutMs??120000));
    if (result.error) return result;
    const info=lstatSync(reportPath);
    ensure(info.isFile() && info.nlink===1 && info.size<=maxBytes,'Отчёт должен быть файлом до 1 МиБ');
    const data=readFileSync(reportPath,'utf8');
    result.reportHash=hash(data);
    result.cases=measurements(check,JSON.parse(data),verification,digest);
  } catch (e) {
    result.error=e.code==='ENOENT'?'Команда или обязательный JSON-отчёт отсутствует':e.message;
  } finally {
    result.finished=new Date().toISOString();
    rmSync(temp,{recursive:true,force:true});
  }
  return result;
}
