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

const CANONICAL = "https://metrolist-web.yuri.foundation";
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
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
        for (const k of ["content-type", "content-range", "accept-ranges"])
          if (upstream.headers.get(k)) out[k] = upstream.headers.get(k);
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

async function fetchRetry(url, opts = {}, attempts = 4) {
  // Retry transport errors only; HTTP statuses are answers.
  let last;
  for (let i = 1; i <= attempts; i++) {
    try { return await fetch(url, opts); }
    catch (e) { last = e; if (i < attempts) await sleep(800 * i); }
  }
  throw last;
}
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
    assert(/^[0-9a-f]{16}$/.test(ctx.version),
      `version.txt ${JSON.stringify(ctx.version)} is not a build hash`);
    assert((res.headers.get("cache-control") || "").includes("no-store"),
      "version.txt is not no-store (update check would go stale)");
    const head = await getText(`/shell-head.js?__v=${ctx.version}`);
    assert(head.text.includes(`window.__BUILD_HASH__="${ctx.version}"`),
      "shell-head.js does not carry the version.txt hash");
    const sw = await getText("/sw.js");
    ctx.swText = sw.text;
    assert(sw.text.includes(`const BUILD_HASH = "${ctx.version}"`),
      "sw.js does not carry the version.txt hash");
    const m = sw.text.match(/const BUNDLE_URLS = \[([\s\S]*?)\];/);
    ctx.precache = m ? [...m[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]) : [];
    return `build ${ctx.version}`;
  }],
  ["headers.csp-and-isolation", "smoke", async () => {
    const { res, text } = await getText("/");
    assert(res.status === 200, `home status ${res.status}`);
    const csp = res.headers.get("content-security-policy") || "";
    const directive = (name) => (csp.split(";").map((d) => d.trim())
      .find((d) => d.startsWith(name + " ")) || "");
    assert(directive("script-src") === "script-src 'self' 'wasm-unsafe-eval'",
      `script-src ${JSON.stringify(directive("script-src"))}`);
    assert(directive("style-src").startsWith("style-src 'self' 'sha256-") &&
      !directive("style-src").includes("unsafe-inline"),
      `style-src ${JSON.stringify(directive("style-src"))}`);
    for (const d of ["default-src 'none'", "object-src 'none'",
        "frame-ancestors 'none'", "base-uri 'none'"])
      assert(csp.includes(d), `CSP missing ${d}`);
    assert(res.headers.get("cross-origin-opener-policy") === "same-origin", "COOP");
    assert(res.headers.get("cross-origin-embedder-policy") === "require-corp", "COEP");
    assert(res.headers.get("x-content-type-options") === "nosniff", "nosniff");
    assert(res.headers.get("referrer-policy") === "no-referrer", "referrer-policy");
    const perms = res.headers.get("permissions-policy") || "";
    for (const f of ["camera=()", "microphone=()", "geolocation=()", "payment=()"])
      assert(perms.includes(f), `Permissions-Policy missing ${f}`);
    if (ctx.live)
      assert((res.headers.get("strict-transport-security") || "").includes("max-age="),
        "HSTS missing");
    assert(!/<script(?![^>]*\bsrc=)/.test(text.replace(
      /<script>\(function\(\)\{function c\(\)\{[\s\S]*?__CF\$cv\$params[\s\S]*?<\/script>/, "")),
      "shell carries an inline script");
    assert(text.includes(`src="metrolist.js?__v=${ctx.version}"`),
      "shell does not load the build-versioned bundle");
    return "CSP exact, isolation, no inline script";
  }],
  ["manifest.installable", "smoke", async () => {
    const { res, text } = await getText("/manifest.webmanifest");
    assert(res.status === 200, `manifest status ${res.status}`);
    const man = JSON.parse(text);
    for (const k of ["id", "start_url", "scope"])
      assert(man[k] === "/", `manifest ${k}=${JSON.stringify(man[k])}, want "/"`);
    assert(man.name || man.short_name, "manifest has no name");
    assert(["standalone", "fullscreen", "minimal-ui"].includes(man.display),
      `manifest display ${JSON.stringify(man.display)}`);
    const shortcuts = (man.shortcuts || []).map((s) => s.url);
    for (const u of ["/#home", "/#search", "/#library"])
      assert(shortcuts.includes(u), `manifest shortcut ${u} missing`);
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
    const missing = await fetchRetry(ctx.base + "/behavior-missing-asset.wasm",
      { method: "HEAD" });
    assert(missing.status === 404,
      `missing .wasm returned ${missing.status}, want 404`);
    assert(ctx.precache.length > 0, "sw.js precache list is empty");
    const wasm = ctx.precache.filter((u) => u.endsWith(".wasm"));
    assert(wasm.length > 0, "precache list has no .wasm");
    assert(ctx.precache.some((u) => u.startsWith("/metrolist.js?__v=")),
      "precache list has no versioned bundle");
    for (const u of wasm) {
      const r = await fetchRetry(ctx.base + u, { method: "HEAD" });
      assert(r.status === 200, `${u} status ${r.status}`);
      assert(r.headers.get("content-type") === "application/wasm",
        `${u} type ${JSON.stringify(r.headers.get("content-type"))}`);
    }
    return `${wasm.length} wasm precached, missing asset 404s`;
  }],
  ["strings.single-build-consistency", "smoke", async () => {
    const dir = "/composeResources/com.metrolist.shared.generated.resources";
    const parse = (text) => {
      const map = new Map();
      for (const line of text.split("\n")) {
        const m = line.match(/^string\|([^|]+)\|(.*)$/);
        if (m) map.set(m[1], Buffer.from(m[2], "base64").toString("utf8"));
      }
      return map;
    };
    const baseStrings = parse((await getText(`${dir}/values/strings.commonMain.cvr`)).text);
    const enStrings = parse((await getText(`${dir}/values-en/strings.commonMain.cvr`)).text);
    const sentinels = { tracks: "Tracks", artists: "Artists", albums: "Albums",
      playlists: "Playlists", filter_downloaded: "Downloaded",
      podcasts: "Podcasts", liked: "Liked", new_playlist: "New playlist",
      library: "Library", form_factor: "Form factor" };
    for (const [k, want] of Object.entries(sentinels)) {
      const got = enStrings.get(k) ?? baseStrings.get(k);
      assert(got === want, `sentinel ${k}=${JSON.stringify(got)}, want ${want} (mixed build?)`);
    }
    // The app Wasm must know every sentinel key, or strings slice
    // at wrong offsets and garble (the mixed-build failure).
    const wasmUrls = ctx.precache.filter((u) => u.endsWith(".wasm") && !u.includes("/sqlite"));
    let appWasm = null;
    for (const u of wasmUrls) {
      const buf = Buffer.from(await (await fetchRetry(ctx.base + u)).arrayBuffer());
      if (!appWasm || buf.length > appWasm.length) appWasm = buf;
    }
    assert(appWasm && WebAssembly.validate(appWasm), "app wasm does not validate");
    for (const k of Object.keys(sentinels))
      assert(appWasm.includes(Buffer.from(k)), `app wasm does not know string key ${k}`);
    return `${baseStrings.size} base keys, sentinels exact, wasm knows them`;
  }],
  ["api.session-and-artwork-allowlist", "smoke", async () => {
    const hello = await fetchRetry(ctx.base + "/api/music/sessionHello", {
      method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    const helloText = await hello.text();
    let helloJson = null;
    try { helloJson = JSON.parse(helloText); } catch {}
    assert(hello.status === 200 && helloJson?.session,
      `sessionHello status ${hello.status}, body starts ` +
      JSON.stringify(helloText.slice(0, 80)) +
      " (a 530/HTML body means the proxy origin is unreachable)");
    const bad = await fetchRetry(ctx.base +
      "/artwork?u=" + encodeURIComponent("https://example.com/x.png"));
    assert(bad.status === 403, `artwork open-proxy check status ${bad.status}`);
    assert(bad.headers.get("x-content-type-options") === "nosniff",
      "artwork refusal is sniffable");
    await bad.text();
    const good = await fetchRetry(ctx.base + "/artwork?u=" +
      encodeURIComponent("https://i.ytimg.com/vi/twOUyTZDYvs/hqdefault.jpg"));
    assert(good.status === 200 &&
      (good.headers.get("content-type") || "").startsWith("image/"),
      `artwork ytimg status ${good.status} type ${good.headers.get("content-type")}`);
    await good.arrayBuffer();
    return opt.mockProxy ? "mock session + artwork allowlist"
      : "proxy session + artwork allowlist";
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
    // Install precaches the bundle and Wasm in the background;
    // poll instead of assuming it finished during boot settle.
    let state = null;
    for (let i = 0; i < 30; i++) {
      state = await page.evaluate(async (version) => {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const names = await caches.keys();
      let precached = false;
      for (const name of names) {
        const cache = await caches.open(name);
        if (await cache.match(`/metrolist.js?__v=${version}`)) precached = true;
      }
      return { scope: reg?.scope || null, active: !!reg?.active,
        names, precached };
      }, ctx.version);
      if (state.active && state.precached) break;
      await sleep(2000);
    }
    assert(state.active, "no active service worker");
    assert(state.precached,
      `bundle for build ${ctx.version} not in Cache Storage (${state.names.join(",")})`);
    return `active SW, caches ${state.names.join(",")}`;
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
  ["downloads.opfs-and-offline", "full", async () => {
    if (opt.mockProxy) skip("mock proxy cannot resolve a real stream");
    if (!ctx.playing) skip("prerequisite playback.stream-plays did not pass");
    // Back to the player, open its menu, tap Download.
    await tap(185 / VIEW.width, 876 / VIEW.height);
    await sleep(2500);
    await tap(373 / VIEW.width, 876 / VIEW.height); // player menu
    await sleep(2500);
    await shot("downloads-menu");
    await tap(0.5, Number(process.env.DOWNLOAD_Y || 865) / VIEW.height);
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
      await tap(0.5, 740 / VIEW.height); // downloaded song row
      const offline = await waitPlaying(60000);
      assert(offline && offline.src.startsWith("/downloads/"),
        `offline playback ${JSON.stringify(await audioState())}`);
      await shot("downloads-offline");
    } finally {
      await context.setOffline(false);
    }
    return `${downloaded.name} ${downloaded.size}B, ranges ok, offline plays`;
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
