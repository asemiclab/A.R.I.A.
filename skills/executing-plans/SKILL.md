---
name: executing-plans
description: Implementing an existing plan or recovering interrupted work with evidence. Выполнение плана по этапам.
---

# Advance a verified plan

Read the plan and resolve the current checkout. For a recorded task run memory.mjs resume ID and inspect changed inputs and decisions. Recompute the earliest affected step and all descendants. Supply stale IDs to schedule even when their old checks passed.

Pick one eligible step. Confirm the scope is available, capture the failing example and implement the smallest change that resolves it. Inspect the diff including untracked files. Run its proof and a nearby regression. If the result contradicts the plan, keep independent work moving and stop the affected branch.

Only mark an ID verified in the working plan when observations for its inputs exist. Use the existing journal revision for a checkpoint. Do not silently convert a checkpoint into owner approval.

## Example

A schema change invalidates import and the downstream report. Rebuild the import fixture, confirm the record count, then recompute the report. The independent typography check can proceed immediately.

## Evidence

For each attempted ID return observed value, test command, scope exceptions, and the next eligible ID. Preserve failures and interruptions alongside later successful reruns.

For formal acceptance, use the sibling verification-before-completion/scripts/acceptance.mjs with the contract described in [the acceptance guide](../verification-before-completion/references/acceptance.md).

[Local command formats](../using-aria/references/guide.md)
