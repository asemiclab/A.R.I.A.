# Contributing to ARIA

[Overview](README.md) · [Code of conduct](CODE_OF_CONDUCT.md) · [Security](SECURITY.md)

A small, reproducible failure is a useful contribution. For example, show a task that still reports a valid checkpoint after a file changes. Use invented project names and data. For sensitive reports use the [private reporting guidance](SECURITY.md).

## Before a pull request

1. Explain the behavior you want, the inputs and the expected outcome. Propose a design in an issue before making a broad format or permission change.
2. Work in a separate branch. Keep changes scoped. Include a test that fails on the previous implementation. Use a disposable Git repository for checks that create files.
3. Run the tests on Windows with Git and Node.js 24+ from the root of your checkout. The runtime has no npm dependencies.

```sh
npm test
node examples/context.mjs
node examples/memory.mjs
node examples/acceptance.mjs
node benchmarks/report.mjs
```

The backward-compatibility check needs an extracted 2.4.0 package at `ARIA_PREVIOUS`. It is skipped without that fixture. State the number of skipped tests and your client versions. The benchmark report reads existing measurements offline. It does not start paid model sessions.

4. For runtime changes update the package allowlist, docs and affected checks. Run `pwsh -NoProfile -File scripts/package-local.ps1 -OutputDirectory dist/check-1` in a fresh directory. Compare two builds and verify the checksum manifest.
5. Describe behavior, limitations and tests in your pull request. Never commit `.aria/`, local session records, access credentials, private user data or generated build folders.

Contribute only material you have the right to submit under [Apache-2.0](LICENSE). Identify the origin and license of third-party material. Keep product names and trademarks distinct from your own branding.

## Benchmark contributions

Submit a reproducible case and a scoring rule together. Include a plausible incorrect answer that must fail. Report errors, misses, repeat reads, timing and token counts. Separate provider outages from model failures. Redact examples before sharing.
