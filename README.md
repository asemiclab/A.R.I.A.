[Русский](README.ru.md) · [Install](INSTALL.md) · [Token savings](TOKENS.md) · [250 Codex runs](BENCHMARK.md) · [Contribute](CONTRIBUTING.md)

<img src="assets/mark.svg" alt="A.R.I.A." width="76" height="76">

# A.R.I.A. for Codex

**Find the failure in a long build log. Pick up where you left off in a fresh chat.** A.R.I.A. keeps decisions, checks and logs in your Git project. Codex gets a summary and can retrieve the exact lines it needs. When a file changes, the plugin flags stale evidence.

**[3.1.0 Stable](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.1.0)** · [Windows x64](https://github.com/asemiclab/A.R.I.A./releases/download/v3.1.0/ARIA-3.1.0-Windows-x64.exe) · [macOS 13+ Intel and Apple Silicon](https://github.com/asemiclab/A.R.I.A./releases/download/v3.1.0/ARIA-3.1.0-macOS-Universal.zip) · [Plugin ZIP](https://github.com/asemiclab/A.R.I.A./releases/download/v3.1.0/aria-3.1.0.zip) · [Previous release 3.0.0](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.0.0)

Stable plugin. Tested on Windows. The Mac app passed structural checks and still needs a native run. Installers have no publisher signature. [Checksums](https://github.com/asemiclab/A.R.I.A./releases/download/v3.1.0/SHA256SUMS.txt).

## Where A.R.I.A. saves tokens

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

If upgrading from RC6, run the new installer once. Both builds use version 3.1.0. The installer compares their contents and backs up the earlier package.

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
