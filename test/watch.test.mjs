// RoCore around edits, without any command: reference, news, reminder and silence.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { afterEdit, beforeEdit, beforeStop } from "../dist/hook.js";
import { guard } from "../dist/guard.js";
import { makeRoot, put } from "../scripts/fixture.mjs";

const fast=(body,signal="Heartbeat")=>`rs.${signal}:Connect(function()\n${body}\nend)`;
const event=(hook_event_name,file_path,extra={})=>({hook_event_name,session_id:"s1",tool_name:"Edit",tool_input:{file_path},...extra});
const pre=(root,file,extra)=>beforeEdit(event("PreToolUse",file,extra),root);
const post=(root,file,extra)=>afterEdit(event("PostToolUse",file,extra),root);
const stop=(root,extra={})=>beforeStop({hook_event_name:"Stop",session_id:"s1",...extra},root);
const edit=async (root,file,text,extra)=>{ await pre(root,file,extra); await put(root,file,text); return post(root,file,extra); };
const HOT=fast("workspace:GetDescendants()"), BUSY="while true do end\n";

test("an edit is compared with the project before it, and old problems stay quiet",async t=>{
  const root=await makeRoot(t);
  await put(root,"Old.luau",HOT);
  assert.equal(await edit(root,"Notes.luau","return {}"),undefined);
  assert.equal(await stop(root),undefined);
  const said=await edit(root,"private.luau",BUSY);
  assert.match(said,/this edit brought in 1 performance finding, 1 high \(busy-loop\)/);
  assert.doesNotMatch(said,/private|while/);
  assert.equal(await edit(root,"Notes.luau","return {1}"),undefined,"The same finding is reported once");
  const g=await guard(root);
  assert.deepEqual(g.data.added.map(f=>f.file),["private.luau"]);
  assert.equal(g.data.reference,"automatic");
  assert.match(g.text,/before Claude's first edit/);

  assert.match(await stop(root),/1 high-priority performance finding that/);
  assert.equal(await stop(root),undefined,"The reminder comes once");
  assert.match(await edit(root,"private.luau","return {}"),/are gone/);
  assert.match(await edit(root,"private.luau",BUSY),/1 high/);
  assert.ok(await stop(root),"A finding that came back is asked about again");
});
test("a second problem in an old file is news, and a new session starts from today's code",async t=>{
  const root=await makeRoot(t);
  await put(root,"Old.luau",BUSY);
  assert.match(await edit(root,"Old.luau",BUSY+HOT),/1 performance finding/);
  assert.equal(await stop(root,{stop_hook_active:true}),undefined);
  assert.equal(await stop(root,{session_id:"s2"}),undefined);
  assert.equal(await edit(root,"Other.luau","return {}",{session_id:"s2"}),undefined);
  assert.equal((await guard(root)).data.added.length,0);
});
test("a missed first event still leaves only the edited file to answer for",async t=>{
  const root=await makeRoot(t);
  await put(root,"Old.luau",HOT);
  await put(root,"New.luau",BUSY);
  assert.match(await post(root,"New.luau"),/busy-loop/);
  assert.equal((await guard(root)).data.added.length,1);
});
test("an accepted checkpoint stays the reference and is never replaced",async t=>{
  const root=await makeRoot(t);
  await put(root,"a.luau","return {}");
  await guard(root,{accept:true});
  const file=path.join(root,".rocore/guard/accepted.json"), saved=await fs.readFile(file,"utf8");
  await edit(root,"a.luau",BUSY);
  await edit(root,"a.luau",BUSY,{session_id:"s2"});
  assert.equal(await fs.readFile(file,"utf8"),saved);
  await assert.rejects(fs.stat(path.join(root,".rocore/guard/auto.json")));
  assert.equal((await guard(root)).data.reference,"accepted");
});
test("other projects, files and tools are left alone",async t=>{
  const root=await makeRoot(t);
  await put(root,"tool.lua","print(1)\nwhile true do end\n");
  for(const file of ["tool.lua","README.md","../other.luau",".rocore/kit/Foo.luau","node_modules/x.luau"]) { await pre(root,file); assert.equal(await post(root,file),undefined,file); }
  assert.equal(await post(root,"tool.luau",{tool_name:"Read"}),undefined);
  assert.equal(await afterEdit(null,root),undefined);
  await assert.rejects(fs.stat(path.join(root,".rocore")),"Nothing is created in them");
  await put(root,"game.lua","local x = game:GetService(\"Players\")\n"+BUSY);
  assert.match(await post(root,"game.lua"),/busy-loop/);
});
test("a Studio edit with repeated work asks for a check, and never opens Studio",async t=>{
  const root=await makeRoot(t);
  const studio=code=>afterEdit({hook_event_name:"PostToolUse",session_id:"s1",tool_name:"mcp__Roblox_Studio__multi_edit",tool_input:{edits:[{new_string:code}]}},root);
  await studio("local coins = 5");
  assert.equal(await stop(root),undefined);
  await studio("RunService.Heartbeat:Connect(step)");
  assert.match(await stop(root),/source studio/);
  assert.equal(await stop(root),undefined);
  // The Studio note is not a reference for files.
  await put(root,"Old.luau",HOT);
  assert.match(await edit(root,"New.luau",BUSY),/1 performance finding/);
});
test("a damaged state never blocks an edit",async t=>{
  const root=await makeRoot(t);
  for(const text of ["{","[]",'{"session":1}']) {
    await put(root,".rocore/guard/watch.json",text);
    await put(root,".rocore/guard/auto.json",text==="{"?"{}":text);
    await put(root,"a.luau","return {}");
    assert.equal(await edit(root,"a.luau","return {1}"),undefined);
  }
});
test("the packaged hooks run the built script once, also when the skill is loaded",async t=>{
  const {hooks}=JSON.parse(await fs.readFile("hooks/hooks.json","utf8"));
  assert.deepEqual(Object.keys(hooks),["PreToolUse","PostToolUse","Stop"]);
  const skill=await fs.readFile("skills/optimize/SKILL.md","utf8");
  assert.equal(skill.match(/dist\/hook\.js" --skill/g).length,3);
  const root=await makeRoot(t);
  const run=(e,args=[],env={})=>{
    const r=spawnSync(process.execPath,["dist/hook.js",...args],{input:JSON.stringify(e),encoding:"utf8",env:{...process.env,CLAUDE_PROJECT_DIR:root,...env}});
    assert.equal(r.status,0,r.stderr);
    return r.stdout;
  };
  await put(root,"a.luau","return {}");
  assert.equal(run(event("PreToolUse","a.luau")),"");
  await put(root,"a.luau",BUSY);
  assert.equal(run(event("PostToolUse","a.luau"),["--skill"]),"");
  assert.equal(run(event("PostToolUse","a.luau"),[],{ROCORE_GUARD:"off"}),"");
  assert.match(JSON.parse(run(event("PostToolUse","a.luau"))).hookSpecificOutput.additionalContext,/1 high/);
  assert.equal(JSON.parse(run({hook_event_name:"Stop",session_id:"s1"})).decision,"block");
});
