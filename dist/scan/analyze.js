import { localFacts, properties, signal } from "./patterns.js";
import { tokenize } from "./lexer.js";
import { label } from "../util/workspace.js";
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
function scope(kind, line, parent) {
    return { kind, line, parent, calls: [], sites: [] };
}
export function parseScript(file, side, source) {
    const raw = tokenize(source);
    const tokens = source.includes("[") ? properties(raw) : raw;
    if (raw.length > 200000)
        throw new Error("Too many tokens");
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
    const callbackParents = new Map();
    const expressions = new Map();
    let incomplete = false;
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
            if (identifier(i + 1)) {
                const call = named(i + 1);
                fn.name = call.object ? call.object + "." + call.name : call.name;
            }
            else if (prev === "=" && identifier(i - 2)) {
                fn.name = val(i - 3) === "." ? val(i - 4) + "." + val(i - 2) : val(i - 2);
            }
            fn.trigger = triggerAt.get(i);
            if (fn.trigger === "Heartbeat" && next === "(" && identifier(i + 2))
                fn.delta = val(i + 2);
            enter(v, fn);
            continue;
        }
        if (v === "for" || v === "while" || v === "repeat") {
            const child = scope(v, t.line, unit);
            child.unbounded = v === "while" && next === "true" && val(i + 2) === "do";
            if (v === "for" && unit.kind === "for")
                add("double-loop");
            enter(v, child, v !== "repeat");
            continue;
        }
        if (v === "if") {
            const depth = blocks.length;
            const nested = (prev === "then" || prev === "else") && (expressions.get(depth) ?? 0) > 0;
            if (nested || ["=", "return", "(", ",", "{", "and", "or", "+=", "-=", "..="].includes(prev)) {
                expressions.set(depth, (expressions.get(depth) ?? 0) + 1);
            }
            else {
                const gate = unit.delta && blockAtToken?.type === "function" ? locals?.gate(i, unit.delta, depth) : undefined;
                enter("if", gate === "branch" ? scope("function", t.line) : undefined);
                blocks.at(-1).gate = gate;
            }
        }
        if (prev === "else" && expressions.get(blocks.length))
            expressions.set(blocks.length, expressions.get(blocks.length) - 1);
        if ((v === "else" || v === "elseif") && blockAtToken?.type === "if" && !expressions.get(blocks.length)) {
            locals?.exit(blocks.length);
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
            if (block)
                unit = block.previous;
            if (block?.gate === "tail") {
                if (scopes.length >= 12000)
                    throw new Error("Scope limit");
                unit = scope("function", t.line);
                scopes.push(unit);
            }
        }
        if (v === "break" || v === "return" || (v === "error" && next === "("))
            unit.exit = true;
        if (v === "Text" && prev === "." && next === "=")
            add("ui-text");
        if (!identifier(i) || next !== "(" || prev === "function" ||
            ([".", ":"].includes(prev) && val(i - 3) === "function"))
            continue;
        const owner = val(i - 2);
        if (v === "wait" && (prev !== "." || owner === "task") || v === "Wait" && prev === ":") {
            const n = val(i + 2) === ")" ? 0 : val(i + 3) === ")" ? locals?.period(i + 2) : undefined;
            const delay = v === "Wait" && !signal.test(owner) && !locals?.lookup(owner)?.event ? Infinity : n ?? Infinity;
            if (delay === Infinity && ["while", "repeat"].includes(unit.kind) && unknownWaits.length < 8)
                unknownWaits.push(t.line);
            unit.wait = Math.max(unit.wait ?? 0, delay);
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
                const trigger = v === "BindToRenderStep" ? v : locals?.lookup(owner)?.event ?? (signal.test(owner) ? owner : "");
                if (trigger && val(start) === "function")
                    triggerAt.set(start, trigger);
                else if (trigger && identifier(start))
                    handlers.push({ ...named(start), trigger });
            }
            const service = services.get(owner) ?? owner;
            const id = v === "GetAsync" && (service === "HttpService" || (owner === ")" && stringAt(i - 3) === "HttpService")) ? "http" : tickCalls.get(v);
            if (id)
                add(id, id === "scan-physics" || id === "batch-pivot");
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
    return { file, side, scopes, handlers, bindings, unknownWaits, tokens: raw.length, incomplete: incomplete || !!blocks.length };
}
export function auditScripts(scripts, instances) {
    const result = [];
    const functions = new Map();
    const location = new Map();
    for (const [name, s] of instances)
        if (s)
            location.set(s, name);
    const edges = new Map();
    const hits = new Set();
    function emit(s, id, line, context, via, visit) {
        const key = JSON.stringify([s.file, line, id]);
        if (hits.has(key))
            return;
        if (hits.size >= 30000)
            throw new Error("Too many findings. Narrow the project with .rocoreignore.");
        hits.add(key);
        result.push({ file: s.file, side: s.side, rule: id, line, context, via, ...(visit ? { entry: visit.entry, originSide: visit.originSide } : {}) });
    }
    for (const s of scripts) {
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
            if (u.unbounded && !u.exit && u.wait === undefined)
                emit(s, "busy-loop", u.line, "loop without a visible exit or wait");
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
    const queue = [];
    let entry = 0;
    const reached = new Map();
    const schedule = (v) => {
        const flag = v.batch ? 2 : 1;
        if ((reached.get(v.u) ?? 0) >= flag)
            return;
        reached.set(v.u, flag);
        queue.push(v);
    };
    for (const s of scripts) {
        for (const u of s.scopes) {
            const loop = u.kind === "while" || u.kind === "repeat";
            const fast = loop && ((u.wait !== undefined && u.wait < 0.1) || (u.unbounded && !u.exit && u.wait === undefined));
            if (u.trigger || fast)
                schedule({ entry: ++entry, originSide: s.side, s, u, origin: s.file, line: u.line, trigger: u.trigger ?? "fast loop", batch: false });
        }
        for (const h of s.handlers) {
            const target = resolve(s, h);
            if (target)
                schedule({ entry: ++entry, originSide: s.side, ...target, origin: s.file, line: h.line, trigger: h.trigger, batch: false });
        }
    }
    for (const v of queue) {
        const { s, u } = v;
        const via = label(v.origin) + ":" + v.line;
        for (const site of u.sites) {
            if (site.id === "preload-all" || site.id === "legacy-wait" || (site.batch && !v.batch))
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
