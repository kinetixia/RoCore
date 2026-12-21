# Installing and updating RoCore

RoCore distributes the compiled plugin on the `main` branch of `kinetixia/RoCore`. Each update includes the source, compiled server, CLI, skills, kit and version metadata. No GitHub Release or tag is required. Test new builds locally before publishing the branch.

## Choose a launcher

**Claude Code marketplace.** Run `/plugin marketplace add kinetixia/RoCore` and `/plugin install rocore@rocore`. Use the marketplace update settings in Claude Code for this installation. Restart Claude Code to load the refreshed plugin. The CLI updater cannot change that client's plugin cache or settings.

**Standalone ZIP or checkout.** Extract the distribution outside game projects. Node.js 20+ runs the checked-in JavaScript directly. Use `claude --plugin-dir "/absolute/path/to/RoCore"` from the game directory for a fixed copy. The original 0.1.0 launcher predates managed updates. Install 0.2.0 or a later copy once to use them. Check your version with `node dist/cli.js --version`.

## Standalone update controls

Checks are off initially. In a trusted standalone RoCore installation use

```sh
node dist/cli.js updates status
node dist/cli.js updates enable
node dist/cli.js updates check
node dist/cli.js updates apply
```

`enable` changes local preferences. A running CLI checks at the next launch, then at most once per 24 hours automatically, including after a failed check. The MCP server checks in the background when enabled. Restart to use new server code. `check` explicitly reads the manifest. `apply` also installs an available newer version. Neither command changes the automatic preference.

- `updates disable` stops automatic checks and keeps the selected engine.
- `updates rollback` restores the previous verified engine or bundled copy and disables automatic checks.
- `updates path` performs a due check and returns the selected plugin directory. Use the original launcher to resolve this each time to load updated skill text and hook files as well.
- `ROCORE_OFFLINE=1` blocks update requests, including explicit checks and installations. Local verification of previously installed versions still runs.

For a POSIX shell in the game directory, with `PLUGIN` pointing to the original trusted copy, use

```sh
claude --plugin-dir "$(node "$PLUGIN/dist/cli.js" updates path)"
```

In PowerShell use `claude --plugin-dir (node "$PLUGIN/dist/cli.js" updates path)`. Keep using the original launcher to manage the installation. Do not mix marketplace and standalone updates for a single copy.

## Trust and rollback

The client only reads the official `https://raw.githubusercontent.com/kinetixia/RoCore/main/` channel. It verifies the size and SHA-256 digest of each file against `updates/stable.json`, checks permitted paths, package and plugin versions, server launch settings and static imports, and reuses matching local files. Any newly selected runtime can execute code on your machine. The manifest and runtime share one HTTPS origin. A matching digest does not independently authenticate the publisher. Use a fixed verified checkout or disable updates if you need a pinned version.

Managed copies live below `~/.rocore-updates/`, separated by the original installation path. The client stages and verifies a complete version before switching. Interrupted checks, mismatched downloads and unusable cached copies leave a verified fallback or the original installation available. An interrupted writer may leave a temporary lock for up to ten minutes. Game files and the original installation are preserved. No package installation, Git command or install script is required.

Upgrades across rule versions require fresh scan baselines and guard checkpoints. Keep the older checkout for historical comparisons. Locally generated reports remain readable.
