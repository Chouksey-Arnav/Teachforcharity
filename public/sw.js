// Teach for a Cause service worker: shows push notifications. It deliberately
// has no fetch handler and caches nothing, so the site is always fresh.
self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = {};
  }
  const title = typeof data.title === "string" && data.title ? data.title : "Teach for a Cause";
  const url = typeof data.url === "string" && data.url.startsWith("/") && !data.url.startsWith("//") ? data.url : "/dashboard";
  const tag = typeof data.tag === "string" && data.tag ? data.tag : undefined;
  event.waitUntil(
    (async () => {
      let shown = true;
      try {
        // Safari ignores `renotify`: a notification replacing one with the same tag would land with no
        // banner and no sound. Closing the old one first makes every browser announce the new one.
        if (tag) for (const old of await self.registration.getNotifications({ tag })) old.close();
        await self.registration.showNotification(title, {
          body: typeof data.body === "string" ? data.body : "",
          icon: "/icon-192.png",
          badge: "/badge-96.png",
          tag,
          renotify: Boolean(tag),
          data: { url },
        });
      } catch {
        shown = false;
      }
      // With the site open, some computers keep the banner to themselves: show it on the page as well.
      if (typeof data.ack !== "string")
        for (const w of await self.clients.matchAll({ type: "window" }))
          if (w.visibilityState === "visible") w.postMessage({ type: "push", title, body: typeof data.body === "string" ? data.body : "", url });
      // A test: tell the open page what really happened on this device.
      if (typeof data.ack === "string")
        for (const w of await self.clients.matchAll({ type: "window", includeUncontrolled: true })) w.postMessage({ type: "push-shown", id: data.ack, shown });
    })(),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const target = new URL(event.notification.data?.url || "/dashboard", self.location.origin);
  if (target.origin !== self.location.origin) return;
  event.waitUntil(
    (async () => {
      const windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
      for (const w of windows) {
        if (new URL(w.url).origin === target.origin && "focus" in w) {
          await w.focus();
          if ("navigate" in w) return w.navigate(target.href);
          return;
        }
      }
      return self.clients.openWindow(target.href);
    })(),
  );
});
