/** @file Waymark as a page of its own at Home Assistant's address, with nothing of Home Assistant around it. */

import { AppAddress } from "./app-address.ts";
import { HomeAssistantSignIn } from "./home-assistant-sign-in.ts";
import { PhoneApp } from "./phone-app.ts";

/** Goes between Home Assistant's page around Waymark and a page of its own, as this browser was told last. */
export class FullPage {
  /**
   * Holds what Home Assistant calls the app, while this browser shows Waymark as a page of its own.
   * A cookie, as signing out of Home Assistant empties the storage, and a bookmark is to go on working.
   */
  static readonly #cookie = "waymark_full_page";
  /** Asks for the full page, in the address of Home Assistant's page. */
  static readonly #wish = "waymark-full-page";
  static readonly #yearSeconds = 31_536_000;

  /** Whether this is Home Assistant's address, with nothing around Waymark. */
  static get isOn(): boolean {
    return AppAddress.inHomeAssistant && window.parent === window;
  }

  /** Whether the page around Waymark is Home Assistant's phone app, which can only pass this on to a browser. */
  static get #isInPhoneApp(): boolean {
    return navigator.userAgent.includes("Home Assistant/");
  }

  /**
   * Whether Waymark can leave the page around it. Not where Home Assistant keeps no sign-in in the
   * browser, as in its own phone app: nothing would tell that someone signed out of it.
   */
  static get #canLeave(): boolean {
    return (
      AppAddress.inHomeAssistant &&
      !FullPage.isOn &&
      !FullPage.#isInPhoneApp &&
      FullPage.#around() !== null &&
      HomeAssistantSignIn.read() !== null
    );
  }

  /** What Home Assistant calls the app, or null when this browser was not told to show the full page. */
  static get app(): string | null {
    return (
      new RegExp(`(?:^|; )${FullPage.#cookie}=(\\w+)`).exec(
        document.cookie,
      )?.[1] ?? null
    );
  }

  /** The other way to show Waymark, or null where there is one way only. */
  static get other(): "Open full page" | "Show in Home Assistant" | null {
    if (FullPage.isOn) {
      // The phone app is Waymark alone.
      return PhoneApp.isAround ? null : "Show in Home Assistant";
    }
    return AppAddress.inHomeAssistant && FullPage.#around() !== null
      ? "Open full page"
      : null;
  }

  /** Leave the page around Waymark if this browser was told to; whether it does. */
  static resume(): boolean {
    if (AppAddress.inHomeAssistant && !FullPage.isOn) {
      // The page around it just got a session, for someone it does not tell.
      HomeAssistantSignIn.forgetSession();
    }
    const isLeaving =
      FullPage.#canLeave && (FullPage.app !== null || FullPage.#isAskedFor);
    if (isLeaving) {
      FullPage.#open();
    }
    return isLeaving;
  }

  /**
   * Show Waymark the other way, and from now on.
   * @returns What the person has to do first, or null when it is done.
   */
  static toggle(): string | null {
    if (FullPage.isOn) {
      const { app } = FullPage;
      FullPage.#keep("", 0);
      FullPage.#leave(app);
      return null;
    }
    if (FullPage.#isInPhoneApp) {
      return FullPage.#openBrowser();
    }
    if (!FullPage.#canLeave) {
      return "Sign in to Home Assistant again with “Keep me logged in” to open the full page.";
    }
    FullPage.#open();
    return null;
  }

  /**
   * Make sure that a full page is for whoever is signed in to Home Assistant now, and stays so.
   * @returns Whether it can go on; if not, Home Assistant opens, to be signed in to.
   */
  static begin(): boolean {
    const signIn = HomeAssistantSignIn.read();
    if (signIn === null) {
      FullPage.#leave(FullPage.app);
      return false;
    }
    const check = (): void => {
      if (HomeAssistantSignIn.read()?.mark !== signIn.mark) {
        window.location.reload();
      }
    };
    // A tab that was asleep misses what happened in others.
    window.addEventListener("storage", check);
    window.addEventListener("focus", check);
    document.addEventListener("visibilitychange", check);
    return true;
  }

  /**
   * Have the session be that of whoever is signed in: Home Assistant's outlives a sign-out, so what
   * is there can be someone else's, but still gets the file that renews it.
   * @param renew - Gets a new one, where that can be done.
   */
  static async claim(renew: (() => Promise<boolean>) | null): Promise<void> {
    const signIn = HomeAssistantSignIn.read();
    if (signIn !== null && HomeAssistantSignIn.hasSession(signIn)) {
      return;
    }
    if (renew === null || !(await renew())) {
      document.cookie = "ingress_session=;path=/api/hassio_ingress/;max-age=0";
    }
  }

  /** Have the browser keep what the app is called, for this Waymark's own address. */
  static #keep(app: string, seconds: number): void {
    document.cookie = `${FullPage.#cookie}=${app};path=${AppAddress.base};max-age=${String(seconds)};SameSite=Strict`;
  }

  /** Open Waymark in Home Assistant's page. */
  static #leave(app: string | null): void {
    window.location.replace(app === null ? "/" : `/app/${app}`);
  }

  /** Go on in place of the page around this one, so that going back does not lead through it. */
  static #open(): void {
    FullPage.#keep(FullPage.#around() ?? "", FullPage.#yearSeconds);
    window.parent.location.replace(window.location.href);
  }

  /** Have Android open the phone's browser there. On other phones, the app has no way to one. */
  static #openBrowser(): string | null {
    if (!navigator.userAgent.includes("Android")) {
      return "Open Home Assistant in this phone’s browser to use the full page.";
    }
    const { host, protocol } = window.location;
    window.location.href = `intent://${host}/app/${FullPage.#around() ?? ""}?${FullPage.#wish}#Intent;scheme=${protocol.slice(0, -1)};action=android.intent.action.VIEW;category=android.intent.category.BROWSABLE;end`;
    return null;
  }

  /** Whether the address of the page around Waymark says to leave it, as the phone app's link does. */
  static get #isAskedFor(): boolean {
    return new URLSearchParams(window.parent.location.search).has(
      FullPage.#wish,
    );
  }

  /** What the page around Waymark calls the app in its own address. */
  static #around(): string | null {
    try {
      return (
        /\/(\w+_waymark)(?=\/|$)/.exec(window.parent.location.pathname)?.[1] ??
        null
      );
    } catch {
      // Another site's page, which does not let this one look.
      return null;
    }
  }
}
