/** @file The end of a session: signing out, or finding that the server signed this device out. */

import type { PushDevice } from "../push/index.ts";
import { AppAddress } from "../shared/app-address.ts";
import type {
  SignOutFrom,
  SnapshotStorage,
  SyncEngine,
  Transport,
} from "../sync/index.ts";
import { KeptLines } from "./kept-lines.ts";
import { Recents } from "./recents.ts";

/** What ends with the session. */
interface SessionEndDependencies {
  readonly userId: string;
  readonly transport: Transport;
  readonly storage: SnapshotStorage;
  readonly engine: SyncEngine;
  readonly push: PushDevice;
  /** How long to wait before asking again whose session it is. */
  readonly askAgainMs: number;
  /** How long the server may take to answer. */
  readonly patienceMs: number;
}

/** Ends a session, and leaves nothing of it on the device. */
export class SessionEnd {
  readonly #dependencies: SessionEndDependencies;

  constructor(dependencies: SessionEndDependencies) {
    this.#dependencies = dependencies;
  }

  /** Sign out; resolves to why not, or null when signed out. */
  async signOut(from: SignOutFrom): Promise<string | null> {
    const { engine, push, transport } = this.#dependencies;
    await engine.sync();
    if (engine.status.state === "offline") {
      return "Can't sign out while the server is out of reach. Try again when it is back.";
    }
    engine.stop();
    // Turn push off first: the server only accepts that while signed in.
    await Promise.allSettled([push.turnOff()]);
    try {
      await transport.signIn.signOut(from);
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
    while (!engine.stopped) {
      const wasAccepted = this.#accepted();
      const isSignedIn = await this.#isSignedIn();
      // Another tab may have signed in again while an older "no" was on its way.
      const isOutdated = !wasAccepted && this.#accepted();
      if (isSignedIn === false && !isOutdated) {
        return this.#endHere();
      }
      if (isSignedIn === true && (await this.#syncs())) {
        return false;
      }
      await SessionEnd.#wait(askAgainMs);
    }
    return false;
  }

  /** Keep nothing, unless the screen is gone: the device may be someone else's by now. */
  async #endHere(): Promise<boolean> {
    const { engine } = this.#dependencies;
    if (engine.stopped) {
      return false;
    }
    engine.stop();
    // Changes that never reached the server stay for when the account signs in again.
    await this.#forget();
    return true;
  }

  /** Whether the server took this account's last sync. */
  #accepted(): boolean {
    const { state } = this.#dependencies.engine.status;
    return state === "synced" || state === "queued";
  }

  /** Whether the server still knows the session, or null when it does not say. */
  async #isSignedIn(): Promise<boolean | null> {
    try {
      return await this.#dependencies.transport.signIn.isSignedIn(
        this.#dependencies.patienceMs,
      );
    } catch {
      return null;
    }
  }

  /**
   * Whether the server takes this account's requests again: another tab may have got a new session
   * while a request with the old one was on its way, or someone else may have come just now.
   */
  async #syncs(): Promise<boolean> {
    const { engine, patienceMs } = this.#dependencies;
    // One that hangs says nothing yet, so it does not count.
    await Promise.race([engine.sync(), SessionEnd.#wait(patienceMs)]);
    return this.#accepted();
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
    KeptLines.forget(userId);
    // The address can say what was searched for.
    window.history.replaceState(null, "", AppAddress.of("/"));
  }
}
