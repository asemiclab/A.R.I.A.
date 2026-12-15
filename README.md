[Русский](README.ru.md) · [Install](INSTALL.md) · [Token savings](TOKENS.md) · [250 Codex runs](BENCHMARK.md) · [Contribute](CONTRIBUTING.md)

<img src="assets/mark.svg" alt="A.R.I.A." width="76" height="76">

# A.R.I.A. for Codex

**[Download A.R.I.A. 3.2.0 Stable](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.2.0)** · [Install](INSTALL.md) · [Agent orchestration](skills/orchestrating-agents/SKILL.md)

**Run a team of Codex agents from one chat.** Ask Codex to suggest a team for your project. Approve the roles, then decide which tasks to delegate. A.R.I.A. checks dependencies, reserves shared resources and tracks independent reviews in a single report.

> Suggest a team for this project. Show me what can run in parallel and what needs my decision.

### How we planned work on AgroVisor

Our agricultural monitoring project had **72 tasks**. The imagery team needed field boundaries, but the web team could start scaffolding the portal straight away. A.R.I.A. read the task register and identified **3 tasks with no prerequisites**. Simulating acceptance of the first unlocked two more, bringing the queue to **4 eligible tasks**. The register stayed untouched.

In a separate test repository, two Codex agents worked in parallel. A third received its task only after both results passed review and were accepted. **All three tasks were accepted.**

Choose from 11 roles. Save your team privately or keep it in one project. Attaching a profile does not start work. Parallel assignments require a Codex client with subagent support. [Team commands in Russian](skills/orchestrating-agents/commands.md)

### Project memory and verification


**Find the failure in a long build log. Pick up where you left off in a fresh chat.** A.R.I.A. keeps decisions, checks and logs in your Git project. Codex gets a summary and can retrieve the exact lines it needs. When a file changes, the plugin flags stale evidence.

[Install 3.2.0](INSTALL.md) · Windows x64 · macOS 13+ Intel and Apple Silicon · Plugin ZIP

Installation tested on Windows. The Mac app passed structural checks. Installers are unsigned. Checksums are in SHA256SUMS.txt.

## Token measurements from 3.1.0

| Workload | Before → after | Saved |
|---|---:|---:|
| Text of 40 synthetic command outputs → Stable summaries, o200k_base | 2,189,295 → 11,006 | **99.50%** |
| Total Codex input on five log tasks, 3.0.0 full log → 3.1.0 search | 200,455 → 144,044 | **28.14%** |
| Total Codex input across 50 mixed tasks per version, 3.0.0 → 3.1.0 | 2,022,494 → 2,011,893 | **0.52%** |

[Stable measurements](benchmarks/rc6/tokens-stable.json) · All 120 explicitly marked error lines survived. One short log grew in the summary. Uncached input rose 5.18% in the mixed study. Cost depends on caching and pricing. [See the calculations, trade-offs and reproduction steps](TOKENS.md).

## Find one failure in 1.5 MB

From a source checkout, run this offline example with Node.js 20.12+ and Git. No API key, npm install or Codex account is needed.

```sh
node examples/context.mjs
```

![Example output. A lookup finds the order-42 failure. The saved log is marked stale when its source changes, then removed.](media/log-demo.gif)

The demo creates a temporary repository. It finds a single error among 500,000 successful lines and confirms that the saved copy has the expected hash. It then changes the original file and verifies that the old result becomes stale. [Read the example](examples/context.mjs)

## Try the plugin

Open the installer for your platform. Extract the archive first if needed. The local browser wizard checks Codex CLI, Git and Node.js 20.12+, then offers to enable the plugin. Restart Codex, review the three commands in Hooks and approve them if trusted. Start a fresh chat. Reopen setup to check for updates or roll back.

Setup keeps the previous version for rollback. Personal teams stay in a.r.i.a._skills under CODEX_HOME.

### Manual setup

Install from a local checkout or the unpacked plugin ZIP. Use a fresh profile for a trial. Keep the installation directory.

```powershell
$env:CODEX_HOME = Join-Path $HOME '.codex-aria-trial'
codex plugin marketplace add (Get-Location).Path
codex plugin add aria@aria-dev
codex plugin list
```

Inspect the [three hook commands](skills/using-aria/scripts/codex-hooks.json) before trusting them. Start a new chat. [Upgrade and rollback](INSTALL.md) · [Privacy and retention](SECURITY.md)

| Ask Codex | What to check |
| --- | --- |
| “Save the verified inventory checkpoint. Next, check the export.” | The checkpoint names the files and confirmation. A new chat can recheck them. |
| “Find order-42 in build.txt without saving a copy.” | A literal lookup returns the matching line. Use the retained log for follow-up queries only when appropriate. |
| “Check whether the current changes are ready for review.” | A failed, missing or stale check blocks acceptance. Independent review can identify missing coverage. |

## What the tests show

[Across 250 runs](BENCHMARK.md), all five configurations solved 50/50 tasks. Compared with 3.0.0, ARIA 3.1.0 used 0.52% fewer input tokens and 5.18% more uncached input tokens. Median time fell from 11.58 to 10.47 seconds. The new version finished faster in 24 of 50 matched pairs. The data establish no consistent speed or accuracy gain.

![Comparison of input tokens and median elapsed time. Exact numbers in the benchmark report.](media/benchmark-en.png)

## What happens after a change

![Files are captured in a snapshot, checks produce reports, and review examines the evidence. Changed inputs require fresh checks.](media/flow-en.png)

Try `node examples/acceptance.mjs` to take a check from **needs_review** to **stale** and then **blocked**. Run `node examples/memory.mjs` to see how a changed file invalidates a checkpoint. Reviews through an external CLI require permission to share the selected sources. The owner decides whether to release.

## Join the project

[Contributing](CONTRIBUTING.md) · [Community conduct](CODE_OF_CONDUCT.md) · [Report a security issue](SECURITY.md) · [Changes](CHANGELOG.md)

[Apache License 2.0](LICENSE) · [Asemic Lab and trademark notice](NOTICE)
