import { importData, saveReport } from "./util/workspace.js";
import { parseCapture, summarize, type Stats } from "./profile.js";
import { compatible, changes } from "./measurements.js";
import { render } from "./report.js";
import { pairedChance } from "./noise.js";

interface Limits {
  minSamples: number;
  maxRegression?: number;
  maxOverPct?: number;
  maxStreak?: number;
  maxHitches?: number;
  maxMemoryGrowthMb?: number;
  maxCpuMs?: number;
  maxGpuMs?: number;
  maxQueueP95Ms?: number;
}
interface Plan {
  target: number;
  limits: Limits;
  pairs: {before:string; after:string}[];
}
function object(v:unknown,keys:string[]):v is Record<string,unknown> {
  return !!v && typeof v === "object" && !Array.isArray(v) && Object.keys(v).every(k=>keys.includes(k));
}
function inRange(v:unknown,min:number,max:number) {
  return typeof v==="number" && Number.isInteger(v) && v>=min && v<=max;
}
export function parsePlan(raw:unknown):Plan {
  if (!object(raw,["v","target","limits","pairs"]) || raw.v!==1 || !Array.isArray(raw.pairs) ||
      raw.pairs.length<3 || raw.pairs.length>12 || (raw.target!==undefined && !inRange(raw.target,15,240)))
    throw new Error("Use a v1 lab plan with 3–12 pairs and a target of 15–240 Hz.");
  const bounds:Record<string,[number,number]>={
    maxCpuMs:[0,10000],maxGpuMs:[0,10000],maxQueueP95Ms:[0,10000000],
    minSamples:[30,10000],maxRegression:[0,100],maxOverPct:[0,100],
    maxStreak:[0,10000],maxHitches:[0,10000],maxMemoryGrowthMb:[0,10000000],
  };
  if (raw.limits !== undefined && (!object(raw.limits,Object.keys(bounds)) ||
    !Object.entries(raw.limits).every(([k,v])=>["maxCpuMs","maxGpuMs","maxQueueP95Ms"].includes(k)
      ? typeof v==="number" && Number.isFinite(v) && v>=0 && v<=bounds[k]![1] : inRange(v,...bounds[k]!))))
    throw new Error("Invalid lab budget. Use integer thresholds except for CPU, GPU and queue milliseconds.");
  const names=new Set<string>();
  for (const pair of raw.pairs) {
    if (!object(pair,["before","after"])) throw new Error("Each pair requires before and after filenames.");
    for (const file of [pair.before,pair.after]) {
      if (typeof file !== "string" || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}\.json$/.test(file) || names.has(file.toLowerCase()))
        throw new Error("Each capture must be a distinct local JSON filename.");
      names.add(file.toLowerCase());
    }
  }
  return {target:(raw.target as number|undefined)??60,limits:{minSamples:100,...(raw.limits as Partial<Limits>)},pairs:raw.pairs};
}

const round=(n:number)=>Number(n.toFixed(2));
function median(values:number[]) {
  const sorted = [...values].sort((a,b)=>a-b);
  const mid=Math.floor(values.length/2);
  return values.length%2 ? sorted[mid]! : (sorted[mid-1]! + sorted[mid]!)/2;
}
function summary(s:Stats) {
  const {trace: _trace, ...summary}=s;
  return summary;
}
function assess(a:Stats,b:Stats,limits:Limits) {
  const issues:string[]=[];
  if (Math.min(a.count,b.count)<limits.minSamples) issues.push("too few samples");
  if (!b.within) issues.push("p95 above target");
  if (limits.maxRegression!==undefined &&
      Math.round(b.p95*100)*100 > Math.round(a.p95*100)*(100+limits.maxRegression)) issues.push("p95 regression");
  if (limits.maxOverPct!==undefined && b.over*100 > limits.maxOverPct*b.count) issues.push("over-budget share");
  if (limits.maxStreak!==undefined && b.longest>limits.maxStreak) issues.push("stall streak");
  if (limits.maxHitches!==undefined && b.hitches>limits.maxHitches) issues.push("hitch count");
  if (limits.maxMemoryGrowthMb!==undefined) {
    if (b.memoryDelta===null) issues.push("memory data missing");
    else if (b.memoryDelta>limits.maxMemoryGrowthMb) issues.push("memory growth");
  }
  for (const [k,limit] of [["cpuMs",limits.maxCpuMs],["gpuMs",limits.maxGpuMs],["queueP95Ms",limits.maxQueueP95Ms]] as const) {
    if (limit===undefined) continue;
    if (b[k]===undefined) issues.push(k+" missing");
    else if (b[k]>limit) issues.push(k+" above budget");
  }
  const changePct=100*(b.p95/a.p95-1);
  return {before:summary(a),after:summary(b),comparisons:changes(a,b),issues,changePct:round(changePct)};
}

export async function analyzePlan(root:string,plan:Plan,signal?:AbortSignal) {
  const rows:ReturnType<typeof assess>[]=[];
  let reference:Stats|undefined;
  for (const pair of plan.pairs) {
    signal?.throwIfAborted();
    const [a,b]=await Promise.all([pair.before,pair.after].map(async file=>
      summarize(parseCapture(await importData(root,file)),plan.target))) as [Stats,Stats];
    reference??=a;
    for (const value of [a,b]) {
      if (reference.side!==value.side || reference.width!==value.width || reference.height!==value.height)
        throw new Error("Incompatible lab recordings. Use the same side and viewport for every run.");
      if (!compatible(reference,value) || !compatible(a,b)) throw new Error("Incompatible lab conditions or duration.");
    }
    rows.push(assess(a,b,plan.limits));
  }
  if (!reference) throw new Error("Empty lab plan.");
  const group=(key:"before"|"after")=>{
    const values=rows.map(r=>r[key].p95);
    return {p50:round(median(rows.map(r=>r[key].p50))),worst:Math.max(...rows.map(r=>r[key].worst)),p95:round(median(values)),min:Math.min(...values),max:Math.max(...values),
      p99:round(median(rows.map(r=>r[key].p99))),rate:round(median(rows.map(r=>r[key].rate))),
      hitches:rows.reduce((n,r)=>n+r[key].hitches,0)};
  };
  const failed=rows.filter(r=>r.issues.length>0).length;
  const chance=pairedChance(rows.map(r=>Math.log(r.after.p95/r.before.p95)));
  return {
    decision: failed?"HOLD":"CLEAR",target:plan.target,limits:plan.limits,failed,
    comparability:reference.conditions ? "matched" : "unknown",
    side:reference.side,width:reference.width,height:reference.height,rows,
    before:group("before"),after:group("after"),
    medianChange:round(median(rows.map(r=>100*(r.after.p95/r.before.p95-1)))),
    chance,faster:rows.filter(r=>r.after.p95<r.before.p95).length,
    slower:rows.filter(r=>r.after.p95>r.before.p95).length,
  };
}
export type Lab = Awaited<ReturnType<typeof analyzePlan>>;
export async function lab(root:string,file:string,report=false,signal?:AbortSignal) {
  const data=await analyzePlan(root,parsePlan(await importData(root,file)),signal);
  const failed=data.rows.flatMap((row,i)=>row.issues.length ? ["Pair "+(i+1)+" · "+row.issues.join(", ")] : []);
  const lines=[
    `Lab ${data.decision} · ${data.side} · ${data.rows.length} pairs · ${data.failed} outside limits · ${data.target} Hz`,
    "Comparability · "+data.comparability,
    `Median p95 ${data.before.p95} → ${data.after.p95} ms · median paired change ${data.medianChange}%`,
    `${data.faster} faster / ${data.slower} slower / ${data.rows.length-data.faster-data.slower} tied. Match route, device and settings.`,
    data.chance<=.05 ? `The direction is consistent. A difference like this has a ${Number((100*data.chance).toFixed(1))}% chance without a real change.`
      : data.rows.length<6 ? `${data.rows.length} pairs can't separate a real change from luck. Record at least 6.` : `No proven difference. Luck alone gives this in ${Math.round(100*data.chance)}% of cases.`,
    `Median p50 ${data.before.p50} → ${data.after.p50} ms · median p99 ${data.before.p99} → ${data.after.p99} ms · worst ${data.before.worst} → ${data.after.worst} ms`,
    ...failed,
    ...[...new Set(data.rows.flatMap(row=>row.comparisons))].slice(0,8),
  ];
  signal?.throwIfAborted();
  const saved=report?await saveReport(root,render(undefined,undefined,undefined,data)):undefined;
  if (saved) lines.push("Saved "+saved);
  return {hold:data.failed>0,data:{...data,report:saved},text:lines.join("\n")};
}
