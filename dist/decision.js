import { rule } from "./rules.js";
import { matchTimers, rhythmText, timerText } from "./rhythm.js";
// A kit is a candidate with preconditions. Never drop authoritative updates
// because a callback also contains cosmetic work.
function advice(group, main, hitch) {
    const has = (key) => group.signals.has(key);
    const side = main.originSide ?? main.side;
    if (has("store"))
        return {
            reason: "A possible storage call on a fast path may overlap requests. Confirm the receiving service first.",
            next: "Separate state changes from persistence. Serialize writes per key and preserve shutdown and retry semantics.",
            verify: "Measure requests per key, retry failures and check the final saved value after rejoin.",
        };
    if (has("invoke") || has("remote") || has("broadcast"))
        return {
            reason: has("world-walk") ? "Enumeration and network traffic share the callback. A faster search alone can leave the same traffic." :
                "Repeated network calls can carry state or one-time events with different delivery requirements.",
            next: has("invoke") ? "Move synchronous requests off the update path. Bound in-flight requests and handle late replies." :
                "Separate disposable snapshots from ordered events. Send changed snapshots only and retain every purchase and gameplay event.",
            verify: "Compare message counts, payload bytes and final state on two clients under latency. Check event order.",
        };
    if (has("path-solve") && (has("path-create") || has("tasks")))
        return {
            reason: "Repeated routing and allocation or dispatch share an entry point.",
            next: "Allow one active solve per agent. Replan on obstruction or a material goal change and discard stale results.",
            verify: "Count in-flight paths and compare maximum arrival delay after target switches.",
        };
    if (has("connect") || has("bind-render"))
        return {
            reason: "Repeated registrations can survive an update and multiply future work.",
            next: "Bind once per owner, disconnect at teardown and check for duplicate owners before optimizing the callback body.",
            verify: "Reopen twice, respawn and count active listeners and callbacks per frame.", kit: "Scope",
        };
    if (has("world-walk") && (has("sort") || has("scan-physics") || has("find-deep")))
        return {
            reason: "Traversal feeds a callback that also searches, sorts or queries physics. Check candidate count first.",
            next: "If membership is taggable, maintain a live candidate index. Preserve filtering, ordering and tie-breaking before reducing downstream work.",
            verify: "Compare candidate counts and selected targets during joins, stream-out and removal. Then time the callback.", kit: "TagIndex",
        };
    if (has("descendants-clear") && (has("clone") || has("create") || has("ui-text")))
        return {
            reason: "A subtree is cleared alongside creation or UI updates. Rebuilding can lose focus and selection.",
            next: "Diff stable item IDs, reuse surviving views and refresh only changed fields. Remove stale listeners.",
            verify: "Compare creation counts, focus, selection and scroll position across rapid changes.",
        };
    if (side === "client" && has("ui-text") && (has("text-measure") || has("tween")))
        return {
            reason: "Text updates share a client callback with layout or animation work.",
            next: "Invalidate on content, size, locale or font changes. Coalesce only replaceable presentation values by widget key.",
            verify: "Test rapid price changes, long locales and final values after a burst.", kit: "LatestQueue",
        };
    if (side === "client" && has("tasks") && hitch && !has("scan-physics") && !has("batch-pivot"))
        return {
            reason: "The capture contains hitches and this callback schedules more work. Their relationship needs a timeline.",
            next: "Trace the burst first. If it consists of short independent cosmetic jobs, try a bounded FrameQueue with FrameBudget.",
            verify: "Compare p95, hitches, oldest job age and overflow on the same route. Keep input and simulation off this queue.", kit: "FrameBudget",
        };
    if (has("scan-physics") && side !== "client")
        return {
            reason: "Server spatial checks can determine hits. Lowering their rate can change outcomes.",
            next: "Measure candidate count per query. Narrow equivalent filters before considering any timing change.",
            verify: "Compare hit sets and server frame times with moving targets and crowded areas.",
        };
    if (has("batch-pivot") && side !== "client")
        return {
            reason: "Batched motion may drive authoritative collisions or replication.",
            next: "Separate cosmetic motion from simulation. Measure ownership and replication before changing the update rate.",
            verify: "Compare contact, hit registration and positions from both clients.",
        };
    const g = rule(main.rule);
    return { reason: g.why, next: g.change, verify: g.verify, kit: g.kit };
}
export function decide(scan, profile, delta, candidates = scan.findings) {
    if (scan.partial)
        return { action: "repair-scan", reason: "The scan has coverage gaps.", next: "Resolve input or scope warnings before choosing an edit.", verify: "Repeat the scan and check included files." };
    if (profile?.warning)
        return { action: "repeat-capture", reason: profile.warning, next: "Repeat both captures with matching settings.", verify: "Match the device, route, side and viewport." };
    const sample = profile?.b ?? profile?.a;
    const regressed = !!profile?.regression?.exceeded;
    const hitches = !!sample?.hitches;
    const pressure = !!sample && (!sample.within || hitches || regressed);
    const beat = sample?.rhythm;
    // A regular spike names its own cause: something in the game runs at that interval.
    if (beat && sample) {
        const fits = matchTimers(beat, scan.timers ?? [], sample.side), top = fits[0];
        const own = fits.filter(t => t.side === sample.side || t.side === "module").length;
        if (top)
            return { action: "inspect", at: top.file + ":" + top.line, signals: [...new Set(top.work.map(w => w.rule))],
                reason: `${rhythmText(beat)} ${fits.length === 1 ? "One loop in the code" : `${fits.length} loops in the code`} can run at that interval${own ? "" : `, on the other side. In Studio both sides share one computer`}. The match is by time only.`,
                next: top.work.length ? `Split the work of this loop over several frames or do less per round. It reaches ${top.work.slice(0, 3).map(w => `${w.rule} at ${w.file}:${w.line}`).join(", ")}.`
                    : "Put debug.profilebegin and debug.profileend around the body of this loop and check that the slow frames carry its label.",
                verify: `Change the wait of this loop in a test copy. If the spikes follow the new interval, it is the cause.`,
                alternatives: fits.slice(1, 3).map(t => ({ at: t.file + ":" + t.line, reason: timerText(t) })) };
    }
    // When the graphics card takes the whole frame, faster scripts can't help.
    const gpuBound = !!sample && pressure && sample?.side === "client" && sample.gpuMs !== undefined && sample.gpuMs > sample.budget && sample.gpuMs >= .85 * sample.p50;
    if (gpuBound)
        candidates = candidates.filter(f => rule(f.rule).domain === "render" || ["busy-loop", "store"].includes(f.rule));
    // One pair of recordings that can't be told apart is no reason to change code.
    if (regressed && profile?.certainty?.verdict === "unclear" && sample?.within && !hitches)
        return {
            action: "repeat-capture", reason: `The p95 change is within the noise of these recordings (${profile.certainty.low}% to ${profile.certainty.high}%).`,
            next: "Record both versions again for longer, or compare 6 pairs with lab.", verify: "Accept a change only when it repeats on the same route and device."
        };
    const added = new Set(delta?.rows.filter(r => r.count > 0).map(r => JSON.stringify([r.file, r.rule])));
    const groups = new Map();
    let standalone = 0;
    function addSite(f) {
        const key = f.entry ?? --standalone;
        const g = groups.get(key) ?? { sites: [], signals: new Set(), changed: false };
        g.sites.push(f);
        g.signals.add(f.rule);
        if (added.has(JSON.stringify([f.file, f.rule])))
            g.changed = true;
        groups.set(key, g);
    }
    for (const f of candidates) {
        addSite(f);
        for (const c of f.callers ?? [])
            addSite({ ...f, via: c.via, entry: c.entry, context: c.trigger, originSide: c.side });
    }
    // Only rank exact site matches from this revision. One callback can
    // contain inclusive child spans, so never add their durations together.
    const current = sample?.revision && sample.revision === scan.revision && profile?.comparability !== "unknown" && !!sample.conditions;
    const spans = new Map((current ? sample?.spans ?? [] : []).map(s => [s.source, s]));
    const ranked = [...groups.values()].map(g => {
        // A hard scheduler or persistence risk remains visible even when the
        // sampled side was fast. Scores express review order, never saved ms.
        const hard = g.signals.has("busy-loop") || g.signals.has("store");
        let main = g.sites.find(f => f.rule === "busy-loop" || f.rule === "store") ?? g.sites[0];
        let span;
        if (spans.size)
            for (const site of g.sites) {
                if (!site.via || !site.fn || (site.originSide ?? site.side) !== sample?.side)
                    continue;
                const match = spans.get(`${site.file}:${site.line} ${site.fn} from ${site.via}`);
                if (match && (!span || match.totalMs > span.totalMs)) {
                    const { source, calls, meanMs, hz, totalMs } = match;
                    span = { source, calls, meanMs, hz, totalMs };
                    if (!hard)
                        main = site;
                }
            }
        const side = main.originSide ?? main.side;
        const aligned = side === sample?.side;
        const opposite = !!sample && !aligned && (side === "client" || side === "server");
        const weight = { high: 40, medium: 22, low: 5 }[rule(main.rule).severity];
        const cost = span ? span.meanMs * span.hz : 0;
        const score = (cost > 0 ? 35 + 60 * cost / (cost + 10) : 0) + weight + (hard ? 160 : 0) + (g.changed ? 55 : 0) +
            (pressure && aligned ? 70 : 0) + Math.min(g.signals.size - 1, 4) * 6 +
            (g.sites.some(f => f.context.includes("in iteration")) ? 9 : 0);
        return { g, main, score, span, hard, aligned, opposite, at: main.file + ":" + main.line };
    }).sort((a, b) => b.score - a.score || a.main.file.localeCompare(b.main.file) || a.main.line - b.main.line);
    const best = ranked.find(r => r.hard || !pressure || r.aligned);
    const timing = sample ? `${gpuBound && sample ? `The GPU needs ${sample.gpuMs} ms per frame and sets the pace. ` : ""}${beat ? `${rhythmText(beat)} No loop with that interval was found. ` : ""}${sample.side} p95 ${sample.p95} ms against ${sample.budget} ms, ${sample.hitches} hitches. ` : "";
    if (pressure && !best)
        return {
            action: "profile", reason: timing + (gpuBound ? "Script changes won't raise the frame rate here." : "No matching callback was traced on that side in this view."),
            next: gpuBound ? "Compare the same view with shadows, transparency and particles reduced one at a time. Check draw calls and overdraw." : `Capture a ${sample.side} MicroProfiler timeline around the slow interval before changing code.`,
            verify: gpuBound ? "Measure the same camera position again and compare gpuMs." : "Align profiler spans with the spike. Check render, physics and script costs separately.",
        };
    if (!best && scan.frequencyNotes?.length)
        return {
            action: "profile", at: scan.frequencyNotes[0].split(" · ")[0], reason: scan.frequencyNotes[0].includes("UNKNOWN") ? scan.frequencyNotes[0] : "A loop has a dynamic wait and its rate is unknown.",
            next: "Count iterations and record actual intervals at runtime.", verify: "Repeat with representative load and report calls per second.",
        };
    if (!best || (sample && !pressure && !best.hard && !best.g.changed) || (delta && !best.g.changed && !pressure && !best.hard))
        return {
            action: "observe", reason: timing + (delta && !delta.added ? "No new static sites were counted." : !best ? "No matching static sites." : "This sample is within the timing target."),
            next: "Keep the current behavior and collect a representative comparison before another edit.",
            verify: "Check the same route, interactions and worst intervals on the target device.",
        };
    const { main, g, at, span } = best;
    const a = advice(g, main, hitches && best.aligned);
    const basis = best.opposite || (sample && !best.aligned) ? "Independent static risk. " : timing;
    const alternatives = ranked.filter(r => r !== best).slice(0, 2).map(r => ({
        at: r.at, reason: r.opposite ? "Different side from capture" : best.hard && !r.hard ? "Check scheduler or storage risk first" :
            best.g.changed && !r.g.changed ? "No increase against baseline" : "Lower review priority or a tie",
    }));
    const measurement = span ? `Matched ${span.source} · ${span.calls} calls · ${span.meanMs} ms/call · ${span.hz}/s. Inclusive spans can overlap. ` : "";
    return { action: "inspect", at, span, caller: main.via, signals: [...g.signals], alternatives, ...a,
        reason: basis + measurement + (main.potential && !span ? "Signal frequency unverified. " : "") + (g.changed ? "The file and rule count increased. " : "") + a.reason };
}
export function describe(d, compact = false) {
    const head = `Next · ${d.action}${d.at ? " · " + d.at : ""}${d.kit ? " · " + d.kit : ""}`;
    return [head, d.next, d.reason, ...(compact ? [] : ["Check · " + d.verify])].join("\n");
}
