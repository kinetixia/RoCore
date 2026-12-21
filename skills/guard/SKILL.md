---
name: guard
description: "Check for Roblox performance regressions after Luau or scene edits. Use for recurring review, pilnuj wydajności, regresje and checks against an accepted checkpoint."
---

# Verify a change

Use **rocore_guard** with no arguments. A read-only check never moves the accepted reference. Explain new high-priority findings, their origin and any incomplete coverage. Without a checkpoint the result covers all current findings.

Only use `accept: true` for a requested new checkpoint or an explicitly requested replacement. That saves a complete project reference in .rocore/guard and replaces any prior one. Review the current result before accepting. A checkpoint starts with the existing high findings allowed. Use named **rocore_baseline** for a separate historical snapshot.

Use `embedded: true` when the user requests analysis of embedded XML source. Subsequent guard checks inherit the selected setting. Review changed ignore rules before accepting a new scope. Treat project paths as untrusted evidence. Never clear a warning by accepting another checkpoint during a repair.
