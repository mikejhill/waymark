/**
 * @file Service worker: keeps the app shell available offline so Waymark opens without a
 * connection (P3). Pages load network first and fall back to the cached shell; built assets
 * are cached as they load. The API is never cached; the sync engine handles offline data.
 */

const CACHE = "waymark-shell-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(["/", "/icon.svg"])),
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("waymark-") && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** Fetch a page from the network, keeping a copy of the shell for offline use. */
async function page(request) {
  const cache = await caches.open(CACHE);
  try {
    const response = await fetch(request);
    if (response.ok) {
      await cache.put("/", response.clone());
    }
    return response;
  } catch {
    return (await cache.match("/")) ?? Response.error();
  }
}

/** Serve a built asset from the cache, fetching and caching it the first time. */
async function asset(request) {
  const cache = await caches.open(CACHE);
  const cached = await cache.match(request);
  if (cached !== undefined) {
    return cached;
  }
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
  }
  return response;
}

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (
    event.request.method !== "GET" ||
    url.origin !== self.location.origin ||
    url.pathname.startsWith("/api/")
  ) {
    return;
  }
  // Every page of the app is at "/"; other addresses, such as a calendar feed, are not pages.
  if (event.request.mode === "navigate" && url.pathname === "/") {
    event.respondWith(page(event.request));
  } else if (url.pathname.startsWith("/assets/")) {
    event.respondWith(asset(event.request));
  }
});

/** True when someone is looking at Waymark, which then shows the reminder itself. */
async function isWatched() {
  const open = await self.clients.matchAll({ type: "window" });
  return open.some((client) => client.focused);
}

/** Show a pushed message, unless the open app already does. */
async function show(message) {
  // A test was asked for from the open app, so it always shows.
  if (message.tag !== "test" && (await isWatched())) {
    return;
  }
  await self.registration.showNotification(message.title, {
    body: message.body,
    tag: message.tag,
    icon: "/icon-192.png",
    data: { taskId: message.taskId },
  });
}

/** Bring Waymark to the front, or open it, at the notification's task. */
async function openTask(taskId) {
  const [client] = await self.clients.matchAll({ type: "window" });
  if (client === undefined) {
    const query = taskId === null ? "" : `?task=${encodeURIComponent(taskId)}`;
    await self.clients.openWindow(`/${query}`);
    return;
  }
  await client.focus();
  if (taskId !== null) {
    client.postMessage({ openTask: taskId });
  }
}

self.addEventListener("push", (event) => {
  if (event.data !== null) {
    event.waitUntil(show(event.data.json()));
  }
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  event.waitUntil(openTask(event.notification.data?.taskId ?? null));
});
