# rocore guide

[Install](updates.md) · [Run a scan](#run-a-scan) · [Guard a change](#guard-a-change) · [Measure in Studio](timing.md) · [Luau kit](kit.md)

## Choose a project

rocore reads scripts on disk. Open Claude Code at the root of your Roblox project. A Rojo project gives rocore the mapping it needs to follow calls between files. For a saved place or model, use `--embedded` to include the scripts stored in it.

[Install from the marketplace](updates.md#choose-a-launcher) or [download the current ZIP](https://github.com/kinetixia/rocore/archive/refs/heads/main.zip). Use one installation method per session. Keep a standalone copy outside your game. With Node.js 20 or newer, the checked-in `dist/` is ready to use.

For a local copy, start Claude Code in the game directory using the path to the plugin.

```sh
claude --plugin-dir "/absolute/path/to/rocore"
```

On Windows, a typical command is `claude --plugin-dir "C:\Tools\rocore"`. You can also add a local marketplace with `/plugin marketplace add /absolute/path/to/rocore` and then `/plugin install rocore@rocore`. Restart Claude Code and check for `rocore` in `/mcp`.

## Run a scan

Use `/rocore:scan` for a review or describe a symptom to `/rocore:optimize`. Ask for edits explicitly when you want Claude to change the project.

> My radar stutters when new islands stream in. Find the repeated work and show me how to check target selection before I change anything.

### Scan an open Studio place

```sh
node "$RC" studio                       # which place is open, and does it match the folder
node "$RC" scan --source studio         # review its scripts without exporting them
node "$RC" studio measure --side client # time the running playtest
```

A folder without scripts or scene XML uses Studio by itself. If Studio isn't open, a saved `.rbxl` is read instead. `--source studio` or `--source folder` decides explicitly, also for `baseline`, `compare`, `gate` and `guard`. Paths under `studio/` name instances. Disabled scripts and package folders are skipped. References from the folder and from Studio are kept apart. Set `ROCORE_STUDIO=off` to prevent any connection.

### Read the result

| Field | What to check |
| --- | --- |
| **High** | Inspect this site early. Static priority gives no estimate of frame time. |
| **Via** | Follow the caller to see which event or loop triggered the work. Expand the HTML row for additional paths. |
| **Unknown** | Check the actual connection or frequency. A custom signal named `Heartbeat` can fire at any rate. |
| **HOLD** | Check for findings over the threshold, incomplete coverage, missing measurements or incompatible captures. |
| **CLEAR** | The configured checks passed within the selected scope. |
| **p95** | 95% of sampled intervals fell at or below this duration. At 60 Hz the nominal budget is about 16.67 ms, with a 5% tolerance giving 17.5 ms. |

The `decision` field in CLI JSON gives a next step, the reason, the relevant site and alternatives. A callback that searches and sorts a whole tree may benefit from tracking membership. If the callback also sends a remote, check event ordering before changing frequency. A client slowdown with only server findings calls for a client capture. A healthy sample can justify keeping the current behavior.

The scanner follows stable typed aliases and local callback references. A helper that reliably waits can explain why a loop is already paced. A conditional wait or an inner loop that could run zero times leaves a possible fast path. See [callback checks](validation.md#recognize-wait-paths).

### Pick a command

| Command | Use it to |
| --- | --- |
| `/rocore:optimize` | Inspect a symptom, select checks, implement requested edits with Claude and retest. Previews reversible value-constant substitutions |
| `/rocore:scan` | Review repeated work and scene settings, save an offline report, see what recent edits added, save and compare named references |
| `/rocore:profile` | Find the open Studio place, time a running playtest, compare two recordings or a whole series |
| `/rocore:kit` | Choose a reusable Luau module and adapt it to the project |
| `/rocore:updates` | See how your copy gets new versions |

Before 0.8.0 these were eleven commands. `guard`, `baseline` and `compare` are now part of `scan`, `studio` and `lab` are part of `profile`, and `tune` is part of `optimize`. The MCP tools and the terminal commands keep their names.

### Configure the MCP server

The plugin exposes nine local MCP tools named `rocore_guard`, `rocore_studio`, `rocore_lab`, `rocore_scan`, `rocore_explain`, `rocore_baseline`, `rocore_profile`, `rocore_kit` and `rocore_tune`. Comparison uses the scan tool. The server takes its project root from `--root`, then `CLAUDE_PROJECT_DIR`, then its working directory. Check file counts if your editor starts it elsewhere.

Set `ROCORE_TOOLS=auto` before starting Claude Code for a smaller initial catalog of `rocore_scan`, `rocore_guard` and `rocore_tools`. The selector switches between `core`, `review` (explain and baseline), `timing` (studio, profile and lab), `code` (kit and tune) and `all`. Only that server session changes. Clients must support MCP tool-list notifications. Leave the environment variable unset for the full, static catalog. Each Opus page includes each distinct rule's advice once.

## Try it without Claude

From the extracted rocore directory, run the following to review the supplied sample and generate a self-contained HTML demo with **synthetic** timing data.

```sh
node dist/cli.js scan --root examples/island
node dist/cli.js explain world-walk
node scripts/demo.mjs
node scripts/lab-demo.mjs
```

Open `bench/demo.html` or `bench/lab-demo.html` locally. For your own game, invoke the CLI from your project directory using the full path to `dist/cli.js`. Here `RC` is that path in a POSIX shell.

```sh
RC=/absolute/path/to/rocore/dist/cli.js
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
- Counts survive line moves. A rename may appear as one removal and one addition. Equal counts in a file can hide a change of site. Review the diff and use the same scope on both runs. A baseline holds counts only and requires the same rocore version.

## Count the work without Studio

`/rocore:profile rehearse` runs your game's own Luau code in a simulated Roblox and counts what it does.

```sh
node "$RC" rehearse                    # the Rojo project or saved place in this folder
node "$RC" rehearse --place Game.rbxl  # another place file
node "$RC" rehearse --report           # with bars, in .rocore/reports/latest.html
```

A simulated player joins, tries everything, stands still for 8 seconds while rocore counts, waits 100 seconds, dies, leaves and comes back. The result lists the busiest callbacks and loops, and what stands out:

| What | Medium from | High from |
| --- | ---: | ---: |
| Work in every frame | 5,000 units | 30,000 units |
| Work that comes in regular spikes | 20,000 units at once | 150,000 units at once |
| Searches such as GetDescendants | 6,000 instances per second | 60,000 |
| New instances while the player stands still | 5 per second | 60 |
| Messages of one remote | 20 per second or 5 kB | 60 per second or 50 kB |
| Properties and attributes the server changes | 40 per second | 600 per second |
| Work of all players together, estimated for 30 | grows faster than the players and passes the limits above | |
| One use of a button, prompt or pad | 20,000 units, 80 new instances or 20 kB | 150,000 units, 400 new instances or 150 kB |
| Connections, loops and instances that stay behind after a life or a visit | any | |

- **A unit** is one round of a loop or one function call, also inside the simulated Roblox. Units compare code with code. They are not milliseconds. The limits are rules of thumb and weren't measured on devices.
- **A fuller server** is an estimate from two measurements, with 2 and with 6 players who stand still. Fights and trades between players are not in it.
- **Slow loops** show with their real pace, also when the wait comes from a setting. That covers loops that a 12 second recording in Studio can miss.
- **A scan** uses the same run. A finding then says how often its line really ran.
- **Around an edit** rocore reports a change of at least 20% and 500 units per frame. A script that stopped with an error looks fast, so it isn't called an improvement.
- **Not counted** are rendering, physics, animation and the engine's own work. Time them in [Studio](timing.md).

The code runs in the official Luau VM compiled to WebAssembly, without files, network or processes. Set `ROCORE_REHEARSAL=off` to turn it off.

## Guard a change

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

### Edits are checked by themselves

In Claude Code, rocore runs around Edit, Write and MultiEdit without any command. Before the first edit of a session it saves an automatic reference to `.rocore/guard/auto-<session>.json`. After an edit it reports findings that the reference doesn't have, each one once. When Claude is about to finish and a new high-priority finding is still open, rocore asks once to look at it. The messages hold counts and rule names, never paths or code. `guard` then shows the locations and says which reference it used.

- A checkpoint you accepted always comes first. rocore never replaces it and saves no automatic reference next to it.
- Every session has its own reference and its own counts. `guard --session CODE` compares with the session named in rocore's message. Without it, the newest reference is used. Sessions still share the files on disk, so an edit from one can show up in the next check of the other. Files older than a week are removed.
- When the simulated run fails, the edit isn't counted. rocore says so and keeps the high warnings from before.
- A new session starts from the project as it is then. Findings you left in an earlier session become part of the reference.
- Scripts edited directly in Studio are not read by the hook. If such an edit touches loops, frame events or remotes to all players, rocore asks Claude to scan Studio before finishing.
- Edits from the shell or another editor are seen with the next edit made by Claude, or when you run a check.
- `.lua` files outside Roblox projects are ignored, and nothing is created there.

Set `ROCORE_GUARD=off` to turn all of this off.

## Timing and regression checks

```sh
node "$RC" init
node "$RC" probe client
# Collect two recordings as explained in docs/timing.md.
node "$RC" profile before.json --compare after.json --target 60 --report
node "$RC" lab plan.json --report
node "$RC" gate --baseline before-radar --file before.json --compare after.json --target 60 --max-regression 10
```

The optional regression check catches a rise in p95 above your chosen percentage even if the absolute target still passes. The later recording supplies the absolute timing verdict. Read [the measurement protocol](timing.md) before comparing different playtests.

Only use a lower update frequency for work that can safely wait. Keep controls, purchases, saves and authoritative game state responsive. Use the same device, quality settings and route for each recording. Import the scan revision and matching conditions to [rank measured work](validation.md#attach-measurements-to-a-capture). If you set a CPU, GPU or queue limit, include the corresponding measurement in the later recording.

## Edits and reusable modules

```sh
node "$RC" kit
node "$RC" kit TagIndex --export
node "$RC" tune src/client/Wake.client.luau --json
# After checking the complete preview, use the returned ID.
node "$RC" tune src/client/Wake.client.luau --apply REVIEW_ID
node "$RC" tune src/client/Wake.client.luau --undo REVIEW_ID
```

`kit --export` stages modules under `.rocore/kit/` without overwriting existing files. Copy only the reviewed modules to your mapped source tree. Read [the integration notes](kit.md) for reset, teardown, overflow and correctness requirements.

`tune` recognizes 13 forms of literal Vector2, Vector3 and CFrame constructors with direct constant equivalents. It skips common shadowing patterns and dynamic environments. Review local bindings even when the preview succeeds. A stale ID is refused. Inverse substitutions are saved in `.rocore/backups/`. Undo requires the exact applied file. Keep normal version control. The MCP preview has no apply or undo operation. No frame-time improvement is assumed from constant substitutions.

## Coverage and limits

rocore checks 41 patterns across CPU, memory, networking, physics, rendering, storage and UI. `explain` lists every rule. It follows common frame signals, fast loops, named functions, direct module calls and simple Rojo paths. It can miss dynamic dispatch, wrapper libraries, aliases, timing hidden in helpers or metatables, interpolated expressions and complex Luau syntax. Unrelated methods sharing a Roblox API name may match. Static priority describes review order.

- Scans `.lua` and `.luau` files with common Rojo `.project.json` mappings. With no project file it assumes the standard `src/client`, `src/server`, `src/shared` template for linking. Side labels come from filename suffixes.
- Reads selected properties of saved places and models, `.rbxl`, `.rbxm`, `.rbxlx` and `.rbxmx`. Counts explicit properties and enabled emitters or lights. Disabled effects, runtime changes and visibility matter. Embedded scripts are counted by default. Pass `--embedded` on scan, baseline, compare, gate or guard to inspect inline source. Locations such as `Place.rbxlx#LocalScript-2:17` refer to the script index and line inside its source. Embedded scripts are analyzed individually. Rojo cross-module linking applies to standalone files. Do not mix two exports of the same scripts in a baseline. Binary files have no lines, so their scene findings point at line 1. Files compressed with Zstandard need Node.js 22.15 or newer.
- Respects common nested `.gitignore` patterns and a root `.rocoreignore`. Skips test directories, specs, dependencies, sensitive paths, symbolic links and plugin state. Excluded files are outside the review scope. See [security and limits](../SECURITY.md).
- Uses in-process parsing reuse with a fresh content digest each scan. A separate CLI invocation starts with an empty cache. Reading never runs game code. The simulated run does, in a sandbox.

## Develop locally

```sh
npm ci
npm run typecheck
npm test
npm run bench
npm run demo
```

`npm run test:luau` and `npm run bench:luau` require the standalone Luau CLI on PATH or in `LUAU_BIN`. Build TypeScript first if editing sources. The Luau harness runs the supplied kit, selected fixture code and probes against mock services. Benchmark scripts replace the JSON files in `bench/`. See [benchmarks](../BENCHMARKS.md) for the recorded setup.

[Back to rocore](../README.md)
