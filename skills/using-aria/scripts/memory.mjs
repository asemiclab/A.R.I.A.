#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { relative } from 'node:path';
import { readJournal, appendEvent } from './memory-store.mjs';
import { changeDecision, conflicts, decisionHistory, decisions } from './decisions.mjs';
import { changeTask, resume, tasks } from './tasks.mjs';

const help = `A.R.I.A. 2.2.0 — память проекта
В корне Git-проекта выполните node <путь>/memory.mjs <команда>
  context [topic]                   Действующие решения и незавершённые задачи
  history <id>                      История решения
  approve | replace | revoke        Решение по JSON из stdin
  check                             Сверить требование из stdin с решениями
  checkpoint | done                 Записать подтверждённый этап по JSON из stdin
  resume <id>                       Сверить файлы и решения по теме задачи
Вывод JSON. Код 0 — успех, 2 — конфликт или устаревший этап, 1 — ошибка.`;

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

async function main(args) {
  const [action, subject] = args;
  if (!args.length || (action === '--help' && args.length === 1)) return console.log(help);
  const writers = ['approve','replace','revoke','checkpoint','done'];
  if (action === 'context' && args.length <= 2 ||
      ['history','resume'].includes(action) && args.length === 2) {
    if (subject !== undefined && !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(subject)) throw new Error('Некорректный ID или тема');
  } else if (![...writers,'check'].includes(action) || args.length !== 1) {
    throw new Error('Неизвестная команда или число аргументов. Используйте --help');
  }

  const root = gitRoot();
  const data = writers.includes(action) || action === 'check' ? await input() : undefined;
  const journal = readJournal(root);
  const events = journal.events;
  let result;
  switch (action) {
    case 'context': {
      const unfinished = tasks(events,subject).map(({id,topic}) => {
        const {status,checkpoint,changed,changedDecisions,latestRevision} = resume(root,events,id);
        return {id,topic,status,latestRevision,changed,changedDecisions,
          revision:checkpoint?.revision ?? null, stage:checkpoint?.stage ?? null,
          next:checkpoint?.next ?? null, confirmation:checkpoint?.confirmation ?? null};
      });
      result = {decisions:decisions(events,subject), tasks:unfinished};
      break;
    }
    case 'history':
      result = decisionHistory(events,subject);
      break;
    case 'resume':
      result = resume(root,events,subject);
      if (result.status === 'stale') process.exitCode = 2;
      break;
    case 'check':
      result = conflicts(events,data);
      if (result.conflicts.length) process.exitCode = 2;
      break;
    default: {
      const event = ['checkpoint','done'].includes(action)
        ? changeTask(root,events,action,data)
        : changeDecision(events,action,data);
      result = appendEvent(root,journal,event);
    }
  }
  console.log(JSON.stringify(result,null,2));
}

try { await main(process.argv.slice(2)); }
catch (error) {
  console.error('A.R.I.A.: ' + error.message);
  process.exitCode = 1;
}
