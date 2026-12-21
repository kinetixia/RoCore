import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import {join} from "node:path";
import { kit } from "../dist/kit.js";
import { tune, substitutions } from "../dist/tune.js";
import { VERSION } from "../dist/types.js";
import { review } from "../dist/ops.js";
import { readFileNoFollow } from "../dist/util/fsSafe.js";
import { makeRoot, put } from "../scripts/fixture.mjs";

const zero = "Vector3.new(0, 0, 0)";
test("only exact unshadowed code literals",()=>{
  const text = [
    "a = "+zero, "b = Vector2.new(1,0)","c=CFrame.new()","d=Vector3.new(0,1,0)",
    '"'+zero+'"', "--"+zero,"--[["+zero+"]]","local x = [=["+zero+"]=]","local y = `{"+zero+"}`",
    "e = Vector3.new(0.0,0,0)", "x = CFrame.new()or other"
  ].join("\n");
  assert.deepEqual(substitutions(text).map(e=>e.to),["Vector3.zero","Vector2.xAxis","CFrame.identity","Vector3.yAxis"]);
  for(const start of ["local Vector3 = fake","function f(Vector3) end","Vector3.new = custom","h.Vector3.new()","_G.x=1","getfenv()"]) {
    assert.equal(substitutions(start+"\nreturn "+zero).length,0);
  }
  assert.throws(()=>substitutions(("a="+zero+"\n").repeat(5001)));
});
test("apply and undo with BOM, multibyte text, CRLF and original permissions",async t=>{
  const root = await makeRoot(t), rel="src/a.lua";
  const text="\uFEFF-- żółw 🛰\r\nlocal a = "+zero+"\r\nreturn a, Vector2.new(), CFrame.new(0,0,0)\r\n";
  const abs=await put(root,rel,text);
  await fs.chmod(abs,0o644);
  const initialMode=(await fs.stat(abs)).mode;
  const {data:{id,edits}}=await tune(root,rel);
  assert.equal(edits.length,3);
  assert.equal(edits[0].line,2);
  assert.equal(await fs.readFile(abs,"utf8"),text);
  await assert.rejects(fs.stat(join(root,".rocore")));
  await tune(root,rel,id);
  assert.equal((await fs.stat(abs)).mode,initialMode);
  assert.match(await fs.readFile(abs,"utf8"),/Vector3.zero\r\nreturn a, Vector2.zero, CFrame.identity/);
  const rec=await fs.readFile(join(root,".rocore/backups",id+".json"),"utf8");
  assert.doesNotMatch(rec,/żółw/);
  await tune(root,rel,undefined,id);
  assert.ok((await fs.readFile(abs)).equals(Buffer.from(text)));
});
test("expired ID and tampered backup cannot overwrite later work",async t=>{
  const root = await makeRoot(t), file="a.luau";
  const abs = await put(root,file,zero);
  const {data:{id}} = await tune(root,file);
  await put(root,"b.luau",zero);
  await assert.rejects(tune(root,"b.luau",id));
  await put(root,file,zero+" ");
  await assert.rejects(tune(root,file,id),/expired/);
  await put(root,file,zero);
  await tune(root,file,id);
  const rec=join(root,".rocore/backups",id+".json");
  const value=JSON.parse(await fs.readFile(rec,"utf8"));
  value.reverse[0].to="something()";
  await fs.writeFile(rec,JSON.stringify(value));
  await assert.rejects(tune(root,file,undefined,id),/verification/);
  assert.equal(await fs.readFile(abs,"utf8"),"Vector3.zero");
  await put(root,file,"user change");
  await assert.rejects(tune(root,file,undefined,id),/refused/);
  assert.equal(await fs.readFile(abs,"utf8"),"user change");
});
test("ignored, invalid or escaped paths",async t=>{
  const root=await makeRoot(t);
  await put(root,".rocoreignore","skip.lua");
  await put(root,"skip.lua",zero);
  for (const f of ["skip.lua","../x.luau","/etc/test.lua","s\\x.luau","C:/test.luau","foo.json","x.test.lua"]) {
    await assert.rejects(tune(root,f));
  }
  await assert.rejects(kit("../Scope"));
});
test("output folders and sources refuse symlinks, no-follow handles swaps",{skip:process.platform==="win32"},async t=>{
  const root=await makeRoot(t);
  const outside=await makeRoot(t);
  const target=await put(outside,"external.lua",zero);
  const abs=await put(root,"a.lua",zero);
  await fs.symlink(outside,join(root,".rocore"));
  await fs.symlink(target,join(root,"linked.lua"));
  await assert.rejects(tune(root,"linked.lua"));
  await assert.rejects(review(root,{report:true}));
  await assert.rejects(review(root,{save:"before"}));
  await assert.rejects(kit("Scope",root));
  assert.deepEqual(await fs.readdir(outside),["external.lua"]);
  await assert.rejects(readFileNoFollow(abs,5000,{noOpenFlag:true,afterCheck:async()=>{
    await fs.rename(abs,abs+".old");
    await fs.symlink(target,abs);
  }}),/replaced/);
});
test("hard links refused for writing",{skip:process.platform==="win32"},async t=>{
  const root=await makeRoot(t);
  const abs=await put(root,"a.lua",zero);
  await fs.link(abs,join(root,"b.lua"));
  const {data:{id}}=await tune(root,"a.lua");
  await assert.rejects(tune(root,"a.lua",id),/unlinked/);
  assert.equal(await fs.readFile(abs,"utf8"),zero);
});
test("kit export does not clobber files or leak into scans",async t=>{
  const root=await makeRoot(t);
  const abs=await put(root,".rocore/kit/Scope.luau","owner");
  const {data}=await kit(undefined,root);
  assert.equal(Object.keys(data).length,8);
  assert.equal(data.FrameBudget,"exported");
  assert.match(data.Scope,/skipped/);
  assert.equal(await fs.readFile(abs,"utf8"),"owner");
  assert.equal((await review(root)).data.scripts,0);
  assert.equal((await kit("Pool")).text,await fs.readFile("kit/Pool.luau","utf8"));
});
test("complete baselines compare by rule and file across line moves",async t=>{
  const root=await makeRoot(t);
  const bad="while true do end\n";
  await put(root,"loop.luau",bad);
  await review(root,{save:"v1"});
  await assert.rejects(review(root,{save:"v1"}),/exists/);
  for (const name of ["../abc","bad.json","..","COM1","a".repeat(49)]) await assert.rejects(review(root,{save:name}));
  await put(root,"loop.luau","\n"+bad);
  const stable=await review(root,{baseline:"v1"});
  assert.equal(stable.hold,false);
  assert.equal(stable.data.delta.carried,1);
  await put(root,"loop.luau",bad+bad);
  const worse=await review(root,{baseline:"v1"});
  assert.equal(worse.hold,true);
  assert.equal(worse.data.delta.added,1);
  await put(root,"loop.luau","return {}");
  assert.equal((await review(root,{baseline:"v1"})).data.delta.absent,1);
  await put(root,"a.rbxmx","<bad>");
  const partial=await review(root,{baseline:"v1"});
  assert.equal(partial.data.delta.absent,null);
  assert.equal(partial.hold,true);
  await put(root,".rocore/baselines/v1.json",JSON.stringify({version:VERSION,embedded:false,groups:[["a","constructor",2]]}));
  await assert.rejects(review(root,{baseline:"v1"}));
});
test("text filtering never affects the gate",async t=>{
  const root=await makeRoot(t);
  await put(root,"a.lua","wait(1)");
  assert.equal((await review(root)).hold,false);
  const r=await review(root,{severity:"low",domain:"network",offset:1});
  assert.equal(r.hold,true);
  assert.equal(r.data.findings.length,1);
  assert.doesNotMatch(r.text,/legacy-wait/);
  for(const args of [{offset:-1},{limit:51},{mode:"other"},{severity:"normal"},{target:60},{domain:"other"}]) {
    await assert.rejects(review(root,args));
  }
});
