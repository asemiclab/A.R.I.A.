# ARIA changes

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
