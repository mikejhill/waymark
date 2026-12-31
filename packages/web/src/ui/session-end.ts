/** @file The end of a session: signing out, or finding that the server signed this device out. */

import type { PushDevice } from "../push/index.ts";
import { AppAddress } from "../shared/app-address.ts";
import type { SnapshotStorage, SyncEngine, Transport } from "../sync/index.ts";
import { Recents } from "./recents.ts";

/** How long the server may take to answer. */
const PATIENCE_MS = 10_000;

/** What ends with the session. */
interface SessionEndDependencies {
  readonly userId: string;
  readonly transport: Transport;
  readonly storage: SnapshotStorage;
  readonly engine: SyncEngine;
  readonly push: PushDevice;
  /** How long to wait before asking again whose session it is. */
  readonly askAgainMs: number;
}

/** Ends a session, and leaves nothing of it on the device. */
export class SessionEnd {
  readonly #dependencies: SessionEndDependencies;

  constructor(dependencies: SessionEndDependencies) {
    this.#dependencies = dependencies;
  }

  /** Sign out; resolves to why not, or null when signed out. */
  async signOut(): Promise<string | null> {
    const { engine, push, transport } = this.#dependencies;
    await engine.sync();
    if (engine.status.state === "offline") {
      return "Can't sign out while the server is out of reach. Try again when it is back.";
    }
    engine.stop();
    // Turn push off first: the server only accepts that while signed in.
    await Promise.allSettled([push.turnOff()]);
    try {
      await transport.signIn.signOut();
    } catch (error: unknown) {
      void engine.start();
      const reason =
        error instanceof Error
          ? error.message
          : "Something went wrong. Try again.";
      return `Couldn't sign out: ${reason}`;
    }
    await this.#forget();
    return null;
  }

  /**
   * After the server refused this device, ask until it is known whether it is signed out, and then
   * keep nothing.
   * @returns Whether it is.
   */
  async isOver(): Promise<boolean> {
    const { engine, askAgainMs } = this.#dependencies;
    for (;;) {
      const isSignedIn = await this.#isSignedIn();
      if (engine.stopped) {
        return false;
      }
      if (isSignedIn === false) {
        engine.stop();
        // Changes that never reached the server stay for when the account signs in again.
        await this.#forget();
        return true;
      }
      if (isSignedIn === true && (await this.#syncs())) {
        return false;
      }
      await SessionEnd.#wait(askAgainMs);
    }
  }

  /** Whether the server still knows the session, or null when it does not say. */
  async #isSignedIn(): Promise<boolean | null> {
    try {
      return await this.#dependencies.transport.signIn.isSignedIn(PATIENCE_MS);
    } catch {
      return null;
    }
  }

  /**
   * Whether the server takes this account's requests again: another tab may have got a new session
   * while a request with the old one was on its way, or someone else may have come just now.
   */
  async #syncs(): Promise<boolean> {
    const { engine } = this.#dependencies;
    // A sync that hangs was not refused, and is noticed if it is later.
    await Promise.race([engine.sync(), SessionEnd.#wait(PATIENCE_MS)]);
    return engine.status.state !== "signedOut";
  }

  /** Let some time pass. */
  static async #wait(ms: number): Promise<void> {
    await new Promise((resolve) => {
      setTimeout(resolve, ms);
    });
  }

  /** Clear what the device keeps for the user. */
  async #forget(): Promise<void> {
    const { storage, userId } = this.#dependencies;
    await Promise.allSettled([storage.clear(userId)]);
    Recents.forget(userId);
    // The address can say what was searched for.
    window.history.replaceState(null, "", AppAddress.of("/"));
  }
}
