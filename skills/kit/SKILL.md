---
name: kit
description: "Choose and adapt reusable Roblox Luau modules for object pooling, scheduling, tag indexing, event cleanup or per-frame queue limits."
---

# Apply a kit module

Use **rocore_kit** without arguments to see the catalog. Request a single `name` to read it. Cadence coalesces cosmetic updates. TagIndex tracks additions and removals. Pool bounds reusable objects. Scope owns cleanup. FrameQueue limits the work started per step. DistanceBands varies visual update frequency by distance. LatestQueue combines pending state by key.

Inspect the user's module layout and lifecycle first. For an implementation request, integrate only the necessary modules using normal editing tools. Preserve existing project code and paths. Keep factories, resets, visits and jobs short and non-yielding. Check overflow, retries, teardown, repeated respawn and streamed-out objects. Validate behavior under sustained load and spikes. See the bundled docs/kit.md for examples.

If a required tool is hidden, select `code` using **rocore_tools**.
