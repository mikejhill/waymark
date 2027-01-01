/** @file The line kept for a place where tasks are added, to go on with after going elsewhere. */

import type { Attachment } from "@waymark/core";
import { useCallback, useEffect } from "react";

import type { CaptureLineProps } from "./CaptureLine.tsx";
import { useController } from "./Controller.tsx";
import type { UnfinishedLine } from "./unfinished-line.ts";

/** What was left in the line of a place, and how to keep what is typed there. */
export function useUnfinished(
  key: string,
): Pick<Required<CaptureLineProps>, "unfinished" | "onKeep" | "onLateFile"> {
  const { drafts, notify } = useController();
  const onKeep = useCallback(
    (line: UnfinishedLine) => {
      drafts.keep(key, line);
    },
    [drafts, key],
  );
  useEffect(() => drafts.show(key), [drafts, key]);
  const onLateFile = useCallback(
    (file: Attachment) => {
      notify(
        drafts.attach(key, file)
          ? `Attached ${file.name} to the unfinished task`
          : `${file.name} came too late to be attached. Paste it again.`,
      );
    },
    [drafts, key, notify],
  );
  return { unfinished: drafts.of(key), onKeep, onLateFile };
}
