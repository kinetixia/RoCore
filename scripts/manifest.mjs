// Produce the HTTPS stable channel index from a clean local build, without publishing anything.
import { fileURLToPath } from "node:url";
import { collectManifest, verifyRelease } from "../dist/updates/manifest.js";
import { VERSION } from "../dist/types.js";
import { writeJsonAtomic } from "../dist/util/fsSafe.js";
const root = fileURLToPath(new URL("../", import.meta.url));
const m = await collectManifest(root, VERSION);
await verifyRelease(root, m);
await writeJsonAtomic(fileURLToPath(new URL("../updates/stable.json", import.meta.url)), m);

console.log("Stable manifest", m.version, m.files.length, "files");
