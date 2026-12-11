# Resuming From an Existing Ledger

Part of aria:subagent-driven-development. This plan's workspace
already has a ledger at `<workspace>/progress.md`.

When project memory contains a checkpoint for this task, run `resume <id>`
from the Git root before using the ledger to dispatch work. A stale result
identifies files to recheck and the last checkpoint whose files still match.
If none still match, verify from the start. Revalidate subsequent stages
before treating their ledger entries as complete.

For tasks without a project checkpoint, if the ledger's first line names
your plan file, tasks with a `Task <N>:
complete` line are DONE — do not re-dispatch them; resume at the first
task without one. A task whose last line is a fix round is mid-loop:
resume the loop at the next round. A ledger whose first line names a
different plan file — or a stray ledger at the old flat path
`.aria/sdd/progress.md` — is another plan's progress: leave it in
place and start your own, fresh.
