import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import { join } from "node:path";
import { parseScript, auditScripts } from "../dist/scan/analyze.js";
import { inspectScene } from "../dist/scan/scene.js";
import { scan, clearCache } from "../dist/scan/index.js";
import { rules, rule } from "../dist/rules.js";
import { review, explain } from "../dist/ops.js";
import { makeRoot, put, upgradeRadar } from "../scripts/fixture.mjs";

const script = text => parseScript("x.luau","module",text);
const analyze = text => auditScripts([script(text)],new Map()).map(f=>f.rule);
const hot = text => "rs.Heartbeat:Connect(function()\n"+text+"\nend)";
const cases = {
  "path-solve":"path:ComputeAsync(a,b)", "path-create":"svc:CreatePath()", "json":"http:JSONEncode(data)", http:"http:RequestAsync(req)",
  "animation-load":"animator:LoadAnimation(anim)","table-copy":"table.clone(t)","terrain-read":"terrain:ReadVoxels(region,4)",
  "text-measure":"text:GetTextSize(t,s,f,v)", "descendants-clear":"list:ClearAllChildren()", "find-deep":"p:FindFirstChild('Box', true)",
  "bind-render":"run:BindToRenderStep('HUD',1,paint)", "batch-pivot":"for _,m in pairs(t) do m:PivotTo(pos) end",
  "world-walk":"workspace:GetDescendants()", "child-list":"workspace:GetChildren()", sort:"table.sort(t)",
  clone:"v:Clone()", create:'Instance.new("Part")', connect:"p.Touched:Connect(fn)", tasks:"task.defer(fn)",
  "scan-physics":"for i=1,n do workspace:Raycast(p,d) end", "query-params":"OverlapParams.new()",
  broadcast:"e:FireAllClients()", remote:"e:FireServer()", invoke:"e:InvokeClient(p)", store:"ds:UpdateAsync(k,fn)",
  preload:"content:PreloadAsync(items)", "wait-child":"p:WaitForChild('Body')",
  tween:"TweenService:Create(f,t,p)", "ui-text":"label.Text = value", output:"warn(1)",
  "double-loop":"for i=1,n do for j=1,n do f(i,j) end end",
};
for (const [id,body] of Object.entries(cases)) test(id + " requires fast context",()=>{
  assert.deepEqual(analyze(hot(body)),[id]);
  assert.deepEqual(analyze(body),[]);
  assert.deepEqual(analyze("while task.wait(2) do "+body+" end"),[]);
  assert.deepEqual(analyze("while task.wait(delaySeconds) do "+body+" end"),[]);
});
test("a table that only grows, and tables that are kept short",()=>{
  const grow=(body,after="")=>analyze("local log = {}\n"+hot(body)+"\n"+after);
  for (const body of ["table.insert(log, 1)","log[#log + 1] = 1","table.insert(log, 1) for _, v in ipairs(log) do f(v) end"]) assert.deepEqual(grow(body),["growing-table"],body);
  for (const body of ["table.insert(log, 1) if #log > 60 then table.remove(log, 1) end","table.insert(log, 1) log = {}","local log = {} table.insert(log, 1)","table.insert(log, 1) log[1] = nil","table.insert(log, 1) send(log)"]) assert.deepEqual(grow(body),[],body);
  assert.deepEqual(grow("table.insert(log, 1)","table.clear(log)"),[]);
  assert.deepEqual(analyze("local log = {}\ntable.insert(log, 1)"),[]);
});
test("rule IDs have guidance and priorities",()=>{
  assert.equal(Object.keys(rules).length,41);
  for (const id in rules) {
    const g=rule(id);
    assert.ok(g.change && g.verify && g.why && explain(id).text.includes(g.verify));
  }
  assert.throws(()=>rule("__proto__"));
});
test("unconditional risks",()=>{
  assert.deepEqual(analyze("while true do end"),["busy-loop"]);
  assert.deepEqual(analyze("repeat work() until false"),["busy-loop"]);
  assert.deepEqual(analyze("repeat task.wait(1) until false"),[]);
  assert.deepEqual(analyze("while true do if ok then break end end"),[]);
  assert.deepEqual(analyze("wait(1)"),["legacy-wait"]);
  assert.deepEqual(analyze("loader:PreloadAsync(game:GetDescendants())"),["preload"]);
});
test("escaped strings, comments and inline conditions",()=>{
  const text = hot([
    '-- x:Clone()', '--[==[ x:Clone() ]==]', 'local a = [[ x:Clone() ]]',
    'local b = "x:Clone()"', 'local c = "abc\\"x:Clone()"',
    'local d = `text {f("x:Clone()")}`', 'local t = if ok then 1 else 2',
    'if ok then if a then f() else f(t) end end', 'local function deferred() x:Clone() end'
  ].join("\n"));
  assert.equal(script(text).incomplete,false);
  assert.deepEqual(analyze(text),[]);
});
test("callback aliases, separate scopes and recursive calls",()=>{
  const f = "local function pulse() pulse() z:Clone() end\n";
  for (const line of ["rs.PreAnimation:Connect(pulse)","rs:BindToRenderStep('a',f(1,2),pulse)",
    "local step = rs.PostSimulation step:ConnectParallel(pulse)", "while task.wait(0.05) do pulse() end",
    "while true do rs.Heartbeat:Wait() pulse() end"]) assert.deepEqual(analyze(f+line),["clone"]);
  assert.deepEqual(analyze(hot("workspace:Raycast(p,d)")),[]);
  assert.deepEqual(analyze(f+f+"rs.Heartbeat:Connect(pulse)"),[]);
  assert.deepEqual(analyze("local function f() workspace:Raycast(p,d) end\n"+hot("f() for i=1,n do f() end")),["scan-physics"]);
});
test("scene totals, thresholds, CDATA and disabled effects",()=>{
  const part = '<Item class="Part"><Properties><bool name="Anchored">false</bool><bool name="CastShadow">true</bool></Properties></Item>';
  const light = '<Item class="PointLight"><Properties><bool name="Shadows">true</bool></Properties></Item>';
  const emitter = '<Item class="ParticleEmitter"><Properties><float name="Rate">500</float></Properties></Item>';
  const xml = "<roblox>\n"+part.repeat(500)+light.repeat(8)+emitter+emitter.replace("<Properties>",'<Properties><bool name="Enabled">false</bool>')+
    '<Item class="Script"><Properties><ProtectedString name="Source"><![CDATA['+part+']]></ProtectedString></Properties></Item></roblox>';
  const {scene,findings} = inspectScene("Map.rbxlx",xml);
  assert.equal(scene.instances,511);
  assert.equal(scene.parts,500);
  assert.equal(scene.scripts,1);
  assert.equal(scene.particlesPerSecond,500);
  assert.deepEqual(findings.map(f=>f.rule).sort(),["dynamic-parts","particles","shadow-lights","shadow-parts"]);
  assert.equal(inspectScene("x","<roblox>"+part.repeat(99)+"</roblox>").findings.length,0);
  for (const bad of ["<!DOCTYPE roblox><roblox/>","<roblox>","<roblox></bad>","<roblox/><roblox/>","<roblox><Item/></roblox>"]) {
    assert.throws(()=>inspectScene("x",bad));
  }
});
test("Beacon Island on both sides of the radar edit",async t=>{
  const root = await makeRoot(t);
  await fs.cp("examples/island",root,{recursive:true});
  const a = await review(root,{save:"before"});
  assert.equal(a.data.mapped,4);
  assert.equal(a.data.findings.length,10);
  assert.match(a.data.findings.find(f=>f.rule==="world-walk").via,/Radar.client.luau:8/);
  await upgradeRadar(root);
  const b = await review(root,{baseline:"before"});
  assert.equal(b.data.partial,false);
  assert.equal(b.data.delta.added,0);
  assert.equal(b.data.delta.absent,3);
  assert.equal(b.data.delta.carried,7);
});
test("script.Parent resolution with cycles and WaitForChild",async t=>{
  const root = await makeRoot(t);
  await put(root,"src/shared/Fx.luau",'local G=require(script.Parent.G) function Fx.tick() G:refresh() end');
  await put(root,"src/shared/G.luau",'local F=require(script.Parent.Fx) function G:refresh() F.tick() v:Clone() end');
  await put(root,"src/client/Draw.client.lua",'local F = require(game:GetService("ReplicatedStorage"):WaitForChild("Shared").Fx) rs.PreRender:Connect(F.tick)');
  const {review:r} = await scan(root);
  assert.equal(r.findings.length,1);
  assert.equal(r.findings[0].file,"src/shared/G.luau");
});
test("cache keyed by content, retraverse edges after change",async t=>{
  const root = await makeRoot(t);
  await put(root,"a.lua",hot("e:Clone()"));
  await put(root,"b.lua","return {}");
  clearCache();
  assert.equal((await scan(root)).review.reused,0);
  assert.equal((await scan(root)).review.reused,2);
  await put(root,"a.lua",hot("e:Clean()"));
  const r=(await scan(root)).review;
  assert.equal(r.reused,1);
  assert.deepEqual(r.findings,[]);
});
test("ignores, supported extensions, and symbolic links",async t=>{
  const root=await makeRoot(t);
  for(const name of ["vendor/f.lua","Packages/F.luau",".env/F.luau","secret/a.lua","a.spec.lua","tests/K.lua","b.generated.lua","c.generated.lua","bad/f.lua","src/tmp.lua",".rocore/kit/Foo.luau"]) {
    await put(root,name,"while true do end");
  }
  await put(root,".gitignore","bad/\n");
  await put(root,"src/.gitignore","tmp.lua");
  await put(root,".rocoreignore","*.generated.lua\n!b.generated.lua\n");
  if (process.platform!=="win32") await fs.symlink(join(root,"bad"),join(root,"alias"));
  const {review:r}=await scan(root);
  assert.equal(r.scripts,1);
  assert.equal(r.findings[0].file,"b.generated.lua");
  assert.equal(r.partial,false);
});
test("partial and invalid inputs, cancellation",async t=>{
  const root = await makeRoot(t);
  assert.equal((await review(root)).hold,true);
  await put(root,"bad.lua","do");
  await put(root,"opaque.rbxl","place");
  await put(root,"Map.rbxlx","<>");
  await put(root,"big.luau","a".repeat(1000001));
  await put(root,"broken.project.json","{");
  await put(root,"data.luau",Buffer.from([255,0,254]));
  const {data} = await review(root);
  assert.equal(data.partial,true);
  assert.equal(data.warnings.length,6);
  await assert.rejects(review(root,{save:"first"}),/incomplete/);
  await assert.rejects(scan(root,AbortSignal.abort()),/abort/i);
});
test("a spatial query used as a loop initializer is outside the repeated batch",()=>{
  assert.deepEqual(analyze(hot("for _,h in ipairs(workspace:GetPartsInPart(p)) do record(h) end")),["zone-check"]);
  assert.deepEqual(analyze(hot("for _,p in ipairs(list) do workspace:GetPartsInPart(p) end")),["scan-physics"]);
});
test("deep ordinary paths preserve module linking and redact key-shaped segments",async t=>{
  const root=await makeRoot(t);
  const folder="src/ReplicatedStorage/Shared/Nested/MovementControllers";
  await put(root,"main.project.json",JSON.stringify({tree:{$className:"DataModel",ReplicatedStorage:{$path:"src/ReplicatedStorage"}}}));
  await put(root,folder+"/Effects.luau","function Effects.tick() t:Clone() end");
  await put(root,folder+"/Draw.client.luau","local FX = require(script.Parent.Effects) run.PreRender:Connect(FX.tick)");
  const secret="ghp_"+"abc".repeat(12);
  await put(root,secret+".luau","while true do end");
  const {text}=await review(root);
  assert.ok(text.includes(folder+"/Effects.luau"));
  assert.ok(!text.includes(secret));
  assert.ok(text.includes("[REDACTED]"));
});
