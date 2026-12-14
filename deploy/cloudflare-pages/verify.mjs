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
  const bad = errors.filter((e) => /CompileError|MIME|WebAssembly|Content Security Policy|Refused to/i.test(e));
  for (const e of bad) fail(`fresh-profile console: ${e}`);
  if (bad.length === 0) console.log("ok fresh-profile boot: no CompileError/MIME console errors");
  await browser.close();
}

if (failures > 0) { console.error(`${failures} gate failure(s)`); process.exit(1); }
console.log("deploy gate passed");
