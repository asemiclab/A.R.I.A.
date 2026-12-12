---
name: systematic-debugging
description: A regression, intermittent error, timeout or unexplained mismatch. Поиск первопричины сбоя.
---

# Localize an observed failure

Record one symptom precisely with a minimal input, revision and environment. Respect read-only requests. Trace the value from input to the first place the actual state diverges from a known good run.

Write two plausible explanations with different observable predictions. Pick the least intrusive measurement separating them. Hold every unrelated input fixed. For intermittent behaviour, count failures over attempts and capture event order. Use an explicit completion signal to reproduce timing problems.

If the experiment rules out both explanations, return to the last consistent observation. When a cause is isolated, add a reproducer and repair the responsible boundary. Repeat the reproduction and a nearby unaffected case under matching conditions.

## Example

An empty CSV could mean no rows were selected or a reader ran before the writer closed. Log count before writing and close time relative to open time. Pause the writer at a barrier and observe the reader.

## Evidence

Return a compact sequence of observation, hypothesis, discriminating test, finding and remaining uncertainty. A successful retry establishes recovery for one run only.
