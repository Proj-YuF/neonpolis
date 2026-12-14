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

function wasmFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory()
      ? wasmFiles(path)
      : name.endsWith(".wasm") ? [path] : [];
  });
}

const files = wasmFiles(dist);
if (files.length === 0) fail(`no .wasm files under ${dist}`);
for (const file of files) {
  const rel = relative(dist, file);
  const bytes = readFileSync(file);
  if (!WebAssembly.validate(bytes)) fail(`${rel}: local module does not validate`);
  const res = await fetch(`${root}/${rel}`, { method: "HEAD" });
  const type = res.headers.get("content-type");
  if (res.status !== 200) fail(`${rel}: live status ${res.status}`);
  if (type !== "application/wasm")
    fail(`${rel}: live Content-Type ${JSON.stringify(type)}, want exactly application/wasm`);
  else console.log(`ok ${rel} ${bytes.length} bytes, application/wasm, validates`);
}

// A missing asset must 404, never SPA-fallback to HTML 200: that
// HTML body is what poisons caches and breaks streaming compile.
const missing = await fetch(`${root}/verify-missing-asset.wasm`, { method: "HEAD" });
if (missing.status !== 404)
  fail(`missing .wasm returned ${missing.status}, want 404 (SPA fallback poisons caches)`);
else console.log("ok missing .wasm returns 404");

// Update check contract: /version.txt serves the build hash
// baked into index.html and sw.js, past every cache.
const localVersion = readFileSync(join(dist, "version.txt"), "utf8").trim();
const versionRes = await fetch(`${root}/version.txt`, { cache: "no-store" });
const liveVersion = (await versionRes.text()).trim();
if (versionRes.status !== 200) fail(`version.txt live status ${versionRes.status}`);
if (!/^[0-9a-f]{16}$/.test(liveVersion)) fail(`version.txt ${JSON.stringify(liveVersion)} is not a build hash`);
if (liveVersion !== localVersion)
  fail(`version.txt live ${liveVersion} != dist ${localVersion}`);
const versionCache = versionRes.headers.get("cache-control") || "";
if (!versionCache.includes("no-store"))
  fail(`version.txt Cache-Control ${JSON.stringify(versionCache)}, want no-store`);
for (const name of ["index.html", "sw.js"]) {
  if (!readFileSync(join(dist, name), "utf8").includes(localVersion))
    fail(`${name} does not carry build hash ${localVersion}`);
}
if (liveVersion === localVersion) console.log(`ok version.txt build hash ${liveVersion}, no-store`);

// Canonical base URL and CSP contract.
const CANONICAL = "https://metrolist-web.yuri.foundation/";
const homeRes = await fetch(root + "/");
const csp = homeRes.headers.get("content-security-policy") || "";
for (const directive of ["default-src 'none'", "script-src 'self'",
    "worker-src 'self'", "frame-ancestors 'none'", "object-src 'none'",
    "connect-src 'self' https: wss:", "img-src https: data: blob:", "media-src https: data: blob:",
    "font-src 'self' data: https://fonts.gstatic.com"])
  if (!csp.includes(directive)) fail(`CSP missing ${directive}: ${JSON.stringify(csp)}`);
const homeHtml = await homeRes.text();
if (!homeHtml.includes(`rel="canonical" href="${CANONICAL}"`))
  fail("index.html canonical is not the canonical base URL");
if (!homeHtml.includes(`property="og:url" content="${CANONICAL}"`))
  fail("index.html og:url is not the canonical base URL");
const manifest = await (await fetch(root + "/manifest.webmanifest")).json();
for (const key of ["id", "start_url", "scope"])
  if (manifest[key] !== "/")
    fail(`manifest ${key} ${JSON.stringify(manifest[key])} != "/" (same-origin relative)`);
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
const redir = await fetch(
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
for (let attempt = 1; attempt <= 5; attempt++) {
  const helloRes = await fetch(`${root}/api/music/sessionHello`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  const helloText = await helloRes.text();
  let hello = null;
  try { hello = JSON.parse(helloText); } catch {}
  if (helloRes.status !== 200 || !hello?.session)
    fail(`sessionHello #${attempt} status ${helloRes.status}, body starts ${JSON.stringify(helloText.slice(0, 120))}`);
}
console.log("ok sessionHello reaches proxy origin (5/5)");
// Artwork proxy: ytimg sends no CORS headers; /artwork must
// return the image same-origin, and refuse other hosts.
const art = await fetch(`${root}/artwork?u=${encodeURIComponent("https://i.ytimg.com/vi/twOUyTZDYvs/hqdefault.jpg")}`);
if (art.status !== 200 || !(art.headers.get("content-type") || "").startsWith("image/"))
  fail(`artwork proxy ytimg: status ${art.status} type ${art.headers.get("content-type")}`);
else console.log("ok artwork proxy serves ytimg same-origin");
const mix = await fetch(`${root}/artwork?u=${encodeURIComponent("https://music.youtube.com/mixart?list=RDtwOUyTZDYvs")}`);
if (mix.status === 403)
  fail("artwork proxy mixart: host refused, want allowlisted");
else console.log("ok artwork proxy allowlists music.youtube.com mixart");
const artBad = await fetch(`${root}/artwork?u=${encodeURIComponent("https://example.com/x.png")}`);
if (artBad.status !== 403) fail(`artwork proxy open-proxy check: status ${artBad.status}, want 403`);
else console.log("ok artwork proxy refuses non-allowlisted host");

// Font/text contract. Compose strings are sliced by byte offset
// from .cvr files at stable URLs; a stale or HTML-poisoned .cvr
// paired with a new Wasm renders truncated, blank, and mojibake
// text. The .cvr must revalidate and serve as octet-stream.
const cvrPath = "composeResources/com.metrolist.shared.generated.resources/values/strings.commonMain.cvr";
const cvrRes = await fetch(`${root}/${cvrPath}`, { method: "HEAD" });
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
const jsRes = await fetch(`${root}/metrolist.js?__v=${liveVersion}`, { method: "HEAD" });
const jsCache = jsRes.headers.get("cache-control") || "";
if (jsRes.status !== 200) fail(`metrolist.js live status ${jsRes.status}`);
if (!jsCache.includes("no-store") || jsCache.includes("immutable"))
  fail(`metrolist.js Cache-Control ${JSON.stringify(jsCache)}, want no-store`);
else console.log("ok metrolist.js no-store");
// Dynamic glyph fallback (Noto subsets from fonts.gstatic.com)
// must not be CSP/COEP-blocked, or non-Roboto glyphs are tofu.
if (!csp.includes("font-src") || !csp.includes("https://fonts.gstatic.com"))
  fail(`CSP font-src does not allow fonts.gstatic.com: ${JSON.stringify(csp)}`);
else console.log("ok CSP allows gstatic font fallback");

const pwPath = process.env.PLAYWRIGHT_CORE;
if (!pwPath) {
  console.warn("WARN PLAYWRIGHT_CORE unset: fresh-profile boot check skipped");
} else {
  const { createRequire } = await import("node:module");
  const { chromium } = createRequire(import.meta.url)(pwPath);
  const browser = await chromium.launch();
  const page = await (await browser.newContext()).newPage();
  const errors = [];
  page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
  page.on("pageerror", (e) => errors.push(String(e)));
  await page.goto(root + "/", { waitUntil: "load", timeout: 60000 });
  await page.waitForTimeout(20000);
  // Resize after boot: shell builder must not throw once the
  // shell is removed (null textContent regression).
  await page.setViewportSize({ width: 900, height: 700 });
  await page.waitForTimeout(500);
  const bad = errors.filter((e) => /CompileError|MIME|WebAssembly|Content Security Policy|Refused to|CORS|textContent|Cache.*match|502/i.test(e));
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
  // No-tofu sample: OCR the booted home screenshot when
  // tesseract is available; nav text must read intact.
  const shot = await page.screenshot();
  const { execFileSync } = await import("node:child_process");
  try {
    const text = execFileSync("tesseract", ["stdin", "stdout"], { input: shot }).toString();
    const words = ["Home", "Search", "Library"].filter((w) => text.includes(w));
    if (words.length < 2)
      fail(`home screenshot OCR found ${JSON.stringify(words)}, want nav text intact; OCR starts ${JSON.stringify(text.slice(0, 200))}`);
    else console.log(`ok home screenshot text intact (${words.join(", ")})`);
  } catch (e) {
    if (e.code !== "ENOENT") throw e;
    console.warn("WARN tesseract absent: screenshot text check skipped");
  }
  await browser.close();
}

if (failures > 0) { console.error(`${failures} gate failure(s)`); process.exit(1); }
console.log("deploy gate passed");
