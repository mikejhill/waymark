/** @file What is dragged over the sidebar. */

import type { Task } from "@waymark/core";
import type { DragEvent } from "react";

import {
  Routes,
  Taking,
  type ArrangedKind,
  type ViewRef,
} from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";
import { DRAG_TYPE } from "./TaskRow.tsx";

/** A place that has an order of its own. */
export interface PlaceItem {
  readonly kind: ArrangedKind;
  readonly id: string;
}

/** Where something dragged would land: on a row, or on its upper or lower edge. */
export type Landing = "into" | "before" | "after";

/** What is dragged over the places of the sidebar, and where it lands. */
export class PlaceDrags {
  /** The start of a dragged place's type; its kind follows, since only types can be read on the way. */
  static readonly placeType = "application/x-waymark-place-";
  /** The kinds of places that can be dragged. */
  static readonly #kinds: readonly ArrangedKind[] = [
    "project",
    "label",
    "view",
  ];

  /** The row of a place that something is over. */
  static rowAt(target: EventTarget | null): HTMLElement | null {
    return target instanceof Element
      ? target.closest<HTMLElement>("li.place-row")
      : null;
  }

  /** The place a row can be arranged as, or null when its order is not for the user to choose. */
  static itemOf(row: HTMLElement | null): PlaceItem | null {
    const [name, id = ""] = row?.dataset["item"]?.split("/") ?? [];
    const kind = PlaceDrags.#kinds.find((each) => each === name);
    return kind === undefined ? null : { kind, id };
  }

  /** The view a row goes to. */
  static viewAt(row: HTMLElement): ViewRef {
    return Routes.viewOf(row.querySelector("a")?.getAttribute("href") ?? "");
  }

  /** Whether a height is over the upper or the lower half of a row. */
  static halfOf(row: HTMLElement, y: number): Landing {
    const box = row.getBoundingClientRect();
    return y > box.top + box.height / 2 ? "after" : "before";
  }

  /** Put the dragged tasks where they were dropped, and say so. */
  static dropTask(controller: Controller, payload: string, ref: ViewRef): void {
    const taskId = payload.split("|")[0] ?? "";
    const tasks: readonly Task[] = controller.inHand(taskId);
    if (tasks.length === 0) {
      return;
    }
    const result = new Taking(controller.context()).putIn(tasks, ref);
    if (result.ok) {
      controller.run(result.commands, result.label);
    } else {
      controller.notify(result.error);
    }
  }

  /** The last row under a row: what goes after a project goes after everything in it. */
  static lastUnder(row: HTMLElement): HTMLElement {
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
  static landingOf(event: DragEvent, row: HTMLElement): Landing | null {
    if (event.dataTransfer.types.includes(DRAG_TYPE)) {
      return Taking.takesByHand(PlaceDrags.viewAt(row)) ? "into" : null;
    }
    const kind = PlaceDrags.#kindIn(event);
    return kind !== null && PlaceDrags.itemOf(row)?.kind === kind
      ? PlaceDrags.halfOf(row, event.clientY)
      : null;
  }

  /** The kind of place in a drag, or null when it holds something else. */
  static #kindIn(event: DragEvent): ArrangedKind | null {
    return (
      PlaceDrags.#kinds.find((kind) =>
        event.dataTransfer.types.includes(`${PlaceDrags.placeType}${kind}`),
      ) ?? null
    );
  }
}
