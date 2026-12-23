// What an edit did to the amount of work, counted by running the game before and after it.
// The text it returns goes to Claude after every edit, so it holds fixed words and numbers only.
import * as path from "node:path";
import { LABELS, enabled, measure, number, play, type LoadKind } from "./rehearse.js";
import { cutAt, type Rehearsal } from "./sim/index.js";
import { PlaceError, type World } from "./sim/place.js";
import { readJson, writeJsonAtomic } from "./util/fsSafe.js";
import { folder, sessionFile } from "./util/workspace.js";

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
  /** Claude was told that the runs end before all their parts are done. */
  cut?: boolean;
}
const amount = (n: unknown): n is number => typeof n==="number" && Number.isFinite(n) && n>=0;
const list = (v: unknown): v is string[] => Array.isArray(v) && v.length<=5000 && v.every(x=>typeof x==="string" && x.length<=80);
async function load(root: string, session: string): Promise<Known|null> {
  try {
    const k = await readJson<Known>(path.join(await folder(root,"guard",false),sessionFile("work",session)),2_000_000);
    return k && k.version===1 && k.session===session && amount(k.client) && amount(k.server) && list(k.loads) && list(k.errors) && typeof k.whole==="boolean" &&
      Array.isArray(k.callbacks) && k.callbacks.length<=5000 && k.callbacks.every(c=>Array.isArray(c) && typeof c[0]==="string" && amount(c[1])) &&
      !!k.told && amount(k.told.client) && amount(k.told.server) && list(k.told.loads) ? k : null;
  } catch { return null; }
}
const save = async (root: string, k: Known) => writeJsonAtomic(path.join(await folder(root,"guard"),sessionFile("work",k.session)),k,false);
const failing = (r: Rehearsal) => r.problems.filter(p=>(p.kind==="syntax" || p.kind==="error") && p.certainty!=="possible").map(p=>p.key);
/** A run that was cut short can't show leaks and slow loops, or that they are gone. */
const whole = (r: Rehearsal) => !cutAt(r.raw) && !r.raw.broken;
const LATE = new Set<LoadKind>(["leak","spike","players","action"]);

async function run(root: string, signal?: AbortSignal, world?: World) {
  const r = await play(root,world ? {seconds:25,world} : {seconds:20},signal);
  // null: no scripts, so nothing to count. A run without counts says nothing about the work.
  if (!r) return null;
  if (!r.raw.measure) throw new Error("The simulated run ended before anything was counted.");
  return {r,w:measure(r)};
}
type Counted = NonNullable<Awaited<ReturnType<typeof run>>>;
const known = (session: string, {r,w}: Counted): Known => {
  const loads = w.loads.map(l=>l.key).slice(0,5000);
  return {version:1,session,client:w.client,server:w.server,callbacks:w.callbacks.slice(0,5000).map(c=>[c.key,c.perFrame]),loads,errors:failing(r).slice(0,5000),whole:whole(r),told:{client:w.client,server:w.server,loads}};
};
/** Count the work before the first edit of a session. `world` is the game as it was then, if it may have changed since. */
export async function countBefore(root: string, session: string, signal?: AbortSignal, world?: World) {
  if (!enabled() || await load(root,session)) return;
  const now = await run(root,signal,world).catch(()=>null);
  if (now) await save(root,known(session,now));
}
/** Small differences come from the simulated player taking another way. */
const differs = (from: number, to: number) => Math.abs(to-from)>=500 && Math.abs(to-from)>=.2*Math.max(from,1);
const change = (side: string, from: number, to: number) => `${side} work per frame went from ${number(from)} to ${number(to)} units${from<1 ? "" : to>4*from ? ` (${number(to/from)} times as much)` : ` (${to>from ? "+" : ""}${Math.round(100*(to-from)/from)}%)`}`;

export interface Count {
  text?: string;
  /** High loads that these edits brought in, as far as anybody knows. */
  high: number;
  /** Nothing was counted, so `high` is still the number from before. */
  failed?: true;
}
/** `open` is the number of high loads after the last edit that could be counted. */
export async function countAfter(root: string, session: string, files: string[], open: number, signal?: AbortSignal): Promise<Count> {
  if (!enabled()) return {high:0};
  const old = await load(root,session);
  let now: Counted|null;
  try { now = await run(root,signal); }
  // A folder without a Rojo project or place could never be played, so nothing got lost.
  catch (e) { return !old && !open && e instanceof PlaceError ? {high:0} : {high:open,failed:true}; }
  if (!now) return {high:0};
  // Without a count from before this session there is nothing to compare with.
  if (!old) { await save(root,known(session,now)); return {high:open}; }
  const one = files.length===1 ? "the" : "an";
  const {r,w} = now, base = new Set(old.loads), told = new Set(old.told.loads);
  const mine = w.loads.filter(l=>l.severity!=="low" && !base.has(l.key) && (old.whole || !LATE.has(l.kind))), news = mine.filter(l=>!told.has(l.key));
  // A script that fails stops working and looks fast, and a run that was cut short misses slow loops.
  const before = new Set(old.errors), broken = failing(r).some(k=>!before.has(k)), kept = broken || !whole(r);
  const seen = mine.filter(l=>l.severity==="high").length, high = kept ? Math.max(open,seen) : seen;
  const parts: string[] = [];
  for (const side of ["client","server"] as const) {
    const from = old[side], to = w[side];
    if (!differs(old.told[side],to) || !differs(from,to) && !differs(from,old.told[side])) continue;
    if (to<from && broken) continue;
    parts.push(differs(from,to) ? change(side,from,to) : `${side} work per frame is back at ${number(to)} units`);
  }
  if (parts.length && !broken) {
    const was = new Map(old.callbacks), grown = w.callbacks.map(c=>({c,by:c.perFrame-(was.get(c.key) ?? 0)})).sort((a,b)=>b.by-a.by)[0];
    if (grown && grown.by>=500) parts.push(`most of the growth starts ${files.includes(grown.c.at.file) ? `at line ${grown.c.at.line} of ${one} edited file` : "in another file"}`);
  }
  if (news.length) parts.push(`new: ${news.slice(0,4).map(l=>`${l.severity} ${LABELS[l.kind]}${files.includes(l.at.file) ? ` at line ${l.at.line}${files.length===1 ? "" : " of an edited file"}` : " in another file"}`).join(", ")}${news.length>4 ? ` and ${news.length-4} more` : ""}`);
  const gone = kept ? 0 : old.told.loads.filter(k=>!w.loads.some(l=>l.key===k)).length;
  if (gone && !news.length) parts.push(`${gone} thing${gone===1 ? "" : "s"} that stood out ${gone===1 ? "is" : "are"} gone`);
  // Silence would sound like a pass for what the run never reached.
  const cut = !!cutAt(r.raw), note = cut && !old.cut ? "The game is heavy and the run was cut short, so slow loops and leaks can be missing. rocore_rehearse gives it more time." : undefined;
  if (!parts.length) {
    if (cut!==!!old.cut) await save(root,{...old,cut});
    return {high,...(note ? {text:note} : {})};
  }
  await save(root,{...old,cut,told:{client:broken ? old.told.client : w.client,server:broken ? old.told.server : w.server,loads:[...w.loads.map(l=>l.key),...(kept ? old.told.loads : [])].slice(0,5000)}});
  return {high,text:`Counted in a simulated run, compared with the start of this session: ${parts.join("; ")}. rocore_rehearse shows where.${note ? " "+note : ""}`};
}
