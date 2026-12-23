/** @file Dragging in lists of places: tasks onto a place, and places into another order, by mouse or by a grip. */

import {
  useRef,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import type { Task } from "@waymark/core";

import {
  placeBeside,
  placeByOne,
  putIn,
  takesByHand,
  viewOf,
  type ArrangedKind,
  type ViewRef,
} from "../workspace/index.js";
import { useController, type Controller } from "./controller.js";
import { DRAG_TYPE } from "./task-row.js";

/** The start of a dragged place's type; its kind follows, since only types can be read on the way. */
const PLACE_TYPE = "application/x-waymark-place-";

/** The kinds of places that can be dragged. */
const KINDS: readonly ArrangedKind[] = ["project", "label", "view"];

/** A place that has an order of its own. */
export interface PlaceItem {
  readonly kind: ArrangedKind;
  readonly id: string;
}

/** Where something dragged would land: on a row, or on its upper or lower edge. */
type Landing = "into" | "before" | "after";

/** What a list of places needs to be dragged in; spread on what holds the lists. */
export interface PlaceDrops {
  readonly onDragStart: (event: DragEvent) => void;
  readonly onDragOver: (event: DragEvent) => void;
  readonly onDragLeave: (event: DragEvent) => void;
  readonly onDragEnd: () => void;
  readonly onDrop: (event: DragEvent) => void;
  readonly onPointerDown: (event: PointerEvent) => void;
  readonly onPointerMove: (event: PointerEvent) => void;
  readonly onPointerUp: (event: PointerEvent) => void;
  readonly onPointerCancel: () => void;
  readonly onKeyDown: (event: KeyboardEvent) => void;
}

/** The row of a place that something is over. */
function rowAt(target: EventTarget | null): HTMLElement | null {
  return target instanceof Element
    ? target.closest<HTMLElement>("li.place-row")
    : null;
}

/** The place a row can be arranged as, or null when its order is not for the user to choose. */
function itemOf(row: HTMLElement | null): PlaceItem | null {
  const [name, id = ""] = row?.dataset["item"]?.split("/") ?? [];
  const kind = KINDS.find((each) => each === name);
  return kind === undefined ? null : { kind, id };
}

/** The view a row goes to. */
function viewAt(row: HTMLElement): ViewRef {
  return viewOf(row.querySelector("a")?.getAttribute("href") ?? "");
}

/** Whether a height is over the upper or the lower half of a row. */
function halfOf(row: HTMLElement, y: number): Landing {
  const box = row.getBoundingClientRect();
  return y > box.top + box.height / 2 ? "after" : "before";
}

/** Put the dragged tasks where they were dropped, and say so. */
function dropTask(controller: Controller, payload: string, ref: ViewRef): void {
  const taskId = payload.split("|")[0] ?? "";
  const tasks: readonly Task[] = controller.inHand(taskId);
  if (tasks.length === 0) {
    return;
  }
  const result = putIn(controller.context(), tasks, ref);
  if (result.ok) {
    controller.run(result.commands, result.label);
  } else {
    controller.notify(result.error);
  }
}

/** The kind of place in a drag, or null when it holds something else. */
function kindIn(event: DragEvent): ArrangedKind | null {
  return (
    KINDS.find((kind) =>
      event.dataTransfer.types.includes(`${PLACE_TYPE}${kind}`),
    ) ?? null
  );
}

/** The last row under a row: what goes after a project goes after everything in it. */
function lastUnder(row: HTMLElement): HTMLElement {
  const depth = Number(row.dataset["depth"]);
  let last = row;
  for (
    let next = row.nextElementSibling;
    next instanceof HTMLElement && Number(next.dataset["depth"]) > depth;
    next = next.nextElementSibling
  ) {
    last = next;
  }
  return last;
}

/** Where a drag would land on a row, or null when the row does not take it. */
function landingOf(event: DragEvent, row: HTMLElement): Landing | null {
  if (event.dataTransfer.types.includes(DRAG_TYPE)) {
    return takesByHand(viewAt(row)) ? "into" : null;
  }
  const kind = kindIn(event);
  return kind !== null && itemOf(row)?.kind === kind
    ? halfOf(row, event.clientY)
    : null;
}

/** Let tasks be dropped on places, and places be put in order. */
export function usePlaceDrops(): PlaceDrops {
  const controller = useController();
  // The row something would land on, and the one that shows it.
  const target = useRef<{
    readonly row: HTMLElement;
    readonly landing: Landing;
    readonly shown: HTMLElement;
  } | null>(null);
  const held = useRef<{ readonly item: PlaceItem; readonly id: number } | null>(
    null,
  );
  // Told to the row itself: it changes with each move of the pointer, and nothing else does.
  const mark = (row: HTMLElement | null, landing: Landing | null): void => {
    delete target.current?.shown.dataset["landing"];
    target.current = null;
    if (row !== null && landing !== null) {
      const shown = landing === "after" ? lastUnder(row) : row;
      shown.dataset["landing"] = landing;
      shown.style.setProperty(
        "--landing-indent",
        row.style.getPropertyValue("--indent"),
      );
      target.current = { row, landing, shown };
    }
  };
  const arrange = (item: PlaceItem, other: PlaceItem, after: boolean): void => {
    controller.run(
      placeBeside(controller.context(), item.kind, item.id, other.id, after),
      "Moved it",
      { silent: true },
    );
  };
  const letGo = (): void => {
    held.current = null;
    mark(null, null);
  };
  return {
    onDragStart: (event) => {
      const item = itemOf(rowAt(event.target));
      if (item !== null) {
        event.dataTransfer.setData(`${PLACE_TYPE}${item.kind}`, item.id);
        event.dataTransfer.effectAllowed = "copyMove";
      }
    },
    onDragOver: (event) => {
      const row = rowAt(event.target);
      const landing = row === null ? null : landingOf(event, row);
      mark(row, landing);
      if (landing !== null) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }
    },
    onDragLeave: (event) => {
      if (rowAt(event.relatedTarget) === null) {
        mark(null, null);
      }
    },
    onDragEnd: letGo,
    onDrop: (event) => {
      const row = rowAt(event.target);
      const landing = row === null ? null : landingOf(event, row);
      mark(null, null);
      if (row === null || landing === null) {
        return;
      }
      event.preventDefault();
      if (landing === "into") {
        dropTask(
          controller,
          event.dataTransfer.getData(DRAG_TYPE),
          viewAt(row),
        );
        return;
      }
      const other = itemOf(row);
      if (other !== null) {
        const id = event.dataTransfer.getData(`${PLACE_TYPE}${other.kind}`);
        arrange({ kind: other.kind, id }, other, landing === "after");
      }
    },
    onPointerDown: (event) => {
      const grip =
        event.target instanceof Element ? event.target.closest(".grip") : null;
      const item = grip === null ? null : itemOf(rowAt(grip));
      if (grip !== null && item !== null && held.current === null) {
        held.current = { item, id: event.pointerId };
        grip.setPointerCapture(event.pointerId);
      }
    },
    onPointerMove: (event) => {
      if (held.current?.id !== event.pointerId) {
        return;
      }
      const row = rowAt(
        document.elementFromPoint(event.clientX, event.clientY),
      );
      const other = itemOf(row);
      if (row === null || other?.kind !== held.current.item.kind) {
        mark(null, null);
        return;
      }
      const landing = halfOf(row, event.clientY);
      mark(row, landing);
      // The row beyond comes into view, so a long list can be crossed in one go.
      const beyond =
        landing === "after"
          ? row.nextElementSibling
          : row.previousElementSibling;
      beyond?.scrollIntoView({ block: "nearest" });
    },
    onPointerUp: (event) => {
      const from = held.current;
      if (from?.id !== event.pointerId) {
        return;
      }
      const to = target.current;
      const other = itemOf(to?.row ?? null);
      letGo();
      if (other !== null) {
        arrange(from.item, other, to?.landing === "after");
      }
    },
    onPointerCancel: letGo,
    onKeyDown: (event) => {
      const step =
        event.key === "ArrowUp" ? -1 : event.key === "ArrowDown" ? 1 : null;
      const grip =
        event.target instanceof Element ? event.target.closest(".grip") : null;
      const item = grip === null ? null : itemOf(rowAt(grip));
      if (step === null || item === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      controller.run(
        placeByOne(controller.context(), item.kind, item.id, step),
        "Moved it",
        { silent: true },
      );
    },
  };
}
