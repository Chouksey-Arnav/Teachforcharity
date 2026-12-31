// Loaded into the test server only (NODE_OPTIONS=--require): answers the server's own /auth/v1/verify calls with a
// rate-limit page like Cloudflare's, as happened in production on 31 December 2026. The browser isn't affected.
// Every sign-in test must still pass with this on (src/lib/auth/hand-off.ts).
const real = globalThis.fetch;
globalThis.fetch = (input, init) =>
  String(input?.url ?? input).includes("/auth/v1/verify")
    ? Promise.resolve(new Response("<!doctype html><title>Error 1015: You are being rate limited</title>", { status: 429, headers: { "content-type": "text/html" } }))
    : real(input, init);
