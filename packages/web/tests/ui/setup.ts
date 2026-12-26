/** @file What a page has in a browser, and jsdom leaves out. */

import { afterEach, vi } from "vitest";

// Every change is then made without the browser, whose undo jsdom does not have either.
Object.defineProperty(document, "execCommand", {
  value: () => false,
  configurable: true,
  writable: true,
});
// Nothing is laid out in jsdom, so nothing can be brought into sight.
Element.prototype.scrollIntoView = (): void => undefined;
Object.defineProperty(globalThis, "CSS", {
  value: { escape: (text: string) => text },
});

afterEach(() => {
  vi.useRealTimers();
  document.body.replaceChildren();
  window.localStorage.clear();
  window.history.replaceState(null, "", "/");
});
