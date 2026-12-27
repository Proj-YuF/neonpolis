// Regenerate skeleton screenshot goldens. Explicit only:
// a test run never updates goldens. Needs a built dist
// and playwright-core, same convention as the behaviour
// suite: PLAYWRIGHT_CORE=/path/to/playwright-core.
import { createRequire } from "node:module";
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "../../deploy/cloudflare-pages/dist");
const out = path.join(here, "goldens");
if (!process.env.PLAYWRIGHT_CORE) {
  console.error("set PLAYWRIGHT_CORE=/path/to/playwright-core");
  process.exit(2);
}
const require = createRequire(import.meta.url);
const { chromium } = require(process.env.PLAYWRIGHT_CORE);

const types = { ".html": "text/html", ".js": "text/javascript",
  ".css": "text/css", ".wasm": "application/wasm",
  ".png": "image/png", ".webmanifest": "application/manifest+json" };
const server = http.createServer((req, res) => {
  const url = new URL(req.url, "http://x");
  let file = path.join(dist, url.pathname);
  if (url.pathname === "/" || !fs.existsSync(file))
    file = path.join(dist, "index.html");
  res.setHeader("content-type",
    types[path.extname(file)] || "application/octet-stream");
  fs.createReadStream(file).pipe(res);
});
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;

fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch(
  process.env.CHROMIUM_EXE
    ? { executablePath: process.env.CHROMIUM_EXE } : {});
for (const route of ["home", "search", "library", "player"]) {
  for (const [name, viewport] of [
      ["touch", { width: 412, height: 915 }],
      ["desktop", { width: 1280, height: 800 }]]) {
    const page = await browser.newPage({ viewport });
    // Hold the bundle back so the skeleton is what renders.
    await page.route("**/neonpolis.js*", (r) => r.abort());
    await page.route("**/*.wasm", (r) => r.abort());
    await page.goto(`${base}/#/${route}`);
    await page.waitForTimeout(600);
    await page.screenshot({
      path: path.join(out, `skeleton-${route}-${name}.png`) });
    await page.close();
  }
}
await browser.close();
server.close();
console.log("goldens updated in", out);
