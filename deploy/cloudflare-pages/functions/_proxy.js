// Shared reverse-proxy helper: forwards same-origin /api/* and /media/*
// to the proxy origin (proxy hostname) set as API_ORIGIN.
//
// The edge is part of the access story, so it forwards as
// little as possible: only the methods the proxy serves,
// only paths under the two proxied prefixes (encoded dot
// segments and backslashes are rejected rather than
// normalised into a different route), no caller-supplied
// forwarding or credential headers the proxy does not
// need, and no request body past the proxy's own cap.
// Responses are marked no-store with a sandbox CSP: API
// JSON and signed media bytes are not documents and must
// neither be cached by shared caches nor execute as one.
const MAX_BODY_BYTES = 1024 * 1024;
const STRIP_REQUEST_HEADERS = [
  'host', 'referer', 'cookie', 'authorization',
  'forwarded', 'x-forwarded-for', 'x-forwarded-host',
  'x-forwarded-proto', 'x-real-ip', 'cf-connecting-ip',
  'cf-ipcountry', 'cf-ray', 'cf-visitor',
];

function fail(message, status) {
  return new Response(message, {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Content-Security-Policy': "default-src 'none'; sandbox",
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Cache-Control': 'no-store',
    },
  });
}

export async function proxyToOrigin(context) {
  const origin = context.env.API_ORIGIN;
  if (!origin) return fail('API_ORIGIN not configured', 503);
  let originUrl;
  try { originUrl = new URL(origin); } catch { return fail('API_ORIGIN invalid', 503); }
  if (originUrl.protocol !== 'https:' &&
      !(originUrl.protocol === 'http:' &&
        (originUrl.hostname === 'localhost' || originUrl.hostname === '127.0.0.1')))
    return fail('API_ORIGIN must be https', 503);

  const method = context.request.method;
  if (!['GET', 'HEAD', 'POST'].includes(method))
    return fail('method not allowed', 405);

  const url = new URL(context.request.url);
  const rawPath = url.pathname;
  if (!rawPath.startsWith('/api/') && !rawPath.startsWith('/media/'))
    return fail('not found', 404);
  if (rawPath.includes('\\') || /%2e|%5c/i.test(rawPath))
    return fail('bad path', 400);
  const target = new URL(rawPath + url.search, originUrl);
  if (target.origin !== originUrl.origin ||
      (!target.pathname.startsWith('/api/') && !target.pathname.startsWith('/media/')))
    return fail('bad path', 400);

  const declared = Number(context.request.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES)
    return fail('request body too large', 413);

  const headers = new Headers(context.request.headers);
  for (const name of STRIP_REQUEST_HEADERS) headers.delete(name);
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
  const init = { method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(method)) init.body = context.request.body;
  const response = await fetch(target, init);
  // WebSocket upgrade (the Listen Together relay): the 101
  // response carries the socket pair and must pass through
  // untouched; rebuilding it as a plain Response would
  // drop the socket.
  if (response.status === 101) return response;
  const out = new Headers(response.headers);
  out.delete('set-cookie');
  out.set('Cross-Origin-Resource-Policy', 'same-origin');
  out.set('X-Content-Type-Options', 'nosniff');
  out.set('Content-Security-Policy', "default-src 'none'; sandbox");
  out.set('Referrer-Policy', 'no-referrer');
  out.set('Cache-Control', 'no-store');
  return new Response(response.body, { status: response.status, headers: out });
}
