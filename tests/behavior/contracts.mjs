// Shared live-contract assertions for the two gates: the
// deploy gate (deploy/cloudflare-pages/verify.mjs), which
// owns propagation and dist/live identity, and the behavior
// gate (run.mjs in this directory), which owns user-visible
// behavior. Header, CSP, manifest, string, session, and
// artwork assertions used to be written twice and drifted:
// the behavior gate checked a weaker style-src and a
// different CSP directive list than the deploy gate. One
// home now, called from both; each gate keeps its own
// reporting through the assert callback it passes in
// (throwing in run.mjs, record-and-continue in verify.mjs).
//
// Nothing here knows about a dist directory or a browser:
// dist/live identity stays in verify.mjs, browser behavior
// stays in run.mjs.

export const CANONICAL_ORIGIN = "https://neonpolis.yuri.foundation";

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Live fetches retry transport errors only, with backoff:
// an egress proxy or edge connection closing mid-request
// (UND_ERR_SOCKET) otherwise crashes a gate with an
// uncaught stack and no verdict, on a healthy deploy.
// HTTP statuses are never retried: a 404, 403, or 530 is
// the answer the checks assert on, and retrying it would
// mask exactly the regressions and origin flapping the
// gates exist to catch.
export async function fetchWithTransportRetry(
    url, opts = {}, attempts = 5, backoffMs = 1000) {
  let last;
  for (let i = 1; i <= attempts; i++) {
    try { return await fetch(url, opts); }
    catch (e) {
      last = e;
      if (i < attempts) await sleep(backoffMs * i);
    }
  }
  throw last;
}

// Script CSP contract (patch 0109): the shell scripts are
// external files, so script-src must not re-admit inline
// script, and must not grow sources beyond same-origin
// plus 'wasm-unsafe-eval' for WebAssembly compilation.
// 'unsafe-eval' is gone: only the development bundle's
// webpack eval devtool needed it, and the production
// bundle is what deploys. An 'unsafe-inline' or
// 'unsafe-eval' regression would silently reopen
// injection, so assert the exact directive, not a
// substring.
export const SCRIPT_SRC = "script-src 'self' 'wasm-unsafe-eval'";

// Style CSP contract (patch 0110): the shell style sheet
// is an external file, so style-src must not re-admit
// inline style. The one hash allowance is Compose
// Multiplatform's own shadow-root <style> element (the
// :host user-select / canvas sizing sheet it injects at
// boot; its text is fixed by the pinned Compose version,
// and the fresh-profile boot checks fail on any CSP
// console error if an upgrade changes it). Compose and
// shell style attributes are set through CSSOM
// (element.style), which CSP does not govern, so no
// style-src-attr allowance is needed. The former
// fonts.googleapis.com source is gone: nothing loads a
// stylesheet from it (dynamic glyph fallback is FontFace
// loads under font-src). Assert the exact directive.
export const STYLE_SRC = "style-src 'self' " +
  "'sha256-Hm/tualSbYtFIS/krGDX1T6/lqsNMaVM5uCgDTlC8o4='";

// The rest of the CSP, as directives that must be present
// verbatim. font-src must keep allowing fonts.gstatic.com
// or dynamic glyph fallback (Noto subsets) is tofu.
// frame-src names exactly the device-mint origin: the
// sandboxed PO token minter iframe lives there under its
// own relaxed CSP, and no other frame may load.
export const MINT_ORIGIN = "https://neonpolis-po.yuri.foundation";
export const CSP_DIRECTIVES = [
  "default-src 'none'", "worker-src 'self'",
  "frame-ancestors 'none'", "object-src 'none'",
  `frame-src ${MINT_ORIGIN}`,
  "base-uri 'none'", "connect-src 'self' https: wss:",
  "img-src 'self' https: data: blob:", "media-src https: data: blob:",
  "font-src 'self' data: https://fonts.gstatic.com",
];

export const PERMISSIONS_FEATURES = [
  "camera=()", "microphone=()", "geolocation=()", "payment=()",
];

// Security-header contract for the shell document: exact
// script/style CSP, the directive list above, cross-origin
// isolation (the sqlite OPFS worker needs it), no sniffing,
// no referrer anywhere (the domain must not leak to
// YouTube's CDN on fetches, images, or media), and no
// device capabilities the app never uses. HSTS is asserted
// only where the caller serves over real HTTPS: a local
// dist server cannot mint it.
export function checkShellHeaders(headers, assert, { hsts = false } = {}) {
  const csp = headers.get("content-security-policy") || "";
  const directive = (name) => (csp.split(";").map((d) => d.trim())
    .find((d) => d.startsWith(name + " ")) || "");
  for (const d of CSP_DIRECTIVES)
    assert(csp.includes(d), `CSP missing ${d}: ${JSON.stringify(csp)}`);
  assert(directive("script-src") === SCRIPT_SRC,
    `CSP script-src ${JSON.stringify(directive("script-src"))}, ` +
    `want exactly ${JSON.stringify(SCRIPT_SRC)} ` +
    "(no unsafe-inline, no unsafe-eval)");
  assert(directive("style-src") === STYLE_SRC,
    `CSP style-src ${JSON.stringify(directive("style-src"))}, ` +
    `want exactly ${JSON.stringify(STYLE_SRC)} (no unsafe-inline)`);
  assert(headers.get("cross-origin-opener-policy") === "same-origin",
    "home Cross-Origin-Opener-Policy is not same-origin");
  assert(headers.get("cross-origin-embedder-policy") === "require-corp",
    "home Cross-Origin-Embedder-Policy is not require-corp");
  assert(headers.get("x-content-type-options") === "nosniff",
    "home X-Content-Type-Options is not nosniff");
  assert(headers.get("referrer-policy") === "no-referrer",
    `Referrer-Policy ${JSON.stringify(headers.get("referrer-policy"))}, ` +
    "want no-referrer");
  const permissions = headers.get("permissions-policy") || "";
  for (const feature of PERMISSIONS_FEATURES)
    assert(permissions.includes(feature),
      `Permissions-Policy missing ${feature}: ${JSON.stringify(permissions)}`);
  if (hsts)
    assert((headers.get("strict-transport-security") || "").includes("max-age="),
      "home Strict-Transport-Security missing");
  return csp;
}

// Cloudflare JavaScript Detections injects its own inline
// script into live HTML (the __CF$cv$params loader for
// /cdn-cgi/challenge-platform/scripts/jsd/). It is not in
// dist, script-src blocks it, and only the owner can turn
// the injection off in the Cloudflare dashboard. Strip
// exactly that script from live checks so the gates stay
// usable; dist stays strict, and any other live inline
// script still fails.
export const CF_JSD_RE =
  /<script>\s*\(function\(\)\{function c\(\)\{[\s\S]*?__CF\$cv\$params[\s\S]*?\/cdn-cgi\/challenge-platform\/scripts\/jsd\/main\.js[\s\S]*?<\/script>/;
export const INLINE_SCRIPT_RE = /<script(?![^>]*\bsrc=)/;

// The service worker precache list, sorted, or null when
// the stamped ASSET_URLS list is absent entirely.
export function precacheEntries(swText) {
  // Minified worker: variable names are not a contract.
  // The precache list is the string array holding the
  // shell, bundle, and Wasm URLs.
  let best = null;
  for (const m of swText.matchAll(/\[((?:["'`][^"'`]+["'`],?)+)\]/g)) {
    const entries = [...m[1].matchAll(/["'`]([^"'`]+)["'`]/g)]
      .map((x) => x[1]);
    if (entries.some((e) => e.startsWith("/index.html")) &&
        entries.some((e) => e.includes(".wasm")) &&
        (!best || entries.length > best.length))
      best = entries;
  }
  return best ? best.sort() : null;
}

export const MANIFEST_SHORTCUTS = ["/#home", "/#search", "/#library"];

// Manifest identity contract: id/start/scope stay
// same-origin relative (patch 0032) and the three tab
// shortcuts stay present. Name, display, and icons are
// the behavior gate's installability check, not shared.
export function checkManifestCore(manifest, assert) {
  for (const key of ["id", "start_url", "scope"])
    assert(manifest[key] === "/",
      `manifest ${key} ${JSON.stringify(manifest[key])} != "/" ` +
      "(same-origin relative)");
  const shortcuts = (manifest.shortcuts || []).map((s) => s.url);
  for (const url of MANIFEST_SHORTCUTS)
    assert(shortcuts.includes(url), `manifest shortcut ${url} missing`);
  return shortcuts;
}

// Single-build string consistency. Compose string
// accessors in the Wasm slice values out of .cvr files by
// offset, so a dist assembled from a Wasm and
// composeResources of different builds garbles every key
// after the first added/removed one (the form_factor
// addition garbled Library chips, the New playlist FAB,
// and the Library nav label while earlier keys stayed
// intact). The .cvr files must carry the Library sentinel
// keys with their exact values, and the app Wasm must
// know every sentinel key.
export const STRING_SENTINELS = {
  tracks: "Tracks", artists: "Artists", albums: "Albums",
  playlists: "Playlists", filter_downloaded: "Downloaded",
  podcasts: "Podcasts", liked: "Liked",
  new_playlist: "New playlist", library: "Library",
  form_factor: "Form factor",
};

export function parseCvr(text) {
  const map = new Map();
  for (const line of text.split("\n")) {
    const m = line.match(/^string\|([^|]+)\|(.*)$/);
    if (m) map.set(m[1], Buffer.from(m[2], "base64").toString("utf8"));
  }
  return map;
}

export function checkStringSentinels(baseStrings, enStrings, assert) {
  for (const [key, want] of Object.entries(STRING_SENTINELS)) {
    const got = enStrings.get(key) ?? baseStrings.get(key);
    assert(got === want,
      `strings sentinel ${key}: .cvr has ${JSON.stringify(got)}, ` +
      `want ${JSON.stringify(want)} (mixed-build dist?)`);
  }
}

export function checkWasmKnowsSentinels(appWasm, assert) {
  for (const key of Object.keys(STRING_SENTINELS))
    assert(appWasm.includes(Buffer.from(key)),
      `strings sentinel ${key}: app Wasm does not know this key ` +
      "(mixed-build dist?)");
}

// API proxy contract, one attempt: sessionHello must reach
// the real proxy origin. A placeholder API_ORIGIN surfaces
// here as Cloudflare Error 1003/1016 instead of the
// session DTO. The deploy gate repeats this five times so
// a flapping proxy origin fails instead of slipping
// through on one lucky request; the behavior gate asks
// once. Returns whether the attempt succeeded, for the
// repeating caller; the assert callback reports failure.
export async function checkSessionHello(fetchFn, base, assert) {
  const res = await fetchFn(`${base}/api/music/sessionHello`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: "{}",
  });
  const text = await res.text();
  let hello = null;
  try { hello = JSON.parse(text); } catch {}
  const ok = res.status === 200 && !!hello?.session;
  assert(ok,
    `sessionHello status ${res.status}, body starts ` +
    `${JSON.stringify(text.slice(0, 120))} ` +
    "(a 530/HTML body means the proxy origin is unreachable)");
  return ok;
}

// The artwork proxy is allowlist-only and its refusals are
// inert documents: a disallowed host answers 403 with
// nosniff and a sandbox CSP, never a relayed body. An
// allowlisted host (ytimg sends no CORS headers) returns
// the image same-origin.
export async function checkArtworkRefusal(fetchFn, base, assert) {
  const res = await fetchFn(
    `${base}/artwork?u=${encodeURIComponent("https://example.com/x.png")}`);
  assert(res.status === 403,
    `artwork disallowed host returned ${res.status}, want 403`);
  assert(res.headers.get("x-content-type-options") === "nosniff",
    "artwork refusal X-Content-Type-Options is not nosniff");
  assert((res.headers.get("content-security-policy") || "").includes("sandbox"),
    "artwork refusal CSP has no sandbox");
  await res.text();
}

export async function checkArtworkYtimg(fetchFn, base, assert) {
  const res = await fetchFn(`${base}/artwork?u=` +
    encodeURIComponent("https://i.ytimg.com/vi/twOUyTZDYvs/hqdefault.jpg"));
  assert(res.status === 200 &&
    (res.headers.get("content-type") || "").startsWith("image/"),
    `artwork proxy ytimg: status ${res.status} ` +
    `type ${res.headers.get("content-type")}`);
  await res.arrayBuffer();
}

// Update-check contract parts, from already-fetched texts
// (the deploy gate fetches them as one propagation
// snapshot; the behavior gate fetches them plainly):
// version.txt is a build hash served no-store, and the
// same hash is baked into shell-head.js and sw.js, so
// the update check can see a new build.
export function checkVersionParts(
    { version, cacheControl, headText, swText }, assert) {
  assert(/^[0-9a-f]{16}$/.test(version),
    `version.txt ${JSON.stringify(version)} is not a build hash`);
  assert((cacheControl || "").includes("no-store"),
    "version.txt Cache-Control is not no-store " +
    "(update check would go stale)");
  assert(headText.includes(version),
    "shell-head.js does not carry the version.txt hash");
  assert(swText.includes(version),
    "sw.js does not carry the version.txt hash");
}

// A missing asset must 404, never SPA-fallback to HTML
// 200: that HTML body poisons caches and breaks streaming
// Wasm compile with a MIME error.
export async function checkMissingWasm404(fetchFn, base, assert, name) {
  const res = await fetchFn(`${base}/${name}`, { method: "HEAD" });
  assert(res.status === 404,
    `missing .wasm returned ${res.status}, want 404 ` +
    "(SPA fallback poisons caches)");
}
