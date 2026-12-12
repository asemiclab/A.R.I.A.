import { createHash, randomUUID } from 'node:crypto';
import { closeSync, fsyncSync, lstatSync, mkdirSync, openSync, readFileSync,
  readdirSync, renameSync, unlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { identify } from './actor.mjs';

const maxEntryBytes = 1024 * 1024;
const maxJournalBytes = 32 * maxEntryBytes;
const maxEntries = 10000;
const filename = sequence => String(sequence).padStart(8, '0') + '.json';
const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');

// The path is fixed within the trusted Git checkout. Reject redirected parent directories.
function directory(root, create) {
  let dir = root;
  for (const component of ['docs', 'aria', 'memory']) {
    dir = join(dir, component);
    if (create) {
      try { mkdirSync(dir); } catch (error) { if (error.code !== 'EEXIST') throw error; }
    }
    const stat = lstatSync(dir, {throwIfNoEntry:false});
    if (!stat) return null;
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new Error('Expected project directory at ' + dir);
  }
  return dir;
}

export function readJournal(root) {
  const dir = directory(root,false);
  const state = {events:[], records:[], tip:null, bytes:0};
  if (!dir) return state;
  const names = readdirSync(dir).filter(name => name !== '.write.lock' && !/^\.[a-f0-9-]{36}\.tmp$/.test(name)).sort();
  if (names.length > maxEntries) throw new Error('Project memory entry limit exceeded');
  for (const name of names) {
    const sequence = state.events.length + 1;
    if (name !== filename(sequence)) throw new Error('Unexpected or missing memory revision: ' + name);
    const path = join(dir,name);
    const stat = lstatSync(path);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error('Expected regular memory file: ' + name);
    state.bytes += stat.size;
    if (stat.size > maxEntryBytes || state.bytes > maxJournalBytes) throw new Error('Project memory size limit exceeded');
    const {record, sha256} = JSON.parse(readFileSync(path,'utf8'));
    if (![1,2].includes(record?.schema) || record.sequence !== sequence || record.previous !== state.tip ||
        (record.schema===2 && (!record.actor || !Number.isInteger(record.actor.pid))) ||
        !record.event || !['decision','task'].includes(record.event.kind) || digest(record) !== sha256) {
      throw new Error('Memory integrity check failed: ' + name);
    }
    state.tip = sha256;
    state.records.push(record.schema===1 ? {...record,actor:null,operation:null} : record);
    state.events.push(record.event);
  }
  return state;
}

export function appendEvent(root, state, event, operation=event.action??event.kind) {
  const sequence = state.events.length + 1;
  const record = {schema:2, sequence, previous:state.tip, at:new Date().toISOString(), actor:identify(), operation, event};
  const data = JSON.stringify({record, sha256:digest(record)},null,2) + '\n';
  const size = Buffer.byteLength(data);
  if (size > maxEntryBytes || state.bytes + size > maxJournalBytes || sequence > maxEntries) {
    throw new Error('Project memory capacity exceeded');
  }
  const dir = directory(root,true);
  const temp = join(dir,'.' + randomUUID() + '.tmp');
  const lock = join(dir,'.write.lock');
  try { writeFileSync(lock,String(process.pid),{flag:'wx',mode:0o600}); }
  catch (error) {
    if (error.code === 'EEXIST') throw new Error('Concurrent memory write. Check the owner of ' + lock);
    throw error;
  }
  try {
    const current = readJournal(root);
    if (current.tip !== state.tip || current.events.length !== state.events.length) {
      throw new Error('Concurrent memory change. Read current revisions and retry.');
    }
    const fd = openSync(temp,'wx',0o600);
    try { writeFileSync(fd,data); fsyncSync(fd); } finally { closeSync(fd); }
    renameSync(temp,join(dir,filename(sequence)));
  } finally {
    try { if (lstatSync(temp,{throwIfNoEntry:false})) unlinkSync(temp); }
    finally { unlinkSync(lock); }
  }
  return event;
}
