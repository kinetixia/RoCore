import test from "node:test";
import assert from "node:assert/strict";
import { readFile, readdir } from "node:fs/promises";
import { resolve,join } from "node:path";
import { spawnSync } from "node:child_process";
import { handle } from "../dist/server.js";
import { VERSION } from "../dist/types.js";
import { client, makeRoot, put } from "../scripts/fixture.mjs";

const rpc = (id,method,params={}) => ({jsonrpc:"2.0",id,method,params});
const mcp = async (root,name,args={})=>(await handle(rpc(1,"tools/call",{name:"rocore_"+name,arguments:args}),root)).result;
function child(root, entry, args=[], input="") {
  const r=spawnSync(process.execPath,[resolve("dist/"+entry+".js"),...args],{cwd:root,input,encoding:"utf8",timeout:10000,
    env:{...process.env,CLAUDE_PROJECT_DIR:root,ROCORE_MODEL:"opus"}});
  if (r.error) throw r.error;
  return r;
}
const cli=(root,...args)=>child(root,"cli",args);

test("manifest, version, skill inventory and server agree",async ()=>{
  const json=async path=>JSON.parse(await readFile(path,"utf8"));
  const p=await json(".claude-plugin/plugin.json");
  const registry=await json(".claude-plugin/marketplace.json");
  assert.equal(p.version,VERSION);
  assert.equal(registry.plugins[0].name,p.name);
  assert.equal(registry.plugins[0].version,p.version);
  assert.equal((await json("package.json")).version,p.version);
  assert.equal(p.mcpServers.rocore.args[0],"${CLAUDE_PLUGIN_ROOT}/dist/server.js");
  const skills=await readdir("skills");
  assert.deepEqual(skills.sort(),["kit","optimize","profile","scan","updates"]);
  for(const name of skills) {
    const s=await readFile("skills/"+name+"/SKILL.md","utf8");
    assert.ok(s.startsWith("---\nname: "+name+"\ndescription: "));
  }
});
test("MCP initialize, tool schema, invalid messages and docs",async ()=>{
  const init=await handle(rpc(1,"initialize",{protocolVersion:"2025-03-26"}),".");
  assert.equal(init.result.protocolVersion,"2025-03-26");
  assert.equal(init.result.serverInfo.version,VERSION);
  const list=(await handle(rpc(2,"tools/list"),".")).result.tools;
  assert.equal(list.length,10);
  for (const t of list) {
    assert.ok(t.name.startsWith("rocore_") && t.description && !t.run);
    assert.equal(t.inputSchema.additionalProperties,false);
    assert.equal(t.annotations.openWorldHint,false);
  }
  assert.equal((await handle({}, ".")).error.code,-32600);
  assert.equal((await handle(rpc(4,"unknown"), ".")).error.code,-32601);
  assert.equal((await handle(rpc(4,"tools/call",{name:"x"}), ".")).error.code,-32602);
  assert.equal(await handle(rpc(undefined,"notifications/initialized"),"."),null);
});
test("MCP round trip through core tools, rejected writes and environment isolation",async t=>{
  const root=await makeRoot(t);
  await put(root,"a.lua","local p = Vector3.new(0,0,0)\nwhile true do end");
  for (const [name,args,match] of [
    ["scan",{mode:"sonnet"},/busy-loop/],["explain",{rule:"busy-loop"},/loop/],
    ["profile",{probe:"server"},/IsServer/],["profile",{capture:client()},/p95/],
    ["kit",{name:"Pool"},/function Pool:release/],["tune",{file:"a.lua"},/Review ID/],
    ["baseline",{name:"start"},/Saved baseline/],["scan",{baseline:"start"},/1 retained/],
  ]) {
    const r=await mcp(root,name,args);
    assert.ok(!r.isError);
    assert.match(r.content[0].text,match);
  }
  for(const [name,args] of [
    ["tune",{file:"a.lua",apply:"test"}],["scan",{root:".."}],["scan",{limit:0}],["profile",{probe:"client",report:true}],
    ["kit",{export:true}],["baseline",{}],["profile",{file:"../b.json"}],["scan",{domain:"x"}],["scan",{report:1}],
    ["explain",{rule:"toString"}],["tune",null]
  ]) assert.equal((await mcp(root,name,args)).isError,true);
  assert.match(await readFile(join(root,"a.lua"),"utf8"),/Vector3.new/);
  assert.deepEqual((await readdir(join(root,".rocore"))).sort(),[".gitignore","baselines"]);
});
test("stdio recovers after invalid lines and oversized input, handles cancellation",async t=>{
  const root=await makeRoot(t);
  await put(root,"t.lua","while true do end");
  const line=x=>JSON.stringify(x)+"\n";
  const request = line(rpc(1,"initialize")) + "{\n"+"x".repeat(1000001)+"\n"+
    line(rpc(2,"tools/call",{name:"rocore_scan"}))+
    line(rpc(undefined,"notifications/cancelled",{requestId:2}))+
    line(rpc(3,"tools/call",{name:"rocore_scan"}))+JSON.stringify(rpc(4,"ping"));
  const r=child(root,"server",[],request);
  assert.equal(r.status,0,r.stderr);
  assert.equal(r.stderr,"");
  const rows=r.stdout.trim().split("\n").map(line=>JSON.parse(line));
  assert.equal(rows.filter(r=>r.error?.code===-32700).length,2);
  assert.ok(!rows.some(r=>r.id===2));
  assert.match(rows.find(r=>r.id===3).result.content[0].text,/HOLD/);
  assert.deepEqual(rows.find(r=>r.id===4).result,{});
});
test("CLI launch outside plugin, exit codes, profile report and review workflow",async t=>{
  const root=await makeRoot(t);
  assert.equal(cli(root,"--version").stdout.trim(),VERSION);
  assert.match(cli(root,"init").stdout,/Ready/);
  await put(root,"a.lua","while true do end\n");
  assert.equal(cli(root,"scan").status,0);
  assert.equal(cli(root,"gate").status,3);
  assert.equal(cli(root,"baseline","snapshot").status,0);
  assert.equal(cli(root,"gate","--baseline","snapshot").status,0);
  assert.equal(JSON.parse(cli(root,"compare","snapshot","--json").stdout).delta.carried,1);
  await put(root,".rocore/imports/b.json",JSON.stringify(client(42)));
  assert.equal(cli(root,"gate","--baseline","snapshot","--file","b.json").status,3);
  assert.match(cli(root,"profile","b.json","--report").stdout,/latest.html/);
  await put(root,".rocore/imports/a.json",JSON.stringify(client(12)));
  await put(root,".rocore/imports/c.json",JSON.stringify(client(16)));
  const paired=["gate","--baseline","snapshot","--file","a.json","--compare","c.json"];
  assert.equal(cli(root,...paired).status,0);
  assert.equal(cli(root,...paired,"--max-regression","10").status,3);
  assert.match(cli(root,"probe","client").stdout,/PreRender/);
  assert.match(cli(root,"kit","Scope","--export").stdout,/exported/);
  await put(root,"a.lua","return Vector2.new()");
  const {id}=JSON.parse(cli(root,"tune","a.lua","--json").stdout);
  assert.match(cli(root,"tune","a.lua","--apply",id).stdout,/Applied/);
  assert.match(cli(root,"tune","a.lua","--undo",id).stdout,/Restored/);
  for (const args of [["scan","--root"],["scan","--report","--report"],["kit","--apply","x"],["scan","--limit","1.5"],["invalid"]]){
    assert.equal(cli(root,...args).status,1);
  }
});
test("adaptive catalog is per server, changes once, validates choices and retires unused tools",async t=>{
  const root=await makeRoot(t);
  const batch=[
    rpc(1,"initialize"),rpc(2,"tools/list"),
    rpc(3,"tools/call",{name:"rocore_tools",arguments:{group:"timing"}}),
    rpc(4,"tools/list"),rpc(5,"tools/call",{name:"rocore_tools",arguments:{group:"timing"}}),
    rpc(6,"tools/call",{name:"rocore_tools",arguments:{group:"other"}}),
    rpc(7,"tools/call",{name:"rocore_tools",arguments:{group:"code"}}),
    rpc(8,"tools/list"),rpc(9,"tools/call",{name:"rocore_tools",arguments:{group:"core"}}),
    rpc(10,"tools/list"),
  ];
  const invoke=commands=>{
    const r=spawnSync(process.execPath,[resolve("dist/server.js")],{cwd:root,encoding:"utf8",
      env:{...process.env,ROCORE_TOOLS:"auto",ROCORE_OFFLINE:"1",CLAUDE_PROJECT_DIR:root},
      input:commands.map(x=>JSON.stringify(x)).join("\n")+"\n",timeout:10000});
    assert.equal(r.status,0,r.stderr);
    return r.stdout.trim().split("\n").map(x=>JSON.parse(x));
  };
  const lines=invoke(batch);
  const result=id=>lines.find(x=>x.id===id).result;
  const list=id=>result(id).tools.map(t=>t.name);
  assert.equal(result(1).capabilities.tools.listChanged,true);
  assert.deepEqual(list(2),["rocore_tools","rocore_guard","rocore_scan","rocore_rehearse"]);
  assert.ok(list(4).includes("rocore_profile") && list(4).includes("rocore_lab"));
  assert.ok(result(6).isError);
  assert.ok(list(8).includes("rocore_tune") && !list(8).includes("rocore_profile"));
  assert.deepEqual(list(10),list(2));
  assert.equal(lines.filter(m=>m.method==="notifications/tools/list_changed").length,3);
  assert.equal(invoke([rpc(1,"tools/list")])[0].result.tools.length,4);
});
