# Measure a change in Studio

## Connect Roblox Studio

RoCore uses the MCP server that comes with Roblox Studio on Windows and macOS. Open your place, then **Assistant**, **... > Settings > MCP Servers** (**Manage MCP Servers** in older versions), and turn on **Enable Studio as MCP server**. Run `/rocore:profile` to check that RoCore finds the place. This doesn't work from Claude on the web, because Studio runs on your computer.

## Measure from Claude Code

1. Start a playtest and go to the moment you want to measure.
2. Run `/rocore:profile measure`. It times the client for about 12 seconds. Ask for the server side separately. For stutters more than 2 seconds apart, use `seconds: 30`.
3. Change one thing, repeat the same route and compare the two files with `/rocore:profile`.

Each capture is saved in `.rocore/imports/` with the place, device, graphics quality, player count, instance count and a hash of the running code. Pairs with other conditions are refused. The instance count may differ by 5%. A scan with source `studio` has the same code hash, so matched profiler spans can raise the priority of a finding.

When PlayerMind has a live run open, a summary also goes to `.rocore/playtests/` and joins that run. A simulated phone changes the screen and input. Measure on a real phone before judging mobile performance.

This connection was tested against a simulated Studio and the official Luau runtime. It still needs a check in Roblox Studio itself. If it fails, use the manual steps below.

## Capture by hand

1. Pick a specific route and repeatable input. Record the device, target Hz, graphics quality, player count, resolution, camera position, warm-up and streaming state outside the JSON. Keep cold-start tests separate from steady-state ones.
2. Run `node /path/to/RoCore/dist/cli.js init` in the game project. Run the same CLI with `probe client` to print the Luau probe. Use `probe server` for Heartbeat intervals. Read the snippet before running it.
3. Start a **local Studio playtest** and select the correct client or server context. For a tool that returns the last Luau value, run the snippet unchanged. In a Studio Command Bar that expects a print, wrap the entire snippet as shown below. Leave the playtest running, without pausing or resizing it.

```luau
local function capture()
    -- Paste the full output of the probe command here, including its return.
end
print(capture())
```

4. Save only the resulting JSON object as `.rocore/imports/before.json`. Exclude timestamps, output prefixes, quotes around the whole result and any additional log lines. Repeat for `after.json`. With an authorized Studio connector Claude can supply the objects directly to `rocore_profile` using `capture` and `after`.
5. Run `profile before.json --compare after.json --target 60 --report`. Repeat several times. Use the same test and route when evaluating a patch. Investigate spikes with Studio MicroProfiler and script profiling. Network throughput and per-script CPU time are separate measurements.

The code checks Studio play mode and side. It waits once to warm up, then takes at least 30 intervals. It stops after the chosen time, 5 seconds for the printed probe, or 240 intervals per second, whichever comes first after that minimum. The client records PreRender intervals and viewport dimensions. The server records Heartbeat intervals. The client checks viewport and camera again at the end. Memory, GPU time on the client and Heartbeat work on the server come from Stats and are optional. The snippet uses HttpService for local JSON encoding. It creates no permanent listeners or instances.

For optional measurements and comparability checks, see [attaching profiler evidence](validation.md#attach-measurements-to-a-capture).

## Interpret the numbers

- The mean rate is 1,000 times the interval count divided by total milliseconds. The client rate approximates frame cadence. The server rate is a simulation signal frequency.
- p50, p95 and p99 use the nearest rank, sorted sample number `ceil(p × n)`. Expect greater noise in short captures, especially p99. All times are milliseconds. Probe values are rounded to 0.1 ms.
- The budget is 1,000 divided by target Hz. An interval over 105% of budget counts as over. Hitches count intervals of at least 50 ms independently. The longest streak includes a one-based start index. Each chart bar shows the local maximum within the listed sample range.
- The absolute gate checks the latest p95. `--max-regression 10` also holds the gate if the later p95 exceeds 110% of the earlier one. This optional comparison uses the reported p95 values at 0.01 ms precision. The range is 0–100 in whole percent.
- Different sides or viewport dimensions suppress the delta and hold the gate. Other setup differences require manual control. A short change in total process memory cannot establish a leak.

## Regular spikes

A loop with `task.wait(1)` that does too much work causes a stutter every second. RoCore looks for spikes that keep such a beat and lists the loops in your code whose wait fits. It measures the pause between two spikes, because the pause stays the same when the work takes longer. For work that a loop hands to another thread it also tries the time between the starts. Two loops with the same wait look the same, and so does a plugin or a bought model. Change the wait of one loop in a test copy. If the spikes follow, you found it.

Simulated 12-second recordings with a known loop, random hitches in half of them, at 30, 60 and 144 frames per second. The ranges cover three random seeds with 100 recordings each. The method was settled before these seeds were run. The middle column is version 0.7.0 on the same recordings.

| Wait of the loop | Right loop named first, 0.7.0 | Right loop named first now |
|---|---:|---:|
| 0.25 s | 43–51% | 100% |
| 0.5 s | 86–91% | 100% |
| 1 s | 98–100% | 99–100% |
| 1.5 s | 98–100% | 99–100% |
| 2 s | 96–99% | 97–99% |
| 3 s | 70–82% | 73–88% |
| 0.25 s, work in another thread | 24–30% | 100% |
| 0.5 s, work in another thread | 60–70% | 100% |
| 0.5 s next to a second loop of 2 s | 49–56% | 97–100% |

A 3-second loop runs only three or four times in 12 seconds. In a 30-second recording it was named in 88–95%. When a recording is too short for a loop in your code, RoCore says so.

Random hitches were taken for a beat in none of 600 recordings per seed. The simulated loops wait the way the method expects, so read these figures as a check of the method. Real games are messier. Run `node scripts/rhythm-bench.mjs 101` to repeat a seed.

The spike also appears in a [simulated run](guide.md#count-the-work-without-studio), without Studio and without noise. When no loop in the code fits by its written wait, a measurement looks there for one with the same pace.

## Change or noise

Two recordings of the same code never match exactly. RoCore resamples blocks of neighbouring frames and shows the range that holds the p95 change in 95% of the draws. A range that includes no change is reported as unclear. In the simulation, identical code was called different in 0–1.3% of 300 pairs per seed, and a 15% slowdown was always noticed. A flat 5% limit raised about as many false alarms, 1.0–1.3%, and can't tell a short noisy recording from a long steady one. The range covers noise inside the two recordings. It can't see that you took another route.

## Import contract

Use UTF-8 JSON, up to 256,000 bytes. Allowed keys are `v` (1), `side` (client or server), `ms` (30 to 10,000 positive intervals of 0.01–10,000 ms), optional `beforeMb` and `afterMb`, plus integer `width` and `height` for client recordings only. Use simple filenames such as `route-2.json`. The [example captures](../examples/captures) are synthetic and demonstrate the format.
## Repeated playtests

For repeated measurements put one plan and 6–24 distinct JSON captures inside `.rocore/imports/`. The [example directory](../examples/lab/) contains three matched pairs of **synthetic** recordings. Run `node scripts/lab-demo.mjs` from the plugin checkout for an isolated example. For a real comparison, use the following shape and supply fresh measurements for each filename.

```json
{
  "v": 1,
  "target": 60,
  "limits": {
    "minSamples": 120,
    "maxStreak": 3,
    "maxHitches": 1,
    "maxRegression": 5,
    "maxMemoryGrowthMb": 8
  },
  "pairs": [
    {"before":"route-a1.json","after":"route-b1.json"},
    {"before":"route-a2.json","after":"route-b2.json"},
    {"before":"route-a3.json","after":"route-b3.json"}
  ]
}
```

Run `node /path/to/RoCore/dist/cli.js lab plan.json --report` from the game root. Use `rocore_lab` with `file` set to `plan.json` through MCP. The default target is 60 Hz. The default minimum is 100 samples for each capture. All other thresholds are optional integers.

| Budget | Range | Check |
| --- | --- | --- |
| `minSamples` | 30–10,000 | Both recordings in each pair |
| `maxRegression` | 0–100 | Relative p95 increase in percent within each pair |
| `maxOverPct` | 0–100 | Percentage of later intervals above the tolerated budget |
| `maxStreak` | 0–10,000 | Longest uninterrupted series above the tolerated budget |
| `maxHitches` | 0–10,000 | Later intervals of at least 50 ms |
| `maxMemoryGrowthMb` | 0–10,000,000 | Later recording's memory change, missing readings also hold the check |

Use 3–12 pairs. Keep sampling windows comparable because raw counts depend on duration. Each pair gets the same weight. The dashboard shows the median of each group's p95 values, the median percentage change across pairs and the number of faster, slower and tied pairs. The median of ratios can differ from the ratio of medians. A single missed limit, short run or later p95 above the absolute budget gives HOLD (exit 3). A malformed plan or mismatched viewport or side gives an error (exit 1). The program cannot verify matching hardware, route, settings or independent collection. A repeated trial helps expose variability but does not establish statistical significance.
