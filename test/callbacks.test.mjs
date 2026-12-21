import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { parseScript, auditScripts } from "../dist/scan/analyze.js";

const corpus = JSON.parse(readFileSync(new URL("./luau-corpus.json", import.meta.url)));
const walk = "workspace:GetDescendants()";
for (const c of corpus) test("callback corpus · " + c.name, () => {
  const source = c.source.replaceAll("EVENT","Heartbeat").replaceAll("BODY",walk).replaceAll("SAFE","local n = 1");
  const script = parseScript("Test.client.luau","client",source);
  const notes = [];
  const found = auditScripts([script], new Map(), notes).filter(f=>f.rule==="world-walk");
  assert.equal(found.length,c.expect==="hit" ? 1 : 0);
  assert.equal(notes.some(n=>n.includes("UNKNOWN")),c.expect==="unknown");
  if (found.length) {
    assert.equal(found[0].context,"Heartbeat");
    assert.equal(found[0].line,source.slice(0,source.lastIndexOf(walk)).split("\n").length);
  }
});

test("paths to the next iteration include continue and exclude exits",()=>{
  for (const [body,state,hot] of [
    ["if paused then task.wait(1) end","some",true],
    ["if paused then task.wait(1) else task.wait(2) end","all",false],
    ["if paused then return elseif quit then break else task.wait(1) end","all",false],
    ["if stop then break end task.wait(1)","all",false],
    ["if skip then continue end task.wait(1)","some",true],
    ["if slow then task.wait(1) else task.wait(.02) end","all",true],
    ["local f = function() task.wait(1) end","none",true],
    ["if ready then task.wait(delay) end","some",true],
    ["task.wait(delay)","unknown",false],
    ["task.wait(1)","all",false],
    ["if done then break else return end","exit",false],
  ]) for (const loop of ["while true do X end","repeat X until false"]) {
    const script = parseScript("Loop.luau","client",loop.replace("X",walk+" "+body));
    const hits = auditScripts([script],new Map());
    assert.equal(script.scopes[1].yieldState,state,body);
    assert.equal(hits.some(f=>f.rule==="world-walk"),hot,body);
    if (state==="some") assert.ok(hits.some(f=>f.rule==="busy-loop"),body);
  }
});
