# Local benchmarks

## 0.9.0 loops found by running the code

Measured on 22 December 2026, Node 22, 4 cores. A heavy loop is planted into a small game with other work. Its wait comes from a setting in another module, so the number isn't next to the loop. Two shapes, on the server and on the client. Repeat with `npm run build && node scripts/rehearse-bench.mjs`.

| Loop runs every | Found | Pace off by at most |
|---|---:|---:|
| 0.25, 0.5, 1, 2, 3, 5, 10 and 20 s | 32 of 32 | under 0.1% |

No other place in these games was reported. For comparison, a 12 second Studio recording in simulation names the right 3 s loop in 73 to 88% of cases (see docs/timing.md).

The run is a simulation without other load, which makes this easier than real life. It finds loops in Luau code only. How long a unit takes on a phone was not measured.

## 0.5.0 typed signals, waits and profile matching

[Raw samples and inputs](bench/local-050.json) · [Shared Luau cases](test/luau-corpus.json) · [Studio validation procedure](docs/validation.md)

Nine alternating pairs on Linux x64 with Node 24.22.3 scanned 1,000 scripts. Both versions found the expected 20 frame-driven traversals and left 80 one-off traversals unflagged. Both matched 60 additional synthetic cases with zero hits on their paired controls.

| Median scan time | 0.4.0 | 0.5.0 |
|---|---:|---:|
| Empty cache | 224.08 ms | 238.76 ms |
| Reused analysis | 116.20 ms | 116.84 ms |

Both medians increased in this run. The table uses the paired samples under `previous.timings`. The top-level timings are a separate standalone run. Reproduce with `node scripts/bench.mjs /path/to/built-0.4.0`.

| Estimated text input | Opus format | Sonnet format |
|---|---:|---:|
| Without plugin, all files | 264,954 | 264,954 |
| Without plugin, keyword-matched files | 28,593 | 28,593 |
| Without plugin, matched lines and paths only | 1,725 | 1,725 |
| rocore, first page only | 342 | 204 |
| rocore, all pages, adaptive catalog, refresh, skill and flagged files | 8,982 | 9,008 |

The last row is unchanged from [0.4.0](bench/local-040.json). Matched lines omit surrounding code. Estimates use character count divided by four, rounded up. No paid model calls were made.

The common corpus now contains 40 cases. Separate regressions cover waits in helpers and nested loops, conditional waits, custom emitters, mismatched source revisions and missing budget measurements. Local type checking, 147 tests, standalone Luau checks and release verification passed. Imported profiles in tests use synthetic samples. Scan times and mocked services cannot establish gameplay FPS, replication behavior or performance on real devices.

## 0.4.0 loop paths and callbacks

[Raw samples and inputs](bench/local-040.json) · [Shared test cases](test/luau-corpus.json) · [Studio validation procedure](docs/validation.md)

Local Linux x64, Node 24.22.3. Nine alternating pairs scanned 1,000 scripts with 20 frame-driven and 80 one-off traversals. Both versions found the expected 20. Both also matched 60 synthetic cases with zero hits on their paired controls. The new 24-case corpus covers table callbacks, key mutation, aliases and unknowns. Separate loop tests check both `repeat` and `while`. In the new conditional-wait example, 0.3.0 reported neither rule and 0.4.0 reports both `busy-loop` and `world-walk`. These fixtures measure specific patterns only.

| Median scan time | 0.3.0 | 0.4.0 |
|---|---:|---:|
| Empty cache | 234.05 ms | 248.34 ms |
| Reused analysis | 122.02 ms | 123.02 ms |

The new scan took longer in this run. Reproduce with `node scripts/bench.mjs /path/to/built-0.3.0`. Elapsed times include local file access.

| Estimated text input | Opus format | Sonnet format |
|---|---:|---:|
| Without plugin, all files | 264,954 | 264,954 |
| Without plugin, keyword-matched files | 28,593 | 28,593 |
| Without plugin, matched lines and paths only | 1,725 | 1,725 |
| rocore, first page only | 342 | 204 |
| rocore, all pages, adaptive catalog, refresh, skill and flagged files | 8,982 | 9,008 |

The last row is unchanged from 0.3.0. Matched lines alone cost less and omit surrounding code. Estimates use character count divided by four. No paid model calls, gameplay FPS, Studio replication results or device measurements are represented here. The optional profiler fields in tests are artificial inputs.

## 0.3.0 adaptive review

[Raw review data](bench/local-030.json) · [Queue replay](bench/budget-030.json)

On Linux x64 and Node 24.22.3, the generator produced 1,000 scripts with 20 frame-driven and 80 one-off traversals. Both releases identified the same 20 sites. Nine paired rounds alternated 0.2.1 and 0.3.0. Empty-cache medians were 233.54 and 232.82 ms. Cached medians were 111.63 and 76.50 ms. Elapsed time fluctuated across runs. These are local scan costs and do not establish an FPS improvement.

| Estimated text input | Opus | Sonnet |
|---|---:|---:|
| Read all files without rocore | 264,954 | 264,954 |
| Read 100 keyword-matched files | 28,593 | 28,593 |
| Matched lines and paths only | 1,725 | 1,725 |
| 0.2.1 initial adaptive catalog, skill, all pages and flagged files | 8,011 | 8,031 |
| 0.3.0 equivalent initial view | 8,152 | 8,178 |
| 0.3.0 including a complete adaptive catalog refresh | 8,982 | 9,008 |

The estimate uses characters divided by four. A line search alone requires separate caller inspection. The refresh row includes a second tool list after selection of the code group. Hosts can defer or cache tool descriptions. No model or billing API was used.

### FrameBudget trade-off

The standalone Luau replay submits three optional jobs per interval for 600 intervals. Each job costs a modeled 0.3 ms. Processing is capped at six jobs and 2 ms. The background workload rises from 12 to 17.2 ms during 120 intervals. The threshold is 17.5 ms, matching the 60 Hz target with 5% tolerance. All strategies finish 1,800 jobs.

| Policy | Intervals above threshold | Peak backlog | Oldest completed job in frames |
|---|---:|---:|---:|
| Fixed | 120 | 0 | 0 |
| Adaptive | 2 | 276 | 92 |
| Adaptive with a soft threshold of 36 jobs | 102 | 36 | 12 |

Under steady load all three stayed within budget. The adaptive policies delayed the oldest job by one frame during startup. The burst test uses an unbounded synthetic backlog to expose latency. A real queue can fill up and reject jobs. Choose capacity, overflow handling and a latency target for the feature. Never infer device performance from this replay.

Run `node scripts/bench.mjs <built-0.2.1-directory>` and `npm run bench:budget`. The latter requires a local Luau CLI or `LUAU_BIN`.

## rocore 0.2.0 · Local benchmarks

[Project measurements](bench/local-020.json) · [Luau measurements](bench/kit-020.json) · [Reproduction scripts](scripts/)

## Project review

Both revisions reviewed the same generated files on Linux x64 and Node.js v24.22.3. We used the original 0.1.0 distribution from commit `0c23c13` and the compiled 0.2.0 distribution. The script alternates their order for nine rounds per condition. Values below are medians. No network calls, Studio sessions or paid model requests were involved.

| Task | Without rocore | 0.1.0 | 0.2.0 |
| --- | ---: | ---: | ---: |
| Candidate modules found among 1,000 scripts | 100 by keyword | 20 | 20 |
| Empty parser cache | — | 445.81 ms | 221.37 ms |
| Unchanged project, cached parses | — | 286.78 ms | 114.14 ms |
| Targeted sites in the new coverage fixture | — | 0 of 60 | 60 of 60 |
| One-time controls flagged in that fixture | — | 0 of 20 | 0 of 20 |

The corpus contains 1,032,815 source bytes. Both engines identify all 20 per-frame `GetDescendants` sites and skip the other 80 one-time uses. Time includes file enumeration and reading, digest computation, call analysis and the first page of output. It excludes process startup, fixture generation and all model calls. The new implementation overlaps up to eight adjacent file reads and skips decoding identical cached scripts. Elapsed time dropped by 50.3% and 60.2% in the alternating run. Single-run variability is material. A separate seven-round measurement of 0.2.0 alone gave 248.79 ms and 117.13 ms. No equivalent timing is claimed for a developer reading keyword hits.

The second fixture deliberately targets new coverage. It has 20 descendant walks inside deferred callbacks, 20 path calculations on Heartbeat, 20 embedded LocalScript clone calls and 20 one-time path calculations. The comparison counts only the targeted operations. The older engine could flag the task scheduling itself. The new engine uses the explicit embedded option. These constructed cases do not establish precision on unrelated games.

## Context volume with and without the plugin

| Review input | Opus detail | Sonnet detail |
| --- | ---: | ---: |
| No plugin, matched lines and paths only | 1,725 | 1,725 |
| No plugin, 100 complete keyword-matched files | 28,593 | 28,593 |
| No plugin, all 1,000 complete files | 264,954 | 264,954 |
| 0.1.0 full review | 8,670 | 8,231 |
| 0.2.0 full catalog review | 8,657 | 8,677 |
| 0.2.0 adaptive initial catalog review | 8,011 | 8,031 |
| 0.2.0 first findings page alone | 289 | 145 |

Each complete plugin workflow includes one serialized tools/list result, the optimization skill, all pages covering the same 20 sites, and the complete 20 files to inspect. The outputs use nine entries per Opus page and four per Sonnet page. Advice appears once per distinct rule per Opus page. The larger default catalog increases the full Sonnet estimate compared with 0.1.0. In adaptive mode the initial catalog falls from 1,263 to 617 estimated tokens. No expansion is needed for this particular scan. Additional groups, tool switches or catalog refreshes would increase the estimate.

The adaptive workflow reduces estimated input by 72.0% and 71.9% compared with reading the 100 keyword-matched files. A line-only search is smaller and leaves the caller analysis open. A developer could use a different local workflow. After accepting the original project and introducing one new hot path, the read-only Guard reply alone took approximately 45 tokens.

Token counts use `ceil(characters / 4)`. Claude billing can differ from these text estimates. They exclude prompts, transport overhead, other skill descriptions, model responses and additional investigation.

## Luau workloads

The standalone Luau 0.680 VM ran these synthetic workloads locally with `-O2`. Engine APIs are simulated. Integration of each module is explicit.

| Workload | Simple approach | Integrated kit |
| --- | ---: | ---: |
| Select 100 marked objects from 10,000 over 600 passes | 80.1951 ms | 4.2729 ms with TagIndex |
| Factory calls in 60 bursts of ten objects | 600 | 10 with Pool |
| Cosmetic updates over 600 steps | 600 | 100 with Cadence |
| Peak jobs started per step | 600 immediately | 12 over 50 steps with FrameQueue |
| Consumer calls for disposable changes to 100 keys | 60,000 | 10,000 with LatestQueue |
| Cosmetic refreshes for 100 objects | 60,000 | 16,000 with DistanceBands |

The tag query uses nine timed rounds after warm-up with a matching checksum, excluding index setup and stream changes. LatestQueue received a new value for every key each step and flushed every sixth step. All 100 sampled windows ended with the expected values, at the cost of delayed intermediate updates. DistanceBands retained 12,000 near refreshes and used 3,000 middle and 1,000 far refreshes. The controller still evaluated 60,000 distances. The counts measure requested work. Actual packet volume, GPU time and game FPS need separate measurements.

In the synthetic [lab example](examples/lab/plan.json), the median p95 improved from 24 to 15.9 ms. Pair three exceeded both the hitch and streak limits. The expected decision is HOLD. The example verifies decision logic and chart output. The recordings were invented for this test.

## Reproduce 0.2.0

Build with `npm ci` and `npm test`. Run `npm run test:luau` and `npm run bench:luau` with Luau on PATH or in `LUAU_BIN`. Use `npm run bench` for current-only measurements. To compare versions, extract a trusted checkout of 0.1.0 with its compiled dist folder and run `node scripts/bench.mjs /path/to/old/rocore`. This imports JavaScript from that directory. Use only a verified distribution. Each run replaces the corresponding 0.2.0 results file. Use `node scripts/lab-demo.mjs` to generate the example comparison dashboard.

## Archive · rocore 0.1.0

This release includes three reproducible experiments. The results describe a generated Luau project and synthetic workloads in a standalone Luau VM. No Claude API calls, live Roblox servers or Studio rendering sessions were used.

[Raw project measurements](bench/local-010.json) · [Raw Luau measurements](bench/kit-010.json) · [Fixture](examples/README.md)

### 1. Reviewing a project with and without rocore

The task is to inspect every `GetDescendants` call that runs each frame. The generator creates 1,000 modules (1,032,815 source bytes). Exactly 100 contain the call. Of those, 80 invoke the helper once and 20 attach it to Heartbeat. The test asserts the exact flagged file list.

| Local method | Result on this corpus |
| --- | ---: |
| Keyword search without rocore | 100 matching modules |
| rocore call analysis | 20 of 20 repeated sites |
| One-time calls incorrectly marked repeated | 0 of 80 |
| Full review, empty parse cache, median of seven | 353.50 ms |
| Full review, 1,000 cached parses, median of seven | 158.53 ms |

The benchmark uses Node.js v24.22.3 on Linux x64. Both timed paths enumerate, read and hash the files, resolve calls and produce a text result. The first path clears the parser cache before every run. The second keeps it. The medians exclude Node startup, corpus generation, model latency and report writing. The filesystem may already be warm. The generated examples cover one rule shape. These results cannot establish precision on an arbitrary game.

### Context volume

The estimate is `ceil(character count / 4)`. It approximates how much text could enter a model context. It does not measure a tokenizer, an actual model session or a bill. Opus and Sonnet are names for two rocore output modes.

| Material provided for review | Estimated tokens |
| --- | ---: |
| Without plugin, every file and path | 264,954 |
| Without plugin, only 100 matching lines and paths | 1,725 |
| Without plugin, all 100 matching files and paths | 28,593 |
| rocore Opus, first nine findings | 505 |
| rocore Sonnet, first four findings | 145 |
| rocore Opus, all pages, catalog, optimization instructions and 20 complete flagged files | 8,670 |
| rocore Sonnet, same coverage | 8,231 |

Compared with reading all keyword-matched files, the two complete rocore workflows reduce the estimated input by **69.7%** and **71.2%** on this task. The total includes 968 estimated tokens for the serialized tool catalog, 641 for the optimization skill, 5,904 for the selected files and 1,157 or 718 for all finding pages. It excludes user prompts, other skills, protocol wrappers, assistant messages, additional code reads, edits and retests.

A keyword-only result is smaller than either complete workflow. Here it does not show how the helper is invoked. A capable developer or model could request narrower excerpts or use other local tools. No universal savings percentage follows from this benchmark.

### 2. Luau workloads with and without kit modules

Tests use the official standalone Luau 0.680 CLI built locally in release mode, commit `e190754565fd9aae95d81007902fe184193b0689`, with `-O2`. The comparison uses in-memory tables and mock services. Installing the plugin alone does not change game performance. Each measured variant explicitly integrates the indicated module.

| Workload | Simple implementation | With rocore kit |
| --- | ---: | ---: |
| Select 100 marked objects among 10,000 over 600 passes | 56.2649 ms | 2.7379 ms with TagIndex |
| Factory calls for 60 bursts of ten disposable tables | 600 | 10 with Pool |
| Cosmetic callbacks over 600 steps at 60 Hz | 600 | 100 at 10 Hz with Cadence |
| Jobs started in the busiest step of a 600-job burst | 600 if drained immediately | 12 with FrameQueue, 50 steps total |

The selection benchmark alternates execution order over nine rounds after warming each method once. The figures are median **total time for 600 passes**. Each variant produced the same checksum of 303,000,000. The linear approach checks six million entries and the index visits 60,000. The observed ratio is about 20.55× for this specific query. Index construction, tag churn, engine calls, rendering, allocation by GetDescendants and the cost of tagging are outside the timed region.

Pool counts only calls to the test factory. It retains objects between bursts. Cadence deliberately accepts less frequent visual updates. FrameQueue uses a 12-job cap and a generous time allowance so the job cap dominates. Deferring the final job increases its latency. None of these counts measures FPS, memory in MB or bytes sent.

### 3. Beacon Island before and after a radar change

The original static review contains **10 findings** (4 high, 5 medium, 1 low). Replacing the two radar scripts and integrating Scope, TagIndex and Cadence leaves **7** (2 high, 4 medium, 1 low). Three previous sites are no longer flagged. No new sites appear. The revised callback goes through a timer, so the analyzer alone cannot establish what it now does.

The Luau replay separately executes both radar clients with mocked Roblox services. At 60 steps per second for 600 steps, a nearby beacon enters and leaves. The HUD selects the same target at all **100 shared observation points**. Cosmetic sends drop from **600 to 100** and no extra send occurs on the revised Heartbeat after teardown. The lower cadence can add latency between observations. The mock records method calls and does not transmit packets.

Both JSON timing files in `examples/captures/` are invented test data. They exercise percentile math, chart rendering and comparisons. They are unrelated to the performance of the two radar implementations. A real device and a controlled Studio playtest are required for an FPS result.

### Reproduce 0.1.0 in the original checkout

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
