// What an edit did to the amount of work, counted by running the game before and after it.
// The text it returns goes to Claude after every edit, so it holds fixed words and numbers only.
import * as path from "node:path";
import { LABELS, enabled, measure, number, play, type LoadKind } from "./rehearse.js";
import type { Rehearsal } from "./sim/index.js";
import { readJson, writeJsonAtomic } from "./util/fsSafe.js";
import { folder } from "./util/workspace.js";

interface Known {
  version: 1;
  session: string;
  client: number;
  server: number;
  /** Units per frame of every callback. */
  callbacks: [string,number][];
  /** What stood out, and which scripts already failed, before the session's first edit. */
  loads: string[];
  errors: string[];
  whole: boolean;
  /** The last change that was reported, in units per frame. */
  told: { client: number; server: number; loads: string[] };
}
const FILE = "work.json";
const amount = (n: unknown): n is number => typeof n==="number" && Number.isFinite(n) && n>=0;
const list = (v: unknown): v is string[] => Array.isArray(v) && v.length<=5000 && v.every(x=>typeof x==="string" && x.length<=80);
async function load(root: string): Promise<Known|null> {
  try {
    const k = await readJson<Known>(path.join(await folder(root,"guard",false),FILE),2_000_000);
    return k && k.version===1 && typeof k.session==="string" && amount(k.client) && amount(k.server) && list(k.loads) && list(k.errors) && typeof k.whole==="boolean" &&
      Array.isArray(k.callbacks) && k.callbacks.length<=5000 && k.callbacks.every(c=>Array.isArray(c) && typeof c[0]==="string" && amount(c[1])) &&
      !!k.told && amount(k.told.client) && amount(k.told.server) && list(k.told.loads) ? k : null;
  } catch { return null; }
}
const save = async (root: string, k: Known) => writeJsonAtomic(path.join(await folder(root,"guard"),FILE),k,false);
const failing = (r: Rehearsal) => r.problems.filter(p=>(p.kind==="syntax" || p.kind==="error") && p.certainty!=="possible").map(p=>p.key);
/** A run that was cut short can't show leaks and slow loops, or that they are gone. */
const whole = (r: Rehearsal) => !r.raw.timeout && !r.raw.broken;
const LATE = new Set<LoadKind>(["leak","spike"]);

async function run(root: string, signal?: AbortSignal) {
  const r = await play(root,{seconds:15},signal);
  return r?.raw.measure ? {r,w:measure(r)} : null;
}
const known = (session: string, {r,w}: NonNullable<Awaited<ReturnType<typeof run>>>): Known => {
  const loads = w.loads.map(l=>l.key).slice(0,5000);
  return {version:1,session,client:w.client,server:w.server,callbacks:w.callbacks.slice(0,5000).map(c=>[c.key,c.perFrame]),loads,errors:failing(r).slice(0,5000),whole:whole(r),told:{client:w.client,server:w.server,loads}};
};
/** Count the work before the first edit of a session. */
export async function countBefore(root: string, session: string, signal?: AbortSignal) {
  if (!enabled() || (await load(root))?.session===session) return;
  const now = await run(root,signal).catch(()=>null);
  if (now) await save(root,known(session,now));
}
/** Small differences come from the simulated player taking another way. */
const differs = (from: number, to: number) => Math.abs(to-from)>=500 && Math.abs(to-from)>=.2*Math.max(from,1);
const change = (side: string, from: number, to: number) => `${side} work per frame went from ${number(from)} to ${number(to)} units${from<1 ? "" : to>4*from ? ` (${number(to/from)} times as much)` : ` (${to>from ? "+" : ""}${Math.round(100*(to-from)/from)}%)`}`;

export async function countAfter(root: string, session: string, file: string, signal?: AbortSignal): Promise<{text?: string; high: number}> {
  const old = enabled() ? await load(root) : null;
  // Without a count from before this session there is nothing to compare with.
  if (!old || old.session!==session) {
    if (enabled()) { const now = await run(root,signal); if (now) await save(root,known(session,now)); }
    return {high:0};
  }
  const now = await run(root,signal);
  if (!now) return {high:0};
  const {r,w} = now, base = new Set(old.loads), told = new Set(old.told.loads);
  const mine = w.loads.filter(l=>l.severity!=="low" && !base.has(l.key) && (old.whole || !LATE.has(l.kind))), news = mine.filter(l=>!told.has(l.key));
  const high = mine.filter(l=>l.severity==="high").length;
  // A script that fails stops working and looks fast.
  const before = new Set(old.errors), broken = failing(r).some(k=>!before.has(k));
  const parts: string[] = [];
  for (const side of ["client","server"] as const) {
    const from = old[side], to = w[side];
    if (!differs(old.told[side],to) || !differs(from,to) && !differs(from,old.told[side])) continue;
    if (to<from && broken) continue;
    parts.push(differs(from,to) ? change(side,from,to) : `${side} work per frame is back at ${number(to)} units`);
  }
  if (parts.length && !broken) {
    const was = new Map(old.callbacks), grown = w.callbacks.map(c=>({c,by:c.perFrame-(was.get(c.key) ?? 0)})).sort((a,b)=>b.by-a.by)[0];
    if (grown && grown.by>=500) parts.push(`most of the growth starts ${grown.c.at.file===file ? `at line ${grown.c.at.line} of the edited file` : "in another file"}`);
  }
  if (news.length) parts.push(`new: ${news.slice(0,4).map(l=>`${l.severity} ${LABELS[l.kind]}${l.at.file===file ? ` at line ${l.at.line}` : " in another file"}`).join(", ")}${news.length>4 ? ` and ${news.length-4} more` : ""}`);
  const kept = broken || !whole(r);
  const gone = kept ? 0 : old.told.loads.filter(k=>!w.loads.some(l=>l.key===k)).length;
  if (gone && !news.length) parts.push(`${gone} thing${gone===1 ? "" : "s"} that stood out ${gone===1 ? "is" : "are"} gone`);
  if (!parts.length) return {high};
  await save(root,{...old,told:{client:broken ? old.told.client : w.client,server:broken ? old.told.server : w.server,loads:[...w.loads.map(l=>l.key),...(kept ? old.told.loads : [])].slice(0,5000)}});
  return {high,text:`Counted in a simulated run, compared with the start of this session: ${parts.join("; ")}. rocore_rehearse shows where.`};
}
