// The pages.dev hostname is not a second home. _redirects
// cannot do domain-level redirects on Pages, so this
// middleware 301s the project hostname to the canonical
// domain, preserving path and query. Preview deployment
// hostnames (<hash>.metrolist-web.pages.dev) are untouched.
export async function onRequest(context) {
  const url = new URL(context.request.url);
  if (url.hostname === "metrolist-web.pages.dev") {
    url.protocol = "https:";
    url.hostname = "metrolist-web.yuri.foundation";
    url.port = "";
    return Response.redirect(url.toString(), 301);
  }
  return context.next();
}
