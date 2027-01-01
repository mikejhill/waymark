/** @file Keeps the line that is typed in in sight when a phone's keyboard takes half of the screen. */

import { useEffect } from "react";

/** Bring the line at the end of a list into sight when the page gets lower, or the line gets its fields. */
export function useTypingInSight(): void {
  useEffect(() => {
    const show = (): void => {
      document.activeElement
        ?.closest(".add-line, .new-sub-task")
        ?.scrollIntoView({ block: "nearest" });
    };
    // The fields come with the first words, once they are drawn.
    const showSoon = (): void => {
      requestAnimationFrame(show);
    };
    window.addEventListener("resize", show);
    window.addEventListener("input", showSoon);
    return () => {
      window.removeEventListener("resize", show);
      window.removeEventListener("input", showSoon);
    };
  }, []);
}
