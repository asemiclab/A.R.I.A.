# Try A.R.I.A. locally

Run these commands from the root of a clone of the main branch. You need Git and Node.js 20.12+.

```sh
node examples/acceptance.mjs
node examples/memory.mjs
node examples/compare.mjs
```

- **Acceptance** tests an empty sum, breaks the implementation, then checks whether the old result still applies. The final status should be `blocked`.
- **Memory** changes an input file and checks a proposed change to an approved export format. Expect `ready`, `stale` and `conflict`. Add `--ru` for Russian output.
- **Comparison** recalculates scores and token totals from 225 recorded sessions. It does not run any models.

The first two demos use disposable Git repositories and remove them when finished. No Codex account, package installation or server is needed.

[Back to A.R.I.A.](../README.md)
