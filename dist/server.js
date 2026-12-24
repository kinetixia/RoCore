#!/usr/bin/env node
// A single stdio transport. The project root is fixed at startup.
import { launch } from "./updates/manager.js";
import * as path from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { review, timing, explain } from "./ops.js";
import { probe } from "./profile.js";
import { tune } from "./tune.js";
import { kit, names } from "./kit.js";
import { lab } from "./lab.js";
import { rehearsal } from "./rehearse.js";
import { guard } from "./guard.js";
import { studio, actions } from "./studio/ops.js";
import { sources } from "./studio/project.js";
import { VERSION, domains, severity } from "./types.js";
import { stripControl, redact } from "./util/redact.js";
import { notHere, otherGame } from "./util/other-game.js";
const str = (description, values) => ({ type: "string", description, maxLength: 400, ...(values ? { enum: values } : {}) });
const int = (minimum, maximum) => ({ type: "integer", minimum, maximum });
const report = { type: "boolean", description: "Save .rocore/reports/latest.html" };
const embedded = { type: "boolean", description: "Inspect scripts inside .rbxl, .rbxm and XML files" };
const source = str("Read scripts from the folder or the open Studio place. Default folder, or studio when it has no scripts", sources);
const profile = {
    file: str("JSON in .rocore/imports"), compare: str("Second JSON filename"),
    capture: { type: "object", description: "Probe object" }, after: { type: "object", description: "Second probe object" }, target: int(15, 240),
    maxRegression: { ...int(0, 100), description: "Maximum p95 increase in percent, paired captures only" }, report,
};
function tool(name, description, properties, required, readOnlyHint, run) {
    return { name: "rocore_" + name, description, inputSchema: { type: "object", additionalProperties: false, properties, required },
        annotations: { readOnlyHint, destructiveHint: name === "guard", openWorldHint: false, idempotentHint: readOnlyHint }, run };
}
export const tools = [
    tool("lab", "Compare 3–12 pairs from a lab plan with per-run budgets and median p95 change.", {
        file: str("Plan JSON filename in .rocore/imports"), report,
    }, ["file"], false, (root, a, signal) => lab(root, String(a.file), a.report === true, signal)),
    tool("guard", "Check performance changes since an accepted checkpoint. Omit accept for a read-only check.", {
        accept: { type: "boolean", description: "Explicitly replace checkpoint after review" }, embedded, source, session: str("Session code from a rocore message"),
    }, [], false, (root, a, signal) => guard(root, { accept: a.accept, embedded: a.embedded, source: a.source }, signal)),
    tool("scan", "Rank Luau and scene work. Choose a next step from callbacks, optional baseline and timing evidence.", {
        embedded, source, baseline: str("Compare to a saved name"), domain: str("Filter", domains), mode: str("Detail", ["opus", "sonnet"]),
        offset: int(0, 100000), limit: int(1, 50), severity: str("Gate threshold", severity), ...profile,
    }, [], false, (root, a, signal) => review(root, { ...a, rehearse: true }, signal)),
    tool("rehearse", "Run the game's own code in a simulated Roblox and count the work per frame, regular spikes, network traffic, leaks, the cost of every action and what grows too fast with more players. Needs no Studio. Compare before and after an edit.", {
        place: str("Rojo project or saved place file. Default: chosen by itself"), source: str("Folder, or the place read from Studio in this session", sources), fresh: { type: "boolean", description: "Run again although the code didn't change" }, report,
    }, [], false, (root, a, signal) => rehearsal(root, a, signal)),
    tool("baseline", "Save a named complete scan under .rocore without overwriting.", {
        embedded, source, name: str("Short baseline name"),
    }, ["name"], false, (root, a, signal) => review(root, { save: String(a.name), embedded: a.embedded, source: a.source }, signal)),
    tool("studio", "Find the open Roblox Studio place (detect) or measure frame timing in its running playtest and name the loop behind regular spikes (measure). Reads only. Timing joins an open playermind run.", {
        action: str("Default detect", actions), side: str("Default client", ["client", "server"]), place: str("Place name, place ID or studio ID when several are open"), target: int(15, 240), seconds: { ...int(5, 30), description: "Recording length, default 12. Slow loops need 4 rounds" },
    }, [], false, (root, a, signal) => studio(root, a, signal)),
    tool("explain", "Inspect one optimization rule or list all rule IDs.", { rule: str("Rule ID") }, [], true, (_, a) => explain(a.rule)),
    tool("profile", "Get a read-only Studio probe or analyze one or two timing captures.", {
        probe: str("Return Luau only", ["client", "server"]), ...profile,
    }, [], false, (root, a) => {
        if (a.probe !== undefined) {
            if (Object.keys(a).length !== 1)
                throw new Error("Request the probe by itself.");
            return { text: probe(String(a.probe)), data: null };
        }
        return timing(root, a);
    }),
    tool("kit", "List reusable Luau performance modules or read one.", { name: str("Module", names) }, [], true, (_, a) => kit(a.name)),
    tool("tune", "Preview reversible Roblox value constant substitutions. Read only.", { file: str("Relative Luau file") }, ["file"], true, (root, a) => tune(root, String(a.file))),
];
const catalogs = {
    core: [], review: ["baseline", "explain"], timing: ["studio", "profile", "lab"], code: ["kit", "tune"],
    all: tools.map(t => t.name.slice(7)),
};
export function createCatalog(adaptive = false) {
    let group = "core";
    let pinned = false;
    const switcher = tool("tools", "Select this session's tools. review adds baseline/explain, timing adds studio/profile/lab, code adds kit/tune. core restores scan, guard and rehearse.", {
        group: str("Active group", Object.keys(catalogs)),
    }, ["group"], false, (_, a) => {
        group = a.group;
        pinned = group !== "core";
        return { text: "rocore catalog · " + group, data: { group } };
    });
    return {
        adaptive,
        group: () => group,
        follow(d) {
            if (!adaptive || pinned || !d)
                return;
            group = d.action === "profile" || d.action === "repeat-capture" ? "timing" :
                d.kit ? "code" : d.action === "inspect" ? "review" : "core";
        },
        list: () => adaptive ?
            [switcher, ...tools.filter(t => ["rocore_scan", "rocore_guard", "rocore_rehearse"].includes(t.name) || catalogs[group].some(n => t.name === "rocore_" + n))] : tools,
    };
}
function isObject(x) { return !!x && typeof x === "object" && !Array.isArray(x); }
function valid(t, args) {
    const { required, properties } = t.inputSchema;
    if (required.some(k => !Object.hasOwn(args, k)))
        return false;
    return Object.entries(args).every(([k, v]) => {
        if (!Object.hasOwn(properties, k))
            return false;
        const field = properties[k];
        if (field.type === "integer")
            return typeof v === "number" && Number.isInteger(v) && v >= field.minimum && v <= field.maximum;
        if (field.type === "object")
            return isObject(v);
        if (field.type === "boolean")
            return typeof v === "boolean";
        return typeof v === "string" && v.length > 0 && v.length <= field.maxLength && (!field.enum || field.enum.includes(v));
    });
}
const versions = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
const failure = (id, code, message) => ({ jsonrpc: "2.0", id, error: { code, message } });
export async function handle(request, root, signal, catalog = createCatalog()) {
    if (!isObject(request) || request.jsonrpc !== "2.0" || typeof request.method !== "string")
        return failure(null, -32600, "Invalid request");
    const { id, method } = request;
    if (id === undefined)
        return null;
    if ((!Number.isSafeInteger(id) && typeof id !== "string") || (typeof id === "string" && id.length > 256))
        return failure(null, -32600, "Invalid id");
    const params = isObject(request.params) ? request.params : {};
    const ok = (result) => ({ jsonrpc: "2.0", id, result });
    const other = ["initialize", "tools/list", "tools/call"].includes(method) ? await otherGame(root) : undefined;
    if (method === "initialize")
        return ok({
            protocolVersion: versions.includes(String(params.protocolVersion)) ? params.protocolVersion : versions[0],
            serverInfo: { name: "rocore", version: VERSION }, capabilities: { tools: { listChanged: catalog.adaptive } },
            instructions: other ? notHere("rocore", other) : (catalog.adaptive ? "Scans adapt tools. Use rocore_tools to pin review, timing, code or all. Core resumes automatic choice. " : "") + "Roblox performance. Start with rocore_scan. Static findings are review hints. Only timings measure intervals. rocore_rehearse counts work without Studio. Check the same scene after edits."
        });
    if (method === "ping")
        return ok({});
    if (method === "tools/list")
        return ok({ tools: catalog.list().filter(t => !other || t.name === "rocore_scan").map(({ run: _, ...metadata }) => metadata) });
    if (method !== "tools/call")
        return failure(id, -32601, "Unsupported method");
    const t = catalog.list().find(t => t.name === params.name);
    if (!t)
        return failure(id, -32602, "Unknown tool");
    if (other)
        return ok({ content: [{ type: "text", text: notHere("rocore", other) }] });
    const args = params.arguments === undefined ? {} : params.arguments;
    try {
        if (!isObject(args) || !valid(t, args))
            throw new Error("Invalid arguments. Check the tool schema.");
        const result = await t.run(root, args, signal);
        if (!signal?.aborted && (t.name === "rocore_scan" || t.name === "rocore_guard")) {
            const data = result.data;
            catalog.follow(t.name === "rocore_scan" ? data.decision : data.recommendation);
        }
        return ok({ content: [{ type: "text", text: stripControl(result.text) }] });
    }
    catch (e) {
        const message = e.code ? "Local file unavailable. Check the project and imports." : e.message;
        return ok({ isError: true, content: [{ type: "text", text: stripControl(redact(message)).slice(0, 600) }] });
    }
}
export async function serve(root, input = process.stdin, output = process.stdout) {
    const catalog = createCatalog(process.env.ROCORE_TOOLS === "auto");
    const pending = new Map();
    let queue = Promise.resolve(), size = 0, buf = "", oversized = false;
    const send = (v) => output.write(JSON.stringify(v) + "\n");
    function accept(line) {
        if (!line.trim())
            return;
        let req;
        try {
            req = JSON.parse(line);
        }
        catch {
            send(failure(null, -32700, "Invalid JSON"));
            return;
        }
        if (isObject(req) && req.jsonrpc === "2.0" && req.method === "notifications/cancelled" && req.id === undefined && isObject(req.params)) {
            pending.get(req.params.requestId)?.abort();
            return;
        }
        if (isObject(req) && req.jsonrpc === "2.0" && req.id === undefined && typeof req.method === "string")
            return;
        const id = isObject(req) ? req.id : null;
        if (pending.size >= 64 || size + line.length > 4000000 || pending.has(id)) {
            send(failure(null, -32000, "Busy or duplicate request"));
            return;
        }
        const controller = new AbortController();
        size += line.length;
        pending.set(id, controller);
        queue = queue.then(async () => {
            try {
                if (controller.signal.aborted)
                    return;
                const prior = catalog.group();
                const response = await handle(req, root, controller.signal, catalog);
                if (response && !controller.signal.aborted)
                    send(response);
                if (prior !== catalog.group())
                    send({ jsonrpc: "2.0", method: "notifications/tools/list_changed" });
            }
            catch {
                send(failure(null, -32603, "Internal error"));
            }
            finally {
                size -= line.length;
                pending.delete(id);
            }
        });
    }
    input.setEncoding("utf8");
    for await (const chunk of input) {
        const lines = String(chunk).split("\n");
        for (const [i, part] of lines.entries()) {
            if (buf.length + part.length > 1000000)
                oversized = true;
            if (!oversized)
                buf += part;
            if (i === lines.length - 1)
                break;
            if (oversized)
                send(failure(null, -32700, "Message too large"));
            else
                accept(buf);
            buf = "";
            oversized = false;
        }
    }
    if (oversized)
        send(failure(null, -32700, "Message too large"));
    else if (buf)
        accept(buf);
    await queue;
}
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const i = process.argv.indexOf("--root");
    const base = i >= 0 ? process.argv[i + 1] : process.env.CLAUDE_PROJECT_DIR;
    const root = path.resolve(base && !base.includes("${") ? base : process.cwd());
    launch(root, "server", true).then(({ runtime }) => {
        const start = typeof runtime?.serve === "function" ? runtime.serve : serve;
        return start(root);
    }).catch(() => { process.exitCode = 1; });
}
