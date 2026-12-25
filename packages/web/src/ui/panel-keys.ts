/**
 * @file The keys in an open task: up and down go from field to field, Enter edits one, and Escape
 * steps back out: from editing to the fields, and from the fields to the list (P5).
 */

import type { KeyboardEvent } from "react";

/** What the keys stop at: the button of each field, and what is around a box of text. */
const STOPS =
  "[data-stop], .prop-value > .menu > button, .prop-value > button.value, .task-body, .add-button";

/** Controls that keys are typed into. */
const TYPED =
  "textarea, select, input:not([type=checkbox], [type=radio], [type=file])";

const STEPS: ReadonlyMap<string, 1 | -1> = new Map([
  ["ArrowDown", 1],
  ["j", 1],
  ["ArrowUp", -1],
  ["k", -1],
]);

/** The stops of a panel, in order; without what stands inside another one. */
function stopsOf(panel: HTMLElement): HTMLElement[] {
  return [...panel.querySelectorAll<HTMLElement>(STOPS)].filter(
    (stop) => (stop.parentElement?.closest("[data-stop]") ?? null) === null,
  );
}

/** Go to a stop. */
function land(stop: HTMLElement | undefined): void {
  stop?.focus({ preventScroll: true });
  stop?.scrollIntoView({ block: "nearest" });
}

/** The stop some steps from where the focus is, which can be between two of them; the ends stay. */
function stopFrom(
  panel: HTMLElement,
  at: Element,
  by: 1 | -1,
): HTMLElement | undefined {
  const stops = stopsOf(panel);
  const here = stops.findIndex((stop) => stop.contains(at));
  if (here !== -1) {
    return stops[Math.min(Math.max(here + by, 0), stops.length - 1)];
  }
  const isAfter = (stop: HTMLElement): boolean =>
    (at.compareDocumentPosition(stop) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0;
  return by === 1
    ? (stops.find(isAfter) ?? stops.at(-1))
    : (stops.findLast((stop) => !isAfter(stop)) ?? stops[0]);
}

/** Go into an open task, to its first field. */
export function enterPanel(): boolean {
  const panel = document.querySelector<HTMLElement>(".panel");
  const first = panel === null ? undefined : stopsOf(panel)[0];
  land(first);
  return first !== undefined;
}

/** Begin to edit what a stop stands around. */
function editIn(stop: HTMLElement): void {
  const field = stop.querySelector<HTMLElement>(
    "textarea:not([readonly]), button.edit",
  );
  if (field instanceof HTMLButtonElement) {
    field.click();
  } else {
    field?.focus();
  }
}

/** After a box of text is left with a key, go to the stop around it, unless the focus is somewhere by then. */
function landAround(panel: HTMLElement, field: Element): void {
  const stop = field.closest<HTMLElement>("[data-stop]");
  // What the key does is drawn by then, such as a line that is gone.
  setTimeout(() => {
    const { activeElement } = document;
    if (activeElement !== document.body && activeElement !== null) {
      return;
    }
    land(
      stop?.isConnected === true
        ? stop
        : (panel.querySelector<HTMLElement>(".add-button") ??
            stopsOf(panel)[0]),
    );
  });
}

/** Handle a key pressed in a box of text, after the box itself: Escape and what saves it lead to the fields. */
function onTypedKey(
  event: KeyboardEvent<HTMLElement>,
  field: HTMLElement,
): void {
  const isEscape = event.key === "Escape";
  if (isEscape && document.activeElement === field) {
    if (event.nativeEvent.defaultPrevented) {
      // It only closed a list of names.
      return;
    }
    field.blur();
  }
  if (isEscape || event.key === "Enter") {
    event.stopPropagation();
    landAround(event.currentTarget, field);
  }
}

/** Handle a key pressed on a field, or on anything else that is not typed in. */
function onFieldKey(
  event: KeyboardEvent<HTMLElement>,
  target: HTMLElement,
  toList: () => void,
): void {
  const by = STEPS.get(event.key);
  if (event.key === "Escape") {
    toList();
  } else if (by !== undefined) {
    land(stopFrom(event.currentTarget, target, by));
  } else if (event.key === "Enter" && target.matches("[data-stop]")) {
    editIn(target);
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

/**
 * Handle a key pressed in the panel, after the control it was pressed in.
 * @param toList - Give the keys back to the list, with the panel still open.
 */
export function onPanelKey(
  event: KeyboardEvent<HTMLElement>,
  toList: () => void,
): void {
  const { target } = event;
  if (!(target instanceof HTMLElement) || event.nativeEvent.isComposing) {
    return;
  }
  if (target.matches(TYPED)) {
    onTypedKey(event, target);
  } else if (
    // What a menu took, which may have closed it since.
    !event.nativeEvent.defaultPrevented &&
    target.closest(".menu-card") === null &&
    !(event.ctrlKey || event.metaKey || event.altKey)
  ) {
    onFieldKey(event, target, toList);
  }
}
