---
name: test-driven-development
description: Implementing or changing observable behaviour, testing a bug fix or checking a suspiciously easy pass. Разработка через тесты.
---

# Make tests discriminate

List the contract's independent failure modes. Spend a limited case budget on distinguishing them. For each threshold select equality and its closest neighbour across the change. Vary one dimension at a time, then add a pair where exceptions overlap. Include the valid empty case when specified.

Test through the entry point consumers use. Derive expectations from the contract independently of the implementation. Run the new case on the old version and capture the exact mismatch. Resolve setup errors first. Implement the change and run the same case again.

In a temporary copy restore one plausible defect while holding the test fixed. A useful test fails for the same semantic reason. If it stays green, inspect stubs, constant assertions, skipped paths and cached artifacts. Remove only the temporary experiment. The guide control command can summarize these three observations.

## Example

A reservation permits ten guests. Check ten and eleven. Replace <= with < in a disposable copy. The equality case must fail, while eleven remains rejected.

## Evidence

Report the input, expected value, actual value before and after the edit, and which defect the test caught. Label a proposed test as unexecuted until you have a result.

[Local command formats](../using-aria/references/guide.md)
