/** @file The bar at the bottom of a phone's screen: what is used most, in reach of a thumb. */

import type { ReactElement } from "react";

import { Routes, type ViewRef } from "../workspace/index.ts";
import { Icon, type IconName } from "./Icons.tsx";

/** Tab bar settings. */
interface TabBarProps {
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

/** The bar. It is there on a phone only; elsewhere the sidebar has all of it. */
export function TabBar(props: TabBarProps): ReactElement {
  return (
    <nav className="tab-bar" aria-label="Quick Access">
      <Tab id="inbox" label="Inbox" icon="inbox" bar={props} />
      <Tab id="today" label="Today" icon="sun" bar={props} />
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
