---
name: writing-plans
description: Breaking an agreed change into verifiable steps, dependencies and write scopes. План реализации и критерии.
---

# Plan by observable results

Start at the point where a user would notice failure. Give each distinct outcome an ID. For each outcome write a concrete input, expected observation and an alternative implementation that would fail it.

Design the cheapest end-to-end slice first. Each step needs an owner, a project-relative write boundary, a proof you can collect, and IDs of prerequisites. Include migrations, restoration and checks on existing clients when the data format changes.

For more than one step, submit requirements and steps to the local guide's schedule command. Its batch is a proposal. Correct cycles, uncovered requirements and hidden coupling through generated files before execution. Derive acceptance checks from the agreed observations. Review commands for side effects before freezing them.

## Example

For R1 “skip duplicates”, step A imports two rows with one ID into a temporary DB and asserts one stored row. Step B depends on A and loads the saved file in a second process. Count distinct stored IDs on reopening.

## Evidence

State the path to the plan, first executable step, its failure signal and the point beyond which rollback requires approval. A count of passing tests alone cannot identify which requirement was exercised.

For formal acceptance, use the sibling verification-before-completion/scripts/acceptance.mjs with the contract described in [the acceptance guide](../verification-before-completion/references/acceptance.md).

[Local command formats](../using-aria/references/guide.md)
