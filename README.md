<p align="center">
  <picture>
    <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/banner-still.webp">
    <img src="docs/images/banner.webp" width="100%" alt="rocore spelled in black bricks on a yellow plate. A glowing core beats inside the second O while tall orange frame bars spike behind the letters, then the bars drop and the beat slows down">
  </picture>
</p>

<h1 align="center">Find the work your Roblox game repeats every frame</h1>

In the picture the core beats too often and the frame bars behind it spike. Once the work slows down, the spikes are gone. rocore is a Claude Code plugin that looks for that kind of work in your Luau code. It shows you the line that does it and the callback that keeps calling it, counts how much work your code does without opening Studio, and can time the game in Studio before and after your change.

<p align="center">
  <a href="#install"><strong>Install</strong></a> &nbsp;&nbsp;
  <a href="#example">Example</a> &nbsp;&nbsp;
  <a href="#commands">Commands</a> &nbsp;&nbsp;
  <a href="BENCHMARKS.md">Benchmarks</a> &nbsp;&nbsp;
  <a href="CHANGELOG.md">Changelog</a> &nbsp;&nbsp;
  <a href="docs/START-PL.md" lang="pl">Po polsku</a>
</p>

## Install

You need **Node.js 20+** and **Claude Code**. Open your Roblox project in Claude Code and run these two commands, one at a time.

```text
/plugin marketplace add kinetixia/rocore
```

```text
/plugin install rocore@rocore
```

Restart Claude Code and run **`/rocore:scan`**. It puts the places worth checking first at the top, with the file, the caller and what to check next. Ask for a report and it lands in `.rocore/reports/latest.html`.

Scripts only in Roblox Studio? Turn on Studio's MCP server and scan the open place. No export needed.

[Studio setup](docs/timing.md#connect-roblox-studio) · [Local installation](docs/guide.md#choose-a-project) · [Automatic updates](docs/updates.md)

## Example

**Why does the radar search the entire island every frame?**

rocore found this in Beacon Island, a small sample game. One callback starts three jobs that repeat every frame. The first one goes through the entire world just to find the nearest beacon.

<p>
<picture>
  <source media="(max-width: 600px)" srcset="docs/images/trace-phone.svg">
  <img src="docs/images/trace.svg" width="100%" alt="rocore starts at the PreRender callback in Radar.client.luau line 8 and finds three pieces of repeated work: a search through the whole world in Radar.luau line 5, a remote sent in line 13 and a label rewritten in line 12">
</picture>
</p>

Orange means high priority, so look there first.

The revised radar tracks tagged beacons and refreshes the display at 10 Hz. A local Luau replay compares both versions as a nearby beacon enters and leaves.

<p>
<picture>
  <source media="(max-width: 600px)" srcset="docs/images/radar-phone.svg">
  <img src="docs/images/radar.svg" width="100%" alt="Cosmetic updates sent in 600 simulated frames: 600 before the change, 100 after it">
</picture>
</p>

**Both versions picked the same target at all 100 shared checkpoints.** The replay counts calls using mock services. Check input latency and frame time on a real device before adopting the lower update rate.

<details>
<summary><strong>Run the sample scan yourself</strong></summary>

From the rocore directory, run the bundled CLI. It reads the example scripts and saves a local report.

```sh
node dist/cli.js scan --root examples/island --report
node dist/cli.js explain world-walk
```

Open `examples/island/.rocore/reports/latest.html`. Find `world-walk` and follow the `via` location back to the client callback.

To reproduce the separate replay, install the standalone Luau CLI, put it on your PATH or set `LUAU_BIN`, then run `npm run test:luau`.

[The sample game](examples/README.md) · [Replay results and limits](BENCHMARKS.md#3-beacon-island-before-and-after-a-radar-change)

</details>

## It works by itself

You don't need a command. Ask Claude to change your game, and rocore compares the project before and after:

1. Before the first edit of a session it remembers which slow spots were already there.
2. After each edit it reports only what that edit brought in. It stays quiet when there is nothing new.
3. It also runs your game's code in a simulated Roblox and compares the work per frame, regular spikes, network traffic and leaks with the start of the session.
4. If a high-priority finding is still open when Claude wants to finish, rocore asks it once to look at the code.

This works on local files only and never changes your code. It doesn't touch projects without Roblox files. Set `ROCORE_GUARD=off` to turn it off.

## Commands

You only need these when you want to be sure.

| Command | What it checks |
| --- | --- |
| `/rocore:optimize` | Where to start when the game stutters |
| `/rocore:scan` | Work that repeats, and what your edits added |
| `/rocore:profile rehearse` | The busiest code, a fuller server and what one click costs, without Studio |
| `/rocore:profile` | Is it faster than before |
| `/rocore:kit` | Ready modules, such as an object pool |
| `/rocore:updates` | How your copy gets new versions |

[Full command guide](docs/guide.md#pick-a-command) · [Simulated run](docs/guide.md#count-the-work-without-studio) · [Terminal workflow](docs/guide.md#try-it-without-claude) · [Coverage and limits](docs/guide.md#coverage-and-limits)

## Reading a result

- **Source** findings identify repeated work and the callbacks that trigger it. A high priority tells you where to look first.
- **Simulated run** counts come from your own code, which really ran. They compare code with code. They are not milliseconds and leave out rendering, physics and the engine's own work.
- **Comparison** reports show which findings changed since a baseline. Inspect the diff and verify that the game still behaves correctly.
- **Playtest** measurements come from Studio captures. Use the same device, route and graphics settings before and after the edit. So far the Studio connection has only been tested against a simulated Studio.

## Together with playermind

<p>
<a href="https://github.com/kinetixia/playermind">
<picture>
  <source media="(prefers-reduced-motion: reduce)" srcset="docs/images/together-still.webp">
  <img src="docs/images/together.webp" width="100%" alt="A blocky player walks from the frame bars on the yellow rocore plate, hops over the seam and reaches a green flag on the pink playermind plate">
</picture>
</a>
</p>

playermind plays a journey in Studio and checks whether a player can finish it. With both plugins installed, rocore finds that run by itself and adds frame timing to it. You see which step of the game was slow, on which device and with how many players. Without Studio both plugins share one simulated run after each edit: playermind says what broke, rocore says what got heavier. Each plugin also works alone.

Both also get along with the other Kinetixia plugins. A change taken back with [oops](https://github.com/kinetixia/oops) is checked like an edit, and big maps saved as `.rbxmx` are read as part of the game. In a three.js, Godot, Unity or Unreal project both step aside: they check nothing, write nothing and offer one tool instead of all of them, so [cobblecat](https://github.com/kinetixia/cobblecat), [kimpact](https://github.com/kinetixia/kimpact), [ruckus](https://github.com/kinetixia/ruckus) and [ferret](https://github.com/kinetixia/ferret) work there undisturbed.

**[Open playermind](https://github.com/kinetixia/playermind)**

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
  <sub>Made by Kinetixia for people who build on Roblox. MIT license. Not affiliated with Roblox Corporation.</sub>
</p>
