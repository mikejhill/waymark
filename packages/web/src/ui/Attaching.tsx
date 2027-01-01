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
  /**
   * The files a paste carries. In a box of text, text goes before the picture that some programs add
   * of it, unless the text only says where the picture is from.
   */
  static filesIn(
    data: DataTransfer | null,
    target: EventTarget | null,
  ): readonly File[] {
    const files = data === null ? [] : Array.from(data.files);
    const isInText =
      target instanceof Element &&
      target.closest("textarea, input, [contenteditable]") !== null;
    return data !== null && isInText && !FilePastes.#isOnlyFiles(data)
      ? []
      : files;
  }

  /** Whether a paste has no text of its own: none at all, or only the address of the picture that was copied. */
  static #isOnlyFiles(data: DataTransfer): boolean {
    const text = data.getData("text/plain").trim();
    // A picture that is copied from a page comes with its tag. Any words beside it would be in the text too.
    const [, tag = "", another] = data
      .getData("text/html")
      .replaceAll("&amp;", "&")
      .split("<img");
    return (
      text === "" ||
      (/^https?:\/\/\S+$/.test(text) &&
        another === undefined &&
        // With the space, as a page can have the address of another picture in "data-src".
        tag.slice(0, tag.indexOf(">")).includes(` src="${text}"`))
    );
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
