#!/usr/bin/env node
// Anti-regression deploy gate. The Wasm MIME compile error has
// bitten twice: a poisoned service-worker cache entry or an SPA
// fallback HTML body served for a .wasm URL both surface as
// "Incorrect response MIME type. Expected 'application/wasm'".
// This gate fails the deploy unless every .wasm asset is served
// with exactly that type, validates as a module, and a fresh
// browser profile boots with no CompileError or MIME error.
//
// Usage: node verify.mjs <base-url> <dist-dir>
// Env: PLAYWRIGHT_CORE=/path/to/playwright-core (optional; when
// unset the browser boot check is skipped with a warning, but
// the header and validate checks still run and still gate).
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import {
  CANONICAL_ORIGIN, CF_JSD_RE, INLINE_SCRIPT_RE, checkArtworkRefusal,
  checkArtworkYtimg, checkManifestCore, checkSessionHello,
  checkMissingWasm404, checkShellHeaders, checkStringSentinels,
  checkVersionParts, checkWasmKnowsSentinels,
  fetchWithTransportRetry, parseCvr, precacheEntries, sleep,
} from "../../tests/behavior/contracts.mjs";

const [base, dist] = process.argv.slice(2);
if (!base || !dist) {
  console.error("usage: node verify.mjs <base-url> <dist-dir>");
  process.exit(2);
}
const root = base.replace(/\/$/, "");
let failures = 0;
const fail = (msg) => { failures++; console.error("FAIL", msg); };
// Shared contract assertions report through this adapter:
// record the failure and keep checking, so one deploy
// verdict names every broken contract, not just the first.
const assert = (cond, msg) => { if (!cond) fail(msg); };
// Transport-error-only retries live in contracts.mjs.
const fetchLive = fetchWithTransportRetry;

function wasmFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? wasmFiles(path)
      : name.endsWith(".wasm") ? [path] : [];
  });
}

// Wait for Cloudflare Pages edge propagation as one
// consistent snapshot: /version.txt, the shell, sw.js,
// and shell-head.js must all serve the new build before
// any check runs. Polling version.txt alone and then
// fetching each asset once races propagation per asset
// and per edge: a new version.txt beside a previous
// build's shell or worker reads as a precache or bundle
// URL mismatch, and the browser boot then compiles a
// Wasm the new build already replaced. The snapshot
// taken here is the one every check below asserts on,
// so the gate never mixes two builds. On deadline the
// last snapshot stands and the strict checks report the
// exact mismatch instead of a crash.
const localVersion = readFileSync(join(dist, "version.txt"), "utf8").trim();
let versionRes;
let liveVersion = "";
let homeRes;
let homeHtml = "";
let liveSwRes;
let liveSw = "";
let liveHead = "";
const deadline = Date.now() + 180_000;
while (true) {
  try {
    versionRes = await fetchLive(`${root}/version.txt`,
      { cache: "no-store" }, 2);
    liveVersion = (await versionRes.text()).trim();
    homeRes = await fetchLive(root + "/", {}, 2);
    homeHtml = await homeRes.text();
    liveSwRes = await fetchLive(`${root}/sw.js`,
      { cache: "no-store" }, 2);
    liveSw = await liveSwRes.text();
    const headRes = await fetchLive(
      `${root}/shell-head.js?__v=${localVersion}`,
      { cache: "no-store" }, 2);
    liveHead = await headRes.text();
    if (versionRes.status === 200 &&
        liveVersion === localVersion &&
        homeHtml.includes(`src="neonpolis.js?__v=${localVersion}"`) &&
        liveSw.includes(`const BUILD_HASH = "${localVersion}"`) &&
        liveHead.includes(`window.__BUILD_HASH__="${localVersion}"`))
      break;
  } catch (e) {
    if (Date.now() >= deadline) {
      fail(`live snapshot unreachable: ${e.cause?.code || e.message}`);
      console.error(`${failures} gate failure(s)`);
      process.exit(1);
    }
  }
  if (Date.now() >= deadline) break;
  await sleep(2000);
}

const files = wasmFiles(dist);
if (files.length === 0) fail(`no .wasm files under ${dist}`);
for (const file of files) {
  const rel = relative(dist, file);
  const bytes = readFileSync(file);
  if (!WebAssembly.validate(bytes)) fail(`${rel}: local module does not validate`);
  const res = await fetchLive(`${root}/${rel}`, { method: "HEAD" });
  const type = res.headers.get("content-type");
  if (res.status !== 200) fail(`${rel}: live status ${res.status}`);
  if (type !== "application/wasm")
    fail(`${rel}: live Content-Type ${JSON.stringify(type)}, want exactly application/wasm`);
  else console.log(`ok ${rel} ${bytes.length} bytes, application/wasm, validates`);
}

{
  const before = failures;
  await checkMissingWasm404(
    fetchLive, root, assert, "verify-missing-asset.wasm");
  if (failures === before) console.log("ok missing .wasm returns 404");
}

// Update check contract: /version.txt serves the build hash
// baked into shell-head.js and sw.js, past every cache.
if (versionRes.status !== 200) fail(`version.txt live status ${versionRes.status}`);
if (liveVersion !== localVersion)
  fail(`version.txt live ${liveVersion} != dist ${localVersion}`);
checkVersionParts({
  version: liveVersion,
  cacheControl: versionRes.headers.get("cache-control"),
  headText: liveHead, swText: liveSw,
}, assert);
for (const name of ["index.html", "shell-head.js", "sw.js"]) {
  if (!readFileSync(join(dist, name), "utf8").includes(localVersion))
    fail(`${name} does not carry build hash ${localVersion}`);
}
if (liveVersion === localVersion) console.log(`ok version.txt build hash ${liveVersion}, no-store`);

// Canonical base URL and the shared shell-header contract
// (exact script/style CSP, directives, isolation, nosniff,
// no-referrer, Permissions-Policy, HSTS): contracts.mjs,
// shared with the behavior gate so the two cannot drift.
const CANONICAL = CANONICAL_ORIGIN + "/";
// homeRes/homeHtml are the propagation snapshot above.
const failuresBeforeHeaders = failures;
const csp = checkShellHeaders(homeRes.headers, assert, { hsts: true });
if (failures === failuresBeforeHeaders)
  console.log("ok CSP script-src/style-src exact, no unsafe-inline/eval");
if (readFileSync(join(dist, "neonpolis.js"), "utf8")
    .includes("eval-source-map"))
  fail("dist neonpolis.js is a webpack eval-devtool development bundle; deploy the production distribution (script-src has no unsafe-eval)");
else console.log("ok dist bundle is not an eval-devtool development bundle");
// The artwork proxy refusal half of the allowlist contract
// is shared; the allowlisted-host checks stay below with
// the rest of the proxy contract.
const artworkRefusalOk = await (async () => {
  const before = failures;
  await checkArtworkRefusal(fetchLive, root, assert);
  return failures === before;
})();

if (!homeHtml.includes(`rel="canonical" href="${CANONICAL}"`))
  fail("index.html canonical is not the canonical base URL");
if (!homeHtml.includes(`property="og:url" content="${CANONICAL}"`))
  fail("index.html og:url is not the canonical base URL");
// The shell must load the bundle under its build-versioned
// URL (patch 0065). The plain neonpolis.js URL has been
// served stale and immutable from shared edge caches across
// builds, pairing a current shell with a previous build's
// bundle and its deleted Wasm: the app never boots, or its
// strings garble. A fresh-profile boot from one location
// cannot catch a stale entry at another, so assert the
// versioned URL itself, live and in dist.
if (!homeHtml.includes(`src="neonpolis.js?__v=${liveVersion}"`))
  fail(`live index.html does not load neonpolis.js?__v=${liveVersion} (plain stable URL can be edge-cached stale)`);
else console.log("ok shell loads build-versioned bundle URL");
if (!readFileSync(join(dist, "index.html"), "utf8")
    .includes(`src="neonpolis.js?__v=${localVersion}"`))
  fail(`dist index.html does not load neonpolis.js?__v=${localVersion}`);
// Cold-start preloads (patch 0090): the bundle and every
// top-level Wasm module must be preloaded from the head, or
// the modules are discovered only once the bundle script at
// the end of the body runs and the largest downloads start
// last, in series. The Wasm preloads must not carry
// crossorigin: both instantiateStreaming fetches use
// same-origin credentials, and an anonymous preload would
// miss and download each module a second time.
const distHtml = readFileSync(join(dist, "index.html"), "utf8");
for (const [label, html, version] of [
    ["live", homeHtml, liveVersion],
    ["dist", distHtml, localVersion]]) {
  if (!html.includes(
      `<link rel="preload" href="neonpolis.js?__v=${version}" as="script"`))
    fail(`${label} index.html does not preload the versioned bundle`);
  for (const file of files) {
    const rel = relative(dist, file);
    if (rel.includes("/")) continue;
    const tag = `<link rel="preload" href="${rel}" as="fetch" type="application/wasm"`;
    if (!html.includes(tag))
      fail(`${label} index.html does not preload ${rel}`);
    else if (html.slice(html.indexOf(tag)).split(">")[0]
        .includes("crossorigin"))
      fail(`${label} ${rel} preload carries crossorigin (would double-download)`);
  }
}
console.log("ok cold-start preloads for bundle and Wasm");
// Shell script contract (patch 0109): no inline script or
// inline event handler may return to the shell, or the
// tightened script-src above blocks it and the shell
// half-boots; the external shell scripts must load under
// their build-versioned URLs (a stale shell-head.js pairs
// this shell with a previous build's hash and totals),
// shell.js must be preloaded like the bundle, and the
// stamped shell-head.js must carry this build's hash and
// load totals, live and in dist.
// Strip exactly Cloudflare's injected JSD script from
// the live check (contracts.mjs); dist stays strict, and
// any other live inline script still fails.
const cfJsd = CF_JSD_RE;
const cfInjected = cfJsd.test(homeHtml);
if (cfInjected)
  console.warn("WARN live HTML carries Cloudflare's injected JSD inline script (blocked by script-src; owner can disable JavaScript Detections for this hostname)");
for (const [label, html, version] of [
    ["live", homeHtml.replace(cfJsd, ""), liveVersion],
    ["dist", distHtml, localVersion]]) {
  if (INLINE_SCRIPT_RE.test(html))
    fail(`${label} index.html carries an inline script (patch 0109)`);
  if (/\son[a-z]+\s*=/i.test(html))
    fail(`${label} index.html carries an inline event handler (patch 0109)`);
  if ((html.match(/<!--/g) || []).length !==
      (html.match(/-->/g) || []).length)
    fail(`${label} index.html carries stray HTML comment text`);
  for (const name of ["shell-head.js", "shell.js"])
    if (!html.includes(`src="${name}?__v=${version}"`))
      fail(`${label} index.html does not load ${name}?__v=${version}`);
  if (!html.includes(
      `<link rel="preload" href="shell.js?__v=${version}" as="script"`))
    fail(`${label} index.html does not preload the versioned shell.js`);
}
const distHead = readFileSync(join(dist, "shell-head.js"), "utf8");
if (!distHead.includes(`window.__BUILD_HASH__="${localVersion}"`))
  fail(`dist shell-head.js does not carry build hash ${localVersion}`);
if (!/window\.__LOAD_TOTALS__=\{files:\d+,bytes:\d+\};/.test(distHead))
  fail("dist shell-head.js load totals are not stamped");
for (const name of ["shell-head.js", "shell.js"]) {
  const res = await fetchLive(`${root}/${name}?__v=${liveVersion}`,
    { cache: "no-store" });
  const text = await res.text();
  if (res.status !== 200)
    fail(`${name} live status ${res.status}`);
  if (!(res.headers.get("content-type") || "").includes("javascript"))
    fail(`${name} live Content-Type ${JSON.stringify(res.headers.get("content-type"))}, want javascript`);
  if (name === "shell-head.js" &&
      !text.includes(`window.__BUILD_HASH__="${liveVersion}"`))
    fail(`live shell-head.js does not carry build hash ${liveVersion}`);
}
console.log("ok shell scripts external, versioned, stamped; no inline script");
// Shell style contract (patch 0110): no inline <style>
// element or style attribute may return to the shell, or
// the tightened style-src above blocks it and the shell
// renders unstyled; the external style sheet must load
// under its build-versioned URL, live and in dist.
for (const [label, html, version] of [
    ["live", homeHtml, liveVersion],
    ["dist", distHtml, localVersion]]) {
  if (/<style[\s>]/i.test(html))
    fail(`${label} index.html carries an inline style element (patch 0110)`);
  if (/\sstyle\s*=/i.test(html))
    fail(`${label} index.html carries a style attribute (patch 0110)`);
  if (!html.includes(
      `<link rel="stylesheet" href="shell.css?__v=${version}">`))
    fail(`${label} index.html does not load shell.css?__v=${version}`);
}
const SHELL_CSS_RULES = [
  "#shell svg{width:24px;height:24px;fill:currentColor}",
  "#shell .nav .ind{width:56px;height:32px",
  "#shell .chips{height:48px",
  "#shell .shelf{padding:0 16px 16px",
  "@media(min-width:600px)",
];
for (const rule of SHELL_CSS_RULES)
  if (!readFileSync(join(dist, "shell.css"), "utf8").includes(rule))
    fail(`dist shell.css missing rule ${rule}`);
{
  const res = await fetchLive(`${root}/shell.css?__v=${liveVersion}`,
    { cache: "no-store" });
  const text = await res.text();
  if (res.status !== 200)
    fail(`shell.css live status ${res.status}`);
  if (!(res.headers.get("content-type") || "").includes("text/css"))
    fail(`shell.css live Content-Type ${JSON.stringify(res.headers.get("content-type"))}, want text/css`);
  for (const rule of SHELL_CSS_RULES)
    if (!text.includes(rule))
      fail(`live shell.css missing rule ${rule}`);
}
console.log("ok shell style sheet external, versioned; no inline style");
// Asset precache: the worker must precache every asset
// in dist at install, so one online visit boots offline
// and an update downloads in the background while the
// old build keeps playing. A partial list (shell, bundle,
// and Wasm only) shipped silently before: the app still
// booted online, then stalled offline on the first
// composeResources or sqlite fetch, so assert the exact
// stamped list, live and in dist. Left out by design:
// the Pages config, version.txt, and sw.js itself.
function allFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? allFiles(path) : [path];
  });
}
const VERSIONED = new Set(["shell-head.js", "shell.js",
  "shell.css", "neonpolis.js"]);
const NOT_ASSETS = new Set(["_headers", "_routes.json",
  "version.txt", "sw.js"]);
const expectedPrecache = allFiles(dist).map((f) => {
  const rel = relative(dist, f).split("\\").join("/");
  if (NOT_ASSETS.has(rel)) return null;
  // Keep '+' literal, matching deploy's quoting: the app
  // fetches values-b+hi+Latn/... with a literal plus.
  const url = "/" + rel.split("/").map((seg) =>
    encodeURIComponent(seg).replace(/%2B/g, "+")).join("/");
  return VERSIONED.has(rel) ? `${url}?__v=${localVersion}` : url;
}).filter(Boolean).sort();
const distSw = readFileSync(join(dist, "sw.js"), "utf8");
if (distSw.includes("Deploy stamps every dist asset precache URL"))
  fail("dist sw.js still carries the precache placeholder");
const distEntries = precacheEntries(distSw);
if (JSON.stringify(distEntries) !== JSON.stringify(expectedPrecache))
  fail(`dist sw.js ASSET_URLS ${JSON.stringify(distEntries)} != ` +
    `expected ${JSON.stringify(expectedPrecache)}`);
if (liveSwRes.status !== 200) fail(`sw.js live status ${liveSwRes.status}`);
if (!liveSw.includes(`const BUILD_HASH = "${liveVersion}"`))
  fail(`live sw.js does not carry build hash ${liveVersion}`);
const liveEntries = precacheEntries(liveSw);
if (JSON.stringify(liveEntries) !== JSON.stringify(expectedPrecache))
  fail(`live sw.js ASSET_URLS ${JSON.stringify(liveEntries)} != ` +
    `expected ${JSON.stringify(expectedPrecache)}`);
else console.log("ok asset precache list",
  `${liveEntries.length} assets`);
let manifest = {};
try {
  manifest = await (await fetchLive(root + "/manifest.webmanifest")).json();
} catch (e) {
  fail(`manifest is not JSON: ${e.cause?.code || e.message}`);
}
const shortcuts = checkManifestCore(manifest, assert);
console.log("ok manifest shortcuts", shortcuts.join(" "));
if (csp) console.log("ok CSP enforced, canonical base URL", CANONICAL);
// No-referrer header is in the shared shell-header check;
// the meta is dist/live identity and stays here.
if (!homeHtml.includes('<meta name="referrer" content="no-referrer">'))
  fail("index.html missing no-referrer meta");
else console.log("ok no-referrer header + meta");
const link = homeRes.headers.get("link") || "";
if (!link.includes(`<${CANONICAL}>; rel="canonical"`))
  fail(`Link header ${JSON.stringify(link)}, want canonical ${CANONICAL}`);
else console.log("ok Link rel=canonical header");
// The pages.dev hostname is not a second home: it redirects to
// the canonical domain, preserving path and query.
const redir = await fetchLive(
  "https://metrolist-web.pages.dev/verify-redirect?x=1",
  { redirect: "manual" });
const location = redir.headers.get("location") || "";
if (redir.status !== 301 ||
    location !== `${CANONICAL}verify-redirect?x=1`)
  fail(`pages.dev redirect ${redir.status} -> ${JSON.stringify(location)}, want 301 -> ${CANONICAL}verify-redirect?x=1`);
else console.log("ok pages.dev redirects to canonical, path+query preserved");
if (root + "/" !== CANONICAL)
  fail(`verify base ${root}/ is not canonical ${CANONICAL}`);

// API proxy contract: sessionHello must reach the real
// proxy origin, repeated, not once: a flapping proxy
// origin (530 Error 1016) must fail the gate, not slip
// through on a single lucky request. One attempt is the
// shared check in contracts.mjs.
let helloOk = 0;
for (let attempt = 1; attempt <= 5; attempt++)
  if (await checkSessionHello(fetchLive, root, assert)) helloOk++;
if (helloOk === 5)
  console.log("ok sessionHello reaches proxy origin (5/5)");
// Artwork proxy: ytimg sends no CORS headers; /artwork must
// return the image same-origin, and refuse other hosts.
{
  const before = failures;
  await checkArtworkYtimg(fetchLive, root, assert);
  if (failures === before)
    console.log("ok artwork proxy serves ytimg same-origin");
}
const mix = await fetchLive(`${root}/artwork?u=${encodeURIComponent("https://music.youtube.com/mixart?list=RDtwOUyTZDYvs")}`);
if (mix.status === 403)
  fail("artwork proxy mixart: host refused, want allowlisted");
else console.log("ok artwork proxy allowlists music.youtube.com mixart");
// googleusercontent/ggpht artwork (patch 0111): the hosts
// send Access-Control-Allow-Origin but no allow-headers,
// and Coil's cache-control: only-if-cached probe makes
// the direct fetch preflight and fail CORS on a fresh
// boot. The worker must route those suffixes through
// /artwork (asserted in dist and live sw.js, since a
// dropped patch otherwise only shows as a console error
// when home happens to carry such artwork), and the
// proxy must serve a yt3 thumbnail same-origin.
for (const [label, swText] of [["dist", distSw], ["live", liveSw]])
  for (const suffix of [".googleusercontent.com", ".ggpht.com"])
    if (!swText.includes(`hostname.endsWith("${suffix}")`))
      fail(`${label} sw.js does not route ${suffix} artwork via /artwork (patch 0111)`);
const yt3 = await fetchLive(`${root}/artwork?u=${encodeURIComponent("https://yt3.googleusercontent.com/rxBhiakourW7eVAdmEtdgGjQ1B7_a0ymD0w39U_vIMiziBb-5fiN7mI9SsX8poDDzffqnAXAF4vaTxY=s256")}`);
if (yt3.status !== 200 || !(yt3.headers.get("content-type") || "").startsWith("image/"))
  fail(`artwork proxy yt3: status ${yt3.status} type ${yt3.headers.get("content-type")}`);
else console.log("ok artwork proxy serves yt3 googleusercontent same-origin, worker routes it there");
if (artworkRefusalOk)
  console.log("ok artwork proxy refuses non-allowlisted host");

// Font/text contract. Compose strings are sliced by byte offset
// from .cvr files at stable URLs; a stale or HTML-poisoned .cvr
// paired with a new Wasm renders truncated, blank, and mojibake
// text. The .cvr must revalidate and serve as octet-stream.
const cvrPath = "composeResources/com.metrolist.shared.generated.resources/values/strings.commonMain.cvr";
const cvrRes = await fetchLive(`${root}/${cvrPath}`, { method: "HEAD" });
const cvrType = cvrRes.headers.get("content-type");
const cvrCache = cvrRes.headers.get("cache-control") || "";
if (cvrRes.status !== 200) fail(`strings .cvr live status ${cvrRes.status}`);
if (cvrType !== "application/octet-stream")
  fail(`strings .cvr Content-Type ${JSON.stringify(cvrType)}, want application/octet-stream`);
if (!cvrCache.includes("no-store"))
  fail(`strings .cvr Cache-Control ${JSON.stringify(cvrCache)}, want no-store`);
else console.log("ok strings .cvr octet-stream, no-store");
// Stable-URL scripts must never be HTTP-cached across builds:
// immutable neonpolis.js paired a new shell with the previous
// build's bundle/resources until a manual shift-refresh.
// Check the build-versioned URL the service worker fetches:
// the unversioned URL may still sit in edge/browser caches
// under the old immutable header, which versioning bypasses.
const jsRes = await fetchLive(`${root}/neonpolis.js?__v=${liveVersion}`, { method: "HEAD" });
const jsCache = jsRes.headers.get("cache-control") || "";
if (jsRes.status !== 200) fail(`neonpolis.js live status ${jsRes.status}`);
if (!jsCache.includes("no-store") || jsCache.includes("immutable"))
  fail(`neonpolis.js Cache-Control ${JSON.stringify(jsCache)}, want no-store`);
else console.log("ok neonpolis.js no-store");
// Single-build string consistency (contracts.mjs): the
// .cvr sentinels exact, every sentinel key known to the
// app Wasm, and -- deploy-gate only, it has the dist --
// every base .cvr key known to the Wasm, so a mixed dist
// fails here, before it ships.
const resDir = join(dist, "composeResources/com.metrolist.shared.generated.resources");
const baseStrings = parseCvr(
  readFileSync(join(resDir, "values/strings.commonMain.cvr"), "utf8"));
const enStrings = parseCvr(
  readFileSync(join(resDir, "values-en/strings.commonMain.cvr"), "utf8"));
checkStringSentinels(baseStrings, enStrings, assert);
const appWasm = files.map((f) => readFileSync(f))
  .sort((a, b) => b.length - a.length)[0];
checkWasmKnowsSentinels(appWasm, assert);
let unknownKeys = 0;
for (const key of baseStrings.keys())
  if (!appWasm.includes(Buffer.from(key))) unknownKeys++;
if (unknownKeys > 0)
  fail(`strings .cvr has ${unknownKeys} keys the app Wasm does not know (mixed-build dist?)`);
else if (failures === 0)
  console.log(`ok strings .cvr/Wasm single-build consistency (${baseStrings.size} base keys, Library sentinels exact)`);

// Dynamic glyph fallback (Noto subsets from
// fonts.gstatic.com) must not be CSP/COEP-blocked, or
// non-Roboto glyphs are tofu: font-src is in the shared
// CSP directive list, and the boot check below fetches a
// subset from the page to prove it loads.
if (csp.includes("https://fonts.gstatic.com"))
  console.log("ok CSP allows gstatic font fallback");

// Bundled Google Sans Flex is the default family: all four
// weights must serve live as real TTFs, or the app silently
// falls back to the system family while the Fonts page
// claims Google Sans Flex is active.
for (const weight of ["Regular", "Medium", "SemiBold", "Bold"]) {
  const res = await fetchLive(`${root}/fonts/GoogleSansFlex-${weight}.ttf`);
  const bytes = new Uint8Array(await res.arrayBuffer());
  const magic = bytes.length >= 4
    ? (bytes[0] << 24) | (bytes[1] << 16) | (bytes[2] << 8) | bytes[3]
    : 0;
  if (res.status !== 200 || magic !== 0x00010000)
    fail(`bundled font ${weight}: status ${res.status}, magic ${magic.toString(16)}`);
  else console.log(`ok bundled Google Sans Flex ${weight} serves as TTF`);
}

const pwPath = process.env.PLAYWRIGHT_CORE;
if (!pwPath) {
  console.warn("WARN PLAYWRIGHT_CORE unset: fresh-profile boot check skipped");
} else {
  let browser;
  try {
    const { createRequire } = await import("node:module");
    const { chromium } = createRequire(import.meta.url)(pwPath);
    browser = await chromium.launch();
    const page = await (await browser.newContext()).newPage();
    const errors = [];
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    page.on("pageerror", (e) => errors.push(String(e)));
    await page.goto(root + "/", { waitUntil: "load", timeout: 60000 });
    // Boot is done when the first Compose frame removes
    // #shell, not after a fixed sleep: a slow edge or a
    // cold Wasm compile past 20 s read as a boot/OCR
    // failure on a healthy build, and a fast boot wasted
    // the difference under the deploy lock. The settle
    // after removal lets home content publish before the
    // console and screenshot checks.
    await page.waitForFunction(
      () => !document.getElementById("shell"),
      null, { timeout: 90000 });
    await page.waitForTimeout(5000);
    // Resize after boot: shell builder must not throw once the
    // shell is removed (null textContent regression).
    await page.setViewportSize({ width: 900, height: 700 });
    await page.waitForTimeout(500);
    const bad = errors.filter((e) =>
      /CompileError|MIME|WebAssembly|Content Security Policy|Refused to|CORS|textContent|Cache.*match|502/i.test(e)
      // The one tolerated console error: script-src
      // blocking Cloudflare's injected JSD inline script
      // (see cfInjected above). Its hash changes per ray,
      // so match the violation shape, only when the
      // injection was actually present in live HTML.
      && !(cfInjected && /Executing inline script violates/.test(e)));
    for (const e of bad) fail(`fresh-profile console: ${e}`);
    if (bad.length === 0) console.log("ok fresh-profile boot: no CompileError/MIME console errors");
    // A Noto fallback subset must actually load from the page
    // origin under the live CSP/COEP, not just be allowed on paper.
    const fontStatus = await page.evaluate(async () => {
      const url = "https://fonts.gstatic.com/s/notocoloremoji/v39/Yq6P-KqIXTD0t4D9z1ESnKM3-HpFabsE4tq3luCC7p-aXxcn.0.woff2";
      try { return (await fetch(url)).status; } catch (e) { return String(e); }
    });
    if (fontStatus !== 200) fail(`gstatic font fallback fetch from page: ${fontStatus}`);
    else console.log("ok gstatic font fallback loads from page");
    // No-tofu sample: OCR home and Library screenshots when
    // tesseract is available. Library is the mixed-build canary:
    // its chips, FAB, and nav label garble first when the Wasm
    // and .cvr come from different builds.
    const { execFileSync } = await import("node:child_process");
    const ocr = (shot) => {
      try {
        return execFileSync("tesseract", ["stdin", "stdout"], { input: shot }).toString();
      } catch (e) {
        if (e.code !== "ENOENT") throw e;
        return null;
      }
    };
    const homeText = ocr(await page.screenshot());
    if (homeText === null) {
      console.warn("WARN tesseract absent: screenshot text check skipped");
    } else {
      const words = ["Home", "Search", "Library"].filter((w) => homeText.includes(w));
      if (words.length < 2)
        fail(`home screenshot OCR found ${JSON.stringify(words)}, want nav text intact; OCR starts ${JSON.stringify(homeText.slice(0, 200))}`);
      else console.log(`ok home screenshot text intact (${words.join(", ")})`);
      await page.goto(root + "/#library", { waitUntil: "load", timeout: 60000 });
      await page.waitForTimeout(8000);
      const libText = ocr(await page.screenshot());
      const chips = ["Tracks", "Artists", "Albums", "Playlists", "Downloaded", "New playlist"]
        .filter((w) => libText.includes(w));
      if (!libText.includes("Library") || chips.length < 4)
        fail(`Library screenshot OCR found Library=${libText.includes("Library")} chips=${JSON.stringify(chips)}, want Library title and at least 4 intact chips/FAB; OCR starts ${JSON.stringify(libText.slice(0, 300))}`);
      else console.log(`ok Library screenshot text intact (${chips.join(", ")})`);
    }
  } catch (e) {
    // A launch, navigation, or boot-timeout error is a
    // gate failure with a verdict, not an uncaught stack
    // that leaves the deploy outcome ambiguous.
    fail(`fresh-profile boot: ${e.message.split("\n")[0]}`);
  } finally {
    await browser?.close();
  }
}

if (failures > 0) { console.error(`${failures} gate failure(s)`); process.exit(1); }
console.log("deploy gate passed");
