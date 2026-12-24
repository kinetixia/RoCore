// Counting work without Studio: what stands out, what an edit changes, and what is never claimed.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { afterEdit, beforeEdit, beforeStop } from "../dist/hook.js";
import { measure, play, rehearsal } from "../dist/rehearse.js";
import { countAfter, countBefore } from "../dist/work.js";
import { review } from "../dist/ops.js";
import { makeRoot, put } from "../scripts/fixture.mjs";

const PROJECT=JSON.stringify({name:"g",tree:{$className:"DataModel",ServerScriptService:{$path:"server"},StarterPlayer:{StarterPlayerScripts:{$path:"client"}},
  ReplicatedStorage:{State:{$className:"RemoteEvent"}},Workspace:{Coins:{$className:"Folder"}}}});
const HEAD=`local RunService = game:GetService("RunService")\n`;
async function game(t,{server="",client=""}) {
  const root=await makeRoot(t);
  await put(root,"default.project.json",PROJECT);
  await put(root,"server/Main.server.luau",HEAD+server);
  await put(root,"client/Main.client.luau",HEAD+client);
  return root;
}
const work=async root=>measure(await play(root));
const loads=w=>w.loads.map(l=>`${l.severity} ${l.kind} ${l.at.file}:${l.at.line}`);

test("each kind of heavy work is found at its line, with its real pace",async t=>{
  const w=await work(await game(t,{server:`for i = 1, 300 do Instance.new("Part", workspace.Coins) end
task.spawn(function()
	while true do
		task.wait(3)
		for i = 1, 25000 do local _ = i * 2 end
	end
end)
RunService.Heartbeat:Connect(function()
	game.ReplicatedStorage.State:FireAllClients({ 1, 2, 3 })
end)
game.Players.PlayerAdded:Connect(function(player)
	RunService.Stepped:Connect(function() local _ = player.Name end)
end)`,client:`RunService.RenderStepped:Connect(function()
	for _, x in workspace:GetDescendants() do local _ = x.Name end
end)
RunService.Heartbeat:Connect(function()
	local p = Instance.new("Part")
	p:Destroy()
end)`}));
  const got=loads(w);
  for (const want of ["medium spike server/Main.server.luau:5","high traffic server/Main.server.luau:10","high create client/Main.client.luau:6","medium walk client/Main.client.luau:3","medium leak server/Main.server.luau:13"])
    assert.ok(got.includes(want),`${want} in ${got.join(", ")}`);
  const loop=w.callbacks.find(c=>c.at.line===5 && c.side==="server");
  assert.ok(Math.abs(loop.every-3)<.1,`${loop.every}`);
  assert.match(w.loads.find(l=>l.kind==="spike").title,/about every 3 s/);
});
test("a calm game has nothing that stands out",async t=>{
  const w=await work(await game(t,{server:`while true do task.wait(1) local _ = #workspace.Coins:GetChildren() end`,client:`RunService.RenderStepped:Connect(function(dt) local _ = dt * 2 end)`}));
  assert.deepEqual(loads(w),[]);
  assert.ok(w.client>0 && w.client<100);
});
test("an empty frame loop counts one round per frame",async t=>{
  const w=await work(await game(t,{server:"while true do task.wait() end"}));
  assert.ok(w.server<50,`${w.server}`);
});

const event=(hook_event_name,file_path)=>({hook_event_name,session_id:"s1",tool_name:"Edit",tool_input:{file_path}});
const edit=async(root,file,text)=>{ await beforeEdit(event("PreToolUse",file),root); await put(root,file,text); return afterEdit(event("PostToolUse",file),root); };
const stop=root=>beforeStop({hook_event_name:"Stop",session_id:"s1"},root);
const FILE="client/Main.client.luau";
test("an edit is judged by the work it adds, and undoing it is noticed",async t=>{
  const root=await game(t,{client:"RunService.RenderStepped:Connect(function(dt) local _ = dt end)"}), old=await fs.readFile(path.join(root,FILE),"utf8");
  const heavy=HEAD+"-- secretName\nRunService.RenderStepped:Connect(function()\n\tfor i = 1, 31000 do local _ = i end\nend)";
  const said=await edit(root,FILE,heavy);
  assert.match(said,/client work per frame went from [\d.]+ to 31,0\d\d units \([\d,]+ times as much\)/);
  assert.match(said,/new: high heavy frame callback at line 3/);
  assert.doesNotMatch(said,/secretName|Main|RenderStepped|client\//,"Only fixed words and numbers go into the conversation");
  assert.equal(await edit(root,FILE,heavy+"\n"),undefined,"Said once");
  assert.match(await stop(root),/much more work in the simulated run \(1 high\)/);
  assert.equal(await stop(root),undefined);
  assert.match(await edit(root,FILE,old),/back at|1 thing that stood out is gone/);
});
test("heavy work that git took back is not asked about",async t=>{
  const root=await game(t,{client:"print(1)"}), old=await fs.readFile(path.join(root,FILE),"utf8");
  assert.match(await edit(root,FILE,HEAD+"RunService.RenderStepped:Connect(function()\n\tfor i = 1, 31000 do local _ = i end\nend)"),/new: high/);
  await put(root,FILE,old);
  assert.equal(await stop(root),undefined);
});
test("a script that broke is not praised for doing less",async t=>{
  const root=await game(t,{client:"RunService.RenderStepped:Connect(function() for i = 1, 6000 do local _ = i end end)"});
  const said=await edit(root,FILE,HEAD+"local x = = 1");
  assert.doesNotMatch(said ?? "",/went from|gone/);
});
test("a run without a count keeps the earlier warning and says that it failed",async t=>{
  const calm="RunService.RenderStepped:Connect(function(dt) local _ = dt end)", root=await game(t,{client:calm});
  const heavy=HEAD+"RunService.RenderStepped:Connect(function()\n\tfor i = 1, 31000 do local _ = i end\nend)";
  assert.match(await edit(root,FILE,heavy),/new: high heavy frame callback/);
  // The simulation dies before it counts anything.
  const saved=path.join(root,".rocore/rehearsal.json"), spoil=async()=>{
    await beforeEdit(event("PreToolUse",FILE),root);
    await put(root,FILE,heavy+"\n-- "+Math.random());
    await play(root);
    const run=JSON.parse(await fs.readFile(saved,"utf8"));
    delete run.raw.measure;
    await fs.writeFile(saved,JSON.stringify(run));
    return afterEdit(event("PostToolUse",FILE),root);
  };
  assert.match(await spoil(),/could not be counted, because the simulated run failed\. The 1 high from before stays open\./);
  assert.equal(await spoil(),undefined,"A second failure in a row is not repeated");
  assert.match(await stop(root),/\(1 high, counted before the last edit, which could not be counted\)/);
  assert.equal(await stop(root),undefined);
  // The next real count decides again.
  assert.match(await edit(root,FILE,HEAD+calm),/back at|is gone/);
  assert.equal(await stop(root),undefined);
});
test("a cancelled count is a failed one, and removing every script is not",async t=>{
  const root=await game(t,{client:"RunService.RenderStepped:Connect(function(dt) local _ = dt end)"}), id="0123456789abcdef";
  await countBefore(root,id);
  await put(root,FILE,"print(2)");
  assert.deepEqual(await countAfter(root,id,FILE,2,AbortSignal.abort()),{high:2,failed:true});
  await fs.rename(path.join(root,"default.project.json"),path.join(root,"kept"));
  assert.deepEqual(await countAfter(root,id,FILE,1),{high:1,failed:true},"A project that can't be read any more is a failure too");
  await fs.rename(path.join(root,"kept"),path.join(root,"default.project.json"));
  await fs.rm(path.join(root,FILE));
  await fs.rm(path.join(root,"server/Main.server.luau"));
  assert.deepEqual(await countAfter(root,id,FILE,2),{high:0});
});
test("a script that broke doesn't clear the warning about heavy work",async t=>{
  const root=await game(t,{client:"print(1)"});
  assert.match(await edit(root,FILE,HEAD+"RunService.RenderStepped:Connect(function()\n\tfor i = 1, 31000 do local _ = i end\nend)"),/new: high/);
  await edit(root,FILE,HEAD+"local x = = 1");
  assert.match(await stop(root),/\(1 high\)/);
});
test("two sessions count from their own start",async t=>{
  const root=await game(t,{client:"print(1)"}), as=(session_id,name)=>({...event(name,FILE),session_id});
  const heavy=HEAD+"RunService.RenderStepped:Connect(function()\n\tfor i = 1, 31000 do local _ = i end\nend)";
  await beforeEdit(as("a","PreToolUse"),root);
  await put(root,FILE,heavy);
  assert.match(await afterEdit(as("a","PostToolUse"),root),/new: high/);
  await beforeEdit(as("b","PreToolUse"),root);
  await put(root,FILE,heavy+"\n");
  assert.equal(await afterEdit(as("b","PostToolUse"),root),undefined,"The work was there before this session");
  assert.equal(await beforeStop({hook_event_name:"Stop",session_id:"b"},root),undefined);
  assert.match(await beforeStop({hook_event_name:"Stop",session_id:"a"},root),/\(1 high\)/);
});
test("rehearsal can be switched off",async t=>{
  const root=await game(t,{client:"print(1)"});
  process.env.ROCORE_REHEARSAL="off";
  t.after(()=>{delete process.env.ROCORE_REHEARSAL;});
  await edit(root,FILE,"print(2)");
  assert.doesNotMatch((await review(root,{rehearse:true})).text,/Simulated run/);
  await assert.rejects(fs.access(path.join(root,".rocore/rehearsal.json")));
});
test("a scan shows how often the code it read really ran",async t=>{
  const root=await game(t,{client:"RunService.Heartbeat:Connect(function()\n\tlocal _ = workspace:GetDescendants()\nend)"});
  const r=await review(root,{rehearse:true,report:true});
  assert.match(r.text,/GetDescendants ran 60 times per second/);
  assert.match(r.text,/Game code ran only in the simulator/);
  const html=await fs.readFile(path.join(root,r.data.report),"utf8");
  assert.match(html,/Counted in a simulated run/);
});
test("names from the project can't break out of the report or the reply",async t=>{
  const root=await makeRoot(t);
  await put(root,"default.project.json",JSON.stringify({name:"g",tree:{$className:"DataModel",ServerScriptService:{"<img src=x onerror=alert(1)>":{$path:"a.server.luau"}}}}));
  await put(root,"a.server.luau",HEAD+"RunService.Heartbeat:Connect(function() for i = 1, 8000 do local _ = i end end)");
  const r=await rehearsal(root,{report:true});
  assert.equal(r.data.loads.length,1);
  assert.doesNotMatch(await fs.readFile(path.join(root,r.data.report),"utf8"),/<img/);
});
test("a run by playermind is used, and a linked data folder is refused",async t=>{
  const root=await game(t,{server:"while true do task.wait(1) end"});
  await play(root);
  await fs.mkdir(path.join(root,".playermind"));
  await fs.rename(path.join(root,".rocore/rehearsal.json"),path.join(root,".playermind/rehearsal.json"));
  assert.equal((await play(root)).reused,true);
  const other=await makeRoot(t), linked=await game(t,{server:"print(1)"});
  await fs.symlink(other,path.join(linked,".rocore"));
  await assert.rejects(play(linked),/real folders/);
  assert.deepEqual(await fs.readdir(other),[]);
});
test("saving every second is counted, saving every two minutes is fine",async t=>{
  const every=n=>`local store = game:GetService("DataStoreService"):GetDataStore("A")
while true do
	task.wait(${n})
	for _, player in game.Players:GetPlayers() do pcall(store.SetAsync, store, player.UserId, { Coins = 1 }) end
end`;
  const saves=async n=>(await work(await game(t,{server:every(n)}))).loads.filter(l=>l.kind==="saves");
  const [often]=await saves(1);
  assert.equal(often.severity,"high");
  assert.equal(often.at.line,5);
  assert.deepEqual(await saves(120),[]);
});
test("a property the server changes all the time is counted, the same one on a client is not",async t=>{
  const spin=(n,parts)=>`local all = {}
for i = 1, ${parts} do local p = Instance.new("Part") p.Anchored = true p.Parent = workspace all[i] = p end
while true do
	task.wait(${n})
	for _, p in all do p.CFrame *= CFrame.Angles(0, 0.1, 0) end
end`;
  const changes=async files=>(await work(await game(t,files))).loads.filter(l=>l.kind==="changes");
  const [busy]=await changes({server:spin(0.1,20)});
  assert.equal(busy.severity,"medium");
  assert.equal(busy.at.line,6);
  assert.deepEqual(await changes({server:spin(2,20)}),[]);
  assert.deepEqual(await changes({client:spin(0.1,20)}),[]);
});
test("an edit doesn't wait for a slow run, and its cost is told before Claude finishes",async t=>{
  const root=await game(t,{client:"local a = 1"});
  const hook=name=>{
    const r=spawnSync(process.execPath,[path.resolve("dist/hook.js")],{input:JSON.stringify(event(name,FILE)),encoding:"utf8",env:{...process.env,CLAUDE_PROJECT_DIR:root}});
    assert.equal(r.status,0,r.stderr);
    const o=r.stdout ? JSON.parse(r.stdout) : {};
    return String(o.reason ?? o.hookSpecificOutput?.additionalContext ?? "");
  };
  assert.equal(hook("PreToolUse"),"");
  await put(root,FILE,HEAD+"RunService.RenderStepped:Connect(function()\n\tfor i = 1, 31000 do local _ = i end\nend)");
  assert.match(hook("PostToolUse"),/counted in the background/);
  assert.match(hook("Stop"),/new: high heavy frame callback at line 2\b/);
  assert.equal(hook("Stop"),"","Said once");
});
test("work that outgrows the players is found, and work that keeps in step isn't",async t=>{
  const loop=inner=>`task.spawn(function()
	while true do
		task.wait(0.1)
		for _, a in game.Players:GetPlayers() do
			${inner}
		end
	end
end)`;
  const steep=await work(await game(t,{server:loop("for _, b in game.Players:GetPlayers() do for i = 1, 400 do local _ = i end end")}));
  const load=steep.loads.find(l=>l.kind==="players");
  assert.ok(load,loads(steep).join(", "));
  assert.equal(load.at.file,"server/Main.server.luau");
  assert.match(load.title,/square of the players/);
  const even=await work(await game(t,{server:loop("for i = 1, 400 do local _ = i end")}));
  assert.deepEqual(even.loads.filter(l=>l.kind==="players"),[]);
});
test("what one click costs is told by itself",async t=>{
  const button=`local gui = Instance.new("ScreenGui")
gui.Parent = game.Players.LocalPlayer:WaitForChild("PlayerGui")
local b = Instance.new("TextButton")
b.Name, b.Text, b.Size, b.Parent = "Go", "Go", UDim2.fromOffset(200, 44), gui
b.Activated:Connect(function() game.ReplicatedStorage.State:FireServer() end)`;
  const answer=n=>`game.ReplicatedStorage.State.OnServerEvent:Connect(function(player)
	for i = 1, ${n} do local _ = i end
	player:SetAttribute("Done", (player:GetAttribute("Done") or 0) + 1)
end)`;
  const heavy=await work(await game(t,{server:answer(200000),client:button}));
  assert.ok(heavy.loads.some(l=>l.kind==="action" && l.severity==="high"),loads(heavy).join(", "));
  assert.ok(heavy.actions[0].server>=200000 && /Go$/.test(heavy.actions[0].name));
  const light=await work(await game(t,{server:answer(50),client:button}));
  assert.deepEqual(light.loads.filter(l=>l.kind==="action"),[]);
});
test("both plugins carry the same simulator",async()=>{
  const r=spawnSync(process.execPath,["sim/embed.mjs","--check"],{encoding:"utf8"});
  assert.equal(r.status,0,r.stderr);
  const h=createHash("sha256");
  for (const dir of ["sim","sim/native","sim/runtime","src/sim"]) for (const f of (await fs.readdir(dir,{withFileTypes:true})).filter(f=>f.isFile()).sort((a,b)=>a.name<b.name ? -1 : 1))
    h.update(f.name).update(await fs.readFile(path.join(dir,f.name)));
  assert.equal(h.digest("hex").slice(0,16),"96b51d052f8ea3f9");
});
