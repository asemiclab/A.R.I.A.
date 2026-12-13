[Русский](README.ru.md) · [Install](#install-aria) · [Try the demos](#try-it-without-codex) · [Benchmark](BENCHMARK.md) · [Download v3.0.0](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.0.0)

![Asemic Lab — A.R.I.A. 3.0.0 for Codex. Project memory and code review.](examples/aria.png)

# A.R.I.A. for Codex

**Can you still trust yesterday’s passing test?** A teammate changed `sum.cjs` overnight. You open a fresh Codex chat and ask whether you can ship. A.R.I.A. checks the current files against the last verified snapshot and tells you which checks to rerun.

A.R.I.A. is an open-source plugin for OpenAI Codex. It keeps decisions and checkpoints in your Git project, so you can resume work across chats, hand off a task and review the evidence behind “done.” No separate server or database is required.

## Try it without Codex

You need Git and Node.js 20.12+. Both demos run offline after cloning. They create temporary Git projects, run the plugin’s own commands, assert the results and clean up. No npm install or API key is needed.

```sh
git clone https://github.com/asemiclab/A.R.I.A..git A.R.I.A
cd A.R.I.A
node examples/acceptance.mjs
```

The demo tests `sum([])`, then removes the initial value from `reduce`. Watch what happens to the passing result.

```text
sum([]) returned 0  → needs_review
Changed sum.cjs     → stale
Re-ran the test     → blocked
```

The first test passed. Independent review is still pending. Changing the code invalidates that run. Repeating the test exposes the bug.

Run `node examples/memory.mjs` to see what carries over between sessions.

```text
77  → ready  •  Checkpoint still matches
79  → stale  •  Changed file stock.txt
CSV → JSON  → conflict  •  Format change needs approval
```

Here `ready` means the saved checkpoint still matches. Technical acceptance has its own status. You decide whether to release.

## Install A.R.I.A.

For a first install, use a Codex CLI with plugin support and the same profile as Codex App.

```sh
codex plugin marketplace add https://github.com/asemiclab/A.R.I.A..git --ref v3.0.0
codex plugin add aria@aria-dev
codex plugin list
```

Confirm `aria@aria-dev` is enabled at `3.0.0`. Review the [three hook commands](skills/using-aria/scripts/codex-hooks.json) before trusting them. [ZIP install, upgrades and rollback](INSTALL.md)

### Try a handoff

1. Pick a file you have actually checked. For example, after checking your README, ask Codex to “Save checkpoint T1 for README.md. I verified the installation steps. Next, check the upgrade instructions.”
2. Edit the file. Open a new chat at the same Git root and ask “Where did we leave off? Check which inputs changed before continuing.”
3. Look for `stale` and the changed file. For a delegated chat, [bind the project first](INSTALL.md#delegate-to-a-local-chat).

## When is A.R.I.A. useful?

| You need to… | What A.R.I.A. checks |
|---|---|
| Resume a task after a break | File hashes and active decisions for the saved checkpoint. |
| Switch an agreed export from CSV to JSON | The proposed value against the approved decision for that topic and key. |
| Delegate to a local Codex chat | The destination binding and project scope before adding IDs, revisions and statuses. |
| Accept a change | Which requirements have test evidence, open review findings or outstanding manual observations for this snapshot. |

[Explore the 15 skills](INSTALL.md#the-15-skills) · [Read the demo code](examples/) · [Inspect a real acceptance contract](examples/acceptance.mjs)

## How does it compare?

We ran **225 sessions** across three rounds of development scenarios. The final round used 15 tasks twice per setup. It isolated skill instructions, with tools, hooks and shared memory disabled.

| Final round | Correct answers | Total tokens | Mean time |
|---|---:|---:|---:|
| Codex alone | 30/30 | 340,505 | 5.59 s |
| Codex + Superpowers 7.0.2 | 28/30 | 408,612 | 5.49 s |
| **Codex + A.R.I.A.** | **28/30** | **351,501** | **5.73 s** |

A.R.I.A. used **14.0% fewer tokens than Superpowers** at the same score. Codex alone scored highest and used the fewest tokens. These results cover short decisions with the relevant evidence already in the prompt. The two demos above exercise what changes **between** sessions.

[All 15 scenarios and misses](BENCHMARK.md) · [225 rows of data](examples/runs.csv) · Recalculate with `node examples/compare.mjs`.

### Release checks

- **107/107 tests** passed on the extracted v3.0.0 package, including compatibility with v2.4.0 records. [Linux build and tests](https://github.com/asemiclab/A.R.I.A./actions/runs/49028774341)
- **One ordinary chat and three delegated chats** in Codex App received the expected project status before the first tool call. [Test conditions](BENCHMARK.md#plugin-checks)

## Data and review

Project records live in `docs/aria/memory` and acceptance history in `.aria/acceptance`. Inspect them before sharing. Codex may send context to its model. Independent review sends selected source files and evidence to the chosen CLI. Obtain permission and check the file list first.

**Did A.R.I.A. catch a stale result for you?** Star the repository to help other Codex users find it. If you found a case it missed, [open an issue](https://github.com/asemiclab/A.R.I.A./issues/new) with a small, sanitized reproduction and the expected and actual statuses.

© 2026 Asemic Lab · [Apache 2.0](LICENSE) · [NOTICE](NOTICE) · [GitVerse](https://gitverse.ru/asemiclab/A.R.I.A.)
