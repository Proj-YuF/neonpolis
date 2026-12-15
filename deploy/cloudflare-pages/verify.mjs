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

const [base, dist] = process.argv.slice(2);
if (!base || !dist) {
  console.error("usage: node verify.mjs <base-url> <dist-dir>");
  process.exit(2);
}
const root = base.replace(/\/$/, "");
let failures = 0;
const fail = (msg) => { failures++; console.error("FAIL", msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Live fetches retry transport errors only, with backoff:
// an egress proxy or edge connection closing mid-request
// (UND_ERR_SOCKET) otherwise crashes the gate with an
// uncaught stack and no verdict, on a healthy deploy.
// HTTP statuses are never retried here: a 404, 403, or
// 530 is the answer the checks below assert on, and
// retrying it would mask exactly the regressions and
// origin flapping the gate exists to catch.
async function fetchLive(url, opts = {}, attempts = 5) {
  let last;
  for (let i = 1; i <= attempts; i++) {
    try { return await fetch(url, opts); }
    catch (e) {
      last = e;
      if (i < attempts) await sleep(1000 * i);
    }
  }
  throw last;
}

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
        homeHtml.includes(`src="metrolist.js?__v=${localVersion}"`) &&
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

// A missing asset must 404, never SPA-fallback to HTML 200: that
// HTML body is what poisons caches and breaks streaming compile.
const missing = await fetchLive(`${root}/verify-missing-asset.wasm`, { method: "HEAD" });
if (missing.status !== 404)
  fail(`missing .wasm returned ${missing.status}, want 404 (SPA fallback poisons caches)`);
else console.log("ok missing .wasm returns 404");

// Update check contract: /version.txt serves the build hash
// baked into shell-head.js and sw.js, past every cache.
if (versionRes.status !== 200) fail(`version.txt live status ${versionRes.status}`);
if (!/^[0-9a-f]{16}$/.test(liveVersion)) fail(`version.txt ${JSON.stringify(liveVersion)} is not a build hash`);
if (liveVersion !== localVersion)
  fail(`version.txt live ${liveVersion} != dist ${localVersion}`);
const versionCache = versionRes.headers.get("cache-control") || "";
if (!versionCache.includes("no-store"))
  fail(`version.txt Cache-Control ${JSON.stringify(versionCache)}, want no-store`);
for (const name of ["index.html", "shell-head.js", "sw.js"]) {
  if (!readFileSync(join(dist, name), "utf8").includes(localVersion))
    fail(`${name} does not carry build hash ${localVersion}`);
}
if (liveVersion === localVersion) console.log(`ok version.txt build hash ${liveVersion}, no-store`);

// Canonical base URL and CSP contract.
const CANONICAL = "https://metrolist-web.yuri.foundation/";
// homeRes/homeHtml are the propagation snapshot above.
const csp = homeRes.headers.get("content-security-policy") || "";
for (const directive of ["default-src 'none'", "script-src 'self'",
    "worker-src 'self'", "frame-ancestors 'none'", "object-src 'none'",
    "connect-src 'self' https: wss:", "img-src https: data: blob:", "media-src https: data: blob:",
    "font-src 'self' data: https://fonts.gstatic.com"])
  if (!csp.includes(directive)) fail(`CSP missing ${directive}: ${JSON.stringify(csp)}`);
// Script CSP contract (patch 0109): the shell scripts are
// external files, so script-src must not re-admit inline
// script, and must not grow sources beyond same-origin
// plus 'wasm-unsafe-eval' for WebAssembly compilation.
// 'unsafe-eval' is gone: only the development bundle's
// webpack eval devtool needed it, and the production
// bundle is what deploys (deploy.sh refuses a development
// bundle at assembly; the dist check below is the second
// lock). An 'unsafe-inline' or 'unsafe-eval' regression
// would silently reopen injection, so assert the exact
// directive, not a substring.
const scriptSrc = (csp.split(";").map((d) => d.trim())
  .find((d) => d.startsWith("script-src ")) || "");
if (scriptSrc !== "script-src 'self' 'wasm-unsafe-eval'")
  fail(`CSP script-src ${JSON.stringify(scriptSrc)}, want exactly "script-src 'self' 'wasm-unsafe-eval'" (no unsafe-inline, no unsafe-eval)`);
else console.log("ok CSP script-src has no unsafe-inline or unsafe-eval");
if (readFileSync(join(dist, "metrolist.js"), "utf8")
    .includes("eval-source-map"))
  fail("dist metrolist.js is a webpack eval-devtool development bundle; deploy the production distribution (script-src has no unsafe-eval)");
else console.log("ok dist bundle is not an eval-devtool development bundle");
// Style CSP contract (patch 0110): the shell style sheet
// is an external file, so style-src must not re-admit
// inline style. The one hash allowance is Compose
// Multiplatform's own shadow-root <style> element (the
// :host user-select / canvas sizing sheet it injects at
// boot; its text is fixed by the pinned Compose version,
// and the fresh-profile boot check below fails on any
// CSP console error if an upgrade changes it). Compose
// and shell style attributes are set through CSSOM
// (element.style), which CSP does not govern, so no
// style-src-attr allowance is needed. The former
// fonts.googleapis.com source is gone: nothing loads a
// stylesheet from it (dynamic glyph fallback is FontFace
// loads under font-src). Assert the exact directive.
const styleSrc = (csp.split(";").map((d) => d.trim())
  .find((d) => d.startsWith("style-src ")) || "");
const wantStyleSrc = "style-src 'self' " +
  "'sha256-Hm/tualSbYtFIS/krGDX1T6/lqsNMaVM5uCgDTlC8o4='";
if (styleSrc !== wantStyleSrc)
  fail(`CSP style-src ${JSON.stringify(styleSrc)}, want exactly ${JSON.stringify(wantStyleSrc)} (no unsafe-inline)`);
else console.log("ok CSP style-src has no unsafe-inline");
// Security-header contract: the shell must not be sniffable
// into another type, must pin HTTPS, and must not hand out
// device capabilities the app never uses.
if (homeRes.headers.get("x-content-type-options") !== "nosniff")
  fail("home X-Content-Type-Options is not nosniff");
if (!(homeRes.headers.get("strict-transport-security") || "").includes("max-age="))
  fail("home Strict-Transport-Security missing");
const permissions = homeRes.headers.get("permissions-policy") || "";
for (const feature of ["camera=()", "microphone=()", "geolocation=()", "payment=()"])
  if (!permissions.includes(feature))
    fail(`Permissions-Policy missing ${feature}: ${JSON.stringify(permissions)}`);
// The artwork proxy is allowlist-only and its refusals are
// inert documents: a disallowed host answers 403 with
// nosniff and a sandbox CSP, never a relayed body.
const artworkRes = await fetchLive(
  `${root}/artwork?u=${encodeURIComponent("https://example.com/x.png")}`);
if (artworkRes.status !== 403)
  fail(`artwork disallowed host returned ${artworkRes.status}, want 403`);
if (artworkRes.headers.get("x-content-type-options") !== "nosniff")
  fail("artwork refusal X-Content-Type-Options is not nosniff");
if (!(artworkRes.headers.get("content-security-policy") || "").includes("sandbox"))
  fail("artwork refusal CSP has no sandbox");
await artworkRes.text();

if (!homeHtml.includes(`rel="canonical" href="${CANONICAL}"`))
  fail("index.html canonical is not the canonical base URL");
if (!homeHtml.includes(`property="og:url" content="${CANONICAL}"`))
  fail("index.html og:url is not the canonical base URL");
// The shell must load the bundle under its build-versioned
// URL (patch 0065). The plain metrolist.js URL has been
// served stale and immutable from shared edge caches across
// builds, pairing a current shell with a previous build's
// bundle and its deleted Wasm: the app never boots, or its
// strings garble. A fresh-profile boot from one location
// cannot catch a stale entry at another, so assert the
// versioned URL itself, live and in dist.
if (!homeHtml.includes(`src="metrolist.js?__v=${liveVersion}"`))
  fail(`live index.html does not load metrolist.js?__v=${liveVersion} (plain stable URL can be edge-cached stale)`);
else console.log("ok shell loads build-versioned bundle URL");
if (!readFileSync(join(dist, "index.html"), "utf8")
    .includes(`src="metrolist.js?__v=${localVersion}"`))
  fail(`dist index.html does not load metrolist.js?__v=${localVersion}`);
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
      `<link rel="preload" href="metrolist.js?__v=${version}" as="script"`))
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
// Cloudflare JavaScript Detections injects its own
// inline script into live HTML (the __CF$cv$params
// loader for /cdn-cgi/challenge-platform/scripts/jsd/).
// It is not in dist, script-src blocks it, and only
// the owner can turn the injection off in the
// Cloudflare dashboard. Strip exactly that script
// from the live check so the gate stays usable; dist
// stays strict, and any other live inline script
// still fails.
const cfJsd = /<script>\(function\(\)\{function c\(\)\{[\s\S]*?__CF\$cv\$params[\s\S]*?\/cdn-cgi\/challenge-platform\/scripts\/jsd\/main\.js[\s\S]*?<\/script>/;
const cfInjected = cfJsd.test(homeHtml);
if (cfInjected)
  console.warn("WARN live HTML carries Cloudflare's injected JSD inline script (blocked by script-src; owner can disable JavaScript Detections for this hostname)");
for (const [label, html, version] of [
    ["live", homeHtml.replace(cfJsd, ""), liveVersion],
    ["dist", distHtml, localVersion]]) {
  if (/<script(?![^>]*\bsrc=)/.test(html))
    fail(`${label} index.html carries an inline script (patch 0109)`);
  if (/\son[a-z]+\s*=/i.test(html))
    fail(`${label} index.html carries an inline event handler (patch 0109)`);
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
if (!readFileSync(join(dist, "shell.css"), "utf8")
    .includes("#shell"))
  fail("dist shell.css does not carry the shell rules");
{
  const res = await fetchLive(`${root}/shell.css?__v=${liveVersion}`,
    { cache: "no-store" });
  const text = await res.text();
  if (res.status !== 200)
    fail(`shell.css live status ${res.status}`);
  if (!(res.headers.get("content-type") || "").includes("text/css"))
    fail(`shell.css live Content-Type ${JSON.stringify(res.headers.get("content-type"))}, want text/css`);
  if (!text.includes("#shell"))
    fail("live shell.css does not carry the shell rules");
}
console.log("ok shell style sheet external, versioned; no inline style");
// Shell/bundle/Wasm precache (patch 0095, shell scripts
// patch 0109, shell style sheet patch 0110): the worker
// must precache the versioned shell scripts and style
// sheet, the versioned bundle, and every Wasm
// module in dist at install, so an update downloads in the
// background while the old build keeps playing and a
// repeat visit survives HTTP-cache eviction. An empty
// or partial list ships silently otherwise: the app
// still boots, just slowly and mixed-cache-prone, so
// assert the exact stamped list, live and in dist.
const expectedPrecache = [
  `/shell-head.js?__v=${localVersion}`,
  `/shell.js?__v=${localVersion}`,
  `/shell.css?__v=${localVersion}`,
  `/metrolist.js?__v=${localVersion}`,
  ...files.map((f) => "/" + relative(dist, f)).sort(),
].sort();
function precacheEntries(swText) {
  const m = swText.match(/const BUNDLE_URLS = \[([\s\S]*?)\];/);
  if (!m) return null;
  return [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]).sort();
}
const distSw = readFileSync(join(dist, "sw.js"), "utf8");
if (distSw.includes("Deploy stamps shell/bundle/Wasm precache URLs"))
  fail("dist sw.js still carries the precache placeholder (patch 0095)");
const distEntries = precacheEntries(distSw);
if (JSON.stringify(distEntries) !== JSON.stringify(expectedPrecache))
  fail(`dist sw.js BUNDLE_URLS ${JSON.stringify(distEntries)} != ` +
    `expected ${JSON.stringify(expectedPrecache)}`);
// liveSwRes/liveSw are the propagation snapshot above.

if (liveSwRes.status !== 200) fail(`sw.js live status ${liveSwRes.status}`);
if (!liveSw.includes(`const BUILD_HASH = "${liveVersion}"`))
  fail(`live sw.js does not carry build hash ${liveVersion}`);
const liveEntries = precacheEntries(liveSw);
if (JSON.stringify(liveEntries) !== JSON.stringify(expectedPrecache))
  fail(`live sw.js BUNDLE_URLS ${JSON.stringify(liveEntries)} != ` +
    `expected ${JSON.stringify(expectedPrecache)}`);
else console.log("ok bundle/Wasm precache list", liveEntries.join(" "));
let manifest = {};
try {
  manifest = await (await fetchLive(root + "/manifest.webmanifest")).json();
} catch (e) {
  fail(`manifest is not JSON: ${e.cause?.code || e.message}`);
}
for (const key of ["id", "start_url", "scope"])
  if (manifest[key] !== "/")
    fail(`manifest ${key} ${JSON.stringify(manifest[key])} != "/" (same-origin relative)`);
const shortcuts = (manifest.shortcuts || []).map(s => s.url);
for (const url of ["/#home", "/#search", "/#library"])
  if (!shortcuts.includes(url)) fail(`manifest shortcut ${url} missing`);
console.log("ok manifest shortcuts", shortcuts.join(" "));
if (csp) console.log("ok CSP enforced, canonical base URL", CANONICAL);
// No referrer anywhere: the domain must not leak to YouTube's CDN
// (or anywhere else) on fetches, images, or media.
const refPol = homeRes.headers.get("referrer-policy") || "";
if (refPol !== "no-referrer") fail(`Referrer-Policy ${JSON.stringify(refPol)}, want no-referrer`);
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

// API proxy contract: sessionHello must reach the real proxy
// origin. A placeholder API_ORIGIN surfaces here as Cloudflare
// Error 1003/1016 instead of the session DTO.
// Repeated, not once: a flapping proxy origin (530
// Error 1016) must fail the gate, not slip through on
// a single lucky request.
let helloOk = 0;
for (let attempt = 1; attempt <= 5; attempt++) {
  // fetchLive retries transport errors only; an HTTP
  // 530 from a flapping origin still fails this attempt.
  const helloRes = await fetchLive(`${root}/api/music/sessionHello`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  const helloText = await helloRes.text();
  let hello = null;
  try { hello = JSON.parse(helloText); } catch {}
  if (helloRes.status !== 200 || !hello?.session)
    fail(`sessionHello #${attempt} status ${helloRes.status}, body starts ${JSON.stringify(helloText.slice(0, 120))}`);
  else helloOk++;
}
if (helloOk === 5)
  console.log("ok sessionHello reaches proxy origin (5/5)");
// Artwork proxy: ytimg sends no CORS headers; /artwork must
// return the image same-origin, and refuse other hosts.
const art = await fetchLive(`${root}/artwork?u=${encodeURIComponent("https://i.ytimg.com/vi/twOUyTZDYvs/hqdefault.jpg")}`);
if (art.status !== 200 || !(art.headers.get("content-type") || "").startsWith("image/"))
  fail(`artwork proxy ytimg: status ${art.status} type ${art.headers.get("content-type")}`);
else console.log("ok artwork proxy serves ytimg same-origin");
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
const artBad = await fetchLive(`${root}/artwork?u=${encodeURIComponent("https://example.com/x.png")}`);
if (artBad.status !== 403) fail(`artwork proxy open-proxy check: status ${artBad.status}, want 403`);
else console.log("ok artwork proxy refuses non-allowlisted host");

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
// immutable metrolist.js paired a new shell with the previous
// build's bundle/resources until a manual shift-refresh.
// Check the build-versioned URL the service worker fetches:
// the unversioned URL may still sit in edge/browser caches
// under the old immutable header, which versioning bypasses.
const jsRes = await fetchLive(`${root}/metrolist.js?__v=${liveVersion}`, { method: "HEAD" });
const jsCache = jsRes.headers.get("cache-control") || "";
if (jsRes.status !== 200) fail(`metrolist.js live status ${jsRes.status}`);
if (!jsCache.includes("no-store") || jsCache.includes("immutable"))
  fail(`metrolist.js Cache-Control ${JSON.stringify(jsCache)}, want no-store`);
else console.log("ok metrolist.js no-store");
// Single-build string consistency. Compose string accessors in
// the Wasm slice values out of .cvr files by offset, so a dist
// assembled from a Wasm and composeResources of different builds
// garbles every key after the first added/removed one (the
// form_factor addition garbled Library chips, the New playlist
// FAB, and the Library nav label while earlier keys stayed
// intact). The base .cvr must carry the Library sentinel keys
// with their exact values, every .cvr key must be known to the
// app Wasm, and sentinel keys the Wasm knows must exist in the
// .cvr. A mixed dist fails here, before it ships.
function parseCvr(path) {
  const map = new Map();
  for (const line of readFileSync(path, "utf8").split("\n")) {
    const m = line.match(/^string\|([^|]+)\|(.*)$/);
    if (m) map.set(m[1], Buffer.from(m[2], "base64").toString("utf8"));
  }
  return map;
}
const resDir = join(dist, "composeResources/com.metrolist.shared.generated.resources");
const baseStrings = parseCvr(join(resDir, "values/strings.commonMain.cvr"));
const enStrings = parseCvr(join(resDir, "values-en/strings.commonMain.cvr"));
const sentinels = {
  tracks: "Tracks", artists: "Artists", albums: "Albums",
  playlists: "Playlists", filter_downloaded: "Downloaded",
  podcasts: "Podcasts", liked: "Liked",
  new_playlist: "New playlist", library: "Library",
  form_factor: "Form factor",
};
for (const [key, want] of Object.entries(sentinels)) {
  const got = enStrings.get(key) ?? baseStrings.get(key);
  if (got !== want)
    fail(`strings sentinel ${key}: dist .cvr has ${JSON.stringify(got)}, want ${JSON.stringify(want)} (mixed-build dist?)`);
}
const appWasm = files.map((f) => readFileSync(f))
  .sort((a, b) => b.length - a.length)[0];
for (const key of Object.keys(sentinels))
  if (!appWasm.includes(Buffer.from(key)))
    fail(`strings sentinel ${key}: app Wasm does not know this key (mixed-build dist?)`);
let unknownKeys = 0;
for (const key of baseStrings.keys())
  if (!appWasm.includes(Buffer.from(key))) unknownKeys++;
if (unknownKeys > 0)
  fail(`strings .cvr has ${unknownKeys} keys the app Wasm does not know (mixed-build dist?)`);
else if (failures === 0)
  console.log(`ok strings .cvr/Wasm single-build consistency (${baseStrings.size} base keys, Library sentinels exact)`);

// Dynamic glyph fallback (Noto subsets from fonts.gstatic.com)
// must not be CSP/COEP-blocked, or non-Roboto glyphs are tofu.
if (!csp.includes("font-src") || !csp.includes("https://fonts.gstatic.com"))
  fail(`CSP font-src does not allow fonts.gstatic.com: ${JSON.stringify(csp)}`);
else console.log("ok CSP allows gstatic font fallback");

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
