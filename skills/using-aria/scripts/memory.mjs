#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { relative } from 'node:path';
import { readJournal, appendEvent } from './memory-store.mjs';
import { changeDecision, conflicts, decisions } from './decisions.mjs';
import { audit, identify, publicEvent } from './actor.mjs';
import { coordinate, resumeContext, resumeWork, checkCompletion } from './coordination.mjs';
import { changeTask } from './tasks.mjs';

const help = `A.R.I.A. 3.3.0 — память проекта
В корне Git-проекта выполните node <путь>/memory.mjs <команда>
  context [topic]                   Действующие решения и незавершённые задачи
  context --summary                 Краткие данные для обработчика Codex
  history <id>                      История задачи или решения
  approve | replace | revoke        Решение по JSON из stdin
  check                             Сверить требование из stdin с решениями
  checkpoint | done                 Записать этап или принять его с отдельным approval
  whoami                            Источник данных об исполнителе
  audit [id] [--agent ID] [--thread ID] [--session ID] [--today]
  start | verify | cancel           Занять область, проверить или отменить работу (JSON)
  release                           Снять заброшенную заявку по решению человека (JSON)
  scope <id>                        Сравнить изменения с исходным снимком
  reuse                             Проверить входы и вернуть актуальный результат (JSON)
  resume <id>                       Сверить файлы и решения по теме задачи
Вывод JSON. Код 0 — успех, 2 — конфликт, устаревший этап, выход за область или отказ в повторном использовании, 1 — ошибка.`;

function gitRoot() {
  const env = {...process.env};
  for (const key of Object.keys(env)) if (/^GIT_/i.test(key)) delete env[key];
  const root = execFileSync('git',['rev-parse','--show-toplevel'],{
    encoding:'utf8', env, windowsHide:true, stdio:['ignore','pipe','pipe']
  }).trimEnd();
  if (relative(realpathSync(root),realpathSync('.')) !== '') throw new Error('Выполните команду в корне Git-проекта');
  return realpathSync(root);
}

async function input() {
  if (process.stdin.isTTY) throw new Error('Требуется объект JSON через stdin');
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size > 1024 * 1024) throw new Error('JSON превышает 1 МиБ');
    chunks.push(chunk);
  }
  const value = JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks)));
  if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error('Требуется объект JSON');
  return value;
}

function summary(decisions,tasks) {
  const out={decisions:[],tasks:[],decisionCount:decisions.length,taskCount:tasks.length,omitted:false};
  let bytes=0;
  for(const [kind,rows] of [['tasks',tasks],['decisions',decisions]]) {
    for(const {id,revision,latestRevision,status} of rows) {
      const item=kind==='tasks'?{id,latestRevision,status}:{id,revision};
      bytes+=Buffer.byteLength(JSON.stringify(item))+1;
      if(bytes>64000) return {...out,omitted:true};
      out[kind].push(item);
    }
  }
  return out;
}

async function main(args) {
  const [action,subject]=args;
  if (!args.length || (action==='--help' && args.length===1)) return console.log(help);
  const writers=['approve','replace','revoke','checkpoint','done','start','verify','cancel','release'];
  const json=writers.includes(action)||['check','reuse'].includes(action);
  if (action==='whoami' && args.length===1) return console.log(JSON.stringify(identify(),null,2));
  const compact=action==='context' && subject==='--summary' && args.length===2;
  if (!compact && (action==='context' && args.length<=2 || ['history','resume','scope'].includes(action) && args.length===2)) {
    if(subject!==undefined && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(subject)) throw new Error('Некорректный ID или тема');
  } else if (!compact && action!=='audit' && (!json || args.length!==1)) {
    throw new Error('Неизвестная команда или число аргументов. Используйте --help');
  }
  const root=gitRoot();
  const data=json ? await input() : undefined;
  const journal=readJournal(root);
  const {events,records}=journal;
  let result;
  switch(action) {
    case 'context': {
      const filter=compact?undefined:subject;
      const active=decisions(events,filter);
      const results=resumeContext(root,events,filter);
      if(compact) { result=summary(active,results); break; }
      const unfinished=results.map(row=>{
        const {id,topic,status,checkpoint,changed,changedDecisions,latestRevision,acceptance,scope,owner,reason}=row;
        return {id,topic,status,latestRevision,changed,changedDecisions,acceptance,scope,owner,reason,
          revision:checkpoint?.revision??null,stage:checkpoint?.stage??null,next:checkpoint?.next??null,
          confirmation:checkpoint?.confirmation??null};
      });
      result = {decisions:active,tasks:unfinished};
      break;
    }
    case 'audit':
      result=audit(records,args.slice(1)); break;
    case 'history':
      result=audit(records,[subject]).map(row=>row.event); break;
    case 'scope':
      result=coordinate(root,events,action,subject);
      if(!result.ok) process.exitCode=2;
      break;
    case 'reuse':
      result=coordinate(root,events,action,data);
      if(!result.reusable) process.exitCode=2;
      break;
    case 'resume':
      result=resumeWork(root,events,subject);
      if(result.status==='stale') process.exitCode=2;
      break;
    case 'check':
      result=conflicts(events,data);
      if(result.conflicts.length) process.exitCode=2;
      break;
    default: {
      if(action==='done') checkCompletion(root,events,data.id);
      let event;
      if(['start','verify','cancel','release'].includes(action)) event=coordinate(root,events,action,data);
      else if(['checkpoint','done'].includes(action)) event=changeTask(root,events,action,data);
      else event=changeDecision(events,action,data);
      appendEvent(root,journal,event,action);
      result=publicEvent(event);
    }
  }
  if(action==='resume' && result.checkpoint) result.checkpoint=publicEvent(result.checkpoint);
  console.log(JSON.stringify(result,null,2));
}

try { await main(process.argv.slice(2)); }
catch (error) {
  console.error('A.R.I.A.: ' + error.message);
  process.exitCode = 1;
}
