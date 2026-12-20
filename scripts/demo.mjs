import { readFile, writeFile } from "node:fs/promises";
import { review } from "../dist/ops.js";
import { render } from "../dist/report.js";

const capture = async name => JSON.parse(await readFile("examples/captures/" + name + ".json", "utf8"));
const {data} = await review("examples/island",{capture:await capture("before"),after:await capture("after")});
const html = render(data, undefined, data.profile).replace("</nav>", "</nav><aside>Beacon Island · Synthetic demo. Both timing traces are illustrative. No Roblox session was measured.</aside>");
const out = process.argv[2] || "bench/demo.html";
await writeFile(out,html);
console.log("Demo saved to " + out);
