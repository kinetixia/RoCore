// The Studio side of one rocore session. Decides where scripts come from and keeps
// their text in this process only.
import * as path from "node:path";
import { VERSION, type Scan } from "../types.js";
import { scan, scanStudio } from "../scan/index.js";
import { launcher, StudioError } from "./client.js";
import { chooseStudio, rojoIdentity, type Choice, type LocalProject } from "./detect.js";
import { Studio, type ScriptList } from "./session.js";

export const sources = ["folder","studio"] as const;
export type Source = typeof sources[number];
interface Session { studio?: string; code?: ScriptList }
const sessions = new Map<string,Session>();
export function session(root: string): Session {
  const key = path.resolve(root);
  let s = sessions.get(key);
  if (!s) sessions.set(key, (s = {}));
  return s;
}
export function resetSessions() { sessions.clear(); }
export const studioAvailable = () => process.env.ROCORE_STUDIO !== "off" && launcher() !== null;

export async function withStudio<T>(work: (studio: Studio) => Promise<T>, signal?: AbortSignal): Promise<T> {
  if (process.env.ROCORE_STUDIO === "off") throw new StudioError("Studio access is off. Unset ROCORE_STUDIO to use it.");
  const studio = await Studio.open("rocore", VERSION, signal);
  try { return await work(studio); } finally { await studio.close(); }
}

export async function choose(studio: Studio, root: string, wanted?: string, signal?: AbortSignal) {
  const s = session(root);
  const found = { scripts: [] as LocalProject["scripts"], projects: [] as string[] };
  await scan(root, signal, undefined, false, found);
  const local: LocalProject = { folder: path.basename(path.resolve(root)), ...rojoIdentity(found.projects), scripts: found.scripts };
  const lists = new Map<string,ScriptList>();
  const open = await studio.instances(list => wanted === undefined && list.some(x => x.id === s.studio));
  const kept = wanted ?? (s.studio && open.some(x => x.id === s.studio) ? s.studio : undefined);
  const choice = await chooseStudio(open, local, async id => {
    const list = await studio.list(id);
    lists.set(id, list);
    return list;
  }, kept);
  if (kept !== undefined && wanted === undefined) choice.reason = "used earlier in this session";
  s.studio = choice.studio.id;
  return { choice, local, lists };
}

export interface Reading { review: Scan; fingerprints: Map<string,string>; scope: string }
/** Scan the folder. Without scripts or an XML scene it is read from the open Studio place instead, which is newer than a saved .rbxl. */
export async function readProject(root: string, o: { embedded?: boolean; source?: Source } = {}, signal?: AbortSignal): Promise<Reading> {
  if (o.source !== undefined && !sources.includes(o.source)) throw new Error("Choose folder or studio as the source.");
  if (o.source === "studio" && o.embedded) throw new Error("Embedded scripts belong to the folder. Use one source at a time.");
  let folder: Reading | undefined;
  if (o.source !== "studio") {
    folder = await scan(root, signal, undefined, o.embedded);
    if (o.source === "folder" || o.embedded || folder.review.scripts || folder.review.scenes.some(s => /x$/i.test(s.file)) || !studioAvailable()) return folder;
  }
  try {
    const s = session(root);
    const { choice, list } = await withStudio(async studio => {
      const { choice }: { choice: Choice } = await choose(studio, root, undefined, signal);
      return { choice, list: await studio.read(choice.studio.id, s.code?.scripts) };
    }, signal);
    s.code = list;
    return scanStudio(list, choice);
  } catch (e) {
    if (!(e instanceof StudioError) || !folder) throw e;
    folder.review.warnings.push("Studio · " + e.message.split("\n")[0]!.slice(0,300));
    return folder;
  }
}
