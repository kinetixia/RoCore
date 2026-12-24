// Saved places and models in Roblox's own binary format, next to the XML ones.
import test from "node:test";
import assert from "node:assert/strict";
import { isBinary, readBinary } from "../dist/sim/binary.js";
import { review } from "../dist/ops.js";
import { makeRoot, put } from "../scripts/fixture.mjs";

const u32 = n => { const b=Buffer.alloc(4); b.writeUInt32LE(n>>>0); return b; };
const str = s => Buffer.concat([u32(Buffer.byteLength(s)),Buffer.from(s)]);
const woven = words => { const b=Buffer.alloc(words.length*4); words.forEach((w,i)=>{ for(let k=0;k<4;k++) b[k*words.length+i]=w>>>(24-8*k)&255; }); return b; };
const refs = list => woven(list.map((n,i)=>{ const d=n-(i?list[i-1]:0); return (d<<1^d>>31)>>>0; }));
const float = n => { const b=Buffer.alloc(4); b.writeFloatBE(n); const w=b.readUInt32BE(0); return (w<<1|w>>>31)>>>0; };
const chunk = (name,data) => Buffer.concat([Buffer.from(name.padEnd(4,"\0"),"latin1"),u32(0),u32(data.length),u32(0),data]);
const kinds = { boolean:[2,v=>Buffer.from(v.map(Number))], number:[4,v=>woven(v.map(float))], string:[1,v=>Buffer.concat(v.map(str))] };
/** groups: [class, how many, properties], links: [child, parent] in the order of the instances */
function rbxl(groups,links) {
  const count=groups.reduce((n,g)=>n+g[1],0);
  const parts=[Buffer.from("<roblox!\x89\xff\r\n\x1a\n\0\0","latin1"),u32(groups.length),u32(count),Buffer.alloc(8)];
  let next=0;
  groups.forEach(([name,n],i)=>{ parts.push(chunk("INST",Buffer.concat([u32(i),str(name),Buffer.from([0]),u32(n),refs(Array.from({length:n},()=>next++))]))); });
  groups.forEach(([,n,props={}],i)=>{ for(const [key,v] of Object.entries(props)) { const [type,write]=kinds[typeof v]; parts.push(chunk("PROP",Buffer.concat([u32(i),str(key),Buffer.from([type]),write(Array(n).fill(v))]))); } });
  links??=Array.from({length:count},(_,i)=>[i,-1]);
  parts.push(chunk("PRNT",Buffer.concat([Buffer.from([0]),u32(links.length),refs(links.map(l=>l[0])),refs(links.map(l=>l[1]))])),chunk("END",Buffer.from("</roblox>")));
  return Buffer.concat(parts);
}
const wall={Anchored:true,CanCollide:true,CastShadow:false,Transparency:1};
const map=()=>rbxl([["Part",120,wall],["Part",100,{...wall,Anchored:false,Transparency:0.5,Name:"secretName"}],["PointLight",8,{Enabled:true,Shadows:true}],
  ["ParticleEmitter",1,{Enabled:true,Rate:600}],["ParticleEmitter",1,{Enabled:false,Rate:900}],["Script",1,{Source:"while true do end"}]]);

test("a binary place is counted like an XML one and no longer leaves the scan incomplete",async t=>{
  const root=await makeRoot(t);
  await put(root,"Map.rbxl",map());
  const {data}=await review(root,{save:"map"});
  assert.equal(data.partial,false);
  assert.deepEqual(data.scenes,[{file:"Map.rbxl",instances:231,parts:220,unanchored:100,shadows:0,emitters:1,particlesPerSecond:600,lights:8,scripts:1,translucent:100,invisibleColliders:120}]);
  assert.deepEqual(data.findings.map(f=>f.rule).sort(),["dynamic-parts","particles","shadow-lights","transparent-parts","unseen-colliders"]);
  assert.doesNotMatch(JSON.stringify(data),/secretName/);
  const code=await review(root,{embedded:true});
  assert.equal(code.data.embeddedRead,1);
  assert.deepEqual(code.data.findings.filter(f=>f.side==="server").map(f=>[f.rule,f.file,f.line]),[["busy-loop","Map.rbxl#Script-1",1]]);
});
test("an older .rbxm that holds XML is read as XML",async t=>{
  const root=await makeRoot(t);
  await put(root,"Old.rbxm",'<roblox><Item class="Part"><Properties><bool name="Anchored">false</bool></Properties></Item></roblox>');
  const {data}=await review(root);
  assert.equal(data.partial,false);
  assert.equal(data.scenes[0].unanchored,1);
});
test("a damaged binary place is reported and never stops the scan",async t=>{
  const root=await makeRoot(t), good=map();
  assert.ok(isBinary(good));
  await put(root,"a.luau","return {}");
  for(const bad of [good.subarray(0,300),Buffer.from("not a place"),Buffer.concat([good.subarray(0,20),Buffer.alloc(200,255)])]) {
    await put(root,"Map.rbxl",bad);
    const {data}=await review(root);
    assert.equal(data.partial,true);
    assert.equal(data.scripts,1);
    assert.match(data.warnings.join(),/Map\.rbxl · unreadable/);
  }
});
test("instances that name two parents or themselves can't blow up the tree",()=>{
  // 60 folders, each twice inside the one before: read naively that is 2^60 instances.
  const links=[[0,-1]];
  for(let i=1;i<60;i++) links.push([i,i-1],[i,i-1]);
  let seen=0;
  const walk=n=>{ seen++; n.k?.forEach(walk); };
  readBinary(rbxl([["Folder",60]],links)).roots.forEach(walk);
  assert.equal(seen,60);
  assert.equal(readBinary(rbxl([["Folder",3]],[[0,1],[1,0],[2,-1]])).roots.length,1);
});

test("a city map with 42,000 parts is counted and doesn't leave the scan incomplete",async t=>{
  const root=await makeRoot(t);
  const part='<Item class="Part"><Properties><string name="Name">Wall</string><bool name="Anchored">true</bool><bool name="CastShadow">true</bool><CoordinateFrame name="CFrame"><X>1</X><Y>2</Y><Z>3</Z><R00>1</R00><R01>0</R01><R02>0</R02><R10>0</R10><R11>1</R11><R12>0</R12><R20>0</R20><R21>0</R21><R22>1</R22></CoordinateFrame></Properties></Item>';
  await put(root,"map/City.rbxmx",'<roblox version="4"><Item class="Model"><Properties/>'+part.repeat(42_000)+"</Item></roblox>");
  const {data}=await review(root);
  assert.equal(data.partial,false);
  assert.equal(data.scenes[0].parts,42_000);
  assert.ok(data.findings.some(f=>f.rule==="shadow-parts"));
});
