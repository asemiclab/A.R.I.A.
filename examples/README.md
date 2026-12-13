# Three offline demos

Run from the root of the source tree with Node.js 20.12+ and Git on PATH. These scripts create temporary repositories and invoke the packaged commands. No account or model is required.

| Command | What it verifies |
| --- | --- |
| `node examples/context.mjs` | Finds one error in 1,500,033 bytes, checks the digest and detects a change before purging the saved log. |
| `node examples/acceptance.mjs` | A passing check still needs review. Editing the input makes the result stale. A fresh check exposes a broken empty sum. |
| `node examples/memory.mjs` | A checkpoint turns stale when stock changes from 77 to 79. A format change conflicts with a recorded decision. |

[Overview](../README.md) · [Русский](../README.ru.md) · [How checks work](../ARCHITECTURE.md)
