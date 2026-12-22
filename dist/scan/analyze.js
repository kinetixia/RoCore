import { callbackFacts } from "./callbacks.js";
import { localFacts, signal } from "./patterns.js";
import { beforeValue, tokenize } from "./lexer.js";
import { label } from "../util/workspace.js";
// Reachable paths on a back edge. A slow wait dominates earlier waits on the
// same path only. Joining branches is a set union, so nesting stays linear.
const NONE = 1, FAST = 2, SLOW = 4, UNKNOWN = 8;
function afterWait(paths, delay) {
    if (!paths)
        return 0;
    if (delay === Infinity)
        return (paths & SLOW) | (paths & ~SLOW ? UNKNOWN : 0);
    if (delay >= .1)
        return SLOW;
    return (paths & (SLOW | UNKNOWN)) | (paths & (FAST | NONE) ? FAST : 0);
}
function compose(paths, effect) {
    return (effect & NONE ? paths : 0) | (effect & FAST ? afterWait(paths, 0) : 0) |
        (effect & SLOW ? afterWait(paths, 1) : 0) | (effect & UNKNOWN ? afterWait(paths, Infinity) : 0);
}
function rangeRuns(v, start) {
    if (v(start + 2) !== "=" || v(start + 4) !== ",")
        return false;
    const from = Number(v(start + 3)), to = Number(v(start + 5));
    if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to))
        return false;
    if (v(start + 6) === "do")
        return from <= to;
    if (v(start + 6) !== ",")
        return false;
    const neg = v(start + 7) === "-", i = start + (neg ? 8 : 7);
    const step = (neg ? -1 : 1) * Number(v(i));
    return v(i + 1) === "do" && Number.isSafeInteger(step) && (step > 0 ? from <= to : step < 0 && from >= to);
}
const tickCalls = new Map(Object.entries({
    ComputeAsync: "path-solve", CreatePath: "path-create", LoadAnimation: "animation-load", ClearAllChildren: "descendants-clear",
    GetTextSize: "text-measure", GetTextBoundsAsync: "text-measure", JSONEncode: "json", JSONDecode: "json",
    RequestAsync: "http", PostAsync: "http", ReadVoxels: "terrain-read", PivotTo: "batch-pivot", BindToRenderStep: "bind-render",
    GetDescendants: "world-walk", GetChildren: "child-list", GetTagged: "child-list", GetPlayers: "child-list",
    Clone: "clone", Connect: "connect", ConnectParallel: "connect", FireServer: "remote", FireClient: "remote",
    FireAllClients: "broadcast", InvokeServer: "invoke", InvokeClient: "invoke", WaitForChild: "wait-child",
    GetAsync: "store", SetAsync: "store", UpdateAsync: "store", IncrementAsync: "store", RemoveAsync: "store",
    PreloadAsync: "preload", Raycast: "scan-physics", Spherecast: "scan-physics", Blockcast: "scan-physics",
    GetPartBoundsInBox: "scan-physics", GetPartBoundsInRadius: "scan-physics", GetPartsInPart: "scan-physics",
}));
const constructors = new Map(Object.entries({
    Instance: "create", RaycastParams: "query-params", OverlapParams: "query-params",
}));
/** Script-level tables that get entries at the end and are never emptied, measured or handed on. */
function growing(v, tokens) {
    const found = new Set();
    if (!tokens.some((t, i) => t.value === "insert" && v(i - 1) === "." || t.value === "#" && v(i + 2) === "+"))
        return found;
    for (let i = 0, depth = 0; i < tokens.length; i++) {
        const t = tokens[i];
        // `local a = if x then 1 else 2` has no end.
        if (t.type === "keyword" && (["function", "do", "repeat"].includes(t.value) || t.value === "if" && !beforeValue.has(v(i - 1))))
            depth++;
        if (t.type === "keyword" && ["end", "until"].includes(t.value))
            depth--;
        if (!depth && t.value === "local" && tokens[i + 1]?.type === "name" && v(i + 2) === "=" && v(i + 3) === "{" && v(i + 4) === "}")
            found.add(v(i + 1));
    }
    const seen = new Set();
    for (let i = 0; i < tokens.length && found.size; i++) {
        const name = v(i);
        if (tokens[i].type !== "name" || !found.has(name) || v(i - 1) === "." || v(i - 1) === ":")
            continue;
        if (v(i - 1) === "local" && !seen.has(name)) {
            seen.add(name);
            continue;
        }
        if (v(i - 1) === "(" && v(i - 2) === "insert" && v(i - 3) === ".")
            continue;
        if (v(i - 1) === "#" && v(i - 2) === "[" && v(i - 3) === name && v(i + 1) === "+")
            continue;
        if (v(i - 1) === "in" || v(i - 1) === "(" && ["pairs", "ipairs"].includes(v(i - 2)) && v(i + 1) === ")")
            continue;
        if (v(i + 1) === "[") {
            if (v(i + 2) === "#" && v(i + 3) === name && v(i + 4) === "+")
                continue;
            let j = i + 2, open = 1;
            for (; j < tokens.length && open; j++)
                open += v(j) === "[" ? 1 : v(j) === "]" ? -1 : 0;
            if (v(j) !== "=")
                continue;
        }
        found.delete(name);
    }
    return found;
}
function scope(kind, line, parent) {
    return { kind, line, parent, calls: [], sites: [] };
}
export function parseScript(file, side, source) {
    const raw = tokenize(source);
    if (raw.length > 200000)
        throw new Error("Too many tokens");
    const callbacks = (source.includes("function") && /\b(?:while|repeat)\b/.test(source)) || source.includes("[") || (source.includes("Connect") && source.includes("=")) || source.includes("BindToRenderStep")
        ? callbackFacts(raw, /^(Heartbeat|RenderStepped|PreRender|PreSimulation|PostSimulation|Stepped|PreAnimation|FixedHeartbeat|GetDescendants)$/) : undefined;
    const tokens = callbacks?.tokens ?? raw;
    const unresolved = (callbacks?.unknown ?? []).map(line => ({ line, reason: "dynamic signal key" }));
    const val = (i) => tokens[i]?.type === "string" ? "<string>" : tokens[i]?.value ?? "";
    const identifier = (i) => tokens[i]?.type === "name";
    const stringAt = (i) => tokens[i]?.type === "string" && /^\w{1,100}$/.test(tokens[i].value) ? tokens[i].value : "";
    const blocks = [];
    let unit = scope("root", 1);
    const scopes = [unit];
    const handlers = [];
    const services = new Map();
    // Files without waits, event aliases or method references do not
    // need the extra binding pass. Test decoded tokens for escaped keys.
    const locals = tokens.some((t, i) => t.type === "name" && (t.value === "wait" || t.value === "Wait" ||
        (val(i - 1) === "." && (t.value === "GetDescendants" || signal.test(t.value))))) ? localFacts(tokens, val) : undefined;
    const unknownWaits = [];
    const bindings = new Map();
    const ambiguous = new Set();
    const triggerAt = new Map();
    const functionNames = new Map();
    const summaries = new Map();
    const potential = new Set();
    const callbackParents = new Map();
    const expressions = new Map();
    let incomplete = false;
    const grows = growing(val, tokens);
    const enter = (type, next, pending = false) => {
        if (blocks.length >= 192 || scopes.length >= 12000)
            throw new Error("Scope limit");
        blocks.push({ type, previous: unit, pending });
        if (next) {
            unit = next;
            scopes.push(next);
        }
    };
    const pathAt = (start) => {
        let name = val(start), i = start + 1;
        if (name === "game" && val(i) === ":" && val(i + 1) === "GetService" && stringAt(i + 3)) {
            name = stringAt(i + 3);
            i += 5;
        }
        const parts = [services.get(name) ?? name];
        while (i < start + 60) {
            if (val(i) === "." && identifier(i + 1)) {
                parts.push(val(i + 1));
                i += 2;
            }
            else if (val(i) === ":" && val(i + 1) === "WaitForChild" && stringAt(i + 3) && val(i + 4) === ")") {
                parts.push(stringAt(i + 3));
                i += 5;
            }
            else
                break;
        }
        return val(i) === ")" ? parts.join(".") : undefined;
    };
    const named = (i) => val(i + 1) === "." || val(i + 1) === ":"
        ? { object: val(i), name: val(i + 2), line: tokens[i].line } : { name: val(i), line: tokens[i].line };
    for (let i = 0; i < tokens.length - 1; i++) {
        const t = tokens[i], v = val(i), prev = val(i - 1), next = val(i + 1);
        // A numeric bound or iterator expression is evaluated once per loop entry.
        const blockAtToken = blocks.at(-1);
        const active = blockAtToken?.type === "for" && blockAtToken.pending ? blockAtToken.previous : unit;
        const add = (id, batch = false) => active.sites.push({ id, line: t.line, batch });
        if (v === "local" && identifier(i + 1) && val(i + 2) === "=") {
            const rhs = val(i + 3);
            if (rhs === "game" && val(i + 5) === "GetService" && stringAt(i + 7))
                services.set(next, stringAt(i + 7));
            locals?.declare(i, blocks.length);
            if (rhs === "require" && val(i + 4) === "(") {
                const path = pathAt(i + 5);
                if (bindings.has(next))
                    ambiguous.add(next);
                if (path)
                    bindings.set(next, path);
            }
        }
        if (v === "function") {
            const fn = scope("function", t.line, callbackParents.get(i));
            const field = callbacks?.names.get(t);
            if (field)
                fn.name = field;
            else if (identifier(i + 1)) {
                const call = named(i + 1);
                fn.name = call.object ? call.object + "." + call.name : call.name;
            }
            else if (prev === "=" && identifier(i - 2)) {
                fn.name = val(i - 3) === "." ? val(i - 4) + "." + val(i - 2) : val(i - 2);
            }
            if (fn.name)
                functionNames.set(i, fn.name);
            fn.trigger = triggerAt.get(i);
            fn.potential = potential.has(i);
            fn.fnIndex = i;
            fn.paths = NONE;
            if (fn.trigger === "Heartbeat" && next === "(" && identifier(i + 2))
                fn.delta = val(i + 2);
            enter(v, fn);
            continue;
        }
        if (v === "for" || v === "while" || v === "repeat") {
            const child = scope(v, t.line, unit);
            child.paths = NONE;
            child.guaranteed = v === "repeat" || (v === "for" && rangeRuns(val, i));
            child.unbounded = v === "while" && next === "true" && val(i + 2) === "do";
            if (v === "for" && unit.kind === "for")
                add("double-loop");
            enter(v, child, v !== "repeat");
            continue;
        }
        if (v === "if") {
            const depth = blocks.length;
            const nested = (prev === "then" || prev === "else") && (expressions.get(depth) ?? 0) > 0;
            if (nested || beforeValue.has(prev)) {
                expressions.set(depth, (expressions.get(depth) ?? 0) + 1);
            }
            else {
                const gate = unit.delta && blockAtToken?.type === "function" ? locals?.gate(i, unit.delta, depth) : undefined;
                enter("if", gate === "branch" ? scope("function", t.line) : undefined);
                blocks.at(-1).gate = gate;
                if (gate === "branch")
                    unit.every = locals.period(i + 3);
                if (gate === "tail")
                    blocks.at(-1).every = locals.period(i + 3);
                blocks.at(-1).incoming = unit.paths;
            }
        }
        if (prev === "else" && expressions.get(blocks.length))
            expressions.set(blocks.length, expressions.get(blocks.length) - 1);
        if ((v === "else" || v === "elseif") && blockAtToken?.type === "if" && !expressions.get(blocks.length)) {
            locals?.exit(blocks.length);
            if (blockAtToken.incoming !== undefined) {
                blockAtToken.joined = (blockAtToken.joined ?? 0) | (unit.paths ?? 0);
                blockAtToken.otherwise = v === "else";
                unit.paths = blockAtToken.incoming;
            }
            if (blockAtToken.gate === "branch")
                unit = blockAtToken.previous;
        }
        if (v === "do") {
            if (blocks.at(-1)?.pending)
                blocks.at(-1).pending = false;
            else
                enter("do");
        }
        else if (v === "end" || v === "until") {
            locals?.exit(blocks.length);
            const block = blocks.pop();
            if (!block || (block.type === "repeat") !== (v === "until"))
                incomplete = true;
            if (v === "until" && next === "false")
                unit.unbounded = true;
            if (block?.type === "if" && block.incoming !== undefined) {
                unit.paths = (unit.paths ?? 0) | (block.joined ?? 0) | (block.otherwise ? 0 : block.incoming);
            }
            if ((block?.type === "while" || block?.type === "repeat") && unit.paths !== undefined) {
                unit.paths |= unit.continued ?? 0;
                const paths = unit.paths;
                unit.yieldState = !paths ? "exit" : paths === NONE ? "none" : paths & NONE ? "some" : paths & UNKNOWN ? "unknown" : "all";
            }
            if (block?.type === "function" && unit.fnIndex !== undefined) {
                const paths = (unit.paths ?? NONE) | (unit.exits ?? 0);
                unit.effect = paths === NONE ? "NO_YIELD" : !paths || paths & UNKNOWN ? "UNKNOWN" : paths & NONE ? "MAY_YIELD" : "MUST_YIELD";
                summaries.set(unit.fnIndex, paths || NONE);
            }
            if ((block?.type === "for" || block?.type === "repeat") && block.previous.paths !== undefined) {
                const effect = (unit.paths ?? NONE) | (unit.exits ?? 0) | (unit.continued ?? 0);
                block.previous.paths = compose(block.previous.paths, effect | (unit.guaranteed ? 0 : NONE));
            }
            if (block)
                unit = block.previous;
            if (block?.gate === "tail") {
                if (scopes.length >= 12000)
                    throw new Error("Scope limit");
                unit = scope("function", t.line);
                unit.every = block.every;
                scopes.push(unit);
            }
        }
        if (v === "break" || v === "return" || (v === "error" && prev !== "." && prev !== ":" && next === "(")) {
            unit.exit = true;
            if (unit.paths !== undefined) {
                unit.exits = (unit.exits ?? 0) | unit.paths;
                if (v === "return") {
                    // A return nested in a loop can leave a helper before its final wait.
                    for (let parent = unit.parent; parent; parent = parent.parent) {
                        if (parent.kind === "function") {
                            parent.exits = (parent.exits ?? 0) | NONE;
                            break;
                        }
                    }
                }
                unit.paths = 0;
            }
        }
        if (v === "continue" && unit.paths !== undefined && ![".", ":", "local"].includes(prev) && !["=", "("].includes(next)) {
            unit.continued = (unit.continued ?? 0) | unit.paths;
            unit.paths = 0;
        }
        if (next === "[" && val(i + 2) === "#" && grows.has(v) && prev !== ".")
            add("growing-table");
        if (v === "Text" && prev === "." && next === "=")
            add("ui-text");
        if (!identifier(i) || next !== "(" || prev === "function" ||
            ([".", ":"].includes(prev) && val(i - 3) === "function"))
            continue;
        const owner = val(i - 2);
        if (unit.paths !== undefined && ![".", ":"].includes(prev) && callbacks) {
            const index = callbacks.localFunction(i);
            if (index !== undefined) {
                const result = summaries.get(index);
                if (result === undefined) {
                    if (unit.kind === "function")
                        unit.exits = (unit.exits ?? 0) | NONE;
                }
                else {
                    const optional = expressions.get(blocks.length) || ["and", "or", "elseif"].includes(prev);
                    unit.paths = compose(unit.paths, result | (optional ? NONE : 0));
                    if (result & UNKNOWN && ["while", "repeat"].includes(unit.kind) && unknownWaits.length < 8)
                        unknownWaits.push(t.line);
                }
            }
        }
        if (v === "wait" && (owner === "task" && prev === "." || ![".", ":"].includes(prev)) || v === "Wait" && prev === ":") {
            const n = val(i + 2) === ")" ? 0 : val(i + 3) === ")" ? locals?.period(i + 2) : undefined;
            const delay = v === "Wait" && !signal.test(owner) && !locals?.lookup(owner)?.event ? Infinity : n ?? Infinity;
            if (delay === Infinity && ["while", "repeat"].includes(unit.kind) && unknownWaits.length < 8)
                unknownWaits.push(t.line);
            let loop = unit;
            while (loop?.kind === "for")
                loop = loop.parent;
            if (loop?.kind === "while" || loop?.kind === "repeat") {
                if (delay === Infinity || loop !== unit || blockAtToken?.type === "if" || expressions.get(blocks.length))
                    loop.unsure = true;
                if (delay !== Infinity && loop === unit)
                    loop.every = (loop.every ?? 0) + delay;
            }
            if (unit.paths !== undefined) {
                const paths = unit.paths;
                unit.paths = afterWait(paths, delay);
                const beforeCall = val(i - (prev === "." || prev === ":" ? 3 : 1));
                if (expressions.get(blocks.length) || ["and", "or"].includes(beforeCall) ||
                    (beforeCall === "else" && blockAtToken?.type !== "if"))
                    unit.paths |= paths;
            }
        }
        if (prev === ":") {
            if (v === "Connect" || v === "ConnectParallel" || v === "BindToRenderStep") {
                let start = i + 2;
                if (v === "BindToRenderStep") {
                    let count = 0, depth = 0;
                    while (start < i + 50 && count < 2) {
                        const k = val(start++);
                        if (k === "(")
                            depth++;
                        if (k === ")")
                            depth--;
                        if (k === "," && depth === 0)
                            count++;
                    }
                }
                let trigger = v === "BindToRenderStep" ? v : locals?.lookup(owner)?.event ?? (signal.test(owner) ? owner : "");
                const receiver = v === "BindToRenderStep" ? owner : val(i - 3) === "." ? val(i - 4) : "";
                const custom = callbacks?.tableNames.has(receiver) || (services.has(receiver) && services.get(receiver) !== "RunService");
                const service = services.get(receiver) === "RunService" && !callbacks?.invalid.has(receiver) ||
                    receiver === ")" && val(i - 7) === "GetService" && stringAt(i - 5) === "RunService" ||
                    receiver === "RunService" && val(i - 5) === "." && val(i - 6) === "game";
                if (trigger && custom) {
                    unresolved.push({ line: t.line, reason: "custom signal named " + trigger + " has no known frame rate" });
                    trigger = "";
                }
                if (trigger && !service)
                    potential.add(start);
                if (trigger && val(start) === "function")
                    triggerAt.set(start, trigger);
                else if (trigger && identifier(start)) {
                    const call = named(start);
                    const def = call.object ? callbacks?.resolve(start, call.name) : undefined;
                    const name = def != null ? functionNames.get(def) : undefined;
                    if (val(start + (call.object ? 3 : 1)) !== ")" || def === null || (def !== undefined && !name)) {
                        unresolved.push({ line: t.line, reason: trigger + " callback is dynamic, mutated or shadowed" });
                    }
                    else if (name)
                        handlers.push({ name, line: call.line, trigger, potential: potential.has(start) });
                    else
                        handlers.push({ ...call, trigger, potential: potential.has(start) });
                }
            }
            const service = services.get(owner) ?? owner;
            const id = v === "GetAsync" && (service === "HttpService" || (owner === ")" && stringAt(i - 3) === "HttpService")) ? "http" : tickCalls.get(v);
            if (id)
                add(id, id === "scan-physics" || id === "batch-pivot");
            if (/^GetPart(?:sInPart|BoundsInBox|BoundsInRadius)$/.test(v))
                add("zone-check");
            if (["FindFirstChild", "FindFirstChildWhichIsA"].includes(v) && val(i + 3) === "," && val(i + 4) === "true")
                add("find-deep");
            if (v === "PreloadAsync" && val(i + 3) === ":" && val(i + 4) === "GetDescendants")
                add("preload-all");
            if (v === "Create" && /tween/i.test(services.get(owner) ?? owner))
                add("tween");
        }
        if (prev === ".") {
            if (v === "new" && constructors.has(owner))
                add(constructors.get(owner));
            if (owner === "task" && ["spawn", "delay", "defer"].includes(v)) {
                add("tasks");
                const start = v === "delay" ? (val(i + 3) === "," ? i + 4 : -1) : i + 2;
                if (val(start) === "function")
                    callbackParents.set(start, active);
                else if (identifier(start) && [",", ")", "."].includes(val(start + 1)))
                    active.calls.push(named(start));
            }
            if (owner === "table" && v === "clone")
                add("table-copy");
            if (owner === "table" && v === "insert" && grows.has(val(i + 2)))
                add("growing-table");
            if (owner === "table" && v === "sort")
                add("sort");
        }
        if (![".", ":"].includes(prev)) {
            const local = locals?.lookup(v);
            if (local?.method && val(i + 2) === local.receiver && val(i + 3) === ")")
                add(tickCalls.get(local.method));
            if (["print", "warn"].includes(v))
                add("output");
            if (["wait", "spawn", "delay"].includes(v))
                add("legacy-wait");
        }
        if ([".", ":"].includes(prev)) {
            if (identifier(i - 2))
                active.calls.push({ name: v, object: owner, line: t.line });
        }
        else
            active.calls.push({ name: v, line: t.line });
    }
    for (const name of ambiguous)
        bindings.delete(name);
    return { file, side, scopes, handlers, bindings, unknownWaits, unresolved, tokens: raw.length, incomplete: incomplete || !!blocks.length };
}
export function auditScripts(scripts, instances, notes = [], timers = []) {
    const result = [];
    const functions = new Map();
    const location = new Map();
    for (const [name, s] of instances)
        if (s)
            location.set(s, name);
    const edges = new Map();
    const hits = new Map();
    function emit(s, id, line, context, via, visit) {
        const key = JSON.stringify([s.file, line, id]);
        const existing = hits.get(key);
        if (existing) {
            if (visit && via && visit.entry !== existing.entry && (existing.callers?.length ?? 0) < 7 &&
                !existing.callers?.some(c => c.entry === visit.entry)) {
                (existing.callers ??= []).push({ via, trigger: visit.trigger, side: visit.originSide, entry: visit.entry });
            }
            return;
        }
        if (hits.size >= 30000)
            throw new Error("Too many findings. Narrow the project with .rocoreignore.");
        result.push({ file: s.file, side: s.side, rule: id, line, context, via, ...(visit ? { entry: visit.entry, originSide: visit.originSide, fn: visit.u.name ?? "anonymous", ...(visit.potential ? { potential: true } : {}) } : {}) });
        hits.set(key, result.at(-1));
    }
    for (const s of scripts) {
        for (const gap of s.unresolved)
            if (notes.length < 16)
                notes.push(label(s.file) + ":" + gap.line + " · UNKNOWN " + gap.reason + ". Inspect the runtime connection.");
        const names = new Map();
        functions.set(s, names);
        for (const u of s.scopes) {
            if (u.name) {
                names.set(u.name, names.has(u.name) ? null : u);
                if (u.name.includes(".")) {
                    const key = "." + u.name.split(".")[1];
                    names.set(key, names.has(key) ? null : u);
                }
            }
            if (u.parent) {
                if (!edges.has(u.parent))
                    edges.set(u.parent, []);
                edges.get(u.parent).push(u);
            }
            if (u.unbounded && u.yieldState === "none" && u.exit && notes.length < 16) {
                notes.push(label(s.file) + ":" + u.line + " · UNKNOWN conditional exit. Check whether a path can repeat without yielding.");
            }
            if (u.unbounded && (u.yieldState === "some" || (u.yieldState === "none" && !u.exit))) {
                emit(s, "busy-loop", u.line, u.yieldState === "some" ? "conditional wait leaves a path without a yield" : "loop without a visible exit or wait");
            }
            for (const site of u.sites) {
                if (site.id === "legacy-wait")
                    emit(s, site.id, site.line, "scheduler call");
                if (site.id === "preload-all")
                    emit(s, "preload", site.line, "descendant preload");
            }
        }
    }
    function resolve(s, c) {
        const target = c.object && s.bindings.get(c.object);
        if (target) {
            const parts = target.split(".");
            const base = parts[0] === "script" ? (location.get(s) ?? "").split(".") : [];
            if (parts[0] === "script" || parts[0] === "game")
                parts.shift();
            for (const p of parts) {
                if (p === "Parent")
                    base.pop();
                else
                    base.push(p);
            }
            const module = instances.get(base.join("."));
            const u = module && functions.get(module)?.get("." + c.name);
            if (module && u)
                return { s: module, u };
            return;
        }
        const u = functions.get(s)?.get(c.object ? c.object + "." + c.name : c.name);
        if (u)
            return { s, u };
    }
    // What a slow loop does each round. The rules skip it, but it can still cause a regular spike.
    for (const s of scripts)
        for (const u of s.scopes) {
            if (!(u.every >= .1 && u.every <= 600) || timers.length >= 500)
                continue;
            const work = [], seen = new Set([u]);
            const todo = [{ s, u }];
            for (const step of todo) {
                for (const site of step.u.sites)
                    if (work.length < 12 && site.id !== "legacy-wait")
                        work.push({ rule: site.id === "preload-all" ? "preload" : site.id, file: step.s.file, line: site.line });
                const next = [...(edges.get(step.u) ?? []).map(child => ({ s: step.s, u: child })), ...step.u.calls.map(c => resolve(step.s, c))];
                for (const n of next)
                    if (n && !seen.has(n.u) && seen.size < 200) {
                        seen.add(n.u);
                        todo.push(n);
                    }
            }
            timers.push({ file: s.file, line: u.line, side: s.side, every: Number(u.every.toFixed(3)), sure: !u.unsure, work });
        }
    const queue = [];
    let entry = 0;
    const reached = new Map();
    const schedule = (v) => {
        const flag = v.batch ? 2 : 1;
        const callers = reached.get(v.u) ?? new Map();
        if ((callers.get(v.entry) ?? 0) >= flag)
            return;
        if (!callers.has(v.entry) && callers.size >= 8) {
            // A ninth batch may still expose physics work hidden on ordinary calls.
            if (!v.batch || [...callers.values()].includes(2))
                return;
        }
        callers.set(v.entry, flag);
        reached.set(v.u, callers);
        queue.push(v);
    };
    for (const s of scripts) {
        for (const u of s.scopes) {
            const loop = u.kind === "while" || u.kind === "repeat";
            const fast = loop && ((u.paths ?? 0) & FAST || u.yieldState === "some" || (u.unbounded && u.yieldState === "none"));
            if (u.trigger || fast)
                schedule({ entry: ++entry, originSide: s.side, s, u, origin: s.file, line: u.line, potential: u.potential, trigger: u.trigger ?? (u.yieldState === "some" ? "potentially fast loop (conditional wait)" : "fast loop"), batch: false });
        }
        for (const h of s.handlers) {
            const target = resolve(s, h);
            if (!target && notes.length < 16)
                notes.push(label(s.file) + ":" + h.line + " · UNKNOWN " + h.trigger + " callback. Check the target at runtime.");
            if (target)
                schedule({ entry: ++entry, originSide: s.side, ...target, origin: s.file, line: h.line, potential: h.potential, trigger: h.trigger, batch: false });
        }
    }
    for (const v of queue) {
        const { s, u } = v;
        const via = label(v.origin) + ":" + v.line;
        for (const site of u.sites) {
            if (site.id === "preload-all" || site.id === "legacy-wait" || (site.batch && !v.batch) || (site.id === "zone-check" && v.batch))
                continue;
            emit(s, site.id, site.line, v.trigger + (v.batch ? " in iteration" : ""), via, v);
        }
        for (const child of edges.get(u) ?? [])
            schedule({ ...v, u: child, batch: v.batch || child.kind === "for" });
        for (const c of u.calls) {
            const target = resolve(s, c);
            if (target)
                schedule({ ...v, ...target });
        }
    }
    return result;
}
