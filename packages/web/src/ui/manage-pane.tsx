/**
 * @file The Manage page: every project, filter, and label, one list at a time, to add, rename,
 * arrange, favorite, archive, and delete them, one by one or several at once.
 */

import type { WorkspaceState } from "@waymark/sync";
import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type KeyboardEvent,
  type ReactElement,
} from "react";

import {
  LabelNames,
  ProjectActions,
  changePlaces,
  changesFor,
  hashOf,
  managedIn,
  manageParts,
  mayEdit,
  placeByOne,
  placeRenamed,
  showPart,
  shownParts,
  teamOfPart,
  type ManagedPlace,
  type PlaceChange,
  type SidebarPart,
  type ViewRef,
} from "../workspace/index.ts";
import { useController } from "./controller.ts";
import { Icon } from "./icons.tsx";
import { EditingInput, InlineInput } from "./inline-input.tsx";
import { NewFilter } from "./new-filter.tsx";
import { usePlaceDrops } from "./place-drops.ts";
import { LibraryLinks } from "./place-lists.tsx";

/** The page's part of the address. */
type ManageRef = Extract<ViewRef, { readonly kind: "manage" }>;

/** The parts of the page that the sidebar can have too. */
const SIDEBAR_PARTS: readonly SidebarPart[] = [
  "projects",
  "filters",
  "labels",
  "library",
];

/** What each button for several places says. */
const CHANGES: Readonly<Record<PlaceChange, string>> = {
  favorite: "Favorite",
  unfavorite: "Unfavorite",
  archive: "Archive",
  unarchive: "Unarchive",
  delete: "Delete",
};

/** The box that puts a list in the sidebar; absent for a team, which is always there. */
function InSidebar(props: {
  readonly part: string;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const part = SIDEBAR_PARTS.find((each) => each === props.part);
  if (part === undefined) {
    return null;
  }
  const shown = shownParts(props.state).has(part);
  return (
    <label className="in-sidebar">
      <input
        type="checkbox"
        checked={shown}
        onChange={() => {
          controller.run(showPart(controller.context(), part, !shown), null);
        }}
      />
      <span>Show in Sidebar</span>
    </label>
  );
}

/** The button that adds to a list, which turns into a field for the name. */
function AddPlace(props: {
  readonly part: string;
  readonly state: WorkspaceState;
  readonly open: boolean;
  readonly onClosed: () => void;
  readonly onNewFilter: () => void;
}): ReactElement | null {
  const controller = useController();
  const { part, state, open, onClosed } = props;
  const teamId = teamOfPart(part);
  if (teamId !== null && !mayEdit(state, teamId)) {
    return null;
  }
  if (part === "filters") {
    return (
      <button type="button" className="small" onClick={props.onNewFilter}>
        New Filter
      </button>
    );
  }
  const isLabel = part === "labels";
  return (
    <InlineInput
      key={part}
      label={isLabel ? "New Label" : "New Project"}
      className="small"
      placeholder={isLabel ? "Label name" : "Project name"}
      open={open}
      onClosed={onClosed}
      onSubmit={(name) => {
        controller.run(
          isLabel
            ? new LabelNames(controller.context()).add(name.replace(/^@/, ""))
            : new ProjectActions(controller.context()).add(
                name,
                null,
                ...(teamId === null ? [] : [teamId]),
              ),
          isLabel ? "Added label" : "Added project",
          { silent: true },
        );
      }}
    />
  );
}

/** The line over a list: a box for all of it, and what can be done with what is selected. */
function ListHead(props: {
  readonly places: readonly ManagedPlace[];
  readonly chosen: readonly ManagedPlace[];
  readonly onChoose: (all: boolean) => void;
  readonly onChange: (change: PlaceChange) => void;
}): ReactElement {
  const { places, chosen } = props;
  const isAll = chosen.length === places.length;
  return (
    <div className="manage-head">
      <label>
        <input
          type="checkbox"
          checked={isAll}
          ref={(box) => {
            if (box !== null) {
              box.indeterminate = chosen.length > 0 && !isAll;
            }
          }}
          onChange={() => {
            props.onChoose(!isAll);
          }}
        />
        <span aria-live="polite">
          {chosen.length === 0
            ? "Select All"
            : `${String(chosen.length)} selected`}
        </span>
      </label>
      <div className="manage-changes" role="group" aria-label="Bulk Actions">
        {changesFor(chosen).map((change) => (
          <button
            key={change}
            type="button"
            className={change === "delete" ? "small danger" : "small"}
            onClick={() => {
              props.onChange(change);
            }}
          >
            {CHANGES[change]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** What a row can ask of the page. */
interface RowActions {
  readonly toggle: (place: ManagedPlace) => void;
  readonly change: (
    places: readonly ManagedPlace[],
    change: PlaceChange,
  ) => void;
  readonly rename: (place: ManagedPlace | null) => void;
  readonly move: (place: ManagedPlace, step: -1 | 1) => void;
}

/** The field for another name, in the place of the old one. */
function RenameField(props: {
  readonly place: ManagedPlace;
  readonly onDone: () => void;
}): ReactElement {
  const controller = useController();
  const { place, onDone } = props;
  const [value, setValue] = useState(place.name);
  return (
    <EditingInput
      label={`Rename ${place.title}`}
      placeholder="Name"
      inUse
      selects
      value={value}
      onChange={setValue}
      problemOf={(typed) => {
        const result = placeRenamed(controller.context(), place, typed.trim());
        return result.ok
          ? null
          : { message: result.error, start: 0, end: typed.length };
      }}
      onSubmit={(typed) => {
        const result = placeRenamed(controller.context(), place, typed);
        if (result.ok) {
          controller.run(result.commands, result.label);
        }
      }}
      onDone={() => {
        onDone();
      }}
    />
  );
}

/** The link of a place in the list. */
function linkOf(key: string): HTMLElement | null {
  return document.querySelector<HTMLElement>(
    `.manage-row[data-key="${CSS.escape(key)}"] > a`,
  );
}

/**
 * What brings the focus to the first of some places that is still there once the list is drawn anew,
 * or to the search when none is. It stays where it is while something has it, and after a second nothing takes it anymore.
 */
function useNextFocus(): (keys: readonly string[]) => void {
  const next = useRef<{
    readonly keys: readonly string[];
    readonly asked: number;
  } | null>(null);
  // After every drawing, as it is the drawing that takes the row with the focus away.
  useEffect(() => {
    if (next.current === null || document.activeElement !== document.body) {
      return;
    }
    const { keys, asked } = next.current;
    next.current = null;
    if (performance.now() - asked > 1000) {
      return;
    }
    const search = document.querySelector<HTMLElement>(
      '.manage-tools input[type="search"]',
    );
    const link = keys.map(linkOf).find((each) => each !== null);
    (link ?? search)?.focus();
  });
  return (keys) => {
    next.current = { keys, asked: performance.now() };
  };
}

/** Open the menu of a row, as a right click on its name does. */
function openMenuOf(row: Element | null, at?: DOMRect): void {
  row?.querySelector(":scope > a")?.dispatchEvent(
    new MouseEvent("contextmenu", {
      bubbles: true,
      cancelable: true,
      clientX: at?.right ?? 0,
      clientY: at?.bottom ?? 0,
    }),
  );
}

/** One place: a box to select it, its name, and what can be done with it. */
function Row(props: {
  readonly place: ManagedPlace;
  readonly selected: boolean;
  readonly renaming: boolean;
  readonly actions: RowActions;
}): ReactElement {
  const { place, selected, renaming, actions } = props;
  const { key, kind, id, title, favorite, archived, editable } = place;
  const arranged = editable && !archived;
  return (
    <li
      className={`place-row manage-row${selected ? " chosen" : ""}`}
      data-key={key}
      data-depth={place.depth}
      data-item={arranged ? `${kind}/${id}` : undefined}
      data-label={kind === "label" ? id : undefined}
      style={{ "--indent": `${String(place.depth * 20)}px` } as CSSProperties}
    >
      <label className="tick">
        <input
          type="checkbox"
          aria-label={`Select ${title}`}
          checked={selected}
          onChange={() => {
            actions.toggle(place);
          }}
        />
      </label>
      {renaming ? (
        <RenameField
          place={place}
          onDone={() => {
            actions.rename(null);
          }}
        />
      ) : (
        <a href={hashOf(place.ref)}>{title}</a>
      )}
      {archived ? null : (
        <button
          type="button"
          className="icon-button star"
          aria-label={`Favorite ${title}`}
          aria-pressed={favorite}
          title={favorite ? "Unfavorite" : "Favorite"}
          onClick={() => {
            actions.change([place], favorite ? "unfavorite" : "favorite");
          }}
        >
          <Icon name="star" />
        </button>
      )}
      <button
        type="button"
        className="icon-button more"
        aria-label={`More for ${title}`}
        title="More"
        onClick={(event) => {
          const button = event.currentTarget;
          openMenuOf(button.parentElement, button.getBoundingClientRect());
        }}
      >
        <Icon name="dots" />
      </button>
      {arranged ? (
        <button
          type="button"
          className="grip"
          aria-label={`Move ${title}`}
          title="Drag, or press ↑ or ↓, to move it"
        >
          <Icon name="grip" />
        </button>
      ) : null}
    </li>
  );
}

/** Go to the row some steps away from one; returns false when there is none. */
function goBy(row: Element, step: number): boolean {
  const links = [...document.querySelectorAll<HTMLElement>(".manage-row > a")];
  const at = links.findIndex((link) => link.parentElement === row);
  const to = links[at + step];
  to?.focus();
  return to !== undefined;
}

/** What a key is asked about: the row that has the focus, and what is selected. */
interface RowKey {
  readonly row: HTMLElement;
  readonly place: ManagedPlace;
  readonly chosen: readonly ManagedPlace[];
  readonly actions: RowActions;
}

/** What each key does to the row that has the focus. */
const KEYS: ReadonlyMap<string, (at: RowKey) => void> = new Map([
  ["ArrowDown", ({ row }) => goBy(row, 1)],
  ["j", ({ row }) => goBy(row, 1)],
  ["ArrowUp", ({ row }) => goBy(row, -1)],
  ["k", ({ row }) => goBy(row, -1)],
  [
    "Ctrl ArrowDown",
    ({ place, actions }) => {
      actions.move(place, 1);
    },
  ],
  [
    "Ctrl ArrowUp",
    ({ place, actions }) => {
      actions.move(place, -1);
    },
  ],
  [
    "x",
    ({ place, actions }) => {
      actions.toggle(place);
    },
  ],
  [
    "f",
    ({ place, actions }) => {
      actions.change([place], place.favorite ? "unfavorite" : "favorite");
    },
  ],
  [
    "e",
    ({ place, actions }) => {
      actions.rename(place);
    },
  ],
  [
    "F2",
    ({ place, actions }) => {
      actions.rename(place);
    },
  ],
  [
    ".",
    ({ row }) => {
      openMenuOf(row);
    },
  ],
  ["Delete", removeAll],
  ["Backspace", removeAll],
] satisfies [string, (at: RowKey) => void][]);

/** Delete what is selected, or the row itself when nothing is. */
function removeAll({ place, chosen, actions }: RowKey): void {
  actions.change(chosen.length === 0 ? [place] : chosen, "delete");
}

/** What a key press does in the list; undefined when it is not for the list. */
function keyWork(event: KeyboardEvent): ((at: RowKey) => void) | undefined {
  if (event.altKey || event.metaKey) {
    return undefined;
  }
  // On the boxes and buttons of a row, Space presses them.
  if (event.key === " " && event.target instanceof HTMLAnchorElement) {
    return KEYS.get("x");
  }
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
  return KEYS.get(event.ctrlKey ? `Ctrl ${key}` : key);
}

/** One list, with what adds to it, finds in it, and changes it. */
function PartPane(props: {
  readonly part: string;
  readonly title: string;
  readonly state: WorkspaceState;
  readonly adding: boolean;
}): ReactElement {
  const controller = useController();
  const { part, title, state } = props;
  const drops = usePlaceDrops();
  const [text, setText] = useState("");
  const [keys, setKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [renamed, setRenamed] = useState<string | null>(null);
  const focusNext = useNextFocus();
  const [writing, setWriting] = useState(false);
  const groups = managedIn(state, part, text);
  const places = groups.flatMap((group) => group.places);
  // Only what is on screen: a hidden row is never changed along with the others.
  const chosen = places.filter(({ key }) => keys.has(key));
  const closed = (): void => {
    setWriting(false);
    if (props.adding) {
      // In place of the address that opened it, so that Back does not open it again.
      window.location.replace(hashOf({ kind: "manage", part }));
    }
  };
  const actions: RowActions = {
    toggle: ({ key }) => {
      const next = new Set(chosen.map((place) => place.key));
      if (!next.delete(key)) {
        next.add(key);
      }
      setKeys(next);
    },
    change: (targets, change) => {
      const result = changePlaces(controller.context(), targets, change);
      if (!result.ok) {
        controller.notify(result.error);
        return;
      }
      const gone = new Set(targets.map(({ key }) => key));
      const last = places.findLastIndex(({ key }) => gone.has(key));
      // The ones after it, then the ones before it; what was inside a deleted project is gone too.
      const next = [
        ...places.slice(last + 1),
        ...places.slice(0, last + 1).reverse(),
      ].map(({ key }) => key);
      // A star shows by itself that it was pressed.
      const silent = targets.length === 1 && change.endsWith("favorite");
      if (
        controller.run(result.commands, result.label, { silent }) &&
        change === "delete"
      ) {
        setKeys(new Set());
        focusNext(next);
      }
    },
    rename: (place) => {
      if (place?.editable === false) {
        controller.notify("You can read this, but not change it.");
        return;
      }
      if (place === null && renamed !== null) {
        focusNext([renamed]);
      }
      setRenamed(place?.key ?? null);
    },
    move: (place, step) => {
      if (place.editable && !place.archived) {
        focusNext([place.key]);
        controller.run(
          placeByOne(controller.context(), place.kind, place.id, step),
          "Moved it",
          { silent: true },
        );
      }
    },
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    drops.onKeyDown(event);
    const { target } = event;
    const row =
      target instanceof Element
        ? target.closest<HTMLElement>(".manage-row")
        : null;
    const place = places.find(({ key }) => key === row?.dataset["key"]);
    const isTyping =
      target instanceof HTMLInputElement && target.type !== "checkbox";
    if (
      event.defaultPrevented ||
      isTyping ||
      row === null ||
      place === undefined
    ) {
      return;
    }
    const work = keyWork(event);
    if (work !== undefined) {
      event.preventDefault();
      event.stopPropagation();
      work({ row, place, chosen, actions });
    }
  };
  const isWriting = part === "filters" && (writing || props.adding);
  return (
    <section aria-label={title} {...{ ...drops, onKeyDown }}>
      <div className="manage-top">
        <div className="manage-tools">
          <AddPlace
            part={part}
            state={state}
            open={props.adding}
            onClosed={closed}
            onNewFilter={() => {
              setWriting(true);
            }}
          />
          <input
            type="search"
            aria-label={`Find in ${title}`}
            placeholder="Find"
            value={text}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
          <InSidebar part={part} state={state} />
        </div>
        {isWriting ? (
          <NewFilter
            onSave={(commands) => {
              controller.run(commands, "Added filter", { silent: true });
            }}
            onClose={closed}
          />
        ) : null}
        {places.length === 0 ? null : (
          <ListHead
            places={places}
            chosen={chosen}
            onChoose={(all) => {
              setKeys(new Set(all ? places.map(({ key }) => key) : []));
            }}
            onChange={(change) => {
              actions.change(chosen, change);
            }}
          />
        )}
      </div>
      {places.length === 0 ? (
        <p className="hint">
          {text.trim() === "" ? "Nothing here yet." : "Nothing has that name."}
        </p>
      ) : null}
      {groups.map((group) => (
        <div key={group.title ?? ""} className="manage-group">
          {group.title === null ? null : (
            <h2 className="group-heading">
              <span>{group.title}</span>
              <span className="count">{String(group.places.length)}</span>
            </h2>
          )}
          <ul aria-label={group.title ?? title}>
            {group.places.map((place) => (
              <Row
                key={place.key}
                place={place}
                selected={keys.has(place.key)}
                renaming={renamed === place.key}
                actions={actions}
              />
            ))}
          </ul>
        </div>
      ))}
    </section>
  );
}

/** The page. */
export function ManagePane(props: {
  readonly state: WorkspaceState;
  readonly viewRef: ManageRef;
}): ReactElement {
  const { state, viewRef } = props;
  const parts = manageParts(state);
  const [part, title] = parts.find(([id]) => id === viewRef.part) ?? [
    "projects",
    "Projects",
  ];
  return (
    <main className="view manage" aria-label="Manage">
      <header className="view-header">
        <h1>Manage</h1>
      </header>
      <nav className="tabs" aria-label="Lists">
        {parts.map(([id, name]) => (
          <a
            key={id}
            href={hashOf({ kind: "manage", part: id })}
            aria-current={id === part ? "page" : undefined}
          >
            {name}
          </a>
        ))}
      </nav>
      {part === "library" ? (
        <section aria-label={title}>
          <div className="manage-tools">
            <InSidebar part={part} state={state} />
          </div>
          <LibraryLinks state={state} current={viewRef} />
        </section>
      ) : (
        <PartPane
          key={part}
          part={part}
          title={title}
          state={state}
          adding={viewRef.adding === true}
        />
      )}
    </main>
  );
}
