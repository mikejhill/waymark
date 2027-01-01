/** @file Pasting a picture or another file with a task highlighted or open attaches it to that task (P1). */

import type { Task } from "@waymark/core";
import { useEffect, useRef } from "react";

import { CommentActions, People } from "../workspace/index.ts";
import { FilePastes } from "./Attaching.tsx";
import type { Controller } from "./Controller.tsx";
import { KeyTargets } from "./key-targets.ts";
import { ViewerCover } from "./viewer-cover.ts";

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

/** Finds the task that a paste is for. */
class PasteTargets {
  /** The task whose row has the focus, as after Tab, or whose title or description is being edited. */
  static around(target: EventTarget | null): string | null {
    const at = target instanceof Element ? target : null;
    const row = at?.closest<HTMLElement>("[data-task-id]");
    const panel =
      at?.closest("textarea, input") === null
        ? null
        : at?.closest<HTMLElement>("[data-open-task]");
    return row?.dataset["taskId"] ?? panel?.dataset["openTask"] ?? null;
  }

  /** The first of some tasks that is on the screen. */
  static of(
    controller: Controller,
    ids: readonly (string | null)[],
  ): Task | undefined {
    const { state } = controller.context();
    return ids
      .map((id) => state.task.get(id ?? ""))
      .find((task) => task !== undefined && KeyTargets.isDrawn(task));
  }

  /** Whether the paste is in a box of text that has nothing to do with the task, such as a list written as text. */
  static isElsewhere(
    target: EventTarget | null,
    task: Task | undefined,
  ): boolean {
    const box =
      target instanceof Element
        ? target.closest("textarea, input, [contenteditable]")
        : null;
    const around = box?.closest<HTMLElement>(
      "[data-task-id], [data-open-task]",
    );
    return (
      box !== null &&
      (task === undefined ||
        (around?.dataset["taskId"] ?? around?.dataset["openTask"]) !== task.id)
    );
  }
}

/**
 * Attach files that are pasted anywhere on the page, except in a box that takes them itself.
 * @param controller - Sends them, and adds the comment.
 * @param ids - The highlighted task, and then the open one.
 * @param isPaused - Whether something is open over the page.
 */
export function usePasteToTask(
  controller: Controller,
  ids: readonly (string | null)[],
  isPaused: boolean,
): void {
  const latest = useRef({ ids, isPaused });
  useEffect(() => {
    latest.current = { ids, isPaused };
  });
  useEffect(() => {
    const onPaste = (event: ClipboardEvent): void => {
      const files = FilePastes.filesIn(event.clipboardData, event.target);
      const { ids: meant, isPaused: isOver } = latest.current;
      const isForPage = !isOver && !ViewerCover.isOn();
      if (event.defaultPrevented || !isForPage || files.length === 0) {
        return;
      }
      const to = PasteTargets.of(controller, [
        PasteTargets.around(event.target),
        ...meant,
      ]);
      if (PasteTargets.isElsewhere(event.target, to)) {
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
