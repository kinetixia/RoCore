// Runs the game's own code in the simulated Roblox and counts what it does while a player stands
// still, waits, dies, leaves and comes back. It needs no Studio. The counts say which code is busy
// and whether an edit made it busier. They are not milliseconds.
import * as path from "node:path";
import { session } from "./studio/project.js";
import { coverage, limits, rehearse, story, type Rehearsal } from "./sim/index.js";
import { growth, short } from "./sim/deeds.js";
import { placeOf, sources, type Place } from "./sim/judge.js";
import { looseWorld, PlaceError, readWorld, type World } from "./sim/place.js";
import type { Cost } from "./sim/run.js";
import { folder, hash, label, saveReport } from "./util/workspace.js";
import { render } from "./report.js";
import type { Domain, Result, Severity } from "./types.js";

export type LoadKind = "frame" | "spike" | "walk" | "create" | "traffic" | "path" | "tween" | "saves" | "leak"|"changes" | "players" | "action";
export interface Load {
  kind: LoadKind;
  /** Survives edits above the line. */
  key: string;
  severity: Severity;
  domain: Domain;
  side: "client" | "server";
  at: Place;
  title: string;
  fix: string;
}
export interface Callback {
  key: string;
  side: "client" | "server";
  at: Place;
  what: string;
  /** Average units in one frame, also for work that doesn't come every frame. */
  perFrame: number;
  perRun: number;
  most: number;
  /** Seconds between rounds of slower work. */
  every?: number;
}
/** What one use of a button, prompt or key sets off, without what runs anyway. */
export interface Action { name: string; kind: string; server: number; client: number; made: number; sent: number; bytes: number; saves: number; at: Place }
export interface Work {
  /** Average units per frame. */
  client: number;
  server: number;
  callbacks: Callback[];
  loads: Load[];
  /** The costliest first. */
  actions: Action[];
  /** Calls per second at a place, by "script:line". */
  calls: Map<string,{what:string; perSecond:number; items:number}>;
}
export const LABELS: Record<LoadKind,string> = {
  frame:"heavy frame callback", spike:"regular spike", walk:"repeated search", create:"steady stream of new instances",
  traffic:"busy remote", path:"repeated path search", tween:"steady stream of tweens", leak:"leak", changes:"steady property changes", saves:"too many saves", players:"work that outgrows the number of players", action:"costly action",
};
const FRAME = /^(?:event (?:RenderStepped|Heartbeat|Stepped|PreRender|PreAnimation|PreSimulation|PostSimulation)$|render step )/;
export const number = (n: number) => n.toLocaleString("en-US",{maximumFractionDigits:n<10 ? 1 : 0});
const seconds = (n: number) => `${Number(n.toFixed(n<2 ? 2 : 1))} s`;
/** Where the limits lie is a rule of thumb. Nobody measured them on devices. */
const limit = { frame:[5_000,30_000], spike:[20_000,150_000], walk:[6_000,60_000], create:[5,60], traffic:[20,60], bytes:[5_000,50_000], path:[4,20], tween:[30,120], changes:[40,600], made:[80,400], message:[20_000,150_000] } as const;
/** A full server of a common size. */
const FULL = 30;
const over = (n: number, [medium, high]: readonly [number,number]): Severity | undefined => n>=high ? "high" : n>=medium ? "medium" : undefined;

/** Turn the counts of a run into places, rates and what stands out. */
export function measure({raw, world, problems}: Pick<Rehearsal,"raw"|"world"|"problems">): Work {
  const text = sources(world);
  const spot = (where: string): Place => {
    const m = /^(.*):(\d+)$/.exec(where);
    return m ? placeOf(world,m[1]!,Number(m[2])) : placeOf(world,where,1);
  };
  const keyOf = (kind: string, at: Place, side: string) => hash([kind,side,at.script,text.get(at.script)?.[at.line-1]?.trim() ?? ""].join("|")).slice(0,24);
  const callbacks: Callback[] = [], loads: Load[] = [], calls: Work["calls"] = new Map();
  const total = {client:0, server:0};
  const add = (l: Omit<Load,"key">, id="") => {
    const key = keyOf(l.kind+id,l.at,l.side);
    if (!loads.some(x=>x.key===key)) loads.push({...l,key});
  };
  const m = raw.measure;
  const sideOf = (s: string) => s==="client" ? "client" as const : "server" as const;
  const everyFrame = (c: Cost) => FRAME.test(c.kind ?? "") || !!m && c.runs>=m.frames/2;
  const period = (c: Cost) => c.runs>1 && c.last>c.first ? (c.last-c.first)/(c.runs-1) : undefined;
  const name = (c: Cost) => FRAME.test(c.kind ?? "") ? c.kind!.replace(/^event /,"") : c.wait ? "loop" : (c.kind ?? "work").replace(/^event =/,"change of ").replace(/^event /,"");
  if (m) for (const [where,c] of Object.entries(m.cost)) {
    if (where==="?") continue;
    const side = sideOf(c.side), at = spot(c.wait && !FRAME.test(c.kind ?? "") ? c.wait : where), perFrame = c.steps/m.frames;
    total[side] += perFrame;
    const steady = everyFrame(c), every = steady ? undefined : period(c);
    callbacks.push({key:keyOf(c.kind ?? "",at,side),side,at,what:name(c),perFrame,perRun:c.steps/c.runs,most:c.most,...(every ? {every} : {})});
    const severity = steady ? over(perFrame,limit.frame) : undefined;
    if (severity) add({kind:"frame",severity,domain:"cpu",side,at,title:`${number(perFrame)} units of work in every frame, started by ${name(c)}${c.runs>=1.5*m.frames ? ` on ${Math.round(c.runs/m.frames)} connections` : ""}`,
      fix:"Look at what grows here, usually a loop over many objects. Keep a list that events update, skip what is far away or hidden, and leave out what didn't change."});
  }
  // Seen only while waiting: their share of a frame follows from the pace.
  for (const [where,c] of Object.entries(raw.slow ?? {})) {
    const every = period(c), side = sideOf(c.side), at = spot(c.wait ?? where), key = keyOf(c.kind ?? "",at,side);
    if (!every || where==="?" || everyFrame(c)) continue;
    const known = callbacks.find(x=>x.key===key);
    if (known) known.every ??= every;
    else callbacks.push({key,side,at,what:name(c),perFrame:c.steps/c.runs/every/60,perRun:c.steps/c.runs,most:c.most,every});
  }
  for (const [where,c] of [...Object.entries(raw.slow ?? {}),...Object.entries(m?.cost ?? {})]) {
    const every = period(c);
    const severity = where!=="?" && every && every>=.15 && !everyFrame(c) ? over(c.most,limit.spike) : undefined;
    if (severity) add({kind:"spike",severity,domain:"cpu",side:sideOf(c.side),at:spot(c.wait ?? where),title:`${number(c.most)} units of work in one frame, about every ${seconds(every!)}`,
      fix:"Spread the round over several frames, for example a part of the list per frame, or let events keep the result up to date."});
  }
  if (m) for (const [id,c] of Object.entries(m.calls)) {
    const [side="",what="",where=""] = id.split("|");
    if (!where || where==="?") continue;
    const perSecond = c.calls/m.seconds, items = c.items/m.seconds, at = spot(where);
    calls.set(where,{what,perSecond,items});
    const base = {side:sideOf(side),at};
    let s: Severity | undefined;
    if (/^(?:GetDescendants|GetChildren|GetTagged|FindFirstChild \(recursive\))$/.test(what) && (s=over(items,limit.walk))) add({...base,kind:"walk",severity:s,domain:"cpu",
      title:`${what} goes through ${number(items)} instances per second`,fix:"Search once, then keep the list current with ChildAdded, ChildRemoved or CollectionService signals."});
    if (/^(?:Instance\.new|Clone)$/.test(what) && (s=over(perSecond,limit.create))) add({...base,kind:"create",severity:s,domain:"memory",
      title:`${what} makes ${number(perSecond)} instances per second while the player stands still`,fix:"Reuse instances from a pool, or create them only when something changes."});
    if (what==="Path:ComputeAsync" && (s=over(perSecond,limit.path))) add({...base,kind:"path",severity:s,domain:"cpu",
      title:`${number(perSecond)} path searches per second`,fix:"Search again only when the goal moved or the path is blocked, and one at a time per character."});
    if (what==="TweenService:Create" && (s=over(perSecond,limit.tween))) add({...base,kind:"tween",severity:s,domain:"render",
      title:`${number(perSecond)} new tweens per second`,fix:"Keep one tween per object and start it again only when its goal changes."});
  }
  if (m) for (const [id,t] of Object.entries(m.traffic)) {
    const [way="",remote="",where=""] = id.split("|");
    if (!where || where==="?") continue;
    const rate = t.calls/m.seconds, bytes = t.bytes/m.seconds, loose = t.class==="UnreliableRemoteEvent";
    // Lost messages are fine on an unreliable remote, so only its size counts.
    const s = [loose ? undefined : over(rate,limit.traffic),over(bytes,limit.bytes)].sort((a,b)=>Number(b==="high")-Number(a==="high") || Number(!!b)-Number(!!a))[0];
    if (s) add({kind:"traffic",severity:s,domain:"network",side:way==="up" ? "client" : "server",at:spot(where),
      title:`${remote.split(".").at(-1)} sends ${number(rate)} messages per second, about ${number(bytes/1000)} kB, with one player who stands still`,
      fix:"Send only what changed, a few times per second. For values that the next message replaces anyway, use an UnreliableRemoteEvent."},remote);
  }
  if (m) for (const [where,c] of Object.entries(m.changes ?? {})) {
    const rate = c.n/m.seconds, s = over(rate,limit.changes);
    if (s) add({kind:"changes",severity:s,domain:"network",side:"server",at:spot(where),
      title:`The server changes ${label(c.what)} ${number(rate)} times per second, and every change goes to every player`,
      fix:"Change it only when the value really differs, a few times per second at most. Let clients do movement and effects that nobody has to trust."});
  }
  // Roblox allows a server 60 writes per minute and 40 more for every player.
  for (const [where,n] of Object.entries(raw.writes ?? {})) {
    const perMinute = n*.6;
    if (where!=="?" && perMinute>20) add({kind:"saves",severity:perMinute>40 ? "high" : "medium",domain:"storage",side:"server",at:spot(where),
      title:`${number(perMinute)} data store writes per minute for one player who stands still`,
      fix:"Save when the player leaves, when the server closes and every minute or two. Roblox allows a server 60 writes per minute plus 40 per player and drops what comes on top."});
  }
  // Two and six players stood still. The rest is the curve through these two points.
  for (const g of growth(raw.crowd)) {
    const [a,b] = g.players, full = g.many*(FULL/b)**g.power, side = sideOf(g.side), steep = g.power>=1.35, at = spot(g.wait && !FRAME.test(g.kind ?? "") ? g.wait : g.where);
    if (g.what==="bytes") {
      const s = steep ? over(full/FULL,limit.bytes) : undefined;
      if (s) add({kind:"players",severity:s,domain:"network",side:"server",at:spot(g.where),
        title:`${g.kind!.split(".").at(-1)} sends ${number(g.few/1000)} kB per second with ${a} players and ${number(g.many/1000)} kB with ${b}. With ${FULL} that is about ${number(full/1000)} kB`,
        fix:"Every player gets something about every other player. Send only what changed, send the list less often, or give each player only what is near."},"bytes "+g.kind);
      continue;
    }
    const frame = full/60, round = (g.round ?? 0)*(FULL/b)**g.power, steady = FRAME.test(g.kind ?? "");
    const s = steep ? [over(frame,limit.frame),steady ? undefined : over(round,limit.spike)].sort((x,y)=>Number(y==="high")-Number(x==="high") || Number(!!y)-Number(!!x))[0]
      : side==="server" && g.power>.7 && frame>=limit.frame[1] ? "medium" : undefined;
    if (!s || loads.some(l=>l.at.file===at.file && l.at.line===at.line && l.severity==="high")) continue;
    add({kind:"players",severity:s,domain:"cpu",side,at,
      title:`${steep ? `The work grows ${g.power>1.7 ? "with the square of the players" : "faster than the number of players"}` : "The work grows with every player"}: ${number(g.few/60)} units per frame with ${a}, ${number(g.many/60)} with ${b}, about ${number(frame)} with ${FULL}`,
      fix:steep ? "Every player goes through every other player here. Go through the list once and keep the result, look only at who is near, or do a few players per frame." : "Do a few players per frame, or let events keep the result up to date."});
  }
  const actions: Action[] = [];
  for (const d of raw.deeds ?? []) {
    const c = d.work;
    if (!c) continue;
    const {at: from, ...rest} = c, name = short(d.name), at = spot(d.server ?? d.at);
    actions.push({name,kind:d.kind,...rest,at});
    const tell = (what: string, severity: Severity|undefined, domain: Domain, side: "client"|"server", title: string, fix: string) => {
      if (severity) add({kind:"action",severity,domain,side,at:from?.[what] && from[what]!=="?" ? spot(from[what]!) : at,title,fix},what);
    };
    const one = `One use of ${name}`;
    const heavier = c.server>=c.client ? "server" as const : "client" as const, units = Math.max(c.server,c.client);
    tell("steps",over(units,limit.spike),"cpu",heavier,`${one} sets off ${number(units)} units of work on the ${heavier}`,"Do it in parts over several frames, or look only at what this action is about.");
    tell("made",over(c.made,limit.made),"memory","server",`${one} makes ${number(c.made)} instances`,"Make them once and use them again, or change the ones that are there instead of building everything anew.");
    tell("bytes",over(c.bytes,limit.message),"network","server",`${one} makes the server send ${number(c.bytes/1000)} kB with two or three players`,"Send only what this action changed, and only to the players who need it.");
    tell("saves",c.saves>=3 ? "medium" : undefined,"storage","server",`${one} writes ${number(c.saves)} times to a data store`,"Change the data in memory and save it once, when the player leaves and every minute or two.");
  }
  actions.sort((a,b)=>b.server+b.client+b.made*200+b.bytes-(a.server+a.client+a.made*200+a.bytes));
  for (const p of problems) if (p.kind==="leak" && p.at) loads.push({kind:"leak",key:p.key,severity:p.severity==="low" ? "low" : "medium",domain:"memory",side:p.side,at:p.at,title:p.title,fix:p.fix});
  const rank = {high:0,medium:1,low:2};
  callbacks.sort((a,b)=>b.perFrame-a.perFrame);
  loads.sort((a,b)=>rank[a.severity]-rank[b.severity] || a.kind.localeCompare(b.kind) || a.key.localeCompare(b.key));
  return {...total,callbacks,loads,actions,calls};
}

export interface Ask { world?: World; fresh?: boolean; saved?: boolean; place?: string; source?: "folder"|"studio"; seconds?: number }
export const enabled = () => process.env.ROCORE_REHEARSAL!=="off";
/** Play the project, or read the finished run of the same code, also one that playermind played. */
export async function play(root: string, o: Ask={}, signal?: AbortSignal): Promise<Rehearsal|null> {
  let world = o.world;
  if (!world && o.source==="studio") {
    const scripts = session(root).code?.scripts;
    if (!scripts?.length) return null;
    world = looseWorld(scripts.flatMap(s=>s.text===undefined || s.disabled ? [] : [{path:s.instancePath,side:s.side,text:s.text,file:s.path}]));
  }
  world ??= await readWorld(path.resolve(root),o.place);
  if (!world.scripts) return null;
  // Checks that .rocore is a real folder before anything is written.
  await folder(root,"guard");
  return rehearse(path.resolve(root),".rocore",".playermind",{seconds:o.seconds ?? 45,...(o.fresh ? {fresh:true} : {}),...(o.saved ? {saved:true} : {}),world,...(signal ? {signal} : {})});
}

const costs = (a: Action) => a.server+a.client>=500 || a.made>=10 || a.bytes>=500 || a.saves>0;
const bill = (a: Action) => [`${number(a.server)} units on the server`,...(a.client>=100 ? [`${number(a.client)} on the client`] : []),...(a.made ? [`${number(a.made)} new instance${a.made===1 ? "" : "s"}`] : []),
  ...(a.bytes ? [`${number(a.bytes)} bytes sent`] : []),...(a.saves ? [`${number(a.saves)} save${a.saves===1 ? "" : "s"}`] : [])].join(", ");
export const atText = (p: Place) => label(`${p.file}:${p.line}`) + (/\.rbx[lm]x?$/i.test(p.file) ? ` (${label(p.script)})` : "");
export const UNIT = "A unit is one round of a loop or one function call, also inside the simulated Roblox. Units compare code with code. They are not milliseconds.";
/** The busiest work in a few lines. */
export function busiest(w: Work, most: number): string[] {
  const all = w.client+w.server;
  return w.callbacks.filter(c=>c.perFrame>=1).slice(0,most).map(c=>
    `- ${number(c.perFrame)} per frame (${Math.round(100*c.perFrame/all)}%) · ${c.side} · ${atText(c.at)} · ${label(c.what)}${c.every ? ` about every ${seconds(c.every)}, up to ${number(c.most)} at once` : ""}`);
}
export async function rehearsal(root: string, o: Ask & {report?: boolean}={}, signal?: AbortSignal): Promise<Result> {
  let r: Rehearsal|null;
  try { r = await play(root,o,signal); }
  catch (e) { if (e instanceof PlaceError) throw new Error(e.message); throw e; }
  if (!r) throw new Error(o.source==="studio" ? "Read the open place first with rocore_scan and source studio." : "There are no scripts to run.");
  const w = measure(r), {raw, world} = r;
  const broken = r.problems.filter(p=>(p.kind==="syntax" || p.kind==="error") && p.certainty!=="possible");
  const report = o.report ? await saveReport(root,render(undefined,undefined,undefined,undefined,undefined,{work:w,story:story(raw)})) : undefined;
  const notes = limits(raw,world);
  return {
    text:[
      `Rehearsal · client ${number(w.client)} and server ${number(w.server)} units per frame · ${w.loads.length} thing${w.loads.length===1 ? "" : "s"} to look at`,
      `${story(raw)} ${coverage(raw).percent}% of the code lines ran.${r.reused ? " Same code as in the last run, so its result is shown." : ""}`,
      ...(broken.length ? [`${broken.length} script error${broken.length===1 ? "" : "s"} stopped part of the game, so this is less work than there really is. First: ${atText(broken[0]!.at ?? {file:"unknown",line:1,script:""})}`] : []),
      ...(w.loads.length ? ["What stands out"] : ["Nothing stands out."]),
      ...w.loads.slice(0,12).flatMap(l=>[`- ${l.severity} · ${l.side} · ${atText(l.at)} · ${label(l.title)}`,`  ${l.fix}`]),
      ...(w.loads.length>12 ? [`${w.loads.length-12} more in the JSON output.`] : []),
      ...(w.callbacks.length ? ["Busiest code while a player stands still",...busiest(w,8)] : []),
      ...(w.actions.some(costs) ? ["Costliest actions, each used once",...w.actions.filter(costs).slice(0,5).map(a=>`- ${label(a.name)} · ${atText(a.at)} · ${bill(a)}`)] : []),
      UNIT,
      "Rendering, physics and the engine's own work are not in these numbers. Time them with rocore_studio.",
      ...notes.map(n=>label(n)),
      ...(report ? ["Saved "+report] : []),
    ].join("\n"),
    data:{client:w.client,server:w.server,loads:w.loads,callbacks:w.callbacks.slice(0,200),actions:w.actions.slice(0,100),problems:broken.length,coverage:coverage(raw).percent,reused:r.reused,limits:notes,report},
  };
}
