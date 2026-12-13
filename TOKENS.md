[Overview](README.md) · [Русский](TOKENS.ru.md)

# How many tokens does A.R.I.A. save?

**[3.1.0 Stable verification](benchmarks/rc6/tokens-stable.json)**. We repeated the same test using the final plugin ZIP. The 40 synthetic outputs contained 2,189,295 tokens. The summaries contained 11,006 (−99.50%). The median reduction was 97.44%. 39 of 40 outputs shrank. The summaries retained all 120 explicitly marked error lines. Only the plugin instructions and checksums changed since RC6. Two RC6 runs and separate Codex session measurements follow.

Stable ZIP SHA-256 · `ac1c1323e1bd0548d0d8261e514fae9c6e1578ca9b747222bfbdd1cf08929278`

A failed build often leaves a developer looking for three things in thousands of lines of output — the exit code, the error and the surrounding evidence. The `run` command keeps the log locally and sends a summary to the conversation. You can ask for more lines when you need them. Each additional lookup uses tokens.

| Measurement | Baseline | A.R.I.A. 3.1.0 | Change |
|---|---:|---:|---:|
| Text of 40 command outputs, o200k_base tokens, RC6 | 2,189,295 | 10,997 | **−99.50%** |
| Total Codex input on five fixed log searches, vs 3.0.0 | 200,455 | 144,044 | **−28.14%** |
| Total Codex input on 50 mixed tasks, vs 3.0.0 | 2,022,494 | 2,011,893 | **−0.52%** |
| Uncached portion of that same input | 274,910 | 289,141 | **+5.18%** |

The first row counts strings before they reach a model. The other rows use Codex usage events from earlier 3.1.0 experiments. These percentages have different denominators. They cannot be combined or applied to a subscription bill.

## 1. What fits in a summary?

We generated 40 synthetic outputs spanning five formats and approximately 1 KiB to 1 MiB each, with three explicit errors per sample. We used the **published RC6 plugin ZIP** with SHA-256 `ca638d084db3219694fda725ad4f81c9abdc34aeac9ee3de84e498af7626e9ce`. On Windows with Node.js 26.13.1 we separately encoded each full stdout and its entire JSON summary including IDs, hashes, framing and newlines. We used js-tiktoken 1.0.21 with o200k_base. This local test makes no model calls. Clients can truncate tool output or tokenize it differently.

| Format | Full tokens | Summary tokens | Reduction |
|---|---:|---:|---:|
| Build | 428,767 | 1,988 | 99.54% |
| Audit | 265,363 | 2,185 | 99.18% |
| API responses | 493,889 | 2,461 | 99.50% |
| Tests | 451,225 | 2,077 | 99.54% |
| History | 550,051 | 2,286 | 99.58% |

**2,178,298 fewer tokens** across 40 separate outputs, calculated as 2,189,295 − 10,997. The percentage is `100 × (1 − 10,997 / 2,189,295)`. Large outputs dominate the total. The median reduction across individual outputs was **97.44%**. The aggregate reduction was 99.62% for the 30 samples of at least 10 KiB and 62.86% for the ten smaller samples.

- 39 of 40 outputs shrank. The short `audit-1024` grew from 206 to 280 tokens. If you already know the exact line, a simple filter can be cheaper.
- All 120 explicitly marked error lines and the exit codes survived. A bare `not ok` line can be absent from the error list. In a separate eight-error example the summary counted eight and displayed five. Keep the original for investigation.
- A repeat measured 10,980 summary tokens against the same 2,189,295. Each run generates new UUIDs whose token lengths vary. Both round to 99.50%. The separate byte count fell from 7,790,493 to 34,482 (−99.56%).

[Run one](benchmarks/rc6/tokens.json) · [Repeat](benchmarks/rc6/tokens2.json) · [Generator](benchmarks/rc6/output-volume.mjs) · [Counter](benchmarks/rc6/token-count.mjs)

## 2. Five log investigations in Codex

The same five questions asked for a build error code, request latency, a failed test count, an order discrepancy and a retry count. The 3.0.0 configuration passed the entire log. The 3.1.0 configuration indexed it and searched for a fixed keyword. This compares two workflows. Upgrading alone cannot guarantee the same result.

| Configuration | Correct | Input | Cached within input | Model output |
|---|---:|---:|---:|---:|
| Codex, whole log | 3/5 | 150,221 | 66,816 | 321 |
| A.R.I.A. 3.0.0, whole log | 3/5 | 200,455 | 112,896 | 396 |
| A.R.I.A. 3.1.0, index and search | 5/5 | 144,044 | 97,920 | 441 |
| Codex, known-line filter | 5/5 | 115,524 | 88,192 | 300 |

Compared with 3.0.0 the difference was **56,411 fewer input tokens**. Model output rose by 45 tokens. Median elapsed time including preparation rose from 8.874 to 9.552 seconds. Compared with Codex alone reading the full log the input saving was 4.11%. This small sample illustrates a specific workload. [All 30 runs including additional configurations](benchmarks/log-study.csv)

## 3. How does that compare with a broader workload?

The main study ran 250 Codex CLI 0.175.0 sessions using GPT-6.2-Sol, low. Five configurations each received 50 tasks across ten scenarios with five variants. All five scored 50/50. The model chose its own queries. Total input fell by 10,601 tokens versus 3.0.0. Module inventory fell from 325,152 to 300,962. Log tasks with model-selected searches rose from 191,252 to 203,634.

Cached input already counts toward the input total. Uncached input was `2,022,494 − 1,747,584 = 274,910` for 3.0.0 and `2,011,893 − 1,722,752 = 289,141` for 3.1.0. Model output rose from 4,731 to 4,759. **These results do not establish lower cost.** Pricing depends on each model’s cached, uncached and output rates.

[Full report](BENCHMARK.md) · [250 measurements](benchmarks/results.csv) · [Scoring and methodology](benchmarks/README.md)

## Reproduce the counts

From the repository root with Git and Node.js 24+, install the counter’s dependencies and run these commands. The counter creates temporary repositories and writes a new output file. The report and pair scripts recalculate results from the published CSV.

```sh
npm ci --ignore-scripts --prefix benchmarks/rc6
node benchmarks/rc6/token-count.mjs . my-count.json
node benchmarks/report.mjs
node benchmarks/pairs.mjs
```

For your own workload use identical tasks, repository snapshots and model settings. Include all follow-up searches, verify the answers and compare input, cached input and output separately. Run `node examples/context.mjs` to see how A.R.I.A. locates an error and checks the source for changes.
