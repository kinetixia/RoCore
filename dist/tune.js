// Narrow, reviewable rewrites for Roblox value literals. No patch program,
// source excerpts or replacement text supplied by an MCP request.
import { promises as fs } from "node:fs";
import * as path from "node:path";
import { randomBytes } from "node:crypto";
import { scan, maxScriptBytes, scriptFile } from "./scan/index.js";
import { tokenize } from "./scan/lexer.js";
import { readJson, writeJsonAtomic, readFileNoFollow, resolveInside } from "./util/fsSafe.js";
import { hash, folder, label } from "./util/workspace.js";
const literals = new Map([
    ["Vector3.new(0,0,0)", "Vector3.zero"], ["Vector3.new()", "Vector3.zero"],
    ["Vector3.new(1,1,1)", "Vector3.one"], ["Vector3.new(1,0,0)", "Vector3.xAxis"],
    ["Vector3.new(0,1,0)", "Vector3.yAxis"], ["Vector3.new(0,0,1)", "Vector3.zAxis"],
    ["Vector2.new(0,0)", "Vector2.zero"], ["Vector2.new()", "Vector2.zero"],
    ["Vector2.new(1,1)", "Vector2.one"], ["Vector2.new(1,0)", "Vector2.xAxis"],
    ["Vector2.new(0,1)", "Vector2.yAxis"], ["CFrame.new()", "CFrame.identity"], ["CFrame.new(0,0,0)", "CFrame.identity"],
]);
export function substitutions(source) {
    const tokens = tokenize(source);
    const blocked = new Set();
    const edits = [];
    if (tokens.some(t => t.type === "name" && ["getfenv", "setfenv", "_G", "loadstring"].includes(t.value)))
        return edits;
    for (const [i, t] of tokens.entries()) {
        if (t.type !== "name" || !["Vector2", "Vector3", "CFrame"].includes(t.value))
            continue;
        if (tokens[i + 1]?.value !== "." || ["local", "function", ".", ":"].includes(tokens[i - 1]?.value ?? "") ||
            tokens[i + 3]?.value === "=")
            blocked.add(t.value);
    }
    for (const t of tokens) {
        if (t.type !== "name" || blocked.has(t.value) || !["Vector2", "Vector3", "CFrame"].includes(t.value))
            continue;
        const from = /^(?:Vector[23]|CFrame)\.new\([ \t]*(?:[01][ \t]*,[ \t]*[01][ \t]*(?:,[ \t]*[01][ \t]*)?)?\)/.exec(source.slice(t.start, t.start + 96))?.[0];
        const to = from && literals.get(from.replace(/[ \t]/g, ""));
        // Preserve token boundaries, including compact Luau like CFrame.new()or x.
        if (from && to && !/[\w]/.test(source[t.start + from.length] ?? ""))
            edits.push({ start: t.start, line: t.line, from, to });
    }
    if (edits.length > 5000)
        throw new Error("Too many edits for one preview.");
    return edits;
}
function applyEdits(source, edits) {
    let pos = 0, out = "";
    for (const e of edits) {
        if (!Number.isSafeInteger(e.start) || e.start < pos || !source.startsWith(e.from, e.start))
            throw new Error("Invalid edit record.");
        out += source.slice(pos, e.start) + e.to;
        pos = e.start + e.from.length;
    }
    return out + source.slice(pos);
}
function inverse(edits) {
    let delta = 0;
    return edits.map(e => {
        const start = e.start + delta;
        delta += e.to.length - e.from.length;
        return { start, line: e.line, from: e.to, to: e.from };
    });
}
function plan(file, source) {
    const edits = substitutions(source);
    const after = applyEdits(source, edits);
    const id = hash(JSON.stringify([file, hash(source), hash(after)]));
    return { id, edits, after };
}
export async function tune(root, file, apply, undo) {
    if (typeof file !== "string" || file.length > 400 || file.includes("\\") || !scriptFile(file) || (apply !== undefined && undo !== undefined)) {
        throw new Error("Choose one project-relative Luau source and at most one action.");
    }
    const base = await fs.realpath(root), abs = resolveInside(base, file);
    const { requested } = await scan(base, undefined, file);
    if (!requested || !requested.length || requested.includes(0))
        throw new Error("Choose an included, nonempty Luau source.");
    const source = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(requested);
    if (apply === undefined && undo === undefined) {
        const { id, edits } = plan(file, source);
        const lines = [`${label(file)} · ${edits.length} candidate constant substitutions. Preview only.`,
            ...edits.slice(0, 20).map(e => `L${e.line} · ${e.from} → ${e.to}`)];
        if (edits.length > 20)
            lines.push("Only the first 20 shown. Use CLI --json for the complete edit list.");
        if (edits.length)
            lines.push("Check global bindings and review the diff before applying. No FPS gain assumed.", "Review ID " + id);
        return { text: lines.join("\n"), data: { file, id, edits } };
    }
    const id = apply ?? undo;
    if (!/^[a-f0-9]{64}$/.test(id))
        throw new Error("Use the complete review ID.");
    let target;
    const dir = await folder(base, "backups", apply !== undefined);
    const record = path.join(dir, id + ".json");
    if (apply !== undefined) {
        const p = plan(file, source);
        if (!p.edits.length || p.id !== id)
            throw new Error("Preview expired or no changes. Preview again.");
        target = p.after;
        await writeJsonAtomic(record, { current: hash(target), reverse: inverse(p.edits) }, false);
    }
    else {
        const meta = await readJson(record, 1500000);
        if (!meta || meta.current !== hash(source) || !Array.isArray(meta.reverse) || meta.reverse.length > 5000 ||
            !meta.reverse.every(e => e && typeof e.from === "string" && typeof e.to === "string" && e.from.length < 50 && e.to.length <= 96)) {
            throw new Error("Rollback refused. The file or edit record has changed.");
        }
        target = applyEdits(source, meta.reverse);
        const check = plan(file, target);
        if (check.id !== id || check.after !== source)
            throw new Error("Inverse edit verification failed.");
    }
    const real = await fs.realpath(abs), info = await fs.lstat(abs);
    if (real !== abs || !info.isFile() || info.isSymbolicLink() || info.nlink !== 1)
        throw new Error("Use an ordinary unlinked project file.");
    const tmp = path.join(path.dirname(abs), ".rocore-" + randomBytes(10).toString("hex") + ".tmp");
    await fs.writeFile(tmp, target, { flag: "wx", mode: info.mode & 0o777 });
    try {
        await fs.chmod(tmp, info.mode & 0o777);
        if (abs !== await fs.realpath(abs) || !(await readFileNoFollow(abs, maxScriptBytes)).equals(requested))
            throw new Error("Source changed during review.");
        await fs.rename(tmp, abs);
    }
    finally {
        await fs.unlink(tmp).catch(() => { });
    }
    return { text: (apply !== undefined ? "Applied" : "Restored") + " · " + label(file) + " · " + id, data: { file, id, restored: undo !== undefined } };
}
