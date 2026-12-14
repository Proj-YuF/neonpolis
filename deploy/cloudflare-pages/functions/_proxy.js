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
  const init = { method: context.request.method, headers, redirect: 'manual' };
  if (!['GET', 'HEAD'].includes(context.request.method)) init.body = context.request.body;
  const response = await fetch(target, init);
  const out = new Headers(response.headers);
  out.set('Cross-Origin-Resource-Policy', 'same-origin');
  return new Response(response.body, { status: response.status, headers: out });
}
