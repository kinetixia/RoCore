# Changes

## 0.8.0

- RoCore works without commands. It remembers the project before the first edit of a session, reports what each edit brings in and asks once about high-priority findings that are still open at the end. It reads local files only and stays out of projects that aren't Roblox. Before, this worked only while `/rocore:optimize` was active and listed old findings too.
- `guard` compares with that automatic reference when you haven't accepted a checkpoint, and says so.
- Fast loops are found by their stutter. In simulation the right 0.25 s loop is named first in 100% of recordings instead of 43–51%, a 0.5 s loop in 100% instead of 86–91%. Work handed to another thread and two loops at once are covered too. See docs/timing.md.
- A recording that is too short for a slow loop in your code says so.
- Five commands instead of eleven. `guard`, `baseline` and `compare` moved into `/rocore:scan`, `studio` and `lab` into `/rocore:profile`, `tune` into `/rocore:optimize`. MCP tools and terminal commands keep their names.
- `updates status` tells you how your copy gets new versions. Hooks of a standalone copy now run the updated version too.
- Saved baselines and accepted checkpoints stay valid.
- Tested with real commits of public games, simulated recordings and a simulated Studio, not in Roblox Studio itself.

## 0.7.0

- Find stutters that come back at a steady interval and name the loops in the code that wait that long, with the expensive work they reach. The match is by time only, so every result says how to confirm it.
- Tell a real p95 change from noise. A comparison shows a 95% range, and the next step is another recording when one pair can't settle it.
- The lab reports how likely its result is by luck. Fewer than 6 pairs can't prove a difference.
- Read GPU time per frame on the client and Heartbeat work on the server. When the GPU sets the pace, RoCore stops suggesting script changes.
- Studio measurements take 12 seconds by default. Choose 5 to 30 with `seconds` or `--seconds`.
- Pass the interval and its loop to PlayerMind 0.17.0 during a live run.
- Saved baselines and guard checkpoints stay valid.
- Tested with simulated recordings, a simulated Studio and the official Luau runtime, not in Roblox Studio itself.

## 0.6.1

- Wait until all open Studio windows have reported before choosing one. The first answer can miss the right place.
- Read the place ID from the window name, where current Studio versions put it, and ignore windows without a place.
- Read scripts in smaller steps so that Studio freezes for a shorter time in large games.
- Fixed the Studio tests with `LUAU_BIN`. They used simulated answers instead of the Luau runtime. The read-only Studio scripts now pass in it, and a test fails if the runtime is skipped.

## 0.6.0

- Added `/rocore:studio`, `rocore_studio` and CLI `studio`. RoCore finds the open Roblox Studio place for the project and shows which scripts differ from the folder.
- Review a game without exporting scripts. Scan, baseline, compare, gate and guard accept Studio as the source. A folder without scripts uses it by itself. Script text is never written to disk.
- Measure a running playtest in one step. The capture carries the device, player count, graphics quality, instance count and a hash of the running code.
- Work with PlayerMind 0.15.0. Timing measured during its live run joins that run.
- Baselines and guard checkpoints from 0.5.0 stay valid. They now depend on the rules instead of the release number.
- Paired captures accept a 5% difference in instance count. Effects and streaming change it slightly between runs.
- The Studio probe no longer names an old version, and the lab report shows comparability once.
- The Studio connection was tested against a simulated Studio and the official Luau runtime. It still needs a check in Roblox Studio itself.

## 0.5.0

- Follow stable typed declarations, alias chains and function references. Distinguish RunService signals from custom signals and uncertain emitters.
- Propagate simple wait summaries through synchronous helpers and proven nonempty numeric loops. Keep optional waits visible.
- Match imported spans against the exact scanned code and caller. Rank measured work without summing overlapping spans. Add comparison status and optional CPU, GPU and queue latency budgets.
- Expand the common Luau corpus to 40 cases.

## 0.4.0

- Track paths through conditional waits, exits and continue. Trace local callback tables, stable signal keys and additional callers of shared functions.
- Support optional profiler spans, matched conditions, CPU, GPU, network and queue latency in imported samples. Show missing measurements and competing changes.
- Add a 24-case shared Luau corpus, an optional Studio test pair and an offline build and manifest comparison.

## 0.3.0

- Choose an investigation using callback identity, caller side, co-occurring work, baseline increases and captures. Surface a check and alternatives in CLI JSON, with a compact recommendation in MCP, Guard and the local report.
- Adapt optional MCP catalogs to the selected next step while preserving explicit group choices.
- Add FrameBudget for bounded cosmetic queues, Luau replay tests and a reproducible latency trade-off benchmark.

## 0.2.1

- Recognize stable local intervals, literal indexed frame signals and direct aliases of `workspace.GetDescendants`. Dynamic waits have a separate frequency note.
- Respect simple delta-time guards in inline Heartbeat callbacks. Keep work before the guard and other hot entry points visible.
- Review existing Guard checkpoints before accepting a new reference for the changed rule set.

## 0.2.0

- Expanded the review from 25 to 39 rules, followed common deferred callbacks, added bounded parallel file reads and enabled optional embedded Studio XML source analysis.
- Added Guard checkpoints and a skill-scoped post-edit check. Old named baselines remain intact. Create new references for the 0.2.0 rule set.
- Added paired playtest analysis, per-run budgets and an offline comparison dashboard. Added LatestQueue and DistanceBands with Luau tests and measurements.
- Added an optional adaptive MCP catalog, compact repeated guidance and standalone updates from the main branch with verification and rollback.

## 0.1.0

- Seven Claude Code skills, six local MCP tools and a standalone CLI.
- Luau call-path analysis and XML property inventory with 25 performance checks.
- Client and server Studio probes, timing comparisons, p95 budgets and optional regression limits.
- Named local baselines, grouped caller review and a searchable offline HTML report.
- Reversible CLI previews and edits for Roblox value constants.
- Five reusable Luau modules with standalone replay tests, examples and local benchmarks.
