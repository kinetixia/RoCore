import * as path from "node:path";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { guard } from "./guard.js";
import { isInside } from "./util/fsSafe.js";
import { scriptFile } from "./scan/index.js";

// A skill-scoped hook. Ignore the edit payload and never print project text.
export async function afterEdit(event:unknown,root:string,signal?:AbortSignal) {
  const e=event as {hook_event_name?:string; tool_name?:string; tool_input?:{file_path?:string}};
  const file=e?.tool_input?.file_path;
  if (!root || e?.hook_event_name!=="PostToolUse" || !["Edit","Write","MultiEdit"].includes(e.tool_name??"")
    || typeof file!=="string" || !file || file.length>4096 || file.includes("\0")) return;
  const full=path.resolve(root,file);
  if (!isInside(root,full)) return;
  const name=path.relative(root,full).split(path.sep).join("/");
  if (/^(?:\.rocore|\.git|node_modules)\//.test(name) ||
      !(scriptFile(name) || /(?:\.rbx[ml]x?|\.project\.json|(?:^|\/)\.gitignore|^\.rocoreignore)$/i.test(name))) return;
  const {data} = await guard(root,{},signal);
  const d=data as {decision:string;high:number;added:unknown[];hasReference:boolean;partial:boolean;changedScope:boolean};
  const reason=d.partial || d.changedScope ? " Incomplete or scope changed." : "";
  return `RoCore ${d.decision} · ${d.high} high / ${d.added.length} ${d.hasReference?"new":"current"} findings.${reason}${d.decision==="HOLD"?" Use rocore_guard for details.":""}`;
}
async function runHook() {
  const root=process.env.CLAUDE_PROJECT_DIR;
  if (!root || !path.isAbsolute(root) || process.env.ROCORE_GUARD==="off") return;
  const chunks:Buffer[]=[];
  let size=0;
  for await (const chunk of process.stdin) {
    size+=chunk.length;
    if (size>2_000_000) return;
    chunks.push(chunk);
  }
  const message=await afterEdit(JSON.parse(Buffer.concat(chunks).toString("utf8")),root,AbortSignal.timeout(25000));
  if (message) console.log(JSON.stringify({hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:message}}));
}
if (process.argv[1] && realpathSync(process.argv[1])===fileURLToPath(import.meta.url)) {
  runHook().catch(()=>console.log(JSON.stringify({hookSpecificOutput:{hookEventName:"PostToolUse",additionalContext:"RoCore guard unavailable. Check manually before reporting a pass."}})));
}
