# Reproduce the comparison

[Results](../BENCHMARK.md) · [Результаты](../BENCHMARK.ru.md) · [Tasks and scoring](tasks.mjs)

## Offline checks

Run these commands from the repository root with Node.js 24 or newer. No model calls are made.

```sh
node benchmarks/controls.mjs
node benchmarks/report.mjs
node benchmarks/pairs.mjs
```

The controls check 50 references, 50 incorrect variants and 50 unknown answers. The report checks all 250 identifiers, regenerates the input hashes, checks prompt hash consistency within each group, scores [answers](answers.json) and aggregates [measurements](results.csv). The paired analysis matches scenario and variant, then repeats the calculation excluding either side with error events. A negative time difference favors 3.1.0.

The CSV SHA-256 for the measured run is `1c098953e67b31dde2e08cc14dd4d394be409e8b2e3dd9c3ea64d761242c1284`. The offline checks do not independently recover timing or token counts. The original audit verified the usage and answers against private CLI events. Those events are excluded from this repository.

## New model runs

Running this experiment uses a signed-in Codex CLI, sends the task and selected skill text to the provider, and may incur charges. Use clean local copies and an empty disposable workspace **outside** this repository. Do not share the run directory. Keep only reviewed aggregate tables and synthetic answers for sharing.

The measured environment used Windows, Git, Node.js 26.13.1 and Codex CLI 0.175.0 with access to gpt-6.2-sol. Supply the executable path via ARIA_CODEX_BIN if needed. Use the extracted [ARIA 3.0.0](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.0.0) root, this checkout, the skills directory from Superpowers 7.0.2 and the installed Context Mode 2.2.17 server entry point with its dependencies. Both ARIA roots must contain skills/. Substitute real paths for the examples below.

```sh
node benchmarks/run.mjs ../pilot ../aria300 . ../superpowers/skills ../context-mode/server.mjs pilot
node benchmarks/run.mjs ../runs ../aria300 . ../superpowers/skills ../context-mode/server.mjs
node benchmarks/audit.mjs ../runs
node benchmarks/report.mjs ../runs
node benchmarks/pairs.mjs ../runs
```

The optional pilot runs 15 sessions in a separate directory. The full command rotates five configurations over 50 cases with five workers. Rerunning the same full command resumes missing results. Keep inputs and binaries unchanged. The protocol fingerprint covers tasks.mjs, read.mjs and run.mjs. The measured fingerprint is `556dbe0850d890383c22d395225652cc1f7cf96670c5cc2f11d32c3f79e0b08f`. Audit requires all 250 results and local event streams.

## Fields

- `j` is the variant index (0–4). `inputHash`, `promptHash` and `skillHash` are SHA-256 digests of the fixture, common prompt and injected skill respectively. The prompt hash excludes configuration-specific skill and memory text.
- `prep`, `modelMs` and `ms` are local preparation, CLI duration and their sum in milliseconds. `retry` counts error events in the completed stream. `attempts` counts run directories.
- `input`, `cached`, `output` are reported usage. `payload` counts UTF-8 bytes from the read adapter. `repeats` counts duplicate literal queries within one run. `question` is a punctuation heuristic excluded from quality scoring.
- `passed` counts matching expression outputs. `killed` counts mutations caught. `missed`, `falsePositives` and `falseGo` apply to defect or release decisions. Blank means inapplicable.

The [separate log study](log-study.csv) uses predefined searches and a different protocol. Its 30 observations are excluded from the three commands above. The first 25 measurements compare full input, indexed search and filtering. The five lookup runs were collected later.
