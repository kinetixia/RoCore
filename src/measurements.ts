/** Optional imports from the same interval as a capture. No source text,
 * arbitrary profiler labels or file reads are accepted here. */
export type Conditions = {
  scene: string; device: string; settings: string; players: number; instances: number;
};
export type Span = {
  file: string; line: number; fn: string; caller: string;
  calls: number; totalMs: number; instances?: number;
};
export interface Measurements {
  revision?: string;
  conditions?: Conditions;
  cpuMs?: number;
  gpuMs?: number;
  networkKbps?: number;
  queueP95Ms?: number;
  spans?: Span[];
}
export const channels = ["cpuMs","gpuMs","networkKbps","queueP95Ms"] as const;
const count = (n: unknown) => Number.isSafeInteger(n) && Number(n) >= 0 && Number(n) <= 1e9;
const time = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n >= 0 && n <= 1e9;
const keys = (x: unknown, allowed: readonly string[]) => !!x && typeof x === "object" && !Array.isArray(x)
  && Object.keys(x).every(k=>allowed.includes(k));
const tag = (s: unknown) => typeof s === "string" && /^[\w.-]{1,48}$/.test(s);
const source = (s: unknown) => typeof s === "string" && s.length <= 180 && /^[\w-][\w./-]*\.lua[u]?$/.test(s) && !s.includes("..");
function validSpan(s: Span) {
  if (!keys(s,["file","line","fn","caller","calls","totalMs","instances"]) || !source(s.file) ||
      !count(s.line) || !s.line || !tag(s.fn) || typeof s.caller !== "string" || s.caller.length > 191 ||
      !count(s.calls) || !s.calls || !time(s.totalMs) || (s.instances !== undefined && !count(s.instances))) return false;
  const [file,line,extra] = s.caller.split(":");
  return source(file) && !!line && /^[1-9]\d{0,8}$/.test(line) && extra === undefined;
}
export function validateMeasurements(m: Measurements) {
  if (m.revision!==undefined && (typeof m.revision!=="string" || !/^[a-f0-9]{64}$/.test(m.revision))) return false;
  const c = m.conditions;
  if (c !== undefined && (!keys(c,["scene","device","settings","players","instances"]) ||
      !tag(c.scene) || !tag(c.device) || !tag(c.settings) || !count(c.players) || !count(c.instances))) return false;
  if (channels.some(k=>m[k] !== undefined && !time(m[k]))) return false;
  if (m.spans === undefined) return true;
  return Array.isArray(m.spans) && m.spans.length <= 32 && m.spans.every(validSpan) &&
    new Set(m.spans.map(key)).size === m.spans.length;
}
const key = (s: Span) => `${s.file}:${s.line} ${s.fn} from ${s.caller}`;
const round = (n: number) => Number(n.toFixed(5));
export function measured(c: Measurements, durationMs: number) {
  const spans = c.spans?.map(s=>({...s, source:key(s), hz:round(1000*s.calls/durationMs), meanMs:round(s.totalMs/s.calls)}));
  const values = channels.flatMap(k=>c[k] === undefined ? [] : [`${k} ${c[k]}`]);
  const details = [
    ...(values.length ? ["Imported averages and queue latency · "+values.join(" · ")] : []),
    ...(spans ?? []).map(s=>`Measured ${s.source} · ${s.calls} calls · ${s.hz}/s · ${s.meanMs} ms/call · ${s.totalMs} ms total${s.instances === undefined ? "" : " · "+s.instances+" instances"}`),
  ];
  return {revision:c.revision, conditions:c.conditions, cpuMs:c.cpuMs, gpuMs:c.gpuMs, networkKbps:c.networkKbps, queueP95Ms:c.queueP95Ms, spans, details};
}
type Sample = ReturnType<typeof measured> & {seconds:number; memoryDelta:number|null};
/** Effects and streaming move the instance count slightly between runs of the same scene. */
export function compatible(a: Sample, b: Sample) {
  const x = a.conditions, y = b.conditions;
  if (!x && !y) return true;
  return !!x && !!y && x.scene === y.scene && x.device === y.device && x.settings === y.settings &&
    x.players === y.players && Math.abs(x.instances-y.instances) <= .05*Math.max(x.instances,y.instances) && Math.abs(a.seconds-b.seconds) <= .1*Math.max(a.seconds,b.seconds);
}
export function changes(a: Sample,b: Sample) {
  const lines: string[] = [];
  if (!a.conditions || !b.conditions) lines.push("Conditions unverified. Check scene, device, settings, population and recording duration.");
  if (a.conditions && b.conditions && a.conditions.instances !== b.conditions.instances) lines.push(`Instances ${a.conditions.instances} → ${b.conditions.instances}`);
  for (const k of [...channels,"memoryDelta"] as const) {
    const x = a[k], y = b[k];
    if (x != null && y != null && y>x) lines.push(`Higher ${k} · ${x} → ${y}`);
    else if ((x == null) !== (y == null)) lines.push(`Unpaired ${k} · change unknown`);
  }
  for (const name of new Set([...(a.spans ?? []),...(b.spans ?? [])].map(s=>s.source))) {
    const x = a.spans?.find(s=>s.source===name), y = b.spans?.find(s=>s.source===name);
    lines.push(x && y ? `${name} · ${x.meanMs} → ${y.meanMs} ms/call · ${x.hz} → ${y.hz}/s` : `${name} · unpaired, cost change unknown`);
  }
  return lines;
}
