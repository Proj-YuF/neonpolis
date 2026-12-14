// Same-origin artwork proxy for hosts without CORS headers
// (i.ytimg.com, github.com avatars). Coil fetches artwork
// bytes, so an opaque no-cors response is useless; this
// returns the image same-origin. Allowlisted hosts only:
// this is not an open proxy.
const ALLOWED = ["i.ytimg.com", "github.com", "avatars.githubusercontent.com", "music.youtube.com"];

function allowed(hostname) {
  return ALLOWED.includes(hostname) ||
    hostname.endsWith(".googleusercontent.com") ||
    hostname.endsWith(".ggpht.com");
}

export async function onRequest(context) {
  const u = new URL(context.request.url).searchParams.get("u");
  if (!u) return new Response("missing u", { status: 400 });
  let target;
  try { target = new URL(u); } catch { return new Response("bad u", { status: 400 }); }
  if (target.protocol !== "https:" || !allowed(target.hostname))
    return new Response("host not allowed", { status: 403 });
  const response = await fetch(target, { redirect: "follow", referrerPolicy: "no-referrer" });
  const headers = new Headers();
  const type = response.headers.get("content-type") || "";
  if (!type.startsWith("image/"))
    return new Response("not an image", { status: 502 });
  headers.set("Content-Type", type);
  headers.set("Cache-Control", "public, max-age=86400");
  headers.set("Cross-Origin-Resource-Policy", "same-origin");
  return new Response(response.body, { status: response.status, headers });
}
