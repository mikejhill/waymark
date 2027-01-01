/** @file Files on their way to a comment: chosen or pasted, sent to the server, and not yet part of anything. */

import type { Attachment } from "@waymark/core";
import { useEffect, useRef, useState } from "react";

import { useController, type Controller } from "./Controller.tsx";

/** Files that go along with what is being written. */
export interface Attaching {
  readonly files: readonly Attachment[];
  /** Whether some are still on their way to the server. */
  readonly isBusy: boolean;
  readonly attach: (chosen: readonly File[]) => void;
  readonly remove: (file: Attachment) => void;
  readonly clear: () => void;
}

/** Takes files from a paste, and sends them. */
export class FilePastes {
  /** The files a paste carries; none when it is text, which some programs add a picture of. */
  static filesIn(data: DataTransfer | null): readonly File[] {
    return data === null || data.types.includes("text/plain")
      ? []
      : Array.from(data.files);
  }

  /** Send a file to the server, and say so when that fails; null then. */
  static async send(
    controller: Pick<Controller, "upload" | "notify">,
    file: File,
  ): Promise<Attachment | null> {
    try {
      return await controller.upload(file);
    } catch (error) {
      controller.notify(
        `Couldn't attach ${file.name}: ${error instanceof Error ? error.message : "upload failed"}`,
      );
      return null;
    }
  }
}

/**
 * Keep the files that go along with what is being written.
 * @param left - Those that were there when it was left unfinished.
 * @param onLate - Takes one that arrives after what was written is off the screen.
 */
export function useAttaching(
  left: readonly Attachment[] = [],
  onLate?: (file: Attachment) => void,
): Attaching {
  const controller = useController();
  const [files, setFiles] = useState(left);
  const [sending, setSending] = useState(0);
  const isHere = useRef(true);
  useEffect(() => {
    isHere.current = true;
    return () => {
      isHere.current = false;
    };
  }, []);
  return {
    files,
    isBusy: sending > 0,
    attach: (chosen) => {
      setSending((count) => count + chosen.length);
      for (const file of chosen) {
        void FilePastes.send(controller, file).then((attachment) => {
          if (attachment !== null && !isHere.current) {
            onLate?.(attachment);
          } else if (attachment !== null) {
            setFiles((current) => [...current, attachment]);
          }
          setSending((count) => count - 1);
        });
      }
    },
    remove: ({ id }) => {
      setFiles((current) => current.filter((file) => file.id !== id));
    },
    clear: () => {
      setFiles([]);
    },
  };
}
