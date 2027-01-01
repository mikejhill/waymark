/** @file The viewer of a file covers the page: nothing under it takes the focus, a key, or a paste. */

/** Says and sets whether a file is open over the page. */
export class ViewerCover {
  /** Whether keys and pastes are for an open file, wherever the focus is. */
  static isOn(): boolean {
    return document.querySelector(".viewer") !== null;
  }

  /** Give the page to what is asked in it while an open file is hidden, and afterwards to the file again. */
  static hide(isHidden: boolean): void {
    if (ViewerCover.isOn()) {
      document.getElementById("root")?.toggleAttribute("inert", !isHidden);
      if (!isHidden) {
        document.querySelector<HTMLElement>(".viewer")?.focus();
      }
    }
  }

  /** Keep the focus out of the page under it; returns how to stop. */
  static start(): () => void {
    const page = document.getElementById("root");
    page?.toggleAttribute("inert", true);
    return () => {
      page?.toggleAttribute("inert", false);
    };
  }
}
