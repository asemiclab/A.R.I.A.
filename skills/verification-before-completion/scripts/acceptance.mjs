#!/usr/bin/env node
import { execute } from './workflow.mjs';

const help=`A.R.I.A. 3.3.0 • Проверяемая приёмка
Из корня Git-проекта выполните node <путь>/acceptance.mjs <команда> [--json]
  plan <путь-к-договорённостям.json>
  check <задача>
  review <задача> codex|claude
  observe <задача> <критерий> pass|fail "<наблюдение>" <digest>
  status <задача>
  history <задача>
Коды выхода: 0 — готово или выполнен запрос plan/history, 2 — требуется действие, 1 — ошибка.`;

const labels={
  ready:'Готово к приёмке',passed:'Проверка пройдена',failed:'Ошибка',manual:'Ожидает ручной проверки',
  unchecked:'Не проверено',stale:'Результаты устарели',needs_review:'Требуется независимое ревью',
  changes_requested:'Есть открытые замечания',blocked:'Есть ошибки или пропуски'
};

function print(result) {
  if (Array.isArray(result)) {
    for (const e of result) console.log(e.at,e.type,e.file,e.digest??'',e.findings.join(', '));
    return;
  }
  console.log(`${result.task} • ${labels[result.status]}`);
  console.log('Условия:',result.plan);
  if (result.digest) console.log('Снимок:',result.digest,'Git:',result.head??'без коммита');
  if (result.stale) console.log(result.stale);
  if (result.reviewer) console.log('Ревью:',result.reviewer);
  for (const row of result.rows) {
    console.log(`\n${row.id} • ${labels[row.status]} • ${row.expected}`);
    console.log('  Реализация:',row.files.join(', '));
    for (const c of row.checks) {
      console.log(' ',c.check+'/'+c.case,c.status,'ожидалось',JSON.stringify(c.expected),
        'получено',JSON.stringify(c.actual)??'—','exit',c.code??'—',c.error??'');
      if (c.missing?.length) console.log('  Пропущено:',c.missing.join(', '));
    }
    if (row.manual) console.log('  Вручную:',row.manual,row.observation??'');
    if (row.assessment) console.log('  Ревью:',row.assessment.reason);
  }
  for (const f of result.findings) console.log(`${f.id} [${f.requirement}] ${f.path}:${f.line} — ${f.problem}`);
  for(const log of result.logs??[]) console.log('Лог:',log.check,log.id,log.bytes,'байт, SHA-256',log.sha256);
  if (result.evidence) console.log(`\nМатериалы: .aria/acceptance/${result.task}/${result.evidence}`);
}

const args=process.argv.slice(2);
const json=args.at(-1)==='--json';
if (json) args.pop();
if (args.length===0 || args[0]==='--help') console.log(help);
else {
  try {
    const result=await execute(process.cwd(),args);
    if (json) console.log(JSON.stringify(result));
    else print(result);
    if (!result.ready && !['plan','history'].includes(args[0])) process.exitCode=2;
  } catch (e) {
    console.error('A.R.I.A.: '+e.message);
    process.exitCode=1;
  }
}
