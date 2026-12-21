---
name: profile
description: "Collect or compare Roblox Studio frame intervals, slow frames, FPS, server heartbeat rate and sample memory changes. Use for profiling and before versus after timing."
---

# Profile a playtest

When Studio is open and playing, collect the capture with **rocore_studio** and `action: "measure"`. It saves a file for this tool. Use the manual probe only if that fails.

Use **rocore_profile** with `file` and optional `compare` for simple JSON filenames in .rocore/imports. For inline objects use `capture` and optional `after`. Set `target` to the requested 15–240 Hz or use 60. For a requested regression check pass `maxRegression` with the allowed integer percentage increase in p95 (0–100) for two matched captures. Never mix file and inline inputs. Set `report` when the user requests HTML.

If data is missing, request the generated code from **rocore_profile** with just `probe` set to client or server. For an authorized Studio playtest, discover the available Studio connector and verify that it supports the requested side and can return results. Run only the unmodified read-only probe in a running local Studio session. Without Studio access provide the code and the playtest steps. In the Command Bar print the returned JSON from a function wrapping the probe. Never upload captures or create persistent scripts for profiling.

Match device, graphics quality, player count, location, camera, route, side and viewport. Warm up before sampling. Compare several runs. Stop comparisons when the tool reports incompatible inputs. Report p95 and hitch counts with the sample size. Client frame intervals and server step intervals measure different things. A memory change over a few seconds is insufficient to identify a leak. For root cause, inspect the same interval in MicroProfiler.

If a required tool is hidden, select `timing` using **rocore_tools**.

When the result says the change is within noise, say that no difference was shown and record again. Never present it as an improvement or a regression. When it says the GPU sets the pace, look at shadows, transparency, particles and draw calls before scripts.
