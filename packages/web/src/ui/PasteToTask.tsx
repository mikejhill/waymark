/** @file Pasting a picture or another file with a task highlighted or open attaches it to that task (P1). */

import type { Task } from "@waymark/core";
import { useEffect, useRef } from "react";

import { CommentActions, People } from "../workspace/index.ts";
import { FilePastes } from "./Attaching.tsx";
import type { Controller } from "./Controller.tsx";

/** Attaches what is pasted. */
class PastedFiles {
  /** Send files, and add them to a task as one comment. */
  static async attach(
    controller: Controller,
    { id, title }: Task,
    files: readonly File[],
  ): Promise<void> {
    controller.notify("Uploading…");
    const sent = await Promise.all(
      files.map(async (file) => FilePastes.send(controller, file)),
    );
    const attached = sent.filter((file) => file !== null);
    controller.run(
      new CommentActions(controller.context()).add(
        { kind: "task", id },
        "",
        attached,
      ),
      `Attached ${attached.length === 1 ? (attached[0]?.name ?? "a file") : `${String(attached.length)} files`} to ${title}`,
    );
  }
}

/**
 * Attach files that are pasted anywhere on the page, except in a box that takes them itself.
 * @param controller - Sends them, and adds the comment.
 * @param task - The highlighted task, or else the open one.
 * @param isPaused - Whether something is open over the page.
 */
export function usePasteToTask(
  controller: Controller,
  task: Task | undefined,
  isPaused: boolean,
): void {
  const latest = useRef({ task, isPaused });
  useEffect(() => {
    latest.current = { task, isPaused };
  });
  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      const files = FilePastes.filesIn(event.clipboardData);
      const { task: to, isPaused: isOver } = latest.current;
      if (event.defaultPrevented || isOver || files.length === 0) {
        return;
      }
      event.preventDefault();
      if (to?.deletedAt !== null) {
        controller.notify("Highlight a task to attach what you paste to it.");
      } else if (
        new People(controller.context().state).mayComment(to.projectId)
      ) {
        void PastedFiles.attach(controller, to, files);
      } else {
        controller.notify("You can view this task but not add files to it.");
      }
    };
    window.addEventListener("paste", onPaste);
    return () => {
      window.removeEventListener("paste", onPaste);
    };
  }, [controller]);
}
