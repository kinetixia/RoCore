import { decide, describe } from "./decision.js";
import { readProject, type Source } from "./studio/project.js";
import { rule, rules } from "./rules.js";
import { saveBaseline, compare, type Delta } from "./baseline.js";
import { severity, domains, type Result } from "./types.js";
import { type ProfileArgs, profile, profileText } from "./profile.js";
import { saveReport } from "./util/workspace.js";
import { render } from "./report.js";
import { atText, enabled, measure, number, play } from "./rehearse.js";
import { story } from "./sim/index.js";

export interface Options extends ProfileArgs {
  embedded?: boolean; mode?: string; domain?: string; offset?: number; limit?: number; report?: boolean;
  source?: Source; save?: string; baseline?: string; severity?: string;
  /** Also count what the code does in a simulated run. */
  rehearse?: boolean;
}
export function explain(id?: string): Result {
  if (!id) return { text: Object.entries(rules).map(([k,g]) => `${k} · ${g.domain} · ${g.title}`).join("\n"), data: rules };
  const g = rule(id);
  return { text: [g.title + " · " + g.severity + " · " + g.domain, g.why, g.change, g.verify, ...(g.kit ? ["Kit · " + g.kit] : [])].join("\n"), data: g };
}

export async function timing(root: string, opts: Options): Promise<Result> {
  const result = await profile(root, opts);
  const report = opts.report ? await saveReport(root, render(undefined, undefined, result)) : undefined;
  return { text: profileText(result) + (report ? "\nSaved " + report : ""), data: { ...result, report } };
}

export async function review(root: string, opts: Options = {}, signal?: AbortSignal): Promise<Result> {
  const mode = opts.mode ?? process.env.ROCORE_MODEL ?? "opus";
  const { offset = 0, limit = mode === "sonnet" ? 4 : 9, domain } = opts;
  const cutoff = severity.findIndex(p => p === (opts.severity ?? "high"));
  if (cutoff < 0 || !["opus", "sonnet"].includes(mode) || (domain !== undefined && !domains.some(d=>d===domain))
    || !Number.isInteger(offset) || offset < 0 || !Number.isInteger(limit) || limit < 1 || limit > 50) throw new Error("Invalid priority, domain, mode or page.");
  if (opts.save !== undefined && opts.baseline !== undefined) throw new Error("Use one baseline action at a time.");
  const hasCapture = opts.file !== undefined || opts.capture !== undefined;
  if (!hasCapture && (opts.compare !== undefined || opts.after !== undefined || opts.target !== undefined || opts.maxRegression !== undefined)) throw new Error("A timing file or capture is required.");
  const measured = hasCapture ? await profile(root, opts) : undefined;
  const { review: scanResult } = await readProject(root, { embedded: opts.embedded, source: opts.source }, signal);
  const { scripts, scenes, findings, warnings, partial } = scanResult;
  const counts = Object.fromEntries(severity.map(k => [k, findings.filter(f => rule(f.rule).severity === k).length]));
  let delta: Delta | undefined;
  signal?.throwIfAborted();
  if (opts.baseline !== undefined) delta = await compare(root, opts.baseline, scanResult);
  const blocks = (id: string) => severity.indexOf(rule(id).severity) <= cutoff;
  const blocking = delta ? delta.rows.reduce((n, d) => n + (d.count > 0 && blocks(d.rule) ? d.count : 0),0) : findings.filter(f => blocks(f.rule)).length;
  const over = measured && !(measured.b ?? measured.a).within;
  const hold = !!(partial || blocking || over || measured?.regression?.exceeded || measured?.warning);
  const { studio } = scanResult;
  const lines = [
    `RoCore · ${scripts} scripts / ${scenes.length} scenes · ${counts.high} high, ${counts.medium} medium, ${counts.low} low`,
    ...(studio ? [`Read from Studio · ${studio.name} · ${studio.reason}. Script text stays in memory. Paths under studio/ name instances.`] : []),
    `Gate ${hold ? "HOLD" : "CLEAR"} · ${blocking} ${delta ? "new " : ""}findings at ${severity[cutoff]} or above${partial?" · INCOMPLETE":""}${over ? " · p95 above target" : ""}${measured?.warning ? " · incompatible captures" : ""}${measured?.regression?.exceeded ? " · p95 regression" : ""}`,
    ...(scanResult.frequencyNotes ?? []).slice(0, 3),
    ...warnings.slice(0, 3).map(s=>"- " + s),
  ];
  if (delta) {
    lines.push(`Vs ${delta.name} · ${delta.added} new, ${delta.carried} retained, ${delta.absent ?? "unknown"} no longer flagged.`);
    for (const d of delta.rows.filter(d=>d.count>0).slice(0,3)) lines.push(`+${d.count} ${d.rule} · ${d.file}`);
  }
  if (opts.save !== undefined) {
    await saveBaseline(root, opts.save, scanResult);
    lines.push("Saved baseline " + opts.save);
  }
  const visible = domain ? findings.filter(f => rule(f.rule).domain === domain) : findings;
  const decision = decide(scanResult, measured, delta, visible);
  const capture=measured?.b ?? measured?.a;
  if (capture?.spans?.length && !decision.span) lines.push(capture.revision!==scanResult.revision ?
    "Profiler revision missing or stale. Spans excluded from priority." :
    "No measured priority for this decision. Check conditions, side, file, function, line and caller.");
  if (!offset) lines.push(describe(decision,mode === "sonnet"));
  const selected = visible.slice(offset, offset+limit);
  // Reading shows where work can repeat. Running shows how much of it there is.
  const run = opts.rehearse && enabled() && scripts ? await play(root,{seconds:15,...(studio ? {source:"studio"} : {})},signal).catch(()=>null) : null;
  signal?.throwIfAborted();
  const work = run ? measure(run) : undefined;
  const counted = new Map<string,string>();
  if (run && work) for (const [where,c] of work.calls) {
    const i = where.lastIndexOf(":"), file = run.world.files.get(where.slice(0,i));
    if (file) counted.set(file+where.slice(i),`${c.what} ran ${number(c.perSecond)} times per second${c.items>c.perSecond*2 ? ` over ${number(c.items)} instances` : ""} in the simulated run`);
  }
  if (work && !offset) {
    const loads = work.loads.filter(l=>l.severity!=="low");
    lines.push(`Simulated run · client ${number(work.client)} and server ${number(work.server)} units of work per frame${loads.length ? "" : " · nothing stands out"}. rocore_rehearse has the details.`);
    for (const l of loads.slice(0,mode === "sonnet" ? 2 : 4)) lines.push(`- ${l.severity} · ${l.side} · ${atText(l.at)} · ${l.title}`);
  }
  const explained = new Set<string>();
  for (const f of selected) {
    const g = rule(f.rule);
    lines.push(`- ${g.severity} ${f.rule} · ${f.file}:${f.line} · ${f.context}${f.potential ? " (potential, rate unknown)" : ""}${f.via ? " via " + f.via : ""}`);
    const seen = counted.get(f.file+":"+f.line);
    if (seen) lines.push("  " + seen);
    if (f.callers?.length) lines.push("  Also via " + f.callers.slice(0,3).map(c=>c.trigger + " · " + c.via).join(", "));
    if (mode === "opus" && !explained.has(f.rule) && (!decision.signals?.includes(f.rule) || offset > 0)) lines.push("  " + g.change);
    explained.add(f.rule);
  }
  if (offset+limit < visible.length) lines.push("Next offset " + (offset+limit) + " of " + visible.length);
  if (scenes.length) lines.push(`Places and models · ${scenes.reduce((n,s)=>n+s.parts,0)} parts. ${opts.embedded ? scanResult.embeddedRead + " embedded scripts examined, line numbers within each script." : "Use --embedded to inspect script sources."}`);
  lines.push(`Static hints require verification. Use explain for fixes. ${work ? "Game code ran only in the simulator." : "No game code executed."}`);
  if (measured) lines.push(profileText(measured));
  signal?.throwIfAborted();
  const report = opts.report ? await saveReport(root, render(scanResult, delta, measured, undefined, decision, run && work ? {work,story:story(run.raw)} : undefined)) : undefined;
  if (report) lines.push("Saved " + report);
  const gate = { decision: hold ? "HOLD" : "CLEAR", threshold: severity[cutoff], blocking, timingOver: over ?? null, regressionOver: measured?.regression?.exceeded ?? null };
  return { text: lines.join("\n"), data: { ...scanResult, decision, counts, gate, delta, profile: measured, rehearsal: work ? {client:work.client,server:work.server,loads:work.loads} : undefined, report, saved: opts.save }, hold };
}
