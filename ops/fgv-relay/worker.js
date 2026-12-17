/* global URL, Headers, Response, fetch -- Cloudflare Workers runtime */
// FGV relay on Cloudflare Workers: a second egress for FGV calls when the server's own IP is refused.
// Forwards only the public, read-only endpoints the bot uses, and only with the shared key.
// See ./README.md.

const FGV_ORIGIN = "https://www.fgv.es";
const ALLOWED_PATH =
  /^\/fgv\/app\/(ca|es|en)\/api\/v1\/V\/(estaciones|horarios-prevision-3\/\d{1,4})$/;
const FORWARDED_REQUEST_HEADERS = ["accept", "cookie", "user-agent"];

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (request.method !== "GET") return reply(405, "method not allowed", request);
    if (!env.RELAY_KEY || request.headers.get("x-relay-key") !== env.RELAY_KEY) {
      return reply(401, "unauthorized", request);
    }
    if (!ALLOWED_PATH.test(url.pathname)) return reply(404, "not relayed", request);

    const headers = new Headers();
    for (const name of FORWARDED_REQUEST_HEADERS) {
      const value = request.headers.get(name);
      if (value) headers.set(name, value);
    }

    const started = Date.now();
    let upstream;
    try {
      upstream = await fetch(FGV_ORIGIN + url.pathname, { headers, redirect: "manual" });
    } catch (error) {
      return reply(502, `fgv unreachable: ${error.message}`, request, started);
    }

    const out = new Headers();
    const type = upstream.headers.get("content-type");
    if (type) out.set("content-type", type);
    for (const cookie of upstream.headers.getSetCookie()) out.append("set-cookie", cookie);
    addDiagnostics(out, request, started);
    return new Response(upstream.body, { status: upstream.status, headers: out });
  },
};

function reply(status, message, request, started = Date.now()) {
  const headers = new Headers({ "content-type": "text/plain" });
  addDiagnostics(headers, request, started);
  return new Response(message, { status, headers });
}

// Which Cloudflare data centre ran the request and how long FGV took, for the measurements.
function addDiagnostics(headers, request, started) {
  headers.set("x-relay-colo", request.cf?.colo ?? "unknown");
  headers.set("x-relay-upstream-ms", String(Date.now() - started));
}
