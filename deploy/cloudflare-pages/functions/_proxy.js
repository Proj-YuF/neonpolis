// Shared reverse-proxy helper: forwards same-origin /api/* and /media/*
// to the proxy origin (proxy hostname) set as API_ORIGIN.
export async function proxyToOrigin(context) {
  const origin = context.env.API_ORIGIN;
  if (!origin) return new Response('API_ORIGIN not configured', { status: 503 });
  const url = new URL(context.request.url);
  const target = new URL(url.pathname + url.search, origin);
  const headers = new Headers(context.request.headers);
  headers.delete('host');
  headers.delete('referer');
  // Forward the real client address for the proxy's
  // per-address rate limit. The fetch to the proxy origin
  // is a second Cloudflare hop, so the origin otherwise
  // sees only Cloudflare egress addresses and every caller
  // shares a handful of buckets. Always overwrite: a
  // caller-supplied value must not survive. When
  // EDGE_SECRET is set here and as PROXY_EDGE_SECRET on
  // the proxy, the proxy trusts this header only with the
  // matching secret, so direct-to-origin callers cannot
  // spoof it.
  const clientIp = context.request.headers.get('cf-connecting-ip');
  if (clientIp) headers.set('x-metrolist-client-ip', clientIp);
  else headers.delete('x-metrolist-client-ip');
  if (context.env.EDGE_SECRET) {
    headers.set('x-metrolist-edge-secret', context.env.EDGE_SECRET);
  } else {
    headers.delete('x-metrolist-edge-secret');
  }
  const init = { method: context.request.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(context.request.method)) init.body = context.request.body;
  const response = await fetch(target, init);
  // WebSocket upgrade (the Listen Together relay): the 101
  // response carries the socket pair and must pass through
  // untouched; rebuilding it as a plain Response would
  // drop the socket.
  if (response.status === 101) return response;
  const out = new Headers(response.headers);
  out.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(response.body, { status: response.status, headers: out });
}
