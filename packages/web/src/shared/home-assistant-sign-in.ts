/** @file The sign-in that Home Assistant keeps in this browser, and what Waymark notes about it. */

import { JsonText } from "./json-text.ts";

/** Someone signed in to Home Assistant with "keep me signed in". */
export interface KeptSignIn {
  readonly refreshToken: string;
  readonly clientId: string;
  /** Tells one sign-in from another, and is of no use to anyone else. */
  readonly mark: string;
}

/** Reads Home Assistant's sign-in. The browser can refuse its storage, which is the same as none. */
export class HomeAssistantSignIn {
  /** The sign-in that Home Assistant's session belongs to. */
  static readonly #session = "waymark.homeAssistantSession";
  /** The sign-in that Home Assistant does not take any more. */
  static readonly #refused = "waymark.homeAssistantRefused";
  /** The sign-in that got nothing lately, and until when to leave it alone. */
  static readonly #paused = "waymark.homeAssistantPaused";
  static readonly #markLength = 8;

  /** Who is signed in at this address, or null when that is nobody Waymark can go on as. */
  static read(): KeptSignIn | null {
    const json = HomeAssistantSignIn.#get("hassTokens") ?? "";
    const refreshToken = JsonText.at(json, "refresh_token");
    const clientId = JsonText.at(json, "clientId");
    if (
      refreshToken === null ||
      clientId === null ||
      JsonText.at(json, "hassUrl") !== window.location.origin
    ) {
      return null;
    }
    const mark = refreshToken.slice(0, HomeAssistantSignIn.#markLength);
    return mark === HomeAssistantSignIn.#get(HomeAssistantSignIn.#refused)
      ? null
      : { refreshToken, clientId, mark };
  }

  /** Whether Home Assistant's session was made for a sign-in. */
  static hasSession({ mark }: KeptSignIn): boolean {
    return HomeAssistantSignIn.#get(HomeAssistantSignIn.#session) === mark;
  }

  /** Note that it was. */
  static noteSession({ mark }: KeptSignIn): void {
    HomeAssistantSignIn.#set(HomeAssistantSignIn.#session, mark);
  }

  /** Note that nobody knows whose it is. */
  static forgetSession(): void {
    HomeAssistantSignIn.#set(HomeAssistantSignIn.#session, "");
  }

  /** Note that Home Assistant ended a sign-in, for every tab: it can ban an address that goes on using it. */
  static noteRefused({ mark }: KeptSignIn): void {
    HomeAssistantSignIn.#set(HomeAssistantSignIn.#refused, mark);
  }

  /** Note that Home Assistant refused a sign-in, which can be about where the person is. */
  static pause({ mark }: KeptSignIn, until: number): void {
    HomeAssistantSignIn.#set(
      HomeAssistantSignIn.#paused,
      `${mark} ${String(until)}`,
    );
  }

  /** Whether it did so lately, in any tab. */
  static isPaused({ mark }: KeptSignIn): boolean {
    const [paused, until] = (
      HomeAssistantSignIn.#get(HomeAssistantSignIn.#paused) ?? ""
    ).split(" ");
    return paused === mark && Date.now() < Number(until);
  }

  /** Something in the browser's storage. */
  static #get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  /** Put something there. */
  static #set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Without it, the next tab finds out by itself.
    }
  }
}
