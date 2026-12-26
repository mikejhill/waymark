/** @file Bringing the focus back once what had it is gone. */

/** Gives the focus back to where it was, unless it has gone on to something else. */
export class FocusReturns {
  /**
   * Bring the focus back once the key that ended the typing is done, as Enter would press a button too.
   * @param back - Moves the focus. It is not called when anything has had the focus since:
   * keys pressed fast can open and close something else before the browser gets to this.
   * @param ms - How long to wait, when what the focus goes back to cannot take it yet.
   */
  static soon(back: () => void, ms = 0): void {
    const moved = new AbortController();
    window.addEventListener(
      "focusin",
      () => {
        moved.abort();
      },
      { capture: true, signal: moved.signal },
    );
    setTimeout(() => {
      if (!moved.signal.aborted && document.activeElement === document.body) {
        back();
      }
      moved.abort();
    }, ms);
  }
}
