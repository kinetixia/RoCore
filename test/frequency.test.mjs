import test from "node:test";
import assert from "node:assert/strict";
import { parseScript, auditScripts } from "../dist/scan/analyze.js";
import { review } from "../dist/ops.js";
import { guard } from "../dist/guard.js";
import { makeRoot, put } from "../scripts/fixture.mjs";

const walk = "workspace:GetDescendants()";
const beat = (body,event = "rs.Heartbeat") => `${event}:Connect(function(dt)\n${body}\nend)`;
const loop = delay => `while running do ${walk} task.wait(${delay}) end`;
const sites = src => {
  const script = parseScript("Test.client.luau","client",src);
  assert.equal(script.incomplete,false);
  return auditScripts([script],new Map()).filter(f=>f.rule==="world-walk").map(f=>f.line);
};

test("literal event access, alias and deferred method reference",()=>{
  for (const event of [`rs["Heartbeat"]`, `rs['PreRender']`, `game:GetService("RunService")["Heartbeat"]`]) {
    const source = `local get = workspace["GetDescendants"]\n` + beat("task.defer(function() get(workspace) end)",event);
    assert.deepEqual(sites(source),[3]);
  }
  assert.deepEqual(sites('local step = rs["Heartbeat"]\n'+beat(walk,"step")),[3]);
  for (const event of [`rs[Heartbeat]`, `rs["Heart" .. "beat"]`, `rs[key]`]) assert.deepEqual(sites(beat(walk,event)),[]);
});

test("unstable aliases, invalid receivers and shadowed names are not inferred",()=>{
  const alias = "local get = workspace.GetDescendants\n";
  assert.deepEqual(sites(alias+beat("get(workspace)")),[3]);
  for (const src of [
    alias + beat("get(model)"), alias + beat("module.get(workspace)"),
    alias + "get = other\n" + beat("get(workspace)"),
    alias + "rs.Heartbeat:Connect(function(get) get(workspace) end)",
    "do "+alias+"end\n"+beat("get(workspace)"),
    "local step = rs.Heartbeat\nstep = actor.Signal\n"+beat(walk,"step"),
  ]) assert.deepEqual(sites(src),[]);
});

test("interval propagation handles local scopes and literal numeric formats",()=>{
  for (const n of ["0.03","3e-2",".03","0.0_3"]) assert.deepEqual(sites("local period = "+n+"\n"+loop("period")),[2]);
  for (const src of [
    "local period = 0.1\n"+loop("period"),"local period = .03 + offset\n"+loop("period"),
    "local period = .03\nperiod *= 100\n"+loop("period"),
    "local period = .03\nother, period = f()\n"+loop("period"),
    "do local period = .03 end\n"+loop("period"),
    "local period = .03\ndo local period = 5\n"+loop("period")+" end",
    "local period = .03\nlocal function waitLoop(period) "+loop("period")+" end",
    "if ok then local period = .03 else "+loop("period")+" end", loop(".03 + offset"),
  ]) assert.deepEqual(sites(src),[]);
});

test("one-second gate preserves work before the guard and other hot entry points",()=>{
  const head = "local t = 0\nlocal PERIOD = 1\n";
  for (const tick of ["t += dt","t = t + dt"]) {
    for (const work of ["t = 0\n"+walk, walk+"\nt = 0"]) {
      assert.deepEqual(sites(head+beat(walk+"\n"+tick+"; if t < PERIOD then return end\n"+work)),[4]);
      assert.deepEqual(sites(head+beat(tick+" if t >= 1 then "+work+" end\n"+walk)),[6]);
    }
  }
  const helper = head+"local function scan() "+walk+" end\n";
  const gated = beat("t += dt if t < 1 then return end t = 0 scan()");
  assert.deepEqual(sites(helper+gated),[]);
  assert.deepEqual(sites(helper+gated+"\nrs.PreRender:Connect(scan)"),[3]);
  assert.deepEqual(sites(head+beat("t += dt if t >= 1 then t = 0 else "+walk+" end")),[4]);
});

test("a fast, conditional, missing or unverifiable reset keeps the alert",()=>{
  for (const code of [
    "t += dt if t < .01 then return end t = 0",
    "t += dt if t < 1 then return end",
    "t += dt if t < 1 then return end if ready then t = 0 end",
    "t += dt if t < 1 then return end t = 0 + dt",
    "t += speed if t < 1 then return end t = 0",
    "t += dt if t < k then return end t = 0",
    "t += dt if t < 1 and ready then return end t = 0",
    "t += dt if t < 1 then return end t = 0 t += dt",
  ]) assert.equal(sites("local t = 0\n"+beat(code+"\n"+walk)).length,1,code);
});

test("unknown frequency is disclosed without guessing that a loop is fast",async t=>{
  const root = await makeRoot(t);
  await put(root,"src/client/Test.client.luau",loop("dynamic"));
  for (const result of [await review(root),await guard(root)]) {
    assert.equal(result.data.frequencyNotes.length,1);
    assert.match(result.text,/frequency unknown/);
    assert.equal(result.data.partial,false);
    assert.equal((result.data.findings ?? result.data.added).length,0);
  }
});
