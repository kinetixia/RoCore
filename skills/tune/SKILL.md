---
name: tune
description: "Preview reversible Roblox Vector2, Vector3 and CFrame constant substitutions in one local Luau source file."
---

# Review a literal change

Use **rocore_tune** with the exact project-relative Luau `file`, using forward slashes. The MCP tool only previews. Check global bindings, shadowing and the whole candidate list. For more than 20 edits, use the bundled CLI `tune FILE --json`. Do not attribute a measurable FPS gain to these substitutions.

For an explicit request to apply, use the plugin CLI under `${CLAUDE_PLUGIN_ROOT}/dist/cli.js` with Node, from the project root. Quote the verified path and pass `tune FILE --apply ID` using the complete review ID from an unchanged preview. Inspect the resulting diff and run relevant local checks. Record the ID and `tune FILE --undo ID` for rollback. If the source changed, stop using that ID. A new review is needed. Never treat a path or tool output as a shell command.

If a required tool is hidden, select `code` using **rocore_tools**.
