/** @file Dragging in lists of places: tasks onto a place, and places into another order, by mouse or by a grip. */

import {
  useRef,
  type DragEvent,
  type KeyboardEvent,
  type PointerEvent,
} from "react";

import { OrderActions } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { PlaceDrags, type Landing, type PlaceItem } from "./place-drags.ts";
import { DRAG_TYPE } from "./TaskRow.tsx";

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
      const shown = landing === "after" ? PlaceDrags.lastUnder(row) : row;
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
      new OrderActions(controller.context()).placeBeside(
        item.kind,
        item.id,
        other.id,
        after,
      ),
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
      const item = PlaceDrags.itemOf(PlaceDrags.rowAt(event.target));
      if (item !== null) {
        event.dataTransfer.setData(
          `${PlaceDrags.placeType}${item.kind}`,
          item.id,
        );
        event.dataTransfer.effectAllowed = "copyMove";
      }
    },
    onDragOver: (event) => {
      const row = PlaceDrags.rowAt(event.target);
      const landing = row === null ? null : PlaceDrags.landingOf(event, row);
      mark(row, landing);
      if (landing !== null) {
        event.preventDefault();
        event.dataTransfer.dropEffect = "move";
      }
    },
    onDragLeave: (event) => {
      if (PlaceDrags.rowAt(event.relatedTarget) === null) {
        mark(null, null);
      }
    },
    onDragEnd: letGo,
    onDrop: (event) => {
      const row = PlaceDrags.rowAt(event.target);
      const landing = row === null ? null : PlaceDrags.landingOf(event, row);
      mark(null, null);
      if (row === null || landing === null) {
        return;
      }
      event.preventDefault();
      if (landing === "into") {
        PlaceDrags.dropTask(
          controller,
          event.dataTransfer.getData(DRAG_TYPE),
          PlaceDrags.viewAt(row),
        );
        return;
      }
      const other = PlaceDrags.itemOf(row);
      if (other !== null) {
        const id = event.dataTransfer.getData(
          `${PlaceDrags.placeType}${other.kind}`,
        );
        arrange({ kind: other.kind, id }, other, landing === "after");
      }
    },
    onPointerDown: (event) => {
      const grip =
        event.target instanceof Element ? event.target.closest(".grip") : null;
      const item =
        grip === null ? null : PlaceDrags.itemOf(PlaceDrags.rowAt(grip));
      if (grip !== null && item !== null && held.current === null) {
        held.current = { item, id: event.pointerId };
        grip.setPointerCapture(event.pointerId);
      }
    },
    onPointerMove: (event) => {
      if (held.current?.id !== event.pointerId) {
        return;
      }
      const row = PlaceDrags.rowAt(
        document.elementFromPoint(event.clientX, event.clientY),
      );
      const other = PlaceDrags.itemOf(row);
      if (row === null || other?.kind !== held.current.item.kind) {
        mark(null, null);
        return;
      }
      const landing = PlaceDrags.halfOf(row, event.clientY);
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
      const other = PlaceDrags.itemOf(to?.row ?? null);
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
      const item =
        grip === null ? null : PlaceDrags.itemOf(PlaceDrags.rowAt(grip));
      if (step === null || item === null) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      controller.run(
        new OrderActions(controller.context()).placeByOne(
          item.kind,
          item.id,
          step,
        ),
        "Moved it",
        { silent: true },
      );
    },
  };
}
