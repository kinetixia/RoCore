import test from "node:test";
import assert from "node:assert/strict";
import os from "node:os";
import path from "node:path";
import {promises as fs} from "node:fs";
import {spawnSync} from "node:child_process";
import {makeRoot} from "../scripts/fixture.mjs";
import {Updates} from "../dist/updates/manager.js";
import {parseManifest,verifyRelease,newer,releaseId} from "../dist/updates/manifest.js";
import {VERSION} from "../dist/types.js";
import {hash} from "../dist/util/workspace.js";

const release="updates/stable.json";
const getIndex=async()=>parseManifest(await fs.readFile(release));
const next=VERSION.split(".").map((n,i)=>+n+(i===2?1:0)).join(".");
async function fixture(t) {
  const home=await makeRoot(t), root=await fs.realpath(".");
  const dir=path.join(home,".rocore-updates",hash(root));
  const game=await makeRoot(t);
  const files=new Map(), reads=[];
  let clock=1800000000000;
  async function publish(version=next) {
    const m=await getIndex();
    m.version=version;
    for(const entry of m.files) {
      if(!["dist/types.js","dist/hook.js","package.json",".claude-plugin/plugin.json",".claude-plugin/marketplace.json"].includes(entry.path)) continue;
      const data=Buffer.from((await fs.readFile(entry.path,"utf8")).replaceAll(VERSION,version).replace("RoCore: this edit",`RoCore ${version}: this edit`));
      files.set(entry.path,data);
      entry.sha256=hash(data);
      entry.bytes=data.length;
    }
    files.set(release,Buffer.from(JSON.stringify(m)));
    return m;
  }
  async function loader(name) {
    reads.push(name);
    if(!files.has(name)) throw new Error("Missing file in local fixture");
    return files.get(name);
  }
  const m=await publish();
  const manager=new Updates(root,dir,loader,()=>clock,false);
  const cli=(entry,args,input)=>spawnSync(process.execPath,[path.join(root,"dist",entry+".js"),...args],{
    env:{...process.env,HOME:home,USERPROFILE:home,ROCORE_OFFLINE:"1",CLAUDE_PROJECT_DIR:game},
    cwd:game,encoding:"utf8",input,timeout:10000});
  return {home,root,dir,game,files,m,reads,publish,manager,cli,loader,nextDay:()=>{clock+=86400001;}};
}
test("manifest exactly covers launchers, tools, modules and skills",async()=>{
  const m=await getIndex();
  assert.equal(m.version,VERSION);
  await verifyRelease(".",m);
  assert.equal(m.files.filter(f=>f.path.endsWith(".luau")).length,8);
  assert.throws(()=>parseManifest(Buffer.from(JSON.stringify({...m,files:m.files.filter(f=>f.path!=="kit/FrameBudget.luau")}))));
  assert.equal(m.files.filter(f=>f.path.endsWith("SKILL.md")).length,5);
  assert.ok(m.files.every(f=>!/^(examples|src|test|node_modules|\.rocore)\//.test(f.path)));
  assert.equal(releaseId(m),releaseId(JSON.parse(JSON.stringify(m))));
  assert.ok(newer("0.12.0","0.9.9"));
  assert.throws(()=>newer("0.2.0-snapshot",VERSION));
  for (const candidate of ["dist/../other.js","/etc/passwd","dist/cli.js","kit/CON.luau","kit/../X.luau","src/index.ts","scripts/manifest.mjs"]) {
    assert.throws(()=>parseManifest(Buffer.from(JSON.stringify({...m,files:[...m.files,{...m.files[0],path:candidate}]}))));
  }
  assert.throws(()=>parseManifest(Buffer.from(JSON.stringify({...m,files:m.files.filter(f=>f.path!=="kit/DistanceBands.luau")}))));
});
test("automatic checks are opt-in, reuse files, throttle and roll back",async t=>{
  const {manager,reads,publish,nextDay,game}=await fixture(t);
  assert.equal((await manager.run("auto")).enabled,false);
  await manager.run("enable");
  assert.deepEqual(reads,[]);
  assert.equal((await manager.run("auto")).version,next);
  assert.equal(reads.length,6);
  await manager.run("auto");
  assert.equal(reads.length,6);
  nextDay();
  await publish("1.0.0");
  assert.equal((await manager.run("auto")).version,"1.0.0");
  const back=await manager.run("rollback");
  assert.ok(!back.enabled && back.version===next);
  assert.equal((await manager.run("rollback")).version,VERSION);
  assert.deepEqual(await fs.readdir(game),[]);
});
test("updated CLI and MCP execute from the verified copy, original remains usable",async t=>{
  const {manager,cli,game}=await fixture(t);
  await manager.run("apply");
  const version=cli("cli",["--version"]);
  assert.equal(version.status,0,version.stderr);
  assert.equal(version.stdout.trim(),next);
  const rpc=cli("server",[],JSON.stringify({jsonrpc:"2.0",id:1,method:"initialize"})+"\n");
  assert.equal(JSON.parse(rpc.stdout).result.serverInfo.version,next);
  assert.match(cli("cli",["kit","DistanceBands"]).stdout,/function DistanceBands.new/);
  // The hooks of the original copy run the selected version too.
  await fs.writeFile(path.join(game,"a.luau"),"while true do end");
  const edit={hook_event_name:"PostToolUse",session_id:"s",tool_name:"Write",tool_input:{file_path:path.join(game,"a.luau")}};
  assert.match(cli("hook",[],JSON.stringify(edit)).stdout,new RegExp(`RoCore ${next}: this edit`));
  const rollback=cli("cli",["updates","rollback","--json"]);
  assert.equal(JSON.parse(rollback.stdout).version,VERSION);
  assert.equal(cli("cli",["--version"]).stdout.trim(),VERSION);
});
test("offline mode blocks network and check never installs",async t=>{
  const {root,dir,loader,manager,reads}=await fixture(t);
  assert.ok((await manager.run("check")).available);
  assert.equal((await manager.status()).version,VERSION);
  const offline=new Updates(root,dir,loader,Date.now,true);
  await offline.run("enable");
  await offline.run("auto");
  await assert.rejects(offline.run("apply"),/offline/);
  await assert.rejects(offline.run("check"),/offline/);
  assert.deepEqual(reads,[release]);
});
test("bad digest, corrupt metadata, stale and incomplete releases leave the original intact",async t=>{
  const {files,manager,publish}=await fixture(t);
  files.set("dist/types.js",Buffer.from("invalid"));
  await assert.rejects(manager.run("apply"),/preserved/);
  assert.equal((await manager.status()).version,VERSION);
  const m=await publish();
  const fatal=m.files.find(f=>f.path==="dist/scan/analyze.js");
  m.files=m.files.filter(f=>f!==fatal);
  files.set(release,Buffer.from(JSON.stringify(m)));
  await assert.rejects(manager.run("apply"),/preserved/);
  const bad=await publish();
  const plugin=".claude-plugin/plugin.json";
  const config=JSON.parse(files.get(plugin));
  config.mcpServers.rocore.command="different";
  const bytes=Buffer.from(JSON.stringify(config));
  Object.assign(bad.files.find(f=>f.path===plugin),{bytes:bytes.length,sha256:hash(bytes)});
  files.set(plugin,bytes);
  files.set(release,Buffer.from(JSON.stringify(bad)));
  await assert.rejects(manager.run("apply"),/preserved/);
  await publish("0.1.0");
  assert.equal((await manager.run("apply")).version,VERSION);
});
test("local drift falls back and a verified repair recovers",async t=>{
  const {manager}=await fixture(t);
  const installed=await manager.run("apply");
  await fs.writeFile(path.join(installed.root,"kit","Pool.luau"),"corrupt");
  const status=await manager.status();
  assert.equal(status.version,VERSION);
  assert.ok(status.warnings.length);
  assert.equal((await manager.run("apply")).version,next);
  await fs.writeFile(path.join(installed.root,"extra.json"),"{}");
  assert.equal((await manager.status()).version,VERSION);
});

test("a marketplace copy points to Claude Code's own switch and never starts a second updater",async t=>{
  const base=await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(),"rocore-market-")));
  t.after(()=>fs.rm(base,{recursive:true,force:true}));
  const root=path.join(base,"plugins/cache/rocore/rocore",VERSION);
  await fs.cp("dist",path.join(root,"dist"),{recursive:true});
  await fs.copyFile("package.json",path.join(root,"package.json"));
  const run=(...args)=>spawnSync(process.execPath,[path.join(root,"dist/cli.js"),"updates",...args],{cwd:base,encoding:"utf8",env:{...process.env,HOME:base,USERPROFILE:base}});
  assert.match(run("status").stdout,/Enable auto-update/);
  const enable=run("enable");
  assert.equal(enable.status,1);
  assert.match(enable.stderr,/Enable auto-update/);
  await assert.rejects(fs.stat(path.join(base,".rocore-updates")));
});
