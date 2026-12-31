/** @file What the service worker does when the browser calls it. */

import type { AppShell } from "./app-shell.ts";
import { PushedMessages } from "./pushed-messages.ts";

/** Answers the events of a service worker. */
export class WorkerEvents {
  readonly #scope: ServiceWorkerGlobalScope;
  readonly #shell: AppShell;
  readonly #messages: PushedMessages;
  readonly #root: string;

  constructor(
    scope: ServiceWorkerGlobalScope,
    shell: AppShell,
    messages: PushedMessages,
    root = "",
  ) {
    this.#scope = scope;
    this.#shell = shell;
    this.#messages = messages;
    this.#root = root;
  }

  /** Listen from now on. */
  listen(): void {
    const scope = this.#scope;
    scope.addEventListener("install", (event) => {
      event.waitUntil(
        this.#shell.install().then(async () => scope.skipWaiting()),
      );
    });
    scope.addEventListener("activate", (event) => {
      event.waitUntil(
        this.#shell.removeEarlier().then(async () => scope.clients.claim()),
      );
    });
    scope.addEventListener("fetch", (event) => {
      this.#answer(event);
    });
    scope.addEventListener("message", (event) => {
      if (event.data === "refresh") {
        event.waitUntil(this.#shell.refresh().catch(() => undefined));
      }
    });
    scope.addEventListener("push", (event) => {
      event.waitUntil(this.#messages.show(event.data?.text() ?? ""));
    });
    scope.addEventListener("notificationclick", (event) => {
      const { notification } = event;
      notification.close();
      event.waitUntil(
        this.#messages.open(PushedMessages.taskIdOf(notification.data)),
      );
    });
  }

  /** Answer a request for the app itself; the browser sees to any other. */
  #answer(event: FetchEvent): void {
    const { request } = event;
    const { origin, pathname } = new URL(request.url);
    if (request.method !== "GET" || origin !== this.#scope.location.origin) {
      return;
    }
    // Every page of the app is at its root; other addresses, such as a calendar feed, are not pages.
    if (request.mode === "navigate" && pathname === `${this.#root}/`) {
      event.respondWith(
        this.#shell.page(request, (work) => {
          event.waitUntil(work);
        }),
      );
    } else if (pathname.startsWith(`${this.#root}/assets/`)) {
      event.respondWith(this.#shell.asset(request));
    }
  }
}
