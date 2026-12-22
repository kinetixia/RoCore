import test, { afterEach } from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { join, resolve } from "node:path";
import { setLauncher } from "../dist/studio/client.js";
import { resetSessions } from "../dist/studio/project.js";
import { revisionOf, stampOf } from "../dist/studio/session.js";
import { studio } from "../dist/studio/ops.js";
import { review } from "../dist/ops.js";
import { guard } from "../dist/guard.js";
import { compatible } from "../dist/measurements.js";
import { RULE_SET } from "../dist/types.js";
import { makeRoot, put } from "../scripts/fixture.mjs";

// The other tests run with Studio off, so none of them can reach a real window.
delete process.env.ROCORE_STUDIO;
afterEach(() => { setLauncher(undefined); resetSessions(); });

async function open(t, studios, extra = {}) {
  const dir = await makeRoot(), file = join(dir, "world.json"), log = join(dir, "log");
  const world = { studios, log, ...extra };
  const save = () => fs.writeFile(file, JSON.stringify(world));
  t.after(async () => {
    const asked = (await fs.readFile(log, "utf8").catch(() => "")).includes("-- Read-only");
    const real = !!(await fs.stat(log + ".vm").catch(() => null));
    await fs.rm(dir, { recursive: true, force: true });
    // Without this check a lost LUAU_BIN would quietly fall back to the JavaScript answers.
    if (process.env.LUAU_BIN) assert.equal(asked, real, "the scripts ran outside the Luau VM");
  });
  await save();
  setLauncher({ command: process.execPath, args: [resolve("scripts/fake-studio.mjs"), file, process.env.LUAU_BIN ?? ""], settle: 5 });
  return { world, save, calls: async () => (await fs.readFile(log, "utf8").catch(() => "")).trim().split("\n").filter(Boolean).map(l => JSON.parse(l)) };
}
const island = async () => Promise.all([
  ["src/client/Radar.client.luau", ["StarterPlayer","StarterPlayerScripts","Client","Radar"], "LocalScript"],
  ["src/shared/Radar.luau", ["ReplicatedStorage","Shared","Radar"], "ModuleScript"],
].map(async ([f, names, className]) => ({ names, className, source: await fs.readFile("examples/island/" + f, "utf8") })));
async function copy(t) {
  const root = await makeRoot(t);
  await fs.cp("examples/island", root, { recursive: true, filter: p => !p.includes(".rocore") });
  return root;
}
const all = async dir => (await Promise.all((await fs.readdir(dir, { recursive: true, withFileTypes: true })).filter(f => f.isFile()).map(f => fs.readFile(join(f.parentPath, f.name), "utf8")))).join("\n");
const run = "run-20261221T220528Z-91c754";
const playtest = (over = {}) => JSON.stringify({ v: 1, runId: run, journey: "J-first-upgrade", profile: "first-time", device: "desktop", players: 1, startedAt: new Date().toISOString(), ...over });

test("a place without exported scripts gets the same review as its files", async t => {
  const scripts = await island();
  const disk = await copy(t);
  // Leave only the two scripts that the place holds.
  await fs.rm(join(disk, "src"), { recursive: true });
  await fs.rm(join(disk, "Harbor.rbxmx"));
  for (const [i, f] of ["src/client/Radar.client.luau", "src/shared/Radar.luau"].entries()) await put(disk, f, scripts[i].source);
  const folder = (await review(disk, { source: "folder" })).data;
  scripts[0].source += "\n-- PRIVATE_COMMENT_7731\n";
  await open(t, [{ id: "a", name: "Beacon Island", scripts }]);
  const root = await makeRoot(t);
  const r = await review(root, { report: true });
  assert.match(r.text, /Read from Studio · Beacon Island · only open place/);
  assert.deepEqual(r.data.findings.map(f => f.rule).sort(), folder.findings.map(f => f.rule).sort());
  const walk = r.data.findings.find(f => f.rule === "world-walk");
  assert.equal(walk.file, "studio/ReplicatedStorage/Shared/Radar.luau");
  assert.match(walk.via, /studio\/StarterPlayer/);
  assert.deepEqual(await fs.readdir(root), [".rocore"]);
  assert.ok(!(await all(root)).includes("PRIVATE_COMMENT_7731"));
});

test("a folder with scripts stays the source unless Studio is requested", async t => {
  const s = await open(t, [{ id: "a", name: "Island", scripts: await island() }]);
  const root = await copy(t);
  assert.equal((await review(root)).data.studio, undefined);
  assert.equal((await s.calls()).length, 0);
  assert.equal((await review(root, { source: "studio" })).data.studio.name, "Island");
  await assert.rejects(review(root, { source: "studio", embedded: true }), /one source/);
});

test("disabled and unreadable scripts are counted, and closed Studio leaves a clear warning", async t => {
  await open(t, [{ id: "a", name: "X", scripts: [
    { names: ["Workspace","Off"], className: "Script", disabled: true, source: "while true do end" },
    { names: ["Workspace","Locked"], className: "Script", source: null },
    { names: ["Workspace","On"], className: "Script", source: "print(1)" },
  ] }]);
  const root = await makeRoot(t);
  const { data } = await review(root);
  assert.equal(data.scripts, 1);
  assert.equal(data.partial, true);
  assert.equal(data.findings.length, 0);
  resetSessions();
  await open(t, [], { list: "No studios connected" });
  const { data: none } = await review(root);
  assert.ok(none.warnings.some(w => w.startsWith("Studio · No open place found")));
});

test("detect picks the window with the same code and names what differs", async t => {
  const scripts = await island();
  const root = await copy(t);
  await open(t, [{ id: "b", name: "Other", scripts: [] }, { id: "a", name: "Copy", scripts }]);
  const r = await studio(root);
  assert.equal(r.data.studioId, "a");
  assert.equal(r.data.match.different.length, 0);
  scripts[1].source = "return {}";
  resetSessions();
  await open(t, [{ id: "a", name: "Copy", scripts }]);
  assert.match((await studio(root)).text, /differs · src\/shared\/Radar\.luau/);
});

test("baseline and guard work on Studio code and do not mix sources", async t => {
  const scripts = await island();
  const s = await open(t, [{ id: "a", name: "Island", scripts }]);
  const root = await makeRoot(t);
  await review(root, { save: "before" });
  await guard(root, { accept: true });
  assert.equal((await guard(root)).data.decision, "CLEAR");
  scripts[0].source += '\ngame:GetService("RunService").Heartbeat:Connect(function() workspace:GetDescendants() end)\n';
  await s.save();
  assert.equal((await review(root, { baseline: "before" })).data.delta.added, 1);
  const g = await guard(root);
  assert.equal(g.hold, true);
  assert.equal(g.data.touched.length, 1);
  await put(root, "src/a.server.luau", "print(1)");
  await assert.rejects(review(root, { baseline: "before" }), /saved from Studio/);
  assert.equal((await guard(root)).data.changedScope, true);
});

test("measure saves a valid capture and hands it to the open playermind run", async t => {
  const scripts = await island();
  await open(t, [{ id: "a", name: "Beacon Island!", playing: true, scripts, server: { players: 2, instances: 900 },
    client: { width: 844, height: 390, touch: true, keyboard: false, mouse: false, gamepad: false, quality: 4, players: 2 } }], { wrap: true });
  const root = await makeRoot(t);
  await put(root, ".playermind/playtest.json", playtest({ device: "phone", players: 2 }));
  const r = await studio(root, { action: "measure" });
  assert.match(r.text, /client · phone · 2 player\(s\) · 900 instances/);
  assert.match(r.text, /Added to playermind run/);
  const capture = JSON.parse(await fs.readFile(join(root, ".rocore/imports", r.data.file), "utf8"));
  assert.deepEqual(capture.conditions, { scene: "Beacon-Island", device: "phone", settings: "quality-4", players: 2, instances: 900 });
  const given = JSON.parse(await fs.readFile(join(root, `.rocore/playtests/${run}-client.json`), "utf8"));
  assert.equal(given.codeRevision, capture.revision);
  assert.equal(given.summary.p95, 16.6);
  assert.equal(given.capture, r.data.file);
  // The same revision identifies the code in a Studio scan, so profiler spans can match it.
  assert.equal((await review(root)).data.revision, capture.revision);
  await studio(root, { action: "measure", side: "server" });
  const again = await studio(root, { action: "measure" });
  const paired = await review(root, { file: r.data.file, compare: again.data.file });
  assert.equal(paired.data.profile.comparability, "matched");
});

test("measure names the loop behind a regular spike and hands it over", async t => {
  const scripts = [{ names: ["ServerScriptService","Save"], className: "Script", source: "while true do\n\ttask.wait(1)\n\tworkspace:GetDescendants()\nend\n" }];
  // One spike each second at 60 steps per second.
  const ms = Array.from({ length: 720 }, (_, i) => i % 58 === 30 ? 66.6 : 16.6);
  await open(t, [{ id: "a", name: "Save", playing: true, scripts, timing: { server: { v: 1, side: "server", ms } } }]);
  const root = await makeRoot(t);
  await put(root, ".playermind/playtest.json", playtest());
  const r = await studio(root, { action: "measure", side: "server", seconds: 12 });
  assert.match(r.text, /Spikes repeat about every 1(\.\d+)? s/);
  assert.match(r.text, /Loops that can run at that interval\n- .*Save.*:1/);
  const { rhythm } = JSON.parse(await fs.readFile(join(root, `.rocore/playtests/${run}-server.json`), "utf8"));
  assert.equal(rhythm.line, 1);
  assert.equal(rhythm.every, 1);
  assert.equal(rhythm.extraMs, 50);
  await assert.rejects(studio(root, { action: "measure", seconds: 2 }), /5 to 30/);
});

test("a recording too short for a slow loop says so instead of clearing it", async t => {
  const source = "while true do\n\ttask.wait(3)\n\tworkspace:GetDescendants()\nend\n";
  const ms = Array.from({ length: 360 }, (_, i) => i % 185 === 100 ? 66.6 : 16.6);
  await open(t, [{ id: "a", name: "Save", playing: true, scripts: [{ names: ["ServerScriptService","Save"], className: "Script", source }], timing: { server: { v: 1, side: "server", ms } } }]);
  const root = await makeRoot(t);
  assert.match((await studio(root, { action: "measure", side: "server", seconds: 6 })).text, /too long to show a beat in 6 s.*Save.*:1.*seconds: 30/);
});

test("measure refuses a stopped place and keeps going without optional facts", async t => {
  const place = { id: "a", name: "X", playing: false, scripts: [] };
  const s = await open(t, [place]);
  const root = await makeRoot(t);
  await assert.rejects(studio(root, { action: "measure" }), /is not playing/);
  place.playing = true;
  place.missing = ["Server"];
  await s.save();
  const r = await studio(root, { action: "measure" });
  assert.match(r.text, /Not read · server facts/);
  assert.equal(r.data.playtest, null);
  await assert.rejects(studio(root, { action: "measure", side: "server" }), /not available/);
});

test("a stale, malformed or linked playermind file is ignored", async t => {
  await open(t, [{ id: "a", name: "X", playing: true, scripts: [] }]);
  for (const text of [playtest({ runId: "../../x" }), playtest({ startedAt: "2020-01-01T00:00:00Z" }), playtest({ device: "../x" }), "[]", "{"]) {
    const root = await makeRoot(t);
    await put(root, ".playermind/playtest.json", text);
    assert.equal((await studio(root, { action: "measure" })).data.playtest, null, text);
  }
  const root = await makeRoot(t), outside = await makeRoot(t);
  await put(outside, "playtest.json", playtest());
  await fs.symlink(outside, join(root, ".playermind"), "dir");
  assert.equal((await studio(root, { action: "measure" })).data.playtest, null);
});

test("ROCORE_STUDIO=off prevents any connection", async t => {
  process.env.ROCORE_STUDIO = "off";
  t.after(() => { delete process.env.ROCORE_STUDIO; });
  const s = await open(t, [{ id: "a", name: "X", scripts: await island() }]);
  const root = await makeRoot(t);
  assert.equal((await review(root)).data.scripts, 0);
  await assert.rejects(studio(root), /Studio access is off/);
  assert.equal((await s.calls()).length, 0);
});

test("references survive an update that leaves the rules alone", async t => {
  const root = await copy(t);
  await review(root, { save: "old" });
  await guard(root, { accept: true });
  for (const f of ["baselines/old.json", "guard/accepted.json"]) assert.equal(JSON.parse(await fs.readFile(join(root, ".rocore", f), "utf8")).version, RULE_SET);
  // References written by 0.5.0 carry this value. If rules or call tracing change, raise RULE_SET with it.
  const { data } = await review(root);
  assert.equal(RULE_SET, "0.5.0");
  assert.deepEqual(data.findings.map(f => `${f.rule}:${f.file}:${f.line}`), [
    "remote:src/client/Radar.client.luau:13", "clone:src/client/Wake.client.luau:6", "scan-physics:src/server/Patrol.server.luau:9", "world-walk:src/shared/Radar.luau:5",
    "particles:Harbor.rbxmx:4", "ui-text:src/client/Radar.client.luau:12", "tween:src/client/Wake.client.luau:9", "child-list:src/server/Patrol.server.luau:6",
    "query-params:src/server/Patrol.server.luau:7", "output:src/server/Patrol.server.luau:11",
  ]);
});

test("a few instances more or less still allow a comparison", () => {
  const at = instances => ({ seconds: 5, conditions: { scene: "a", device: "phone", settings: "x", players: 1, instances } });
  assert.equal(compatible(at(1000), at(1040)), true);
  assert.equal(compatible(at(1000), at(1100)), false);
});

test("both plugins compute the same code revision", () => {
  const row = { names: ["Workspace", "A"], className: "Script", side: "server", disabled: false, ...stampOf("print(1)") };
  assert.equal(revisionOf([row]).slice(0, 16), "3ce8e9e66d35a01d");
});
