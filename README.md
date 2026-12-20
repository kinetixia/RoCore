# RoCore

**Roblox performance reviews for Claude Code and the terminal.** Find work that repeats every frame, see which caller triggered it, and check how a change affects your game. Local analysis runs on Node.js 20+ with no runtime packages, API key or background daemon.

[Po polsku](docs/START-PL.md) · [Benchmarks](BENCHMARKS.md) · [Luau kit](docs/kit.md) · [Timing guide](docs/timing.md) · [Privacy](PRIVACY.md)

## Start with a question

> /rocore:optimize My radar stutters when new islands stream in. Find the repeated work, keep target selection correct and verify the change.

In the included [Beacon Island example](examples/README.md), a client callback at `Radar.client.luau:8` calls a shared function that walks the whole world at `Radar.luau:5`. The dashboard links the two locations, proposes tracking tagged objects and gives a check for stream-in and removal. The revised example runs the cosmetic display at 10 Hz. Its behavior is checked against the original in a standalone Luau replay.

Static findings help decide what to inspect. Use a Studio recording to measure frame intervals and MicroProfiler to identify the work behind a spike. **Installing RoCore leaves the game unchanged.** It runs when called by you or Claude. There are no startup hooks, background uploads, scheduled checks or automatic game edits.

## Install locally

Keep the extracted RoCore directory separate from the game. With Node.js 20 or newer, the checked-in `dist/` is ready to use. From the game project root run

```sh
claude --plugin-dir "/absolute/path/to/RoCore"
```

Use `/mcp` to check the local `rocore` server. Start with `/rocore:scan` or ask a performance question. Claude can select the optimization skill from natural language. Explicit commands work when you want to direct it. Availability of Studio tools depends on your own environment.

To install from a local marketplace, run `/plugin marketplace add /absolute/path/to/RoCore` and then `/plugin install rocore@rocore` inside Claude Code. Reload the plugins or restart Claude Code after installation. Choose one installation method to avoid duplicate servers.

| Command | Use it to |
| --- | --- |
| `/rocore:optimize` | Inspect a symptom, select checks, implement requested edits with Claude and retest |
| `/rocore:scan` | Review repeated work and scene settings, optionally save a searchable offline report |
| `/rocore:profile` | Get a Studio probe, inspect frame or heartbeat samples, compare two runs |
| `/rocore:baseline` | Save a named reference before editing |
| `/rocore:compare` | Count new, retained and missing findings against that reference |
| `/rocore:kit` | Choose a reusable Luau module and adapt it to the project |
| `/rocore:tune` | Preview reversible value-constant substitutions in one file |

The plugin exposes six local MCP tools named `rocore_scan`, `rocore_explain`, `rocore_baseline`, `rocore_profile`, `rocore_kit` and `rocore_tune`. Comparison uses the scan tool. The server takes its project root from `--root`, then `CLAUDE_PROJECT_DIR`, then its working directory. Check file counts if your editor starts it elsewhere.

## Try it without Claude

From the extracted RoCore directory, run the following to review the supplied sample and generate a self-contained HTML demo with **synthetic** timing data.

```sh
node dist/cli.js scan --root examples/island
node dist/cli.js explain world-walk
node scripts/demo.mjs
```

Open `bench/demo.html` locally. For your own game, invoke the CLI from your project directory using the full path to `dist/cli.js`. Here `RC` is that path in a POSIX shell.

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
- `gate` exits 3 on HOLD, 0 on CLEAR and 1 on error. Other commands return 0 on successful execution even when the analysis says HOLD. Incomplete scans, incompatible recordings or missed timing limits hold the gate. Without a baseline it also checks all findings at or above the threshold. With a baseline it checks increases by file and rule. `high` is the default.
- Counts survive line moves. A rename may appear as one removal and one addition. Equal counts in a file can hide a change of site. Review the diff and use the same scope on both runs. A baseline holds counts only and requires the same RoCore version.

### Timing and regression checks

```sh
node "$RC" init
node "$RC" probe client
# Collect two recordings as explained in docs/timing.md.
node "$RC" profile before.json --compare after.json --target 60 --report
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

RoCore checks 25 patterns across CPU, memory, networking, physics, rendering, storage and UI. `explain` lists every rule. It follows common frame signals, fast loops, named functions, direct module calls and simple Rojo paths. It can miss dynamic dispatch, wrapper libraries, aliases, timing hidden in helpers or metatables, interpolated expressions and complex Luau syntax. Unrelated methods sharing a Roblox API name may match. Static priority describes review order.

- Scans `.lua` and `.luau` files with common Rojo `.project.json` mappings. With no project file it assumes the standard `src/client`, `src/server`, `src/shared` template for linking. Side labels come from filename suffixes.
- Reads selected properties of `.rbxlx` and `.rbxmx` XML. Counts explicit properties and enabled emitters or lights. Disabled effects, runtime changes and visibility matter. Embedded scripts are counted only. Export their source separately. Binary `.rbxl` and `.rbxm` inputs make the scan incomplete.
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
