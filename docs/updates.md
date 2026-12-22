# Installing and updating RoCore

RoCore distributes the compiled plugin on the `main` branch of `kinetixia/RoCore`. Each update includes the source, compiled server, CLI, skills, kit and version metadata. No GitHub Release or tag is required. Test new builds locally before publishing the branch.

## Choose a launcher

**Claude Code marketplace.** Run `/plugin marketplace add kinetixia/RoCore` and `/plugin install rocore@rocore`. Claude Code turns auto-update off for marketplaces that Anthropic doesn't run, so switch it on once:

1. Type `/plugin` and open **Marketplaces**.
2. Choose **rocore**, then **Enable auto-update**.

From then on Claude Code fetches new versions when it starts. They work after a restart or `/reload-plugins`. A plugin can't flip this switch for you. `updates status` recognizes this kind of installation and repeats these steps.

**Standalone ZIP or checkout.** Extract the distribution outside game projects. Node.js 20+ runs the checked-in JavaScript directly. Use `claude --plugin-dir "/absolute/path/to/RoCore"` from the game directory for a fixed copy. The original 0.1.0 launcher predates managed updates. Install 0.8.0 or a later copy once and run `updates enable`. Later versions then arrive by themselves, including the checks around edits. Check your version with `node dist/cli.js --version`.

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

## Pin and verify a local build

Choose a trusted full commit ID and use `git checkout --detach <commit>` in a clean clone. Keep the checkout outside the game directory. Leave automatic updates disabled and launch Claude Code with `--plugin-dir` pointing at this checkout. For offline use set `ROCORE_OFFLINE=1`. To roll back, relaunch from the previous pinned checkout.

For maintainers with the locked development dependencies installed, run `npm run verify:release` **before** any build. It compiles into a fresh temporary directory, compares the full file list and every byte with `dist/`, then checks the manifest, plugin, marketplace and runtime versions. Follow with `npm run typecheck` and `npm test`. These checks are local. File hashes detect drift relative to the selected manifest. They cannot establish who published the manifest.
