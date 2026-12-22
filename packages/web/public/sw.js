/**
 * @file Service worker: keeps the app itself on the device, so that Waymark opens without a
 * connection (P3). The page comes from the network, or from the device when that takes too
 * long or fails; what it is built from is kept with it. The API is never cached: the sync
 * engine handles offline data.
 */

const CACHE = "waymark-shell-v2";

/** How long the network has before the page that is kept is shown instead. */
const PATIENCE_MS = 4000;

/** The built files a page names, or null when it is not Waymark's, but, say, a proxy's. */
function filesOf(response, html) {
  const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g)].map(
    ([, path]) => path,
  );
  const isOurs =
    response.ok &&
    !response.redirected &&
    html.includes("<title>Waymark</title>") &&
    files.length > 0;
  return isOurs ? files : null;
}

/** Get a built file, unless something else answers in its place, such as a proxy's page. */
async function built(path) {
  const response = await fetch(path);
  const type = response.headers.get("content-type") ?? "";
  if (!response.ok || response.redirected || type.startsWith("text/html")) {
    throw new Error(`${path} could not be read`);
  }
  return response;
}

/**
 * Keep a page with all it is built from. One at a time, so that no version removes another's
 * files. Those of the version before stay too: a tab may just be opening it.
 */
function keep(page, files) {
  return navigator.locks.request(CACHE, async () => {
    const cache = await caches.open(CACHE);
    const before = await cache.match("/");
    const earlier =
      before === undefined ? null : filesOf(before, await before.text());
    await Promise.all(
      files.map(async (path) => {
        if ((await cache.match(path)) === undefined) {
          await cache.put(path, await built(path));
        }
      }),
    );
    await cache.put("/", page);
    const needed = new Set(["/", ...files, ...(earlier ?? [])]);
    const old = (await cache.keys()).filter(
      ({ url }) => !needed.has(new URL(url).pathname),
    );
    await Promise.all(old.map((request) => cache.delete(request)));
  });
}

/**
 * Get the page from the network, and keep it if it is Waymark's. It is handed on only once
 * all it is built from is here, so that a connection lost halfway leaves no blank page.
 */
async function renew(request, options) {
  const response = await fetch(request, options);
  if (!response.ok) {
    return { response, isKept: false };
  }
  const answer = response.clone();
  const page = response.clone();
  const files = filesOf(response, await response.text());
  if (files !== null) {
    await keep(page, files);
  }
  return { response: answer, isKept: files !== null };
}

self.addEventListener("install", (event) => {
  event.waitUntil(
    renew("/", { cache: "reload" }).then(({ isKept }) => {
      if (!isKept) {
        throw new Error("Waymark's page could not be read");
      }
      return self.skipWaiting();
    }),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("waymark-shell-") && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

/** The page from the network, or the one on the device when the network has none in time. */
async function page(event) {
  const cache = await caches.open(CACHE);
  const kept = await cache.match("/");
  if (kept === undefined) {
    // The browser made room for something else; keep it again, if there is room now.
    event.waitUntil(renew("/").catch(() => undefined));
    return fetch(event.request);
  }
  const fresh = renew(event.request).then(
    // A proxy answers so when the server behind it is down.
    ({ response }) => (response.status >= 500 ? kept : response),
    () => kept,
  );
  // One that comes too late is still kept for the next time.
  event.waitUntil(fresh);
  const late = new Promise((resolve) => {
    setTimeout(resolve, PATIENCE_MS, kept);
  });
  return Promise.race([fresh, late]);
}

/** Something the page is built from: from the device, or else the network. */
async function asset(request) {
  const cache = await caches.open(CACHE);
  return (await cache.match(request)) ?? fetch(request);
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
    event.respondWith(page(event));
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
