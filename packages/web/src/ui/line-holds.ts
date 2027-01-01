/** @file Which unfinished new tasks are on the screen of another tab, and so are not left behind. */

/** Keeps track of the lines that tabs have on their screens. */
export interface LineHolds {
  /** Say that a line is on the screen of this tab; returns how to say that it is gone. */
  hold: (key: string) => () => void;
  /** Be told once no tab has a line on its screen, at once when that is so already. */
  whenFree: (key: string, then: () => void) => void;
  /** Be told when another tab shows a line; returns how to stop. */
  follow: (then: (key: string) => void) => () => void;
}

/** Tells the tabs of a browser from each other by its locks, which go with the tab that has them. */
export class TabHolds implements LineHolds {
  /** For one tab alone, and for browsers that have no locks: those are on a secure address only. */
  static readonly alone: LineHolds = {
    hold: () => () => undefined,
    whenFree: (_, then) => {
      then();
    },
    follow: () => () => undefined,
  };

  readonly #locks: LockManager;
  readonly #prefix: string;
  /** Tells the other tabs. */
  readonly #channel: BroadcastChannel;

  private constructor(locks: LockManager, userId: string) {
    this.#locks = locks;
    this.#prefix = `waymark.unfinished/${userId}/`;
    this.#channel = new BroadcastChannel(this.#prefix);
  }

  /** The lines of one person. */
  static of(userId: string): LineHolds {
    return "locks" in navigator
      ? new TabHolds(navigator.locks, userId)
      : TabHolds.alone;
  }

  hold(key: string): () => void {
    let release = (): void => undefined;
    const gone = new Promise<void>((resolve) => {
      release = resolve;
    });
    // Shared, as two tabs can show the same line.
    this.#locks
      .request(this.#prefix + key, { mode: "shared" }, async () => {
        this.#channel.postMessage(key);
        return gone;
      })
      .catch(() => undefined);
    return release;
  }

  follow(then: (key: string) => void): () => void {
    const tell = ({ data }: MessageEvent<unknown>): void => {
      then(String(data));
    };
    this.#channel.addEventListener("message", tell);
    return () => {
      this.#channel.removeEventListener("message", tell);
    };
  }

  whenFree(key: string, then: () => void): void {
    this.#locks.request(this.#prefix + key, () => undefined).then(then, then);
  }
}
