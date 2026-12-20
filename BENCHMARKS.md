# Local benchmarks · RoCore 0.1.0

This release includes three reproducible experiments. The results describe a generated Luau project and synthetic workloads in a standalone Luau VM. No Claude API calls, live Roblox servers or Studio rendering sessions were used.

[Raw project measurements](bench/local-010.json) · [Raw Luau measurements](bench/kit-010.json) · [Fixture](examples/README.md)

## 1. Reviewing a project with and without RoCore

The task is to inspect every `GetDescendants` call that runs each frame. The generator creates 1,000 modules (1,032,815 source bytes). Exactly 100 contain the call. Of those, 80 invoke the helper once and 20 attach it to Heartbeat. The test asserts the exact flagged file list.

| Local method | Result on this corpus |
| --- | ---: |
| Keyword search without RoCore | 100 matching modules |
| RoCore call analysis | 20 of 20 repeated sites |
| One-time calls incorrectly marked repeated | 0 of 80 |
| Full review, empty parse cache, median of seven | 353.50 ms |
| Full review, 1,000 cached parses, median of seven | 158.53 ms |

The benchmark uses Node.js v24.22.3 on Linux x64. Both timed paths enumerate, read and hash the files, resolve calls and produce a text result. The first path clears the parser cache before every run. The second keeps it. The medians exclude Node startup, corpus generation, model latency and report writing. The filesystem may already be warm. The generated examples cover one rule shape. These results cannot establish precision on an arbitrary game.

### Context volume

The estimate is `ceil(character count / 4)`. It approximates how much text could enter a model context. It does not measure a tokenizer, an actual model session or a bill. Opus and Sonnet are names for two RoCore output modes.

| Material provided for review | Estimated tokens |
| --- | ---: |
| Without plugin, every file and path | 264,954 |
| Without plugin, only 100 matching lines and paths | 1,725 |
| Without plugin, all 100 matching files and paths | 28,593 |
| RoCore Opus, first nine findings | 505 |
| RoCore Sonnet, first four findings | 145 |
| RoCore Opus, all pages, catalog, optimization instructions and 20 complete flagged files | 8,670 |
| RoCore Sonnet, same coverage | 8,231 |

Compared with reading all keyword-matched files, the two complete RoCore workflows reduce the estimated input by **69.7%** and **71.2%** on this task. The total includes 968 estimated tokens for the serialized tool catalog, 641 for the optimization skill, 5,904 for the selected files and 1,157 or 718 for all finding pages. It excludes user prompts, other skills, protocol wrappers, assistant messages, additional code reads, edits and retests.

A keyword-only result is smaller than either complete workflow. Here it does not show how the helper is invoked. A capable developer or model could request narrower excerpts or use other local tools. No universal savings percentage follows from this benchmark.

## 2. Luau workloads with and without kit modules

Tests use the official standalone Luau 0.680 CLI built locally in release mode, commit `e190754565fd9aae95d81007902fe184193b0689`, with `-O2`. The comparison uses in-memory tables and mock services. Installing the plugin alone does not change game performance. Each measured variant explicitly integrates the indicated module.

| Workload | Simple implementation | With RoCore kit |
| --- | ---: | ---: |
| Select 100 marked objects among 10,000 over 600 passes | 56.2649 ms | 2.7379 ms with TagIndex |
| Factory calls for 60 bursts of ten disposable tables | 600 | 10 with Pool |
| Cosmetic callbacks over 600 steps at 60 Hz | 600 | 100 at 10 Hz with Cadence |
| Jobs started in the busiest step of a 600-job burst | 600 if drained immediately | 12 with FrameQueue, 50 steps total |

The selection benchmark alternates execution order over nine rounds after warming each method once. The figures are median **total time for 600 passes**. Each variant produced the same checksum of 303,000,000. The linear approach checks six million entries and the index visits 60,000. The observed ratio is about 20.55× for this specific query. Index construction, tag churn, engine calls, rendering, allocation by GetDescendants and the cost of tagging are outside the timed region.

Pool counts only calls to the test factory. It retains objects between bursts. Cadence deliberately accepts less frequent visual updates. FrameQueue uses a 12-job cap and a generous time allowance so the job cap dominates. Deferring the final job increases its latency. None of these counts measures FPS, memory in MB or bytes sent.

## 3. Beacon Island before and after a radar change

The original static review contains **10 findings** (4 high, 5 medium, 1 low). Replacing the two radar scripts and integrating Scope, TagIndex and Cadence leaves **7** (2 high, 4 medium, 1 low). Three previous sites are no longer flagged. No new sites appear. The revised callback goes through a timer, so the analyzer alone cannot establish what it now does.

The Luau replay separately executes both radar clients with mocked Roblox services. At 60 steps per second for 600 steps, a nearby beacon enters and leaves. The HUD selects the same target at all **100 shared observation points**. Cosmetic sends drop from **600 to 100** and no extra send occurs on the revised Heartbeat after teardown. The lower cadence can add latency between observations. The mock records method calls and does not transmit packets.

Both JSON timing files in `examples/captures/` are invented test data. They exercise percentile math, chart rendering and comparisons. They are unrelated to the performance of the two radar implementations. A real device and a controlled Studio playtest are required for an FPS result.

## Reproduce

From the repository root with Node.js 20+ and the Luau executable available on PATH or via `LUAU_BIN`, run

```sh
npm ci
npm test
npm run test:luau
npm run bench
npm run bench:luau
npm run demo
```

The Node suite covers all 25 rules, benign controls, cross-module resolution, cache invalidation, CLI and MCP process behavior, local write boundaries, reversible edits, timing validation, gate decisions and offline filter behavior. The Luau harness runs the five modules, both generated probes and the radar clients against mocks. Re-running benchmarks updates the two JSON files. Timings depend on the machine and other local activity.
