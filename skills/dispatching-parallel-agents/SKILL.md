---
name: dispatching-parallel-agents
description: Several agents need to modify one project or several tasks may share files. Параллельная работа и блокировки.
---

# Choose concurrent work safely

Build a dependency graph before assigning workers. Include generated files, shared migrations, mutable fixtures and ports. Treat a directory and every descendant as overlapping. A shared read of an immutable revision may run concurrently.

Send the graph to guide.mjs schedule. Review the proposed batch for resources outside Git. A proposed batch grants no lock or permission to launch agents. When authorized, have each worker register its own memory.mjs start against the same checkout and expected revision. If a scope claim fails, recompute after reading current state.

After completion inspect scope, verify the result in that workspace and retest downstream consumers against the integrated tree. Do not steal a stale claim. Identify its owner before requesting an explicit release.

## Example

An API change and its generated client both write schema.json. Sequence them. Let a docs writer work in parallel only if examples are independent of that schema revision.

## Evidence

List simultaneous IDs, blocked IDs, exact collisions and the barrier for the next group. Separate checkouts do not share the journal's live reservation.

[Local command formats](../using-aria/references/guide.md)
