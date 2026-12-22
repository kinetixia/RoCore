import { createHash } from "node:crypto";
import { severity, VERSION, type Scan, domains, type Finding } from "./types.js";
import { rule } from "./rules.js";
import type { Lab } from "./lab.js";
import type { Delta } from "./baseline.js";
import type { Profile, Stats } from "./profile.js";

const escapeMap: Record<string,string> = { "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&#39;" };
const esc = (s: string) => s.replace(/[<>&"']/g, ch => escapeMap[ch]!);
const stat = (title: string, value: string | number, note = "") => `<div class="stat"><label>${esc(title)}</label><strong>${esc(String(value))}</strong><small>${esc(note)}</small></div>`;
function frame(s: Stats, tag: string) {
  const scale = 200 / Math.max(s.worst, 1000 / 30, s.budget * 1.2);
  const w = 1000 / s.trace.length;
  const bars = s.trace.map((n,i) => `<rect x="${i*w}" y="${200-n*scale}" width="${w*.82}" height="${n*scale}" fill="${n > s.budget*1.05 ? "#ff9475" : "#6ce9bb"}"><title>Sample ${i*s.step+1}–${Math.min(s.count,(i+1)*s.step)} · ${n} ms peak</title></rect>`).join("");
  return `<article class="timing"><h3>${tag} <span>${s.side} · ${s.width ? s.width + " × " + s.height + " · " : ""}${s.count} intervals</span></h3>
<div class="numbers">${stat(s.side==="client"?"Mean FPS":"Mean Hz",s.rate,s.seconds+" seconds")}${stat("P95",s.p95+" ms",s.within?"Within tolerance":"Over budget")}${stat("Over budget",s.overPct+"%",s.longest+" consecutive")}${stat("Hitches",s.hitches,"≥ 50 ms")}</div>
<svg class="trace" role="img" aria-label="Peak frame time in milliseconds by sample group" viewBox="0 0 1000 200" preserveAspectRatio="none">${bars}<path d="M0 ${200-s.budget*scale} H1000" stroke="#fff" stroke-dasharray="6 6" stroke-width="2"/></svg>
<p>Peaks per ${s.step} sample(s). The dotted line marks ${s.budget} ms. Coral exceeds it by more than 5%.</p>
${s.details.map(row=>`<p>${esc(row)}</p>`).join("")}
<p>Median ${s.p50} ms · P99 ${s.p99} ms · Worst ${s.worst} ms · Memory change ${s.memoryDelta === null ? "unknown" : s.memoryDelta + " MB"}${s.count < 100 ? " · Short sample for P99" : ""}</p></article>`;
}

function timing(profile: Profile) {
  const { a, b, delta, warning, regression } = profile;
  const signed = (n: number) => (n > 0 ? "+" : "") + n;
  return `<section><h2>Timing <span>${a.target} Hz target</span></h2>
${b ? `<p>Comparability · ${profile.comparability}</p>` : ""}
${(profile.comparisons ?? []).map(row=>`<p>${esc(row)}</p>`).join("")}
${warning ? `<aside>${esc(warning)}</aside>` : ""}
${delta ? `<aside>B − A &nbsp; / &nbsp; P95 ${signed(delta.p95)} ms &nbsp; / &nbsp; Above budget ${signed(delta.overPoints)} pp &nbsp; / &nbsp; Rate ${signed(delta.rate)}/s</aside>` : ""}
${regression ? `<aside>P95 change ${signed(regression.changePct)}% · ${regression.exceeded ? "Above" : "Within"} ${regression.limitPct}% regression allowance.</aside>` : ""}
${frame(a, b ? "A · Before" : "Capture")}${b ? frame(b, "B · After") : ""}
<p>Imported samples. Check the same route, camera and device. Intervals show when a stall occurred. Use MicroProfiler to locate its cause.</p></section>`;
}
function item(f: Finding) {
  const g = rule(f.rule);
  return `<details data-domain="${g.domain}" data-priority="${g.severity}">
<summary><b class="${g.severity}">${g.severity}</b><div>${esc(g.title)}<code>${esc(f.file)} · L${f.line} · ${f.side}</code></div><span>${g.domain} +</span></summary>
<div class="body"><small>${esc(f.context)}${f.potential ? " · potential, verify emitter and frequency" : ""}${f.via ? " · from " + esc(f.via) : ""}</small>
${(f.callers ?? []).map(c=>`<p>Also via ${esc(c.trigger)} · ${esc(c.via)} · ${c.side}</p>`).join("")}
<p>${esc(g.why)}</p><h4>Proposed change</h4><p>${esc(g.change)}</p><h4>How to check</h4><p>${esc(g.verify)}</p>
<code>rocore explain ${f.rule}${g.kit ? " &nbsp; / &nbsp; rocore kit " + g.kit : ""}</code></div></details>`;
}
function callers(list: Finding[]) {
  const groups = new Map<string,{high:number; rules:Set<string>; count:number}>();
  for (const f of list) {
    if (!f.via) continue;
    const key = f.via + " · " + f.context.replace(/ in iteration$/, "");
    const g = groups.get(key) ?? {high:0,rules:new Set<string>(),count:0};
    g.count++;
    g.rules.add(f.rule);
    if (rule(f.rule).severity === "high") g.high++;
    groups.set(key,g);
  }
  const top = [...groups].filter(([,g])=>g.count>1).sort(([,a],[,b])=>b.high-a.high || b.count-a.count).slice(0,5);
  if (!top.length) return "";
  return `<h2>Repeated work <span>Grouped by entry point</span></h2>
<p>Inspect these callbacks first. Counts use the first entry. Expand a site for up to seven more callers. Counts refer to flagged sites. Use a profiler to measure time spent.</p>
${top.map(([name,g])=>`<article><h3>${esc(name)} <span>${g.count} sites · ${g.high} high</span></h3><code>${[...g.rules].map(esc).join(" · ")}</code></article>`).join("")}`;
}
function findings(scan: Scan, delta?: Delta) {
  const counts = severity.map(p => scan.findings.filter(f => rule(f.rule).severity === p).length);
  const list = scan.findings.slice(0,1000);
  return `<section><div class="numbers">${stat("Luau scripts", scan.scripts, scan.mapped+" mapped")}${stat("High priority", counts[0]!, "Check first")}${stat("Medium", counts[1]!, "Review patterns")}${stat("Low", counts[2]!, "Polish")}</div>
${scan.frequencyNotes?.length ? `<aside>${scan.frequencyNotes.map(esc).join(" · ")}</aside>` : ""}
${scan.partial ? `<aside>Incomplete scan. ${scan.warnings.map(esc).join(" · ")}</aside>` : ""}
${delta ? `<h2>Changes <span>vs ${esc(delta.name)}</span></h2><aside>${delta.added} new · ${delta.carried} retained · ${delta.absent ?? "unknown"} no longer flagged</aside>
${delta.rows.slice(0,40).map(r => `<p>${r.count>0?"+":""}${r.count} &nbsp; ${esc(rule(r.rule).title)} <code>${esc(r.file)}</code></p>`).join("")}` : ""}
${scan.scenes.length ? `<h2>Scene inventory</h2><p>${scan.embedded ? scan.embeddedRead+" embedded scripts read. Line numbers start at the beginning of each script." : "Embedded scripts excluded."}</p>${scan.scenes.slice(0,40).map(s => `<article><h3>${esc(s.file)}</h3><p>${s.instances} instances · ${s.parts} parts · ${s.unanchored} explicitly unanchored · ${s.lights} lights · ${s.emitters} emitters · ${Math.round(s.particlesPerSecond)} particles/s configured · ${s.translucent} translucent · ${s.invisibleColliders} invisible colliders</p></article>`).join("")}` : ""}
${callers(scan.findings)}
<h2>Review queue <span id="shown" aria-live="polite">${list.length} shown</span></h2>
<p>Static evidence only. Priority describes what to investigate first. Open a row for a change and a validation step.</p>
<div class="filters"><input type="search" aria-label="Search findings" placeholder="Search files or symptoms" id="query">
<select id="domain" aria-label="Area"><option value="">All areas</option>${domains.map(d=>`<option>${d}</option>`).join("")}</select>
<select id="priority" aria-label="Priority"><option value="">All priorities</option>${severity.map(d=>`<option>${d}</option>`).join("")}</select>
<button id="clear" type="button">Reset</button></div>
${scan.findings.length > list.length ? "<aside>Showing the first 1,000 findings. Use CLI JSON for all rows.</aside>" : ""}
<div id="items">${list.map(item).join("")}</div><p id="empty" ${list.length ? "hidden" : ""}>No matching findings.</p></section>`;
}
const script = `const get=id=>document.getElementById(id);
if(get('items')){
 const rows=Array.from(document.querySelectorAll('details')).map(row=>[row,row.textContent.toLowerCase()]);
 const controls=['domain','priority','query'].map(get);
 function filter(){
   const [d,p,q]=controls.map(el=>el.value.toLowerCase().trim());
   let n=0;
   for(const [row,text] of rows){
     row.hidden=!!((d&&row.dataset.domain!==d)||(p&&row.dataset.priority!==p)||!text.includes(q));
     if(!row.hidden)n++;
   }
   get('shown').textContent=n+' shown';
   get('empty').hidden=n!==0;
 }
 controls.forEach(el=>el.addEventListener('input',filter));
 get('clear').addEventListener('click',()=>{controls.forEach(el=>el.value='');filter();});
}`;

function runTable(l: Lab) {
  const max = Math.max(...l.rows.flatMap(r=>[r.before.p95,r.after.p95]),1000/l.target);
  const bar = (value:number,color:string) => `<rect x="0" y="0" height="10" width="${100*value/max}" fill="${color}" rx="1"/>`;
  const rows=l.rows.map((r,i)=>`<article>
  <h3>Pair ${i+1} <span>${r.changePct>0?"+":""}${r.changePct}% p95</span></h3>
  <svg width="100%" height="42" viewBox="0 0 100 24" preserveAspectRatio="none" role="img" aria-label="Before and after p95">
    ${bar(r.before.p95,"#8fbaff")}<g transform="translate(0 14)">${bar(r.after.p95,r.issues.length?"#ff9475":"#6ce9bb")}</g>
    <line x1="${100000/l.target/max}" x2="${100000/l.target/max}" y1="0" y2="24" stroke="white" stroke-width=".25"/>
  </svg>
  ${r.comparisons.map(row=>`<p>${esc(row)}</p>`).join("")}
  <p>P50 ${r.before.p50} → ${r.after.p50} ms · worst ${r.before.worst} → ${r.after.worst} ms</p>
  <p>P95 ${r.before.p95} → ${r.after.p95} ms · P99 ${r.before.p99} → ${r.after.p99} ms · ${r.before.count} → ${r.after.count} samples</p>
  <small>After · ${r.after.overPct}% over · ${r.after.hitches} hitches · longest streak ${r.after.longest} · memory ${r.after.memoryDelta===null?"unavailable":r.after.memoryDelta+" MB"}</small>
  ${r.issues.length ? `<aside>${r.issues.map(esc).join(" · ")}</aside>` : ""}</article>`);
  return `<section><div class="numbers">
  ${stat("Decision",l.decision,l.failed+" of "+l.rows.length+" pairs outside limits")}
  ${stat("Before",l.before.p95+" ms","Median p95")}
  ${stat("After",l.after.p95+" ms","Median p95")}
  ${stat("Paired change",l.medianChange+"%","Median of pair changes")}</div>
  <h2>Runs <span>${l.side} · ${l.width ? l.width+" × "+l.height+" · " : ""}${l.target} Hz</span></h2>
  <p>${l.faster} faster · ${l.slower} slower · ${l.rows.length-l.faster-l.slower} tied. Blue shows the earlier run. The line marks one frame at the target rate. The absolute p95 check allows 5% tolerance.</p>
  <code>${Object.entries(l.limits).map(([k,v])=>esc(k)+" "+v).join(" · ")}</code>
  <p>Comparability · ${l.comparability} · chance without a real change ${Number((100*l.chance).toFixed(1))}%${l.rows.length<6 ? " · 6 pairs needed to tell" : ""}</p>
  ${rows.join("")}<p>Each pair has the same weight. Check route, device, graphics and player count separately. A short memory change cannot establish a leak.</p></section>`;
}
export interface Rehearsed { work: import("./rehearse.js").Work; story: string }
function work({work:w,story}: Rehearsed) {
  const shown = w.callbacks.filter(c=>c.perFrame>=1).slice(0,14), top = Math.max(1,...shown.map(c=>c.perFrame));
  const n = (v: number) => v.toLocaleString("en-US",{maximumFractionDigits:v<10 ? 1 : 0});
  const where = (p: {file:string; line:number}) => esc(p.file+":"+p.line);
  return `<section><h2>Counted in a simulated run <span>No Studio needed</span></h2><p>${esc(story)}</p>
<div class="numbers">${stat("Client",n(w.client),"units per frame")}${stat("Server",n(w.server),"units per frame")}${stat("Stands out",w.loads.length,"see below")}${stat("Busy places",shown.length,"while a player stands still")}</div>
${w.loads.slice(0,40).map(l=>`<article><h3>${esc(l.title)} <b class="${l.severity}">${l.severity}</b></h3><code>${where(l.at)} · ${l.side}</code><p>${esc(l.fix)}</p></article>`).join("")}
${shown.length ? `<h2>Where the work goes <span>units per frame</span></h2>${shown.map(c=>`<div class="load"><code>${where(c.at)}</code><i class="${c.side}" style="width:${Math.max(.5,100*c.perFrame/top).toFixed(1)}%"></i><small>${n(c.perFrame)} · ${c.side} · ${esc(c.what)}${c.every ? ` about every ${c.every.toFixed(1)} s, up to ${n(c.most)} at once` : ""}</small></div>`).join("")}` : ""}
<p>A unit is one round of a loop or one function call. Units compare code with code. They are not milliseconds, and rendering, physics and the engine's own work are not in them.</p></section>`;
}
export function render(scan?: Scan, delta?: Delta, profile?: Profile, lab?: Lab, decision?: import("./decision.js").Decision, rehearsed?: Rehearsed) {
  const digest = createHash("sha256").update(script).digest("base64");
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'sha256-${digest}'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<title>RoCore · Performance review</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#0a131b;color:#eef6fa;font:16px/1.53 system-ui,sans-serif;font-variant-numeric:tabular-nums}
main{width:min(1120px,93%);margin:38px auto}nav,h2,h3,summary,.filters{display:flex;align-items:center;justify-content:space-between;gap:12px}
nav{padding-bottom:18px;border-bottom:1px solid #28404a}nav strong{font-size:23px;display:flex;align-items:center;gap:12px}nav i{display:block;width:28px;height:28px;background:#67e7bc;clip-path:polygon(0 100%,0 0,74% 0,100% 25%,100% 53%,74% 70%,100% 100%,66% 100%,38% 58%,68% 47%,68% 28%,28% 28%,28% 100%)}
h1{font-size:clamp(34px,6vw,67px);line-height:1.04;letter-spacing:-.055em;margin:40px 0 24px}h2{font-size:24px;margin-top:35px;letter-spacing:-.025em}h3{margin:0 0 10px;overflow-wrap:anywhere}h4{margin:15px 0 0;color:#6ce9bb}p{color:#b4c7d2;margin:.5em 0 1em}
section{margin-bottom:42px}article,aside,.stat,details{background:#11222e;border:1px solid #263d4c;border-radius:12px}article,aside,.stat{padding:18px;margin:12px 0}aside{border-left:4px solid #f1c97e;color:#ffe1a0}
.numbers{display:grid;grid-template-columns:repeat(4,1fr);gap:12px}.stat{margin:0;display:grid;gap:4px;background:#142833}label,small,span,footer,code{font-size:.84rem;font-weight:450;color:#afc3cf;letter-spacing:0}
.stat strong{font-size:clamp(22px,3vw,35px);letter-spacing:-.025em}label,b{text-transform:uppercase;letter-spacing:.08em;font-size:.73rem}
input,select,button{background:#132431;color:#fff;border:1px solid #37505f;border-radius:8px;font:inherit;padding:10px 12px}input{flex:1;min-width:0}button{background:#6ce9bb;color:#07281f;border:none;font-weight:700;cursor:pointer}
.filters{margin:20px 0;flex-wrap:wrap}details{margin:8px 0;overflow-wrap:anywhere}summary{cursor:pointer;padding:16px;list-style:none}summary:hover{background:#183142;border-radius:12px}summary::-webkit-details-marker{display:none}summary div{flex:1;font-weight:640}summary b{width:75px}code{display:block;margin-top:4px;font-family:ui-monospace,monospace}
.high{color:#ff9475}.medium{color:#f3ce78}.low{color:#8fbaff}.body{padding:12px 24px 24px;border-top:1px solid #2a4352}details[open] summary span{color:#6ce9bb}.load{margin:14px 0}.load i{display:block;height:12px;border-radius:3px;margin:5px 0;background:#6ce9bb}.load i.server{background:#8fbaff}.trace{width:100%;height:175px;background:repeating-linear-gradient(#192f3b 0 1px,#0b1821 1px 25%);margin-top:20px;border-radius:6px}footer{border-top:1px solid #28404a;padding:20px 0}button:focus-visible,summary:focus-visible,input:focus-visible,select:focus-visible{outline:2px solid #6ce9bb;outline-offset:3px}
@media(max-width:700px){.numbers{grid-template-columns:1fr 1fr}.stat{padding:12px}summary{display:grid;grid-template-columns:1fr auto}summary div{grid-column:1/-1;grid-row:2}.filters input{flex-basis:100%}select{flex:1;min-width:0}h3{display:block}h3 span{display:block}}
</style></head><body><main><nav><strong><i></i>RoCore</strong><span>LOCAL REPORT &nbsp; / &nbsp; v${VERSION}</span></nav>
<h1>${lab ? "Playtest comparison" : scan ? "Performance review" : rehearsed && !profile ? "Rehearsal" : "Frame timing"}</h1>
${lab ? runTable(lab) : ""}${profile ? timing(profile) : ""}${decision ? `<section><h2>Next step · ${esc(decision.action)}</h2><code>${esc(decision.at ?? "")}</code><p>${esc(decision.reason)}</p><p>${esc(decision.next)}</p><p>Check · ${esc(decision.verify)}</p></section>` : ""}${rehearsed ? work(rehearsed) : ""}${scan ? findings(scan, delta) : ""}
<footer>RoCore · Kinetixia &nbsp; / &nbsp; Offline report · No game scripts or raw recordings embedded.</footer>
</main><script>${script}</script></body></html>`;
}
