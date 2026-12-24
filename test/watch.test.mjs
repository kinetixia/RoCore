// rocore around edits, without any command: reference, news, reminder and silence.
import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { afterEdit, beforeEdit, beforeStop } from "../dist/hook.js";
import { guard } from "../dist/guard.js";
import { handle } from "../dist/server.js";
import { pruneSessions } from "../dist/util/workspace.js";
import { makeRoot, put } from "../scripts/fixture.mjs";

const idOf=session=>createHash("sha256").update(session).digest("hex").slice(0,16);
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
  assert.deepEqual((await fs.readdir(path.join(root,".rocore/guard"))).filter(f=>f.startsWith("auto")),[]);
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
test("parallel sessions keep their own reference, warnings and reminder",async t=>{
  const root=await makeRoot(t), one={session_id:"s1"}, two={session_id:"s2"};
  await put(root,"a.luau","return {}");
  // Both sessions are open. The first one breaks something before the second one starts to edit.
  assert.match(await edit(root,"a.luau",BUSY,one),/1 high/);
  assert.equal(await edit(root,"b.luau","return {}",two),undefined,"The other session's finding is older than this one's first edit");
  assert.equal(await edit(root,"c.luau","return {}",one),undefined,"Still told once, although the other session wrote its state in between");
  assert.equal(await stop(root,two),undefined);
  assert.match(await stop(root,one),new RegExp(`rocore_guard with session "${idOf("s1")}"`));
  assert.equal(await stop(root,one),undefined);
  // The report of each session compares with its own start.
  assert.deepEqual((await guard(root,{session:idOf("s1")})).data.added.map(f=>f.file),["a.luau"]);
  assert.deepEqual((await guard(root,{session:idOf("s2")})).data.added,[]);
  assert.match((await guard(root)).text,/1 other session has its own reference/);
  assert.doesNotMatch((await guard(root,{session:idOf("s1")})).text,/other session/);
  await assert.rejects(guard(root,{session:"../accepted"}),/16-character/);
});
test("first edits at the same moment don't mix two sessions",async t=>{
  const root=await makeRoot(t);
  await put(root,"Old.luau",HOT);
  await Promise.all(["s1","s2","s3"].map(session_id=>pre(root,"Old.luau",{session_id})));
  await put(root,"New.luau",BUSY);
  const said=await Promise.all(["s1","s2","s3"].map(session_id=>post(root,"New.luau",{session_id})));
  for (const text of said) assert.match(text,/1 performance finding, 1 high/);
  const files=await fs.readdir(path.join(root,".rocore/guard"));
  for (const kind of ["watch","auto"]) assert.deepEqual(files.filter(f=>f.startsWith(kind)).sort(),["s1","s2","s3"].map(s=>`${kind}-${idOf(s)}.json`).sort());
});
test("files of old sessions are removed, everything else stays",async t=>{
  const root=await makeRoot(t), dir=path.join(root,".rocore/guard");
  const names=["accepted.json","watch.json","work.json","auto.json",`watch-${idOf("old")}.json`,`watch-${idOf("new")}.json`,"watch-mine.json"];
  for (const name of names) await put(root,".rocore/guard/"+name,"{}");
  const old=new Date(Date.now()-8*86_400_000);
  for (const name of names) if (!name.includes(idOf("new"))) await fs.utimes(path.join(dir,name),old,old);
  await pruneSessions(root);
  assert.deepEqual((await fs.readdir(dir)).sort(),["accepted.json","watch-mine.json",`watch-${idOf("new")}.json`].sort());
});
test("a damaged state never blocks an edit",async t=>{
  const root=await makeRoot(t);
  for(const text of ["{","[]",'{"session":1}']) {
    await put(root,`.rocore/guard/watch-${idOf("s1")}.json`,text);
    await put(root,`.rocore/guard/auto-${idOf("s1")}.json`,text==="{"?"{}":text);
    await put(root,"a.luau","return {}");
    assert.equal(await edit(root,"a.luau","return {1}"),undefined);
  }
});
test("a finding that was undone outside the edit hooks is not asked about",async t=>{
  const root=await makeRoot(t);
  await put(root,"a.luau","return {}");
  assert.match(await edit(root,"a.luau",BUSY),/1 high/);
  // git checkout, or an editor
  await put(root,"a.luau","return {}");
  assert.equal(await stop(root),undefined);
  await put(root,"a.luau","return {}");
  assert.match(await edit(root,"a.luau",BUSY),/1 high/);
  assert.match(await stop(root),/1 high-priority/);
});
test("the packaged hooks run the built script, and no skill brings hooks of its own",async t=>{
  const {hooks}=JSON.parse(await fs.readFile("hooks/hooks.json","utf8"));
  assert.deepEqual(Object.keys(hooks),["PreToolUse","PostToolUse","Stop"]);
  // A hosted session refuses to start such a skill.
  for(const name of await fs.readdir("skills")) assert.doesNotMatch((await fs.readFile(`skills/${name}/SKILL.md`,"utf8")).split("\n---")[0],/^hooks:/m,name);
  const root=await makeRoot(t);
  const run=(e,args=[],env={})=>{
    const r=spawnSync(process.execPath,["dist/hook.js",...args],{input:JSON.stringify(e),encoding:"utf8",env:{...process.env,CLAUDE_PROJECT_DIR:root,...env}});
    assert.equal(r.status,0,r.stderr);
    return r.stdout;
  };
  await put(root,"a.luau","return {}");
  assert.equal(run(event("PreToolUse","a.luau")),"");
  await put(root,"a.luau",BUSY);
  assert.equal(run(event("PostToolUse","a.luau"),[],{ROCORE_GUARD:"off"}),"");
  assert.match(JSON.parse(run(event("PostToolUse","a.luau"))).hookSpecificOutput.additionalContext,/1 high/);
  assert.equal(JSON.parse(run({hook_event_name:"Stop",session_id:"s1"})).decision,"block");
});
test("a damaged accepted checkpoint says what to do",async t=>{
  const root=await makeRoot(t);
  await put(root,"a.luau",BUSY);
  await guard(root,{source:"folder",accept:true});
  await put(root,".rocore/guard/accepted.json","{ broken");
  await assert.rejects(guard(root,{source:"folder"}),/accepted\.json is damaged.*accept it again.*or delete the file/s);
  const r=spawnSync(process.execPath,["dist/hook.js"],{input:JSON.stringify(event("PostToolUse","a.luau")),encoding:"utf8",env:{...process.env,CLAUDE_PROJECT_DIR:root}});
  assert.match(JSON.parse(r.stdout).hookSpecificOutput.additionalContext,/is damaged/);
  await guard(root,{source:"folder",accept:true});
  await guard(root,{source:"folder"});
});
test("an undo with oops is checked like an edit",async t=>{
  const root=await makeRoot(t), UNDO="mcp__plugin_oops_oops__oops_undo";
  const undo=async (files,answer,extra={})=>{
    const call={tool_name:UNDO,tool_input:{steps:[1]},...extra};
    await beforeEdit({hook_event_name:"PreToolUse",session_id:"s1",...call},root);
    for (const [file,text] of files) await put(root,file,text);
    return afterEdit({hook_event_name:"PostToolUse",session_id:"s1",...call,tool_response:[{type:"text",text:answer}]},root);
  };
  await put(root,"default.project.json","{}");
  await put(root,"Shop.luau",BUSY);
  await edit(root,"Shop.luau","return {}");
  // Taking the repair back is no news, because the loop is older than the session.
  assert.match(await edit(root,"Bag.luau",BUSY),/busy-loop/);
  assert.match(await edit(root,"Bag.luau","return {}"),/are gone/);
  assert.match(await undo([["Bag.luau",BUSY]],"Undone: step 3 (Edit Bag.luau).\n- Bag.luau: put back\nChecked on disk: 1 of 1 files match."),/busy-loop/);
  assert.match(await stop(root),/1 high-priority/);
  assert.equal(await undo([],"Preview, nothing was changed. Undoing step 3 (Edit Bag.luau) would touch:\n- Bag.luau: put back"),undefined);
  assert.equal(await undo([],"Undone: step 9 (x).\n- ../../outside.luau: put back\n- notes.md: put back"),undefined);
  assert.equal(await undo([],"Undone: step 9 (x).\n- Bag.luau: put back",{tool_input:{project:"/other"}}),undefined);
});
test("files in the folder of another tool don't start a check",async t=>{
  const root=await makeRoot(t);
  await put(root,"default.project.json","{}");
  assert.equal(await edit(root,".cobblecat/setup.luau",BUSY),undefined);
  await assert.rejects(fs.stat(path.join(root,".rocore")));
});

test("in a three.js game rocore steps aside",async t=>{
  const root=await makeRoot(t); await put(root,"package.json",JSON.stringify({dependencies:{three:"^0.188.0"}}));
  const ask=async(method,params={})=>JSON.stringify(await handle({jsonrpc:"2.0",id:1,method,params},root));
  assert.match(await ask("initialize"),/three\.js game, not a Roblox one/);
  assert.equal((await ask("tools/list")).match(/"inputSchema"/g).length,1);
  assert.match(await ask("tools/call",{name:"rocore_scan",arguments:{}}),/three\.js game, not a Roblox one/);
  assert.deepEqual(await fs.readdir(root),["package.json"]);
  await put(root,"game/default.project.json","{}");
  assert.ok((await ask("tools/list")).match(/"inputSchema"/g).length>5);
});
