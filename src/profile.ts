import { importData } from "./util/workspace.js";

export function probe(side: string, seconds = 5) {
  if (!Number.isInteger(seconds) || seconds < 5 || seconds > 30) throw new Error("Choose 5 to 30 seconds.");
  if (side !== "client" && side !== "server") throw new Error("Choose client or server.");
  return `-- RoCore | ${side} | read-only Studio playtest timing
local run = game:GetService("RunService")
if not run:IsStudio() or not run:IsRunning() or not run:${side === "client" ? "IsClient" : "IsServer"}() then
  error("Run on a playing Studio ${side}")
end
local stats = game:GetService("Stats")
local function memory()
  local ok, value = pcall(function() return stats:GetTotalMemoryUsageMb() end)
  if ok and value >= 0 and value < math.huge then return math.floor(value*10+0.5)/10 end
  return nil
end
local data = {v=1, side="${side}", ms={}, beforeMb=memory()}
${side === "client" ? `local camera = workspace.CurrentCamera
if not camera then error("Wait for the camera") end
data.width = math.floor(camera.ViewportSize.X+0.5)
data.height = math.floor(camera.ViewportSize.Y+0.5)` : ""}
local signal = run.${side === "client" ? "PreRender" : "Heartbeat"}
signal:Wait()
local elapsed, cost = 0, 0
for i=1,${seconds * 240} do
  local dt = signal:Wait()
  if not (dt >= 0.00005 and dt <= 10) then error("Invalid interval. Repeat without pausing.") end
  elapsed = elapsed + dt
  data.ms[i] = math.floor(dt*10000+0.5)/10
  local ok, spent = pcall(function() return stats.${side === "client" ? "RenderGPUFrameTime" : "HeartbeatTime"} end)
  cost = ok and type(spent) == "number" and cost + spent or 0/0
  if elapsed >= ${seconds} and i >= 30 then break end
end
${side === "client" ? `if camera ~= workspace.CurrentCamera or math.floor(camera.ViewportSize.X+0.5) ~= data.width or math.floor(camera.ViewportSize.Y+0.5) ~= data.height then
  error("Viewport changed. Repeat at one size.")
end` : ""}
data.afterMb = memory()
-- Documented in seconds. A value far above the frame time can only be milliseconds.
local mean = cost / #data.ms
if mean > 0 then
  if mean*1000 <= 3000*elapsed/#data.ms then mean = mean*1000 end
  data.${side === "client" ? "gpuMs" : "cpuMs"} = math.floor(mean*100+0.5)/100
end
return game:GetService("HttpService"):JSONEncode(data)`;
}

import { findRhythm, rhythmText } from "./rhythm.js";
import { certainty, type Certainty } from "./noise.js";
import { channels, validateMeasurements, measured, compatible, changes, type Measurements } from "./measurements.js";
export interface Capture extends Measurements {
  v: 1;
  side: "client" | "server";
  ms: number[];
  width?: number;
  height?: number;
  beforeMb?: number;
  afterMb?: number;
}

export function parseCapture(raw: unknown): Capture {
  const valid = (n: unknown, min: number, max: number) => typeof n === "number" && Number.isFinite(n) && n >= min && n <= max;
  const c = raw as Capture;
  if (!c || c.v !== 1 || typeof c !== "object" || Object.keys(c).some(k => !["v","side","ms","width","height","beforeMb","afterMb","conditions","spans","revision",...channels].includes(k))
    || !validateMeasurements(c) || !["client", "server"].includes(c.side)
    || (c.side === "client" && (![c.width, c.height].every(n => Number.isInteger(n) && valid(n, 1, 32768))))
    || (c.side === "server" && (c.width !== undefined || c.height !== undefined))
    || ![c.beforeMb, c.afterMb].every(n => n === undefined || valid(n, 0, 10000000))
    || !Array.isArray(c.ms) || c.ms.length < 30 || c.ms.length > 10000 || !c.ms.every(n => valid(n, 0.01, 10000))) {
    throw new Error("Invalid capture. Use v1 client with viewport or server and 30–10,000 valid intervals in ms.");
  }
  return c;
}
const round = (n: number) => Number(n.toFixed(2));
export function summarize(c: Capture, target: number) {
  if (!Number.isInteger(target) || target < 15 || target > 240) throw new Error("Choose an integer target from 15 to 240.");
  const sorted = c.ms.slice().sort((a,b) => a - b);
  const n = sorted.length, duration = c.ms.reduce((sum, ms) => sum + ms, 0);
  const percentile = (p: number) => sorted[Math.ceil(n * p) - 1]!;
  const budget = 1000 / target;
  let over = 0, streak = 0, longest = 0, hitches = 0, worstStart = 0, excess = 0;
  for (const [i, dt] of c.ms.entries()) {
    if (dt > budget * 1.05) {
      over++; streak++; excess += dt - budget;
      if (streak > longest) { longest = streak; worstStart = i - streak + 1; }
    } else streak = 0;
    if (dt >= 50) hitches++;
  }
  const memoryDelta = c.beforeMb === undefined || c.afterMb === undefined ? null : round(c.afterMb - c.beforeMb);
  const trace = [];
  const step = Math.ceil(n / 180);
  for (let i = 0; i < n; i += step) trace.push(round(Math.max(...c.ms.slice(i, i + step))));
  return {
    ...measured(c, duration),
    side: c.side, width: c.width, height: c.height, target, budget: round(budget), count: n, seconds: round(duration / 1000),
    rate: round(1000 * n / duration), p50: round(percentile(.50)), p95: round(percentile(.95)), p99: round(percentile(.99)),
    worst: round(sorted[n-1]!), over, overPct: round(100 * over / n), hitches, longest, start: longest ? worstStart + 1 : null,
    excessMs: round(excess), memoryDelta, step, trace, rhythm: findRhythm(c.ms), within: percentile(.95) <= budget * 1.05,
  };
}
export type Stats = ReturnType<typeof summarize>;
export interface Profile {
  comparability?: "single" | "mismatch" | "matched" | "unknown";
  a: Stats;
  b?: Stats;
  delta?: { p95: number; overPoints: number; rate: number };
  warning?: string;
  comparisons?: string[];
  /** Whether the p95 change is larger than the noise inside both recordings. */
  certainty?: Certainty;
  regression?: { limitPct: number; changePct: number; exceeded: boolean };
}
export interface ProfileArgs { file?: string; compare?: string; capture?: unknown; after?: unknown; target?: number; maxRegression?: number }
export async function profile(root: string, args: ProfileArgs): Promise<Profile> {
  const { file, compare, capture, after, target = 60, maxRegression } = args;
  if (maxRegression !== undefined && ((compare === undefined && after === undefined) || !Number.isInteger(maxRegression)
    || maxRegression < 0 || maxRegression > 100)) throw new Error("Regression limits require two captures and an integer percentage from 0 to 100.");
  if ((file !== undefined) === (capture !== undefined) || (compare !== undefined && (!file || compare === file)) || (after !== undefined && capture === undefined)) {
    throw new Error("Use file with optional compare, or capture with optional after.");
  }
  const first = parseCapture(file !== undefined ? await importData(root, file) : capture);
  const a = summarize(first, target);
  if (after === undefined && compare === undefined) return { a,comparability:"single" };
  const second = parseCapture(compare !== undefined ? await importData(root, compare) : after);
  const b = summarize(second, target);
  if (a.side !== b.side || a.width !== b.width || a.height !== b.height) {
    return { a, b, comparability:"mismatch", warning: "Different side or viewport. Repeat with matching settings before comparing." };
  }
  if (!compatible(a,b)) return {a,b,comparability:"mismatch",warning:"Incompatible conditions or duration. Repeat both runs with the same setup."};
  const regression = maxRegression === undefined ? undefined : {
    limitPct: maxRegression, changePct: round(100 * (b.p95 / a.p95 - 1)),
    exceeded: Math.round(b.p95 * 100) * 100 > Math.round(a.p95 * 100) * (100 + maxRegression),
  };
  return { a, b, regression, certainty: certainty(first.ms,second.ms), comparability:a.conditions ? "matched" : "unknown", comparisons: changes(a,b), delta: { p95: round(b.p95 - a.p95), overPoints: round(b.overPct - a.overPct), rate: round(b.rate - a.rate) } };
}
export function profileText(p: Profile) {
  const lines: string[] = [];
  for (const [i, s] of [p.a, p.b].entries()) if (s) {
    lines.push(`${i ? "B" : "A"} · ${s.side} ${s.width ? s.width + "×" + s.height : ""} · ${s.count} intervals / ${s.seconds}s · ${s.rate} ${s.side === "client" ? "FPS" : "Hz"}`,
      `p50 / p95 / p99 / worst · ${s.p50} / ${s.p95} / ${s.p99} / ${s.worst} ms. ${s.within ? "Within" : "Above"} ${s.budget} ms p95 budget (+5% tolerance).`,
      `${s.overPct}% over · ${s.hitches} at least 50 ms · worst streak ${s.longest}${s.start ? " from #" + s.start : ""} · memory change ${s.memoryDelta === null ? "unknown" : s.memoryDelta + " MB"}`);
    if (s.rhythm) lines.push(rhythmText(s.rhythm));
    lines.push(...s.details.slice(0,5));
    if (s.count < 100) lines.push("Short sample. Collect more intervals before interpreting p99.");
  }
  lines.push(...(p.comparisons ?? []).slice(0,8));
  if (p.b) lines.push("Comparability · "+p.comparability);
  if (p.warning) lines.push(p.warning);
  if (p.delta) lines.push(`B − A · p95 ${p.delta.p95} ms · over budget ${p.delta.overPoints} pp · rate ${p.delta.rate}/s`);
  if (p.certainty) lines.push(p.certainty.verdict === "unclear" ? `The change is within the noise of these recordings (95% range ${p.certainty.low}% to ${p.certainty.high}%). Record longer or use lab with 6 pairs.`
    : `B is ${p.certainty.verdict} beyond the noise of these recordings (95% range ${p.certainty.low}% to ${p.certainty.high}%). Another run can still differ.`);
  if (p.regression) lines.push(`P95 change ${p.regression.changePct}% · ${p.regression.exceeded ? "above" : "within"} ${p.regression.limitPct}% regression allowance.`);
  lines.push("Imported timing. Match device, camera, route and settings. Intervals cannot identify the cause of a hitch.");
  return lines.join("\n");
}
