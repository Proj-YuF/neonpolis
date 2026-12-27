#!/usr/bin/env node
// Behavior regression gate for Metrolist Web.
//
// Tests what a user or the platform can observe -- boot, tabs
// and URL fragments, search, settings, form factor, playback
// and media ranges, lyrics, OPFS downloads and offline play,
// service-worker update state, manifest, CSP/headers, and
// string consistency -- never how the code is written. The
// point is that patch code can be deleted or rebased under
// this gate and only behavior changes turn it red.
//
// Usage (see README.md in this directory for the full story):
//   node run.mjs [--base URL | --dist DIR] [--tier smoke|full]
//                [--only SUBSTR] [--out DIR] [--song ID]
//                [--proxy-base URL | --mock-proxy] [--no-browser]
// Env: PLAYWRIGHT_CORE=/path/to/playwright-core (required for
//      browser checks; without it they SKIP, HTTP checks gate)
//      CHROMIUM_EXE=/path/to/chromium (optional override)
//      DOWNLOAD_Y=<px> (player-menu Download row, full tier)
//
// Exit: 0 all run checks passed, 1 a check failed, 2 usage.
import { createRequire } from "node:module";
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  CANONICAL_ORIGIN, CF_JSD_RE, INLINE_SCRIPT_RE, checkArtworkRefusal,
  checkArtworkYtimg, checkManifestCore, checkSessionHello,
  checkMissingWasm404, checkShellHeaders, checkStringSentinels,
  checkVersionParts, checkWasmKnowsSentinels,
  fetchWithTransportRetry, parseCvr, precacheEntries, sleep,
} from "./contracts.mjs";

const CANONICAL = CANONICAL_ORIGIN;
const args = process.argv.slice(2);
const opt = { tier: "smoke", out: null, base: null, dist: null,
  only: null, song: process.env.SONG_ID || "", proxyBase: CANONICAL,
  mockProxy: false, browser: true };
for (let i = 0; i < args.length; i++) {
  const a = args[i];
  const next = () => {
    if (i + 1 >= args.length) { console.error(`missing value for ${a}`); process.exit(2); }
    return args[++i];
  };
  if (a === "--base") opt.base = next().replace(/\/$/, "");
  else if (a === "--dist") opt.dist = next();
  else if (a === "--tier") opt.tier = next();
  else if (a === "--only") opt.only = next();
  else if (a === "--out") opt.out = next();
  else if (a === "--song") opt.song = next();
  else if (a === "--proxy-base") opt.proxyBase = next().replace(/\/$/, "");
  else if (a === "--mock-proxy") opt.mockProxy = true;
  else if (a === "--no-browser") opt.browser = false;
  else if (a === "--help" || a === "-h") {
    console.log("usage: node run.mjs [--base URL | --dist DIR] " +
      "[--tier smoke|full] [--only SUBSTR] [--out DIR] [--song ID] " +
      "[--proxy-base URL | --mock-proxy] [--no-browser]");
    process.exit(0);
  } else { console.error(`unknown argument ${a}`); process.exit(2); }
}
if (!["smoke", "full"].includes(opt.tier)) {
  console.error(`--tier must be smoke or full, got ${opt.tier}`); process.exit(2);
}
if (opt.base && opt.dist) {
  console.error("--base and --dist are exclusive"); process.exit(2);
}
const here = path.dirname(fileURLToPath(import.meta.url));
opt.out = opt.out || path.join(here, "out");
fs.mkdirSync(opt.out, { recursive: true });
class Skip extends Error {}
const skip = (why) => { throw new Skip(why); };
function assert(cond, msg) { if (!cond) throw new Error(msg); }

// ------------------------------------------------------------------
// Local dist server (--dist): static files with the deploy
// _headers rules applied, unknown paths 404 (never SPA fallback),
// and /api, /media, /artwork proxied to --proxy-base (the live
// site by default) or answered by the canned mock (--mock-proxy).
// ------------------------------------------------------------------
const MIME = { ".html": "text/html", ".js": "text/javascript",
  ".mjs": "text/javascript", ".css": "text/css",
  ".wasm": "application/wasm", ".json": "application/json",
  ".webmanifest": "application/manifest+json", ".png": "image/png",
  ".jpg": "image/jpeg", ".webp": "image/webp", ".svg": "image/svg+xml",
  ".ttf": "font/ttf", ".woff2": "font/woff2", ".txt": "text/plain",
  ".cvr": "application/octet-stream" };

function headerRules(dist) {
  // Parse the subset of Cloudflare _headers this repo uses:
  // a path glob line, then indented "Name: value" lines.
  const file = [path.join(dist, "_headers"),
    path.join(here, "../../deploy/cloudflare-pages/static/_headers")]
    .find((f) => fs.existsSync(f));
  if (!file) return [];
  const rules = [];
  let current = null;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    if (!line.trim() || line.trim().startsWith("#")) continue;
    if (!/^\s/.test(line)) { current = { glob: line.trim(), headers: {} }; rules.push(current); }
    else if (current) {
      const m = line.trim().match(/^([^:]+):\s*(.*)$/);
      if (m) current.headers[m[1]] = m[2];
    }
  }
  return rules;
}
function globMatch(glob, pathname) {
  const re = new RegExp("^" + glob.split("*")
    .map((s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join(".*") + "$");
  return re.test(pathname);
}

async function startDistServer(dist) {
  const rules = headerRules(dist);
  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, "http://localhost");
    const applyHeaders = (extra = {}) => {
      // _headers rules first, explicit headers win; dedupe
      // case-insensitively or Node sends both spellings and
      // the client sees a joined value.
      const out = {};
      const set = (k, v) => {
        for (const existing of Object.keys(out))
          if (existing.toLowerCase() === k.toLowerCase()) delete out[existing];
        out[k] = v;
      };
      for (const rule of rules)
        if (globMatch(rule.glob, url.pathname))
          for (const [k, v] of Object.entries(rule.headers)) set(k, v);
      for (const [k, v] of Object.entries(extra)) set(k, v);
      return out;
    };
    if (/^\/(api|media)(\/|$)/.test(url.pathname) || url.pathname === "/artwork") {
      if (opt.mockProxy) return mockProxy(req, res, url, applyHeaders);
      try {
        const body = ["GET", "HEAD"].includes(req.method) ? undefined
          : await new Promise((resolve) => {
              const chunks = [];
              req.on("data", (c) => chunks.push(c));
              req.on("end", () => resolve(Buffer.concat(chunks)));
            });
        const fwd = { ...req.headers };
        delete fwd.host; delete fwd["content-length"]; delete fwd.referer;
        const upstream = await fetch(opt.proxyBase + url.pathname + url.search,
          { method: req.method, headers: fwd, body, redirect: "manual" });
        const buf = Buffer.from(await upstream.arrayBuffer());
        const out = applyHeaders({ "content-length": buf.length });
        // Forward the function's own CSP and nosniff too:
        // artwork refusals are inert documents under a
        // sandbox CSP, which the shell _headers CSP would
        // otherwise mask in this harness only.
        for (const k of ["content-type", "content-range", "accept-ranges",
            "content-security-policy", "x-content-type-options"])
          if (upstream.headers.get(k)) {
            for (const existing of Object.keys(out))
              if (existing.toLowerCase() === k) delete out[existing];
            out[k] = upstream.headers.get(k);
          }
        res.writeHead(upstream.status, out);
        res.end(req.method === "HEAD" ? undefined : buf);
      } catch (e) {
        res.writeHead(502, applyHeaders()); res.end(String(e));
      }
      return;
    }
    let file = path.join(dist, decodeURIComponent(url.pathname));
    if (url.pathname === "/") file = path.join(dist, "index.html");
    if (!file.startsWith(path.resolve(dist)) || !fs.existsSync(file) ||
        fs.statSync(file).isDirectory()) {
      const notFound = path.join(dist, "404.html");
      res.writeHead(404, applyHeaders({ "content-type": "text/html" }));
      res.end(fs.existsSync(notFound) ? fs.readFileSync(notFound) : "not found");
      return;
    }
    const headers = applyHeaders();
    if (!headers["Content-Type"])
      headers["Content-Type"] = MIME[path.extname(file)] || "application/octet-stream";
    res.writeHead(200, headers);
    if (req.method === "HEAD") res.end();
    else fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { server, base: `http://127.0.0.1:${server.address().port}` };
}

// Canned proxy: enough for the shell, session, artwork refusal,
// and media ranges to behave; content APIs answer 501 so the app
// shows its empty/error states. Playback, search results, and
// lyrics need a real proxy and SKIP under the mock.
function mockProxy(req, res, url, applyHeaders) {
  const json = (status, obj) => {
    const buf = Buffer.from(JSON.stringify(obj));
    res.writeHead(status, applyHeaders(
      { "content-type": "application/json", "content-length": buf.length }));
    res.end(buf);
  };
  if (url.pathname === "/api/music/sessionHello")
    return json(200, { session: "mock-session" });
  if (url.pathname === "/artwork") {
    const target = url.searchParams.get("u") || "";
    if (!/(ytimg\.com|googleusercontent\.com|ggpht\.com|music\.youtube\.com)$/
        .test(new URL(target, "https://invalid").hostname)) {
      res.writeHead(403, applyHeaders({
        "content-type": "text/plain", "x-content-type-options": "nosniff",
        "content-security-policy": "default-src 'none'; sandbox" }));
      return res.end("refused");
    }
    const png = Buffer.from(
      "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8Xw8AAwMCAO+ip1sAAAAASUVORK5CYII=",
      "base64");
    res.writeHead(200, applyHeaders(
      { "content-type": "image/png", "content-length": png.length }));
    return res.end(png);
  }
  if (url.pathname.startsWith("/media/")) {
    const total = 2 * 1024 * 1024;
    const m = (req.headers.range || "").match(/bytes=(\d+)-(\d*)/);
    if (!m) {
      res.writeHead(200, applyHeaders({ "content-type": "audio/webm",
        "accept-ranges": "bytes", "content-length": total }));
      return res.end(Buffer.alloc(total));
    }
    const start = Number(m[1]);
    const end = m[2] ? Math.min(Number(m[2]), total - 1) : total - 1;
    if (start >= total) {
      res.writeHead(416, applyHeaders({ "content-range": `bytes */${total}` }));
      return res.end();
    }
    res.writeHead(206, applyHeaders({ "content-type": "audio/webm",
      "accept-ranges": "bytes", "content-length": end - start + 1,
      "content-range": `bytes ${start}-${end}/${total}` }));
    return res.end(Buffer.alloc(end - start + 1));
  }
  return json(501, { error: "mock proxy: not implemented" });
}

// ------------------------------------------------------------------
// Shared context
// ------------------------------------------------------------------
const ctx = { base: opt.base || CANONICAL, live: !opt.dist,
  version: null, swText: "", precache: [], songId: opt.song,
  capturedIds: [], apiLog: [], consoleBad: [], shots: {} };

// Transport-error-only retries live in contracts.mjs,
// shared with the deploy gate.
const fetchRetry = (url, opts = {}) =>
  fetchWithTransportRetry(url, opts, 4, 800);
const getText = async (p) => {
  const res = await fetchRetry(ctx.base + p, { cache: "no-store" });
  return { res, text: await res.text() };
};

// ------------------------------------------------------------------
// HTTP checks (no browser)
// ------------------------------------------------------------------
const httpChecks = [
  ["version.update-contract", "smoke", async () => {
    const { res, text } = await getText("/version.txt");
    assert(res.status === 200, `version.txt status ${res.status}`);
    ctx.version = text.trim();
    const head = await getText(`/shell-head.js?__v=${ctx.version}`);
    const sw = await getText("/sw.js");
    ctx.swText = sw.text;
    checkVersionParts({
      version: ctx.version,
      cacheControl: res.headers.get("cache-control"),
      headText: head.text, swText: sw.text,
    }, assert);
    ctx.precache = precacheEntries(sw.text) || [];
    return `build ${ctx.version}`;
  }],
  ["headers.csp-and-isolation", "smoke", async () => {
    const { res, text } = await getText("/");
    assert(res.status === 200, `home status ${res.status}`);
    // Shared with the deploy gate (contracts.mjs): exact
    // script/style CSP, directives, isolation, nosniff,
    // no-referrer, Permissions-Policy, HSTS on live.
    checkShellHeaders(res.headers, assert, { hsts: ctx.live });
    assert(!INLINE_SCRIPT_RE.test(text.replace(CF_JSD_RE, "")),
      "shell carries an inline script");
    assert(text.includes(`src="neonpolis.js?__v=${ctx.version}"`),
      "shell does not load the build-versioned bundle");
    return "CSP exact, isolation, no inline script";
  }],
  ["manifest.installable", "smoke", async () => {
    const { res, text } = await getText("/manifest.webmanifest");
    assert(res.status === 200, `manifest status ${res.status}`);
    const man = JSON.parse(text);
    const shortcuts = checkManifestCore(man, assert);
    assert(man.name || man.short_name, "manifest has no name");
    assert(["standalone", "fullscreen", "minimal-ui"].includes(man.display),
      `manifest display ${JSON.stringify(man.display)}`);
    assert((man.icons || []).length > 0, "manifest has no icons");
    for (const icon of man.icons) {
      const r = await fetchRetry(new URL(icon.src, ctx.base + "/"),
        { method: "HEAD" });
      assert(r.status === 200, `icon ${icon.src} status ${r.status}`);
      assert((r.headers.get("content-type") || "").startsWith("image/"),
        `icon ${icon.src} type ${r.headers.get("content-type")}`);
    }
    return `${man.icons.length} icons, shortcuts ${shortcuts.join(" ")}`;
  }],
  ["assets.no-spa-fallback-and-wasm-mime", "smoke", async () => {
    await checkMissingWasm404(
      fetchRetry, ctx.base, assert, "behavior-missing-asset.wasm");
    assert(ctx.precache.length > 0, "sw.js precache list is empty");
    const wasm = ctx.precache.filter((u) => u.endsWith(".wasm"));
    assert(wasm.length > 0, "precache list has no .wasm");
    assert(ctx.precache.some((u) => u.startsWith("/neonpolis.js?__v=")),
      "precache list has no versioned bundle");
    // Every asset class the boot fetches must be precached,
    // not left to the runtime cache a first visit never
    // populates: strings, the sqlite worker and modules,
    // fonts, icons, manifest, and the shell document.
    for (const prefix of ["/composeResources/", "/sqlite/",
        "/fonts/", "/icons/"])
      assert(ctx.precache.some((u) => u.startsWith(prefix)),
        `precache list has no ${prefix} asset (offline boot stalls)`);
    for (const exact of ["/index.html", "/manifest.webmanifest",
        "/sqlite-worker.js"])
      assert(ctx.precache.includes(exact),
        `precache list missing ${exact} (offline boot stalls)`);
    for (const banned of ["/version.txt", "/sw.js",
        "/_headers", "/_routes.json"])
      assert(!ctx.precache.includes(banned),
        `precache list must not carry ${banned}`);
    assert(ctx.precache.some((u) =>
      u.endsWith("/values/strings.commonMain.cvr")),
      "precache list has no base string resources");
    for (const u of wasm) {
      const r = await fetchRetry(ctx.base + u, { method: "HEAD" });
      assert(r.status === 200, `${u} status ${r.status}`);
      assert(r.headers.get("content-type") === "application/wasm",
        `${u} type ${JSON.stringify(r.headers.get("content-type"))}`);
    }
    return `${ctx.precache.length} assets precached ` +
      `(${wasm.length} wasm), missing asset 404s`;
  }],
  ["strings.single-build-consistency", "smoke", async () => {
    const dir = "/composeResources/com.metrolist.shared.generated.resources";
    const baseStrings = parseCvr(
      (await getText(`${dir}/values/strings.commonMain.cvr`)).text);
    const enStrings = parseCvr(
      (await getText(`${dir}/values-en/strings.commonMain.cvr`)).text);
    checkStringSentinels(baseStrings, enStrings, assert);
    // The app Wasm must know every sentinel key, or strings slice
    // at wrong offsets and garble (the mixed-build failure).
    const wasmUrls = ctx.precache.filter((u) => u.endsWith(".wasm") && !u.includes("/sqlite"));
    let appWasm = null;
    for (const u of wasmUrls) {
      const buf = Buffer.from(await (await fetchRetry(ctx.base + u)).arrayBuffer());
      if (!appWasm || buf.length > appWasm.length) appWasm = buf;
    }
    assert(appWasm && WebAssembly.validate(appWasm), "app wasm does not validate");
    checkWasmKnowsSentinels(appWasm, assert);
    return `${baseStrings.size} base keys, sentinels exact, wasm knows them`;
  }],
  ["api.session-and-artwork-allowlist", "smoke", async () => {
    await checkSessionHello(fetchRetry, ctx.base, assert);
    await checkArtworkRefusal(fetchRetry, ctx.base, assert);
    await checkArtworkYtimg(fetchRetry, ctx.base, assert);
    return opt.mockProxy ? "mock session + artwork allowlist"
      : "proxy session + artwork allowlist";
  }],
  ["api.podcast-page", "smoke", async () => {
    if (opt.mockProxy) skip("mock proxy has no podcast backend");
    // Podcast search results always rendered, but opening one
    // could never load: the web client answered every podcast
    // call with an empty stub and the proxy had no podcast
    // methods. Search a podcast, then load its first page and
    // latest episode through the proxy, and continue the page
    // when it carries a continuation.
    const post = async (method, body) => {
      const res = await fetchRetry(`${ctx.base}/api/music/${method}`, {
        method: "POST",
        headers: { "content-type": "application/json",
          "x-metrolist-client": "behavior-podcast" },
        body: JSON.stringify(body),
      });
      const text = await res.text();
      assert(res.status === 200,
        `${method} status ${res.status}, body starts ` +
        JSON.stringify(text.slice(0, 160)));
      return JSON.parse(text);
    };
    const found = await post("searchFiltered",
      { query: "podcast", filter: "PODCAST" });
    const podcast = (found.items || []).find((item) =>
      String(item.kind || "").endsWith("PodcastItem") && item.id);
    assert(podcast, "podcast search returned no podcast item");
    ctx.podcastId = podcast.id;
    const first = (await post("getPodcastNextPage",
      { podcastId: podcast.id })).value;
    assert(first?.podcast?.id === podcast.id,
      `first page podcast ${JSON.stringify(first?.podcast?.id)}`);
    assert(first.episodes?.length > 0, "first page has no episodes");
    let continued = "no continuation";
    if (first.continuations?.length) {
      const seen = first.episodes.map((episode) => episode.id);
      const next = (await post("getPodcastNextPage", {
        podcastId: podcast.id,
        initialPage: { ...first, episodes: [] },
        seenEpisodeIds: seen,
      })).value;
      assert(next?.episodes?.length > 0,
        "continuation page has no episodes");
      assert(next.episodes.every((episode) =>
        !seen.includes(episode.id)),
        "continuation page repeats first-page episodes");
      continued = `continued +${next.episodes.length}`;
    }
    const latest = (await post("getLatestPodcastEpisode",
      { podcastId: podcast.id })).value;
    assert(latest?.id, "latest episode is empty");
    return `${podcast.title}: ${first.episodes.length} episodes, ` +
      `${continued}, latest ${latest.id}`;
  }],
];

// ------------------------------------------------------------------
// Browser checks. Compose renders to canvas, so behavior is read
// from the URL fragment, the audio element the app exposes, the
// network, OPFS/localStorage, the service worker, and whether
// screenshots actually change -- not from DOM text.
// ------------------------------------------------------------------
let page = null, context = null, launchProfile = null;
const VIEW = { width: 412, height: 915 };
const tap = (fx, fy) => page.mouse.click(VIEW.width * fx, VIEW.height * fy);

async function shot(name) {
  const buf = await page.screenshot({ path: path.join(opt.out, name + ".png") });
  ctx.shots[name] = buf;
  return buf;
}
function assertShotChanged(a, b, what) {
  assert(ctx.shots[a] && ctx.shots[b], `missing screenshot ${a}/${b}`);
  assert(!ctx.shots[a].equals(ctx.shots[b]), `${what}: screen did not change`);
}
async function boot(hash = "#home", settleMs = 6000) {
  // domcontentloaded, not load: long-lived API/media requests
  // can hold the load event past any timeout on a healthy
  // page. Shell removal below is the real boot signal.
  await page.goto(ctx.base + "/" + hash, { waitUntil: "domcontentloaded", timeout: 90000 });
  await page.waitForFunction(() => !document.getElementById("shell"),
    null, { timeout: 90000 });
  await sleep(settleMs);
}
const hashNow = () => page.evaluate(() => location.hash);
async function waitHash(want, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if ((await hashNow()) === want) return true;
    await sleep(400);
  }
  return false;
}
const audioState = () => page.evaluate(() => {
  const a = window.__metrolistAudio;
  return { src: a?.getAttribute("src") || "", paused: a ? a.paused : null,
    t: a ? a.currentTime : 0, dur: a && isFinite(a.duration) ? a.duration : 0,
    err: a?.error ? a.error.code : 0,
    title: navigator.mediaSession?.metadata?.title || null,
    hash: location.hash };
});
async function waitPlaying(timeoutMs = 90000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const s = await audioState();
    if (s.src && !s.paused && s.dur > 0) return s;
    await sleep(1500);
  }
  return null;
}

const browserChecks = [
  ["boot.fresh-profile", "smoke", async () => {
    await boot("#home");
    assert(await waitHash("#home"), `hash ${await hashNow()}, want #home`);
    const shape = await page.evaluate(() => ({
      compose: !!document.querySelector("compose-component"),
      isolated: window.crossOriginIsolated,
      sw: !!navigator.serviceWorker?.controller }));
    assert(shape.compose, "no compose-component after boot");
    assert(shape.isolated, "page is not cross-origin isolated");
    const buf = await shot("boot-home");
    // At device scale 1 a rendered home screen is ~13 KB;
    // a blank canvas compresses to a few hundred bytes.
    assert(buf.length > 6000, `home screenshot only ${buf.length} bytes (blank?)`);
    const bad = ctx.consoleBad.filter((e) =>
      /CompileError|MIME|WebAssembly|textContent|Cache.*match/i.test(e) ||
      (/Content Security Policy|Refused to/i.test(e) &&
        !/Executing inline script violates/.test(e)));
    // Tolerated: Cloudflare's injected JSD inline script, which
    // script-src blocks (owner can disable JavaScript Detections).
    assert(bad.length === 0, `console errors: ${bad.slice(0, 3).join(" | ")}`);
    return `booted, isolated, sw=${shape.sw}, shot ${buf.length}B`;
  }],
  ["update.service-worker-precache", "smoke", async () => {
    // Install precaches every asset in the background; poll
    // instead of assuming it finished during boot settle.
    // Completeness is the offline contract: one missing
    // entry is a boot stall with no network.
    let state = null;
    for (let i = 0; i < 60; i++) {
      state = await page.evaluate(async ({ version, urls }) => {
        const reg = await navigator.serviceWorker.getRegistration("/");
        const names = await caches.keys();
        const cache = await caches.open(
          `metrolist-precache-${version}`);
        const missing = [];
        for (const u of urls)
          if (!(await cache.match(u))) missing.push(u);
        return { scope: reg?.scope || null,
          active: !!reg?.active, names, missing };
      }, { version: ctx.version, urls: ctx.precache });
      if (state.active && state.missing.length === 0) break;
      await sleep(2000);
    }
    assert(state.active, "no active service worker");
    assert(state.missing.length === 0,
      `precache for build ${ctx.version} missing ` +
      `${state.missing.length} assets: ` +
      `${state.missing.slice(0, 5).join(", ")}`);
    const shell = await page.evaluate(() => ({
      check: typeof window.__metrolistCheckForUpdate,
      pending: typeof window.__metrolistSwUpdate,
      ready: typeof window.__metrolistUpdateReady,
    }));
    assert(shell.check === "function" && shell.pending === "boolean" &&
      shell.ready === "boolean",
      `shell update state not exposed: ${JSON.stringify(shell)}`);
    return `active SW, all ${ctx.precache.length} assets ` +
      `precached, caches ${state.names.join(",")}`;
  }],
  ["update.old-worker-new-build-boots", "smoke", async () => {
    if (!ctx.version)
      ctx.version = (await getText("/version.txt")).text.trim();
    if (!ctx.swText) ctx.swText = (await getText("/sw.js")).text;
    const headText =
      (await getText(`/shell-head.js?__v=${ctx.version}`)).text;
    const buildA = "aaaaaaaaaaaaaaaa";
    const buildB = "bbbbbbbbbbbbbbbb";
    let current = buildA;
    // Minified shell: stamp by replacing the build hash
    // wherever it appears, and shrink the precache array
    // (the string array holding /index.html) to the shell.
    const stamp = (text, build) => text
      .split(ctx.version).join(build)
      .replace(/\[(?:["'`][^"'`]+["'`],?)+\]/g,
        (array) => array.includes(".wasm")
          ? `["/shell-head.js?__v=${build}",` +
            `"/neonpolis.js?__v=${build}"]`
          : array);
    assert(stamp(ctx.swText, buildA).includes(buildA) &&
      stamp(headText, buildA).includes(buildA),
      "could not stamp the two-build fixture");
    const index = (build) =>
      "<!doctype html><html><head>" +
      `<script src="shell-head.js?__v=${build}"></script>` +
      '</head><body><div id="shell">Loading neonpolis</div>' +
      `<script src="neonpolis.js?__v=${build}"></script>` +
      "</body></html>";
    const server = http.createServer((req, res) => {
      const url = new URL(req.url, "http://localhost");
      const send = (type, body) => {
        res.writeHead(200, { "content-type": type,
          "cache-control": "no-store",
          "content-length": Buffer.byteLength(body) });
        res.end(body);
      };
      if (url.pathname === "/version.txt")
        return send("text/plain", current + "\n");
      if (url.pathname === "/sw.js")
        return send("text/javascript", stamp(ctx.swText, current));
      if (url.pathname === "/index.html") {
        res.writeHead(302, { location:
          `/?__v=${url.searchParams.get("__v") || current}` });
        return res.end();
      }
      if (url.pathname === "/")
        return send("text/html", index(current));
      if (url.pathname === "/shell-head.js")
        return send("text/javascript", stamp(headText, current));
      if (url.pathname === "/neonpolis.js")
        return send("text/javascript",
          `window.__bootBuild="${current}";` +
          "if('serviceWorker' in navigator)" +
          "navigator.serviceWorker.register('/sw.js');");
      if (url.pathname === "/manifest.webmanifest")
        return send("application/json", "{}");
      if (url.pathname.endsWith(".png"))
        return send("image/png", "x");
      if (url.pathname.endsWith(".ttf"))
        return send("font/ttf", "x");
      res.writeHead(404, { "content-type": "text/plain" });
      res.end("not found");
    });
    await new Promise((resolve) =>
      server.listen(0, "127.0.0.1", resolve));
    const base = `http://127.0.0.1:${server.address().port}`;
    const fresh = await launchProfile("profile-old-worker", {
      viewport: VIEW, isMobile: true, hasTouch: true,
      deviceScaleFactor: 1 });
    try {
      const p = fresh.pages()[0] || await fresh.newPage();
      const booted = async (build) => {
        try {
          return await p.evaluate((want) =>
            window.__BUILD_HASH__ === want &&
            window.__bootBuild === want, build);
        } catch { return false; }
      };
      const waitBoot = async (build, timeoutMs) => {
        const start = Date.now();
        while (Date.now() - start < timeoutMs) {
          if (await booted(build)) return true;
          await sleep(250);
        }
        return false;
      };
      await p.goto(base + "/",
        { waitUntil: "domcontentloaded", timeout: 30000 });
      assert(await waitBoot(buildA, 15000),
        "fixture build A never booted");
      let ready = false;
      for (let i = 0; i < 60 && !ready; i++) {
        ready = await p.evaluate(async (build) => {
          const reg = await navigator.serviceWorker
            .getRegistration("/");
          if (!reg?.active || !navigator.serviceWorker.controller)
            return false;
          const cache = await caches.open(
            `metrolist-precache-${build}`);
          return !!(await cache.match("/index.html")) &&
            !!(await cache.match(`/shell-head.js?__v=${build}`)) &&
            !!(await cache.match(`/neonpolis.js?__v=${build}`));
        }, buildA).catch(() => false);
        if (!ready) await sleep(500);
      }
      assert(ready, "build A worker never precached the shell");
      await p.reload(
        { waitUntil: "domcontentloaded", timeout: 30000 })
        .catch(() => {});
      assert(await waitBoot(buildA, 15000),
        "reload under the build A worker failed instead " +
        "of serving its cached shell");
      current = buildB;
      await p.reload(
        { waitUntil: "domcontentloaded", timeout: 30000 })
        .catch(() => {});
      assert(await waitBoot(buildB, 30000),
        "old worker plus new build stalled instead of " +
        "booting and landing on the new build");
      return "old worker served its shell, update landed " +
        "on the new build";
    } finally {
      await fresh.close();
      server.closeAllConnections?.();
      server.close();
    }
  }],
  ["offline.first-visit-then-offline", "smoke", async () => {
    // The reported failure: visit once online, go offline,
    // and the site does not work at all. A fresh profile
    // boots once (the worker registers after boot and
    // precaches every asset), then reloads with the
    // network off and must reach the app from Cache
    // Storage alone, database worker included.
    const fresh = await launchProfile("profile-offline", {
      viewport: VIEW, isMobile: true, hasTouch: true,
      deviceScaleFactor: 1 });
    try {
      const p = fresh.pages()[0] || await fresh.newPage();
      await p.goto(ctx.base + "/#home",
        { waitUntil: "domcontentloaded", timeout: 90000 });
      await p.waitForFunction(
        () => !document.getElementById("shell"),
        null, { timeout: 90000 });
      let missing = ctx.precache;
      for (let i = 0; i < 60 && missing.length; i++) {
        missing = await p.evaluate(async ({ version, urls }) => {
          const cache = await caches.open(
            `metrolist-precache-${version}`);
          const out = [];
          for (const u of urls)
            if (!(await cache.match(u))) out.push(u);
          return out;
        }, { version: ctx.version, urls: ctx.precache });
        if (missing.length) await sleep(2000);
      }
      assert(missing.length === 0,
        `first visit left ${missing.length} assets ` +
        `unprecached: ${missing.slice(0, 5).join(", ")}`);
      await fresh.setOffline(true);
      await p.reload(
        { waitUntil: "domcontentloaded", timeout: 90000 });
      await p.waitForFunction(
        () => !document.getElementById("shell"),
        null, { timeout: 90000 });
      await sleep(4000);
      const shape = await p.evaluate(() => ({
        compose: !!document.querySelector("compose-component"),
        isolated: window.crossOriginIsolated,
        hash: location.hash }));
      assert(shape.compose,
        "offline reload never reached the app (no compose)");
      assert(shape.isolated,
        "offline reload lost cross-origin isolation");
      const buf = await p.screenshot(
        { path: path.join(opt.out, "offline-first-visit.png") });
      assert(buf.length > 6000,
        `offline screenshot only ${buf.length} bytes (blank?)`);
      return `one online visit, offline reload boots, ` +
        `shot ${buf.length}B`;
    } finally {
      await fresh.setOffline(false).catch(() => {});
      await fresh.close();
    }
  }],
  ["shell.load-card-first-cold-and-update-only", "smoke",
  async () => {
    // The load card is for loads that download the build:
    // the first cold start and an update reload. A repeat
    // load from the precache shows the skeleton only. An
    // init-script sampler records what actually painted,
    // since the card is gone by the time boot settles.
    const fresh = await launchProfile("profile-loadcard", {
      viewport: VIEW, isMobile: true, hasTouch: true,
      deviceScaleFactor: 1 });
    try {
      const p = fresh.pages()[0] || await fresh.newPage();
      await p.addInitScript(() => {
        window.__shellSeen = false;
        window.__cardSeen = false;
        setInterval(() => {
          if (document.getElementById("shell"))
            window.__shellSeen = true;
          const card = document.getElementById("load-card");
          if (card) {
            const r = card.getBoundingClientRect();
            const style = getComputedStyle(card);
            // position fixed proves shell.css has applied;
            // before that the render-blocking sheet keeps
            // the card unpainted whatever the DOM says.
            if (r.width > 0 && r.height > 0 &&
                style.position === "fixed" &&
                style.display !== "none")
              window.__cardSeen = true;
          }
        }, 5);
      });
      const seen = () => p.evaluate(() => ({
        shell: window.__shellSeen, card: window.__cardSeen }));
      const bootFresh = async (url) => {
        await p.goto(url,
          { waitUntil: "domcontentloaded", timeout: 90000 });
        await p.waitForFunction(
          () => !document.getElementById("shell"),
          null, { timeout: 90000 });
      };
      await bootFresh(ctx.base + "/#home");
      const first = await seen();
      assert(first.shell && first.card,
        `first cold start: shell=${first.shell} ` +
        `card=${first.card}, want both`);
      // Wait until this build is recorded cached and the
      // precache is complete, then reload: skeleton only.
      let ready = false;
      for (let i = 0; i < 60 && !ready; i++) {
        ready = await p.evaluate(async (version) => {
          if (localStorage.getItem("metrolist-cached-build") !==
              version) return false;
          return caches.has(`metrolist-precache-${version}`);
        }, ctx.version);
        if (!ready) await sleep(2000);
      }
      assert(ready,
        "build never recorded as cached after first boot");
      // reload, not goto: the same URL and hash is a
      // same-document navigation, which would keep the
      // first load's sampler state and prove nothing.
      await p.reload(
        { waitUntil: "domcontentloaded", timeout: 90000 });
      await p.waitForFunction(
        () => !document.getElementById("shell"),
        null, { timeout: 90000 });
      const repeat = await seen();
      assert(repeat.shell && !repeat.card,
        `repeat precache load: shell=${repeat.shell} ` +
        `card=${repeat.card}, want skeleton only`);
      await bootFresh(ctx.base + "/?_update=behaviour#home");
      const update = await seen();
      assert(update.shell && update.card,
        `update reload: shell=${update.shell} ` +
        `card=${update.card}, want both`);
      return "card on first cold + update, skeleton on repeat";
    } finally {
      await fresh.close();
    }
  }],
  ["nav.blocklist-failure-keeps-rendering", "smoke", async () => {
    const fresh = await launchProfile("profile-blocklist-failure", {
      viewport: VIEW, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
      serviceWorkers: "block" });
    const p = fresh.pages()[0] || await fresh.newPage();
    let blocklistAttempts = 0;
    await p.addInitScript(() => {
      const original = window.fetch;
      window.fetch = (...args) => {
        if (String(args[0]).includes("/AiSList/aislist_blocklist.txt")) {
          window.__blocklistFailure = (window.__blocklistFailure || 0) + 1;
          return Promise.reject(new TypeError("forced blocklist fetch failure"));
        }
        return original(...args);
      };
    });
    try {
      await p.goto(ctx.base + "/#home", { waitUntil: "domcontentloaded", timeout: 90000 });
      await p.waitForFunction(() => window.__blocklistFailure > 0, null, { timeout: 90000 });
      blocklistAttempts = await p.evaluate(() => window.__blocklistFailure);
      await p.waitForFunction(() => !!document.querySelector("compose-component"), null, { timeout: 90000 });
      await sleep(8000);
      const home = await p.screenshot();
      await p.evaluate(() => { location.hash = "#settings"; });
      await sleep(3000);
      const settings = await p.screenshot();
      assert(!home.equals(settings), "settings did not render after blocklist failure");
      return `blocklist failed ${blocklistAttempts} time(s); settings rendered`;
    } finally {
      await fresh.close();
    }
  }],
  ["nav.cold-deep-link-library", "smoke", async () => {
    await boot("#library");
    assert(await waitHash("#library"),
      `cold #library settled on ${await hashNow()} (initial tab not seeded)`);
    await shot("nav-library");
    assertShotChanged("boot-home", "nav-library", "library deep link");
    return "cold #library stays #library";
  }],
  ["nav.tabs-and-fragments", "smoke", async () => {
    await boot("#home", 4000);
    await tap(0.5, 0.957); // Search tab
    assert(await waitHash("#search"), `search tab -> ${await hashNow()}`);
    await sleep(2500); await shot("nav-search");
    await tap(0.833, 0.957); // Library tab
    assert(await waitHash("#library"), `library tab -> ${await hashNow()}`);
    await tap(0.167, 0.957); // Home tab
    assert(await waitHash("#home"), `home tab -> ${await hashNow()}`);
    return "home/search/library tabs write their fragments";
  }],
  ["nav.hash-edit-settings-about-back", "smoke", async () => {
    // After a renderer-crash recovery the page may be blank;
    // this check is about hash edits in a booted app.
    const booted = await page.evaluate(() =>
      !!document.querySelector("compose-component")).catch(() => false);
    if (!booted) await boot("#home", 4000);
    await page.evaluate(() => { location.hash = "#settings"; });
    assert(await waitHash("#settings"), `hash edit -> ${await hashNow()}`);
    await sleep(3500); await shot("nav-settings");
    assertShotChanged("boot-home", "nav-settings", "settings");
    await page.evaluate(() => { location.hash = "#about"; });
    assert(await waitHash("#about"), `hash edit -> ${await hashNow()}`);
    await sleep(3500); await shot("nav-about");
    assertShotChanged("nav-settings", "nav-about", "about");
    await page.goBack();
    assert(await waitHash("#settings"), `back -> ${await hashNow()}, want #settings`);
    return "#settings/#about navigate after boot, Back returns";
  }],
  ["nav.downloads-page", "smoke", async () => {
    const booted = await page.evaluate(() =>
      !!document.querySelector("compose-component")).catch(() => false);
    if (!booted) await boot("#home", 4000);
    await page.evaluate(() => { location.hash = "#downloads"; });
    assert(await waitHash("#downloads"),
      `hash edit -> ${await hashNow()}, want #downloads`);
    await sleep(3500);
    await shot("nav-downloads");
    assertShotChanged("nav-settings", "nav-downloads", "downloads page");
    await page.goBack();
    assert(await waitHash("#settings"),
      `back -> ${await hashNow()}, want #settings`);
    return "#downloads opens the Downloads page, Back returns";
  }],
  ["interaction.soft-ripple-focus-ring", "smoke", async () => {
    // Settings rows carry the Material Web soft ripple and the
    // inward focus ring. Press-and-hold must paint the ripple
    // while held, before any navigation, and Tab must paint a
    // focus ring; the canvas has no semantics, so a changed
    // screenshot is the behavior. Release off the row so the
    // press does not navigate. The dark pass repeats the press
    // under a dark colour scheme.
    const rowY = Number(process.env.SETTINGS_ROW_Y || 278);
    const pressRow = async (p, name) => {
      await p.mouse.move(VIEW.width / 2, rowY);
      await p.mouse.down();
      // Mid-grow: fade-in is 105ms, grow 450ms.
      await sleep(300);
      const buf = await p.screenshot(
        { path: path.join(opt.out, name + ".png") });
      ctx.shots[name] = buf;
      await p.mouse.move(8, 8);
      await p.mouse.up();
      await sleep(800);
    };
    await boot("#settings", 4000);
    await shot("interaction-settings");
    await pressRow(page, "interaction-press");
    assertShotChanged("interaction-settings", "interaction-press",
      "press ripple");
    assert(await hashNow() === "#settings",
      `press release navigated to ${await hashNow()}`);
    await page.keyboard.press("Tab");
    await sleep(900);
    await shot("interaction-focus");
    assertShotChanged("interaction-settings", "interaction-focus",
      "keyboard focus ring");
    const dark = await launchProfile("profile-dark", {
      viewport: VIEW, colorScheme: "dark" });
    try {
      const darkPage = dark.pages()[0] || await dark.newPage();
      await darkPage.goto(ctx.base + "/#settings",
        { waitUntil: "domcontentloaded", timeout: 90000 });
      await darkPage.waitForFunction(
        () => !document.getElementById("shell"),
        null, { timeout: 90000 });
      await sleep(4000);
      const buf = await darkPage.screenshot(
        { path: path.join(opt.out, "interaction-settings-dark.png") });
      ctx.shots["interaction-settings-dark"] = buf;
      await pressRow(darkPage, "interaction-press-dark");
      assertShotChanged("interaction-settings-dark",
        "interaction-press-dark", "dark press ripple");
      assertShotChanged("interaction-press", "interaction-press-dark",
        "dark colour scheme");
    } finally {
      await dark.close();
    }
    return "press ripple and Tab focus ring paint, light and dark";
  }],
  ["search.typing-queries-proxy", "smoke", async () => {
    if (opt.mockProxy) skip("mock proxy has no search backend");
    await boot("#search", 4000);
    const before = ctx.apiLog.length;
    await tap(0.5, 42 / VIEW.height);
    await sleep(1500);
    await page.keyboard.type("daft punk", { delay: 110 });
    await sleep(6000);
    await shot("search-typed");
    assertShotChanged("nav-search", "search-typed", "search typing");
    const hits = ctx.apiLog.slice(before).filter((r) =>
      /getSearch(Suggestions|Summary|Results)|searchFiltered/.test(r) &&
      r.startsWith("200"));
    assert(hits.length > 0,
      `no successful search API call; saw ${ctx.apiLog.slice(before).join(", ")}`);
    await page.keyboard.press("Enter");
    await sleep(6000);
    await shot("search-enter");
    return hits[0];
  }],
  ["podcast.deep-link-loads", "smoke", async () => {
    if (opt.mockProxy) skip("mock proxy has no podcast backend");
    if (!ctx.podcastId) skip("api.podcast-page captured no podcast");
    // The user path that was broken: opening a podcast. The
    // screen loads the complete page through the proxy, so a
    // successful getPodcast call plus a changed screen is the
    // behavior; the canvas has no text to read.
    const before = ctx.apiLog.length;
    await boot(`#podcast/${ctx.podcastId}`, 4000);
    let hit = null;
    for (let i = 0; i < 30 && !hit; i++) {
      hit = ctx.apiLog.slice(before).find((r) =>
        /\/api\/music\/getPodcast$/.test(r) && r.startsWith("200"));
      if (!hit) await sleep(2000);
    }
    assert(hit,
      `no successful getPodcast call; saw ` +
      ctx.apiLog.slice(before).join(", "));
    await sleep(3000);
    await shot("podcast-page");
    assertShotChanged("boot-home", "podcast-page", "podcast page");
    return hit;
  }],
  ["formfactor.tv-override", "smoke", async () => {
    // Ordinal 3 = TELEVISION (AUTO/TOUCH/DESKTOP/TV/AUTOMOTIVE).
    // Seeding the stored preference is setup; the assertion is
    // the rendered form factor differing from touch and taking
    // arrow-key focus without errors.
    const tv = await launchProfile("profile-tv", { viewport: VIEW });
    ctx.failPage = tv.pages()[0] || await tv.newPage();
    const tvPage = ctx.failPage;
    const errors = [];
    tvPage.on("pageerror", (e) => errors.push(String(e)));
    await tvPage.addInitScript(() => {
      try { localStorage.setItem("metrolist.settings.formFactorOverride", "3"); }
      catch {}
    });
    await tvPage.goto(ctx.base + "/#home", { waitUntil: "domcontentloaded", timeout: 90000 });
    await tvPage.waitForFunction(() => !document.getElementById("shell"),
      null, { timeout: 90000 });
    await sleep(7000);
    const buf = await tvPage.screenshot(
      { path: path.join(opt.out, "formfactor-tv.png") });
    ctx.shots["formfactor-tv"] = buf;
    assertShotChanged("boot-home", "formfactor-tv", "TV form factor");
    await tvPage.keyboard.press("ArrowDown");
    await sleep(800);
    await tvPage.keyboard.press("ArrowRight");
    await sleep(800);
    assert(errors.length === 0, `TV page errors: ${errors[0]}`);
    ctx.failPage = null;
    await tv.close();
    return "TV override renders rail form factor, arrows safe";
  }],
  ["viewport.ipad-landscape-canvas", "smoke", async () => {
    // iPad Mini 6 landscape in Chromium: 1133x744 CSS px at
    // deviceScaleFactor 2. Two iOS behaviors are simulated
    // because Chromium reports neither: safe-area insets
    // (CDP override, 47/24/20/47 px) and a stale portrait
    // visualViewport at launch (the iPad Safari standalone
    // quirk). The original patch 0112 padded #root by the
    // insets and sized it from visualViewport; Compose
    // sizes its scene from #root.clientWidth (padding
    // included) while CSS displays the canvas at the
    // content-box size, so the canvas squeezed and every
    // touch scaled off-position, and a stale visualViewport
    // left whole screen edges uncovered. That sizing was
    // folded out of 0112; this check is the regression
    // guard. The assertion is the invariant a user feels:
    // the canvas fills the layout viewport exactly, at 0,0,
    // and taps at the far right edge land on what is drawn
    // there. The insets are consumed inside the canvas
    // through Compose WindowInsets, so the top bar sits
    // below the 24px top inset and its actions clear the
    // 47px right inset: coordinates are the account button
    // in the top bar (1058,56) and the Settings row of the
    // dialog it opens (566,530); if the layout moves, this
    // check names the tap.
    const VIEW_IPAD = { width: 1133, height: 744 };
    const ipad = await launchProfile("profile-ipad", {
      viewport: VIEW_IPAD, isMobile: true, hasTouch: true,
      deviceScaleFactor: 2,
      userAgent: "Mozilla/5.0 (iPad; CPU OS 27_3 like Mac OS X) " +
        "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 " +
        "Mobile/15E148 Safari/604.1" });
    const ipadPage = ipad.pages()[0] || await ipad.newPage();
    const errors = [];
    ipadPage.on("pageerror", (e) => errors.push(String(e)));
    let insetsApplied = "unavailable";
    try {
      const cdp = await ipad.newCDPSession(ipadPage);
      await cdp.send("Emulation.setSafeAreaInsetsOverride",
        { insets: { top: 24, right: 47, bottom: 20, left: 47 } });
      insetsApplied = "47/24/20/47";
    } catch (e) { insetsApplied = `override refused (${String(e).slice(0, 80)})`; }
    await ipadPage.addInitScript(() => {
      try {
        Object.defineProperty(window, "visualViewport", {
          configurable: true,
          value: { width: 744, height: 1133, scale: 1,
            offsetLeft: 0, offsetTop: 0, pageLeft: 0, pageTop: 0,
            addEventListener() {}, removeEventListener() {} } });
      } catch {}
    });
    try {
      await ipadPage.goto(ctx.base + "/#home",
        { waitUntil: "domcontentloaded", timeout: 90000 });
      await ipadPage.waitForFunction(() => !document.getElementById("shell"),
        null, { timeout: 90000 });
      await sleep(4000); // past any launch-settle re-syncs
      const geo = await ipadPage.evaluate(() => {
        const root = document.getElementById("root");
        let canvas = null;
        const find = (el) => {
          if (canvas) return;
          if (el.tagName === "CANVAS") { canvas = el; return; }
          if (el.shadowRoot) for (const c of el.shadowRoot.children) find(c);
          for (const c of el.children) find(c);
        };
        if (root) find(root);
        const r = canvas?.getBoundingClientRect();
        const cs = root ? getComputedStyle(root) : null;
        const probe = document.createElement("div");
        probe.style.cssText =
          "padding:env(safe-area-inset-top,0px) " +
          "env(safe-area-inset-right,0px) " +
          "env(safe-area-inset-bottom,0px) " +
          "env(safe-area-inset-left,0px)";
        document.body.appendChild(probe);
        const pc = getComputedStyle(probe);
        const envPad = [pc.paddingTop, pc.paddingRight,
          pc.paddingBottom, pc.paddingLeft];
        probe.remove();
        return { inner: [window.innerWidth, window.innerHeight],
          vv: window.visualViewport
            ? [window.visualViewport.width, window.visualViewport.height]
            : null,
          rootClient: root ? [root.clientWidth, root.clientHeight] : null,
          rootPad: cs ? [cs.paddingTop, cs.paddingRight,
            cs.paddingBottom, cs.paddingLeft] : null,
          canvasRect: r ? [r.left, r.top, r.width, r.height] : null,
          canvasAttr: canvas ? [canvas.width, canvas.height] : null,
          envPad };
      });
      const fmt = (a) => (a || []).join("x");
      assert(geo.vv && geo.vv[0] === 744 && geo.vv[1] === 1133,
        `stale-visualViewport simulation did not stick: vv=${fmt(geo.vv)}`);
      assert(geo.rootClient &&
        Math.abs(geo.rootClient[0] - geo.inner[0]) <= 1 &&
        Math.abs(geo.rootClient[1] - geo.inner[1]) <= 1,
        `#root client ${fmt(geo.rootClient)} != layout viewport ` +
        `${fmt(geo.inner)} (vv ${fmt(geo.vv)}, env insets ` +
        `${(geo.envPad || []).join("/")}, override ${insetsApplied})`);
      assert(geo.canvasRect,
        "no canvas found in the compose shadow DOM after boot");
      const [cl, ct, cw, ch] = geo.canvasRect;
      assert(Math.abs(cl) <= 1 && Math.abs(ct) <= 1 &&
        Math.abs(cw - geo.inner[0]) <= 2 &&
        Math.abs(ch - geo.inner[1]) <= 2,
        `canvas rect ${cl},${ct} ${cw}x${ch} != viewport ` +
        `${fmt(geo.inner)} at 0,0 (root pad ` +
        `${(geo.rootPad || []).join("/")}px, env insets ` +
        `${(geo.envPad || []).join("/")}, backing ` +
        `${fmt(geo.canvasAttr)})`);
      ctx.shots["viewport-ipad-home"] = await ipadPage.screenshot(
        { path: path.join(opt.out, "viewport-ipad-home.png") });
      await ipadPage.mouse.click(1058, 56);
      await sleep(3000);
      ctx.shots["viewport-ipad-dialog"] = await ipadPage.screenshot(
        { path: path.join(opt.out, "viewport-ipad-dialog.png") });
      await ipadPage.mouse.click(566, 530);
      let hash = "";
      for (let i = 0; i < 38 && hash !== "#settings"; i++) {
        hash = await ipadPage.evaluate(() => location.hash).catch(() => "");
        if (hash !== "#settings") await sleep(400);
      }
      assert(hash === "#settings",
        `far-edge taps landed at hash ${hash || "(none)"}, want ` +
        `#settings via the account dialog Settings row`);
      assert(errors.length === 0, `iPad page errors: ${errors[0]}`);
      return `canvas ${cw}x${ch}@{${cl},${ct}} fills ` +
        `${fmt(geo.inner)}, root pad ${(geo.rootPad || []).join("/")}px, ` +
        `env insets ${(geo.envPad || []).join("/")} ` +
        `(override ${insetsApplied}), stale vv 744x1133 ignored, ` +
        `far-edge taps reached #settings`;
    } finally {
      await ipad.close().catch(() => {});
    }
  }],
  ["playback.stream-plays", "full", async () => {
    if (opt.mockProxy) skip("mock proxy cannot resolve a real stream");
    if (!ctx.songId) {
      await boot("#home", 8000);
      ctx.songId = ctx.capturedIds[0] || "";
    }
    assert(ctx.songId, "no song id captured from home (pass --song ID)");
    const apiBefore = ctx.apiLog.length;
    await page.goto(`${ctx.base}/#song=${ctx.songId}`,
      { waitUntil: "domcontentloaded", timeout: 90000 });
    await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
    // Stream resolution mints attestation server-side and can
    // take most of a minute; it also intermittently answers
    // 502, after which the player sits paused with no source
    // and never retries on its own. One reload is what a user
    // does then, so allow exactly that and say so in the
    // evidence; a second failure is a real failure.
    let playing = await waitPlaying(120000);
    let retried = false;
    if (!playing) {
      retried = true;
      const stalled = await audioState();
      if (stalled.src && stalled.paused) {
        // Resolved but autoplay never started: tap Play,
        // as a user would, instead of reloading.
        await tap(0.5, 650 / VIEW.height);
      } else {
        await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
      }
      playing = await waitPlaying(120000);
    }
    assert(playing, `song ${ctx.songId} never started playing; ` +
      `audio=${JSON.stringify(await audioState())} playerApi=` +
      ctx.apiLog.slice(apiBefore).filter((r) => r.includes("/api/player")).join(", "));
    assert(playing.src.startsWith("/media/"),
      `audio src ${playing.src.slice(0, 40)}, want same-origin /media/`);
    assert(playing.title, "media session metadata has no title");
    const t0 = playing.t;
    let later = playing;
    for (let i = 0; i < 20 && later.t <= t0 + 2; i++) {
      await sleep(1500);
      later = await audioState();
    }
    assert(later.t > t0 + 2,
      `currentTime stuck at ${later.t} (paused=${later.paused} err=${later.err})`);
    ctx.playing = true;
    await shot("playback-playing");
    return `"${playing.title}" ${Math.round(playing.dur)}s, t ${t0.toFixed(1)}->${later.t.toFixed(1)}` +
      (retried ? " (after one retry)" : "");
  }],
  ["playback.media-ranges", "full", async () => {
    if (opt.mockProxy) skip("mock proxy cannot resolve a real stream");
    if (!ctx.playing) skip("prerequisite playback.stream-plays did not pass");
    const ranges = await page.evaluate(async () => {
      const src = window.__metrolistAudio?.getAttribute("src");
      const get = async (range) => {
        const r = await fetch(src, { headers: { Range: range } });
        const buf = await r.arrayBuffer();
        return { status: r.status, len: buf.byteLength,
          cr: r.headers.get("content-range"),
          type: r.headers.get("content-type") };
      };
      return { head: await get("bytes=0-99"),
        suffix: await get("bytes=-1000"),
        unsat: await get("bytes=999999999-") };
    });
    assert(ranges.head.status === 206 && ranges.head.len === 100,
      `head range ${JSON.stringify(ranges.head)}`);
    assert(/^bytes 0-99\/\d+$/.test(ranges.head.cr || ""),
      `content-range ${ranges.head.cr}`);
    assert(ranges.suffix.status === 206 && ranges.suffix.len === 1000,
      `suffix range ${JSON.stringify(ranges.suffix)}`);
    assert(ranges.unsat.status === 416,
      `unsatisfiable range status ${ranges.unsat.status}, want 416`);
    return `${ranges.head.type} ${ranges.head.cr}`;
  }],
  ["playback.seek", "full", async () => {
    if (opt.mockProxy) skip("mock proxy cannot resolve a real stream");
    if (!ctx.playing) skip("prerequisite playback.stream-plays did not pass");
    const seek = await page.evaluate(async () => {
      const a = window.__metrolistAudio;
      const before = a.currentTime;
      a.currentTime = before + 30;
      await new Promise((r) => setTimeout(r, 5000));
      return { before, after: a.currentTime, paused: a.paused };
    });
    assert(seek.after > seek.before + 25,
      `seek ${seek.before.toFixed(1)} -> ${seek.after.toFixed(1)}`);
    assert(!seek.paused, "playback paused after seek");
    return `${seek.before.toFixed(1)}s -> ${seek.after.toFixed(1)}s, still playing`;
  }],
  ["lyrics.fetch-and-render", "full", async () => {
    if (opt.mockProxy) skip("mock proxy has no lyrics backend");
    if (!ctx.playing) skip("prerequisite playback.stream-plays did not pass");
    const before = ctx.apiLog.length;
    await tap(185 / VIEW.width, 876 / VIEW.height); // lyrics button
    await sleep(9000);
    await shot("lyrics");
    assertShotChanged("playback-playing", "lyrics", "lyrics view");
    const hits = ctx.apiLog.slice(before)
      .filter((r) => r.includes("/api/lyrics/getLyrics"));
    assert(hits.length > 0, "lyrics view made no getLyrics call");
    assert(hits.some((r) => r.startsWith("200")),
      `getLyrics never succeeded: ${hits.join(", ")}`);
    return hits.join(", ");
  }],
  ["viewport.ipad-rotate-fullscreen-lyrics", "full", async () => {
    if (opt.mockProxy) skip("mock proxy cannot resolve a real stream");
    if (!ctx.songId) skip("no song id captured (pass --song ID)");
    // Reported on iPad mini: start landscape, open the player,
    // expand lyrics to fullscreen, rotate to portrait, and an
    // excessive dead strip appears below the lyrics, as if the
    // bottom safe area had grown by the old orientation. The
    // invariant a user feels: after rotation the canvas fills
    // the portrait viewport exactly, still fullscreen, with
    // portrait safe-area insets, so lyrics and controls use
    // the whole height instead of stopping at the landscape
    // height. Safe-area insets are simulated with the CDP
    // override, as in viewport.ipad-landscape-canvas:
    // landscape 47/24/20/47, portrait 0/24/20/0 (l/t/b/r).
    const LAND = { width: 1133, height: 744 };
    const PORT = { width: 744, height: 1133 };
    const ipad = await launchProfile("profile-ipad-rotate", {
      viewport: LAND, isMobile: true, hasTouch: true,
      deviceScaleFactor: 2,
      userAgent: "Mozilla/5.0 (iPad; CPU OS 27_3 like Mac OS X) " +
        "AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.3 " +
        "Mobile/15E148 Safari/604.1" });
    const p = ipad.pages()[0] || await ipad.newPage();
    ctx.failPage = p;
    const errors = [];
    p.on("pageerror", (e) => errors.push(String(e)));
    try {
      const cdp = await ipad.newCDPSession(p);
      const setInsets = (insets) =>
        cdp.send("Emulation.setSafeAreaInsetsOverride", { insets })
          .catch(() => null);
      await setInsets({ top: 24, right: 47, bottom: 20, left: 47 });
      await p.goto(`${ctx.base}/#song=${ctx.songId}`,
        { waitUntil: "domcontentloaded", timeout: 90000 });
      // As in playback.stream-plays: a cold deep link can sit
      // paused with no source after a refused resolution, and
      // one reload is what a user does then.
      await p.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
      await p.waitForFunction(() => !document.getElementById("shell"),
        null, { timeout: 90000 });
      const audio = () => p.evaluate(() => {
        const a = window.__metrolistAudio;
        return { src: a?.getAttribute("src") || "",
          paused: a ? a.paused : null,
          dur: a && isFinite(a.duration) ? a.duration : 0,
          title: navigator.mediaSession?.metadata?.title || null,
          hash: location.hash };
      }).catch(() => null);
      // The rotation invariant needs the player open with a
      // song loaded, not audio actually advancing: stream
      // resolution is attestation-lottery dependent and is
      // playback.stream-plays' job to gate. Lyrics load and
      // expand the same paused.
      let opened = null;
      for (let round = 0; round < 2 && !opened; round++) {
        for (let i = 0; i < 40 && !opened; i++) {
          const s = await audio();
          if (s?.hash === "#player" && s.title) opened = s;
          else await sleep(1500);
        }
        if (!opened && round === 0)
          await p.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
      }
      assert(opened,
        "player never opened in landscape iPad profile; " +
        `audio=${JSON.stringify(await audio())}`);
      await sleep(3000);
      ctx.shots["ipad-rotate-player"] = await p.screenshot(
        { path: path.join(opt.out, "ipad-rotate-player.png") });
      // Lyrics button in the landscape player bottom row;
      // LYRICS_LAND_X/Y override if the layout moves.
      await p.mouse.click(Number(process.env.LYRICS_LAND_X || 762),
        Number(process.env.LYRICS_LAND_Y || 667));
      await sleep(6000);
      ctx.shots["ipad-rotate-lyrics"] = await p.screenshot(
        { path: path.join(opt.out, "ipad-rotate-lyrics.png") });
      assertShotChanged("ipad-rotate-player", "ipad-rotate-lyrics",
        "landscape lyrics view");
      // F expands lyrics and drives browser fullscreen.
      await p.keyboard.press("f");
      let fullscreen = false;
      for (let i = 0; i < 20 && !fullscreen; i++) {
        fullscreen = await p.evaluate(() =>
          !!(document.fullscreenElement ||
            document.webkitFullscreenElement)).catch(() => false);
        if (!fullscreen) await sleep(500);
      }
      assert(fullscreen,
        "expanded lyrics did not enter browser fullscreen");
      await sleep(2000);
      // Rotate: portrait window, portrait insets.
      // setViewportSize refuses a fullscreen window, so resize
      // the window itself through CDP, then update the emulated
      // device metrics, which can remain fixed after a window resize.
      await setInsets({ top: 24, right: 0, bottom: 20, left: 0 });
      try {
        const { windowId } = await cdp.send("Browser.getWindowForTarget");
        await cdp.send("Browser.setWindowBounds", { windowId,
          bounds: { width: PORT.width, height: PORT.height,
            windowState: "normal" } });
      } catch {
        // Headless browsers may not support window resizing.
      }
      await cdp.send("Emulation.setDeviceMetricsOverride", {
        width: PORT.width, height: PORT.height,
        deviceScaleFactor: 2, mobile: true });
      await sleep(4000); // rotation settle, inset re-read
      const geo = await p.evaluate(() => {
        const root = document.getElementById("root");
        let canvas = null;
        const find = (el) => {
          if (canvas) return;
          if (el.tagName === "CANVAS") { canvas = el; return; }
          if (el.shadowRoot) for (const c of el.shadowRoot.children) find(c);
          for (const c of el.children) find(c);
        };
        if (root) find(root);
        const r = canvas?.getBoundingClientRect();
        const host = root?.querySelector("compose-component")
          ?.getBoundingClientRect();
        const probe = document.createElement("div");
        probe.style.cssText =
          "padding:env(safe-area-inset-top,0px) " +
          "env(safe-area-inset-right,0px) " +
          "env(safe-area-inset-bottom,0px) " +
          "env(safe-area-inset-left,0px)";
        document.body.appendChild(probe);
        const pc = getComputedStyle(probe);
        const envPad = [pc.paddingTop, pc.paddingRight,
          pc.paddingBottom, pc.paddingLeft];
        probe.remove();
        return { inner: [window.innerWidth, window.innerHeight],
          rootClient: root ? [root.clientWidth, root.clientHeight] : null,
          canvasRect: r ? [r.left, r.top, r.width, r.height] : null,
          canvasAttr: canvas ? [canvas.width, canvas.height] : null,
          screen: [window.screen.width, window.screen.height],
          hostRect: host ? [host.left, host.top, host.width, host.height] : null,
          fullscreen: !!(document.fullscreenElement ||
            document.webkitFullscreenElement),
          envPad };
      });
      const fmt = (a) => (a || []).join("x");
      assert(geo.fullscreen, "rotation left browser fullscreen");
      assert(geo.inner[0] === PORT.width && geo.inner[1] === PORT.height,
        `layout viewport ${fmt(geo.inner)} != portrait ` +
        `${PORT.width}x${PORT.height}`);
      assert(geo.canvasRect, "no canvas after rotation");
      assert(geo.canvasAttr && geo.canvasAttr[1] > geo.canvasAttr[0],
        `canvas backing ${fmt(geo.canvasAttr)} is not portrait ` +
        `after rotation; the scene kept the landscape size`);
      const [cl, ct, cw, ch] = geo.canvasRect;
      assert(Math.abs(cl) <= 1 && Math.abs(ct) <= 1 &&
        Math.abs(cw - PORT.width) <= 2 &&
        Math.abs(ch - PORT.height) <= 2,
        `canvas rect ${cl},${ct} ${cw}x${ch} != portrait viewport ` +
        `${PORT.width}x${PORT.height} at 0,0 after rotating ` +
        `fullscreen lyrics (root client ${fmt(geo.rootClient)}, ` +
        `host ${fmt(geo.hostRect)}, env insets ` +
        `${(geo.envPad || []).join("/")}); a short canvas is the ` +
        `dead bottom strip`);
      ctx.shots["ipad-rotate-portrait"] = await p.screenshot(
        { path: path.join(opt.out, "ipad-rotate-portrait.png") });
      // Swipe the player down, ending at the very bottom edge
      // where the dead strip was. The gesture must settle and
      // dismiss the player, not stick mid-drag with input
      // blocked when the pointer leaves through the bottom.
      await p.mouse.move(PORT.width / 2, 300);
      await p.mouse.down();
      await p.mouse.move(PORT.width / 2, PORT.height - 8, { steps: 24 });
      await p.mouse.up();
      let dismissed = false;
      for (let i = 0; i < 25 && !dismissed; i++) {
        dismissed = await p.evaluate(() =>
          !(document.fullscreenElement ||
            document.webkitFullscreenElement)).catch(() => false);
        if (!dismissed) await sleep(600);
      }
      await sleep(2500);
      ctx.shots["ipad-rotate-dismissed"] = await p.screenshot(
        { path: path.join(opt.out, "ipad-rotate-dismissed.png") });
      assert(dismissed,
        "swipe down after rotation did not dismiss the player " +
        "(still fullscreen; sheet stuck mid-drag?)");
      assertShotChanged("ipad-rotate-portrait", "ipad-rotate-dismissed",
        "player dismissed after rotation");
      assert(errors.length === 0, `iPad rotate page errors: ${errors[0]}`);
      return `landscape player -> fullscreen lyrics -> portrait: ` +
        `canvas ${cw}x${ch}@${cl},${ct} fills ${fmt(geo.inner)}, ` +
        `env insets ${(geo.envPad || []).join("/")}, backing ` +
        `${fmt(geo.canvasAttr)}, screen ${fmt(geo.screen)}, still ` +
        `fullscreen, swipe down to the bottom edge dismissed it`;
    } finally {
      await ipad.close().catch(() => {});
    }
  }],
  ["downloads.opfs-and-offline", "full", async () => {
    if (opt.mockProxy) skip("mock proxy cannot resolve a real stream");
    if (!ctx.playing) skip("prerequisite playback.stream-plays did not pass");
    // Back to the player, open its menu, tap Download.
    await tap(185 / VIEW.width, 876 / VIEW.height);
    await sleep(2500);
    await tap(373 / VIEW.width, 876 / VIEW.height); // player menu
    await sleep(2500);
    await shot("downloads-menu");
    // The menu outgrew the sheet: View artist, View album,
    // and Song details push Download below the fold, where
    // the old fixed tap landed on Song details. Scroll the
    // sheet up first; DOWNLOAD_Y still overrides the row.
    await page.mouse.move(VIEW.width / 2, VIEW.height * 0.85);
    await page.mouse.down();
    await page.mouse.move(VIEW.width / 2, VIEW.height * 0.55,
      { steps: 12 });
    await page.mouse.up();
    await sleep(1500);
    await shot("downloads-menu-scrolled");
    await tap(0.5, Number(process.env.DOWNLOAD_Y || 480) / VIEW.height);
    const opfsState = () => page.evaluate(async () => {
      const out = { files: {}, index: {} };
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle("downloads");
        for await (const e of dir.values())
          if (e.kind === "file") out.files[e.name] = (await e.getFile()).size;
      } catch (e) { out.error = String(e); }
      for (let i = 0; i < localStorage.length; i++) {
        const k = localStorage.key(i);
        if (k.startsWith("metrolist.download."))
          out.index[k.slice("metrolist.download.".length)] = localStorage.getItem(k);
      }
      return out;
    });
    let downloaded = null;
    const start = Date.now();
    while (Date.now() - start < 240000) {
      const s = await opfsState();
      const name = s.index[ctx.songId];
      if (name && s.files[name] > 1024 * 1024) {
        downloaded = { name, size: s.files[name] }; break;
      }
      await sleep(3000);
    }
    assert(downloaded,
      `download never landed in OPFS: ${JSON.stringify(await opfsState())}`);
    const ranges = await page.evaluate(async (name) => {
      const get = async (headers) => {
        const r = await fetch("/downloads/" + name, { headers });
        const buf = await r.arrayBuffer();
        return { status: r.status, len: buf.byteLength,
          cr: r.headers.get("content-range") };
      };
      return { open: await get({ Range: "bytes=1048576-" }),
        suffix: await get({ Range: "bytes=-1000" }),
        unsat: await get({ Range: "bytes=99999999-" }) };
    }, downloaded.name);
    assert(ranges.open.status === 206 &&
      ranges.open.len === downloaded.size - 1048576,
      `OPFS open range ${JSON.stringify(ranges.open)} vs size ${downloaded.size}`);
    assert(ranges.suffix.status === 206 && ranges.suffix.len === 1000,
      `OPFS suffix range ${JSON.stringify(ranges.suffix)}`);
    assert(ranges.unsat.status === 416,
      `OPFS unsatisfiable range ${ranges.unsat.status}, want 416`);
    // Offline: reload from cache, play the download from OPFS.
    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
      await page.waitForFunction(() => !document.getElementById("shell"),
        null, { timeout: 90000 });
      await sleep(6000);
      // The reload restores the player sheet over the bottom
      // nav, so a Library-tab tap lands on the player. A
      // manual hash edit is supported navigation and closes
      // the sheet onto the library.
      await page.evaluate(() => { location.hash = "#library"; });
      // Offline boot can sit on the skeleton well past a fixed
      // sleep; tap Library until the fragment proves it landed.
      let inLibrary = false;
      for (let i = 0; i < 15 && !inLibrary; i++) {
        await tap(343 / VIEW.width, 876 / VIEW.height); // Library tab
        inLibrary = await waitHash("#library", 3000);
      }
      assert(inLibrary, `offline Library tab never landed (hash ${await hashNow()})`);
      await sleep(4000);
      await shot("downloads-offline-library");
      await tap(0.5, 300 / VIEW.height); // Downloaded tile
      await sleep(4000);
      await shot("downloads-offline-list");
      // Regression: offline ... menu and Song details used
      // to throw uncaught from LaunchedEffect and freeze
      // the canvas behind the modal. Open the menu, then
      // prove the app still navigates afterwards.
      await tap(0.92, 740 / VIEW.height); // track ... menu
      await sleep(4000);
      await shot("downloads-offline-menu");
      await page.evaluate(() => { location.hash = "#library"; });
      assert(await waitHash("#library", 5000),
        "app froze after offline downloads menu");
      await tap(0.5, 300 / VIEW.height); // Downloaded tile
      await sleep(4000);
      await tap(0.5, 740 / VIEW.height); // downloaded song row
      const offline = await waitPlaying(60000);
      assert(offline && (offline.src.startsWith("blob:") ||
        offline.src.startsWith("/downloads/")),
        `offline playback ${JSON.stringify(await audioState())}`);
      await shot("downloads-offline");
      const keptOffline = await opfsState();
      assert(keptOffline.index[ctx.songId] === downloaded.name &&
        keptOffline.files[downloaded.name] === downloaded.size,
        `download vanished after offline play: ${JSON.stringify(keptOffline)}`);
    } finally {
      await context.setOffline(false);
    }
    // Regression: a downloaded copy that errors in the
    // audio element must not undownload itself. Corrupt
    // the file at the same length (startup reconciliation
    // keeps it: size still matches its record), play it
    // from the Downloaded folder, and require the stream
    // fallback plus the index and file still present.
    await page.evaluate(async ({ name, size }) => {
      const root = await navigator.storage.getDirectory();
      const dir = await root.getDirectoryHandle("downloads");
      const handle = await dir.getFileHandle(name);
      const writable = await handle.createWritable();
      const chunk = new Uint8Array(1024 * 1024);
      for (let left = size; left > 0; left -= chunk.length)
        await writable.write(chunk.subarray(0, Math.min(left, chunk.length)));
      await writable.close();
    }, downloaded);
    await page.reload({ waitUntil: "domcontentloaded", timeout: 90000 });
    await page.waitForFunction(() => !document.getElementById("shell"),
      null, { timeout: 90000 });
    await sleep(6000);
    await page.evaluate(() => { location.hash = "#library"; });
    let backInLibrary = false;
    for (let i = 0; i < 15 && !backInLibrary; i++) {
      await tap(343 / VIEW.width, 876 / VIEW.height); // Library tab
      backInLibrary = await waitHash("#library", 3000);
    }
    assert(backInLibrary,
      `Library tab never landed after corrupt reload (hash ${await hashNow()})`);
    await sleep(4000);
    await tap(0.5, 300 / VIEW.height); // Downloaded tile
    await sleep(4000);
    await shot("downloads-corrupt-list");
    await tap(0.5, 740 / VIEW.height); // downloaded song row
    const fallback = await waitPlaying(90000);
    assert(fallback && fallback.src.startsWith("/media/"),
      `corrupt download did not fall back to stream: ` +
      JSON.stringify(await audioState()));
    const kept = await opfsState();
    assert(kept.index[ctx.songId] === downloaded.name &&
      kept.files[downloaded.name] === downloaded.size,
      `download undownloaded itself after playback error: ` +
      JSON.stringify(kept));
    await shot("downloads-corrupt-fallback");
    return `${downloaded.name} ${downloaded.size}B, ranges ok, ` +
      `offline plays, corrupt copy kept after fallback`;
  }],
];

// ------------------------------------------------------------------
// Runner
// ------------------------------------------------------------------
const results = [];
async function runCheck(id, tier, fn, isBrowser = false) {
  if (opt.tier === "smoke" && tier === "full") return;
  if (opt.only && !id.includes(opt.only)) return;
  const t0 = Date.now();
  try {
    if (isBrowser && ctx.recoverPage) await ctx.recoverPage();
    const detail = await fn();
    results.push({ id, status: "PASS", detail: detail || "",
      ms: Date.now() - t0 });
    console.log(`PASS ${id} (${((Date.now() - t0) / 1000).toFixed(1)}s) ${detail || ""}`);
  } catch (e) {
    if (e instanceof Skip) {
      results.push({ id, status: "SKIP", detail: e.message, ms: Date.now() - t0 });
      console.log(`SKIP ${id} ${e.message}`);
    } else {
      results.push({ id, status: "FAIL", detail: e.message, ms: Date.now() - t0 });
      console.log(`FAIL ${id} ${e.message}`);
      const failPage = ctx.failPage || page;
      if (failPage) await failPage.screenshot(
        { path: path.join(opt.out, "fail-" + id + ".png") }).catch(() => {});
      ctx.failPage = null;
    }
  }
}

let distServer = null;
if (opt.dist) {
  const started = await startDistServer(path.resolve(opt.dist));
  distServer = started.server;
  ctx.base = started.base;
  ctx.live = false;
}
console.log(`behavior gate: base=${ctx.base} tier=${opt.tier}` +
  (opt.dist ? ` dist=${opt.dist} proxy=${opt.mockProxy ? "mock" : opt.proxyBase}` : ""));

for (const [id, tier, fn] of httpChecks) await runCheck(id, tier, fn);

const pwPath = process.env.PLAYWRIGHT_CORE;
if (!opt.browser) {
  console.log("SKIP browser checks (--no-browser)");
} else if (!pwPath) {
  console.log("SKIP browser checks (PLAYWRIGHT_CORE unset; see README.md)");
  for (const [id, tier] of browserChecks)
    if (!(opt.tier === "smoke" && tier === "full") &&
        (!opt.only || id.includes(opt.only)))
      results.push({ id, status: "SKIP", detail: "PLAYWRIGHT_CORE unset", ms: 0 });
} else {
  const { chromium } = createRequire(import.meta.url)(pwPath);
  // Profiles live under --out, wiped first so every run is
  // still a fresh profile. Playwright's default profile sits
  // in the system temp dir; on a host whose tmpfs is small or
  // full, the Wasm cache write fails with
  // ERR_CACHE_WRITE_FAILURE and the app never boots.
  launchProfile = async (name, extra = {}) => {
    const dir = path.join(opt.out, name);
    fs.rmSync(dir, { recursive: true, force: true });
    return chromium.launchPersistentContext(dir, {
      executablePath: process.env.CHROMIUM_EXE || undefined,
      args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
      ...extra });
  };
  context = await launchProfile("profile", {
    viewport: VIEW, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    userAgent: "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 " +
      "(KHTML, like Gecko) Chrome/160.0.0.0 Mobile Safari/537.36" });
  const wirePage = (p) => {
    p.on("console", (m) => {
      if (m.type() === "error") ctx.consoleBad.push(m.text());
    });
    p.on("pageerror", (e) => ctx.consoleBad.push(String(e)));
    p.on("response", async (res) => {
      const u = res.url();
      if (!u.includes("/api/")) return;
      ctx.apiLog.push(`${res.status()} ${res.request().method()} ` +
        u.replace(ctx.base, "").slice(0, 80));
      try {
        const t = await res.text();
        for (const m of t.matchAll(/SongItem","id":"([A-Za-z0-9_-]{11})"/g))
          if (!ctx.capturedIds.includes(m[1])) ctx.capturedIds.push(m[1]);
      } catch {}
    });
    return p;
  };
  page = wirePage(context.pages()[0] || await context.newPage());
  // A renderer crash (memory pressure on a shared build host)
  // must fail one check, not cascade through the rest of the
  // tier. Before each browser check, probe the page and
  // replace it if it is gone; profile state (OPFS, caches)
  // lives in the context and survives a page swap.
  ctx.recoverPage = async () => {
    try { await page.evaluate(() => 1); return; } catch {}
    console.log("WARN page crashed; opening a fresh page in the same context");
    try { page = wirePage(await context.newPage()); }
    catch {
      // Context itself is gone; relaunch on the same profile
      // directory without wiping it (OPFS/caches must survive).
      context = await chromium.launchPersistentContext(
        path.join(opt.out, "profile"), {
          executablePath: process.env.CHROMIUM_EXE || undefined,
          args: ["--no-sandbox", "--autoplay-policy=no-user-gesture-required"],
          viewport: VIEW, isMobile: true, hasTouch: true });
      page = wirePage(context.pages()[0] || await context.newPage());
    }
  };
  for (const [id, tier, fn] of browserChecks) await runCheck(id, tier, fn, true);
  await context.close();
}
distServer?.close();

const failed = results.filter((r) => r.status === "FAIL");
const passed = results.filter((r) => r.status === "PASS");
const skipped = results.filter((r) => r.status === "SKIP");
fs.writeFileSync(path.join(opt.out, "report.json"), JSON.stringify(
  { base: ctx.base, tier: opt.tier, version: ctx.version,
    when: new Date().toISOString(), results }, null, 2));
console.log(`\n${passed.length} passed, ${failed.length} failed, ` +
  `${skipped.length} skipped; report ${path.join(opt.out, "report.json")}`);
process.exit(failed.length ? 1 : 0);
