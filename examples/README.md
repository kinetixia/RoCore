# Beacon Island

The `island` tree is a small synthetic Rojo review fixture. It contains four scripts and a separate XML inventory sample. It deliberately omits the live world, HUD, boats, wake template and remote consumer. It is intended for code review and the bundled mock replay. Never deploy this fixture as a game.

From the repository root run

```sh
node dist/cli.js scan --root examples/island --report
node scripts/demo.mjs
```

The first command produces a static report under the fixture's `.rocore` folder. The second writes `bench/demo.html` with two invented timing series for testing the charts. Neither series was recorded during the radar replay.

The `revised` tree contains two replacement scripts. The benchmark copies them and the Scope, Cadence and TagIndex modules into a temporary copy of the fixture. The cosmetic direction and HUD refresh at 10 Hz. The controller assumes a stable HUD lifetime and should be rebound if the HUD is recreated. In a real game, verify that the server permits the changed rate, define tie-breaking for equally near beacons and test responsiveness. Keep gameplay-critical inputs separate.

`npm run test:luau` replays the original and revised clients against mocked services over 600 steps, including a nearer beacon joining and leaving. It compares each of 100 common HUD update points and counts sends. `npm run bench` validates the change in scan findings. Full data and limitations are in [BENCHMARKS.md](../BENCHMARKS.md).
