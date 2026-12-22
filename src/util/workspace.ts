import * as path from "node:path";
import { promises as fs } from "node:fs";
import { createHash } from "node:crypto";
import { isInside, exists, readFileNoFollow, writeTextAtomic } from "./fsSafe.js";
import { stripControl, redact } from "./redact.js";

export const hash = (value: string | Buffer) => createHash("sha256").update(value).digest("hex");
export const label = (value: string) => stripControl(value.split("/").map(redact).join("/")).replace(/[\n\r\t\u202a-\u202e\u2066-\u2069]/g, " ").slice(0, 400);

export async function folder(root: string, dir: "reports" | "baselines" | "imports" | "backups" | "kit" | "guard" | "playtests", create = true) {
  const base = await fs.realpath(root);
  let current = base;
  for (const part of [".rocore", dir]) {
    current = path.join(current, part);
    if (create) await fs.mkdir(current, { mode: 0o700 }).catch(e => { if (e.code !== "EEXIST") throw e; });
    const st = await fs.lstat(current);
    if (!st.isDirectory() || st.isSymbolicLink() || !isInside(base, await fs.realpath(current))) throw new Error("Use real folders under .rocore.");
    if (create && part === ".rocore") {
      const file = path.join(current, ".gitignore");
      if (!(await exists(file))) await fs.writeFile(file, "# RoCore local files\n*\n", { flag: "wx" }).catch(e => { if (e.code !== "EEXIST") throw e; });
    }
  }
  return current;
}

/** Sessions run side by side in one project, so each keeps its own files in guard/. */
export type SessionState = "watch" | "work" | "auto";
export const isSession = (v: unknown): v is string => typeof v === "string" && /^[a-f0-9]{16}$/.test(v);
export function sessionFile(kind: SessionState, session: string) {
  if (!isSession(session)) throw new Error("Unknown session.");
  return `${kind}-${session}.json`;
}
/** Drop the files of sessions that ended long ago, and the shared ones from before 0.9.1. */
export async function pruneSessions(root: string, now = Date.now()) {
  const dir = await folder(root, "guard");
  for (const name of await fs.readdir(dir)) {
    if (!/^(?:watch|work|auto)(?:-[a-f0-9]{16})?\.json$/.test(name)) continue;
    const file = path.join(dir, name), st = await fs.lstat(file).catch(() => null);
    if (st?.isFile() && now - st.mtimeMs > 7 * 86_400_000) await fs.unlink(file).catch(() => {});
  }
}

export function nameOf(raw: string) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,47}$/.test(raw) || /^(con|prn|aux|nul|com\d|lpt\d|.*(?:secret|credential).*)$/i.test(raw)) {
    throw new Error("Use a short alphanumeric name with only optional dashes and underscores.");
  }
  return raw;
}

export async function importData(root: string, name: string) {
  if (!name.endsWith(".json")) throw new Error("Choose a JSON file in .rocore/imports/.");
  const file = path.join(await folder(root, "imports", false), nameOf(name.slice(0, -5)) + ".json");
  const bytes = await readFileNoFollow(file, 256000);
  try { return JSON.parse(new TextDecoder("utf-8", {fatal:true}).decode(bytes)); } catch { throw new Error("Invalid frame capture JSON."); }
}

export async function saveReport(root: string, html: string) {
  const dir = await folder(root, "reports");
  await writeTextAtomic(path.join(dir, "latest.html"), html);
  return ".rocore/reports/latest.html";
}
