/** @file Going to a field of a task with a key, as if its control had been pressed. */

import { flushSync } from "react-dom";

import type { Task } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";

import { mayEdit, type KeyedField } from "../workspace/index.js";

/** Show a list of choices. Once one is taken, the keys are for the task again. */
function openChoices(select: HTMLSelectElement): void {
  select.focus();
  try {
    select.showPicker();
  } catch {
    // Not every browser can; the arrows change it just as well.
    return;
  }
  select.addEventListener(
    "change",
    () => {
      select.blur();
    },
    { once: true },
  );
}

/** Open a menu and go into it, so that the next key is for its choices and not for the task. */
function openMenu(menu: HTMLElement, button: HTMLElement): void {
  if (button.getAttribute("aria-expanded") === "false") {
    flushSync(() => {
      button.click();
    });
  }
  if (!menu.contains(document.activeElement)) {
    menu
      .querySelector<HTMLElement>(".menu-card :is(button, input, select)")
      ?.focus();
  }
}

/**
 * Go to a field: open its menu or choices, or put the caret in it.
 * @param root - A selector for what holds the field.
 * @returns Whether the field is there.
 */
export function reachField(root: string, field: KeyedField | "title"): boolean {
  const found = document.querySelector<HTMLElement>(
    `${root} [data-field="${field}"]`,
  );
  if (found === null) {
    return false;
  }
  found.scrollIntoView({ block: "nearest" });
  if (found instanceof HTMLSelectElement) {
    openChoices(found);
    return true;
  }
  const button = found.querySelector<HTMLElement>(":scope > button");
  if (button === null) {
    found.focus();
  } else {
    openMenu(found, button);
  }
  return true;
}

/** Why an open task does not have a field. */
export function whyAbsent(
  state: WorkspaceState,
  task: Task,
  field: KeyedField,
): string {
  if (!mayEdit(state, task.projectId)) {
    return "You can read this task, but not change it.";
  }
  if (task.parentId !== null && (field === "project" || field === "section")) {
    return "A sub-task stays with its task.";
  }
  if (field === "section") {
    return "This project has no sections yet.";
  }
  return field === "assignee"
    ? "This project is not shared with anyone."
    : "Finish the line you are editing first.";
}
