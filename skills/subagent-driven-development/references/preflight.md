# The Pre-flight Scan

Part of aria:subagent-driven-development. Run it once, before
dispatching Task 1.

The controller checks [project memory](../../using-aria/references/project-memory.md)
for decisions governing the task and includes them in the implementer's brief.
If a new requirement conflicts with an approved decision, obtain your human
partner's explicit choice before proceeding with the affected task. Record
each confirmed stage with its scoped files, evidence and next step.

Before dispatching Task 1, scan the plan once for conflicts, writing down
what you checked as you check it:

- tasks that contradict each other or the plan's Global Constraints
- anything the plan explicitly mandates that the review rubric treats as a
  defect (a test that asserts nothing, verbatim duplication of a logic block)

The scan's output is a table, not a verdict. One row for every pair of tasks
that share a file or an interface: the two tasks, what one produces against
what the other consumes, and what you found. One row for every task: whether
its own text agrees with itself — the tests it specifies against the code it
specifies, the files it creates against the files it later touches. "The scan
is clean" without those rows is not a scan you ran.

Write the table to the ledger. Rule on internal plan conflicts before execution
begins — each finding against the plan text that mandates it — and record
each ruling in the ledger. If the scan is clean, proceed without comment.
For those internal conflicts, the spec is the binding authority, the
plan is its argument — record the ruling beside its row, and dispatch
Task 1. The review loop remains the net for conflicts that only emerge from
implementation.
