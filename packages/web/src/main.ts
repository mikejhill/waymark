/** @file Composition root for the web app: wire the browser's network and storage into the app. */

import { AppAddress } from "./shared/app-address.ts";
import { FullPage } from "./shared/full-page.ts";
import { PhoneApp } from "./shared/phone-app.ts";
import { HttpTransport, IdbStorage, LocalUserMemory } from "./sync/index.ts";
import { Root } from "./ui/Root.tsx";
import { DeviceLook } from "./ui/Theme.tsx";

/** The app in the browser. */
class Main {
  /** Show the app the way this device has it, and keep it for when there is no connection. */
  static run(): void {
    if (FullPage.resume() || (FullPage.isOn && !FullPage.begin())) {
      return;
    }
    DeviceLook.show(DeviceLook.read());
    // The system's theme can change while the page is open, and the phone app shows it too.
    matchMedia("(prefers-color-scheme: dark)").addEventListener(
      "change",
      () => {
        PhoneApp.paint();
      },
    );
    const renewal = Main.#renewal();
    if (FullPage.isOn) {
      void FullPage.claim(renewal).then(() => {
        Main.#open(renewal);
      });
    } else {
      Main.#open(renewal);
    }
  }

  /** Draw the app. */
  static #open(renewal: (() => Promise<boolean>) | null): void {
    Main.#keepOffline();
    const element = document.getElementById("root");
    if (element !== null) {
      Root.draw(element, {
        transport: new HttpTransport(AppAddress.base, renewal),
        storage: new IdbStorage(),
        memory: new LocalUserMemory(),
      });
    }
  }

  /** How to have Home Assistant let requests through again, where no page of its own does. */
  static #renewal(): (() => Promise<boolean>) | null {
    const app = FullPage.isOn ? FullPage.app : null;
    if (app === null) {
      return null;
    }
    // Now, as the file cannot be had any more once it is needed.
    const session = import("./sync/home-assistant-session.ts").then((file) =>
      file.HomeAssistantSession.ofPage(),
    );
    session.catch(() => undefined);
    return async () =>
      session.then(
        async (each) => {
          const isRenewed = await each.renew(app);
          if (isRenewed) {
            Main.#refresh();
          }
          return isRenewed;
        },
        () => false,
      );
  }

  /** Have the newest version for the next time: this page may have opened without the network's. */
  static #refresh(): void {
    if ("serviceWorker" in navigator) {
      void navigator.serviceWorker.ready.then(async (registration) => {
        registration.active?.postMessage("refresh");
        await registration.update().catch(() => undefined);
      });
    }
  }

  /** Have the service worker keep the app's files; only a built app has one. */
  static #keepOffline(): void {
    if (
      "serviceWorker" in navigator &&
      import.meta.env.PROD &&
      // The one around it is Home Assistant's, which looks after itself.
      (!AppAddress.inHomeAssistant || FullPage.isOn)
    ) {
      navigator.serviceWorker.register(AppAddress.of("/sw.js")).catch(() => {
        // A browser refuses while it does not trust the certificate; Waymark then needs a connection to open.
      });
    }
  }
}

Main.run();
