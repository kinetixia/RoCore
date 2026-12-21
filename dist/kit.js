import { promises as fs } from "node:fs";
import * as path from "node:path";
import { fileURLToPath } from "node:url";
import { folder } from "./util/workspace.js";
import { readFileNoFollow } from "./util/fsSafe.js";
const guides = {
    FrameBudget: "Adapt a FrameQueue to measured intervals and job cost. Use only for short optional jobs that can wait.",
    Cadence: "Coalesce cosmetic updates. Connect one Heartbeat to timer:step(dt). Keep gameplay timing independent.",
    FrameQueue: "Bound short non-yielding jobs per step. Check push returns, queue depth and worst-case latency.",
    LatestQueue: "Combine disposable changes by key. Bound the number of keys flushed each step and handle capacity limits.",
    DistanceBands: "Adjust cosmetic updates by distance with hysteresis. Forget objects on removal and keep gameplay independent.",
    Pool: "Reuse disposable effects. Specify a reset function, handle exhaustion and never share mutable state across owners.",
    Scope: "Disconnect listeners and clean up resources in reverse order. Call destroy when the owning UI or character leaves.",
    TagIndex: "Maintain a live tagged set. Tag intended objects first and verify filters and stream-out behavior."
};
export const names = Object.keys(guides);
export async function kit(name, exportRoot) {
    if (name === undefined && !exportRoot)
        return { text: Object.entries(guides).map(([k, v]) => k + " · " + v).join("\n"), data: guides };
    if (name !== undefined && !names.includes(name))
        throw new Error("Unknown kit module.");
    const output = {};
    const dir = exportRoot && await folder(exportRoot, "kit");
    for (const id of name ? [name] : names) {
        const file = id + ".luau";
        const text = (await readFileNoFollow(fileURLToPath(new URL("../kit/" + file, import.meta.url)), 50000)).toString("utf8");
        if (dir) {
            try {
                await fs.writeFile(path.join(dir, file), text, { flag: "wx", mode: 0o600 });
                output[id] = "exported";
            }
            catch (e) {
                if (e.code !== "EEXIST")
                    throw e;
                output[id] = "skipped existing file";
            }
        }
        else
            output[id] = text;
    }
    return { text: dir ? Object.entries(output).map(([k, v]) => `.rocore/kit/${k}.luau · ${v}`).join("\n") : output[name], data: output };
}
