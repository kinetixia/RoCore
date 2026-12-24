// Runs by itself around edits. It remembers the project before the first edit, reports
// performance findings an edit brought in and asks for a look at them before Claude finishes.
// It never edits code, never opens Studio and never prints project text. Game code runs only in
// the simulator, which has no files and no network.
import * as path from "node:path";
import { realpathSync, promises as fs } from "node:fs";
import { fileURLToPath } from "node:url";
import { DamagedCheckpoint, guard, key, remember } from "./guard.js";
import { isInside, readFileNoFollow, readJson, writeJsonAtomic } from "./util/fsSafe.js";
import { folder, hash, pruneSessions, sessionFile } from "./util/workspace.js";
import { UNDO, undone } from "./util/undone.js";
import { rule } from "./rules.js";
import { countAfter, countBefore, type Count } from "./work.js";
import { enabled } from "./rehearse.js";
import { owe, owed, request, settled, work as playApart } from "./sim/background.js";
import { scriptFile } from "./scan/index.js";
import { newest } from "./updates/manager.js";
import type { Finding } from "./types.js";

interface Event { hook_event_name?: string; session_id?: string; tool_name?: string; stop_hook_active?: boolean; tool_input?: { file_path?: string }; tool_response?: unknown }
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
const OWN = ".rocore", OTHER = ".playermind";
/** After an edit: long enough for a small game, short enough not to be in the way. */
const GLANCE = 2_000;
const sessionOf = (e: Event) => hash(typeof e.session_id === "string" ? e.session_id.slice(0,200) : "").slice(0,16);

async function load(root: string, id: string): Promise<Watch|null> {
  try {
    const w = await readJson<Watch>(path.join(await folder(root,"guard",false),sessionFile("watch",id)),4_000_000);
    return w && typeof w.session==="string" && Array.isArray(w.told) && Number.isSafeInteger(w.high) && (w.load===undefined || Number.isSafeInteger(w.load)) && typeof w.asked==="boolean" ? w : null;
  } catch { return null; }
}
const save = async (root: string, id: string, w: Watch) => writeJsonAtomic(path.join(await folder(root,"guard"),sessionFile("watch",id)),w,false);
const fresh = (session: string): Watch => ({session,told:[],high:0,asked:false});

/** Files at the top of a folder that only a Roblox project has. */
const marked = async (root: string) => (await fs.readdir(root).catch(()=>[] as string[]))
  .some(n=>/^(?:\.rocore|\.playermind|\.rocoreignore|wally\.toml|rokit\.toml|aftman\.toml|foreman\.toml)$|\.project\.json$|\.rbx[ml]x?$/i.test(n));
/** Lua is used outside Roblox too. Leave those projects alone. */
async function roblox(root: string, name: string) {
  if (!/\.lua$/i.test(name) || await marked(root)) return true;
  const text = await readFileNoFollow(path.join(root,name),1_000_000).then(b=>b.toString("utf8"),()=>"");
  return /\bgame\s*:\s*GetService\s*\(|\bscript\.Parent\b|\bInstance\.new\s*\(/.test(text);
}
/** What an edit changed, or what an undo put back, as far as it can matter. */
async function subjects(e: Event, root: string) {
  const files = ["Edit","Write","MultiEdit"].includes(e.tool_name??"") ? [e.tool_input?.file_path] : undone(e,root);
  return (await Promise.all(files.map(f=>subject(f,root)))).filter(n=>n!==undefined);
}
/** The project path of a file whose change can matter, or undefined. */
async function subject(file: unknown, root: string) {
  if (typeof file!=="string" || !file || file.length>4096 || file.includes("\0")) return;
  const full = path.resolve(root,file);
  if (!isInside(root,full)) return;
  const name = path.relative(root,full).split(path.sep).join("/");
  // Folders with a dot belong to tools, such as the map data in .streetsmith.
  if (/(?:^|\/)(?:\.[^/]*|node_modules)\//.test(name)) return;
  if (!scriptFile(name) && !/(?:\.rbx[ml]x|\.project\.json|^\.rocoreignore)$/i.test(name)) return;
  return await roblox(root,name) ? name : undefined;
}

/** The run after an earlier edit has ended by now: keep its counts and what is to be said about them. */
async function late(root: string, session: string, wait: number, signal?: AbortSignal): Promise<string|undefined> {
  const o = await owed(root,OWN,session), watch = await load(root,session);
  if (!o.open || !watch || !await settled(root,OWN,OTHER,session,wait)) return o.text;
  const was = watch.load ?? 0, c: Count = await countAfter(root,session,o.files,was,signal).catch(()=>({high:was,failed:true as const}));
  const {unmeasured, ...rest} = watch;
  await save(root,session,{...rest,load:c.high,asked:watch.asked && c.high<=was && watch.high+c.high>0,...(c.failed ? {unmeasured:true} : {})});
  const text = [o.text,c.text ?? (c.failed && !unmeasured ? lost(was) : undefined)].filter(Boolean).join(" ").slice(-3500);
  await owe(root,OWN,session,{files:[],open:false,...(text ? {text} : {}),...(o.told ? {told:true} : {})});
  return text || undefined;
}
const lost = (was: number) => `The work of this edit could not be counted, because the simulated run failed.${was ? ` The ${was} high from before ${was===1 ? "stays" : "stay"} open.` : ""}`;

/**
 * Before the first edit of a session, keep a reference to compare with. With `entry`, the file of
 * this hook, the game is played in a process of its own and the edit doesn't wait for it.
 */
export async function beforeEdit(event: unknown, root: string, signal?: AbortSignal, entry?: string) {
  const e = event as Event;
  if (!root || e?.hook_event_name!=="PreToolUse") return;
  // Before an undo nobody knows yet which files it will touch.
  if (!(UNDO.test(e.tool_name??"") ? await marked(root) : (await subjects(e,root)).length)) return;
  const session = sessionOf(e);
  if ((await load(root,session))?.session===session) {
    // This is the last moment at which the game still is what the edit before this one made of it.
    if (entry && enabled()) await late(root,session,0,signal);
    return;
  }
  await pruneSessions(root).catch(()=>{});
  await remember(root,session,undefined,signal);
  await save(root,session,fresh(session));
  if (!entry || !enabled() || await request(entry,root,OWN,OTHER,"before",session)) await countBefore(root,session,signal);
}

export async function afterEdit(event: unknown, root: string, signal?: AbortSignal, entry?: string) {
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
  const names = await subjects(e,root);
  if (!names.length) return;
  if (watch?.session!==session) {
    await remember(root,session,names,signal);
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
  const apart = !!entry && enabled(), o = apart ? await owed(root,OWN,session) : {files:[],open:false};
  const files = [...new Set([...o.files,...names])];
  const waiting = apart && !await request(entry,root,OWN,OTHER,"after",session).catch(()=>true) && !await settled(root,OWN,OTHER,session,GLANCE);
  const work: Count = waiting ? {high:was,...(watch.unmeasured ? {failed:true as const} : {})} : await countAfter(root,session,files,was,signal).catch(()=>({high:was,failed:true as const}));
  if (apart) await owe(root,OWN,session,{files:waiting ? files : [],open:waiting,...(o.told || waiting ? {told:true} : {})});
  const incomplete = (d.partial || d.changedScope) && !watch.partial;
  const {unmeasured, ...rest} = watch;
  await save(root,session,{...rest,told:keys.slice(0,30000),high:d.high,load:work.high,asked:watch.asked && !high && work.high<=was && d.high+work.high>0,...(d.partial || d.changedScope ? {partial:true} : {}),...(work.failed ? {unmeasured:true} : {})});
  const note = incomplete ? " Some files could not be compared, so this check is incomplete." : "";
  const uncounted = work.failed && !unmeasured ? lost(was) : undefined;
  const soon = waiting && !o.told ? "The work of this edit is being counted in the background. The result comes after a later edit, or before you finish." : undefined;
  const said = [o.text,work.text ?? uncounted ?? soon].filter(Boolean).join(" "), counted = said ? " "+said : "";
  if (worth.length) {
    const rules = [...new Set(worth.map(f=>f.rule))];
    return `rocore: this edit brought in ${worth.length} performance finding${worth.length===1?"":"s"}, ${high} high (${rules.slice(0,4).join(", ")}${rules.length>4?", ...":""}). rocore_guard with session "${session}" shows where.${note}${counted}`;
  }
  return cleared ? `rocore: the new high-priority findings are gone.${note}${counted}` : said ? `rocore: ${said}${note}` : undefined;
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
    const c = await countAfter(root,session,[],load,signal).catch(()=>null);
    if (c && !c.failed) { load = c.high; failed = undefined; }
  }
  const {unmeasured: _, ...rest} = w;
  return {...rest,told,high,...(w.load===undefined ? {} : {load}),...(failed ? {unmeasured:true} : {})};
}

/** Claude is about to finish. Ask once about what is still open. */
export async function beforeStop(event: unknown, root: string, signal?: AbortSignal, apart=false) {
  const e = event as Event;
  if (!root || e?.hook_event_name!=="Stop" || e.stop_hook_active===true) return;
  const session = sessionOf(e);
  const text = apart && enabled() ? await late(root,session,28_000,signal).catch(()=>undefined) : undefined;
  const stored = await load(root,session);
  if (!stored) return;
  const o = apart && enabled() ? await owed(root,OWN,session) : undefined;
  if (o?.text) await owe(root,OWN,session,{files:o.files,open:o.open,...(o.told ? {told:true} : {})});
  // Only what got worse is worth another round.
  const news = [...(text && /new: |\(\+|times as much|cut short|could not/.test(text) ? [`rocore: ${text}`] : []),
    ...(o?.open ? ["The work of the last edit is still being counted. Call rocore_rehearse before you report that it is fast enough."] : [])];
  let watch = stored;
  if (watch.session===session && !watch.asked && (watch.high>0 || (watch.load ?? 0)>0)) watch = await again(root,session,watch,signal);
  const open = watch.session===session && (watch.high>0 || (watch.load ?? 0)>0) && !watch.asked;
  if (!open && !watch.studio) { if (watch!==stored) await save(root,session,watch); return news.join(" ") || undefined; }
  const {studio, ...rest} = watch;
  await save(root,session,{...rest,asked:watch.asked || open});
  return [
    ...news,
    ...(open && watch.load ? [`These edits made the game do much more work in the simulated run (${watch.load} high${watch.unmeasured ? ", counted before the last edit, which could not be counted" : ""}). Call rocore_rehearse, read the code it points to and fix what belongs to this task. If the work is intended, tell the creator what it costs.`] : []),
    ...(open && watch.high ? [`rocore still sees ${watch.high} high-priority performance finding${watch.high===1?"":"s"} that these edits brought in. Call rocore_guard with session "${session}" and read the code it points to. Fix what belongs to this task. If a finding is wrong or intended, tell the creator why.`] : []),
    ...(studio ? ["Scripts with repeated work changed in Roblox Studio. Call rocore_scan with source studio and check the edited scripts. If Studio can't be reached, tell the creator that this check is missing."] : []),
  ].join(" ");
}

export async function main() {
  const root = process.env.CLAUDE_PROJECT_DIR;
  if (!root || !path.isAbsolute(root) || process.env.ROCORE_GUARD==="off") return;
  const chunks: Buffer[] = [];
  if (process.argv[2]==="--background") {
    for await (const chunk of process.stdin) chunks.push(chunk);
    return playApart(Buffer.concat(chunks).toString("utf8"),OWN,OTHER,(job,signal)=>countBefore(job.root,job.session,signal,job.world)).catch(()=>{});
  }
  let size = 0;
  for await (const chunk of process.stdin) {
    size += chunk.length;
    if (size<=4_000_000) chunks.push(chunk);
  }
  if (size>4_000_000) return;
  const e = JSON.parse(Buffer.concat(chunks).toString("utf8")) as Event;
  const signal = AbortSignal.timeout(e?.hook_event_name==="Stop" ? 40_000 : 25_000), entry = fileURLToPath(import.meta.url);
  // Neither the reference nor the reminder may ever stop an edit or an answer by failing.
  if (e?.hook_event_name==="PreToolUse") { await beforeEdit(e,root,signal,entry).catch(()=>{}); return; }
  if (e?.hook_event_name==="Stop") {
    const reason = await beforeStop(e,root,signal,true).catch(()=>undefined);
    if (reason) console.log(JSON.stringify({decision:"block",reason}));
    return;
  }
  const message = await afterEdit(e,root,signal,entry);
  if (message) console.log(JSON.stringify({hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:message}}));
}

if (process.argv[1] && realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) {
  const run = (await newest(process.env.CLAUDE_PROJECT_DIR ?? "","hook").catch(()=>null) as {main?: typeof main}|null)?.main ?? main;
  run().catch(e=>console.log(JSON.stringify({hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:e instanceof DamagedCheckpoint ? "rocore could not check this edit. "+e.message : "rocore could not check this edit. Use rocore_guard before reporting a pass."}})));
}
