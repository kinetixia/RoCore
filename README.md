<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/banner-still.webp">
    <img src="docs/images/banner.webp" width="100%" alt="RoCore spelled in black bricks on a yellow plate. A glowing core beats inside the second O while tall orange frame bars spike behind the letters, then the bars drop and the beat slows down">
  </picture>
</p>

<h1 align="center">Find the work your Roblox game repeats every frame</h1>

In the picture the core beats too often and the frame bars behind it spike. Once the work slows down, the spikes are gone. RoCore is a Claude Code plugin that looks for that kind of work in your Luau code. It shows you the line that does it and the callback that keeps calling it, and it can time the game in Studio before and after your change.

<p align="center">
  <a href="#install"><strong>Install</strong></a> &nbsp;&nbsp;
  <a href="#example">Example</a> &nbsp;&nbsp;
  <a href="#commands">Commands</a> &nbsp;&nbsp;
  <a href="BENCHMARKS.md">Benchmarks</a> &nbsp;&nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp;&nbsp;
  <a href="docs/START-PL.md" lang="pl">Po polsku</a>
</p>

## Install

With **Node.js 20+** installed, open **Claude Code** in your Roblox project. RoCore reads scripts on disk and uses Rojo mappings to follow calls between files. If your scripts exist only in Roblox Studio, open the place, [turn on its MCP server](docs/timing.md#connect-roblox-studio) and scan. No export needed.

```text
/plugin marketplace add kinetixia/RoCore
/plugin install rocore@rocore
```

Restart Claude Code and run **`/rocore:scan`**. You'll get a prioritized review with file locations, callers and a suggested next check. Ask for an offline report to save it to `.rocore/reports/latest.html`.

[Local installation](docs/guide.md#choose-a-project) · [Studio setup](docs/timing.md#connect-roblox-studio) · [Automatic updates](docs/updates.md)

## Example

**Why does the radar search the entire island every frame?**

In [Beacon Island](examples/README.md), RoCore traces a `PreRender` callback in [Radar.client.luau](examples/island/src/client/Radar.client.luau#L8) to [Radar.closest](examples/island/src/shared/Radar.luau#L5). The function walks the entire world to find the nearest beacon. The client also sends a cosmetic update on every frame.

The [revised radar](examples/revised/src/client/Radar.client.luau) tracks tagged beacons and refreshes the display at 10 Hz. A local Luau replay compares both versions as a nearby beacon enters and leaves.

<p>
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/radar-dark.svg">
  <img src="docs/images/radar-light.svg" width="100%" alt="Cosmetic updates sent in 600 simulated frames: 600 before the change, 100 after it">
</picture>
</p>

**Both versions picked the same target at all 100 shared checkpoints.** The replay counts calls using mock services. Check input latency and frame time on a real device before adopting the lower update rate.

<details>
<summary><strong>Run the sample scan locally without Claude</strong></summary>

From the RoCore directory, run the bundled CLI. It reads the example scripts and saves a local report.

```sh
node dist/cli.js scan --root examples/island --report
node dist/cli.js explain world-walk
```

Open `examples/island/.rocore/reports/latest.html`. Find `world-walk` and follow the `via` location back to the client callback.

To reproduce the separate replay, install the standalone Luau CLI, put it on your PATH or set `LUAU_BIN`, then run `npm run test:luau`. See the [replay results and limits](BENCHMARKS.md#3-beacon-island-before-and-after-a-radar-change).

</details>

## It works by itself

You don't need a command. Ask Claude to change your game, and RoCore compares the project before and after:

1. Before the first edit of a session it remembers which slow spots were already there.
2. After each edit it reports only what that edit brought in. It stays quiet when there is nothing new.
3. If a high-priority finding is still open when Claude wants to finish, RoCore asks it once to look at the code.

This reads local files only and never changes your code. It doesn't touch projects without Roblox files. Set `ROCORE_GUARD=off` to turn it off.

## Commands

You only need these when you want to be sure.

| What you want to check | Command |
| --- | --- |
| What should I investigate first when the game stutters? | [`/rocore:optimize`](docs/guide.md#read-the-result) |
| Which calls repeat inside a frame or loop? What did my edits add? | [`/rocore:scan`](docs/guide.md#run-a-scan) |
| How fast does the open place run right now? Is it faster than before? | [`/rocore:profile`](docs/timing.md#measure-from-claude-code) |
| Is there a ready module for pooling, cleanup or tagged objects? | [`/rocore:kit`](docs/kit.md#cadence-scope-and-tagindex) |

`/rocore:updates` explains how your copy gets new versions. [Full command guide](docs/guide.md#pick-a-command) · [Terminal workflow](docs/guide.md#try-it-without-claude) · [Coverage and limits](docs/guide.md#coverage-and-limits)

## Reading a result

- **Source** findings identify repeated work and the callbacks that trigger it. A high priority tells you where to look first.
- **Comparison** reports show which findings changed since a baseline. Inspect the diff and verify that the game still behaves correctly.
- **Playtest** measurements come from Studio captures. Use the same device, route and graphics settings before and after the edit. So far the Studio connection has only been tested against a simulated Studio.

> [!TIP]
> For a comparison that lasts longer than one session, ask RoCore to save a named reference such as `before-radar` and compare with it later. Use `/rocore:profile` to see whether frame times changed.

## Together with PlayerMind

<p><img src="docs/images/together.webp" width="100%" alt="A blocky player walks from a pink plate with the letters PM to a yellow plate with the letters RO, where one frame bar is much taller than the rest"></p>

[PlayerMind](https://github.com/kinetixia/PlayerMind) plays a journey in Studio and checks whether a player can finish it. With both plugins installed, `rocore_studio` finds that run by itself and adds frame timing to it. You see which step of the game was slow, on which device and with how many players. Each plugin also works alone.

## Documentation

[Usage guide](docs/guide.md) · [Luau kit](docs/kit.md) · [Timing guide](docs/timing.md) · [Profiler data](docs/validation.md) · [MCP settings](docs/guide.md#configure-the-mcp-server) · [Privacy](PRIVACY.md) · [Security](SECURITY.md)

<details>
<summary>Development and project background</summary>

The repository includes the compiled plugin. To develop locally, run the following from the repository root.

```sh
npm ci
npm run typecheck
npm test
npm run bench
```

[Development setup](docs/guide.md#develop-locally) · [Studio smoke test](docs/validation.md#optional-studio-smoke-test) · [Notices](NOTICE.md)

</details>

---

<p align="center">
  <sub>Made by <a href="https://github.com/kinetixia">Kinetixia</a> for people who build on Roblox. <a href="LICENSE">MIT license</a>. Not affiliated with Roblox Corporation.</sub>
</p>
