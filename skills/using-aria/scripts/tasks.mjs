import { createHash } from 'node:crypto';
import {
  closeSync, constants, fstatSync, lstatSync, openSync, readSync, realpathSync,
} from 'node:fs';
import { join, relative, sep } from 'node:path';
import { ensure, fields, filePath, id as validateId, text } from '../../verification-before-completion/scripts/contract.mjs';

const checkpointFields = ['id', 'expectedRevision', 'topic', 'stage', 'next', 'files', 'confirmation'];
const doneFields = ['id', 'expectedRevision', 'confirmation', 'approval'];

export function evidencePath(path) {
  filePath(path);
  const parts = path.split('/');
  ensure(!/^docs\/aria\/memory(?:\/|$)/i.test(path) && !parts.some(part =>
    /^\.aria$/i.test(part) || /[\x00-\x1f<>|?*"]/.test(part) ||
    /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(part)),
  'Unsafe task evidence path: ' + path);
  return parts;
}

function inspect(root, path) {
  let name = root;
  for (const part of evidencePath(path)) {
    name = join(name, part);
    ensure(!lstatSync(name).isSymbolicLink(), 'Linked evidence path: ' + path);
  }
  // Resolve short Windows aliases, which may hide a private directory name.
  const actual = relative(root, realpathSync.native(name)).split(sep).join('/');
  evidencePath(actual);
  return name;
}

function digest(root, path) {
  const name = inspect(root, path);
  const fd = openSync(name, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
  try {
    const before = fstatSync(fd, { bigint: true });
    ensure(before.isFile(), 'Expected a regular evidence file: ' + path);
    const hash = createHash('sha256');
    const buffer = Buffer.allocUnsafe(64 * 1024);
    let length = 0n;
    for (;;) {
      const count = readSync(fd, buffer, 0, buffer.length, null);
      if (!count) break;
      length += BigInt(count);
      ensure(length <= before.size, 'Evidence changed during read: ' + path);
      hash.update(buffer.subarray(0, count));
    }
    const after = lstatSync(inspect(root, path), { bigint: true });
    ensure(length === before.size && before.dev === after.dev && before.ino === after.ino &&
      before.size === after.size && before.mtimeNs === after.mtimeNs && before.ctimeNs === after.ctimeNs,
    'Evidence changed during read: ' + path);
    return hash.digest('hex');
  } finally {
    closeSync(fd);
  }
}

export function capture(root, paths) {
  ensure(Array.isArray(paths) && paths.length > 0, 'Expected nonempty evidence files');
  const seen = new Set();
  return paths.map(path => {
    const sha256 = digest(root, path);
    const actual = realpathSync.native(join(root, path));
    const key = process.platform === 'win32' ? actual.toLowerCase() : actual;
    ensure(!seen.has(key), 'Duplicate evidence path: ' + path);
    seen.add(key);
    return { path, sha256 };
  });
}

export function tasks(events, topic) {
  const latest = new Map();
  for (const event of events) {
    if (event.kind === 'task') latest.set(event.id, event);
  }
  return [...latest.values()].filter(event => ['checkpoint','start'].includes(event.action) &&
    (topic === undefined || topic === event.topic));
}

export function resume(root, events, id) {
  validateId(id);
  const latest = events.findLast(event => event.kind === 'task' && event.id === id);
  ensure(latest, 'Unknown task: ' + id);
  if (latest.action==='start'||latest.action==='cancel') {
    return {status:latest.action==='start'?'active':'cancelled',checkpoint:null,
      latestRevision:latest.revision,changed:[],changedDecisions:[],scope:latest.scope,owner:latest.owner};
  }
  const project = realpathSync.native(root);
  const hashes = new Map();
  const revisions = new Map();
  let changed;
  let checkpoint = null;
  // Journal order binds each checkpoint to the decisions in force when confirmed.
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i];
    if (event.kind === 'decision' && event.topic === latest.topic && !revisions.has(event.id)) {
      const { id, revision, state } = event;
      revisions.set(id, { id, revision, state });
    }
    if (event.kind !== 'task' || event.id !== id || event.action !== 'checkpoint') continue;
    // Still report file mismatches on the latest stage even if its decisions changed.
    if (revisions.size && changed) break;
    const mismatches = [];
    for (const file of event.files) {
      if (!hashes.has(file.path)) {
        try {
          hashes.set(file.path, digest(project, file.path));
        } catch {
          // Deleted, unreadable and redirected evidence all require re-confirmation.
          hashes.set(file.path, null);
        }
      }
      if (hashes.get(file.path) !== file.sha256) mismatches.push(file.path);
    }
    changed ??= mismatches;
    if (revisions.size) break;
    if (!mismatches.length) {
      checkpoint = event;
      break;
    }
    // Older decisions predate this task and cannot invalidate any of its stages.
    if (event.revision === 1) break;
  }
  const status = latest.action === 'done' ? 'done' : checkpoint === latest ? 'ready' : 'stale';
  const acceptance = latest.action==='done' ? (latest.approval?'accepted':'legacy') : 'pending';
  return { status, checkpoint, changed, changedDecisions: [...revisions.values()], latestRevision: latest.revision, acceptance };
}

// The caller commits the returned event against the same journal snapshot.
export function changeTask(root, events, action, input) {
  ensure(action === 'checkpoint' || action === 'done', 'Unknown task action: ' + action);
  fields(input, action === 'checkpoint' ? checkpointFields : doneFields, 'task');
  const id = validateId(input.id);
  const confirmation = text(input.confirmation, 'confirmation');
  const current = events.findLast(event => event.kind === 'task' && event.id === id);
  const previous = current?.revision ?? 0;
  ensure(Number.isSafeInteger(input.expectedRevision) && input.expectedRevision === previous,
    'Stale or invalid revision for ' + id + ': current revision is ' + previous);
  ensure(current?.action !== 'done', 'Task already done: ' + id);
  const revision = previous + 1;
  if (action === 'done') {
    ensure(current?.action==='checkpoint','A verified checkpoint is required');
    const result = resume(root, events, id);
    const decisions = result.changedDecisions.map(d => d.id + '@' + d.revision);
    ensure(result.status === 'ready', 'Stale task evidence: ' + [...result.changed, ...decisions].join(', '));
    const approval=input.approval;
    fields(approval,['by','reference','decision'],'approval');
    ensure(approval.decision==='accept','Explicit acceptance required');
    text(approval.by,'approval.by');
    text(approval.reference,'approval.reference');
    return { ...current, action, revision, confirmation, approval, acceptedRevision:previous };
  }
  ensure(!current?.binding && !['start','cancel'].includes(current?.action),'Use start and verify for coordinated work');
  const topic = input.topic;
  ensure(typeof topic === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(topic), 'Invalid task topic');
  ensure(!current || current.topic === topic, 'Task topic cannot change: ' + id);
  const stage = text(input.stage, 'stage');
  const next = text(input.next, 'next');
  const files = capture(realpathSync.native(root), input.files);
  return { kind: 'task', action, id, revision, topic, stage, next, files, confirmation };
}
