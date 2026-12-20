// Deterministic corpus, repeatable measurements with no API calls.
import { cp, readFile, rm, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import assert from "node:assert/strict";
import { join } from "node:path";
import { makeRoot, put, upgradeRadar } from "./fixture.mjs";
import { clearCache } from "../dist/scan/index.js";
import { handle } from "../dist/server.js";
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
  const catalog=await handle({jsonrpc:"2.0",id:1,method:"tools/list"},large);
  const tools=estimate(JSON.stringify(catalog.result));
  const skill=estimate(await readFile("skills/optimize/SKILL.md","utf8"));
  const views={};
  for(const [mode,limit] of [["opus",9],["sonnet",4]]) {
    const chunks=[];
    for (let offset=0;offset<hits.length;offset+=limit) chunks.push((await result(mode,offset)).text);
    const all=estimate(chunks.join("\n"));
    views[mode]={firstPage:estimate(chunks[0]),allPages:all,pages:chunks.length,
      withCatalogSkillAndAllFlaggedFiles:all+tools+skill+estimate(full(known))};
  }
  const island=join(root,"island");
  await cp("examples/island",island,{recursive:true});
  const before=await review(island,{save:"before"});
  await upgradeRadar(island);
  const after=await review(island,{baseline:"before"});
  assert.equal(after.data.delta.absent,3);
  const data={
    version:VERSION,node:process.version,platform:process.platform+"-"+process.arch,
    corpus:{files:files.length,bytes:first.data.bytes,oneOff:matches.length-hits.length,perFrame:hits.length},
    timings:{uncached,cached},
    estimates:{method:"ceil(characters / 4), no tokenizer or billing data",
      noPlugin:{allFiles:estimate(full(files)),keywordFiles:estimate(full(matches)),keywordLines:estimate(lines.join("\n"))},
      plugin:{tools,skill,flaggedFiles:estimate(full(known)),...views}},
    radar:{before:before.data.counts,after:after.data.counts,delta:after.data.delta}
  };
  const json=JSON.stringify(data,null,2)+"\n";
  await writeFile("bench/local-010.json",json);
  process.stdout.write(json);
} finally {
  await rm(root,{recursive:true,force:true});
}
