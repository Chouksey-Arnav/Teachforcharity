// Loaded into the test server only (NODE_OPTIONS=--require): hands what the app sends to Apple's push service to
// tutor-request.mjs instead, still encrypted, so the test can deliver it to the real service worker.
const http = require("node:http");
const https = require("node:https");
const real = https.request;
https.request = (options, ...rest) =>
  options?.hostname === "web.push.apple.com"
    ? http.request({ method: options.method, path: options.path, headers: options.headers, hostname: "127.0.0.1", port: 9099 }, ...rest)
    : real(options, ...rest);
