# How ARIA checks evidence

[Overview](README.md) · [Local data and security](SECURITY.md) · [Run the demos](examples/README.md)

![Files, snapshot, checks and review, with a loop back to the snapshot after edits](media/flow-en.png)

## From a task to a decision

1. A developer records decisions and a checkpoint with [memory.mjs](skills/using-aria/scripts/memory.mjs). ARIA records file digests and the relevant decision revisions. A later change can invalidate the saved next step.
2. The [Codex handlers](skills/using-aria/scripts/codex-memory.mjs) return a bounded project summary at session start, resolve one explicitly named nested Git project on prompt submission, and restrict local handoffs to configured projects. An unresolved target gets no fallback to another repository.
3. The [acceptance command](skills/verification-before-completion/scripts/acceptance.mjs) reads a contract of requirements, files, commands and cases. A check binds an execution ID and a candidate digest to a structured report. The runner compares expected values and required actions, verifies the exit code and checks the snapshot again.
4. [Capture](skills/using-aria/scripts/capture.mjs) writes up to 16 MiB per command into the local project. The JSON report has its own 1 MiB limit. A missing report, invalid result, timeout or excessive output blocks verification. The local acceptance journal holds a summary, ID and digest.
5. The [reviewer](skills/verification-before-completion/scripts/reviewer.mjs) receives only the declared review packet. Unresolved findings and missing required observations prevent readiness. The owner makes the release decision.

## Picking an operation

| Need | Operation | Limits |
| --- | --- | --- |
| One known term | `lookup file term` | Reads the file without saving a copy. |
| Several questions | `index file`, then `search ID query` | Stores bytes locally. Search tries literal matching first. FTS5 can rank chunks in memory when the phrase is absent. |
| Current check evidence | `check TASK CHECK query` | Revalidates snapshot and hash. An expired log may be unavailable. |
| Several approved commands | `batch` with JSON on stdin | Up to eight sequential argument lists. Failure remains visible. |
| Resume | `resume ID` | File freshness can be checked. Standalone command freshness is unknown. |
| Review storage | `stats`, `purge ID` | Cleanup on writes targets seven days, 64 records and 128 MiB for sequential use. |

The default reply budget is 4,096 bytes. Set `ARIA_CONTEXT_BUDGET` between 1,024 and 65,536. Search returns at most twelve passages. Error summaries list up to five examples. Search offsets count UTF-16 units. The read command takes byte offsets. Consult original evidence when a fragment is insufficient.

The plugin processes ARIA checks and explicit commands. It does not intercept every tool in Codex. The runtime relies on Node built-ins and Git. No resident service or external index is required.
