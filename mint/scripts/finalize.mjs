// Publish the source map under /sm/<version>-mint.map,
// named by the bundle hash. A missing map fails the
// build, so a deploy never ships without it.
import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, rename, writeFile }
  from "node:fs/promises";
import { join } from "node:path";

const dist = new URL("../dist", import.meta.url).pathname;
const assets = await readdir(join(dist, "assets"));
const bundle = assets.find((f) => f.endsWith(".js"));
const map = assets.find((f) => f.endsWith(".js.map"));
if (!bundle || !map) {
  console.error("mint build has no bundle or source map");
  process.exit(1);
}
const hash = createHash("sha256")
  .update(await readFile(join(dist, "assets", bundle)))
  .digest("hex").slice(0, 16);
await mkdir(join(dist, "sm"), { recursive: true });
await rename(join(dist, "assets", map),
  join(dist, "sm", `${hash}-mint.map`));
await writeFile(join(dist, "version.txt"), hash + "\n");
console.log("mint version", hash);
