<h1 align="center">RoCore</h1>

<p align="center">
  <strong>Find the work your Roblox game repeats every frame.</strong><br>
  A Claude Code plugin and local CLI for Luau performance reviews and Studio timing data.
</p>

<p align="center">
  <a href="#install"><strong>Install</strong></a> &nbsp;·&nbsp;
  <a href="#example">Example</a> &nbsp;·&nbsp;
  <a href="#commands">Commands</a> &nbsp;·&nbsp;
  <a href="BENCHMARKS.md">Benchmarks</a> &nbsp;·&nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp;·&nbsp;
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

```text
Cosmetic sends  ·  600 simulated frames

Original   ██████████████████   600
Revised    ███                  100
```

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

## Commands

| What you want to check | Start with |
| --- | --- |
| Which calls repeat inside a frame or loop? | [`/rocore:scan`](docs/guide.md#run-a-scan) |
| What should I investigate first when a scene stutters? | [`/rocore:optimize`](docs/guide.md#read-the-result) |
| Which place is open in Studio, and how fast does it run right now? | [`/rocore:studio`](docs/timing.md#measure-from-claude-code) |
| Did an edit introduce more work? | [`/rocore:guard`](docs/guide.md#guard-a-change) |
| Did frame times improve on the same route? | [`/rocore:profile`](docs/timing.md#interpret-the-numbers) |
| Do repeated playtests meet my performance limits? | [`/rocore:lab`](docs/timing.md#repeated-playtests) |
| How can I keep track of tagged objects as they stream in? | [`/rocore:kit`](docs/kit.md#cadence-scope-and-tagindex) |

<details>
<summary><strong>Browse all commands</strong></summary>

Use these names after `/rocore:` in Claude Code.

| Task | Commands |
| --- | --- |
| Investigate a symptom or review the project | `scan` · `optimize` |
| Save a reference and check for regressions | `baseline` · `compare` · `guard` |
| Find the open place, measure a playtest and compare captures | `studio` · `profile` · `lab` |
| Review Luau modules and preview constant substitutions | `kit` · `tune` |
| Check your installation | `updates` |

[Full command guide](docs/guide.md#pick-a-command) · [Terminal workflow](docs/guide.md#try-it-without-claude) · [Coverage and limits](docs/guide.md#coverage-and-limits)

</details>

## Reading a result

- **Source** findings identify repeated work and the callbacks that trigger it. A high priority tells you where to look first.
- **Comparison** reports show which findings changed since a baseline. Inspect the diff and verify that the game still behaves correctly.
- **Playtest** measurements come from Studio captures. Use the same device, route and graphics settings before and after the edit.

> [!TIP]
> Run `/rocore:baseline before-radar` before editing, then `/rocore:compare before-radar` afterward. Use `/rocore:profile` to see whether frame times changed.

## Together with PlayerMind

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
  <a href="https://github.com/kinetixia/PlayerMind">PlayerMind</a> &nbsp;·&nbsp; Player journeys &nbsp;&nbsp; / &nbsp;&nbsp;
  <strong>RoCore</strong> &nbsp;·&nbsp; Game performance<br>
  <sub>Roblox tools by <a href="https://github.com/kinetixia">Kinetixia</a> &nbsp;·&nbsp; <a href="LICENSE">MIT license</a></sub>
</p>
