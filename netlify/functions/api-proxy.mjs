export default async (request) => {
  const backend = String(process.env.RENDER_API_URL || '').replace(/\/+$/, '');
  if (!backend || !/^https:\/\//i.test(backend)) {
    return Response.json({ error: 'Backend URL is not configured. Set RENDER_API_URL in Netlify environment variables.' }, { status: 503 });
  }

  const incoming = new URL(request.url);
  const marker = '/.netlify/functions/api-proxy';
  const suffix = incoming.pathname.startsWith(marker) ? incoming.pathname.slice(marker.length) : '';
  const target = backend + '/api' + suffix + incoming.search;

  try {
    const headers = new Headers(request.headers);
    headers.delete('host');
    headers.delete('connection');
    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body: ['GET', 'HEAD'].includes(request.method) ? undefined : request.body,
      redirect: 'manual'
    });
    const responseHeaders = new Headers(upstream.headers);
    responseHeaders.delete('content-encoding');
    responseHeaders.delete('content-length');
    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders
    });
  } catch {
    return Response.json({ error: 'Could not connect to the Deena Studio backend. Please retry.' }, { status: 502 });
  }
};
