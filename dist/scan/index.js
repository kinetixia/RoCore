import { promises as fs } from "node:fs";
import * as path from "node:path";
import { IgnoreMatcher } from "../util/ignore.js";
import { ALWAYS_SKIP_DIRS, SENSITIVE_PATTERNS } from "../util/redact.js";
import { isInside, readFileNoFollow } from "../util/fsSafe.js";
import { label, hash } from "../util/workspace.js";
import { VERSION } from "../types.js";
import { rank } from "../rules.js";
import { parseScript, auditScripts } from "./analyze.js";
import { parseRojoProject, instancePathFor, DEFAULT_TEMPLATE_MAPPINGS, scriptTypeOf } from "./rojo.js";
import { inspectScene } from "./scene.js";
const denied = new IgnoreMatcher().addPatterns(SENSITIVE_PATTERNS);
const excluded = new Set([...ALWAYS_SKIP_DIRS, "vendor", ".cache", ".idea", ".vscode"].map(s => s.toLowerCase()));
const sensitive = (p, dir) => denied.ignores(p.toLowerCase(), dir) || /(^|\/)(?:\.env|\.ssh|\.aws|secrets?)(?:\.|\/|$)/i.test(p);
export const scriptFile = (p) => /\.lua[u]?$/i.test(p) && !/(^|\/)(tests?|specs?|__tests__)\//i.test(p) && !/\.(test|spec)\.lua[u]?$/i.test(p);
export const maxScriptBytes = 1_000_000;
const maxBytes = 128_000_000;
const maxFiles = 12500;
const memory = new Map();
export function clearCache() { memory.clear(); }
export async function scan(root, signal, only, embedded = false) {
    const base = await fs.realpath(root);
    const review = { version: VERSION, embedded, embeddedRead: 0, scripts: 0, bytes: 0, skipped: 0, reused: 0, mapped: 0, scenes: [], findings: [], warnings: [], partial: false };
    const warn = (message) => {
        review.partial = true;
        if (review.warnings.length < 16)
            review.warnings.push(label(message));
    };
    const sources = [];
    const fingerprints = new Map();
    const ignoreKeys = [];
    const paths = new Map();
    const mappings = [];
    const git = new IgnoreMatcher(), ignore = new IgnoreMatcher();
    let tokens = 0, visited = 0, accepted = 0, projects = 0, budgetHit = false, ruleBytes = 0, kept = 0;
    let requested;
    const next = new Map();
    const loadIgnore = async (target, file, prefix) => {
        const bytes = await readFileNoFollow(file, 256000);
        ignoreKeys.push(hash(JSON.stringify([prefix, path.basename(file), hash(bytes)])));
        ruleBytes += bytes.length;
        if (ruleBytes > 1e6)
            throw new Error("Too many ignore rules");
        target.add(bytes.toString("utf8"), prefix);
    };
    async function walk(dir, prefix, depth) {
        signal?.throwIfAborted();
        if (depth > 64) {
            warn("Directory depth limit");
            return;
        }
        const stat = await fs.lstat(dir).catch(() => undefined);
        const real = await fs.realpath(dir).catch(() => "");
        if (!stat?.isDirectory() || stat.isSymbolicLink() || !real || !isInside(base, real)) {
            warn("Directory inaccessible or replaced");
            return;
        }
        const files = await fs.readdir(dir, { withFileTypes: true }).catch(() => null);
        if (!files) {
            warn("Unreadable directory");
            return;
        }
        for (const f of files) {
            if (f.name === ".gitignore" || (!prefix && f.name === ".rocoreignore")) {
                try {
                    await loadIgnore(f.name === ".gitignore" ? git : ignore, path.join(dir, f.name), prefix);
                }
                catch {
                    warn("Invalid or unreadable ignore file. Subtree skipped.");
                    return;
                }
            }
        }
        files.sort((a, b) => a.name < b.name ? -1 : a.name === b.name ? 0 : 1);
        const ignored = (rel, name, directory) => rel.includes("\\") || /[\u0000-\u001f\u007f]/.test(rel) ||
            (directory && excluded.has(name.toLowerCase())) || sensitive(rel, directory) ||
            git.ignores(rel, directory) || ignore.ignores(rel, directory);
        // Overlap up to eight adjacent, eligible source reads. A wave never
        // crosses a directory, ignore boundary, script/byte limit or XML input.
        // Parsing in sorted order keeps call paths and diagnostics deterministic.
        const pending = new Map();
        for (const [index, entry] of files.entries()) {
            if (budgetHit)
                return;
            signal?.throwIfAborted();
            if (++visited > 100000) {
                budgetHit = true;
                warn("Directory entry limit");
                return;
            }
            const rel = prefix ? prefix + "/" + entry.name : entry.name;
            const directory = entry.isDirectory();
            if (entry.isSymbolicLink() || (!pending.has(index) && ignored(rel, entry.name, directory))) {
                review.skipped++;
                continue;
            }
            const file = path.join(dir, entry.name);
            if (directory) {
                await walk(file, rel, depth + 1);
                continue;
            }
            if (!entry.isFile() || (only !== undefined && rel !== only))
                continue;
            const xml = /\.rbx[ml]x$/i.test(rel);
            const project = rel.endsWith(".project.json");
            if (/\.rbx[ml]$/i.test(rel)) {
                warn(rel + " · binary export skipped. Supply XML or Luau.");
                continue;
            }
            if (!project && !xml && !scriptFile(rel))
                continue;
            if (++accepted > maxFiles || review.bytes >= maxBytes) {
                budgetHit = true;
                warn("Project size limit");
                return;
            }
            try {
                if (only === undefined && !xml && !project && !pending.size) {
                    const width = Math.min(8, Math.floor((maxBytes - review.bytes) / maxScriptBytes), maxFiles - accepted + 1, 100000 - visited + 1);
                    for (let j = index; j < index + width; j++) {
                        const item = files[j];
                        if (!item?.isFile() || item.isSymbolicLink())
                            break;
                        const candidate = prefix ? prefix + "/" + item.name : item.name;
                        if (j !== index && (!scriptFile(candidate) || ignored(candidate, item.name, false)))
                            break;
                        pending.set(j, readFileNoFollow(path.join(dir, item.name), maxScriptBytes).catch(() => null));
                    }
                }
                const read = pending.get(index);
                pending.delete(index);
                const bytes = await (read ?? readFileNoFollow(file, Math.min(xml ? 16_000_000 : maxScriptBytes, maxBytes - review.bytes)));
                if (!bytes)
                    throw new Error("Cannot read script");
                review.bytes += bytes.length;
                if (only !== undefined) {
                    if (scriptFile(rel))
                        requested = bytes;
                    return;
                }
                const clean = label(rel);
                if (fingerprints.has(clean))
                    warn("Duplicate path after redaction. Narrow the scan.");
                const digest = hash(bytes);
                fingerprints.set(clean, digest);
                const cached = !xml && !project ? memory.get(rel) : undefined;
                const hit = cached?.digest === digest;
                const text = hit ? "" : new TextDecoder("utf-8", { fatal: true }).decode(bytes);
                if (text.includes("\0"))
                    throw new Error("Unexpected binary data");
                if (project) {
                    const parsed = parseRojoProject(rel, text);
                    if (parsed.errors.length)
                        warn(clean + " · Rojo mapping incomplete");
                    if (mappings.length + parsed.mappings.length > 2000)
                        throw new Error("Mapping limit");
                    mappings.push(...parsed.mappings);
                    projects++;
                }
                else if (xml) {
                    const result = inspectScene(clean, text, embedded);
                    if (embedded && result.sources.length !== result.scene.scripts)
                        warn(clean + " · some scripts have no readable Source property");
                    for (const [index, unit] of result.sources.entries()) {
                        if (++accepted > maxFiles) {
                            budgetHit = true;
                            warn("Project size limit");
                            return;
                        }
                        const virtual = clean.slice(0, 350) + "#" + unit.kind + "-" + (index + 1);
                        const script = parseScript(virtual, unit.kind === "LocalScript" ? "client" : unit.kind === "Script" ? "server" : "module", unit.source);
                        if ((tokens += script.tokens) > 4000000) {
                            budgetHit = true;
                            warn("Project token limit");
                            return;
                        }
                        if (script.incomplete)
                            warn(virtual + " · unsupported or unbalanced blocks");
                        sources.push(script);
                        review.scripts++;
                        review.embeddedRead++;
                    }
                    review.scenes.push(result.scene);
                    review.findings.push(...result.findings);
                }
                else {
                    const script = hit ? cached.script : parseScript(clean, scriptTypeOf(rel), text);
                    if ((tokens += script.tokens) > 4000000) {
                        budgetHit = true;
                        warn("Project token limit");
                        return;
                    }
                    if (script.incomplete)
                        warn(clean + " · unsupported or unbalanced blocks");
                    if (hit)
                        review.reused++;
                    sources.push(script);
                    paths.set(script, rel);
                    if ((kept += bytes.length) <= 32_000_000 && tokens <= 2000000)
                        next.set(rel, { digest, script });
                    review.scripts++;
                }
            }
            catch {
                warn(rel + " · unreadable, unsupported or over limit");
            }
        }
    }
    await walk(base, "", 0);
    signal?.throwIfAborted();
    const scope = hash(JSON.stringify([embedded, ignoreKeys.sort()]));
    if (only !== undefined)
        return { review, requested, fingerprints, scope };
    review.revision = hash(JSON.stringify([scope, [...fingerprints].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)]));
    if (!projects)
        mappings.push(...DEFAULT_TEMPLATE_MAPPINGS);
    mappings.sort((a, b) => b.fsPath.length - a.fsPath.length);
    const instances = new Map();
    for (const s of sources) {
        for (const line of s.unknownWaits) {
            if ((review.frequencyNotes?.length ?? 0) >= 16)
                break;
            (review.frequencyNotes ??= []).push(label(s.file) + ":" + line + " · loop frequency unknown. Measure the wait at runtime.");
        }
        const rel = paths.get(s);
        if (!rel)
            continue;
        const name = instancePathFor(rel, mappings);
        if (name) {
            review.mapped++;
            instances.set(name, instances.has(name) ? null : s);
        }
    }
    const notes = review.frequencyNotes ?? [];
    review.findings.push(...auditScripts(sources, instances, notes));
    if (notes.length)
        review.frequencyNotes = notes;
    if (review.findings.length > 30000)
        throw new Error("Too many findings. Narrow the project with .rocoreignore.");
    review.findings.sort(rank);
    if (!review.scripts && !review.scenes.length)
        warn("No supported Luau or scene XML in scope.");
    memory.clear();
    for (const [file, value] of next)
        memory.set(file, value);
    return { review, requested, fingerprints, scope };
}
