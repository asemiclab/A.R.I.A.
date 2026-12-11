import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { snapshot, readSource, resolveExecutable } from '../../skills/verification-before-completion/scripts/snapshot.mjs';

const source = 'src/файл 1.js';
const contract = {
  requirements: [{ id: 'r', expected: 'abc', files: [source] }],
  checks: [{ id: 't', argv: [process.execPath, '--test'] }],
  inputs: ['fixtures/input.json'],
  envKeys: ['ARIA_SNAPSHOT_TEST_KEY'],
};

function fixture(t, commit = true) {
  for (const key of ['GIT_DIR', 'GIT_COMMON_DIR', 'GIT_WORK_TREE', 'GIT_INDEX_FILE', 'GIT_OBJECT_DIRECTORY']) {
    const saved = process.env[key];
    if (saved !== undefined) {
      delete process.env[key];
      t.after(() => { process.env[key] = saved; });
    }
  }
  const tmp = mkdtempSync(join(tmpdir(), 'aria-snapshot-'));
  t.after(() => rmSync(tmp, { recursive: true, force: true }));
  const root = join(tmp, 'repo');
  mkdirSync(root);
  const git = (...args) => execFileSync('git', [
    '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid',
    '-c', 'core.hooksPath=disabled', '-c', 'commit.gpgSign=false', '-c', 'core.autocrlf=false', ...args,
  ], { cwd: root, windowsHide: true, encoding: 'utf8' }).trim();
  function write(path, data) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), data);
  }
  git('init', '-q');
  write('.gitignore', 'fixtures/\nnode_modules/\npackage-lock.json\n');
  write(source, 'abc');
  write('old.js', 'old');
  write('fixtures/input.json', '1');
  git('add', '-f', source, '.gitignore', 'old.js');
  if (commit) git('commit', '-qm', 'test fixture');
  return { root, tmp, write, git, take: (options = contract) => snapshot(root, options) };
}

test('a new repository has no HEAD and a nested directory cannot narrow its scope', t => {
  const { root, take, tmp } = fixture(t, false);
  assert.equal(take().head, null);
  const empty = { requirements: [], checks: [] };
  assert.throws(() => snapshot(join(root, 'src'), empty), /root/i);
  assert.throws(() => snapshot(tmp, empty), /git/i);
});

test('a redirected Git index cannot silently change which files are tracked', t => {
  const { root, take } = fixture(t);
  process.env.GIT_INDEX_FILE = join(root, '.git', 'different-index');
  try {
    assert.throws(() => take(), /GIT_INDEX_FILE/);
  } finally {
    delete process.env.GIT_INDEX_FILE;
  }
});

test('snapshot binds HEAD, staged state, dirty files, deletions and new tests', t => {
  const { root, git, write, take } = fixture(t);
  const original = take();
  assert.equal(original.head, git('rev-parse', 'HEAD'));
  assert.equal(original.files[source], 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.match(original.digest, /^[0-9a-f]{64}$/);
  write('.aria/reports/latest.json', 'output');
  write('.pytest_cache/run', 'output');
  assert.deepEqual(take(), JSON.parse(JSON.stringify(original)));
  let current = original;
  for (const change of [
    () => git('commit', '--allow-empty', '-qm', 'new head'),
    () => write(source, 'xyz'),
    () => git('add', source),
    () => rmSync(join(root, 'old.js')),
    () => write('tests/new.test.js', 'abc'),
    () => write('tests/new.test.js', 'xyz'),
  ]) {
    change();
    const next = take();
    assert.notEqual(current.digest, next.digest, String(change));
    current = next;
  }
  assert.equal(current.files['old.js'], undefined);
  assert.equal(current.files['tests/new.test.js'], current.files[source]);
});

test('ignored inputs, lockfiles and installed metadata invalidate a snapshot', t => {
  const { take, write } = fixture(t);
  const withTest = { ...contract, checks: [{ ...contract.checks[0], files: ['fixtures/test.js'] }] };
  assert.throws(() => take(withTest), /missing|ENOENT/i);
  write('fixtures/test.js', 'test');
  assert.ok(take(withTest).files['fixtures/test.js']);
  for (const path of ['fixtures/input.json', 'package-lock.json', 'node_modules/@org/lib/package.json']) {
    write(path, '1');
    const before = take();
    write(path, '2');
    assert.notEqual(before.digest, take().digest, path);
  }
});

test('executable resolution is shared with the runner and detects replaced tools', t => {
  const { root, tmp, take } = fixture(t);
  assert.ok(resolveExecutable(root, 'node'));
  const tool = join(tmp, 'tool.exe');
  const options = { ...contract, checks: [{ id: 'tool', argv: [tool] }] };
  assert.throws(() => take(options), /executable/i);
  writeFileSync(tool, 'v1', { mode: 0o755 });
  const before = take(options);
  writeFileSync(tool, 'v2');
  assert.notEqual(before.digest, take(options).digest);
});

test('contract and selected environment are bound without exposing secrets', t => {
  const { take } = fixture(t);
  const key = contract.envKeys[0];
  const saved = process.env[key];
  t.after(() => { if (saved === undefined) delete process.env[key]; else process.env[key] = saved; });
  delete process.env[key];
  const before = take();
  assert.notEqual(take({ ...contract, extra: true }).digest, before.digest);
  process.env[key] = 'test-secret-7436';
  const after = take();
  assert.notEqual(after.digest, before.digest);
  assert.notDeepEqual(after.environment, before.environment);
  assert.equal(JSON.stringify(after).includes(process.env[key]), false);
});

test('reviewer reads verified UTF-8 bytes only and rejects swapped or missing files', t => {
  const { root, write, take } = fixture(t);
  const before = take();
  assert.equal(readSource(root, source, before), 'abc');
  write(source, 'changed');
  assert.throws(() => readSource(root, source, before), /changed|stale|mismatch/i);
  write(source, Buffer.of(255));
  assert.throws(() => readSource(root, source, take()), /utf-8/i);
  rmSync(join(root, source));
  assert.throws(() => take(), /missing|ENOENT/i);
});

test('declared paths cannot escape, alias private state, or follow a directory link', t => {
  const { root, tmp, take } = fixture(t);
  const external = join(tmp, 'outside');
  mkdirSync(external);
  writeFileSync(join(external, 'file'), 'private');
  for (const path of ['../outside/file', join(external, 'file'), '.git/HEAD', '.aria/state', 'src\\file', 'file:stream']) {
    assert.throws(() => take({ ...contract, inputs: [path] }), /unsafe|invalid|reserved/i, path);
  }
  symlinkSync(external, join(root, 'fixtures', 'link'), 'junction');
  assert.throws(() => take({ ...contract, inputs: ['fixtures/link/file'] }), /link|unsafe/i);
});

test('oversize files fail closed instead of silently vanishing from the digest', t => {
  const { root, take } = fixture(t);
  truncateSync(join(root, source), 129 * 1024 * 1024);
  assert.throws(() => take(), /limit|large/i);
});
