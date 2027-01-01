/** @file The sidebar: what is used all day, and the lists of places chosen for it. The rest is on the Manage page. */

import type { WorkspaceState } from "@waymark/sync";
import { useEffect, useState, type ReactElement } from "react";

import { AppAddress } from "../shared/app-address.ts";
import { FullPage } from "../shared/full-page.ts";
import type { SyncStatus } from "../sync/index.ts";
import {
  Looks,
  NotificationLists,
  Palettes,
  Preferences,
  Routes,
  SidebarParts,
  Teams,
  ViewResolver,
  type ViewRef,
} from "../workspace/index.ts";
import { useBackToClose } from "./BackCloses.tsx";
import { Connection } from "./Connection.tsx";
import { Icon, type IconName } from "./Icons.tsx";
import { Logo } from "./Logo.tsx";
import { Menu } from "./Menu.tsx";
import { PlaceIcons } from "./place-icons.ts";
import { usePlaceDrops } from "./PlaceDrops.tsx";
import {
  Favorites,
  Filters,
  Labels,
  Library,
  NavLink,
  Projects,
} from "./PlaceLists.tsx";
import { TabBar } from "./TabBar.tsx";
import { TeamSection } from "./TeamPlaces.tsx";

/** Sidebar settings. */
export interface SidebarProps {
  readonly state: WorkspaceState;
  readonly status: SyncStatus;
  readonly current: ViewRef;
  readonly now: Date;
  readonly userName: string;
  readonly onAdd: () => void;
  readonly onSearch: () => void;
  readonly onShortcuts: () => void;
  /** Show Waymark the other way: in Home Assistant, or with nothing around it. */
  readonly onOther: () => void;
  readonly onSignOut: () => void;
}

/** The views everyone has. */
function MainPlaces(props: SidebarProps): ReactElement {
  const { state, now, current } = props;
  const inbox = new ViewResolver(state).resolve(
    { kind: "builtin", id: "inbox" },
    now,
  );
  return (
    <nav aria-label="Main">
      <ul>
        <NavLink
          to={{ kind: "builtin", id: "inbox" }}
          current={current}
          label="Inbox"
          count={inbox.count}
        />
        <NavLink
          to={{ kind: "builtin", id: "today" }}
          current={current}
          label="Today"
          count={new ViewResolver(state).todayCount(now)}
        />
        <NavLink
          to={{ kind: "builtin", id: "upcoming" }}
          current={current}
          label="Upcoming"
        />
        <NavLink
          to={{ kind: "builtin", id: "everything" }}
          current={current}
          label="Everything"
        />
        <NavLink
          to={{ kind: "manage" }}
          current={current.kind === "manage" ? { kind: "manage" } : current}
          label="Manage"
        />
      </ul>
    </nav>
  );
}

/** A link shown as an icon, with its name for those who do not see it. */
function IconLink(props: {
  readonly to: ViewRef;
  readonly current: ViewRef;
  readonly icon: IconName;
  readonly label: string;
  /** Whether something new waits there. */
  readonly dot?: boolean;
}): ReactElement {
  const active = props.to.kind === props.current.kind;
  return (
    <a
      href={Routes.hashOf(props.to)}
      className={`icon-button${active ? " active" : ""}`}
      aria-label={props.label}
      aria-current={active ? "page" : undefined}
      title={props.label}
    >
      <Icon name={props.icon} />
      {props.dot === true ? (
        <span className="unread-dot" aria-hidden="true" />
      ) : null}
    </a>
  );
}

/** The bell, with a dot while something is unread. */
function Bell(props: SidebarProps): ReactElement {
  const unread = new NotificationLists(props.state).unread().length;
  return (
    <IconLink
      to={{ kind: "notifications" }}
      current={props.current}
      icon="bell"
      label={
        unread === 0
          ? "Notifications"
          : `Notifications, ${String(unread)} unread`
      }
      dot={unread > 0}
    />
  );
}

/** What concerns the account, and the way out of it. */
function AccountItems(
  props: SidebarProps & { readonly close: () => void },
): ReactElement {
  const { close } = props;
  const places: readonly (readonly [string, ViewRef])[] = [
    ["Account settings", { kind: "settings", section: "general" }],
    ["Password and security", { kind: "settings", section: "security" }],
    ["Your data", { kind: "settings", section: "data" }],
  ];
  return (
    <>
      <div className="menu-part">
        {places.map(([text, ref]) => (
          <a
            key={text}
            className="menu-item"
            href={Routes.hashOf(ref)}
            onClick={close}
          >
            <Icon name={PlaceIcons.of(ref)} />
            {text}
          </a>
        ))}
        <button
          type="button"
          className="menu-item"
          onClick={() => {
            close();
            props.onShortcuts();
          }}
        >
          <Icon name="keyboard" />
          Keyboard shortcuts
        </button>
      </div>
      {FullPage.other === null ? null : (
        <div className="menu-part">
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              close();
              props.onOther();
            }}
          >
            <Icon name="out" />
            {FullPage.other}
          </button>
        </div>
      )}
      {AppAddress.inHomeAssistant ? null : (
        <div className="menu-part">
          <button
            type="button"
            className="menu-item"
            onClick={() => {
              close();
              props.onSignOut();
            }}
          >
            <Icon name="out" />
            Sign out
          </button>
        </div>
      )}
    </>
  );
}

/** Who is signed in, the version, Help, and Settings. */
function Footer(props: SidebarProps): ReactElement {
  const { current } = props;
  return (
    <div className="sidebar-footer">
      <Menu
        className="account"
        label={props.userName}
        title="Account"
        tip="Account"
        up
      >
        {(close) => <AccountItems {...props} close={close} />}
      </Menu>
      <a
        className="count version"
        href={Routes.hashOf({ kind: "changes" })}
        title="What is new"
      >
        v{import.meta.env.APP_VERSION}
      </a>
      <IconLink
        to={{ kind: "help" }}
        current={current}
        icon="help"
        label="Help"
      />
      <IconLink
        to={{ kind: "settings", section: "general" }}
        current={current}
        icon="gear"
        label="Settings"
      />
    </div>
  );
}

/** Whether the sidebar is open on a narrow screen; going somewhere folds it away. */
function useUnfolded(): [boolean, (open: boolean) => void] {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    const fold = (): void => {
      setOpen(false);
    };
    window.addEventListener("hashchange", fold);
    return () => {
      window.removeEventListener("hashchange", fold);
    };
  }, []);
  useEffect(() => {
    if (!open) {
      return;
    }
    // The address stays as it is when the page behind is the one that is chosen.
    const onClick = ({ target }: MouseEvent): void => {
      const link =
        target instanceof Element
          ? target.closest("aside.sidebar a[href]")
          : null;
      if (link?.getAttribute("href") === window.location.hash) {
        setOpen(false);
      }
    };
    window.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("click", onClick);
    };
  }, [open]);
  return [open, setOpen];
}

/** The sidebar; on a phone a bar at the bottom, with a Menu button that opens the rest over the page. */
export function Sidebar(props: SidebarProps): ReactElement {
  const [open, setOpen] = useUnfolded();
  useBackToClose(open, () => {
    setOpen(false);
  });
  const shown = new SidebarParts(props.state).shown();
  const drops = usePlaceDrops();
  const folding =
    (action: () => void): (() => void) =>
    () => {
      setOpen(false);
      action();
    };
  return (
    <aside className={open ? "sidebar" : "sidebar folded"} {...drops}>
      <div className="brand">
        <a
          className="brand-home"
          href={new Preferences(props.state).homeView()}
          title="Go to your home view"
          onClick={() => {
            setOpen(false);
          }}
        >
          <Logo
            palette={Palettes.of(Looks.of(props.state).palette)}
            size={24}
          />
          <span>Waymark</span>
        </a>
        <Bell {...props} />
        <button
          type="button"
          className="icon-button search"
          aria-label="Search"
          title="Search (/)"
          aria-keyshortcuts="/ Control+K"
          onClick={folding(props.onSearch)}
        >
          <Icon name="search" />
        </button>
        <button
          type="button"
          className="icon-button add"
          aria-label="New Task"
          title="New Task (Q)"
          aria-keyshortcuts="Q"
          onClick={folding(props.onAdd)}
        >
          <Icon name="plus" />
        </button>
      </div>
      <Connection status={props.status} />
      <MainPlaces {...props} />
      <Favorites {...props} />
      {shown.has("projects") ? <Projects {...props} /> : null}
      {new Teams(props.state).all().map((team) => (
        <TeamSection key={team.id} {...props} team={team} />
      ))}
      {shown.has("labels") ? <Labels {...props} /> : null}
      {shown.has("filters") ? <Filters {...props} /> : null}
      {shown.has("library") ? <Library {...props} /> : null}
      <Footer {...props} onOther={folding(props.onOther)} />
      <TabBar
        state={props.state}
        current={props.current}
        isOpen={open}
        unread={new NotificationLists(props.state).unread().length > 0}
        onAdd={folding(props.onAdd)}
        onSearch={folding(props.onSearch)}
        onMenu={() => {
          setOpen(!open);
        }}
      />
    </aside>
  );
}
