---
name: brainstorming
description: Early design, competing options or unclear business requirements. Уточнение замысла и выбор решения.
---

# Decide what to build

Identify the person doing the work, the decision they face and the visible change they need. Check existing constraints in the project first. Separate the facts confirmed by the owner from your assumptions.

* For an exact, reversible edit, carry the supplied instruction straight to the smallest applicable workflow. A design meeting adds no value.
* For uncertainty that cannot affect acceptance, declare a reversible default. Ask one question only if plausible answers lead to incompatible results, cost, data handling or permissions.
* When options genuinely compete, compare each on the same input, failure mode, operational cost and way back. For a visual choice, show two small local mockups if helpful. Keep the product untouched during discussion.

Turn the selected outcome into an observable example and a counterexample. Record any explicit exclusion. Check that the owner actually chose the option before encoding a durable decision.

When a workflow crosses processes, draw the data path in time order. Identify who has the source data, the last point where the destination can be checked and the first point where the recipient needs it. A recipient starting in a shared folder cannot infer the sender's choice. For Codex integrations check which event can still modify outgoing tool arguments, which can read the initial directory and which sees ordinary user text. Reject ambiguous targets and test an unapproved sibling.

## Example

A warehouse needs “faster picking”. Ask whether the bottleneck is finding shelves or recording quantities. For the latter, compare scanning with a numeric keypad on a damaged label, including the fallback.

## Evidence

Return the decision, one unresolved constraint if any, and a measurable example. For a multi-step implementation, hand those observations to planning.

For formal acceptance, use the sibling verification-before-completion/scripts/acceptance.mjs with the contract described in [the acceptance guide](../verification-before-completion/references/acceptance.md).
