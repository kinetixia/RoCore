import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { review } from "../dist/ops.js";
import { guard } from "../dist/guard.js";
import { handle, createCatalog } from "../dist/server.js";
import { client, makeRoot, put } from "../scripts/fixture.mjs";

const beat = body => `rs.Heartbeat:Connect(function() ${body} end)`;
const walk = "workspace:GetDescendants()";
const sample = (ms,side="client") => side==="client" ? client(ms) : {v:1,side,ms:Array(100).fill(ms)};
const decision = async(root,opts={})=>(await review(root,opts)).data.decision;
const call = async(root,catalog,name,args={})=>handle({jsonrpc:"2.0",id:1,method:"tools/call",params:{name:"rocore_"+name,arguments:args}},root,undefined,catalog);

test("one callback links related sites while two callbacks on one line stay independent",async t=>{
  const root=await makeRoot(t);
  const path="src/client/a.client.luau";
  await put(root,path,beat("local t = "+walk+" table.sort(t)"));
  const one=await decision(root);
  assert.equal(one.kit,"TagIndex");
  assert.deepEqual(one.signals.sort(),["sort","world-walk"]);
  await put(root,path,beat(walk)+" "+beat("table.sort(t)"));
  const separate=await decision(root);
  assert.deepEqual(separate.signals,["world-walk"]);
});

test("capture side follows the caller into a shared helper",async t=>{
  const root=await makeRoot(t);
  await put(root,"src/shared/Radar.luau","local Radar = {} function Radar.scan() "+walk+" end return Radar");
  await put(root,"src/client/a.client.luau","local R = require(game.ReplicatedStorage.Shared.Radar)\n"+beat("R.scan()"));
  await put(root,"src/server/z.server.luau",beat("v:Clone()"));
  const a=await decision(root,{capture:sample(28)});
  assert.match(a.at,/Radar\.luau/);
  assert.match(a.caller,/a\.client/);
  assert.match((await decision(root,{capture:sample(28,"server")})).at,/z\.server/);
  assert.equal((await decision(root,{capture:sample(12)})).action,"observe");
  assert.equal((await decision(root,{capture:sample(28),after:sample(15,"server")})).action,"repeat-capture");
  assert.equal((await decision(root,{capture:sample(12),after:sample(14),maxRegression:5})).action,"inspect");
});

test("server authority is preserved and a client trace cannot blame an unrelated server",async t=>{
  const root=await makeRoot(t);
  await put(root,"src/server/b.server.luau",beat("for _, m in models do m:PivotTo(pos) end"));
  assert.equal((await decision(root,{capture:sample(25)})).action,"profile");
  const server=await decision(root,{capture:sample(25,"server")});
  assert.equal(server.kit,undefined);
  assert.match(server.reason,/authoritative/);
  await put(root,"src/server/save.server.luau",beat("store:UpdateAsync(k,transform)"));
  const risk=await decision(root,{capture:sample(12)});
  assert.match(risk.next,/Serialize/);
  assert.equal(risk.action,"inspect");
});

test("a real hitch changes task advice while transactions cannot be routed to a cosmetic queue",async t=>{
  const root=await makeRoot(t);
  const path="src/client/fx.client.luau";
  await put(root,path,beat("task.defer(update)"));
  const burst=sample(15);
  burst.ms[52]=80;
  assert.equal((await decision(root)).kit,"FrameQueue");
  assert.equal((await decision(root,{capture:burst})).kit,"FrameBudget");
  await put(root,path,beat("task.defer(update) remote:FireServer(state)"));
  const d=await decision(root,{capture:burst});
  assert.equal(d.kit,undefined);
  assert.match(d.next,/ordered events/);
});

test("a new baseline finding outranks existing findings, incomplete scans block recommendations",async t=>{
  const root=await makeRoot(t);
  await put(root,"a.client.luau",beat(walk));
  await review(root,{save:"before"});
  await guard(root,{accept:true});
  await put(root,"b.client.luau",beat("label.Text = value"));
  const r=await review(root,{baseline:"before",report:true});
  assert.match(r.data.decision.at,/b\.client/);
  assert.match((await guard(root)).data.recommendation.at,/b\.client/);
  assert.match(await readFile(join(root,r.data.report),"utf8"),/Next step/);
  await put(root,"c.client.luau","while running do");
  assert.equal((await decision(root)).action,"repair-scan");
});

test("adaptive MCP groups follow evidence, respect pins and stay isolated",async t=>{
  const root=await makeRoot(t),a=createCatalog(true),b=createCatalog(true);
  await put(root,"a.client.luau",beat(walk));
  await call(root,a,"scan");
  assert.equal(a.group(),"code");
  assert.equal(b.group(),"core");
  await call(root,a,"scan",{capture:sample(25,"server")});
  assert.equal(a.group(),"timing");
  await call(root,a,"tools",{group:"review"});
  await call(root,a,"scan");
  assert.equal(a.group(),"review");
  await call(root,a,"tools",{group:"core"});
  await call(root,a,"guard");
  assert.equal(a.group(),"code");
});

test("Opus and Sonnet make the same choice with different detail budgets",async t=>{
  const root=await makeRoot(t);
  await put(root,"a.client.luau",beat("view:ClearAllChildren() t:Clone()"));
  const a=await review(root,{mode:"opus"}),b=await review(root,{mode:"sonnet"});
  assert.deepEqual(a.data.decision,b.data.decision);
  assert.match(a.data.decision.next,/stable item IDs/);
  assert.ok(a.text.length>b.text.length);
});
test("shared work follows both sides when both register a frame callback",async t=>{
  const root=await makeRoot(t);
  await put(root,"src/shared/Radar.luau","local Radar = {} function Radar.scan() "+walk+" end return Radar");
  const source="local R = require(game.ReplicatedStorage.Shared.Radar)\n"+beat("R.scan()");
  await put(root,"src/client/a.client.luau",source);
  await put(root,"src/server/z.server.luau",source);
  assert.match((await decision(root,{capture:sample(28)})).caller,/a\.client/);
  assert.match((await decision(root,{capture:sample(28,"server")})).caller,/z\.server/);
});
