// Can RoCore tell a regular spike from random ones, and a change from noise? Simulated
// frame times with a known answer. No Studio and no game.
import { findRhythm, matchTimers } from "../dist/rhythm.js";
import { certainty, pairedChance } from "../dist/noise.js";

let seed = Number(process.argv[2] ?? 20261221);
const rnd = () => (seed = (Math.imul(seed,1103515245)+12345)&0x7fffffff)/0x7fffffff;
const normal = () => Math.sqrt(-2*Math.log(rnd()+1e-12))*Math.cos(2*Math.PI*rnd());
const pct = (a,b) => Math.round(1000*a/b)/10;

/** Frames of a game: slow drift, jitter, a loop that waits `every` seconds and unrelated hitches.
 * The wait starts when the slow frame ends ("after"), when the work ends inside it ("inside"),
 * or with the work itself, as with task.spawn ("clock"). `second` adds another loop. */
function record({every=0,cost=20,random=0,length=12,fps=60,scale=1,style="after",second=0}) {
  const frame = 1000/fps, ms = [];
  let clock = 0, load = 0, due = every ? rnd()*every*1000 : Infinity, other = second ? rnd()*second*1000 : Infinity;
  while (clock<length*1000) {
    load = .95*load+.05*normal()*6;
    let dt = Math.max(frame*.7,frame*scale+load+Math.abs(normal())*1.2);
    if (clock>=due) {
      const work = cost*(.7+.6*rnd());
      dt += work;
      due = clock+(style==="after" ? dt : style==="inside" ? work : 0)+every*1000;
    }
    if (clock>=other) { dt += cost; other = clock+dt+second*1000; }
    if (rnd()<random*dt/1000) dt += cost*(.5+rnd());
    clock += dt;
    ms.push(Math.round(dt*10)/10);
  }
  return ms;
}
const waits = [.25,.5,1,1.5,2,3], timers = waits.map((every,i)=>({file:"a.luau",line:i+1,side:"client",every,sure:true,work:[]}));
const measure = (every,o={}) => {
  let found = 0, named = 0;
  for (let t=0; t<100; t++) {
    const r = findRhythm(record({every,fps:[60,60,30,144][t%4],cost:15+rnd()*40,random:t%2 ? .15 : 0,style:["after","inside"][(t>>2)%2],...o}));
    if (!r) continue;
    found++;
    if (matchTimers(r,timers,"client")[0]?.every===every) named++;
  }
  return {foundPct:found,rightLoopFirstPct:named};
};
const beats = {}, spawned = {};
for (const every of waits) { beats[every+" s"] = measure(every); spawned[every+" s"] = measure(every,{style:"clock"}); }
const long = measure(3,{length:30}), pair = measure(.5,{second:2});
let alarms = 0;
for (let t=0; t<600; t++) if (findRhythm(record({random:[.3,.6,1,2][t%4],fps:[60,30,144][t%3]}))) alarms++;
let same = 0, naive = 0, slower = 0, wrong = 0;
for (let t=0; t<300; t++) {
  const a = record({}), b = record({}), c = record({scale:1.15});
  if (certainty(a,b).verdict!=="unclear") same++;
  const p95 = v => [...v].sort((x,y)=>x-y)[Math.ceil(v.length*.95)-1];
  if (Math.abs(p95(b)/p95(a)-1)>.05) naive++;
  const {verdict} = certainty(a,c);
  if (verdict==="slower") slower++;
  if (verdict==="faster") wrong++;
}
let luck = 0;
for (let t=0; t<1000; t++) if (pairedChance(Array.from({length:6+t%4},normal))<=.05) luck++;
console.log(JSON.stringify({
  note:"Simulated 12 s recordings. This measures the method, not Roblox.",
  regularSpikes:beats, workStartedElsewhere:spawned, threeSecondsIn30sRecording:long, halfSecondNextToATwoSecondLoop:pair, randomSpikesTakenForRegularPct:pct(alarms,600),
  sameCodeTwice:{calledDifferentPct:pct(same,300), over5PercentLimitPct:pct(naive,300)},
  p95SlowerBy15Percent:{noticedPct:pct(slower,300), wrongDirectionPct:pct(wrong,300)},
  pairedTestFalseAlarmPct:pct(luck,1000),
},null,2));
