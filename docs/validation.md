# Verify callbacks and timing

Start with `/rocore:scan`. A potential fast loop means a path to the next iteration lacks an adequate wait. Conditional branches merge on `end`. A returning or breaking path leaves the loop and `continue` reaches the next iteration. An interval from a runtime expression remains unknown. Helpers can yield and conditions can be correlated, so inspect the actual cadence before editing.

A site appears once even if multiple callbacks reach it. The CLI, JSON and HTML expose additional callers. The scan follows up to eight entry points per scope and keeps a separate opportunity to detect batched work. Paths through the same entry can merge. Dynamic keys, table mutation, shadowing and missing modules can leave a callback unresolved. A quiet review with unresolved signals needs runtime inspection.

## Recognize wait paths

A direct, visible, stable local helper can yield on every path, on some paths, on no path or at an unknown interval. The analyzer summarizes completed definitions in source order without expanding calls recursively. Conditional exits and optional calls cannot establish an unconditional wait. Numeric inner loops contribute a guaranteed iteration only for simple nonempty literal ranges. Iterators, dynamic bounds, recursion and deferred tasks need manual review.

RunService obtained from `game:GetService("RunService")` is a recognized emitter. A function connected through an unrecognized receiver can produce a potential hint. A known custom table does not establish a frame rate. Measure the actual event frequency.

## Attach measurements to a capture

Follow [the timing guide](timing.md) for a v1 capture. Merge optional fields into that capture only when measured for the same interval. The following fields are a synthetic illustration.

```json
{
  "conditions": {"scene":"shop","device":"phone","settings":"low","players":1,"instances":300},
  "cpuMs":5,
  "gpuMs":3,
  "networkKbps":120,
  "queueP95Ms":10,
  "spans":[
    {"file":"src/Radar.luau","line":4,"fn":"refresh","caller":"src/Main.client.luau:8","calls":50,"totalMs":100,"instances":40}
  ]
}
```

To enable priority matching, also copy the `revision` from the scan JSON for the exact build you profiled into the capture. The scan computes this 64-character fingerprint from the input scope, paths and content digests. Re-scan after edits. Use the exact `fn`, `file`, `line` and `via` fields from a finding for the span function, path, line and caller. The capture side must match the entry point. Include `conditions`. Unmatched, stale or incomplete evidence cannot increase a site's priority.

When several matching spans overlap, the ranking uses the largest measured contribution per callback, computed from mean time per call and calls per second. Static scheduler and storage risks retain priority. A higher ranking is a reason to investigate. The importer cannot establish causal attribution or validate a manually supplied revision against a running game.

Use mean CPU and GPU milliseconds per interval, mean network kilobits per second and p95 cosmetic queue delay in milliseconds. Use unique, relative Luau paths, exact line numbers and a short function identifier. For each of up to 32 spans, supply actual calls and cumulative milliseconds from a profiler. Count instances only when known. In a one-second recording the example yields 50 calls per second at 2 ms per call. Inclusive timings can overlap. The probe alone does not collect these fields. The importer accepts numeric summaries without executing profiler content or opening paths from a capture.

Use `profile before.json --compare after.json --report` or a lab plan with 3–12 alternating pairs. Keep the route, camera, graphics and warm-up constant. When supplied, conditions must match across recordings and duration differences may not exceed 10% of the longer run. With conditions absent on both sides, the result flags unverified comparability. Missing measurements stay unknown. A higher queue delay or memory delta can outweigh a better p95. Review both. A profiler span identifies measured work at a supplied location. A frame-rate change can have several causes.

A single profile has status `single`. A comparison reports `matched`, `unknown` or `mismatch`. The lab rejects mismatches. Under `limits`, choose any of `maxCpuMs`, `maxGpuMs`, `maxQueueP95Ms` and `maxMemoryGrowthMb`. A missing required reading on the after side holds the pair. An unknown comparison cannot confirm an improvement.

## Optional Studio smoke test

1. Use a disposable empty Studio place with one local client. Put the eight `kit/*.luau` modules under `ReplicatedStorage/rocoreKit` using their file stems as ModuleScript names.
2. Copy `test/studio.server.luau` into a Script in ServerScriptService and `test/studio.client.luau` into a LocalScript in StarterPlayerScripts. These scripts run only in Studio. Keep them out of production.
3. Start a client near spawn. Expect one intentional reset warning, queue latency and job timing in Output, then a smoke-test confirmation. The marker must appear, lose its tag, regain it and be destroyed. A timeout is inconclusive. Record all failures.
4. Repeat with StreamingEnabled on and off, low and high frame rates and a character reset. Separately test walking out of streaming range, teleporting and returning with the camera. Compare the live index to CollectionService and check for retained objects after cleanup. Repeat on the target devices and record their profiles. The smoke script cannot certify streaming eviction, device performance or garbage collection.

Use queue throttling or replacement only for disposable cosmetic work. Keep authoritative game events, purchases, saves, damage, input and physics on their required delivery paths.
