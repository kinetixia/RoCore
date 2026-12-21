import test from "node:test";
import assert from "node:assert/strict";
import { profile, profileText, parseCapture } from "../dist/profile.js";
import { parseScript, auditScripts } from "../dist/scan/analyze.js";
import { render } from "../dist/report.js";

const conditions = {scene:"shop",device:"phone",settings:"low",players:1,instances:300};
const span = {file:"src/Radar.luau",line:4,fn:"refresh",caller:"src/Main.client.luau:8",totalMs:100,calls:50,instances:40};
const capture = {v:1,side:"client",width:800,height:600,ms:Array(100).fill(10),conditions,spans:[span],cpuMs:5,gpuMs:3,queueP95Ms:10};
test("measured frequency, cost and competing changes require comparable data",async()=>{
  const after = {...capture,queueP95Ms:20,cpuMs:3,gpuMs:4,spans:[{...span,totalMs:25,calls:25}]};
  const p = await profile(".",{capture,after});
  assert.equal(p.a.spans[0].meanMs,2);
  assert.equal(p.a.spans[0].hz,50);
  assert.match(profileText(p),/2 → 1 ms\/call · 50 → 25\/s/);
  assert.match(profileText(p),/Higher gpuMs/);
  assert.match(render(undefined,undefined,p),/Higher queueP95Ms/);
  assert.match(profileText(await profile(".",{capture,after:{...after,spans:[]}})),/unpaired/);
  for (const other of [{conditions:undefined},{conditions:{...conditions,players:2}},{ms:Array(150).fill(10)}]) {
    const mismatch = await profile(".",{capture,after:{...after,...other}});
    assert.ok(mismatch.warning);
    assert.equal(mismatch.delta,undefined);
  }
  for(const s of [{...span,caller:"../a.lua:3"},{...span,file:"<html>"},{...span,calls:0},{...span,totalMs:NaN}]) {
    assert.throws(()=>parseCapture({...capture,spans:[s]}));
  }
  assert.throws(()=>parseCapture({...capture,spans:[span,span]}));
});
test("shared helper retains distinct callers without duplicate sites or recursion",()=>{
  const s = parseScript("Main.client.luau","client",[
    "local function scan() workspace:GetDescendants() scan() end",
    "rs.Heartbeat:Connect(scan)", "rs.PreRender:Connect(scan)",
  ].join("\n"));
  const rows = auditScripts([s],new Map()).filter(f=>f.rule==="world-walk");
  assert.equal(rows.length,1);
  assert.equal(rows[0].context,"Heartbeat");
  assert.equal(rows[0].callers[0].trigger,"PreRender");
  assert.match(rows[0].callers[0].via,/:3$/);
});
