# Install A.R.I.A. for Codex

[Overview](README.md) · [Русский](INSTALL.ru.md) · [Local demos](examples/) · [Stable release](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.0.0)

Use Git, Node.js 20.12+ and a Codex CLI with plugin support. The demos only require Git and Node.js. The supported workflow here is Codex App and CLI. The package also includes a Claude Code manifest. Live compatibility with other clients was outside this release check.

## First install

Use the profile that Codex App opens. The tag pins the plugin to the tested release.

```sh
codex plugin marketplace add https://github.com/asemiclab/A.R.I.A..git --ref v3.0.0
codex plugin add aria@aria-dev
codex plugin list
```

Check the installed version and [hook configuration](skills/using-aria/scripts/codex-hooks.json). Review the commands before granting trust and start a fresh chat after enabling them.

| Hook | What it does |
|---|---|
| `SessionStart` | Reads a compact summary from the current Git project. |
| `UserPromptSubmit` | Can select one nested Git repository named in backticks and suggest a relevant skill. |
| `PreToolUse` | Adds a scoped checkpoint summary to a local `create_thread` request when the project binding matches. |

## Check project memory

![Save a checkpoint, change an input file and check the status in a new chat.](examples/aria-memory.png)

A fresh repository starts empty. After a real check, ask Codex to record the stage, the evidence files and the next step. For example, use the following prompt only after you have verified the setup yourself.

> Save a project memory checkpoint T1 for the setup topic. I checked the commands in README.md. Track that file and record “verify upgrades” as the next step.

Edit the tracked README. Open another chat in that Git project. Ask which task IDs and statuses were present at startup, before using tools. Compare that answer with the CLI from your project root. In PowerShell, with the default cache layout, use the commands below.

```powershell
$codexHome = if ($env:CODEX_HOME) { $env:CODEX_HOME } else { Join-Path $HOME '.codex' }
$plugin = Join-Path $codexHome 'plugins/cache/aria-dev/aria/3.0.0'
$memory = Join-Path $plugin 'skills/using-aria/scripts/memory.mjs'
node $memory context --summary
node $memory resume T1
```

A changed checkpoint returns `stale` and exit code 2. Inspect `changed` and `changedDecisions`. Verify the affected work before saving a new checkpoint. The summary alone cannot approve an export format or a release. [Decision checks in code](examples/memory.mjs)

## Delegate to a local chat

In Codex App, start at the Git root. Ask Codex to match the local project ID with its working directory using `list_projects`. The project ID differs from a chat ID. If the match is ambiguous, stop and resolve it. With the verified ID in `$projectId`, run the following in the same profile and shell as above.

```powershell
$hook = Join-Path $plugin 'skills/using-aria/scripts/codex-memory.mjs'
node $hook --bind $projectId
node $hook --status
```

This binds the root only. For a workspace containing separate Git repositories, supply the approved relative folders as additional arguments at bind time. Use `node $hook --unbind` from the same directory to remove a binding. Review any existing binding before replacing it.

Open a fresh parent chat. Ask it to create a local child chat in the bound project. For a nested repository, specify a single relative path in backticks. The handoff contains record types, IDs, revisions and statuses. Several possible destinations can suppress the summary. Before acting, run `context` and `resume` again. [Full project memory reference in Russian](skills/using-aria/references/project-memory.md)

## Check a change

Run `node examples/acceptance.mjs` from the repository clone for an offline example. In a real project, agree on the requirements, affected files, measurement commands and any manual checks. Review the commands before execution. They run with your account permissions.

- `plan` records the contract. `check` runs the declared commands and ties the evidence to a snapshot.
- `review` sends the agreed files, requirements, measurements and open findings to a separate CLI reviewer. It uses model quota. Review the scope, remove secrets and obtain the owner’s approval first.
- `observe` records an actual human observation on the matching snapshot. `status` checks freshness. `history` shows the sequence of events.

Use `node "$plugin/skills/verification-before-completion/scripts/acceptance.mjs" --help` for the syntax. [Full contract example in Russian](skills/verification-before-completion/references/acceptance.md)

## ZIP install

Download [aria-3.0.0.zip](https://github.com/asemiclab/A.R.I.A./releases/download/v3.0.0/aria-3.0.0.zip) and its [SHA-256 file](https://github.com/asemiclab/A.R.I.A./releases/download/v3.0.0/aria-3.0.0.zip.sha256). GitHub’s automatic source archives have a different layout. This PowerShell example uses a separate trial profile and an unused destination.

```powershell
$expected = '085fcb9d3a4d6f88e2e81659e66fdfec80908afc9574bc2373f4a63fa978bf6d'
if ((Get-FileHash ./aria-3.0.0.zip -Algorithm SHA256).Hash -ne $expected) { throw 'SHA-256 mismatch' }
$destination = Join-Path $HOME 'aria-3.0.0'
if (Test-Path $destination) { throw 'Choose an empty destination' }
Expand-Archive ./aria-3.0.0.zip -DestinationPath $destination
$env:CODEX_HOME = Join-Path $HOME '.codex-aria3-trial'
codex plugin marketplace add $destination
codex plugin add aria@aria-dev
codex plugin list
```

Keep the extracted directory in place. The trial profile may need a separate sign-in. Close the trial terminal to return to the original profile. To reproduce the release package, build a clean checkout of `v3.0.0` with PowerShell 7.2+ and `pwsh -NoProfile -File scripts/package-local.ps1`. The README in `main` has since changed and is included in local builds.

## Upgrade and rollback

Save the current source URL and revision, `config.toml` and `aria-projects` bindings first. If `aria-dev` points to an earlier A.R.I.A. release, run `codex plugin marketplace remove aria-dev` and repeat the pinned installation with the intended tag. Check the version and hook trust in a fresh chat. To roll back, repeat with the saved source and revision. Project journals stay in the working repository.

## The 15 skills

| Skill | Use it to |
|---|---|
| [using-aria](skills/using-aria/SKILL.md) | Resume work and check previous decisions. |
| [brainstorming](skills/brainstorming/SKILL.md) | Clarify requirements and choices that need approval. |
| [writing-plans](skills/writing-plans/SKILL.md) | Map requirements to steps, dependencies and checks. |
| [executing-plans](skills/executing-plans/SKILL.md) | Run a plan and revisit affected checks after edits. |
| [test-driven-development](skills/test-driven-development/SKILL.md) | Show that a test catches the original defect. |
| [systematic-debugging](skills/systematic-debugging/SKILL.md) | Reproduce and isolate a failure. |
| [requesting-code-review](skills/requesting-code-review/SKILL.md) | Define the scope and evidence for independent review. |
| [receiving-code-review](skills/receiving-code-review/SKILL.md) | Verify findings and record how each was handled. |
| [verification-before-completion](skills/verification-before-completion/SKILL.md) | Check technical readiness on the current snapshot. |
| [subagent-driven-development](skills/subagent-driven-development/SKILL.md) | Define one bounded assignment and inspect the result. |
| [dispatching-parallel-agents](skills/dispatching-parallel-agents/SKILL.md) | Detect overlapping write scopes before parallel work. |
| [using-git-worktrees](skills/using-git-worktrees/SKILL.md) | Isolate a change without switching the active checkout. |
| [finishing-a-development-branch](skills/finishing-a-development-branch/SKILL.md) | Decide how to integrate or preserve work. |
| [writing-skills](skills/writing-skills/SKILL.md) | Check activation and examples for a new skill. |
| [diagnosing-aria](skills/diagnosing-aria/SKILL.md) | Investigate session failures and token use. |

Review local records before publishing them. They may contain user and session identifiers. Treat the local journal as part of a trusted working copy. Anyone with write access to it can modify it.
