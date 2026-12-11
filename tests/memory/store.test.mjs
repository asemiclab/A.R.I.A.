import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { readJournal, appendEvent } from '../../skills/using-aria/scripts/memory-store.mjs';

function fixture(t) {
  const root=mkdtempSync(join(tmpdir(),'aria-store-'));
  t.after(()=>rmSync(root,{recursive:true,force:true}));
  return root;
}
test('reading an empty journal creates no files; losing a write race never overwrites the winner', t=>{
  const root=fixture(t);
  const original=readJournal(root);
  assert.deepEqual(original.events,[]);
  assert.equal(existsSync(join(root,'docs')),false);
  const event={kind:'decision',id:'first'};
  appendEvent(root,original,event);
  assert.throws(()=>appendEvent(root,original,{kind:'decision',id:'second'}),/concurrent|changed/i);
  assert.deepEqual(readJournal(root).events,[event]);
});
test('corrupt history or a foreign file cannot be silently ignored', t=>{
  const root=fixture(t);
  appendEvent(root,readJournal(root),{kind:'task',stage:'one'});
  const dir=join(root,'docs','aria','memory');
  const path=join(dir,'00000001.json');
  const data=readFileSync(path,'utf8');
  writeFileSync(path,data.replace('"one"','"two"'));
  assert.throws(()=>readJournal(root),/integrity/i);
  writeFileSync(path,data);
  writeFileSync(join(dir,'conflict.json'),'{}');
  assert.throws(()=>readJournal(root),/unexpected/i);
});
test('a directory in place of a revision is rejected',t=>{
  const root=fixture(t);
  mkdirSync(join(root,'docs','aria','memory','00000001.json'),{recursive:true});
  assert.throws(()=>readJournal(root),/regular/i);
});
