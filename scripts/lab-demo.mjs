import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { lab } from "../dist/lab.js";
import { render } from "../dist/report.js";

const dir=await mkdtemp(join(tmpdir(),"rocore-lab-"));
try {
  await cp("examples/lab",join(dir,".rocore/imports"),{recursive:true});
  const result=await lab(dir,"plan.json");
  const html=render(undefined,undefined,undefined,result.data).replace("</nav>",
    "</nav><aside>Illustrative playtests · All six recordings are synthetic. Pair 3 demonstrates stalls hidden by the median.</aside>");
  await writeFile(process.argv[2]||"bench/lab-demo.html",html);
  console.log(result.text);
} finally {
  await rm(dir,{recursive:true,force:true});
}
