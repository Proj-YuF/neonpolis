const swSelf = self as unknown as ServiceWorkerGlobalScope;

const BUILD_HASH: string = "__NEONPOLIS_BUILD_HASH__";
const PRECACHE = `metrolist-precache-${BUILD_HASH}`;
const RUNTIME = `metrolist-runtime-${BUILD_HASH}`;
const ARTWORK = "metrolist-artwork-v1";
const FONTS = "metrolist-fonts-v1";
const PRECACHE_URLS = [
  "/",
  "/index.html",
  "/manifest.webmanifest",
  "/icons/icon-192.png",
  "/icons/icon-512.png",
  "/icons/apple-touch-icon.png",
  "/fonts/GoogleSansFlex-Regular.ttf",
  "/fonts/GoogleSansFlex-Medium.ttf",
  "/fonts/GoogleSansFlex-SemiBold.ttf",
  "/fonts/GoogleSansFlex-Bold.ttf",
];
const ARTWORK_LIMIT = 300;
const ASSET_URLS = ["__NEONPOLIS_PRECACHE_URLS__"];

const CONTENT_TYPES = {
  wav: "audio/wav",
  opus: "audio/ogg; codecs=opus",
  ogg: "audio/ogg",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "audio/mp4",
  webm: "audio/webm",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
};

swSelf.addEventListener("install", (event) => {
  event.waitUntil(
    (async () => {
      const cache = await caches.open(PRECACHE);
      try {
        await precacheAll(cache);
      } catch (e) {
        await caches.delete(PRECACHE);
        throw e;
      }
    })(),
  );
});

async function precacheAll(cache) {
  const urls = [...new Set([...PRECACHE_URLS, ...ASSET_URLS])];
  const jobs = urls.map((u) => precacheAsset(cache, u));
  // Settle every job before failing, so the caller's
  // cache delete cannot race a put still in flight.
  const results = await Promise.allSettled(jobs);
  const failed = results.find((r) => r.status === "rejected");
  if (failed) throw failed.reason;
}

async function precacheAsset(cache, u) {
  const url = new URL(u, swSelf.location.origin);
  const reusable = url.searchParams.has("__v") || url.pathname.endsWith(".wasm");
  if (reusable) {
    try {
      const cached = await fetch(url, {
        cache: "only-if-cached",
        mode: "same-origin",
        referrerPolicy: "no-referrer",
      });
      if (cached.ok && typeMatches(url, cached) && cached.headers.get("content-length") !== "0") {
        await cache.put(u, cached);
        return;
      }
    } catch (e) {
      /* not in the HTTP cache; fetch below */
    }
  }
  // with playback or API traffic on the current build.
  const versioned = new URL(url);
  if (BUILD_HASH !== "dev") {
    versioned.searchParams.set("__v", BUILD_HASH);
  }
  const response = await fetch(versioned, {
    cache: "no-store",
    priority: "low",
    referrerPolicy: "no-referrer",
  });
  if (!response.ok) {
    throw new Error(`precache ${u}: ${response.status}`);
  }
  const critical =
    u === "/" ||
    /\.(wasm|js|mjs|css|cvr|html|webmanifest|ttf|woff2|png|webp|json)$/.test(url.pathname);
  if (!typeMatches(url, response) || (critical && response.headers.get("content-length") === "0")) {
    throw new Error(`precache ${u}: bad content type`);
  }
  await cache.put(u, response);
}

swSelf.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([PRECACHE, RUNTIME, ARTWORK, FONTS]);
      for (const name of await caches.keys()) {
        if (name.startsWith("metrolist-") && !keep.has(name)) {
          await caches.delete(name);
        }
      }
      await swSelf.clients.claim();
    })(),
  );
});

swSelf.addEventListener("message", (event: ExtendableMessageEvent) => {
  if (event.data && event.data.type === "GET_BUILD") {
    if (event.ports && event.ports[0]) {
      event.ports[0].postMessage({ build: BUILD_HASH });
    }
    return;
  }
  if (event.data && event.data.type === "SKIP_WAITING") {
    event.waitUntil(
      (async () => {
        const keep = new Set([PRECACHE, RUNTIME, ARTWORK, FONTS]);
        for (const name of await caches.keys()) {
          if (name.startsWith("metrolist-") && !keep.has(name)) {
            await caches.delete(name);
          }
        }
        await swSelf.skipWaiting();
      })(),
    );
  }
});

swSelf.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== "GET" && event.request.method !== "HEAD") return;
  if (url.origin === swSelf.location.origin && url.pathname.startsWith("/downloads/")) {
    event.respondWith(serveOpfsFile(event.request, url, "/downloads/", "downloads"));
    return;
  }
  if (url.origin === swSelf.location.origin && url.pathname.startsWith("/playlist-covers/")) {
    event.respondWith(serveOpfsFile(event.request, url, "/playlist-covers/", "playlist_covers"));
    return;
  }
  if (url.origin === swSelf.location.origin) {
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/media/")) return;
    if (url.pathname === "/version.txt") return;
    if (
      event.request.mode === "navigate" ||
      url.pathname === "/" ||
      url.pathname === "/index.html"
    ) {
      event.respondWith(serveShell(event.request));
      return;
    }
    event.respondWith(cacheFirst(event.request));
    return;
  }
  if (isArtworkHost(url.hostname)) {
    event.respondWith(artworkFirst(event.request));
    return;
  }
  if (url.hostname === "fonts.gstatic.com") {
    event.respondWith(fontFirst(event.request));
  }
});

function typeMatches(url, response) {
  const type = response.headers.get("content-type") || "";
  if (url.pathname.endsWith(".wasm")) return type === "application/wasm";
  if (url.pathname.endsWith(".js") || url.pathname.endsWith(".mjs"))
    return type.includes("javascript");
  // Compose string resources are sliced by byte offset from the
  // Wasm; an HTML body cached under a .cvr URL garbles every
  // string it feeds.
  if (url.pathname.endsWith(".cvr")) return type === "application/octet-stream";
  if (url.pathname.endsWith(".ttf"))
    return type.includes("font") || type === "application/octet-stream";
  if (url.pathname.endsWith(".otf"))
    return type.includes("font") || type === "application/octet-stream";
  const generic = type === "application/octet-stream";
  if (url.pathname.endsWith(".xml")) return generic || type.includes("xml");
  if (url.pathname.endsWith(".json")) return generic || type.includes("json");
  if (url.pathname.endsWith(".webmanifest")) return generic || type.includes("json");
  if (url.pathname.endsWith(".png")) return generic || type === "image/png";
  if (url.pathname.endsWith(".webp")) return generic || type === "image/webp";
  if (url.pathname.endsWith(".css")) return generic || type.includes("css");
  return true;
}

async function serveShell(request) {
  const cache = await caches.open(PRECACHE);
  const cached = (await cache.match("/")) || (await cache.match("/index.html"));
  if (cached) return cached;
  return fetch(request, {
    cache: "no-store",
    referrerPolicy: "no-referrer",
  });
}

async function deployedBuildHash() {
  try {
    const response = await fetch("/version.txt", {
      cache: "no-store",
      referrerPolicy: "no-referrer",
    });
    if (!response.ok) return null;
    return (await response.text()).trim() || null;
  } catch (e) {
    return null;
  }
}

async function cacheFirst(request) {
  const url = new URL(request.url);
  const precache = await caches.open(PRECACHE);
  const runtime = await caches.open(RUNTIME);
  let cached = null;
  try {
    cached =
      (await precache.match(request, { ignoreSearch: false })) ||
      (await runtime.match(request, { ignoreSearch: false }));
  } catch (e) {
    cached = null;
  }
  if (cached && typeMatches(url, cached)) return cached;
  if (cached) {
    for (const name of await caches.keys()) {
      await (await caches.open(name)).delete(request);
    }
  }
  const stable =
    url.pathname.startsWith("/composeResources/") ||
    url.pathname.startsWith("/fonts/") ||
    url.pathname.endsWith(".js") ||
    url.pathname.endsWith(".mjs") ||
    url.pathname.endsWith(".json") ||
    url.pathname.endsWith(".webmanifest");
  let superseded = false;
  if (stable && !cached && BUILD_HASH !== "dev") {
    const deployed = await deployedBuildHash();
    if (deployed && deployed !== BUILD_HASH) {
      superseded = true;
      for (const client of await swSelf.clients.matchAll()) {
        client.postMessage({ type: "UPDATE_PENDING", target: deployed });
      }
      if (url.pathname.startsWith("/composeResources/")) {
        return new Response("build superseded", { status: 503 });
      }
    }
  }
  const bypassHttpCache = cached || stable;
  let fetchRequest = request;
  if (stable && BUILD_HASH !== "dev" && !url.searchParams.has("__v")) {
    const versioned = new URL(request.url);
    versioned.searchParams.set("__v", BUILD_HASH);
    fetchRequest = new Request(versioned, request);
  }
  const response = await fetch(fetchRequest, {
    cache: bypassHttpCache ? "no-store" : "default",
    referrerPolicy: "no-referrer",
  });
  if (!superseded && response.ok && request.method === "GET" && typeMatches(url, response)) {
    const cache = await caches.open(RUNTIME);
    cache.put(request, response.clone());
  }
  return response;
}

const ARTWORK_HOSTS = [
  "i.ytimg.com",
  "github.com",
  "avatars.githubusercontent.com",
  "music.youtube.com",
];
function isArtworkHost(hostname) {
  return (
    ARTWORK_HOSTS.includes(hostname) ||
    hostname.endsWith(".googleusercontent.com") ||
    hostname.endsWith(".ggpht.com")
  );
}

async function artworkFirst(request) {
  const proxyUrl = "/artwork?u=" + encodeURIComponent(request.url);
  const cache = await caches.open(ARTWORK);
  let cached = null;
  try {
    cached = await cache.match(proxyUrl);
  } catch (e) {
    cached = null;
  }
  if (cached) return cached;
  const response = await fetch(proxyUrl, { referrerPolicy: "no-referrer" });
  if (response.ok) {
    try {
      await cache.put(proxyUrl, response.clone());
      const keys = await cache.keys();
      if (keys.length > ARTWORK_LIMIT) {
        await Promise.all(keys.slice(0, keys.length - ARTWORK_LIMIT).map((k) => cache.delete(k)));
      }
    } catch (e) {
      /* caching is best-effort */
    }
  }
  return response;
}

async function fontFirst(request) {
  const cache = await caches.open(FONTS);
  let cached = null;
  try {
    cached = await cache.match(request);
  } catch (e) {
    cached = null;
  }
  if (cached) return cached;
  const response = await fetch(request, { referrerPolicy: "no-referrer" });
  if (response.ok && request.method === "GET") {
    try {
      await cache.put(request, response.clone());
    } catch (e) {
      /* caching is best-effort */
    }
  }
  return response;
}

async function serveOpfsFile(request, url, prefix, directory) {
  const id = decodeURIComponent(url.pathname.slice(prefix.length));
  if (!id || id.includes("/") || id.includes("..")) {
    return new Response("bad file id", { status: 400 });
  }
  let file;
  try {
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(directory);
    const handle = await dir.getFileHandle(id);
    file = await handle.getFile();
  } catch (error) {
    if (error && error.name === "NotFoundError") {
      return new Response("no such file", { status: 404 });
    }
    throw error;
  }
  const size = file.size;
  const extension = id.includes(".") ? id.slice(id.lastIndexOf(".") + 1).toLowerCase() : "";
  const baseHeaders = {
    "Content-Type": CONTENT_TYPES[extension] || "application/octet-stream",
    "Accept-Ranges": "bytes",
    "Cache-Control": "private, no-cache",
  };
  const rangeHeader = request.headers.get("Range");
  if (!rangeHeader) {
    return new Response(request.method === "HEAD" ? null : file, {
      status: 200,
      headers: { ...baseHeaders, "Content-Length": String(size) },
    });
  }
  const range = parseRange(rangeHeader, size);
  if (range === "ignore") {
    return new Response(request.method === "HEAD" ? null : file, {
      status: 200,
      headers: { ...baseHeaders, "Content-Length": String(size) },
    });
  }
  if (range === null) {
    return new Response(null, {
      status: 416,
      headers: { ...baseHeaders, "Content-Range": `bytes */${size}`, "Content-Length": "0" },
    });
  }
  const { start, end } = range;
  return new Response(request.method === "HEAD" ? null : file.slice(start, end + 1), {
    status: 206,
    headers: {
      ...baseHeaders,
      "Content-Range": `bytes ${start}-${end}/${size}`,
      "Content-Length": String(end - start + 1),
    },
  });
}

function parseRange(header, size) {
  const match = /^bytes=(\d*)-(\d*)$/.exec(header.trim());
  if (!match) return "ignore";
  const [, first, last] = match;
  if (first === "" && last === "") return "ignore";
  if (size === 0) return null;
  if (first === "") {
    const suffixLength = Number(last);
    if (suffixLength === 0) return null;
    return { start: Math.max(0, size - suffixLength), end: size - 1 };
  }
  const start = Number(first);
  if (start >= size) return null;
  if (last === "") return { start, end: size - 1 };
  const end = Number(last);
  if (end < start) return null;
  return { start, end: Math.min(end, size - 1) };
}
