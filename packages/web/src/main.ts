/** @file Composition root for the web app: wire the browser's network and storage into the app. */

import { AppAddress } from "./shared/app-address.ts";
import { HttpTransport, IdbStorage, LocalUserMemory } from "./sync/index.ts";
import { Root } from "./ui/Root.tsx";
import { DeviceLook } from "./ui/Theme.tsx";

/** The app in the browser. */
class Main {
  /** Show the app the way this device has it, and keep it for when there is no connection. */
  static run(): void {
    DeviceLook.show(DeviceLook.read());
    Main.#keepOffline();
    const element = document.getElementById("root");
    if (element !== null) {
      Root.draw(element, {
        transport: new HttpTransport(AppAddress.base),
        storage: new IdbStorage(),
        memory: new LocalUserMemory(),
      });
    }
  }

  /** Have the service worker keep the app's files; only a built app has one. */
  static #keepOffline(): void {
    if (
      "serviceWorker" in navigator &&
      import.meta.env.PROD &&
      !AppAddress.inHomeAssistant
    ) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // A browser refuses while it does not trust the certificate; Waymark then needs a connection to open.
      });
    }
  }
}

Main.run();
