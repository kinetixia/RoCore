---
name: compare
description: "Compare current Luau and Roblox scene findings with a saved RoCore baseline. Use to review a regression or verify the effect of code changes."
---

# Check a change

Use **rocore_scan** with `baseline` set to the requested reference name. When unspecified, inspect the names under .rocore/baselines and identify the intended reference from context. Never overwrite or silently recreate a missing baseline.

Check the same scope and scan version. A rename can show as a new group plus a missing one. Groups count each rule in each file, so a new site can replace an old site undetected. Review the diff. Explain new, retained and no-longer-flagged counts and the gate decision. If coverage is incomplete, report missing counts as unknown. Compare timings separately via **rocore_profile** or pass `file` and `compare` to the scan.

If a required tool is hidden, select `review` using **rocore_tools**.
