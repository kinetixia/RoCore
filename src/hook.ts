// Runs by itself around edits. It remembers the project before the first edit, reports
// performance findings an edit brought in and asks for a look at them before Claude finishes.
// It never edits code, never opens Studio and never prints project text. Game code runs only in
// the simulator, which has no files and no network.
import * as path from "node:path";
import { realpathSync, promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import { guard, key, remember } from "./guard.js";
import { isInside, readFileNoFollow, readJson, writeJsonAtomic } from "./util/fsSafe.js";
import { folder, hash, pruneSessions, sessionFile } from "./util/workspace.js";
import { rule } from "./rules.js";
import { countAfter, countBefore, type Count } from "./work.js";
import { scriptFile } from "./scan/index.js";
import { newest } from "./updates/manager.js";
import type { Finding } from "./types.js";

interface Event { hook_event_name?: string; session_id?: string; tool_name?: string; stop_hook_active?: boolean; tool_input?: { file_path?: string } }
interface Watch {
  session: string;
  /** Findings already reported and still there. */
  told: string[];
  high: number;
  /** High loads counted in the simulated run. */
  load?: number;
  /** The last edit could not be counted, so `load` is from an earlier one. */
  unmeasured?: boolean;
  /** Claude was asked to look at the open high findings. */
  asked: boolean;
  /** Scripts with repeated work changed in Studio and nobody checked them. */
  studio?: boolean;
  partial?: boolean;
}
const STUDIO_EDIT = /^mcp__.{1,100}__multi_edit$/;
const REPEATED = /\b(?:Heartbeat|RenderStepped|Stepped|PreRender|PreAnimation|PreSimulation|PostSimulation|BindToRenderStep|GetPropertyChangedSignal|Touched|InputChanged|GetDescendants|FireAllClients|while|repeat|wait)\b/;
const sessionOf = (e: Event) => hash(typeof e.session_id === "string" ? e.session_id.slice(0,200) : "").slice(0,16);

async function load(root: string, id: string): Promise<Watch|null> {
  try {
    const w = await readJson<Watch>(path.join(await folder(root,"guard",false),sessionFile("watch",id)),4_000_000);
    return w && typeof w.session==="string" && Array.isArray(w.told) && Number.isSafeInteger(w.high) && (w.load===undefined || Number.isSafeInteger(w.load)) && typeof w.asked==="boolean" ? w : null;
  } catch { return null; }
}
const save = async (root: string, id: string, w: Watch) => writeJsonAtomic(path.join(await folder(root,"guard"),sessionFile("watch",id)),w,false);
const fresh = (session: string): Watch => ({session,told:[],high:0,asked:false});

/** Lua is used outside Roblox too. Leave those projects alone. */
async function roblox(root: string, name: string) {
  if (!/\.lua$/i.test(name)) return true;
  const names = await fs.readdir(root).catch(()=>[] as string[]);
  if (names.some(n=>/^(?:\.rocore|\.playermind|\.rocoreignore|wally\.toml|rokit\.toml|aftman\.toml|foreman\.toml)$|\.project\.json$|\.rbx[ml]x?$/i.test(n))) return true;
  const text = await readFileNoFollow(path.join(root,name),1_000_000).then(b=>b.toString("utf8"),()=>"");
  return /\bgame\s*:\s*GetService\s*\(|\bscript\.Parent\b|\bInstance\.new\s*\(/.test(text);
}
/** The project path of a file whose change can matter, or undefined. */
async function subject(e: Event, root: string) {
  const file = e.tool_input?.file_path;
  if (!["Edit","Write","MultiEdit"].includes(e.tool_name??"") || typeof file!=="string" || !file || file.length>4096 || file.includes("\0")) return;
  const full = path.resolve(root,file);
  if (!isInside(root,full)) return;
  const name = path.relative(root,full).split(path.sep).join("/");
  if (/^(?:\.rocore|\.git|node_modules)\//.test(name)) return;
  if (!scriptFile(name) && !/(?:\.rbx[ml]x|\.project\.json|^\.rocoreignore)$/i.test(name)) return;
  return await roblox(root,name) ? name : undefined;
}

/** Before the first edit of a session, keep a reference to compare with. */
export async function beforeEdit(event: unknown, root: string, signal?: AbortSignal) {
  const e = event as Event;
  if (!root || e?.hook_event_name!=="PreToolUse" || !await subject(e,root)) return;
  const session = sessionOf(e);
  if ((await load(root,session))?.session===session) return;
  await pruneSessions(root).catch(()=>{});
  await remember(root,session,undefined,signal);
  await save(root,session,fresh(session));
  await countBefore(root,session,signal);
}

export async function afterEdit(event: unknown, root: string, signal?: AbortSignal) {
  const e = event as Event;
  if (!root || e?.hook_event_name!=="PostToolUse") return;
  const session = sessionOf(e);
  let watch = await load(root,session);
  if (STUDIO_EDIT.test(e.tool_name??"")) {
    if (!REPEATED.test(JSON.stringify(e.tool_input??""))) return;
    // Without a reference for this session the next file edit still has to take one.
    await save(root,session,{...(watch ?? fresh("")),studio:true});
    return;
  }
  const name = await subject(e,root);
  if (!name) return;
  if (watch?.session!==session) {
    await remember(root,session,name,signal);
    watch = {...fresh(session),...(watch?.studio ? {studio:true} : {})};
  }
  const d = (await guard(root,{source:"folder",session},signal)).data as {added:Finding[];high:number;partial:boolean;changedScope:boolean;reference:string|null};
  // Count repeats, so a second identical finding in the same callback is still news.
  const left = [...watch.told], keys = d.added.map(key);
  const news = d.added.filter((_,i)=>{ const n = left.indexOf(keys[i]!); if (n<0) return true; left.splice(n,1); return false; });
  const high = news.filter(f=>rule(f.rule).severity==="high").length;
  const worth = news.filter(f=>rule(f.rule).severity!=="low");
  const cleared = watch.high>0 && d.high===0;
  // The counts come from running the game. When that fails, the check of the code still stands.
  const was = watch.load ?? 0;
  const work: Count = await countAfter(root,session,name,was,signal).catch(()=>({high:was,failed:true as const}));
  const incomplete = (d.partial || d.changedScope) && !watch.partial;
  const {unmeasured, ...rest} = watch;
  await save(root,session,{...rest,told:keys.slice(0,30000),high:d.high,load:work.high,asked:watch.asked && !high && work.high<=was && d.high+work.high>0,...(d.partial || d.changedScope ? {partial:true} : {}),...(work.failed ? {unmeasured:true} : {})});
  const note = incomplete ? " Some files could not be compared, so this check is incomplete." : "";
  const uncounted = work.failed && !unmeasured ? `The work of this edit could not be counted, because the simulated run failed.${was ? ` The ${was} high from before ${was===1 ? "stays" : "stay"} open.` : ""}` : undefined;
  const said = work.text ?? uncounted, counted = said ? " "+said : "";
  if (worth.length) {
    const rules = [...new Set(worth.map(f=>f.rule))];
    return `RoCore: this edit brought in ${worth.length} performance finding${worth.length===1?"":"s"}, ${high} high (${rules.slice(0,4).join(", ")}${rules.length>4?", ...":""}). rocore_guard with session "${session}" shows where.${note}${counted}`;
  }
  return cleared ? `RoCore: the new high-priority findings are gone.${note}${counted}` : said ? `RoCore: ${said}${note}` : undefined;
}

/** Files also change without an edit hook, for example with git. Ask only about what is there now. */
async function again(root: string, session: string, w: Watch, signal?: AbortSignal): Promise<Watch> {
  let high = w.high, load = w.load ?? 0, told = w.told;
  if (high) {
    const d = await guard(root,{source:"folder",session},signal).then(g=>g.data as {added:Finding[];high:number;partial:boolean;changedScope:boolean},()=>null);
    // An incomplete check can't show that a finding is gone.
    if (d && !d.partial && !d.changedScope) { high = d.high; told = d.added.map(key).slice(0,30000); }
  }
  let failed = w.unmeasured;
  if (load) {
    const c = await countAfter(root,session,"",load,signal).catch(()=>null);
    if (c && !c.failed) { load = c.high; failed = undefined; }
  }
  const {unmeasured: _, ...rest} = w;
  return {...rest,told,high,...(w.load===undefined ? {} : {load}),...(failed ? {unmeasured:true} : {})};
}

/** Claude is about to finish. Ask once about what is still open. */
export async function beforeStop(event: unknown, root: string, signal?: AbortSignal) {
  const e = event as Event;
  if (!root || e?.hook_event_name!=="Stop" || e.stop_hook_active===true) return;
  const session = sessionOf(e);
  const stored = await load(root,session);
  if (!stored) return;
  let watch = stored;
  if (watch.session===session && !watch.asked && (watch.high>0 || (watch.load ?? 0)>0)) watch = await again(root,session,watch,signal);
  const open = watch.session===session && (watch.high>0 || (watch.load ?? 0)>0) && !watch.asked;
  if (!open && !watch.studio) { if (watch!==stored) await save(root,session,watch); return; }
  const {studio, ...rest} = watch;
  await save(root,session,{...rest,asked:watch.asked || open});
  return [
    ...(open && watch.load ? [`These edits made the game do much more work in the simulated run (${watch.load} high${watch.unmeasured ? ", counted before the last edit, which could not be counted" : ""}). Call rocore_rehearse, read the code it points to and fix what belongs to this task. If the work is intended, tell the creator what it costs.`] : []),
    ...(open && watch.high ? [`RoCore still sees ${watch.high} high-priority performance finding${watch.high===1?"":"s"} that these edits brought in. Call rocore_guard with session "${session}" and read the code it points to. Fix what belongs to this task. If a finding is wrong or intended, tell the creator why.`] : []),
    ...(studio ? ["Scripts with repeated work changed in Roblox Studio. Call rocore_scan with source studio and check the edited scripts. If Studio can't be reached, tell the creator that this check is missing."] : []),
  ].join(" ");
}

export async function main() {
  const root = process.env.CLAUDE_PROJECT_DIR;
  if (!root || !path.isAbsolute(root) || process.env.ROCORE_GUARD==="off") return;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size<=4_000_000) chunks.push(chunk);
  }
  if (size>4_000_000) return;
  const e = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Event;
  const signal = AbortSignal.timeout(25000);
  // Neither the reference nor the reminder may ever stop an edit or an answer by failing.
  if (e?.hook_event_name==="PreToolUse") { await beforeEdit(e,root,signal).catch(()=>{}); return; }
  if (e?.hook_event_name==="Stop") {
    const reason = await beforeStop(e,root,signal).catch(()=>undefined);
    if (reason) console.log(JSON.stringify({decision:"block",reason}));
    return;
  }
  const message = await afterEdit(e,root,signal);
  if (message) console.log(JSON.stringify({hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:message}}));
}

if (process.argv[1] && realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) {
  const run = (await newest(process.env.CLAUDE_PROJECT_DIR ?? "","hook").catch(()=>null) as {main?: typeof main}|null)?.main ?? main;
  run().catch(()=>console.log(JSON.stringify({hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:"RoCore could not check this edit. Use rocore_guard before reporting a pass."}})));
}
