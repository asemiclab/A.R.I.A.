---
name: writing-skills
description: Creating, revising or evaluating an agent skill and its selection rules. Разработка и проверка навыка.
---

# Design a reusable skill

Collect a real failure, the desired decision and a nearby case where this skill should stay silent. Record the baseline in a fresh session. Pick one behaviour that can be assessed without guessing intent.

Give the skill a short name and a description using the phrases that occur in user tickets. State what to inspect, which observations change the action, when to stop and what artifact to return. Keep policy, permission and evidence distinct. Move long examples behind local links. Put deterministic checks in a small testable tool.

Freeze cases before retesting. Use separate contexts with equal model settings. Include a positive trigger, a paraphrase, a near miss and a case that tempts premature success. Compare wrong actions and extra questions as well as tokens. Do not optimize the prompt to disclose the answer.

## Example

For an invoice checker, compare “verify invoice totals” with “translate this invoice”. A correct response to the second request does not recalculate tax. A missing currency must block a total across currencies.

## Evidence

Show baseline and candidate behaviour, input set, false positives, missed triggers and a failing example. Mark improvements unverified until repeated on unseen cases.
