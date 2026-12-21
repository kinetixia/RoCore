const middle = (v) => [...v].sort((a, b) => a - b)[v.length >> 1];
/** Chance of at least `hits` successes in `tries`, each with probability p. */
function tail(tries, hits, p) {
    let term = (1 - p) ** tries, sum = hits <= 0 ? term : 0;
    for (let k = 1; k <= tries; k++) {
        term *= (tries - k + 1) / k * p / (1 - p);
        if (k >= hits)
            sum += term;
    }
    return Math.min(1, sum);
}
export function findRhythm(ms) {
    const frame = middle(ms);
    // Jitter differs a lot between devices, so measure it before calling a frame a spike.
    const jitter = middle(ms.map(v => Math.abs(v - frame)));
    const limit = frame + Math.max(5, 7 * jitter);
    const events = [];
    let clock = 0, last = -Infinity;
    for (const dt of ms) {
        clock += dt;
        if (dt < limit)
            continue;
        // Work that spills into the next frames is one event.
        if (clock - dt - last <= 2.5 * frame)
            events.at(-1).extra += dt - frame;
        else
            events.push({ at: clock, extra: dt - frame });
        last = clock;
    }
    if (events.length < 4 || events.length > ms.length / 4)
        return null;
    const rate = events.length / clock;
    const candidates = [];
    for (const [i, a] of events.entries())
        for (const b of events.slice(i + 1, i + 4)) {
            const gap = b.at - a.at;
            if (gap >= Math.max(80, 5 * frame) && gap <= clock / 3)
                candidates.push(gap);
        }
    candidates.sort((a, b) => a - b);
    const tried = candidates.filter((p, i) => !i || p - candidates[i - 1] > frame / 2);
    let best = null, bestScore = 0;
    for (const period of tried) {
        // Waits drift by up to a frame, so each beat is counted from the spike before it.
        const tolerance = 1.5 * frame + .02 * period;
        const chance = Math.min(.9, 1 - Math.exp(-rate * 2 * tolerance));
        for (const first of events.slice(0, 3)) {
            let at = first.at, beats = 0, hits = 0, missed = 0, sum = 0, steps = 0, from = first.at;
            const used = [first.extra];
            while (at + period <= clock + tolerance) {
                const near = events.filter(e => Math.abs(e.at - at - period) <= tolerance).sort((a, b) => Math.abs(a.at - at - period) - Math.abs(b.at - at - period))[0];
                beats++;
                steps++;
                if (near) {
                    hits++;
                    at = near.at;
                    used.push(near.extra);
                    sum += at - from;
                    from = at;
                    missed = steps;
                }
                else
                    at += period;
            }
            // A period needs most beats, most spikes and little room for luck.
            if (hits < 3 || hits < .8 * beats || hits + 1 < .6 * events.length)
                continue;
            if (tail(beats, hits, chance) * tried.length * 3 > .01)
                continue;
            const score = hits / beats + (hits + 1) / events.length;
            if (score > bestScore) {
                bestScore = score;
                best = { periodMs: Math.round(sum / missed), hits, beats, spikes: events.length, extraMs: Number(middle(used).toFixed(1)), frameMs: Number(frame.toFixed(2)) };
            }
        }
    }
    return best;
}
/** Loops in the code whose wait fits the beat. A wait ends on the first frame after its
 * time, and slow work in the loop itself delays the next round. */
export function matchTimers(r, timers, side) {
    const fits = (every) => r.periodMs >= every * .985 && r.periodMs <= every * 1.02 + 2 * r.frameMs + r.extraMs;
    const own = (s) => s === side || s === "module";
    return timers.filter(t => fits(1000 * t.every)).sort((a, b) => Number(own(b.side)) - Number(own(a.side)) || Number(b.sure) - Number(a.sure)
        || b.work.length - a.work.length || Math.abs(1000 * a.every - r.periodMs) - Math.abs(1000 * b.every - r.periodMs));
}
export const seconds = (ms) => ms < 1000 ? ms + " ms" : Number((ms / 1000).toFixed(2)) + " s";
export function rhythmText(r) {
    return `Spikes repeat about every ${seconds(r.periodMs)} · ${r.hits} of ${r.beats} beats · each adds about ${r.extraMs} ms.`;
}
export const timerText = (t) => `${t.file}:${t.line} · every ${t.every} s${t.sure ? "" : " or longer"} · ${t.side}${t.work.length ? " · " + [...new Set(t.work.map(w => w.rule))].slice(0, 4).join(", ") : ""}`;
