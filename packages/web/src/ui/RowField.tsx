/** @file One field of a task, picked beside its row in a list: a key opens it, and Escape is back in the list (P5). */

import { InlineText } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";

import { ReadingContexts } from "../workspace/index.ts";
import { useBackToClose } from "./BackCloses.tsx";
import { useController } from "./Controller.tsx";
import { FocusReturns } from "./focus-returns.ts";
import { LoneMenuContext, type LoneMenu } from "./Menu.tsx";
import type { RowWork } from "./RowWork.tsx";
import { TaskFieldAlone } from "./TaskFields.tsx";

/** Puts the card beside a row. */
class BesideRow {
  /** How tall a card is with all it holds, whatever it is cut to now. */
  static #heightOf(card: HTMLElement): number {
    return card.scrollHeight + card.offsetHeight - card.clientHeight;
  }

  /** The room a card keeps from the edges of the screen, and from its row. */
  static readonly #edge = 8;

  /** Where a card starts that leaves the title in sight: at the end of a wide row, or beside a card of a board. */
  static #apartFrom(left: number, right: number, size: number): number {
    const edge = BesideRow.#edge;
    if (right - left >= 2 * size) {
      return right - size - edge;
    }
    const after = right + edge;
    return after + size + edge <= window.innerWidth
      ? after
      : left - size - edge;
  }

  /**
   * Put a card under a row, or over one in the lower half of the screen, so that it can grow away from the row.
   * A card too tall for that side goes over the end of the row, so that its title can still be read.
   */
  static place(card: HTMLElement, { taskId, group }: RowWork): void {
    const row = document.querySelector<HTMLElement>(
      `[data-task-id="${CSS.escape(taskId)}"][data-in="${CSS.escape(group)}"]`,
    );
    if (row === null) {
      return;
    }
    const { left, right, top, bottom } = row.getBoundingClientRect();
    const { innerHeight: height, innerWidth: width } = window;
    const edge = BesideRow.#edge;
    const isLow = top + bottom > height;
    const beside = isLow ? height - top : bottom;
    const away = Math.max(
      edge,
      Math.min(beside, height - BesideRow.#heightOf(card) - edge),
    );
    const start =
      away < beside
        ? BesideRow.#apartFrom(left, right, card.offsetWidth)
        : left + 4 * edge;
    const x = Math.max(edge, Math.min(start, width - card.offsetWidth - edge));
    card.dataset["side"] = isLow ? "over" : "under";
    card.style.setProperty("--x", `${String(x)}px`);
    card.style.setProperty("--away", `${String(away)}px`);
  }
}

/** The field that is being picked beside a row, if any. */
export function RowField(props: {
  readonly work: RowWork | null;
  readonly state: WorkspaceState;
  readonly now: Date;
}): ReactElement | null {
  const { work, ...rest } = props;
  return work?.kind === "field" ? (
    <FieldCard key={`${work.taskId}/${work.field}`} work={work} {...rest} />
  ) : null;
}

/** The field in a card of its own. */
function FieldCard(props: {
  readonly work: Extract<RowWork, { readonly kind: "field" }>;
  readonly state: WorkspaceState;
  readonly now: Date;
}): ReactElement | null {
  const controller = useController();
  const { work, state, now } = props;
  const root = useRef<HTMLDivElement>(null);
  const lone = useMemo<LoneMenu>(
    () => ({
      within: ".row-field",
      onShut: () => {
        controller.workOn(null);
      },
    }),
    [controller],
  );
  useLayoutEffect(() => {
    if (root.current !== null) {
      BesideRow.place(root.current, work);
    }
  }, [work]);
  useEffect(() => {
    // As when the window is made smaller or a phone's keyboard comes up.
    const placeAgain = (): void => {
      if (root.current !== null) {
        BesideRow.place(root.current, work);
      }
    };
    window.addEventListener("resize", placeAgain);
    return () => {
      window.removeEventListener("resize", placeAgain);
    };
  }, [work]);
  useBackToClose(true, lone.onShut);
  useEffect(() => {
    // The focus can be gone with what was pressed, such as a label taken off.
    const onKeyDown = (event: KeyboardEvent): void => {
      if (
        event.key === "Escape" &&
        !(
          event.target instanceof Node &&
          root.current?.contains(event.target) === true
        )
      ) {
        event.preventDefault();
        event.stopPropagation();
        lone.onShut();
      } else if (document.activeElement === document.body) {
        root.current
          ?.querySelector<HTMLElement>(".menu-card :is(input, button)")
          ?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [lone]);
  // Read before the card takes the focus, to give it back afterwards.
  const [before] = useState(() => document.activeElement);
  useEffect(
    () => () => {
      FocusReturns.soon(() => {
        if (before instanceof HTMLElement) {
          before.focus({ preventScroll: true });
        }
      });
    },
    [before],
  );
  const task = state.task.get(work.taskId);
  return task === undefined ? null : (
    <div
      className="row-field"
      role="dialog"
      aria-label={`Change ${InlineText.plain(task.title)}`}
      ref={root}
    >
      <LoneMenuContext.Provider value={lone}>
        <TaskFieldAlone
          field={work.field}
          task={task}
          state={state}
          today={new ReadingContexts(state).localDate(now)}
        />
      </LoneMenuContext.Provider>
    </div>
  );
}
