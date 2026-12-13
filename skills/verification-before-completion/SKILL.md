---
name: verification-before-completion
description: Deciding whether a change is ready, checking prior evidence or recording a required human observation. Проверяемая приёмка.
---

# Judge completion from evidence

Use the installed scripts/acceptance.mjs from the target Git root. Read references/acceptance.md for the runnable example and exact report schema. Inspect commands before execution. For a new task register the agreed contract with plan before changing files.

Run check on the task ID. Inspect each measured action, the assertion and actual value. Trace at least one failing candidate through the check. A zero exit, self-reported action or passing mock alone is insufficient. Send only authorized sources for independent review. Resolve findings on a fresh snapshot after changes.

For a required observation capture what the person actually saw against the matching digest. A missing observation stays open. Query status again immediately before reporting. Distinguish technical readiness, owner acceptance and public deployment.

## Example

A green test compares a constant to itself. Run it against a failing implementation and replace the assertion with the result of a real call. Check again, request review, and retain the original failure in history.

## Evidence

Return task ID, snapshot digest, failed or missing requirements, review disposition, manual evidence and status. An interrupted or stale run cannot establish readiness.

For verbose authorized checks inspect the log ID with the installed using-aria/scripts/context.mjs check TASK CHECK QUERY. Verify the digest and exit status. Summaries can omit failures. Do not retain sensitive data.
