#!/usr/bin/env node
import * as path from "node:path";
import { review, timing, explain } from "./ops.js";
import { probe } from "./profile.js";
import { kit } from "./kit.js";
import { tune } from "./tune.js";
import { VERSION } from "./types.js";
import { stripControl } from "./util/redact.js";
import { folder } from "./util/workspace.js";
const help = `RoCore ${VERSION} · Roblox performance tools
  init                               prepare local .rocore/imports
  scan [--domain NAME] [--report]     review Luau and XML
  baseline NAME                      save a complete, named baseline
  compare NAME [--report]            compare the project with a baseline
  gate [--baseline NAME] [--severity high|medium|low]   exit 3 on HOLD
  explain [RULE]                     guidance and verification steps
  probe client|server                print read-only Studio timing Luau
  profile FILE.json [--compare B.json] [--target 60] [--report]
  kit [MODULE] [--export]             list, show or export Luau resources
  tune FILE [--apply ID | --undo ID] preview or apply reversible constants

Use --json and --root DIR on any command. Scan, compare and gate also take
--mode opus|sonnet, --offset N, --limit 1..50, --file FILE.json with optional
--compare B.json and --target HZ. Use --max-regression PERCENT with paired timings to check
p95 drift (0..100). Read imports from .rocore/imports/.`;
const analysis = ["mode", "domain", "offset", "limit", "report", "file", "compare", "target", "severity", "maxRegression"];
const commands = {
    init: [0, 0, []], scan: [0, 0, analysis], baseline: [1, 1, ["mode"]], compare: [1, 1, analysis], gate: [0, 0, [...analysis, "baseline"]],
    explain: [0, 1, []], probe: [1, 1, []], profile: [1, 1, ["compare", "target", "report", "maxRegression"]],
    kit: [0, 1, ["export"]], tune: [1, 1, ["apply", "undo"]],
};
async function run(argv) {
    if (!argv.length || argv.includes("--help") || argv[0] === "help") {
        console.log(help);
        return;
    }
    if (argv[0] === "--version") {
        console.log(VERSION);
        return;
    }
    const pos = [];
    const opts = Object.create(null);
    for (let i = 0; i < argv.length; i++) {
        const a = argv[i];
        if (!a.startsWith("--")) {
            pos.push(a);
            continue;
        }
        const key = a === "--max-regression" ? "maxRegression" : a.slice(2);
        if (Object.hasOwn(opts, key))
            throw new Error("Duplicate option.");
        if (["json", "report", "export"].includes(key))
            opts[key] = true;
        else {
            const arg = argv[++i];
            if (!arg || arg.startsWith("--"))
                throw new Error("Expected option value.");
            if (["target", "offset", "limit", "maxRegression"].includes(key)) {
                if (!/^\d{1,8}$/.test(arg))
                    throw new Error("Expected a nonnegative integer.");
                opts[key] = Number(arg);
            }
            else
                opts[key] = arg;
        }
    }
    const [cmd = "", first] = pos;
    if (!Object.hasOwn(commands, cmd))
        throw new Error("Invalid command. Use --help.");
    const [min, max, flags] = commands[cmd];
    if (pos.length - 1 < min || pos.length - 1 > max || Object.keys(opts).some(k => !["json", "root", ...flags].includes(k)))
        throw new Error("Invalid arguments. Use --help.");
    const root = path.resolve(String(opts.root ?? process.cwd()));
    const o = opts;
    let result;
    switch (cmd) {
        case "init":
            await folder(root, "imports");
            result = { text: "Ready · .rocore/imports/", data: { ready: true } };
            break;
        case "probe": {
            const code = probe(first);
            result = { text: code, data: { code } };
            break;
        }
        case "profile":
            result = await timing(root, { ...o, file: first });
            break;
        case "kit":
            result = await kit(first, opts.export === true ? root : undefined);
            break;
        case "tune":
            result = await tune(root, first, opts.apply, opts.undo);
            break;
        case "explain":
            result = explain(first);
            break;
        case "baseline":
            result = await review(root, { ...o, save: first });
            break;
        case "compare":
            result = await review(root, { ...o, baseline: first });
            break;
        default: result = await review(root, o);
    }
    console.log(opts.json ? JSON.stringify(result.data, null, 2) : stripControl(result.text));
    if (cmd === "gate" && result.hold)
        process.exitCode = 3;
}
run(process.argv.slice(2)).catch((error) => {
    console.error("RoCore · " + stripControl(error.message));
    process.exitCode = 1;
});
