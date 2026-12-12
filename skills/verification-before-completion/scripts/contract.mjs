import { createHash } from 'node:crypto';
import { isAbsolute } from 'node:path';

export function hash(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}

export function ensure(condition, message) {
  if (!condition) throw new Error(message);
}

export function id(value) {
  ensure(typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(value)
    && !/^(con|prn|aux|nul|com\d|lpt\d)$/i.test(value), 'Недопустимый ID: ' + value);
  return value;
}

export function text(value, field) {
  ensure(typeof value === 'string' && value.trim() && value.length <= 16000 && !value.includes('\0'),
    'Требуется непустая строка: ' + field);
  return value;
}

export function fields(item, allowed, label) {
  ensure(item && typeof item === 'object' && !Array.isArray(item), 'Некорректный объект: ' + label);
  for (const key of Object.keys(item)) ensure(allowed.includes(key), 'Неизвестное поле ' + label + '.' + key);
}

export function filePath(value) {
  text(value,'path');
  ensure(!isAbsolute(value) && !/[\\:\r\n]/.test(value)
    && !value.split('/').some(s=>!s || s === '..' || s === '.' || /[ .]$/.test(s) || /^\.git$/i.test(s)),
    'Нужен относительный путь в проекте: ' + value);
  return value;
}

function list(items, label, check, allowEmpty=false) {
  ensure(Array.isArray(items) && (allowEmpty || items.length > 0), 'Нужен список: ' + label);
  const keys = new Set(items.map(item=>check(item)));
  ensure(keys.size===items.length, 'Повтор в списке: ' + label);
  return keys;
}

function files(items) {
  list(items,'files',path=>{
    filePath(path);
    ensure(!/^\.aria\//i.test(path) && !/(^|\/)\.env(?:\.|$)/i.test(path), 'Закрытый путь ' + path);
    return path;
  });
}

export function validate(plan) {
  fields(plan,['task','requirements','checks','inputs','envKeys'],'plan');
  id(plan.task);
  if (plan.inputs !== undefined) files(plan.inputs);
  if (plan.envKeys !== undefined) list(plan.envKeys,'envKeys',s=>{
    ensure(typeof s==='string' && /^[A-Za-z_][A-Za-z_0-9]*$/.test(s),'Некорректное имя переменной');
    return s;
  });
  const automatic = new Set();
  list(plan.requirements,'requirements',req=>{
    fields(req,['id','expected','files','manual'],'requirement');
    text(req.expected,'expected');
    files(req.files);
    if (req.manual !== undefined) text(req.manual,'manual');
    else automatic.add(req.id);
    return id(req.id);
  });
  const seen = new Set();
  const cases = new Set();
  list(plan.checks,'checks',check=>{
    fields(check,['id','argv','timeoutMs','files','cases'],'check');
    ensure(Array.isArray(check.argv) && check.argv.length, 'Пустая команда');
    for (const arg of check.argv) ensure(typeof arg==='string' && !arg.includes('\0'),'Некорректный аргумент');
    text(check.argv[0],'argv[0]');
    if (check.timeoutMs !== undefined) ensure(Number.isSafeInteger(check.timeoutMs)
      && check.timeoutMs >= 100 && check.timeoutMs <= 3600000, 'Недопустимый timeoutMs');
    files(check.files);
    list(check.cases,'cases',c=>{
      fields(c,['id','requirement','expected','actions'],'case');
      ensure(automatic.has(c.requirement),'Неизвестное или ручное требование: ' + c.requirement);
      ensure(typeof c.expected === 'string','Ожидаемое значение case должно быть строкой');
      list(c.actions,'actions',s=>text(s,'action'));
      ensure(!cases.has(c.id),'Повтор case ' + c.id);
      cases.add(c.id);
      seen.add(c.requirement);
      return id(c.id);
    });
    return id(check.id);
  },true);
  for (const req of automatic) ensure(seen.has(req),'Нет проверки для ' + req);
  return plan;
}

export function validateReview(report, packet) {
  const {digest, requirements, sources, previousFindings} = packet;
  fields(report,['digest','assessments','findings','resolutions'],'review');
  ensure(report && report.digest===digest,'Ревью относится к другому снимку');
  const required = new Set(requirements.map(r=>r.id));
  const assessed = list(report.assessments,'assessments',a=>{
    fields(a,['id','implementation','adequate','reason'],'assessment');
    ensure(required.has(a.id) && typeof a.implementation==='boolean' && typeof a.adequate==='boolean',
      'Некорректная оценка требования');
    text(a.reason,'reason');
    return a.id;
  });
  ensure(assessed.size===required.size,'Пропущены требования при ревью');
  const previous = new Set(previousFindings.map(f=>f.id));
  const resolved = list(report.resolutions,'resolutions',r=>{
    fields(r,['id','resolved','reason'],'resolution');
    ensure(previous.has(r.id) && typeof r.resolved==='boolean','Неизвестное замечание');
    text(r.reason,'reason');
    return r.id;
  },true);
  ensure(resolved.size===previous.size,'Отсутствует решение по прежнему замечанию');
  list(report.findings,'findings',f=>{
    fields(f,['id','requirement','path','line','problem'],'finding');
    ensure(!previous.has(f.id) && required.has(f.requirement) && Object.hasOwn(sources,f.path)
      && Number.isSafeInteger(f.line) && f.line>0 && f.line<=sources[f.path].split('\n').length,
      'Замечание не связано с проверяемым файлом, строкой или требованием');
    text(f.problem,'problem');
    return id(f.id);
  },true);
  const outstanding = previousFindings.filter(f=>!report.resolutions.find(r=>r.id===f.id).resolved)
    .concat(report.findings);
  for (const a of report.assessments) {
    ensure((a.implementation && a.adequate) || outstanding.some(f=>f.requirement===a.id),
      'Отрицательная оценка требует конкретного замечания: ' + a.id);
  }
  return outstanding;
}
