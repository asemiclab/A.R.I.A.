---
name: receiving-code-review
description: Responding to review feedback, contradictory suggestions or an unresolved finding. Проверка замечаний ревьюера.
---

# Resolve review claims

Assign a stable ID to each finding and preserve the original claim. Locate the referenced behaviour in the agreed requirement. Determine which input would prove the reviewer right and which would disprove the proposed fix.

Reproduce in isolation. Classify as confirmed, contradicted by evidence, superseded or unresolved. For a confirmed issue, add a failing check and repair the smallest responsible unit. For a disputed issue, show the measured counterexample. Ask the owner only when the choice changes the contract. Keep a request for explanation separate from an instruction to edit.

Run the original reproduction and adjacent cases after the patch. Return the updated snapshot and prior IDs to independent review. Leave closure to the recorded verdict.

## Example

The reviewer asks to reject a date equal to the displayed deadline. Verify equality at the agreed timezone and the first later instant. If equality is allowed, retain the inclusive comparison and show both outcomes.

## Evidence

Return one row per ID with reproduction, result, decision and follow-up. Preserve an explicit unresolved state when evidence is unavailable.
