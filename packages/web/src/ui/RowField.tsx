/** @file One field of a task, picked beside its row in a list: a key opens it, and Escape is back in the list (P5). */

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

  /**
   * Put a card under a row, or over one in the lower half of the screen, so that it can grow away from the row.
   * A card too tall for that side covers the row instead of being cut off.
   */
  static place(card: HTMLElement, { taskId, group }: RowWork): void {
    const row = document.querySelector<HTMLElement>(
      `[data-task-id="${CSS.escape(taskId)}"][data-in="${CSS.escape(group)}"]`,
    );
    if (row === null) {
      return;
    }
    const { left, top, bottom } = row.getBoundingClientRect();
    const { innerHeight: height, innerWidth: width } = window;
    const edge = BesideRow.#edge;
    const isLow = top + bottom > height;
    const x = Math.max(
      edge,
      Math.min(left + 4 * edge, width - card.offsetWidth - edge),
    );
    const away = Math.max(
      edge,
      Math.min(
        isLow ? height - top : bottom,
        height - BesideRow.#heightOf(card) - edge,
      ),
    );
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
      aria-label={`Change ${task.title}`}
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
