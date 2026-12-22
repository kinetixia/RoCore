import test from "node:test";
import assert from "node:assert/strict";
import { findRhythm, matchTimers } from "../dist/rhythm.js";
import { certainty, pairedChance } from "../dist/noise.js";
import { decide } from "../dist/decision.js";
import { probe, profile, profileText } from "../dist/profile.js";
import { scan as read } from "../dist/scan/index.js";
import { makeRoot, put } from "../scripts/fixture.mjs";

let seed = 7;
const rnd = () => (seed = (Math.imul(seed,1103515245)+12345)&0x7fffffff)/0x7fffffff;
/** Frames near 60 FPS with a spike after every `every` ms, or at random moments. */
function frames({every=0,random=0,extra=40,length=12000,scale=1}={}) {
  const ms = [];
  for (let clock=0, due=every ? 400 : Infinity; clock<length;) {
    let dt = (16.4+rnd())*scale;
    if (clock>=due) { dt += extra; due = clock+dt+every; }
    if (rnd()<random*dt/1000) dt += extra;
    clock += dt;
    ms.push(Number(dt.toFixed(1)));
  }
  return ms;
}
const capture = (ms,over={}) => ({v:1,side:"client",width:1280,height:720,ms,...over});

test("a steady spike has a period, random and constant frames do not",()=>{
  const r = findRhythm(frames({every:1000}));
  assert.ok(r.periodMs>1000 && r.periodMs<1080, JSON.stringify(r));
  assert.ok(Math.abs(r.extraMs-40)<2);
  assert.ok(r.hits>=9 && r.hits<=r.beats);
  assert.equal(findRhythm(frames()),null);
  assert.equal(findRhythm(Array(60).fill(16.6)),null);
  let alarms = 0;
  for (let i=0;i<50;i++) if (findRhythm(frames({random:1}))) alarms++;
  assert.ok(alarms<=2,alarms+" of 50");
});

test("fast loops with uneven work are found, whichever way they keep time",()=>{
  const timer = (line,every) => ({file:"a.luau",line,side:"client",every,sure:true,work:[]});
  const loops = [timer(1,.2),timer(2,.25),timer(3,.33),timer(4,.5)];
  for (const spawned of [false,true]) for (const [line,every] of [[2,250],[4,500]]) {
    const ms = [];
    for (let clock=0, due=100, i=0; clock<12000;) {
      let dt = 16.4+rnd();
      if (clock>=due) { dt += 15+rnd()*40; due = clock+(spawned ? 0 : dt)+every; }
      // Another hitch swallows a beat and moves all later ones.
      if (++i===200) dt += 120;
      clock += dt;
      ms.push(Number(dt.toFixed(1)));
    }
    const r = findRhythm(ms);
    assert.ok(r,`${every} ${spawned}`);
    assert.equal(matchTimers(r,loops,"client")[0].line,line,JSON.stringify(r));
  }
});

test("timers are matched by interval, same side first",()=>{
  const r = findRhythm(frames({every:1000}));
  const timer = (line,every,side="client") => ({file:"a.luau",line,side,every,sure:true,work:[]});
  assert.deepEqual(matchTimers(r,[timer(1,.5),timer(2,1,"server"),timer(3,1),timer(4,2)],"client").map(t=>t.line),[3,2]);
});

test("known waits become timers with the work they reach",async t=>{
  const root = await makeRoot(t);
  await put(root,"src/server/Save.server.luau",`local Http = game:GetService("HttpService")
local function pack() return Http:JSONEncode({}) end
while true do
  task.wait(2)
  pack()
end`);
  await put(root,"src/client/Odd.client.luau",`local pause = script:GetAttribute("Pause")
while true do
  task.wait(pause)
end`);
  const {review:scan} = await read(root);
  assert.equal(scan.timers.length,1);
  const [one] = scan.timers;
  assert.deepEqual([one.line,one.every,one.side,one.sure],[3,2,"server",true]);
  assert.deepEqual(one.work.map(w=>[w.rule,w.line]),[["json",2]]);
});

test("a regular spike leads to its loop, and to a profile step without one",async t=>{
  const root = await makeRoot(t);
  await put(root,"src/client/Tick.client.luau",`while true do
  task.wait(1)
  workspace:GetDescendants()
end`);
  const {review:scan} = await read(root);
  const p = await profile(root,{capture:capture(frames({every:1000}))});
  const d = decide(scan,p);
  assert.equal(d.action,"inspect");
  assert.match(d.at,/Tick\.client\.luau:1$/);
  assert.match(d.reason,/by time only/);
  assert.match(profileText(p),/Spikes repeat about every/);
  assert.match(decide({...scan,timers:[]},p).reason,/No loop with that interval/);
});

test("a frame set by the GPU does not lead to script work",async t=>{
  const root = await makeRoot(t);
  await put(root,"src/client/Json.client.luau",`local Http = game:GetService("HttpService")
game:GetService("RunService").Heartbeat:Connect(function() Http:JSONEncode({}) end)`);
  const {review:scan} = await read(root);
  const slow = Array.from({length:200},(_,i)=>30+i%3);
  const script = decide(scan,await profile(root,{capture:capture(slow,{gpuMs:4})}));
  const card = decide(scan,await profile(root,{capture:capture(slow,{gpuMs:29})}));
  assert.equal(script.action,"inspect");
  assert.equal(card.action,"profile");
  assert.match(card.reason,/GPU needs 29 ms/);
});

test("noise is not a regression and a real change is",async t=>{
  const a = frames(), b = frames(), c = frames({scale:1.2});
  assert.equal(certainty(a,b).verdict,"unclear");
  assert.equal(certainty(a,c).verdict,"slower");
  assert.equal(certainty(c,a).verdict,"faster");
  assert.deepEqual(certainty(a,c),certainty(a,c));
  const p = await profile(await makeRoot(t),{capture:capture(a),after:capture(c),target:30,maxRegression:5});
  assert.equal(p.certainty.verdict,"slower");
  assert.match(profileText(p),/beyond the noise/);
});

test("the paired test needs six pairs that agree",()=>{
  assert.ok(pairedChance([1,2,3,4,5])>.05);
  assert.equal(pairedChance([1,2,3,4,5,6]),.0313);
  assert.ok(pairedChance([1,-2,3,-4,5,-6])>.5);
  assert.equal(pairedChance([0,0,0,0,0,0]),1);
});

test("the probe measures 5 to 30 seconds",()=>{
  assert.match(probe("client",30),/elapsed >= 30/);
  assert.match(probe("client"),/elapsed >= 5 /);
  for (const n of [4,31,7.5,NaN]) assert.throws(()=>probe("client",n),/5 to 30/);
});
