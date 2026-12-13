[Token savings across three experiments](TOKENS.md)

[Overview](README.md) · [Русский](BENCHMARK.ru.md) · [CSV](benchmarks/results.csv) · [Answers](benchmarks/answers.json) · [Reproduce](benchmarks/README.md)

# ARIA 3.1.0 across 250 Codex runs

**All five configurations solved 50 of 50 tasks each.** Compared with ARIA 3.0.0, the new version used 10,601 fewer input tokens (−0.52%). Uncached input rose from 274,910 to 289,141 (+5.18%). These results establish no general cost, accuracy or speed advantage.

![Input and time across 50 tasks per configuration](media/benchmark-en.png)

## Token use and tool calls

Totals per 50 runs. Cached input is included once in input. Payload measures UTF-8 bytes returned by the tool before client processing.

| Configuration | Input | Cached | Output | Bytes | Calls |
|---|---:|---:|---:|---:|---:|
| Codex | 1 995 797 | 1 689 856 | 4 776 | 203 838 | 87 |
| Superpowers 7.0.2 | 2 341 365 | 1 949 568 | 5 119 | 338 018 | 74 |
| Context Mode 2.2.17 | 2 017 089 | 1 637 504 | 5 016 | 774 465 | 76 |
| ARIA 3.0.0 | 2 022 494 | 1 747 584 | 4 731 | 77 548 | 77 |
| **ARIA 3.1.0** | **2 011 893** | **1 722 752** | **4 759** | **79 339** | **76** |

The module inventory used 300,962 input tokens, down from 325,152. Large logs used 203,634, up from 191,252. The model chose the queries. No exact query repeated within a run. Distinct queries could still retrieve overlapping text.

## Elapsed time

| Configuration | Median, ms | Runs with recovered errors | Remaining median, ms |
|---|---:|---:|---:|
| Codex | 10 440.5 | 11 | 9 601 |
| Superpowers | 10 611 | 7 | 10 088 |
| Context Mode | 11 695.5 | 12 | 10 420 |
| ARIA 3.0.0 | 11 581 | 12 | 10 964 |
| **ARIA 3.1.0** | **10 473.5** | **12** | **10 050.5** |

Timing includes setup, CLI startup, model work, tools and retries. 54 completed runs logged errors including HTTP 429. The group median fell 9.56% for 3.1.0, yet it finished faster in only 24 of 50 matched pairs. The median paired difference (3.1.0 minus 3.0.0) was +103.5 ms. Across the 36 pairs with no error events it was −149.5 ms. Cache state, concurrency and network conditions affect timing.

## Code verification

Each configuration achieved the same scores.

- Feature, fix and refactor expressions passed 2,430 of 2,430 value checks. A restricted expression evaluator checks 162 input pairs per task.
- Generated tests detected 20 of 20 behavior mutations, four per variant.
- All 15 defects and 15 release blockers were identified. No false positives or incorrect release approvals occurred.
- Four additional tasks covered log reading, handler lookup in a module inventory, decision recovery from records and a stock checkpoint.

## Protocol and limitations

13 Dec 2026 · Windows · Codex CLI 0.175.0 · GPT-6.2-Sol (low) · Node.js 26.13.1

Ten synthetic scenarios, five variants each, five configurations. Sessions had one read tool. The model chose whole-file reads or keywords. ARIA and Superpowers each received one relevant SKILL.md. Keyword retrieval used lookup for 3.1.0, ctx_index and ctx_search for Context Mode on the final four scenarios, and literal line filtering in the remaining configurations. Both ARIA versions also wrote and read an actual checkpoint for the resume task. Every configuration had access to saved and current values.

Five workers ran concurrently with installed plugins, shell and hooks disabled. The module inventory is one 3,500-line file. Retained records simulate compaction. The exercise does not measure work in unfamiliar repositories with unrestricted tools, live delegation, conversational quality or general code review coverage. Every configuration reached the scoring ceiling.

## Separate five-log study

With predefined keywords, moving from full logs in 3.0.0 to index + search in 3.1.0 reduced tool payload from 229,958 to 5,456 bytes (−97.6%) and input from 200,455 to 144,044 tokens (−28.1%). Correct answers rose from 3/5 to 5/5. Median time increased from 8.874 to 9.552 s. A literal filter with the known keyword also solved 5/5 in 7.124 s. These measurements are separate from the 250 runs above. [All 30 measurements including the additional lookup series](benchmarks/log-study.csv)
