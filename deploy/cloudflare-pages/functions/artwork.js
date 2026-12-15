// Same-origin artwork proxy for hosts whose CORS headers
// do not cover Coil's fetches: i.ytimg.com and github.com
// send none, and googleusercontent/ggpht send
// Access-Control-Allow-Origin without allow-headers, so
// Coil's cache-control probe preflights and fails there
// (patch 0111). Coil fetches artwork
// bytes, so an opaque no-cors response is useless; this
// returns the image same-origin. Allowlisted hosts only:
// this is not an open proxy.
//
// Every hop is revalidated: redirects are followed by hand
// so an allowlisted host cannot bounce the fetch to an
// arbitrary origin, nonstandard ports and embedded
// credentials are rejected, and only raster image types
// are served. SVG is excluded on purpose: it is a document
// format that can carry script, and this response is
// same-origin with the app. The sandbox CSP and nosniff
// headers keep even a mislabelled body from executing as
// a page on this origin when navigated to directly.
const ALLOWED = ["i.ytimg.com", "github.com", "avatars.githubusercontent.com", "music.youtube.com"];
const RASTER_TYPES = new Set([
  "image/png", "image/jpeg", "image/webp", "image/gif",
  "image/avif", "image/bmp", "image/x-icon",
  "image/vnd.microsoft.icon",
]);
const MAX_REDIRECTS = 3;
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_URL_CHARS = 2048;

function allowed(hostname) {
  return ALLOWED.includes(hostname) ||
    hostname.endsWith(".googleusercontent.com") ||
    hostname.endsWith(".ggpht.com");
}

function validTarget(url) {
  return url.protocol === "https:" &&
    !url.username && !url.password &&
    (url.port === "" || url.port === "443") &&
    allowed(url.hostname);
}

function fail(message, status) {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      "Content-Security-Policy": "default-src 'none'; sandbox",
      "Cross-Origin-Resource-Policy": "same-origin",
      "Cache-Control": "no-store",
    },
  });
}

// Stream the body through a byte counter so an upstream
// that lies about (or omits) Content-Length still cannot
// make the edge relay an unbounded response.
function cappedBody(body) {
  let seen = 0;
  return body.pipeThrough(new TransformStream({
    transform(chunk, controller) {
      seen += chunk.byteLength;
      if (seen > MAX_BYTES) {
        controller.error(new Error("artwork too large"));
        return;
      }
      controller.enqueue(chunk);
    },
  }));
}

export async function onRequest(context) {
  const method = context.request.method;
  if (method !== "GET" && method !== "HEAD")
    return fail("method not allowed", 405);
  const u = new URL(context.request.url).searchParams.get("u");
  if (!u) return fail("missing u", 400);
  if (u.length > MAX_URL_CHARS) return fail("u too long", 400);
  let target;
  try { target = new URL(u); } catch { return fail("bad u", 400); }
  if (!validTarget(target)) return fail("host not allowed", 403);

  let response;
  for (let hop = 0; ; hop++) {
    response = await fetch(target, {
      redirect: "manual",
      referrerPolicy: "no-referrer",
      headers: { accept: "image/png,image/jpeg,image/webp,image/gif,image/avif,image/*;q=0.8" },
    });
    if (response.status < 300 || response.status >= 400) break;
    const location = response.headers.get("location");
    if (!location || hop >= MAX_REDIRECTS) return fail("bad redirect", 502);
    try { target = new URL(location, target); } catch { return fail("bad redirect", 502); }
    if (!validTarget(target)) return fail("host not allowed", 403);
  }

  const type = (response.headers.get("content-type") || "")
    .split(";")[0].trim().toLowerCase();
  if (!RASTER_TYPES.has(type)) return fail("not a raster image", 502);
  const declared = Number(response.headers.get("content-length"));
  if (Number.isFinite(declared) && declared > MAX_BYTES)
    return fail("artwork too large", 502);

  const headers = new Headers({
    "Content-Type": type,
    "Cache-Control": "public, max-age=86400",
    "Cross-Origin-Resource-Policy": "same-origin",
    "X-Content-Type-Options": "nosniff",
    "Content-Security-Policy": "default-src 'none'; sandbox",
    "Content-Disposition": "inline",
    "Referrer-Policy": "no-referrer",
  });
  if (method === "HEAD" || !response.body) {
    if (response.body) await response.body.cancel();
    return new Response(null, { status: response.status, headers });
  }
  return new Response(cappedBody(response.body), { status: response.status, headers });
}
