/** @file Tasks that mean something like what is typed in the search. */

import { useEffect, useState } from "react";

import { FindText } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";

/** How long typing pauses before it is sent. */
const PAUSE_MS = 400;
/** Fewer letters than this mean too little. */
const LEAST = 3;

/** The ids of the tasks closest to what is typed; none while that is off, or cannot be asked. */
export function useSimilar(typed: string): readonly string[] {
  const { assist } = useController();
  const [found, setFound] = useState<{
    readonly text: string;
    readonly ids: readonly string[];
  } | null>(null);
  const { scope, text } = FindText.scopeOf(typed);
  const asked = scope === null && text.length >= LEAST ? text : "";
  useEffect(() => {
    if (asked === "") {
      return;
    }
    let isLate = false;
    const ask = async (): Promise<void> => {
      const { keyEnd, meaning } = await assist.settings();
      if (keyEnd === null || !meaning) {
        return;
      }
      const ids = await assist.find(asked);
      if (!isLate) {
        setFound({ text: asked, ids });
      }
    };
    const timer = setTimeout(() => {
      // The rest of the search works without it, so a failure is no news.
      ask().catch(() => undefined);
    }, PAUSE_MS);
    return () => {
      isLate = true;
      clearTimeout(timer);
    };
  }, [asked, assist]);
  return found?.text === asked ? found.ids : [];
}
