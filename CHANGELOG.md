# Changes

## 0.16.0

Steps aside in games that are not for Roblox. Tried in Claude Code on a three.js game with oops, stunttux, cobblecat, kimpact, ferret and ruckus installed.

- **Recognises three.js, Babylon.js, Phaser, PixiJS, PlayCanvas, Godot, Unity and Unreal projects.** There Claude gets one rocore tool instead of 10, and that one answers that this is no Roblox game. Before, it reported an incomplete scan and asked for a Roblox file.
- A folder that also holds a Roblox game, such as a game next to its website, works as before.
- The skills name Roblox in their descriptions, so they are not picked for a browser game.
- Roblox maps from streetsmith are history: that plugin is now cobblecat and makes maps for other engines. Big `.rbxmx` maps are still read.

## 0.15.0

Update playermind to 0.26.0 at the same time.

- **Reads big maps.** `.rbxmx` and `.rbxlx` files up to 64 MB and 400,000 objects, before 16 MB and 100,000. A city street from [streetsmith](https://github.com/kinetixia/streetsmith) with 42,751 parts was left out before, which kept every check at "incomplete".
- **An undo with [oops](https://github.com/kinetixia/oops) is checked like an edit.** If it brings a slow loop back, Claude is told.
- Edits in folders that belong to tools, such as `.streetsmith`, no longer start a check.
- The shared simulator is the one from playermind 0.26.0. It reads a big map once per check.
- Tested without Roblox Studio.

## 0.14.0

Update playermind to 0.25.0 at the same time.

- **What happens when the server fills up.** The rehearsal counts with two players and again with six. Work or messages that grow faster than the number of players are reported with an estimate for 30.
- **What one click costs.** Every button, prompt and pad is measured by itself: work on the server and the client, messages, new instances and saves. The costliest are listed, and those over a limit are reported.
- The shared simulator is the one from playermind 0.25.0. It tries every action from many states and reads labels that share one name.
- Tested without Roblox Studio.

## 0.13.0

Update playermind to 0.24.0 at the same time. Both names are written in lower case from now on.

- **Edits no longer wait for the whole rehearsal.** It runs in the background, and its result comes with the next edit or at the end. In a project with 600 scripts an edit took about 16 seconds longer with both plugins and now takes about 3.
- A rehearsal that was cut short says so, also after an edit.
- A damaged checkpoint file gives a clear message that says what to do.
- The shared simulator is the one from playermind 0.24.0. It presses every button and gets further in heavy games. Work is still counted before anything is skipped.
- Tested without Roblox Studio.

## 0.12.0

Update playermind to 0.23.0 at the same time.

- New rule `growing-table`: a table that gets longer on every frame or in an endless loop and is never emptied.
- The rehearsal counts properties and attributes that the server changes all the time, because every change is sent to every player.
- **No question about a finding that is already gone.** Before Claude is asked at the end, the project is scanned again. A change that was undone outside the editor, for example with git, no longer counts.
- The shared simulator is the one from playermind 0.23.0. Its player gets further in a game, so more of its work is counted.
- Tested without Roblox Studio.

## 0.11.0

Update playermind to 0.22.0 at the same time.

- **Too many saves are counted.** More than 20 data store writes per minute for one player who stands still is reported, more than 40 as high.
- New low hint `zone-check`: a zone is searched on every frame. It can show up as new against a saved baseline.
- **`1 / 5` counts as a pause like `0.2`.** A callback that works five times per second was reported as if it worked on every frame.
- Scripts with `if a then b else c` as a value inside a call or a table are read to the end. Before, the scan could call their blocks unbalanced and leave them out.
- The simulated player uses things again and again, so work and leaks that only appear while playing are counted.
- A saved map next to a project one folder down is read with it. A long file path is no longer hidden as if it were a key.
- The shared simulator is the one from playermind 0.22.0.

## 0.10.0

Update playermind to 0.21.0 at the same time.

- **rocore reads `.rbxl` and `.rbxm` in every scan.** Parts, shadows, lights, particles, transparent parts and invisible colliders are counted as in the XML formats, and `--embedded` reads the scripts inside. Such a file no longer makes a scan incomplete. In a folder with only a saved `.rbxl`, an open Studio place still comes first.
- Binary files have no lines, so scene findings point at line 1. An older `.rbxm` that holds XML is read as XML. A damaged file is reported and the rest of the scan goes on.
- **`/rocore:optimize` starts in hosted Claude Code sessions.** They refuse a skill that brings hooks of its own. The hooks are in `hooks/hooks.json` only, as before.
- A hostile place file can no longer describe an endless tree.
- The shared simulator is the one from playermind 0.21.0.
- Rules are unchanged. Saved baselines and accepted checkpoints stay valid.

## 0.9.1

Fixes for stability. Update playermind to 0.20.1 at the same time.

- **Every Claude session keeps its own files.** Two sessions in one project shared `watch.json`, `work.json` and the automatic reference `auto.json`, so one could erase the warnings of the other. Each has its own now. Files of sessions that ended more than a week ago are removed.
- **A failed count is no longer a clean one.** When the simulated run gives no result, the earlier high warnings stay open, rocore says that the last edit could not be counted, and the question at the end says so too. A script that broke, or a run that was cut short, doesn't clear a warning either.
- `rocore_guard` takes a `session` and `guard` takes `--session CODE`, to see what one session brought in. The code is in rocore's message. Without it the newest reference is used and named.
- Saving a file is tried again when Windows briefly holds it, for example during a virus scan.
- Rules are unchanged. Saved baselines and accepted checkpoints stay valid.

## 0.9.0

- **rocore counts how much work your code does, without Studio.** It runs the game's own Luau code in a simulated Roblox with one player and lists the busiest callbacks, regular spikes, repeated searches, busy remotes, steady streams of new instances and leaks. `/rocore:profile rehearse`, `rocore_rehearse` and `rocore rehearse` start it.
- Around every edit it compares with the start of the session, for example "client work per frame went from 1,290 to 2,978 units (+131%)", and names the line.
- Loops are found with their real pace, also slow ones and those whose wait comes from a setting. In a test with 32 planted loops from 0.25 s to 20 s all were found. A Studio measurement uses this when it can't name the loop behind a spike.
- A scan says how often a flagged line really ran.
- Saved places are read directly: `.rbxl`, `.rbxlx`, `.rbxm` and `.rbxmx`.
- With playermind 0.20.0 both plugins share one run.
- Game code runs in a sandbox without files, network or processes. `ROCORE_REHEARSAL=off` turns it off.
- Rules are unchanged. Saved baselines and accepted checkpoints stay valid.
- Units are counts, not milliseconds, and were not compared with Roblox Studio itself.

## 0.8.0

- rocore works without commands. It remembers the project before the first edit of a session, reports what each edit brings in and asks once about high-priority findings that are still open at the end. It reads local files only and stays out of projects that aren't Roblox. Before, this worked only while `/rocore:optimize` was active and listed old findings too.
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
- Read GPU time per frame on the client and Heartbeat work on the server. When the GPU sets the pace, rocore stops suggesting script changes.
- Studio measurements take 12 seconds by default. Choose 5 to 30 with `seconds` or `--seconds`.
- Pass the interval and its loop to playermind 0.17.0 during a live run.
- Saved baselines and guard checkpoints stay valid.
- Tested with simulated recordings, a simulated Studio and the official Luau runtime, not in Roblox Studio itself.

## 0.6.1

- Wait until all open Studio windows have reported before choosing one. The first answer can miss the right place.
- Read the place ID from the window name, where current Studio versions put it, and ignore windows without a place.
- Read scripts in smaller steps so that Studio freezes for a shorter time in large games.
- Fixed the Studio tests with `LUAU_BIN`. They used simulated answers instead of the Luau runtime. The read-only Studio scripts now pass in it, and a test fails if the runtime is skipped.

## 0.6.0

- Added `/rocore:studio`, `rocore_studio` and CLI `studio`. rocore finds the open Roblox Studio place for the project and shows which scripts differ from the folder.
- Review a game without exporting scripts. Scan, baseline, compare, gate and guard accept Studio as the source. A folder without scripts uses it by itself. Script text is never written to disk.
- Measure a running playtest in one step. The capture carries the device, player count, graphics quality, instance count and a hash of the running code.
- Work with playermind 0.15.0. Timing measured during its live run joins that run.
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
