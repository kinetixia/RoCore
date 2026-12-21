import * as path from "node:path";
import { promises as fs } from "node:fs";
import { rule } from "./rules.js";
import { type Scan, type Finding, RULE_SET } from "./types.js";
import { folder, nameOf } from "./util/workspace.js";
import { readJson } from "./util/fsSafe.js";

type Group = [string, string, number];
export interface Delta {
  name: string;
  added: number;
  absent: number | null;
  carried: number;
  rows: { file: string; rule: string; count: number }[];
}
function groups(list: Finding[]): Group[] {
  const values = new Map<string,Group>();
  for (const f of list) {
    const key = JSON.stringify([f.file,f.rule]);
    const g = values.get(key);
    if (g) g[2]++;
    else values.set(key, [f.file,f.rule,1]);
  }
  return [...values.values()];
}

export async function saveBaseline(root: string, name: string, review: Scan) {
  if (review.partial) throw new Error("Cannot save an incomplete scan. Resolve warnings first.");
  const filename = nameOf(name) + ".json";
  const dir = await folder(root, "baselines");
  const content = JSON.stringify({ version: RULE_SET, embedded: review.embedded, ...(review.studio ? { studio: true } : {}), groups: groups(review.findings) });
  if (Buffer.byteLength(content) > 16000000) throw new Error("Baseline exceeds size limit.");
  try {
    await fs.writeFile(path.join(dir, filename), content, { flag: "wx", mode: 0o600 });
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "EEXIST") throw new Error("Baseline exists. Choose a new name.");
    throw e;
  }
}

export async function compare(root: string, name: string, review: Scan): Promise<Delta> {
  const filename = nameOf(name) + ".json";
  const saved = await readJson<{version:string; embedded:boolean; studio?:boolean; groups: Group[]}>(path.join(await folder(root, "baselines", false), filename), 16000000);
  if (saved && !!saved.studio !== !!review.studio) throw new Error(`This baseline was saved from ${saved.studio ? "Studio" : "the project folder"}. Compare it with the same source.`);
  if (!saved || saved.version !== RULE_SET || saved.embedded !== review.embedded || !Array.isArray(saved.groups) || saved.groups.length > 30000) throw new Error("Missing or incompatible baseline.");
  const counts = new Map<string, Group>();
  for (const group of saved.groups) {
    if (!Array.isArray(group) || group.length !== 3) throw new Error("Invalid baseline.");
    const [file, id, n] = group;
    const k = JSON.stringify([file,id]);
    if (typeof file !== "string" || file.length > 400 || /[\u0000-\u001f]/.test(file) || typeof id !== "string"
      || !Number.isSafeInteger(n) || n < 1 || n > 30000 || counts.has(k)) throw new Error("Invalid baseline.");
    rule(id);
    counts.set(k,group);
  }
  const result: Delta = { name, added: 0, absent: review.partial ? null : 0, carried: 0, rows: [] };
  function add(file: string, id: string, count: number) {
    if (count > 0) result.added += count;
    else if (count < 0 && result.absent !== null) result.absent -= count;
    else return;
    result.rows.push({ file, rule: id, count });
  }
  for (const [file,id,n] of groups(review.findings)) {
    const k = JSON.stringify([file,id]);
    const old = counts.get(k)?.[2] ?? 0;
    result.carried += Math.min(old,n);
    add(file,id,n-old);
    counts.delete(k);
  }
  for (const [file,id,n] of counts.values()) add(file,id,-n);
  return result;
}
