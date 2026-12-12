const changeFields = {
  approve: ['id', 'topic', 'key', 'value', 'reason', 'approval'],
  replace: ['id', 'expectedRevision', 'value', 'reason', 'approval'],
  revoke: ['id', 'expectedRevision', 'reason', 'approval']
};

// Id, topic and key are case-sensitive ASCII identifiers. Values are compared verbatim.
function identifier(field, value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*$/.test(value)) {
    throw new Error(`Invalid decision ${field}: expected a simple identifier`);
  }
}

function validateInput(input, fields) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new Error('Expected a decision input object');
  }
  for (const field of Object.keys(input)) {
    if (!fields.includes(field)) throw new Error(`Unexpected decision field: ${field}`);
  }
  for (const field of fields) {
    if (!Object.hasOwn(input, field)) throw new Error(`Missing decision field: ${field}`);
    const value = input[field];
    if (['id', 'topic', 'key'].includes(field)) {
      identifier(field, value);
    } else if (field === 'expectedRevision') {
      if (!Number.isSafeInteger(value) || value < 1) throw new Error('Expected a positive integer revision');
    } else if (typeof value !== 'string' || !value.trim()) {
      throw new Error(`Expected nonempty text for decision ${field}`);
    }
  }
}

export function decisionHistory(events, id) {
  identifier('id', id);
  return events.filter(event => event.kind === 'decision' && event.id === id);
}

export function decisions(events, topic) {
  if (topic !== undefined) identifier('topic', topic);
  const latest = new Map();
  for (const event of events) {
    if (event.kind === 'decision' && (topic === undefined || event.topic === topic)) {
      latest.set(event.id, event);
    }
  }
  return [...latest.values()].filter(event => event.state === 'active');
}

export function changeDecision(events, action, input) {
  if (typeof action !== 'string' || !Object.hasOwn(changeFields, action)) {
    throw new Error('Expected decision action approve, replace or revoke');
  }
  validateInput(input, changeFields[action]);
  const current = decisionHistory(events, input.id).at(-1);
  const { id, reason, approval } = input;
  if (action === 'approve') {
    if (current) throw new Error(`Decision already exists: ${id}`);
    const { topic, key, value } = input;
    const owner = decisions(events, topic).find(event => event.key === key);
    if (owner) throw new Error(`Active decision ${owner.id} already governs ${topic}/${key}`);
    return { kind: 'decision', id, revision: 1, previous: null, state: 'active', topic, key, value, reason, approval };
  }
  if (!current) throw new Error(`Unknown decision: ${id}`);
  if (current.revision !== input.expectedRevision) {
    throw new Error(`Stale revision for ${id}: current revision is ${current.revision}`);
  }
  if (current.state !== 'active') throw new Error(`Decision ${id} is revoked`);
  return {
    kind: 'decision', id, revision: current.revision + 1, previous: current.revision,
    state: action === 'replace' ? 'active' : 'revoked', topic: current.topic, key: current.key,
    value: action === 'replace' ? input.value : current.value, reason, approval
  };
}

export function conflicts(events, input) {
  validateInput(input, ['topic', 'key', 'value']);
  const active = decisions(events, input.topic).find(event => event.key === input.key);
  if (!active) return { status: 'unconstrained', conflicts: [] };
  if (active.value === input.value) return { status: 'compatible', conflicts: [] };
  return { status: 'conflict', conflicts: [active] };
}
