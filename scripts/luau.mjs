// Run only the shipped kit, fixtures and probe against the standalone Luau VM.
import { readFile, mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { names } from "../dist/kit.js";
import { probe } from "../dist/profile.js";

const mode = process.argv[2];
if (!["test","bench","budget"].includes(mode)) throw new Error("Specify test, bench or budget.");
const dir = await mkdtemp(join(tmpdir(),"rocore-vm-"));
try {
  const block = async file => "(function()\n" + await readFile(file, "utf8") + "\nend)()";
  let script = `local warnings = 0
local function warn(...) warnings += 1 end
local game, workspace, script = {}, {}, {}
`;
  for (const name of names) script += `local ${name} = ${await block("kit/" + name + ".luau")}\n`;
  script += await readFile("test/mocks.luau","utf8");
  if (mode === "test") {
    for (const side of ["client","server"]) script += `\nlocal function ${side}Probe()\n${probe(side)}\nend\n`;
    for (const [prefix, folder] of [["initial","island"],["revised","revised"]]) {
      script += `local ${prefix}Radar = ${await block("examples/"+folder+"/src/shared/Radar.luau")}\n`;
      const client = await readFile("examples/"+folder+"/src/client/Radar.client.luau","utf8");
      script += `local function ${prefix}Client(require)\n${client}\nend\n`;
    }
  }
  script += "\n" + await readFile(mode==="test"?"test/kit.luau":mode==="budget"?"scripts/budget.luau":"scripts/bench.luau","utf8");
  const runner = join(dir,"runner.luau");
  await writeFile(runner,script);
  const out = execFileSync(process.env.LUAU_BIN || "luau",["-O2",runner],{encoding:"utf8",timeout:60000});
  if (mode==="test") console.log(out.trim());
  else {
    const data = JSON.stringify(JSON.parse(out),null,2)+"\n";
    await writeFile(mode==="budget"?"bench/budget-030.json":"bench/kit-030.json",data);
    process.stdout.write(data);
  }
} finally {
  await rm(dir,{recursive:true,force:true});
}
