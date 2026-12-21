# Changes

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
