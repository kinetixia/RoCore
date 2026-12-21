import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import {spawnSync} from "node:child_process";
import {review} from "../dist/ops.js";
import {guard} from "../dist/guard.js";
import {afterEdit} from "../dist/hook.js";
import {handle} from "../dist/server.js";
import {lab,parsePlan} from "../dist/lab.js";
import {makeRoot,put,client} from "../scripts/fixture.mjs";

const fast=(body,signal="Heartbeat")=>`rs.${signal}:Connect(function()\n${body}\nend)`;
const load=(root,rel)=>fs.readFile(path.join(root,rel),"utf8");
const check=async(root,code)=>{
  await put(root,"x.lua",code);
  const {data}=await review(root);
  assert.equal(data.partial,false);
  return data.findings.map(f=>f.rule).sort();
};
async function mcp(root,name,args) {
  const request = {jsonrpc:"2.0",id:2,method:"tools/call",params:{name:"rocore_"+name,arguments:args}};
  return (await handle(request,root)).result;
}
function cli(root,args) {
  const result=spawnSync(process.execPath,[path.resolve("dist/cli.js"),...args],{cwd:root,env:{...process.env,ROCORE_OFFLINE:"1"},encoding:"utf8"});
  if (result.error) throw result.error;
  return result;
}

test("task callbacks carry origin across inline, named and deferred work",async t=>{
  const root=await makeRoot(t);
  for (const body of ["task.spawn(function() o:Clone() end)","task.defer(refresh)","task.delay(1,refresh)"]) {
    assert.deepEqual(await check(root,"local function refresh() o:Clone() end\n"+fast(body)),["clone","tasks"]);
    assert.deepEqual(await check(root,body),[]);
  }
  assert.deepEqual(await check(root,fast("local f=function() o:Clone() end")),[]);
  assert.deepEqual(await check(root,fast("local a = if x then if y then 1 else 2 else 3")),[]);
});
test("HTTP service aliases and one-off controls",async t=>{
  const root=await makeRoot(t);
  assert.deepEqual(await check(root,'local web=game:GetService("HttpService")\n'+fast("web:GetAsync(url)")),["http"]);
  assert.deepEqual(await check(root,fast('game:GetService("HttpService"):GetAsync(url)')),["http"]);
  assert.deepEqual(await check(root,fast("store:GetAsync(key)")),["store"]);
  assert.deepEqual(await check(root,fast('world:FindFirstChild("X",false) obj:PivotTo(p)')),[]);
});
test("scene transparency and explicit collisions use independent thresholds",async t=>{
  const root=await makeRoot(t);
  const item=(n,collide)=>`<Item class="MeshPart"><Properties><float name="Transparency">${n}</float><bool name="CanCollide">${collide}</bool></Properties></Item>`;
  await put(root,"Map.rbxmx","<roblox>"+item(.5,true).repeat(100)+item(1,true).repeat(100)+item(1,false).repeat(100)+"</roblox>");
  const {data}=await review(root);
  assert.deepEqual(data.findings.map(f=>f.rule),["transparent-parts","unseen-colliders"]);
  assert.equal(data.scenes[0].invisibleColliders,100);
});
const source=(raw,kind="LocalScript")=>`<Item class="${kind}"><Properties><ProtectedString name="Source">${raw}</ProtectedString></Properties></Item>`;
test("embedded source requires explicit opt-in, resolves entities and keeps text private",async t=>{
  const root=await makeRoot(t);
  const xml="<roblox>"+source("<![CDATA["+fast('local info = "hidden012345"\nv:Clone()')+"]]>")+
    source('while true do if x &lt; &#x31; then x = x + 1 end end',"Script")+
    source("<![CDATA[rs.PreRender:Connect(function() ]]><![CDATA[world:GetDescendants() end)]]>","ModuleScript")+"</roblox>";
  await put(root,"World.rbxlx",xml);
  const base=await review(root,{save:"plain"});
  assert.equal(base.data.scripts,0);
  assert.equal(base.data.findings.length,0);
  await assert.rejects(review(root,{embedded:true,baseline:"plain"}),/incompatible/);
  const r=await review(root,{embedded:true,report:true,save:"with-code"});
  assert.equal(r.data.partial,false);
  assert.equal(r.data.embeddedRead,3);
  assert.deepEqual(r.data.findings.map(f=>f.rule).sort(),["busy-loop","clone","world-walk"]);
  const found=r.data.findings.find(f=>f.rule==="clone");
  assert.equal(found.side,"client");
  assert.equal(found.line,3);
  assert.match(found.file,/#LocalScript-1/);
  assert.doesNotMatch(JSON.stringify(r)+await load(root,r.data.report)+await load(root,".rocore/baselines/with-code.json"),/hidden012345/);
  assert.match((await mcp(root,"scan",{embedded:true})).content[0].text,/3 embedded/);
  assert.equal((await review(root)).data.scripts,0);
});
test("unreadable embedded sources leave a partial result and cannot be accepted",async t=>{
  const root=await makeRoot(t);
  for(const body of ['<Item class="Script"/>',source("&external;"),source("&#0;"),source("x".repeat(1000001))]) {
    await put(root,"World.rbxlx","<roblox>"+body+"</roblox>");
    const r=await review(root,{embedded:true});
    assert.ok(r.hold && r.data.partial);
    await assert.rejects(guard(root,{accept:true,embedded:true}));
  }
});
test("guard pins baseline across repeated checks, catches signal moves and tolerates line churn",async t=>{
  const root=await makeRoot(t),key=".rocore/guard/accepted.json";
  await put(root,"x.luau",fast("v:Clone()"));
  const first=await guard(root);
  assert.ok(first.hold && !first.data.hasReference);
  await assert.rejects(fs.stat(path.join(root,".rocore")));
  await guard(root,{accept:true});
  const baseline=await load(root,key);
  await put(root,"x.luau","\n\n"+fast("v:Clone()"));
  const same=await guard(root);
  assert.equal(same.hold,false);
  assert.deepEqual(same.data.touched,["x.luau"]);
  await put(root,"x.luau",fast("v:Clone()","PreRender"));
  for (let i=0;i<2;i++) {
    const next=await guard(root);
    assert.ok(next.hold && next.data.added.length===1 && next.data.absent===1);
    assert.equal(await load(root,key),baseline);
  }
  await put(root,"bad.rbxm","data");
  const incomplete=await guard(root);
  assert.equal(incomplete.data.absent,null);
  assert.equal(incomplete.data.deleted,null);
  await assert.rejects(guard(root,{accept:true}),/Incomplete/);
  assert.equal(await load(root,key),baseline);
});
test("guard detects caller changes across module boundaries",async t=>{
  const root=await makeRoot(t);
  await put(root,"src/shared/Fx.luau","function Fx.tick() v:Clone() end");
  const cold="local F = require(script.Parent.Fx)\n";
  await put(root,"src/shared/Update.luau",cold+"F.tick()");
  await guard(root,{accept:true});
  await put(root,"src/shared/Update.luau",cold+fast("F.tick()"));
  const r=await guard(root);
  assert.deepEqual(r.data.touched,["src/shared/Update.luau"]);
  assert.equal(r.data.added[0].file,"src/shared/Fx.luau");
  assert.match(r.data.added[0].via,/Update.luau/);
  await fs.unlink(path.join(root,"src/shared/Update.luau"));
  assert.deepEqual((await guard(root)).data.deleted,["src/shared/Update.luau"]);
});
test("guard checks embedded coverage, ignore drift and malformed metadata",async t=>{
  const root=await makeRoot(t);
  await put(root,"X.rbxmx","<roblox>"+source("while true do end")+"</roblox>");
  await guard(root,{accept:true,embedded:true});
  assert.equal((await guard(root)).data.embedded,true);
  assert.equal((await guard(root,{embedded:false})).hold,true);
  await put(root,".rocoreignore","generated/\n");
  assert.ok((await guard(root)).data.changedScope);
  await put(root,".rocore/guard/accepted.json","{}");
  await assert.rejects(guard(root),/Invalid/);
});
test("hook ignores unrelated events and returns counts only",async t=>{
  const root=await makeRoot(t);
  const event=(file_path,tool_name="Edit")=>({hook_event_name:"PostToolUse",tool_name,tool_input:{file_path}});
  await put(root,"private.luau",fast("v:Clone()"));
  for(const e of [null,event("../other.lua"),event(".rocore/kit/Foo.luau"),event("README.md"),event("private.luau","Read")]) {
    assert.equal(await afterEdit(e,root),undefined);
  }
  const msg=await afterEdit(event("private.luau"),root);
  assert.match(msg,/HOLD/);
  assert.doesNotMatch(msg,/private|Clone/);
  await assert.rejects(fs.stat(path.join(root,".rocore")));
  for (const setting of ["on","off"]) {
    const out=spawnSync(process.execPath,["dist/hook.js"],{input:JSON.stringify(event("private.luau")),encoding:"utf8",
      env:{...process.env,CLAUDE_PROJECT_DIR:root,ROCORE_GUARD:setting}});
    assert.equal(out.status,0);
    if(setting==="on") assert.match(JSON.parse(out.stdout).hookSpecificOutput.additionalContext,/HOLD/);
    else assert.equal(out.stdout,"");
  }
});
test("guard through CLI and MCP",async t=>{
  const root=await makeRoot(t);
  await put(root,"x.lua","return {}");
  assert.equal(cli(root,["guard","--accept"]).status,0);
  await put(root,"x.lua","while true do end");
  assert.equal(cli(root,["guard"]).status,3);
  assert.match((await mcp(root,"guard",{})).content[0].text,/1 new/);
  assert.ok((await mcp(root,"guard",{accept:"true"})).isError);
  assert.match((await mcp(root,"guard",{accept:true})).content[0].text,/accepted/);
  assert.equal(cli(root,["guard"]).status,0);
});

const pairs=Array.from({length:3},(_,i)=>({before:"before"+i+".json",after:"after"+i+".json"}));
const plan={v:1,target:60,limits:{maxRegression:10,maxHitches:0,maxStreak:2,maxOverPct:1},pairs};
const save=(root,file,value)=>put(root,".rocore/imports/"+file,JSON.stringify(value));
async function experiment(t) {
  const root=await makeRoot(t);
  await save(root,"lab.json",plan);
  for(const [i,pair] of pairs.entries()) {
    await save(root,pair.before,client([20,22,25][i]));
    await save(root,pair.after,client([14,15,16][i]));
  }
  return root;
}
test("lab computes median per-run statistics without pooling intervals",async t=>{
  const root=await experiment(t);
  await save(root,"after2.json",{...client(),ms:Array(1000).fill(16)});
  const {data}=await lab(root,"lab.json",true);
  assert.equal(data.before.p95,22);
  assert.equal(data.after.p95,15);
  assert.equal(data.medianChange,-31.82);
  assert.equal(data.faster,3);
  assert.equal(data.failed,0);
  assert.match(await load(root,data.report),/Playtest comparison/);
  assert.equal(cli(root,["lab","lab.json"]).status,0);
  assert.match((await mcp(root,"lab",{file:"lab.json"})).content[0].text,/Lab CLEAR/);
});
test("lab detects single bad pair behind healthy medians and p95",async t=>{
  const root=await experiment(t);
  const c=client();
  c.ms.fill(55,40,44);
  await save(root,"after2.json",c);
  const {data}=await lab(root,"lab.json");
  assert.equal(data.after.p95,15);
  assert.equal(data.failed,1);
  assert.deepEqual(data.rows[2].issues,["over-budget share","stall streak","hitch count"]);
  assert.equal(cli(root,["lab","lab.json"]).status,3);
});
test("lab refuses mismatched devices and missing samples for a required budget",async t=>{
  const root=await experiment(t);
  await save(root,"before2.json",{...client(),width:300});
  await assert.rejects(lab(root,"lab.json"),/Incompatible/);
  await save(root,"before2.json",client(10));
  await save(root,"lab.json",{...plan,limits:{maxMemoryGrowthMb:1,minSamples:120,maxRegression:2}});
  const r=await lab(root,"lab.json");
  assert.deepEqual(r.data.rows[2].issues,["too few samples","p95 regression","memory data missing"]);
  await save(root,"after2.json",{...client(),beforeMb:0,afterMb:12});
  assert.ok((await lab(root,"lab.json")).data.rows[2].issues.includes("memory growth"));
});
test("lab plans reject ambiguous, repeated and out-of-scope inputs",()=>{
  for(const changes of [{v:2},{target:null},{limits:null},{limits:{maxOverPct:-1}},{limits:{p99:10}},
    {pairs:pairs.slice(0,2)},{pairs:[...pairs,pairs[1]]},{pairs:[...pairs,{before:"../bad.json",after:"good.json"}]}]) {
    assert.throws(()=>parsePlan({...plan,...changes}));
  }
});
test("bounded reads preserve sorted results, ignores and recovery after invalid data",async t=>{
  const root=await makeRoot(t);
  for(let i=0;i<32;i++) await put(root,"src/"+String(i).padStart(2,"0")+".luau",fast("v:Clone()"));
  await put(root,"src/07.luau",Buffer.from([255,0,254]));
  await put(root,"src/.gitignore","03.luau\n16.luau");
  const a=await review(root,{mode:"opus"});
  assert.equal(a.data.scripts,29);
  assert.equal(a.data.partial,true);
  assert.equal(a.data.warnings.length,1);
  assert.equal(a.text.match(/Pool bounded/g).length,1);
  assert.deepEqual(a.data.findings.map(f=>f.file),a.data.findings.map(f=>f.file).sort());
  await put(root,"src/07.luau","return {}");
  const b=await review(root);
  assert.equal(b.data.reused,29);
  assert.equal(b.data.scripts,30);
  assert.equal(b.data.partial,false);
  assert.deepEqual(b.data.findings,a.data.findings);
});
