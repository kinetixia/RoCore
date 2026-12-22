import type { Side, Timer } from "./types.js";

/** Frame spikes that come back at a steady interval. */
export interface Rhythm {
  /** Average time from one spike to the next. */
  periodMs: number;
  /** The steady part of it. Most loops wait after their work, so the pause between spikes is steady and the work is not. */
  waitMs: number;
  /** The same gaps measured the other way, for a loop that hands its work to another thread. */
  otherMs: number;
  /** Spikes that kept the beat, out of the beats in the recording. */
  hits: number;
  beats: number;
  /** All spikes, also those off the beat. */
  spikes: number;
  /** Median time a spike adds to a normal frame. */
  extraMs: number;
  frameMs: number;
}
const average = (v: number[]) => v.reduce((a,b)=>a+b,0)/v.length;
const middle = (v: number[]) => [...v].sort((a,b)=>a-b)[v.length >> 1]!;

/** Chance of at least `hits` successes in `tries`, each with probability p. */
function tail(tries: number, hits: number, p: number) {
  let term = (1-p) ** tries, sum = hits <= 0 ? term : 0;
  for (let k=1; k<=tries; k++) {
    term *= (tries-k+1)/k*p/(1-p);
    if (k>=hits) sum += term;
  }
  return Math.min(1,sum);
}

export function findRhythm(ms: number[]): Rhythm | null {
  const frame = middle(ms);
  // Jitter differs a lot between devices, so measure it before calling a frame a spike.
  const jitter = middle(ms.map(v=>Math.abs(v-frame)));
  const limit = frame+Math.max(5, 7*jitter);
  const events: {start:number; end:number; extra:number}[] = [];
  let clock = 0;
  for (const dt of ms) {
    const start = clock;
    clock += dt;
    if (dt<limit) continue;
    const last = events.at(-1);
    // Work that spills into the next frames is one event.
    if (last && start-last.end <= 2.5*frame) { last.extra += dt-frame; last.end = clock; }
    else events.push({start,end:clock,extra:dt-frame});
  }
  if (events.length<4 || events.length>ms.length/4) return null;
  const rate = events.length/clock;
  let best: Rhythm | null = null, bestScore = -Infinity;
  // A loop waits after its work. A timer that starts its work elsewhere keeps the time between starts.
  for (const from of ["end","start"] as const) {
    const candidates: number[] = [];
    for (const [i,a] of events.entries()) for (const b of events.slice(i+1,i+4)) {
      const gap = b.start-a[from];
      if (gap>=Math.max(80,5*frame) && gap<=clock/3) candidates.push(gap);
    }
    candidates.sort((a,b)=>a-b);
    const tried = candidates.filter((p,i)=>!i || p-candidates[i-1]!>frame/2);
    for (const wait of tried) {
      // A wait ends on the first frame after its time, so each beat is counted from the spike before it.
      const tolerance = 1.25*frame + .01*wait;
      const chance = Math.min(.9,1-Math.exp(-rate*2*tolerance));
      for (const first of events.slice(0,3)) {
        let at = first, beats = 0, hits = 0, real = true;
        const used = [first.extra], gaps: number[] = [], others: number[] = [];
        while (at[from]+wait <= clock+tolerance) {
          const next = at[from]+wait;
          const near = events.filter(e=>e.start>at.start).sort((a,b)=>Math.abs(a.start-next)-Math.abs(b.start-next))[0];
          const off = near ? Math.abs(near.start-next) : Infinity;
          beats++;
          if (near && off<=tolerance) { hits++; if (real) { gaps.push(near.start-at[from]); others.push(near.start-at[from==="end" ? "start" : "end"]); } at = near; real = true; used.push(near.extra); }
          // Another hitch can swallow a beat and delay the loop. Pick the beat up from the nearest spike.
          else if (near && off<wait/2) { at = near; real = true; }
          else { at = {start:next,end:next,extra:0}; real = false; }
        }
        // A period needs most beats, most spikes and little room for luck.
        if (hits<3 || gaps.length<2 || hits<.8*beats || hits+1<.6*events.length) continue;
        if (tail(beats,hits,chance)*tried.length*6 > .01) continue;
        const mean = average(gaps);
        const spread = Math.sqrt(gaps.reduce((a,b)=>a+(b-mean)**2,0)/gaps.length);
        // The right kind of pause is the steadier one. A tie goes to the usual loop.
        const score = hits/beats + (hits+1)/events.length - .5*spread/frame - (from==="start" ? .1 : 0);
        if (score>bestScore) {
          const extra = middle(used);
          bestScore = score;
          best = {periodMs:Math.round(from==="start" ? mean : average(others)),waitMs:Math.round(mean),otherMs:Math.round(average(others)),
            hits,beats,spikes:events.length,extraMs:Number(extra.toFixed(1)),frameMs:Number(frame.toFixed(2))};
        }
      }
    }
  }
  return best;
}

/** Loops in the code whose wait fits the beat. A wait ends on the first frame after its time,
 * and it can start before the slow frame is over. */
export function matchTimers(r: Rhythm, timers: Timer[], side: "client" | "server") {
  const near = (every: number, ms: number) => ms >= every*.985-r.frameMs && ms <= every*1.01+1.5*r.frameMs;
  // 0 fits the steadier reading, 1 only the other one.
  const rank = (t: Timer) => near(1000*t.every,r.waitMs) ? 0 : near(1000*t.every,r.otherMs) ? 1 : 2;
  const off = (t: Timer) => Math.abs(1000*t.every-(rank(t) ? r.otherMs : r.waitMs));
  const own = (s: Side) => s===side || s==="module";
  return timers.filter(t=>rank(t)<2).sort((a,b)=>Number(own(b.side))-Number(own(a.side)) || rank(a)-rank(b) || Number(b.sure)-Number(a.sure)
    || b.work.length-a.work.length || off(a)-off(b));
}
export const seconds = (ms: number) => ms<1000 ? ms+" ms" : Number((ms/1000).toFixed(2))+" s";
export function rhythmText(r: Rhythm) {
  return `Spikes repeat about every ${seconds(r.periodMs)} · ${r.hits} of ${r.beats} beats · each adds about ${r.extraMs} ms.`;
}
export const timerText = (t: Timer) => `${t.file}:${t.line} · every ${t.every} s${t.sure ? "" : " or longer"} · ${t.side}${t.work.length ? " · " + [...new Set(t.work.map(w=>w.rule))].slice(0,4).join(", ") : ""}`;
