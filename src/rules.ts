import type { Domain, Severity, Finding } from "./types.js";
import { severity } from "./types.js";

export interface Guide {
  domain: Domain;
  severity: Severity;
  title: string;
  why: string;
  change: string;
  verify: string;
  kit?: string;
}

function guide(domain: Domain, priority: Severity, title: string, why: string, change: string, verify: string, kit?: string): Guide {
  return { domain, severity: priority, title, why, change, verify, kit };
}

// Priorities are review order. They do not predict frame time.
const catalog = {
  "busy-loop": guide("cpu", "high", "Unbounded loop without a visible yield",
    "A loop can monopolize its scheduler thread until the script times out. Called functions may yield internally.",
    "Use a signal or a cancellable scheduled update. Check early exits and yielding helpers first.",
    "Trigger and stop the behavior twice. Compare scheduler time and remaining tasks.", "Cadence"),
  "world-walk": guide("cpu", "high", "Hierarchy traversal in repeated work",
    "GetDescendants builds a new array and visits every descendant each time.",
    "Track a narrower tagged set and handle additions and removals. Preserve streaming and ordering semantics.",
    "Compare matching instances, joins and removals, then profile the callback.", "TagIndex"),
  "child-list": guide("cpu", "medium", "Repeated child or tag enumeration",
    "Each list request creates a fresh array. This grows with object count.",
    "Snapshot once per batch or maintain a live set. Do not retain destroyed instances.",
    "Compare element counts as objects spawn, despawn and stream in.", "TagIndex"),
  "sort": guide("cpu", "medium", "Sorting in a fast update",
    "Sorting the same collection repeatedly can dominate a large update.",
    "Invalidate on changes, sort less often or maintain the top results incrementally.",
    "Check ties and ordering, then compare worst-case update time."),
  "clone": guide("memory", "high", "Cloning on a hot path",
    "Repeated clones can produce allocation and replication bursts.",
    "Pool bounded cosmetic instances only. Reset state, ownership and listeners before reuse.",
    "Stress bursts and verify that active objects, sounds and listeners return to baseline.", "Pool"),
  "create": guide("memory", "medium", "Object creation during an update",
    "Constructing instances on each tick adds allocation and lifecycle work.",
    "Create a stable set once or pool short-lived effects. Give each resource an owner.",
    "Measure allocation spikes and instance counts over repeated cycles.", "Pool"),
  "connect": guide("memory", "high", "New listener inside repeated work",
    "Repeated connections can accumulate callbacks while the signal remains alive.",
    "Connect once per lifetime and disconnect on teardown. Check for an existing cleanup owner.",
    "Reopen the screen ten times and confirm each input triggers one callback.", "Scope"),
  "tasks": guide("cpu", "medium", "Task scheduling on each update",
    "Deferred tasks can overlap when work takes longer than its trigger interval.",
    "Coalesce redundant work or drain a bounded queue. Keep deadlines and backpressure explicit.",
    "Compare queue depth and worst-case latency under a burst.", "FrameQueue"),
  "scan-physics": guide("physics", "high", "Spatial queries in a repeated batch",
    "A query per entity per update can multiply broad-phase work.",
    "Filter candidates first, stagger noncritical queries and keep authoritative hits accurate.",
    "Test edge hits, moving targets and crowded areas. Compare physics frame time.", "Cadence"),
  "query-params": guide("physics", "medium", "Creating query parameters on every tick",
    "Fresh parameter objects can add avoidable allocation work.",
    "Reuse a private parameter object per owner only if filters remain valid and calls do not overlap.",
    "Test competing queries, filter updates and respawns."),
  "broadcast": guide("network", "high", "Repeated broadcast to every client",
    "Each FireAllClients can fan out to every connected player.",
    "Send relevant deltas to interested players. Preserve initial state and required event ordering.",
    "Compare traffic at multiple player counts and verify late joins and resynchronization."),
  "remote": guide("network", "high", "Remote call in a fast update",
    "Sending per tick couples traffic to frame rate and can queue stale data.",
    "Send on meaningful change with a rate cap. Keep reliable transactions distinct from disposable visuals.",
    "Check message counts, latency and final state under packet delay.", "Cadence"),
  "invoke": guide("network", "high", "Yielding remote request in repeated work",
    "Request-response calls can overlap and delay dependent work.",
    "Move the request out of the tick and bound concurrency. Reject stale replies.",
    "Test missing responses and a slow peer. Check outstanding requests."),
  "store": guide("storage", "high", "Persistence call in a fast loop",
    "A request per update can consume persistence budgets or build queues. Confirm the receiving service first.",
    "Mark dirty state, consolidate saves and respect budgets. Preserve receipt handling and shutdown flushes.",
    "Use isolated test data. Exercise rejoin, shutdown and retry paths."),
  "preload": guide("render", "high", "Broad asset preload",
    "Preloading the entire world or preloading on each frame grows work with asset count.",
    "Preload only the critical first view. Stream later assets in bounded groups.",
    "Check cold start, time to first input and missing assets on a constrained client."),
  "wait-child": guide("cpu", "medium", "Potential wait in a fast callback",
    "WaitForChild may suspend the callback when a child is unavailable.",
    "Resolve stable objects during setup. Invalidate references on respawn or streaming changes.",
    "Check the missing-child case and confirm the callback does not accumulate."),
  "tween": guide("render", "medium", "Recreating a tween in repeated work",
    "Competing tweens can restart an effect continuously.",
    "Start on target change, cancel the previous owner or use delta-time interpolation.",
    "Compare animation completion and smoothness at 30 and 60 FPS."),
  "ui-text": guide("ui", "medium", "Writing UI text in a fast update",
    "Formatting and layout can repeat even when the displayed value is unchanged.",
    "Update only when the rendered value changes. Keep the final state synchronized.",
    "Check localized strings, rounding boundaries and UI frame time.", "Cadence"),
  "output": guide("cpu", "low", "Logging during repeated work",
    "High-frequency output can distort Studio timing and obscure useful messages.",
    "Aggregate counters or sample development output. Keep actionable errors.",
    "Compare a run with Studio Output open and a run with sampled logs."),
  "legacy-wait": guide("cpu", "low", "Legacy scheduler primitive",
    "Legacy wait, spawn and delay have different scheduling behavior from task APIs.",
    "Review migration to task.wait, task.spawn or task.delay. Check return values and timing assumptions.",
    "Check ordering, cancellation and timer drift."),
  "double-loop": guide("cpu", "medium", "Nested iteration in a fast update",
    "Work can grow as the product of the collection sizes.",
    "Index by key or spatial cell. Avoid splitting logic whose order matters.",
    "Double the entity count and compare callback time and output counts.", "FrameQueue"),
  "particles": guide("render", "medium", "High configured particle rate",
    "Many overlapping transparent particles can increase fill cost on mobile.",
    "Tune rate, lifetime, texture size and distance falloff on a test copy.",
    "Compare the densest camera view on the same device."),
  "dynamic-parts": guide("physics", "medium", "Many explicitly unanchored parts",
    "Large dynamic assemblies may increase simulation work. Welds and sleeping parts affect the result.",
    "Review decorative geometry, collision groups and ownership. Preserve moving mechanisms.",
    "Measure physics time while assemblies are awake and interacting."),
  "shadow-lights": guide("render", "medium", "Multiple shadow-casting lights",
    "Overlapping shadow volumes can be expensive in detailed interiors.",
    "Limit shadow range or disable shadows on minor lights after visual review.",
    "Compare the same interior and camera at high and low graphics quality."),
  "shadow-parts": guide("render", "low", "Large shadow caster set",
    "Small decorative geometry may contribute little to the final shadows.",
    "Check small decorative parts with CastShadow enabled. Preserve important silhouettes.",
    "Review the same scene under different lighting angles."),
};
export const rules: Readonly<Record<string, Guide>> = Object.freeze(catalog);
export function rule(id: string): Guide {
  if (!Object.hasOwn(rules, id)) throw new Error("Unknown rule. Use rocore explain to list rules.");
  return rules[id]!;
}
export function rank(a: Finding, b: Finding) {
  return severity.indexOf(rule(a.rule).severity) - severity.indexOf(rule(b.rule).severity)
    || a.file.localeCompare(b.file) || a.line - b.line || a.rule.localeCompare(b.rule);
}
