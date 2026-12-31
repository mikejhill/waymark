/** @file The end of a session: signing out, or finding that the server signed this device out. */

import type { PushDevice } from "../push/index.ts";
import { AppAddress } from "../shared/app-address.ts";
import type { SnapshotStorage, SyncEngine, Transport } from "../sync/index.ts";
import { Recents } from "./recents.ts";

/** What ends with the session. */
interface SessionEndDependencies {
  readonly userId: string;
  readonly transport: Transport;
  readonly storage: SnapshotStorage;
  readonly engine: SyncEngine;
  readonly push: PushDevice;
  /**
   * How long to wait before asking again whose session it is, where nobody can go on until that is
   * known; null where the last one goes on meanwhile.
   */
  readonly askAgainMs: number | null;
}

/** Ends a session, and leaves nothing of it on the device. */
export class SessionEnd {
  readonly #dependencies: SessionEndDependencies;

  constructor(dependencies: SessionEndDependencies) {
    this.#dependencies = dependencies;
  }

  /** Whether the server still knows the session. */
  async #isSignedIn(): Promise<boolean> {
    const { transport, askAgainMs } = this.#dependencies;
    for (;;) {
      try {
        return await transport.signIn.isSignedIn();
      } catch {
        if (askAgainMs === null) {
          // Out of reach; the next sync finds out.
          return true;
        }
      }
      await new Promise((resolve) => {
        setTimeout(resolve, askAgainMs);
      });
    }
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
   * After the server refused this device, find out whether it is signed out, and then keep nothing.
   * @returns Whether it is.
   */
  async isOver(): Promise<boolean> {
    const { engine } = this.#dependencies;
    if (await this.#isSignedIn()) {
      // Another tab got a new session while a request with the old one was on its way.
      await engine.sync();
      return false;
    }
    engine.stop();
    // Changes that never reached the server stay for when the account signs in again.
    await this.#forget();
    return true;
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
