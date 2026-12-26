/** @file The line kept for a place where tasks are added, to go on with after going elsewhere. */

import { useCallback } from "react";

import type { CaptureLineProps } from "./capture-line.tsx";
import { useController } from "./controller.ts";
import type { UnfinishedLine } from "./drafts.ts";

/** What was left in the line of a place, and how to keep what is typed there. */
export function useUnfinished(
  key: string,
): Pick<Required<CaptureLineProps>, "unfinished" | "onKeep"> {
  const { drafts } = useController();
  const onKeep = useCallback(
    (line: UnfinishedLine) => {
      drafts.keep(key, line);
    },
    [drafts, key],
  );
  return { unfinished: drafts.of(key), onKeep };
}
