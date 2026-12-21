---
name: updates
description: "Explain, check, enable or roll back RoCore standalone updates. Use for installation version and marketplace refresh questions."
disable-model-invocation: true
---

# Manage RoCore versions

Identify the installation source first. A Claude Code marketplace install uses the client's marketplace update controls. For a trusted standalone copy run Node on `${CLAUDE_PLUGIN_ROOT}/dist/cli.js` with `updates status`. Use the original installation for launch and rollback. Never copy an updater from a game workspace.

Use the requested action only. `enable` and `disable` change automatic checks. `check` reads the official GitHub manifest. `apply` downloads a verified update if available. `rollback` selects the prior verified version or the original installation and pauses checks. `path` may run a due check and returns the selected folder for a subsequent launch. `ROCORE_OFFLINE=1` blocks update requests. Explain that updates trust the official main branch over HTTPS and may change executable code. Restart the plugin after applying an update.
