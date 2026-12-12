import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { changeTask, resume, tasks } from '../../skills/using-aria/scripts/tasks.mjs';
import { changeDecision } from '../../skills/using-aria/scripts/decisions.mjs';

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'aria-task-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'first.txt'), 'abc');
  writeFileSync(join(root, 'second.txt'), 'xyz');
  return root;
}

function checkpoint(root, events, overrides = {}) {
  return changeTask(root, events, 'checkpoint', {
    id: 'T1', expectedRevision: 0, topic: 'storage', stage: 'schema verified',
    next: 'implement reader', confirmation: 'user message 12', files: ['first.txt'], ...overrides,
  });
}

test('checkpoint records each file digest and can resume from serialized history', t => {
  const root = project(t);
  const events = [];
  const first = checkpoint(root, events, { files: ['first.txt', 'second.txt'] });
  assert.equal(events.length, 0);
  const restored = JSON.parse(JSON.stringify([first]));
  const result = resume(root, restored, 'T1');
  assert.equal(result.status, 'ready');
  assert.deepEqual(result.changed, []);
  assert.equal(result.checkpoint.revision, 1);
  assert.equal(result.checkpoint.confirmation, 'user message 12');
  assert.deepEqual(result.checkpoint.files, [
    { path: 'first.txt', sha256: 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad' },
    { path: 'second.txt', sha256: '3608bca1e44ea6c4d268eb6db02260269892c0b42b86bbf1e77a6fa16c3c9282' },
  ]);
});

test('stale newest checkpoint falls back, missing files block completion, restored bytes resume', t => {
  const root = project(t);
  const events = [checkpoint(root, [])];
  events.push(checkpoint(root, events, {
    expectedRevision: 1, stage: 'reader verified', next: 'ship', files: ['second.txt'],
  }));
  const done = () => changeTask(root, events, 'done', {
    id: 'T1', expectedRevision: 2, confirmation: 'owner accepted', approval:{by:'user',reference:'review 2',decision:'accept'},
  });
  unlinkSync(join(root, 'second.txt'));
  const fallback = resume(root, events, 'T1');
  assert.equal(fallback.status, 'stale');
  assert.equal(fallback.latestRevision, 2);
  assert.deepEqual(fallback.changed, ['second.txt']);
  assert.equal(fallback.checkpoint.next, 'implement reader');
  assert.throws(done, /second\.txt/);
  writeFileSync(join(root, 'first.txt'), 'ABC');
  assert.equal(resume(root, events, 'T1').checkpoint, null);
  writeFileSync(join(root, 'second.txt'), 'xyz');
  assert.equal(resume(root, events, 'T1').checkpoint.revision, 2);
  events.push(done());
  assert.equal(resume(root, events, 'T1').status, 'done');
  writeFileSync(join(root, 'second.txt'), 'XYZ');
  const closed = resume(root, events, 'T1');
  assert.equal(closed.status, 'done');
  assert.equal(closed.checkpoint, null);
  assert.deepEqual(closed.changed, ['second.txt']);
});

test('decision changes invalidate only checkpoints for the same topic, including older fallback stages', t => {
  const root = project(t);
  const events = [checkpoint(root, [])];
  const rule = {id:'D1', topic:'storage', key:'engine', value:'SQLite', reason:'Offline', approval:'Owner 1'};
  events.push(changeDecision(events, 'approve', {...rule, id:'D2', topic:'other'}));
  assert.equal(resume(root, events, 'T1').status, 'ready');
  events.push(changeDecision(events, 'approve', rule));
  assert.equal(resume(root, events, 'T1').status, 'stale');
  events.push(checkpoint(root, events, {expectedRevision:1}));
  events.push(changeDecision(events, 'replace', {
    id:'D1', expectedRevision:1, value:'Postgres', reason:'Shared', approval:'Owner 2',
  }));
  const state = resume(root, events, 'T1');
  assert.equal(state.status, 'stale');
  assert.equal(state.checkpoint, null);
  assert.deepEqual(state.changedDecisions, [{id:'D1',revision:2,state:'active'}]);
  assert.throws(() => changeTask(root, events, 'done', {
    id:'T1', expectedRevision:2, confirmation:'owner',
  }), /D1/);
  events.push(checkpoint(root, events, {expectedRevision:2, files:['second.txt']}));
  assert.equal(resume(root, events, 'T1').status, 'ready');
  unlinkSync(join(root, 'second.txt'));
  const fallback = resume(root, events, 'T1');
  assert.deepEqual(fallback.changed, ['second.txt']);
  assert.equal(fallback.checkpoint, null);
  assert.deepEqual(fallback.changedDecisions, [{id:'D1',revision:2,state:'active'}]);
});

test('unfinished task selection replays only the requested topic and omits completed tasks', t => {
  const root = project(t);
  const events = [{ kind: 'decision', id: 'T1', revision: 99 }];
  events.push(checkpoint(root, events));
  events.push(checkpoint(root, events, { expectedRevision: 1, next: 'publish' }));
  events.push(checkpoint(root, events, { id: 'T2', topic: 'UI' }));
  const fromDisk = () => JSON.parse(JSON.stringify(events));
  assert.deepEqual(tasks(fromDisk(), 'storage').map(item => item.next), ['publish']);
  assert.deepEqual(tasks(fromDisk()).map(item => item.id).sort(), ['T1', 'T2']);
  events.push(changeTask(root, events, 'done', { id: 'T1', expectedRevision: 2, confirmation: 'signoff 7', approval:{by:'user',reference:'signoff 7',decision:'accept'} }));
  assert.deepEqual(tasks(fromDisk(), 'storage'), []);
  assert.deepEqual(tasks(fromDisk()).map(item => item.id), ['T2']);
  assert.throws(() => checkpoint(root, events, { expectedRevision: 3 }));
});

test('writers must confirm the currently observed revision for every transition', t => {
  const root = project(t);
  const initial = checkpoint(root, []);
  const events = [initial];
  assert.throws(() => checkpoint(root, events, { expectedRevision: 0 }));
  assert.throws(() => checkpoint(root, events, { expectedRevision: '1' }));
  assert.throws(() => checkpoint(root, events, { expectedRevision: 1, topic: 'Storage' }));
  assert.throws(() => changeTask(root, events, 'done', { id: 'T1', expectedRevision: 0, confirmation: 'owner' }));
  assert.throws(() => changeTask(root, events, 'done', { id: 'T1', expectedRevision: 1, confirmation: ' ' }));
  assert.throws(() => changeTask(root, [], 'done', { id: 'T1', expectedRevision: 0, confirmation: 'owner' }));
  assert.throws(() => resume(root, events, 'UNKNOWN'));
  assert.deepEqual(events, [initial]);
});

test('unsafe references, directories, repeated files, and unconfirmed inputs are rejected', t => {
  const root = project(t);
  for (const dir of ['.git', '.aria', 'docs/aria/memory', 'plain']) {
    mkdirSync(join(root, dir), { recursive: true });
    writeFileSync(join(root, dir, 'file'), 'state');
  }
  for (const path of ['.git/file', '.aria/file', 'docs/aria/memory/file', 'plain', '../outside',
    'C:/outside', '/outside', 'plain/../first.txt', 'first.txt:stream', 'missing']) {
    assert.throws(() => checkpoint(root, [], { files: [path] }), path);
  }
  for (const input of [{ id: '../T' }, { id: 'NUL' }, { confirmation: ' ' }, { stage: '' },
    { next: '' }, { topic: '' }, { topic: 'cannot select this topic' },
    { files: [] }, { files: ['first.txt', 'first.txt'] }]) {
    assert.throws(() => checkpoint(root, [], input), JSON.stringify(input));
  }
});

test('a standard project spec and plan can confirm a checkpoint independently of the memory journal', t => {
  const root = project(t);
  const paths = ['docs/aria/specs/design.md', 'docs/aria/plans/implementation.md'];
  for (const path of paths) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), 'approved');
  }
  const events = [checkpoint(root, [], { files: paths })];
  assert.equal(resume(root, events, 'T1').status, 'ready');
  writeFileSync(join(root, paths[1]), 'edited');
  assert.deepEqual(resume(root, events, 'T1').changed, [paths[1]]);
});

test('replacing a directory with a junction or symlink invalidates identical bytes', t => {
  const root = project(t);
  const outside = project(t);
  const folder = join(root, 'src');
  mkdirSync(folder);
  writeFileSync(join(folder, 'first.txt'), 'abc');
  const events = [checkpoint(root, [], { files: ['src/first.txt'] })];
  rmSync(folder, { recursive: true });
  symlinkSync(outside, folder, process.platform === 'win32' ? 'junction' : 'dir');
  assert.deepEqual(resume(root, events, 'T1').changed, ['src/first.txt']);
  assert.equal(resume(root, events, 'T1').checkpoint, null);
  assert.throws(() => checkpoint(root, events, { expectedRevision: 1, files: ['src/first.txt'] }));
});
