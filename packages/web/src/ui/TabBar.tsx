/** @file The bar at the bottom of a phone's screen: what is used most, in reach of a thumb. */

import type { WorkspaceState } from "@waymark/sync";
import { useEffect, useEffectEvent, useState, type ReactElement } from "react";

import { Places, Routes, Teams, type ViewRef } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { Icon, type IconName } from "./Icons.tsx";
import { Menu } from "./Menu.tsx";
import {
  Favorites,
  Filters,
  Labels,
  NavLink,
  Projects,
  type PlacesProps,
} from "./PlaceLists.tsx";
import { Recents } from "./recents.ts";
import { TeamSection } from "./TeamPlaces.tsx";

/** Tab bar settings. */
interface TabBarProps {
  readonly state: WorkspaceState;
  readonly current: ViewRef;
  /** Whether the menu is open. */
  readonly isOpen: boolean;
  /** Whether something unread waits in the menu. */
  readonly unread: boolean;
  readonly onAdd: () => void;
  readonly onSearch: () => void;
  readonly onMenu: () => void;
}

/** A page in the bar; pressed again on that page, it goes to the top of it. */
function Tab(props: {
  readonly id: "inbox" | "today";
  readonly label: string;
  readonly icon: IconName;
  readonly bar: TabBarProps;
}): ReactElement {
  const { current, isOpen } = props.bar;
  const to: ViewRef = { kind: "builtin", id: props.id };
  const isHere = Routes.hashOf(current) === Routes.hashOf(to);
  return (
    <a
      className="tab"
      href={Routes.hashOf(to)}
      aria-current={isHere && !isOpen ? "page" : undefined}
      onClick={(event) => {
        if (isHere) {
          event.preventDefault();
          if (isOpen) {
            props.bar.onMenu();
          } else {
            document.querySelector("main.view")?.scrollTo({ top: 0 });
          }
        }
      }}
    >
      <Icon name={props.icon} />
      {props.label}
    </a>
  );
}

/** How many of the places that were open lately are listed. */
const RECENT = 4;

/** What was open lately, first of all, as that is mostly what is gone back to. */
function Recent(props: PlacesProps): ReactElement | null {
  const { user } = useController();
  const all = new Map(
    new Places(props.state)
      .all()
      // The pages that everyone has are in the bar and the menu.
      .filter(({ ref }) => ref.kind !== "builtin")
      .map((place) => [Routes.hashOf(place.ref), place]),
  );
  const places = Recents.keysOf(user.id)
    .filter((key) => key !== Routes.hashOf(props.current))
    .flatMap((key) => all.get(key) ?? [])
    .slice(0, RECENT);
  return places.length === 0 ? null : (
    <nav aria-label="Recent">
      <h2 className="nav-heading">Recent</h2>
      <ul>
        {places.map(({ key, ref, label }) => (
          <NavLink key={key} to={ref} current={props.current} label={label} />
        ))}
      </ul>
    </nav>
  );
}

/** Every project, filter, and label, one press away, also those that the menu leaves out. */
function Lists(props: PlacesProps): ReactElement {
  return (
    <>
      <Recent {...props} />
      <Favorites {...props} />
      <Projects {...props} />
      {new Teams(props.state).all().map((team) => (
        <TeamSection key={team.id} {...props} team={team} />
      ))}
      <Filters {...props} />
      <Labels {...props} />
    </>
  );
}

/** What the sheet holds, which closes once another page is shown, however that came about. */
function Sheet(
  props: PlacesProps & { readonly onClose: () => void },
): ReactElement {
  const { onClose, ...places } = props;
  const here = Routes.hashOf(places.current);
  const [opened] = useState(here);
  const close = useEffectEvent(onClose);
  useEffect(() => {
    if (here !== opened) {
      close();
    }
  }, [here, opened]);
  return <Lists {...places} isWhole />;
}

/** The bar. It is there on a phone only; elsewhere the sidebar has all of it. */
export function TabBar(props: TabBarProps): ReactElement {
  return (
    <nav className="tab-bar" aria-label="Quick Access">
      <Tab id="inbox" label="Inbox" icon="inbox" bar={props} />
      <Tab id="today" label="Today" icon="sun" bar={props} />
      <Menu
        label="Projects"
        title="Projects and Filters"
        className="tab"
        icon="folder"
      >
        {(close) => (
          <div
            role="presentation"
            onClick={({ target }) => {
              // Also where it goes to the page that is open already, which changes no address.
              if (target instanceof Element && target.closest("a") !== null) {
                close();
              }
            }}
          >
            <Sheet
              state={props.state}
              current={props.current}
              onClose={close}
            />
          </div>
        )}
      </Menu>
      <button
        type="button"
        className="tab tab-add"
        aria-label="New Task"
        onClick={props.onAdd}
      >
        <Icon name="plus" />
      </button>
      <button type="button" className="tab" onClick={props.onSearch}>
        <Icon name="search" />
        Search
      </button>
      <button
        type="button"
        className="tab menu-toggle"
        aria-expanded={props.isOpen}
        onClick={props.onMenu}
      >
        <Icon name="bullets" />
        Menu
        {props.unread ? (
          <span className="unread-dot" aria-hidden="true" />
        ) : null}
      </button>
    </nav>
  );
}
