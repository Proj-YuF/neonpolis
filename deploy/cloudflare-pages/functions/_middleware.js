// The pages.dev hostname is not a second home. _redirects
// cannot do domain-level redirects on Pages, so this
// middleware 301s the project hostname to the canonical
// domain, preserving path and query. Preview deployment
// hostnames (<hash>.neonpolis.pages.dev) are untouched.
// The pre-rebrand hostnames redirect here too, so old
// links and installed PWAs land on the canonical domain.
export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === "neonpolis.pages.dev" ||
      url.hostname === "metrolist-web.pages.dev" ||
      url.hostname === "metrolist-web.yuri.foundation") {
    url.protocol = "https:";
    url.hostname = "neonpolis.yuri.foundation";
    url.port = "";
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
}
