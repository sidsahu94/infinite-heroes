/**
 * INFINITE HEROES — Cloudflare Workers Edge Gateway (Zero-Cost Tier)
 * ------------------------------------------------------------------
 * Free tier budget: 100,000 requests/day, 10 ms CPU time, 128 MB RAM.
 * Role in architecture:
 *   - Serves CDN/R2 assets with immutable cache headers & HTTP Range support
 *   - Responds to edge health checks (0 origin load)
 *   - Proxies stateless REST API calls to ORIGIN_API_URL when configured
 *   - NEVER runs real-time 20 Hz game loops (those stay on Oracle VM / Node WS)
 */

export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    if (url.pathname === '/edge-health') {
      return Response.json({
        ok: true,
        edge: 'cloudflare-worker',
        originConfigured: !!env.ORIGIN_API_URL,
      });
    }

    // Serve versioned/downloadable assets from Cloudflare R2 (₹0 egress fee)
    if (url.pathname.startsWith('/cdn/') && env.ASSETS_BUCKET) {
      const key = url.pathname.slice('/cdn/'.length);
      const rangeHeader = request.headers.get('Range');
      const obj = await env.ASSETS_BUCKET.get(key, rangeHeader ? { range: request.headers } : undefined);
      if (!obj) return new Response('Asset not found', { status: 404 });

      const headers = new Headers();
      obj.writeHttpMetadata(headers);
      headers.set('ETag', obj.httpEtag);
      headers.set('Accept-Ranges', 'bytes');
      headers.set('Cache-Control', 'public, max-age=31536000, immutable');
      headers.set('Access-Control-Allow-Origin', '*');

      if (obj.range && 'offset' in obj.range) {
        const start = obj.range.offset || 0;
        const end = start + (obj.range.length || obj.size) - 1;
        headers.set('Content-Range', `bytes ${start}-${end}/${obj.size}`);
        return new Response(obj.body, { status: 206, headers });
      }
      return new Response(obj.body, { status: 200, headers });
    }

    // Proxy API requests to authoritative backend (never handle WebSockets inside 10ms Worker)
    if (url.pathname.startsWith('/api/') && env.ORIGIN_API_URL) {
      const target = new URL(url.pathname + url.search, env.ORIGIN_API_URL);
      return fetch(new Request(target, request));
    }

    return new Response('Infinite Heroes Edge Gateway. Configure Cloudflare Pages for static SPA and Oracle/Node origin for /ws.', {
      status: 200,
      headers: { 'content-type': 'text/plain; charset=utf-8' },
    });
  },
};
