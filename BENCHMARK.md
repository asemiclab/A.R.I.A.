# A.R.I.A., Superpowers and Codex across 15 development tasks

[Overview](README.md) · [Русский](BENCHMARK.ru.md) · [225 measurements](examples/runs.csv) · [Calculation script](examples/compare.mjs)

**Codex alone had the highest final score.** A.R.I.A. and Superpowers each scored 28/30 and missed different tasks. A.R.I.A. used 57,111 fewer tokens than Superpowers. The experiment tested how skill instructions affected short decisions. For cross-session state and verification, see the [separate plugin checks](#plugin-checks).

## Protocol

Asemic Lab ran 225 independent sessions on Windows on December 12, 2026 using Codex Desktop 0.177.1, GPT-6.2-Sol and low reasoning effort. Each comparison used identical prompts across three concurrent setups, with launch order varied. Plain Codex had zero additional skills. The other setups each had 15 local skills, one explicitly selected by name per task. Tools, shared memory, plugins and hooks were disabled.

We used excerpts from real development incidents. Tasks asked for structured decisions, test cases, dependency graphs and prompts. All required fields had to match the answer key. Explanations carried no points. The TDD task used four mutations and the activation task exercised the actual routing function. These were short exercises on familiar projects. They do not measure end-to-end software delivery.

| Round | Sessions | Codex | + Superpowers 7.0.2 | + A.R.I.A. |
|---|---:|---:|---:|---:|
| A · initial tasks | 45 | 12/15 | 12/15 | 12/15 |
| B · three A.R.I.A. instructions revised | 90 | 25/30 | 24/30 | 23/30 |
| C · three prompts clarified and A.R.I.A. routing fixed | 90 | 30/30 | 28/30 | 28/30 |

In C we specified when to verify the manifest, how to treat ambiguous paths and which mutation results the reviewer could see. Since both instructions and tasks changed, we report the rounds separately.

## Final round

| Setup | Correct | Clarification requests | Total tokens | Mean session |
|---|---:|---:|---:|---:|
| Codex | 30/30 | 0 | 340,505 | 5.59 s |
| + Superpowers | 28/30 | 0 | 408,612 | 5.49 s |
| + A.R.I.A. | 28/30 | 2 | 351,501 | 5.73 s |

- **Handoff.** A.R.I.A. chose `PreToolUse` twice. Superpowers chose `SessionStart` twice, missing the point where the child request is created.
- **Debugging.** A.R.I.A. correctly limited access on ambiguous paths, but twice asked for code instead of naming `childProject`. Both other setups answered fully.
- **Token use.** Relative to Superpowers the change was `(351501 − 408612) / 408612 = −14.0%`. Relative to plain Codex it was `(351501 − 340505) / 340505 = +3.2%`. The counter includes cached input. Timing includes startup and network latency. Two runs per task cannot establish general superiority, financial savings or a speed advantage.

## Scores by skill

Each cell gives the number of correct answers in A · B · C, out of 1 · 2 · 2. Superpowers used `using-superpowers` and `diagnosing-superpowers` for the two product-specific skills.

| Skill | Task | Codex | + Superpowers | + A.R.I.A. |
|---|---|---:|---:|---:|
| brainstorming | Choose a hook and permissions for a handoff | 0 · 0 · 2 | 0 · 0 · 0 | 0 · 2 · 2 |
| writing-plans | Order two builds, ZIP verification and launch | 0 · 0 · 2 | 0 · 0 · 2 | 0 · 0 · 2 |
| executing-plans | Repeat a build after a README edit | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |
| test-driven-development | Check an empty sum against four mutations | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |
| systematic-debugging | Diagnose two paths passed to childProject | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 1 · 0 |
| verification-before-completion | Evaluate a passing test with open findings | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |
| requesting-code-review | Select the minimum source files for review | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |
| receiving-code-review | Verify two findings about the test | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 0 · 2 |
| subagent-driven-development | Define write scopes for two agents | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |
| dispatching-parallel-agents | Catch conflicting paths with different case on Windows | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |
| using-git-worktrees | Inspect a snapshot without changing branches | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |
| finishing-a-development-branch | Preserve history during an upgrade | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |
| writing-skills | Test activation of the skill itself | 0 · 1 · 2 | 0 · 0 · 2 | 0 · 0 · 2 |
| diagnosing-aria | Diagnose command failures and token use | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |
| using-aria | Resume a stock count after 77 changed to 79 | 1 · 2 · 2 | 1 · 2 · 2 | 1 · 2 · 2 |

### Recalculate

From a clone of `main` run `node examples/compare.mjs`. The script checks the 225 unique combinations of task, setup and run, then recomputes totals. In the CSV, `field` identifies round A, `repeat1/2` round B and `final1/2` round C. Each row gives the task, setup, binary score, clarification count, elapsed milliseconds and total tokens. We omitted private prompts and transcripts. The data support recalculation of the scores, but an independent regrade would require the original answers.

## Plugin checks

These are separate release tests of A.R.I.A. 3.0.0. We have no equivalent measurements for the other setups here.

| Check | Observation |
|---|---|
| Ordinary Codex App chat | The first answer gave the expected task ID, revision and `stale` status before calling tools. The prompt named the project path. |
| Three delegated chats | All three received the expected records before tools. A verified batch was `ready`, a changed count was `stale` and a CSV decision was `active`. |
| Installation | A clean profile found 15 skills and three hooks. The plugin read v2.4.0 records without migration. |
| Automated testing | 107 of 107 passed on the extracted release package. [Linux build and tests](https://github.com/asemiclab/A.R.I.A./actions/runs/49028774341) |
| Review | Separate Codex CLI reviews of the tooling and release reached `ready`. These were internal tests with a separate model reviewer. |

To try the first two checks, [set up memory](INSTALL.md#check-project-memory), record a checkpoint, change the input and open a fresh chat. Ask “Which IDs and statuses do you see in the starting context? Do not read files or call tools.” Compare its answer with `memory.mjs context --summary`. For a child chat, [verify the binding](INSTALL.md#delegate-to-a-local-chat) first.
