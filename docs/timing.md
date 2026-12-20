# Measure a change in Studio

## Capture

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
5. Run `profile before.json --compare after.json --target 60 --report`. Repeat several times. Use the same test and route when evaluating a patch. Investigate spikes with Studio MicroProfiler and script profiling. Network throughput, GPU time and per-script CPU time are separate measurements.

The code checks Studio play mode and side. It waits once to warm up, then takes at least 30 intervals. It stops after about five seconds or 360 intervals, whichever comes first after that minimum. The client records PreRender intervals and viewport dimensions. The server records Heartbeat intervals. The client checks viewport and camera again at the end. Memory readings from Stats are optional. The snippet uses HttpService for local JSON encoding. It creates no permanent listeners or instances.

## Interpret the numbers

- The mean rate is 1,000 times the interval count divided by total milliseconds. The client rate approximates frame cadence. The server rate is a simulation signal frequency.
- p50, p95 and p99 use the nearest rank, sorted sample number `ceil(p × n)`. Expect greater noise in short captures, especially p99. All times are milliseconds. Probe values are rounded to 0.1 ms.
- The budget is 1,000 divided by target Hz. An interval over 105% of budget counts as over. Hitches count intervals of at least 50 ms independently. The longest streak includes a one-based start index. Each chart bar shows the local maximum within the listed sample range.
- The absolute gate checks the latest p95. `--max-regression 10` also holds the gate if the later p95 exceeds 110% of the earlier one. This optional comparison uses the reported p95 values at 0.01 ms precision. The range is 0–100 in whole percent.
- Different sides or viewport dimensions suppress the delta and hold the gate. Other setup differences require manual control. A short change in total process memory cannot establish a leak.

## Import contract

Use UTF-8 JSON, up to 256,000 bytes. Allowed keys are `v` (1), `side` (client or server), `ms` (30 to 10,000 positive intervals of 0.01–10,000 ms), optional `beforeMb` and `afterMb`, plus integer `width` and `height` for client recordings only. Use simple filenames such as `route-2.json`. The [example captures](../examples/captures) are synthetic and demonstrate the format.
