import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
export async function makeRoot(t) {
  const root = await fs.mkdtemp(join(tmpdir(),"rocore-"));
  if (t) t.after(()=>fs.rm(root,{recursive:true,force:true}));
  return root;
}
export async function put(root,rel,text) {
  const file = join(root,rel);
  await fs.mkdir(dirname(file),{recursive:true});
  await fs.writeFile(file,text);
  return file;
}
export async function upgradeRadar(root) {
  await fs.cp("examples/revised/src",join(root,"src"),{recursive:true});
  for (const id of ["Scope","TagIndex","Cadence"]) {
    await fs.copyFile("kit/"+id+".luau",join(root,"src/shared",id+".luau"));
  }
}
export const client = (n=16) => ({v:1,side:"client",width:1600,height:900,ms:Array(100).fill(n)});
