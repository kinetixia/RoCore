// rocore_studio: name the open place and measure frame timing in a running playtest.
import * as path from "node:path";
import { atText, enabled, measure as countWork, number, play } from "../rehearse.js";
import { promises as fs } from "node:fs";
import { probe, parseCapture, profile, profileText, type Capture } from "../profile.js";
import { folder, label } from "../util/workspace.js";
import { isInside, readJson, writeJsonAtomic } from "../util/fsSafe.js";
import type { Result } from "../types.js";
import { StudioError } from "./client.js";
import { matchProject } from "./detect.js";
import { deviceOf, type Facts, type Studio } from "./session.js";
import { choose, readProject, withStudio } from "./project.js";
import { matchTimers, timerText } from "../rhythm.js";
import type { Timer } from "../types.js";

export const actions = ["detect","measure"] as const;
export interface StudioArgs { action?: string; side?: string; place?: string; target?: number; seconds?: number }

export async function studio(root: string, a: StudioArgs = {}, signal?: AbortSignal): Promise<Result> {
  const { action = "detect", side = "client", target = 60 } = a;
  if (!actions.some(x => x === action)) throw new Error("Choose detect or measure.");
  if (action === "detect") {
    if (a.side !== undefined || a.target !== undefined || a.seconds !== undefined) throw new Error("Use side, target and seconds with measure.");
    return detect(root, a.place, signal);
  }
  if (side !== "client" && side !== "server") throw new Error("Choose client or server.");
  if (!Number.isInteger(target) || target < 15 || target > 240) throw new Error("Choose an integer target from 15 to 240.");
  return measure(root, side, target, a.seconds ?? 12, a.place, signal);
}

async function detect(root: string, wanted?: string, signal?: AbortSignal): Promise<Result> {
  return withStudio(async s => {
    const { choice, local, lists } = await choose(s, root, wanted, signal);
    const { id, name, placeId } = choice.studio;
    const state = await s.state(id);
    const list = lists.get(id) ?? await s.list(id);
    const match = matchProject(local, list);
    const lines = [
      `Studio · ${name}${placeId ? ` (place ${placeId})` : ""} · studio_id ${id}`,
      `${choice.reason} · ${choice.open} open · ${state.playing === null ? "play state unknown" : state.playing ? "playing" : "not playing"} · ${list.scripts.length} scripts`,
      match.compared ? `Folder vs Studio · ${match.same} of ${match.compared} shared scripts identical · ${match.onlyLocal} only in the folder · ${match.onlyStudio} only in Studio`
        : "No shared scripts with the folder. Scan with source studio to review this place without exporting it.",
      ...match.different.slice(0,8).map(f => "- differs · " + f),
      ...(match.different.length ? ["Sync before measuring. Otherwise the timing belongs to other code than the scan."] : []),
    ];
    return { text: lines.join("\n"), data: { studioId: id, name, placeId: placeId ?? null, reason: choice.reason, open: choice.open, playing: state.playing, scripts: list.scripts.length, codeRevision: list.revision, match } };
  }, signal);
}

interface Playtest { runId: string; device: string; players: number; codeRevision?: string }
/** The live run that PlayerMind has open in this project. Anything unexpected counts as none. */
export async function activePlaytest(root: string): Promise<Playtest | null> {
  const base = await fs.realpath(root);
  const dir = path.join(base, ".playermind");
  const st = await fs.lstat(dir).catch(() => null);
  if (!st?.isDirectory() || st.isSymbolicLink() || !isInside(base, await fs.realpath(dir))) return null;
  const p = await readJson<Record<string,unknown>>(path.join(dir, "playtest.json"), 100_000).catch(() => null);
  if (!p || typeof p !== "object" || p.v !== 1 || typeof p.runId !== "string" || !/^run-[A-Za-z0-9-]{1,80}$/.test(p.runId) ||
    typeof p.device !== "string" || !["desktop","phone","tablet","gamepad"].includes(p.device) || !Number.isInteger(p.players) || typeof p.startedAt !== "string") return null;
  // An abandoned run must not collect timing days later.
  const age = Date.now() - Date.parse(p.startedAt);
  if (!(age > -60_000 && age < 12*3_600_000)) return null;
  return { runId: p.runId, device: p.device, players: p.players as number, ...(typeof p.codeRevision === "string" && /^[a-f0-9]{64}$/.test(p.codeRevision) ? { codeRevision: p.codeRevision } : {}) };
}

const tag = (s: string) => s.normalize("NFKD").replace(/[^\w.-]+/g, "-").replace(/^-+|-+$/g, "").slice(0,48) || "place";

async function sample(s: Studio, id: string, side: "client" | "server", seconds: number): Promise<Capture> {
  for (let attempt = 0; ; attempt++) {
    try {
      return parseCapture(await s.data(id, side === "client" ? "Client" : "Server", probe(side, seconds)));
    } catch (e) {
      // Loading or a lost window focus can stretch one interval past the limit.
      if (attempt || (e instanceof StudioError && !/Invalid interval|Viewport changed/i.test(e.message))) throw e;
    }
  }
}

async function measure(root: string, side: "client" | "server", target: number, length: number, wanted?: string, signal?: AbortSignal): Promise<Result> {
  probe(side, length);
  const run = await activePlaytest(root);
  const got = await withStudio(async s => {
    const { choice, lists } = await choose(s, root, wanted, signal);
    const { id, name } = choice.studio;
    const state = await s.state(id);
    if (state.playing === false) throw new StudioError(`"${name}" is not playing. Start the playtest, reach the moment you want to measure and try again.`);
    const missing: string[] = [];
    const optional = async <T>(what: string, work: () => Promise<T>): Promise<T | undefined> => {
      try { return await work(); } catch (e) {
        if (!(e instanceof StudioError)) throw e;
        missing.push(what);
        return undefined;
      }
    };
    const server = await optional("server facts", () => s.facts(id, "Server"));
    const client = await optional("client facts", () => s.facts(id, "Client"));
    const list = await optional("code revision", async () => lists.get(id) ?? await s.list(id));
    return { name, server, client, revision: list?.revision, missing, capture: await sample(s, id, side, length) };
  }, signal);
  const { capture, server, client } = got;
  const players = Math.max(server?.players ?? 0, client?.players ?? 0);
  const device = client ? deviceOf(client as Facts) : "unknown";
  if (got.revision) capture.revision = got.revision;
  if (server?.instances !== undefined && client) capture.conditions = { scene: tag(got.name), device, settings: client.quality ? "quality-" + client.quality : "quality-auto", players, instances: server.instances };
  parseCapture(capture);
  const at = new Date();
  const file = `studio-${side}-${at.toISOString().replace(/\D/g, "")}.json`;
  signal?.throwIfAborted();
  await fs.writeFile(path.join(await folder(root, "imports"), file), JSON.stringify(capture), { flag: "wx", mode: 0o600 });
  const result = await profile(root, { capture, target });
  const { rate, p50, p95, p99, worst, budget, hitches, overPct, count, seconds, within } = result.a;
  const lines = [`Measured "${label(got.name)}" · ${side} · ${device} · ${players} player(s)${server?.instances === undefined ? "" : ` · ${server.instances} instances`}`, profileText(result), "Saved .rocore/imports/" + file];
  if (got.missing.length) lines.push("Not read · " + got.missing.join(", ") + ". Later comparisons are less certain.");
  // Look for the loop behind a regular spike while the running code is still the same.
  const beat = result.a.rhythm;
  let cause: Timer | undefined;
  const scan = beat || (hitches && length < 30) ? await readProject(root, {}, signal).catch(e => { if (signal?.aborted) throw e; return undefined; }) : undefined;
  if (beat) {
    const fits = matchTimers(beat, scan?.review.timers ?? [], side);
    cause = fits[0];
    lines.push(...(fits.length ? ["Loops that can run at that interval", ...fits.slice(0,3).map(t => "- " + timerText(t)), "The match is by time only. Change the wait in a test copy and measure again to confirm."]
      : ["No loop with that interval was found in the code. Check plugins, bought models and timers built from other values."]));
  } else {
    // Four spikes make a beat. A slow loop needs a longer recording for that.
    const slow = scan?.review.timers?.filter(t => t.work.length && t.every * 4.3 > length && t.every * 4.3 <= 30) ?? [];
    if (slow.length) lines.push(`${slow.length === 1 ? "A loop waits" : slow.length + " loops wait"} too long to show a beat in ${length} s, such as ${timerText(slow[0]!)}. Record again with seconds: 30 before ruling it out.`);
  }
  // Running the code shows the real pace of a loop, also when its wait comes from a setting.
  if (!cause && (beat || hitches) && enabled()) {
    const counted = await play(root,{seconds:15},signal).then(r=>r && countWork(r),()=>null);
    signal?.throwIfAborted();
    const loops = counted?.callbacks.filter(c=>c.side===side && c.every && c.most>=5000 && (!beat || Math.abs(c.every*1000-beat.periodMs)<=.1*beat.periodMs)).sort((a,b)=>b.most-a.most) ?? [];
    if (loops.length) lines.push(beat ? "Loops that kept that pace in a simulated run of the code" : "Loops that do a lot at once in a simulated run of the code",
      ...loops.slice(0,3).map(c=>`- ${atText(c.at)} · about every ${Number(c.every!.toFixed(1))} s, up to ${number(c.most)} units of work at once`));
  }
  if (run) {
    await writeJsonAtomic(path.join(await folder(root, "playtests"), `${run.runId}-${side}.json`), { v: 1, runId: run.runId, side, capture: file, ...(got.revision ? { codeRevision: got.revision } : {}),
      measuredAt: at.toISOString(), conditions: { device, players }, summary: { rate, p50, p95, p99, worst, budget, hitches, overPct, count, seconds, within },
      ...(beat ? { rhythm: { periodMs: beat.periodMs, extraMs: beat.extraMs, hits: beat.hits, beats: beat.beats, ...(cause ? { file: cause.file, line: cause.line, every: cause.every } : {}) } } : {}) });
    lines.push(`Added to PlayerMind run ${run.runId}.`);
    if (run.codeRevision && got.revision && run.codeRevision !== got.revision) lines.push("Studio runs other code than this run started with. PlayerMind will not count the timing as evidence.");
    if (side === "client" && run.device !== device) lines.push(`The run expects a ${run.device} client. This one is ${device}.`);
  }
  lines.push(within ? "Repeat at the busiest moment of the game before calling it smooth." : "Scan with source studio, then compare a second capture after one change.");
  return { text: lines.join("\n"), data: { file, side, device, players, codeRevision: got.revision ?? null, playtest: run?.runId ?? null, missing: got.missing, profile: result } };
}
