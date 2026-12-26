/** @file The service worker, built apart from the app and served as /sw.js. */

import { AppShell } from "./app-shell.ts";
import { PushedMessages } from "./pushed-messages.ts";
import { WorkerEvents } from "./worker-events.ts";

declare const self: ServiceWorkerGlobalScope;

/** The program that goes on while Waymark is closed. */
class ServiceWorkerMain {
  /** Keep the app on the device, and show what is pushed. */
  static run(scope: ServiceWorkerGlobalScope): void {
    const shell = new AppShell({
      caches: scope.caches,
      locks: scope.navigator.locks,
      fetch: async (request, options) => scope.fetch(request, options),
    });
    new WorkerEvents(scope, shell, new PushedMessages(scope)).listen();
  }
}

ServiceWorkerMain.run(self);
