import test from "node:test";
import assert from "node:assert/strict";
import { parseScript,auditScripts } from "../dist/scan/analyze.js";
const walk="workspace:GetDescendants()";
function check(code) {
  const script=parseScript("src/Main.client.luau","client",code);
  const notes=[];
  const rows=auditScripts([script],new Map(),notes);
  assert.equal(script.incomplete,false,code);
  return {rows,notes,effects:script.scopes.filter(s=>s.fnIndex!==undefined).map(s=>s.effect)};
}
const loop=call=>"while true do "+walk+" "+call+" end";
test("helper effects only propagate for a stable, visible synchronous call",()=>{
  for (const [body,effect,hot] of [
    ["task.wait(1)","MUST_YIELD",false],
    ["if paused then task.wait(1) end","MAY_YIELD",true],
    ["if ready then return end task.wait(1)","MAY_YIELD",true],
    ["if ok then task.wait(1) else task.wait(2) end","MUST_YIELD",false],
    ["print(1)","NO_YIELD",true],
    ["task.wait(period)","UNKNOWN",false],
    ["task.wait(.02)","MUST_YIELD",true],
  ]) {
    const {rows,effects}=check("local function pause() "+body+" end\n"+loop("pause()"));
    assert.deepEqual(effects,[effect],body);
    assert.equal(rows.some(f=>f.rule==="world-walk"),hot,body);
  }
  const decl="local function pause() task.wait(1) end\n";
  for(const src of [decl+"pause = other\n"+loop("pause()"),"do "+decl+"end\n"+loop("pause()"),
      decl+loop("task.spawn(pause)"),decl+loop("if paused then pause() end"),
      "local function pause() pause() end\n"+loop("pause()")]) {
    assert.ok(check(src).rows.some(f=>f.rule==="busy-loop"),src);
  }
  assert.deepEqual(check(decl+"local function tick() pause() end\n"+loop("tick()")).rows,[]);
});
test("inner loop must execute before a wait can throttle the outer loop",()=>{
  for(const n of ["1,3","3,1,-1","4,4"]) assert.deepEqual(check(loop("for i="+n+" do task.wait(1) end")).rows,[]);
  for(const n of ["3,1","1,0","1,n","1,3,-1"]) assert.ok(check(loop("for i="+n+" do task.wait(1) end")).rows.some(f=>f.rule==="busy-loop"));
  assert.ok(check(loop("for i=1,3 do if skip then break end task.wait(1) end")).rows.some(f=>f.rule==="busy-loop"));
});
test("service identity distinguishes custom and potential frame signals",()=>{
  const body="rs.Heartbeat:Connect(function() "+walk+" end)";
  assert.equal(check(body).rows[0].potential,true);
  const service=check('local rs: RunService = game:GetService("RunService")\n'+body);
  assert.equal(service.rows[0].rule,"world-walk");
  assert.ok(!service.rows[0].potential);
  const fake=check("local rs = {Heartbeat = customSignal}\n"+body);
  assert.deepEqual(fake.rows,[]);
  assert.match(fake.notes[0],/custom signal/);
});
test("a zone searched on every frame is a hint, a slower or grouped search isn't",()=>{
  const rows=code=>check(code).rows.filter(f=>f.rule==="zone-check").length;
  assert.deepEqual(rows("while task.wait() do for _, hit in workspace:GetPartsInPart(zone) do print(hit) end end"),1);
  assert.deepEqual(rows("while task.wait(0.5) do for _, hit in workspace:GetPartsInPart(zone) do print(hit) end end"),0);
});
test("1 / 5 is a pause like 0.2, and if can be a value",()=>{
  const timed=step=>"local STEP = "+step+"\nlocal acc = 0\nRunService.Heartbeat:Connect(function(dt) acc += dt if acc < STEP then return end acc = 0 "+walk+" end)";
  assert.deepEqual(check(timed("1 / 5")).rows.map(f=>f.rule),check(timed("0.2")).rows.map(f=>f.rule));
  assert.notDeepEqual(check(timed("1 / 60")).rows.map(f=>f.rule),check(timed("0.2")).rows.map(f=>f.rule));
  check("local a = { x = if ready then 1 else 2, y = f(if ready then 3 else 4) }\nlocal function g() return if a then 1 elseif b then 2 else 3 end");
});
