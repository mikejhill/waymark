/** @file The search: find a task or place, or run a command, from one field (P5). */

import type { WorkspaceState } from "@waymark/sync";
import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import { Finder, FindText } from "../workspace/index.ts";
import { AddedTeam } from "./added-team.ts";
import { useController } from "./Controller.tsx";
import { useFocusOnMount } from "./Focus.tsx";
import { Icon } from "./Icons.tsx";
import { Overlay } from "./Overlays.tsx";
import {
  PaletteRows,
  type GivenCommands,
  type PaletteActions,
  type PaletteRow,
} from "./PaletteRows.tsx";
import { useSimilar } from "./Similar.tsx";

/** Palette settings. */
export interface CommandPaletteProps extends Omit<PaletteActions, "commands"> {
  readonly commands: GivenCommands;
  readonly state: WorkspaceState;
  /** What was opened before, the latest first, without what is open now. */
  readonly recent: readonly string[];
  readonly onClose: () => void;
}

const MOVES = new Map([
  ["ArrowDown", 1],
  ["ArrowUp", -1],
]);

/** The signs that keep the search to one kind, to press or to type. */
function Scopes(props: {
  readonly typed: string;
  readonly onChange: (typed: string) => void;
}): ReactElement {
  const { scope, text } = FindText.scopeOf(props.typed);
  return (
    <div className="find-scopes" role="group" aria-label="Search Only">
      {FindText.scopes.map(({ sign, title }) => {
        const isOn = scope?.sign === sign;
        return (
          <button
            key={sign}
            type="button"
            aria-pressed={isOn}
            title={`Type ${sign} first for the same`}
            onClick={() => {
              props.onChange(isOn ? text : `${sign}${text}`);
            }}
          >
            <span className="sign" aria-hidden="true">
              {sign}
            </span>
            {title}
          </button>
        );
      })}
    </div>
  );
}

/** The search over the page, from which everything can be reached. */
export function CommandPalette(props: CommandPaletteProps): ReactElement {
  const { state, recent } = props;
  const controller = useController();
  const actions: PaletteActions = {
    ...props,
    commands: {
      ...props.commands,
      team: () => {
        AddedTeam.make(controller);
      },
    },
  };
  const [typed, setTyped] = useState("");
  const [active, setActive] = useState(0);
  const [whole, setWhole] = useState<ReadonlySet<string>>(new Set());
  const input = useFocusOnMount<HTMLInputElement>();
  const found = useMemo(
    () => new Finder({ state, typed, recent, whole }).find(),
    [state, typed, recent, whole],
  );
  const similar = useSimilar(typed);
  const groups = [
    ...found.map((group) =>
      PaletteRows.groupRows(group, typed, actions, (title) => {
        setWhole(new Set([...whole, title]));
      }),
    ),
    ...PaletteRows.searches(typed, props.navigate),
    ...PaletteRows.similar(similar, found, state, actions),
  ];
  const rows = groups.flatMap((group) => group.rows);
  const places = new Map(rows.map((row, index) => [row, index]));
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    list.current
      ?.querySelector("[aria-current=true]")
      ?.scrollIntoView({ block: "nearest" });
  }, [active, found]);
  const change = (next: string): void => {
    setTyped(next);
    setActive(0);
    setWhole(new Set());
    if (list.current !== null) {
      list.current.scrollTop = 0;
    }
  };
  const run = (row: PaletteRow | undefined): void => {
    if (row?.stays === false) {
      props.onClose();
    } else {
      input.current?.focus();
    }
    row?.run();
  };
  const onKeyDown = (event: KeyboardEvent<HTMLInputElement>): void => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    const move = MOVES.get(event.key);
    const page = PaletteRows.pages.get(event.key);
    if (move !== undefined) {
      event.preventDefault();
      setActive(
        (current) => (current + move + rows.length) % Math.max(rows.length, 1),
      );
    } else if (page !== undefined) {
      event.preventDefault();
      setActive((current) => PaletteRows.pageFrom(list.current, current, page));
    } else if (event.key === "Enter") {
      event.preventDefault();
      run(rows[active]);
    } else if (event.key === "Escape") {
      props.onClose();
    }
  };
  return (
    <Overlay onClose={props.onClose}>
      <div className="palette" role="dialog" aria-label="Search">
        <input
          ref={input}
          aria-label="Search or Run a Command"
          placeholder="Find a task or place, or run a command"
          value={typed}
          enterKeyHint="go"
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => {
            change(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
        <button
          type="button"
          className="icon-button palette-close"
          aria-label="Close"
          onClick={props.onClose}
        >
          <Icon name="close" />
        </button>
        <Scopes
          typed={typed}
          onChange={(next) => {
            change(next);
            input.current?.focus();
          }}
        />
        <div className="found" role="group" aria-label="Results" ref={list}>
          {rows.length === 0 ? <p className="empty">No matches.</p> : null}
          {groups.map(({ title, rows: own }) => (
            <section key={title ?? ""} aria-label={title ?? "More"}>
              {title === null ? null : <h2>{title}</h2>}
              <ul>
                {own.map((row) => {
                  const index = places.get(row) ?? 0;
                  return (
                    <li key={row.key}>
                      <button
                        type="button"
                        tabIndex={-1}
                        className={index === active ? "active" : ""}
                        aria-current={index === active}
                        onClick={() => {
                          run(row);
                        }}
                      >
                        {row.face}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      </div>
    </Overlay>
  );
}
