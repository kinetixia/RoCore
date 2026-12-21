// Deterministic corpus, repeatable measurements with no API calls.
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { join,resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { guard } from "../dist/guard.js";
import { makeRoot, put, upgradeRadar } from "./fixture.mjs";
import { clearCache } from "../dist/scan/index.js";
import { createCatalog, handle } from "../dist/server.js";
import { review } from "../dist/ops.js";
import { VERSION } from "../dist/types.js";

const estimate = text=>Math.ceil(text.length/4);
const samples = a=>a.slice().sort((a,b)=>a-b).map(n=>Number(n.toFixed(2)));
const median = a=>samples(a)[Math.floor(a.length/2)];
const measure = async (count,fn)=>{
  const values=[];
  for(let i=0;i<count;i++) {
    const start=performance.now();
    await fn();
    values.push(performance.now()-start);
  }
  return {medianMs:median(values),roundsMs:samples(values)};
};

function generate(i) {
  const part = i % 10 === 0;
  const repeated = i % 50 === 0;
  return `local Route = {}
local id = ${i}
local zones = {
${Array.from({length:16},(_,k)=>`    {index = ${k+1}, distance = ${i+k}, reward = ${k*5}},`).join("\n")}
}
function Route.reward(distance)
    local reward = 0
    for _, zone in ipairs(zones) do
        if zone.distance <= distance then
            reward = zone.reward
        end
    end
    return reward
end
${part ? `local function refresh()
    Route.count = #workspace:GetDescendants()
end
${repeated ? 'game:GetService("RunService").Heartbeat:Connect(refresh)' : "refresh()"}` : ""}
Route.id = id
return Route
`;
}

const root = await makeRoot();
try {
  const large = join(root,"large");
  const files=[];
  for(let i=0;i<1000;i++) {
    const rel="src/shared/Route"+String(i).padStart(4,"0")+".luau", source=generate(i);
    await put(large,rel,source);
    files.push({rel,source});
  }
  const matches = files.filter(f=>f.source.includes("GetDescendants"));
  const lines=matches.map(f=>f.rel+": "+f.source.split("\n").find(l=>l.includes("GetDescendants")).trim());
  const full = group=>group.map(f=>f.rel+"\n"+f.source).join("\n");
  const result=async(mode,offset=0)=>review(large,{mode,offset});
  const first=await result("opus");
  const hits=first.data.findings.map(f=>f.file);
  const known=files.filter((_,i)=>i%50===0);
  assert.deepEqual(hits,known.map(f=>f.rel));
  const uncached = await measure(7,async()=>{
    clearCache();
    const r=await result("opus");
    assert.equal(r.data.reused,0);
    assert.equal(r.data.findings.length,hits.length);
  });
  const cached = await measure(7,async()=>{
    const r=await result("opus");
    assert.equal(r.data.reused,files.length);
  });
  // Introduce one new hot site. Measure the incremental review message
  // separately from the interactive tool catalog or the file reads.
  await guard(large,{accept:true});
  const changed=files[1];
  await put(large,changed.rel,changed.source.replace("return Route",'game:GetService("RunService").PreRender:Connect(function() workspace:GetDescendants() end)\\nreturn Route'));
  const change=await guard(large);
  assert.equal(change.data.high,1);
  assert.equal(change.data.added[0].file,changed.rel);
  const guardTokens=estimate(change.text);
  await put(large,changed.rel,changed.source);
  const catalog=await handle({jsonrpc:"2.0",id:1,method:"tools/list"},large);
  const tools=estimate(JSON.stringify(catalog.result));
  const adaptive=createCatalog(true);
  const compact=await handle({jsonrpc:"2.0",id:2,method:"tools/list"},large,undefined,adaptive);
  const response=await handle({jsonrpc:"2.0",id:3,method:"tools/call",params:{name:"rocore_scan",arguments:{}}},large,undefined,adaptive);
  assert.ok(!response.result.isError);
  const next=await handle({jsonrpc:"2.0",id:4,method:"tools/list"},large,undefined,adaptive);
  const refresh=adaptive.group()==="core"?0:estimate(JSON.stringify(next.result));
  const autoTools=estimate(JSON.stringify(compact.result));
  const skill=estimate(await readFile("skills/optimize/SKILL.md","utf8"));
  const views={};
  for(const [mode,limit] of [["opus",9],["sonnet",4]]) {
    const chunks=[];
    for (let offset=0;offset<hits.length;offset+=limit) chunks.push((await result(mode,offset)).text);
    const all=estimate(chunks.join("\n"));
    views[mode]={firstPage:estimate(chunks[0]),allPages:all,pages:chunks.length,
      withCatalogSkillAndAllFlaggedFiles:all+tools+skill+estimate(full(known)),
      withAutoSkillAndAllFlaggedFiles:all+autoTools+skill+estimate(full(known)),
      withAutoAndFullRefresh:all+autoTools+refresh+skill+estimate(full(known))};
  }
  const island=join(root,"island");
  await cp("examples/island",island,{recursive:true});
  const before=await review(island,{save:"before"});
  await upgradeRadar(island);
  const after=await review(island,{baseline:"before"});
  assert.equal(after.data.delta.absent,3);
  const corpus=join(root,"cases");
  for (let i=0;i<20;i++) {
    await put(corpus,"task"+i+".luau", "rs.Heartbeat:Connect(function() task.defer(function() world:GetDescendants() end) end)");
    await put(corpus,"route"+i+".luau", "rs.Heartbeat:Connect(function() path:ComputeAsync(start, goal) end)");
    await put(corpus,"cold"+i+".luau","path:ComputeAsync(start, goal)");
  }
  await put(corpus,"Scene.rbxlx",'<roblox>'+('<Item class="LocalScript"><Properties><ProtectedString name="Source"><![CDATA[rs.PreRender:Connect(function() x:Clone() end)]]></ProtectedString></Properties></Item>').repeat(20)+'</roblox>');
  async function recall(engine) {
    const {data:r}=await engine.review(corpus,{embedded:true});
    const targeted=r.findings.filter(f=>["clone","world-walk","path-solve"].includes(f.rule));
    return {hits:targeted.length,controlsFlagged:targeted.filter(f=>f.file.includes("cold")).length};
  }
  const expanded=await recall({review});
  assert.deepEqual(expanded,{hits:60,controlsFlagged:0});
  let previous;
  // Optional comparison with an explicitly provided trusted, built checkout.
  if (process.argv[2]) {
    const module=async p=>import(pathToFileURL(resolve(process.argv[2],"dist",p)).href);
    const old=await module("ops.js"), parse=await module("scan/index.js");
    const reference=await module("types.js");
    assert.ok(["0.1.0","0.2.0","0.2.1","0.3.0","0.4.0"].includes(reference.VERSION));
    const timings={};
    for (const [mode,reset] of [["uncached",true],["cached",false]]) {
      const pairs={current:[],prior:[]};
      for(let i=0;i<9;i++) {
        const choices=[["prior",old,parse.clearCache],["current",{review},clearCache]];
        for(const [which,engine,clear] of (i%2?choices.reverse():choices)) {
          if (reset) clear();
          const start=performance.now();
          const r=await engine.review(large,{mode:"opus"});
          const ms=performance.now()-start;
          assert.equal(r.data.reused,reset?0:1000);
          assert.deepEqual(r.data.findings.map(f=>f.file),hits);
          pairs[which].push(ms);
        }
      }
      timings[mode]=Object.fromEntries(Object.entries(pairs).map(([k,v])=>[k,{medianMs:median(v),roundsMs:samples(v)}]));
    }
    previous={version:reference.VERSION,expanded:await recall(old),timings};
  }
  const data={
    version:VERSION,node:process.version,platform:process.platform+"-"+process.arch,
    corpus:{files:files.length,bytes:first.data.bytes,oneOff:matches.length-hits.length,perFrame:hits.length},
    timings:{uncached,cached},guardTokens,expanded,previous,
    estimates:{method:"ceil(characters / 4), no tokenizer or billing data",
      noPlugin:{allFiles:estimate(full(files)),keywordFiles:estimate(full(matches)),keywordLines:estimate(lines.join("\n"))},
      plugin:{tools,autoTools,refresh,group:adaptive.group(),skill,flaggedFiles:estimate(full(known)),...views}},
    radar:{before:before.data.counts,after:after.data.counts,delta:after.data.delta}
  };
  const json=JSON.stringify(data,null,2)+"\n";
  await writeFile("bench/local-050.json",json);
  process.stdout.write(json);
} finally {
  await rm(root,{recursive:true,force:true});
}
