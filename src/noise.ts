// Is a difference between recordings larger than the recordings' own noise? Neighboring
// frames resemble each other, so whole blocks of frames are resampled, not single frames.
export interface Certainty {
  /** 95% range of the p95 change in percent. */
  low: number;
  high: number;
  verdict: "slower" | "faster" | "unclear";
}
/** Fixed seed: the same captures always give the same answer. */
function random(seed: number) {
  return () => {
    seed = (seed+0x6d2b79f5)|0;
    let t = Math.imul(seed^(seed>>>15),1|seed);
    t = (t+Math.imul(t^(t>>>7),61|t))^t;
    return ((t^(t>>>14))>>>0)/4294967296;
  };
}
/** Rounds of resampled p95 values. */
function resample(ms: number[], rounds: number, next: () => number) {
  const n = ms.length, size = Math.max(5,Math.min(n>>2,Math.round(1.5*Math.sqrt(n))));
  const draw = new Float64Array(n), out = new Float64Array(rounds);
  for (let r=0; r<rounds; r++) {
    for (let i=0; i<n;) {
      // Blocks wrap around so that the first and last frames count as often as others.
      let at = Math.floor(next()*n);
      for (let k=0; k<size && i<n; k++, i++, at=(at+1)%n) draw[i] = ms[at]!;
    }
    draw.sort();
    out[r] = draw[Math.ceil(n*.95)-1]!;
  }
  return out;
}
export function certainty(a: number[], b: number[]): Certainty {
  const rounds = a.length+b.length>8000 ? 300 : 800;
  const next = random(a.length*8191+b.length);
  const x = resample(a,rounds,next), y = resample(b,rounds,next);
  const change = Float64Array.from(x,(v,i)=>100*(y[i]!/v-1)).sort();
  const low = change[Math.floor(rounds*.025)]!, high = change[Math.ceil(rounds*.975)-1]!;
  // Two percent is below what a repeated capture can reproduce.
  return {low:Number(low.toFixed(1)),high:Number(high.toFixed(1)),verdict:low>2?"slower":high<-2?"faster":"unclear"};
}

/** Exact sign-flip test on paired changes. Six pairs are the fewest that can reach 5%. */
export function pairedChance(changes: number[]) {
  const n = changes.length, observed = Math.abs(changes.reduce((a,b)=>a+b,0));
  let extreme = 0;
  for (let mask=0; mask<2**n; mask++) {
    let sum = 0;
    for (let i=0; i<n; i++) sum += mask>>i&1 ? -changes[i]! : changes[i]!;
    if (Math.abs(sum)>=observed-1e-12) extreme++;
  }
  return Number((extreme/2**n).toFixed(4));
}
