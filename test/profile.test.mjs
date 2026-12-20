import test from "node:test";
import assert from "node:assert/strict";
import * as fs from "node:fs/promises";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {runInNewContext} from "node:vm";
import { client, makeRoot, put } from "../scripts/fixture.mjs";
import { parseCapture, summarize, profile, probe } from "../dist/profile.js";
import { review, timing } from "../dist/ops.js";
import { render } from "../dist/report.js";

test("nearest ranks, duration, hitch threshold, longest streak",()=>{
  const c=client(16);
  c.ms.fill(20,1,4);
  c.ms.fill(50,90,95);
  c.ms[95]=80;
  const s=summarize(parseCapture({...c,beforeMb:23.1,afterMb:24.2}),60);
  assert.equal(s.p50,16);
  assert.equal(s.p95,50);
  assert.equal(s.p99,50);
  assert.equal(s.worst,80);
  assert.equal(s.hitches,6);
  assert.equal(s.over,9);
  assert.equal(s.longest,6);
  assert.equal(s.start,91);
  assert.equal(s.memoryDelta,1.1);
  assert.equal(s.rate,Number((100000/(16*91+20*3+50*5+80)).toFixed(2)));
  assert.equal(s.within,false);
  assert.equal(c.ms[95],80);
});
test("tolerance, long samples and strict parsing",()=>{
  assert.equal(summarize(client(17.5),60).within,true);
  assert.equal(summarize(client(17.51),60).within,false);
  assert.throws(()=>summarize(client(),0));
  const long={...client(),ms:Array(10000).fill(12)};
  long.ms[9999]=108;
  const s=summarize(parseCapture(long),60);
  assert.ok(s.trace.length<=180 && s.trace.at(-1)===108);
  for (const extra of [{ms:[]},{ms:Array(29).fill(16)},{ms:Array(10001).fill(1)},{ms:Array(100).fill(Infinity)},
    {ms:Array(40).fill(0)},{width:"1920"},{height:0},{side:"server"},{side:"device"},{v:2},{beforeMb:-4},{notes:"free text"}]) {
    assert.throws(()=>parseCapture({...client(),...extra}));
  }
  assert.throws(()=>parseCapture(null));
  assert.throws(()=>probe("unknown"));
});
test("matched and mismatched timings, late gate decision",async t=>{
  const root=await makeRoot(t);
  await put(root,"a.lua","return {}");
  const capture=client(40);
  const p=await profile(root,{capture,after:client()});
  assert.equal(p.delta.p95,-24);
  assert.equal(p.delta.overPoints,-100);
  assert.equal((await review(root,{capture})).hold,true);
  assert.equal((await review(root,{capture,after:client()})).hold,false);
  for(const after of [{...client(),width:700},{v:1,side:"server",ms:capture.ms}]){
    const r=await review(root,{capture,after});
    assert.equal(r.hold,true);
    assert.ok(r.data.profile.warning);
    assert.equal(r.data.profile.delta,undefined);
  }
  for(const args of [{},{file:"a.json",capture},{capture,compare:"x"},{file:"a",compare:"a"},{file:"a",after:capture}]) {
    await assert.rejects(profile(root,args));
  }
});
test("private import filenames, JSON format and offline output",async t=>{
  const root=await makeRoot(t);
  await put(root,".rocore/imports/a.json","\uFEFF"+JSON.stringify(client()));
  await put(root,".rocore/imports/b.json",JSON.stringify(client(25)));
  await put(root,".rocore/imports/bad.json","{");
  const r=await timing(root,{file:"a.json",compare:"b.json",report:true});
  assert.equal(r.data.delta.p95,9);
  const html=await fs.readFile(join(root,r.data.report),"utf8");
  assert.match(html,/Peak frame time/);
  assert.doesNotMatch(html,/https?:\/\//);
  for(const file of ["bad.json","../a.json","/etc/passwd","a.csv"]) await assert.rejects(timing(root,{file}));
});
test("report escapes project strings, enforces script hash and filters interactively",async ()=>{
  const {data} = await review("examples/island");
  data.findings[0].file='<img src=x onerror="broken"></script>';
  const html=render(data);
  assert.equal(html.match(/<script>/g).length,1);
  assert.doesNotMatch(html,/<img|https?:\/\//);
  assert.match(html,/&lt;img/);
  const js=html.match(/<script>([\s\S]+?)<\/script>/)[1];
  assert.ok(html.includes("sha256-"+createHash("sha256").update(js).digest("base64")));
  const elements=Object.fromEntries(["items","clear","domain","priority","query","shown","empty"].map(k=>[k,{
    value:"",addEventListener(key,cb){this[key]=cb}
  }]));
  const rows=["cpu","ui"].map((domain,i)=>({textContent:"item "+i,dataset:{domain,priority:i?"high":"low"}}));
  runInNewContext(js,{document:{getElementById:id=>elements[id],querySelectorAll:()=>rows}},{timeout:250});
  elements.domain.value="ui";
  elements.domain.input();
  assert.ok(rows[0].hidden && !rows[1].hidden);
  elements.query.value="missing";
  elements.query.input();
  assert.equal(elements.empty.hidden,false);
  elements.clear.click();
  assert.equal(elements.shown.textContent,"2 shown");
});
test("opt-in regression limit can catch slower p95 below the absolute target",async t=>{
  const root=await makeRoot(t);
  await put(root,"x.lua","return {}");
  const args={capture:client(12),after:client(13.2),maxRegression:10};
  const pass=await review(root,args);
  assert.equal(pass.hold,false);
  assert.equal(pass.data.profile.regression.changePct,10);
  const fail=await review(root,{...args,after:client(13.21)});
  assert.equal(fail.hold,true);
  assert.equal(fail.data.gate.regressionOver,true);
  assert.equal(fail.data.gate.timingOver,false);
  assert.match(render(fail.data,undefined,fail.data.profile),/Above 10% regression allowance/);
  await assert.rejects(review(root,{capture:client(),maxRegression:0}));
  await assert.rejects(review(root,{...args,maxRegression:101}));
  await assert.rejects(review(root,{maxRegression:1}));
});
