# RoCore

**Roblox performance reviews for Claude Code and the terminal.** Find work that repeats every frame, see which caller triggered it, and check how a change affects your game. Local analysis runs on Node.js 20+ with no runtime packages, API key or background daemon.

[Po polsku](docs/START-PL.md) · [Benchmarks](BENCHMARKS.md) · [Luau kit](docs/kit.md) · [Timing guide](docs/timing.md) · [Updates](docs/updates.md) · [Privacy](PRIVACY.md)

## Helper waits and profile matching in 0.5.0

RoCore follows typed signal aliases and local callback references. A helper that reliably waits or a numeric loop that runs at least once can explain why a scan is already paced. A custom table with a `Heartbeat` field has no established frame rate. Unknown emitters remain potential leads.

Profiler spans with a matching scan revision, side, file, function, line, caller and recorded conditions can now influence the next review. Optional lab budgets cover CPU, GPU and cosmetic queue delay. [Match a recording](docs/validation.md) or inspect the [local benchmarks](BENCHMARKS.md).

## Loop paths and measured work in 0.4.0

Start with `/rocore:scan`. RoCore checks which paths in a loop can reach the next iteration without waiting. It follows local callback tables and constant frame-signal keys, and shows more than one caller of shared work. Mutated bindings and dynamic signals can leave an explicit unknown. Recheck old baselines when the set of detected sites changes.

Optional [profile evidence](docs/validation.md) links measurements to a function and caller and compares CPU, GPU, network traffic and queue delay. The [Studio smoke test](docs/validation.md#optional-studio-smoke-test) is for a disposable place. Read [the local results](BENCHMARKS.md) before interpreting scan times or context savings.

## Adaptive review in 0.3.0

`/rocore:optimize` now chooses a next step from the callback, other work on that path, changes since a baseline and any supplied timing sample. Related signals can change the advice. A full-tree search that also sorts candidates suggests checking membership first. A search paired with a remote protects event ordering before changing the send rate. A slow client capture with only server findings calls for a client timeline. A healthy sample can lead to keeping the current behavior.

CLI JSON includes `decision` with the reasoning, source, check and other candidates. Review priority cannot establish frame cost. Site counts use the first traced caller. The current review also considers other traced entry points. A partial scan or mismatched comparison needs better evidence before edits. In `ROCORE_TOOLS=auto` the session adapts the available tools after scans and Guard checks. Use `rocore_tools` to pin a group and choose `core` to resume automatic selection.

The optional [FrameBudget controller](docs/kit.md) adjusts short cosmetic jobs with a recovery window and a configurable backlog threshold. Installing RoCore alone does not change your game's frame rate.

## Frequency checks in 0.2.1

The scan recognizes short numeric local intervals, literal frame signals such as `RunService["Heartbeat"]` and simple aliases of `workspace.GetDescendants`. An inline Heartbeat callback can accumulate its delta, skip work until a threshold and reset a local clock. A recognized gate limits only the guarded work. Other forms can still need manual review. A dynamic wait produces a frequency note in the review and Guard output.

These are static hints. Measure the same scene under matched conditions to assess frame time. Review older checkpoints before accepting a new Guard or baseline reference for this rule set.

## New in 0.2.0

- **Check edits automatically.** During `/rocore:optimize` a scoped local hook checks supported Claude edits. `/rocore:guard` compares the project with a persistent reference and shows newly affected call sites.
- **Review Studio exports.** Opt in to embedded Luau analysis with `--embedded`. The 39 rules now cover repeated NPC path calculation, HTTP, animation loading, terrain sampling, text measurement, translucent surfaces and more.
- **Compare playtests.** `/rocore:lab` compares 3–12 matched pairs. Review each run, its timing budget and any hitches hidden by the overall median.
- **Control visual update rates.** DistanceBands and LatestQueue join the [Luau kit](docs/kit.md).
- **Choose your footprint.** Optional adaptive MCP tools and opt-in standalone updates from `main`. Keep local-only operation with `ROCORE_OFFLINE=1`.

## Start with a question

> /rocore:optimize My radar stutters when new islands stream in. Find the repeated work, keep target selection correct and verify the change.

In the included [Beacon Island example](examples/README.md), a client callback at `Radar.client.luau:8` calls a shared function that walks the whole world at `Radar.luau:5`. The dashboard links the two locations, proposes tracking tagged objects and gives a check for stream-in and removal. The revised example runs the cosmetic display at 10 Hz. Its behavior is checked against the original in a standalone Luau replay.

Static findings help decide what to inspect. Use a Studio recording to measure frame intervals and MicroProfiler to identify the work behind a spike. **Installing RoCore leaves the game unchanged.** It runs when called by you or Claude. The optimization skill can check edits locally. It never writes game code through the hook. Standalone update checks run at launch only after you enable them.

## Install

In Claude Code run `/plugin marketplace add kinetixia/RoCore` and `/plugin install rocore@rocore`. Restart Claude Code in the project directory. The marketplace tracks `main`. For a standalone install, [download the main branch](https://github.com/kinetixia/RoCore/archive/refs/heads/main.zip) or use a local build. The version in each plugin manifest identifies the code in that copy. See [installation and updates](docs/updates.md).

### Local development or a downloaded ZIP

Keep the extracted RoCore directory separate from the game. With Node.js 20 or newer, the checked-in `dist/` is ready to use. From the game project root run

```sh
claude --plugin-dir "/absolute/path/to/RoCore"
```

Use `/mcp` to check the local `rocore` server. Start with `/rocore:scan` or ask a performance question. Claude can select the optimization skill from natural language. Explicit commands work when you want to direct it. Availability of Studio tools depends on your own environment.

To install from a local marketplace, run `/plugin marketplace add /absolute/path/to/RoCore` and then `/plugin install rocore@rocore` inside Claude Code. Reload the plugins or restart Claude Code after installation. Choose one installation method to avoid duplicate servers.

| Command | Use it to |
| --- | --- |
| `/rocore:optimize` | Inspect a symptom, select checks, implement requested edits with Claude and retest |
| `/rocore:guard` | Check edits against an accepted reference, including changes in calling signals |
| `/rocore:lab` | Check per-run budgets and compare a series of before and after captures |
| `/rocore:updates` | Manage an explicitly requested standalone update or check the installed version |
| `/rocore:scan` | Review repeated work and scene settings, optionally save a searchable offline report |
| `/rocore:profile` | Get a Studio probe, inspect frame or heartbeat samples, compare two runs |
| `/rocore:baseline` | Save a named reference before editing |
| `/rocore:compare` | Count new, retained and missing findings against that reference |
| `/rocore:kit` | Choose a reusable Luau module and adapt it to the project |
| `/rocore:tune` | Preview reversible value-constant substitutions in one file |

The plugin exposes eight local MCP tools named `rocore_guard`, `rocore_lab`, `rocore_scan`, `rocore_explain`, `rocore_baseline`, `rocore_profile`, `rocore_kit` and `rocore_tune`. Comparison uses the scan tool. The server takes its project root from `--root`, then `CLAUDE_PROJECT_DIR`, then its working directory. Check file counts if your editor starts it elsewhere.

Set `ROCORE_TOOLS=auto` before starting Claude Code for a smaller initial catalog of `rocore_scan`, `rocore_guard` and `rocore_tools`. The selector switches between `core`, `review` (explain and baseline), `timing` (profile and lab), `code` (kit and tune) and `all`. Only that server session changes. Clients must support MCP tool-list notifications. Leave the environment variable unset for the full, static catalog. Each Opus page includes each distinct rule's advice once.

## Try it without Claude

From the extracted RoCore directory, run the following to review the supplied sample and generate a self-contained HTML demo with **synthetic** timing data.

```sh
node dist/cli.js scan --root examples/island
node dist/cli.js explain world-walk
node scripts/demo.mjs
node scripts/lab-demo.mjs
```

Open `bench/demo.html` or `bench/lab-demo.html` locally. For your own game, invoke the CLI from your project directory using the full path to `dist/cli.js`. Here `RC` is that path in a POSIX shell.

```sh
RC=/absolute/path/to/RoCore/dist/cli.js
node "$RC" scan --report
node "$RC" baseline before-radar
# Make a scoped change, run the project tests, then compare.
node "$RC" compare before-radar --report
node "$RC" gate --baseline before-radar --severity high
```

The offline report at `.rocore/reports/latest.html` includes callback groups, locations, recommended changes, verification steps, a scene inventory when available and timing charts when supplied. Each new report replaces the previous one. Save a separate copy to keep a report. A named baseline is never overwritten.

- Default `--mode opus` shows nine findings with change guidance. `--mode sonnet` shows four compact entries. You can set `ROCORE_MODEL` to either name. These are output preferences. Model selection and billing remain with your client.
- Use `--limit 1..50`, `--offset N` and `--domain cpu|memory|network|physics|render|storage|ui` to page through text. `--json` returns the full structured result. The gate and report always cover the scan scope.
- `gate`, `guard` and `lab` exit 3 on HOLD, 0 on CLEAR and 1 on error. Other commands return 0 on successful execution even when the analysis says HOLD. Incomplete scans, incompatible recordings or missed timing limits hold the gate. Without a baseline it also checks all findings at or above the threshold. With a baseline it checks increases by file and rule. `high` is the default.
- Counts survive line moves. A rename may appear as one removal and one addition. Equal counts in a file can hide a change of site. Review the diff and use the same scope on both runs. A baseline holds counts only and requires the same RoCore version.

### Guard a change

```sh
node "$RC" scan --embedded
# After reviewing existing findings, explicitly set or replace the reference.
node "$RC" guard --accept --embedded
# After each edit, check progress against that reference.
node "$RC" guard
node "$RC" guard --json
```

`guard` alone is read-only. Initially it shows existing findings. Once you accept a complete scan it compares subsequent checks against that point, including new, edited or deleted file paths. It stores file digests, relative labels, hashed findings and ignore scope in `.rocore/guard/accepted.json`. The reference keeps its embedded scan setting on checks. Include `--embedded` again when replacing it to keep scanning inline source. A changed ignore scope or partial input holds the check and suppresses removal counts. Acceptance replaces the previous reference. Use `baseline NAME` to keep separate historical counts.

The guard matches counts by file, rule, side, trigger and originating file, without line numbers. Moving an unchanged expression down a line does not introduce a warning. A change to another signal can be detected even when totals stay constant. A replacement within the same group can remain invisible. Review the diff before accepting. A CLEAR means no new high-priority sites within the current scope. A full `gate` checks all high findings.

While `/rocore:optimize` is active, Claude Code can run the shipped PostToolUse hook for Edit, Write and MultiEdit. It checks Luau, project files, Studio exports and ignore changes. It returns counts only. It never accepts a checkpoint, writes to the project, or contacts an update service. Edits from the shell or external editors require an explicit check. Set `ROCORE_GUARD=off` to disable hook checks. Establish the initial reference before editing when you want regression-only results.

### Timing and regression checks

```sh
node "$RC" init
node "$RC" probe client
# Collect two recordings as explained in docs/timing.md.
node "$RC" profile before.json --compare after.json --target 60 --report
node "$RC" lab plan.json --report
node "$RC" gate --baseline before-radar --file before.json --compare after.json --target 60 --max-regression 10
```

The optional regression check catches a rise in p95 above your chosen percentage even if the absolute target still passes. The later recording supplies the absolute timing verdict. Read [the measurement protocol](docs/timing.md) before comparing different playtests.

### Edits and reusable modules

```sh
node "$RC" kit
node "$RC" kit TagIndex --export
node "$RC" tune src/client/Wake.client.luau --json
# After checking the complete preview, use the returned ID.
node "$RC" tune src/client/Wake.client.luau --apply REVIEW_ID
node "$RC" tune src/client/Wake.client.luau --undo REVIEW_ID
```

`kit --export` stages modules under `.rocore/kit/` without overwriting existing files. Copy only the reviewed modules to your mapped source tree. Read [the integration notes](docs/kit.md) for reset, teardown, overflow and correctness requirements.

`tune` recognizes 13 forms of literal Vector2, Vector3 and CFrame constructors with direct constant equivalents. It skips common shadowing patterns and dynamic environments. Review local bindings even when the preview succeeds. A stale ID is refused. Inverse substitutions are saved in `.rocore/backups/`. Undo requires the exact applied file. Keep normal version control. The MCP preview has no apply or undo operation. No frame-time improvement is assumed from constant substitutions.

## Coverage and limits

RoCore checks 39 patterns across CPU, memory, networking, physics, rendering, storage and UI. `explain` lists every rule. It follows common frame signals, fast loops, named functions, direct module calls and simple Rojo paths. It can miss dynamic dispatch, wrapper libraries, aliases, timing hidden in helpers or metatables, interpolated expressions and complex Luau syntax. Unrelated methods sharing a Roblox API name may match. Static priority describes review order.

- Scans `.lua` and `.luau` files with common Rojo `.project.json` mappings. With no project file it assumes the standard `src/client`, `src/server`, `src/shared` template for linking. Side labels come from filename suffixes.
- Reads selected properties of `.rbxlx` and `.rbxmx` XML. Counts explicit properties and enabled emitters or lights. Disabled effects, runtime changes and visibility matter. Embedded scripts are counted by default. Pass `--embedded` on scan, baseline, compare, gate or guard to inspect inline source. Locations such as `Place.rbxlx#LocalScript-2:17` refer to the script index and line inside its source. Embedded scripts are analyzed individually. Rojo cross-module linking applies to standalone files. Do not mix two exports of the same scripts in a baseline. Binary `.rbxl` and `.rbxm` inputs make the scan incomplete.
- Respects common nested `.gitignore` patterns and a root `.rocoreignore`. Skips test directories, specs, dependencies, sensitive paths, symbolic links and plugin state. Excluded files are outside the review scope. See [security and limits](SECURITY.md).
- Uses in-process parsing reuse with a fresh content digest each scan. A separate CLI invocation starts with an empty cache. No game code runs during analysis.

## Develop locally

```sh
npm ci
npm run typecheck
npm test
npm run bench
npm run demo
```

`npm run test:luau` and `npm run bench:luau` require the standalone Luau CLI on PATH or in `LUAU_BIN`. Build TypeScript first if editing sources. The Luau harness runs the supplied kit, selected fixture code and probes against mock services. Benchmark scripts replace the JSON files in `bench/`. See [benchmarks](BENCHMARKS.md) for the recorded setup.

[MIT](LICENSE) · [Notices](NOTICE.md) · [Changes](CHANGELOG.md) · Kinetixia
