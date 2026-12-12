import test from 'node:test';
import assert from 'node:assert/strict';
import { changeDecision, conflicts, decisionHistory, decisions } from '../../skills/using-aria/scripts/decisions.mjs';

const request = Object.freeze({
  id: 'release-1', topic: 'release', key: 'channel', value: 'beta',
  reason: 'The pilot uses this channel', approval: 'Aram, meeting 23'
});
const first = Object.freeze({
  kind: 'decision', id: 'release-1', revision: 1, previous: null, state: 'active',
  topic: 'release', key: 'channel', value: 'beta',
  reason: 'The pilot uses this channel', approval: 'Aram, meeting 23'
});
const replacement = Object.freeze({
  id: 'release-1', expectedRevision: 1, value: 'stable',
  reason: 'Pilot finished', approval: 'Aram, meeting 25'
});
const revocation = Object.freeze({
  id: 'release-1', expectedRevision: 2,
  reason: 'The project closed', approval: 'Aram, meeting 30'
});

test('approval produces a complete decision with the reason and approval reference', () => {
  assert.deepEqual(changeDecision(Object.freeze([]), 'approve', request), first);
});

test('history and current context follow replacements and revocations across a mixed journal', () => {
  const updated = changeDecision([first], 'replace', replacement);
  assert.deepEqual(updated, {
    ...first, revision: 2, previous: 1, value: 'stable',
    reason: 'Pilot finished', approval: 'Aram, meeting 25'
  });
  const events = Object.freeze([{ kind: 'task', id: first.id }, first, updated]);
  assert.deepEqual(decisions(events, 'release'), [updated]);
  assert.deepEqual(decisions(events, 'other'), []);
  const revoked = changeDecision(events, 'revoke', revocation);
  assert.deepEqual(revoked, {
    ...updated, state: 'revoked', previous: 2, revision: 3,
    reason: 'The project closed', approval: 'Aram, meeting 30'
  });
  const finalEvents = [...events, revoked];
  assert.deepEqual(decisionHistory(finalEvents, first.id), [first, updated, revoked]);
  assert.deepEqual(decisionHistory(finalEvents, 'unknown'), []);
  assert.deepEqual(decisions(finalEvents), []);
});

test('a topic/key has one active owner and revoked ids remain reserved', () => {
  const other = { ...request, id: 'new-id' };
  assert.throws(() => changeDecision([first], 'approve', other), /active|owner/i);
  assert.throws(() => changeDecision([first], 'approve', { ...request, key: 'other' }), /exist|duplicate/i);
  const revoked = changeDecision([first], 'revoke', { ...revocation, expectedRevision: 1 });
  assert.equal(changeDecision([first, revoked], 'approve', other).revision, 1);
  assert.throws(() => changeDecision([first, revoked], 'approve', request), /exist|duplicate/i);
  assert.throws(() => changeDecision([first, revoked], 'replace', { ...replacement, expectedRevision: 2 }), /revoked|active/i);
});

test('conflicts use the current revision, exact values and case-sensitive topic/key', () => {
  const updated = changeDecision([first], 'replace', replacement);
  const query = { topic: 'release', key: 'channel', value: 'STABLE' };
  const events = [first, updated];
  assert.equal(conflicts(events, query).status, 'conflict');
  assert.equal(conflicts(events, { ...query, value: 'stable' }).status, 'compatible');
  assert.equal(conflicts(events, { ...query, key: 'other' }).status, 'unconstrained');
  const result = conflicts(events, query).conflicts;
  assert.equal(result.length, 1);
  assert.deepEqual([result[0].id, result[0].revision, result[0].value], ['release-1', 2, 'stable']);
  for (const change of [{ topic: 'Release' }, { key: 'Channel' }, { value: 'stable' }]) {
    assert.deepEqual(conflicts(events, { ...query, ...change }).conflicts, []);
  }
  const revoked = changeDecision(events, 'revoke', revocation);
  assert.deepEqual(conflicts([...events, revoked], query).conflicts, []);
});

test('stale writers cannot replace or revoke a decision', () => {
  const updated = changeDecision([first], 'replace', replacement);
  for (const [action, input] of [['replace', replacement], ['revoke', { ...revocation, expectedRevision: 1 }]]) {
    assert.throws(() => changeDecision([first, updated], action, input), /stale|revision/i);
    assert.throws(() => changeDecision([], action, input), /unknown|found/i);
  }
});

test('invalid input, missing approval and caller-supplied event fields are rejected', () => {
  for (const [field, value] of [
    ['id', '../id'], ['topic', 'x/y'], ['key', 'a b'], ['approval', '  '], ['reason', false],
    ['value', ''], ['kind', 'task'], ['state', 'revoked'], ['previous', 2], ['revision', 3]
  ]) {
    assert.throws(() => changeDecision([], 'approve', { ...request, [field]: value }));
  }
  for (const field of ['topic', 'key', 'state', 'kind', 'revision', 'previous']) {
    assert.throws(() => changeDecision([first], 'replace', { ...replacement, [field]: 'other' }));
  }
  for (const value of ['1', 0, 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => changeDecision([first], 'replace', { ...replacement, expectedRevision: value }));
  }
  assert.throws(() => changeDecision([first], 'merge', request));
  assert.throws(() => changeDecision([first], ['replace'], replacement));
  assert.throws(() => changeDecision([first], 'revoke', { ...revocation, expectedRevision: 1, value: 'other' }));
  assert.throws(() => conflicts([first], { topic: 'release', key: 'channel', value: [] }));
  assert.throws(() => decisionHistory([first], ''));
  assert.throws(() => decisions([first], ' '));
});
