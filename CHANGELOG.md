# A.R.I.A. changes

## [3.3.1 Stable](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.3.1)

- Launch a project team with a short request in local Codex Desktop.
- Match roles to the plan, open named chats and deliver ready assignments.
- Reuse existing assignments on resume and handle rework after a reviewer requests changes.

## [3.3.0 Stable](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.3.0)

- Identify the manager and open a named project chat for each agent.
- Keep follow-up work tied to the same chat ID and reconcile interrupted delivery.
- Recover a completed run after interrupted acceptance or CSV synchronization.

## [3.2.0 Stable](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.2.0)

- Coordinate Codex agents with 11 roles, dependency checks, resource reservations and independent review.
- Reuse local, versioned team profiles across projects. Personal profiles are excluded from release files.
- Passed 30 orchestration checks and 158 tests from the packaged ZIP. Windows installation, update and rollback verified. The unsigned macOS Universal build passed structural checks only.

## 3.1.0 Stable

- Promoted the RC6 plugin code with updated installation instructions. Added a verified upgrade path from the previous 3.1.0 build. The Windows wizard recognizes the original RC6 setup executable.
- Pinned the 110-file legacy compatibility fixture before executing it. Passed 127 tests in the unpacked ZIP and 3 measurement controls.
- [Stable token measurements](benchmarks/rc6/tokens-stable.json) · [English](TOKENS.md) · [Русский](TOKENS.ru.md). The unsigned macOS archive has structural verification only.

## 3.1.0 RC6

- Windows x64 and macOS Universal installers with a local setup wizard, dependency checks and rollback. Windows installation tested. Native Mac verification pending.
- Dotted A.R.I.A. display name and a dedicated icon. Fixed concurrent log retention. Hook trust remains under user control.
- [Token savings and counter](TOKENS.md) · [Экономия токенов](TOKENS.ru.md)

- Capture verbose checks up to 16 MiB while retaining a separate 1 MiB report limit. Preserve command failures and reject reports with a mismatched verification ID.
- Read a file once with `lookup` or retain it for search, integrity checks and explicit removal. Inspect a current task log by its check ID. Query the evidence again after edits.
- Restore recent log IDs when a resumed session supplies matching identifiers. Explicit local handoffs can carry one ID and digest without including the raw log.
- Compare complete Codex usage events with cached input counted once. Report missing data instead of treating it as zero.
- Add an offline log demo, public measurement tables and a reproducible scoring harness. See [measurements and limitations](BENCHMARK.md).

## 3.0.0

Introduced the independent Asemic Lab plugin with 15 development skills, project-scoped decisions, checkpoint recovery and evidence-based review. [Published 3.0.0 release](https://github.com/asemiclab/A.R.I.A./releases/tag/v3.0.0).
