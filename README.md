[Русский](README.ru.md) · [Install](INSTALL.md) · [Token savings](TOKENS.md) · [250 Codex runs](BENCHMARK.md) · [Contribute](CONTRIBUTING.md)

<img src="assets/mark.svg" alt="A.R.I.A." width="76" height="76">

# A.R.I.A. for Codex

**[Download A.R.I.A. 3.3.0 Stable](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.3.0)** · [Install](INSTALL.md) · [Agent orchestration](skills/orchestrating-agents/SKILL.md)

**One chat for decisions. A named chat for each agent.** In a local Codex Desktop project, look for **👑 A.R.I.A. | Управляющий** to set priorities. Open an agent’s chat to see its assignment, follow the work or ask how it reached a result.

## What changes in 3.3.0

- **Find your team.** Ask “Show agent chats” for the manager, each participant and the last observed task status. The manager refreshes titles when it checks in.
- **Keep the conversation together.** Follow-up assignments go to the same chat by ID. If delivery is interrupted, the manager checks for an existing chat before trying again.
- **Recover after an interruption.** A completed run stays closed when A.R.I.A. recovers the last acceptance or reconciles a CSV update.

## Try it in a project

Ask “Make this the manager chat. Create separate chats for a developer and a reviewer. Show me where to write.” Confirm the team and authorize the chat actions. This requires the chat management tools in Codex Desktop. Team profiles stay local.

## Team capabilities

| Capability | What you gain |
|---|---|
| **Project teams** | Start with a suggested team drawn from 11 roles. You choose the specialties and decide who can edit code and who reviews it. |
| **Parallel work** | Agents can work on independent tasks at the same time. If both need to edit the same file, the second assignment waits. |
| **Dependency tracking** | See what can start now and why other work is waiting. The manager recalculates the queue as prerequisites pass review and are accepted. |
| **Independent review** | A reviewer checks the combined changes. If the code changes later, A.R.I.A. flags stale checks so you know what to run again. |
| **Session recovery** | Open a fresh chat, pick up earlier decisions and resume unfinished tasks from the last verified checkpoint. |
| **Private team profiles** | Save a team once and reuse it across projects. Each project keeps its own version of the team. |

## How a team handles a feature

Suppose you're adding report exports. One agent builds the data export while another adds the download controls. Once they agree on the file format and work in separate files, both can proceed in parallel. A reviewer then checks the entire flow from clicking the button to opening the downloaded file.

That last check can catch a mismatch that slips through separate tests. For example, the server might return amounts in cents while the interface displays them as dollars.

## Try it in your project

Open a trusted Git project with at least one commit and start a new Codex chat.

> Suggest a team for this project. Show me who owns each part, which tasks can run in parallel and what needs my approval.

When you're happy with the proposal, ask Codex to **attach this team**. Give a separate instruction to start work. In another project, ask **“Show my profiles”** to reuse a team. Profiles stay local. Parallel work requires a Codex client with subagent support.

## How A.R.I.A. saves tokens on long logs

The full log stays in your project. The agent gets a summary first and can request the exact lines it needs. That leaves more room in the conversation for code, requirements and team decisions.

| What we measured in 3.1.0 | Result |
|---|---|
| Total Codex input on five log tasks using indexed search compared with sending full logs in 3.0.0 | **28.14% fewer input tokens** · 200,455 → 144,044 |
| Text volume when replacing 40 synthetic command outputs with summaries | **99.50% fewer tokens in the output text** · all 120 explicitly marked error lines retained |

These measurements cover log handling. Results on mixed tasks varied with workload and caching. The percentages measure different things and cannot be added or used to predict the cost of running an agent team. [Method and examples](TOKENS.md) · [Results from 250 runs](BENCHMARK.md)

## Find one failure in 1.5 MB

From a source checkout, run this offline example with Node.js 20.12+ and Git. No API key, npm install or Codex account is needed.

```sh
node examples/context.mjs
```

![Example output. A lookup finds the order-42 failure. The saved log is marked stale when its source changes, then removed.](media/log-demo.gif)

The demo creates a temporary repository. It finds a single error among 500,000 successful lines and confirms that the saved copy has the expected hash. It then changes the original file and verifies that the old result becomes stale. [Read the example](examples/context.mjs)

## Try the plugin

[Download 3.3.0 Stable](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.3.0) · Windows x64 · macOS 13+ Universal · ZIP

Installation, upgrade and rollback were tested on Windows. The Mac build passed structural checks only. Installers are unsigned. Verify your download against SHA256SUMS.txt.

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

## What happens after a change

![Files are captured in a snapshot, checks produce reports, and review examines the evidence. Changed inputs require fresh checks.](media/flow-en.png)

Try `node examples/acceptance.mjs` to take a check from **needs_review** to **stale** and then **blocked**. Run `node examples/memory.mjs` to see how a changed file invalidates a checkpoint. Reviews through an external CLI require permission to share the selected sources. The owner decides whether to release.

## Join the project

[Contributing](CONTRIBUTING.md) · [Community conduct](CODE_OF_CONDUCT.md) · [Report a security issue](SECURITY.md) · [Changes](CHANGELOG.md)

[Apache License 2.0](LICENSE) · [Asemic Lab and trademark notice](NOTICE)
