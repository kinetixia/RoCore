import test from "node:test";
import assert from "node:assert/strict";
import { review } from "../dist/ops.js";
import { profile } from "../dist/profile.js";
import { lab } from "../dist/lab.js";
import { makeRoot,put,client } from "../scripts/fixture.mjs";

test("only exact, current profiler locations can reorder candidates",async t=>{
  const root=await makeRoot(t);
  const file="src/client/Main.client.luau";
  const code=[
    'local rs = game:GetService("RunService")',
    "local function first() workspace:GetDescendants() end",
    "local function second() workspace:GetDescendants() end",
    "rs.Heartbeat:Connect(first)",
    "rs.Heartbeat:Connect(second)",
  ].join("\n");
  await put(root,file,code);
  const {revision}= (await review(root)).data;
  const slow={file,line:3,fn:"second",caller:file+":5",totalMs:500,calls:100};
  const small={file,line:2,fn:"first",caller:file+":4",totalMs:10,calls:1};
  const capture={...client(25),revision,conditions:{scene:"radar",device:"phone",settings:"low",players:1,instances:20},spans:[small,slow]};
  const run=async capture=>(await review(root,{capture})).data.decision;
  const matched=await run(capture);
  assert.equal(matched.at,file+":3");
  assert.equal(matched.span.meanMs,5);
  assert.match(matched.reason,/Inclusive spans/);
  for (const change of [{line:2},{fn:"wrong"},{caller:file+":4"},{file:"Other.luau"}]) {
    const other=await run({...capture,spans:[{...slow,...change}]});
    assert.equal(other.span,undefined);
    assert.equal(other.at,file+":2");
  }
  assert.equal((await run({...capture,revision:undefined})).span,undefined);
  assert.equal((await run({...capture,conditions:undefined})).span,undefined);
  await put(root,file,code+"\n-- new source");
  assert.equal((await run(capture)).span,undefined);
});
test("additional budgets cannot pass on missing observations",async t=>{
  const root=await makeRoot(t);
  const pairs=[1,2,3].map(i=>({before:"before"+i+".json",after:"after"+i+".json"}));
  const limits={maxCpuMs:5.5,maxGpuMs:6,maxQueueP95Ms:25};
  await put(root,".rocore/imports/plan.json",JSON.stringify({v:1,pairs,limits}));
  for (const pair of pairs) {
    await put(root,".rocore/imports/"+pair.before,JSON.stringify(client(12)));
    await put(root,".rocore/imports/"+pair.after,JSON.stringify({...client(12),cpuMs:5.6,queueP95Ms:30}));
  }
  const {data}=await lab(root,"plan.json");
  assert.equal(data.decision,"HOLD");
  assert.equal(data.comparability,"unknown");
  assert.deepEqual(data.rows[0].issues,["cpuMs above budget","gpuMs missing","queueP95Ms above budget"]);
  const capture=client(12);
  assert.equal((await profile(root,{capture,after:capture})).comparability,"unknown");
});
