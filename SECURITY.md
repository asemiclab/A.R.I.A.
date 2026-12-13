# Security and privacy

## Reporting an issue

Please avoid posting sensitive details in public issues, discussions, pull requests and screenshots. If the repository offers **Security → Report a vulnerability**, use that private channel. Otherwise ask the maintainers for a secure contact in a public issue with no technical details or identifying data. Do not send live secrets.

Include the ARIA version, client and OS, a minimal reproduction with dummy data, impact and any known mitigation. Current testing focuses on Windows and Codex. The local candidate has no guaranteed response time or long-term support policy.

## What stays on disk

| Location | Contents |
| --- | --- |
| `docs/aria/memory/` | Project decisions, confirmations and task history. Some entries include user and session identifiers. |
| `.aria/acceptance/` | Hash-linked checks, reports, summaries, review findings and manual observations. |
| `.aria/context/` | Plaintext command output and metadata for retained logs. |
| Codex profile | Project bindings and the installed plugin. |

Use `lookup` for one read without retention. Only capture data approved for local storage. Masking catches some common keys and cannot guarantee removal of secrets. Access controls, backups and Git exclusions are the operator's responsibility. Cleanup runs on later writes. `purge` removes local log copies only. Copies in backups, other journals and model transcripts may remain.

## Trust boundaries

- Inspect hook commands and implementation before trusting an install or upgrade. Share IDs only with the intended project. A matching hash is an integrity check, not a signature.
- Commands in a contract, `run` and `batch` execute as the current user. Review the executable and all arguments. Keep host restrictions enabled. No tool output can authorize another action.
- Review packets contain the selected source files, requirements, measurements and findings. An external CLI may send that material to its provider. Get permission first. A local demo needs no external review.
- Keep the raw log when troubleshooting a clipped summary. Inspect exit status and the structured report before relying on a check.
