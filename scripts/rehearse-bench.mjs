// How well does the simulated run find a heavy loop and its pace? Plants one loop at a time into
// a small game that also has other work going on. Every wait comes from a setting, not a literal.
//   npm run build && node scripts/rehearse-bench.mjs
import { measure, play } from "../dist/rehearse.js";
import { makeRoot, put } from "./fixture.mjs";
import * as fs from "node:fs/promises";

const project=JSON.stringify({name:"g",tree:{$className:"DataModel",ServerScriptService:{$path:"server"},StarterPlayer:{StarterPlayerScripts:{$path:"client"}},ReplicatedStorage:{Config:{$path:"Config.luau"}}}});
const calm=`local RunService = game:GetService("RunService")
RunService.Heartbeat:Connect(function() for i = 1, 200 do local _ = i end end)
task.spawn(function() while true do task.wait(0.5) for i = 1, 300 do local _ = i end end end)
`;
const waits=[.25,.5,1,2,3,5,10,20], shapes={
  wait:"while true do\n\ttask.wait(Config.Every)\n\twork()\nend",
  delay:"local function round()\n\twork()\n\ttask.delay(Config.Every, round)\nend\nround()",
};
const jobs=[];
for (const side of ["server","client"]) for (const [shape,code] of Object.entries(shapes)) for (const every of waits) jobs.push({side,shape,every,code});
const rows=[];
await Promise.all([0,1,2,3].map(async lane=>{ for (const j of jobs.filter((_,i)=>i%4===lane)) {
  const root=await makeRoot();
  try {
    await put(root,"default.project.json",project);
    await put(root,"Config.luau",`return { Every = ${j.every} }`);
    const loop=`local Config = require(game.ReplicatedStorage.Config)\nlocal function work() for i = 1, 40000 do local _ = i end end\n${j.code}\n`;
    await put(root,"server/Main.server.luau",calm); await put(root,"client/Main.client.luau",calm);
    await put(root,`${j.side}/Loop.${j.side}.luau`,loop);
    const w=measure(await play(root)), hit=w.loads.find(l=>l.kind==="spike" && /Loop/.test(l.at.file));
    const pace=w.callbacks.find(c=>/Loop/.test(c.at.file) && c.every)?.every;
    rows.push({...j,found:!!hit,error:pace===undefined ? null : Math.abs(pace-j.every)/j.every,wrong:w.loads.filter(l=>!/Loop/.test(l.at.file)).length});
  } finally { await fs.rm(root,{recursive:true,force:true}); }
}}));
for (const every of waits) { const r=rows.filter(x=>x.every===every); console.log(`every ${every} s · found ${r.filter(x=>x.found).length} of ${r.length} · pace off by at most ${(100*Math.max(...r.map(x=>x.error ?? 1))).toFixed(1)}%`); }
console.log(`${rows.filter(r=>r.found).length} of ${rows.length} loops found, ${rows.reduce((n,r)=>n+r.wrong,0)} other places reported.`);
