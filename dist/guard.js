import { decide, describe } from "./decision.js";
import * as path from "node:path";
import { promises as fs } from "node:fs";
import { readProject } from "./studio/project.js";
import { readJson, writeJsonAtomic } from "./util/fsSafe.js";
import { folder, hash, isSession, label, sessionFile } from "./util/workspace.js";
import { RULE_SET } from "./types.js";
import { rule } from "./rules.js";
const limit = 16_000_000;
const digest = (v) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
export function key(f) {
    // Ignore line number churn. A move onto a different signal or originating
    // file must still be reviewed, even if rule totals have stayed constant.
    return hash(JSON.stringify([f.file, f.rule, f.side, f.context.replace(/^\d+ /, ""), f.via?.replace(/:\d+$/, "")]));
}
/** The creator chose this checkpoint, so nothing replaces it silently. */
export class DamagedCheckpoint extends Error {
    constructor() { super("The accepted checkpoint .rocore/guard/accepted.json is damaged, so there is nothing to compare with. Review the project and accept it again with rocore_guard, or delete the file to compare with the start of each session."); }
}
/** A creator's accepted checkpoint, or the automatic one from before a session's first edit. */
async function previous(root, name) {
    const auto = name !== "accepted.json";
    let dir;
    try {
        dir = await folder(root, "guard", false);
    }
    catch (e) {
        if (e.code === "ENOENT")
            return null;
        throw e;
    }
    const r = await readJson(path.join(dir, name), limit).catch(e => { if (e instanceof SyntaxError && !auto)
        throw new DamagedCheckpoint(); throw e; });
    if (!r)
        return null;
    // The next session replaces an automatic reference that this version can't use.
    if (auto && r.version !== RULE_SET)
        return null;
    if (r.version !== RULE_SET || typeof r.embedded !== "boolean" || !digest(r.scope) ||
        !Array.isArray(r.keys) || r.keys.length > 30000 || !r.keys.every(digest) ||
        !Array.isArray(r.files) || r.files.length > 12500 ||
        !r.files.every(x => Array.isArray(x) && x.length === 2 && typeof x[0] === "string" && x[0].length <= 400 &&
            !/[\u0000-\u001f\u007f]/.test(x[0]) && digest(x[1])) || new Map(r.files).size !== r.files.length ||
        (r.at !== undefined && !/^\d{4}-\d\d-\d\dT[\d:.]{8,16}Z$/.test(r.at)))
        throw new Error("Invalid or incompatible guard checkpoint. Review the project before accepting a new one.");
    return r;
}
/** The automatic reference of one session, or the newest one when nobody says which session asks. */
async function automatic(root, session) {
    if (session !== undefined)
        return { prior: await previous(root, sessionFile("auto", session)), others: 0 };
    const names = await folder(root, "guard", false).then(dir => fs.readdir(dir), () => []);
    const found = [];
    for (const name of names.filter(n => /^auto(?:-[a-f0-9]{16})?\.json$/.test(n))) {
        // One damaged file must not hide the reference of another session.
        const r = await previous(root, name).catch(() => null);
        if (r?.at)
            found.push(r);
    }
    found.sort((a, b) => b.at.localeCompare(a.at));
    const recent = found.filter(r => Date.now() - Date.parse(r.at) < 86_400_000).length;
    return { prior: found[0] ?? null, others: Math.max(0, recent - 1) };
}
/** Save what the project looks like before Claude's first edit. Findings in `except` stay new. */
export async function remember(root, session, except = [], signal) {
    if (await previous(root, "accepted.json"))
        return;
    const apart = new Set(except.map(label));
    const { review, fingerprints, scope } = await readProject(root, { source: "folder" }, signal);
    const reference = { version: RULE_SET, embedded: false, scope, files: [...fingerprints].filter(([name]) => !apart.has(name)),
        keys: review.findings.filter(f => !apart.has(f.file)).map(key), at: new Date().toISOString() };
    if (Buffer.byteLength(JSON.stringify(reference)) > limit - 1)
        throw new Error("Checkpoint too large.");
    signal?.throwIfAborted();
    await writeJsonAtomic(path.join(await folder(root, "guard"), sessionFile("auto", session)), reference, false);
}
export async function guard(root, opts = {}, signal) {
    if (opts.session !== undefined && !isSession(opts.session))
        throw new Error("A session is the 16-character code from a rocore message.");
    let prior = opts.accept ? null : await previous(root, "accepted.json");
    let others = 0;
    if (!prior && !opts.accept && !opts.embedded && opts.source !== "studio")
        ({ prior, others } = await automatic(root, opts.session));
    const embedded = opts.embedded ?? prior?.embedded ?? false;
    const { review, fingerprints, scope } = await readProject(root, { embedded, source: opts.source }, signal);
    signal?.throwIfAborted();
    // An automatic reference describes the folder, never an open Studio place.
    if (prior?.at && review.studio)
        prior = null;
    const files = [...fingerprints.entries()];
    const keys = review.findings.map(key);
    if (opts.accept) {
        if (review.partial)
            throw new Error("Incomplete review. Previous checkpoint preserved.");
        const checkpoint = { version: RULE_SET, embedded, scope, files, keys };
        if (Buffer.byteLength(JSON.stringify(checkpoint)) > limit - 1)
            throw new Error("Checkpoint too large.");
        const directory = await folder(root, "guard");
        signal?.throwIfAborted();
        await writeJsonAtomic(path.join(directory, "accepted.json"), checkpoint, false);
        return { text: `Guard checkpoint accepted · ${files.length} files · ${keys.length} existing findings. Future checks keep this reference.`,
            data: { accepted: true, files: files.length, existing: keys.length, embedded } };
    }
    const changedScope = !!prior && prior.scope !== scope;
    const complete = !review.partial && !changedScope;
    const old = new Map(prior?.files);
    const touched = files.filter(([name, id]) => old.get(name) !== id).map(([name]) => name);
    const deleted = complete ? [...old.keys()].filter(name => !fingerprints.has(name)) : [];
    const counts = new Map();
    for (const k of prior?.keys ?? [])
        counts.set(k, (counts.get(k) ?? 0) + 1);
    const added = review.findings.filter((_, i) => {
        const k = keys[i], n = counts.get(k) ?? 0;
        if (!n)
            return true;
        counts.set(k, n - 1);
        return false;
    });
    const absent = complete && prior ? [...counts.values()].reduce((a, b) => a + b, 0) : null;
    const high = added.filter(f => rule(f.rule).severity === "high").length;
    const hold = !complete || high > 0;
    const decision = decide({ ...review, partial: !complete }, undefined, undefined, added);
    const lines = [
        `Guard ${hold ? "HOLD" : "CLEAR"} · ${high} high / ${added.length} ${prior ? "new" : "current"} · ${files.length} files`,
        prior ? `${touched.length} added or edited · ${complete ? deleted.length : "unknown"} deleted · ${absent ?? "unknown"} findings gone`
            : "No checkpoint. Review current findings before running guard --accept.",
        ...(prior?.at ? [`Compared with the project before Claude's first edit, saved automatically ${prior.at.slice(0, 16).replace("T", " ")} UTC.`] : []),
        ...(prior?.at && others ? [`${others} other session${others === 1 ? " has its" : "s have their"} own reference from the last day. This is the newest. Pass the session from a rocore message to choose.`] : []),
        ...(changedScope ? ["Ignore rules, embedded coverage or the script source changed. Review scope before accepting."] : []),
        ...(added.length || !complete || review.frequencyNotes?.length ? [describe(decision, true)] : []),
        ...review.warnings.slice(0, 2),
        ...(review.frequencyNotes ?? []).slice(0, 2),
        ...added.slice(0, 5).map(f => `- ${f.rule} · ${f.file}:${f.line} · ${f.context}${f.via ? " via " + f.via : ""}`),
    ];
    if (added.length > 5)
        lines.push("Use guard --json for all locations.");
    return { hold, text: lines.join("\n"), data: {
            decision: hold ? "HOLD" : "CLEAR", recommendation: decision, hasReference: !!prior, reference: prior ? prior.at ? "automatic" : "accepted" : null, embedded, partial: review.partial, changedScope,
            touched: prior ? touched : null, deleted: prior && complete ? deleted : null, added, high, absent, warnings: review.warnings, frequencyNotes: review.frequencyNotes,
        } };
}
