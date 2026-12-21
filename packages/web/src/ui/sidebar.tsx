/** @file The sidebar: what is used all day, then projects, labels, filters, and the library, each of which folds away. */

import { useEffect, useState, type ReactElement, type ReactNode } from "react";

import { compareKeys, type Project, type Team } from "@waymark/core";
import {
  progressSettingOf,
  type Command,
  type WorkspaceState,
} from "@waymark/sync";

import type { SyncStatus } from "../sync/index.js";
import {
  addLabel,
  addProject,
  archivedProjects,
  contentsOfTeam,
  favoritesOf,
  foldedParts,
  foldPart,
  hashOf,
  homeView,
  lookOf,
  mayEdit,
  paletteOf,
  resolveView,
  teamsOf,
  todayCount,
  toggleFold,
  unreadNotifications,
  type SidebarPart,
  type ViewRef,
} from "../workspace/index.js";
import { useController, type Controller } from "./controller.js";
import { Icon, type IconName } from "./icons.js";
import { InlineInput } from "./inline-input.js";
import { Logo } from "./logo.js";
import { NewFilter } from "./new-filter.js";
import { VERSION } from "./version.js";

/** Sidebar settings. */
export interface SidebarProps {
  readonly state: WorkspaceState;
  readonly status: SyncStatus;
  readonly current: ViewRef;
  readonly now: Date;
  readonly userName: string;
  readonly onAdd: () => void;
  readonly onSearch: () => void;
}

/** A navigation link to a view. */
function NavLink(props: {
  readonly to: ViewRef;
  readonly current: ViewRef;
  readonly label: string;
  readonly count?: number;
  readonly depth?: number;
}): ReactElement {
  const href = hashOf(props.to);
  const active = href === hashOf(props.current);
  return (
    <li>
      <a
        href={href}
        className={`nav-link${active ? " active" : ""}`}
        aria-current={active ? "page" : undefined}
        style={{
          paddingInlineStart: `${String(12 + (props.depth ?? 0) * 14)}px`,
        }}
      >
        <span>{props.label}</span>
        {props.count === undefined || props.count === 0 ? null : (
          <span className="count">{String(props.count)}</span>
        )}
      </a>
    </li>
  );
}

/** Live, unarchived, non-Inbox projects outside teams, as a depth-first list. */
function projectTree(
  state: WorkspaceState,
): { project: Project; depth: number }[] {
  const projects = [...state.project.values()]
    .filter(
      (project) =>
        project.deletedAt === null &&
        project.archivedAt === null &&
        (project.teamId ?? null) === null &&
        !project.isInbox,
    )
    .sort((a, b) => compareKeys(a.order, b.order));
  const visit = (
    parentId: string | null,
    depth: number,
  ): { project: Project; depth: number }[] =>
    projects
      .filter((project) => project.parentId === parentId)
      .flatMap((project) => [
        { project, depth },
        ...visit(project.id, depth + 1),
      ]);
  return visit(null, 0);
}

/** Whether a label or view is the user's own rather than a team's. */
function isPersonal(entity: {
  readonly teamId?: string | null | undefined;
}): boolean {
  return (entity.teamId ?? null) === null;
}

/** States that come and go by themselves, which a dot tells well enough. */
const PASSING: readonly SyncStatus["state"][] = ["synced", "queued", "syncing"];

/** The sync state: a dot beside the name, and under it words when something is wrong (P3: honest about sync). */
function SyncLine(props: { readonly status: SyncStatus }): ReactElement {
  const { status } = props;
  const text: Record<SyncStatus["state"], string> = {
    synced: "Synced",
    queued: `Saving ${String(status.queued)}…`,
    syncing: "Syncing…",
    offline: "Offline",
    signedOut: "Signed Out",
    error: "Sync Error",
  };
  return (
    <p
      className={`sync sync-${status.state}${PASSING.includes(status.state) ? "" : " amiss"}`}
      title={status.message ?? text[status.state]}
      role="status"
    >
      <span className="dot" aria-hidden="true" />
      <span className={PASSING.includes(status.state) ? "visually-hidden" : ""}>
        {text[status.state]}
      </span>
    </p>
  );
}

/** The mark that says whether what is under a heading shows. */
function FoldMark(props: { readonly folded: boolean }): ReactElement {
  return (
    <span
      className={`fold-mark${props.folded ? " folded" : ""}`}
      aria-hidden="true"
    />
  );
}

/** A part of the sidebar: a heading that folds it away, and what is under it. */
function Part(props: {
  readonly part: SidebarPart;
  readonly title: string;
  readonly state: WorkspaceState;
  /** The button that adds to it. */
  readonly add?: ReactNode;
  /** What stands between the heading and the list while something is added. */
  readonly form?: ReactNode;
  readonly children: ReactNode;
}): ReactElement {
  const controller = useController();
  const { part, title } = props;
  const folded = foldedParts(props.state).has(part);
  return (
    <nav aria-label={title}>
      <h2 className="nav-heading">
        <button
          type="button"
          className="fold"
          aria-expanded={!folded}
          onClick={() => {
            controller.run(foldPart(controller.context(), part, !folded), null);
          }}
        >
          <FoldMark folded={folded} />
          {title}
        </button>
        {props.add}
      </h2>
      {props.form}
      {folded ? null : props.children}
    </nav>
  );
}

/** Add something to a part of the sidebar, and show the part if it was folded away. */
function runIn(
  controller: Controller,
  part: SidebarPart,
  commands: readonly Command[],
  label: string,
): void {
  controller.run(
    [...commands, ...foldPart(controller.context(), part, false)],
    label,
    { silent: true },
  );
}

/** Favorite projects, labels, and filters, when there are any. */
function Favorites(props: SidebarProps): ReactElement | null {
  const places = favoritesOf(props.state);
  if (places.length === 0) {
    return null;
  }
  return (
    <Part part="favorites" title="Favorites" state={props.state}>
      <ul>
        {places.map((place) => (
          <NavLink
            key={place.key}
            to={place.ref}
            current={props.current}
            label={place.label}
          />
        ))}
      </ul>
    </Part>
  );
}

/** Archived projects, folded away until opened. */
function Archived(props: SidebarProps): ReactElement | null {
  const projects = archivedProjects(props.state);
  if (projects.length === 0) {
    return null;
  }
  return (
    <details className="archived">
      <summary>Archived {String(projects.length)}</summary>
      <ul>
        {projects.map((project) => (
          <NavLink
            key={project.id}
            to={{ kind: "project", id: project.id }}
            current={props.current}
            label={project.name}
          />
        ))}
      </ul>
    </details>
  );
}

/** Projects with a button to add one. */
function Projects(props: SidebarProps): ReactElement {
  const controller = useController();
  return (
    <Part
      part="projects"
      title="Projects"
      state={props.state}
      add={
        <InlineInput
          label="New Project"
          face="+"
          className="quiet plus"
          placeholder="Project name"
          onSubmit={(name) => {
            runIn(
              controller,
              "projects",
              addProject(controller.context(), name, null),
              "Added project",
            );
          }}
        />
      }
    >
      <ul>
        {projectTree(props.state).map(({ project, depth }) => (
          <NavLink
            key={project.id}
            to={{ kind: "project", id: project.id }}
            current={props.current}
            label={project.name}
            depth={depth}
          />
        ))}
      </ul>
      <Archived {...props} />
    </Part>
  );
}

/** A button that folds or unfolds a team or folder. */
function Fold(props: {
  readonly kind: "team" | "folder";
  readonly id: string;
  readonly name: string;
  readonly collapsed: boolean;
}): ReactElement {
  const controller = useController();
  const { kind, id, name, collapsed } = props;
  return (
    <button
      type="button"
      className="fold"
      aria-expanded={!collapsed}
      aria-label={kind === "team" ? `Show What Is in ${name}` : name}
      onClick={() => {
        controller.run(toggleFold(controller.context(), kind, id), null);
      }}
    >
      <FoldMark folded={collapsed} />
      {kind === "folder" ? <span>{name}</span> : null}
    </button>
  );
}

/** Everything in a team: loose projects, folders, then its filters and labels. */
function TeamPlaces(
  props: SidebarProps & { readonly teamId: string },
): ReactElement {
  const { current } = props;
  const { loose, shelves, labels, views } = contentsOfTeam(
    props.state,
    props.teamId,
  );
  const link = (project: Project, depth: number): ReactElement => (
    <NavLink
      key={project.id}
      to={{ kind: "project", id: project.id }}
      current={current}
      label={project.name}
      depth={depth}
    />
  );
  return (
    <ul>
      {loose.map((project) => link(project, 0))}
      {shelves.map(({ folder, projects }) => (
        <li key={folder.id}>
          <Fold
            kind="folder"
            id={folder.id}
            name={folder.name}
            collapsed={folder.collapsed}
          />
          {folder.collapsed || projects.length === 0 ? null : (
            <ul>{projects.map((project) => link(project, 1))}</ul>
          )}
        </li>
      ))}
      {views.map((view) => (
        <NavLink
          key={view.id}
          to={{ kind: "saved", id: view.id }}
          current={current}
          label={view.name}
        />
      ))}
      {labels.map((label) => (
        <NavLink
          key={label.id}
          to={{ kind: "label", name: label.name }}
          current={current}
          label={`@${label.name}`}
        />
      ))}
    </ul>
  );
}

/** One team, with a button to add a project to it. */
function TeamSection(
  props: SidebarProps & { readonly team: Team },
): ReactElement {
  const controller = useController();
  const { team, state } = props;
  const to: ViewRef = { kind: "team", id: team.id };
  const active = hashOf(to) === hashOf(props.current);
  return (
    <nav aria-label={team.name}>
      <h2 className="nav-heading team-heading">
        <Fold
          kind="team"
          id={team.id}
          name={team.name}
          collapsed={team.collapsed}
        />
        <a
          href={hashOf(to)}
          className={active ? "active" : undefined}
          aria-current={active ? "page" : undefined}
        >
          {team.name}
        </a>
        {mayEdit(state, team.id) ? (
          <InlineInput
            label="New Project"
            face="+"
            className="quiet plus"
            placeholder="Project name"
            onSubmit={(name) => {
              controller.run(
                addProject(controller.context(), name, null, team.id),
                "Added project",
                { silent: true },
              );
            }}
          />
        ) : null}
      </h2>
      {team.collapsed ? null : <TeamPlaces {...props} teamId={team.id} />}
    </nav>
  );
}

/** Labels outside teams, with a button to add one. */
function Labels(props: SidebarProps): ReactElement {
  const controller = useController();
  const labels = [...props.state.label.values()]
    .filter((label) => label.deletedAt === null && isPersonal(label))
    .sort((a, b) => compareKeys(a.order, b.order));
  return (
    <Part
      part="labels"
      title="Labels"
      state={props.state}
      add={
        <InlineInput
          label="New Label"
          face="+"
          className="quiet plus"
          placeholder="Label name"
          onSubmit={(name) => {
            runIn(
              controller,
              "labels",
              addLabel(controller.context(), name.replace(/^@/, "")),
              "Added label",
            );
          }}
        />
      }
    >
      <ul>
        {labels.map((label) => (
          <NavLink
            key={label.id}
            to={{ kind: "label", name: label.name }}
            current={props.current}
            label={`@${label.name}`}
          />
        ))}
      </ul>
    </Part>
  );
}

/** Filters outside teams, with a button to write one. */
function Filters(props: SidebarProps): ReactElement {
  const controller = useController();
  const [adding, setAdding] = useState(false);
  const filters = [...props.state.view.values()]
    .filter((view) => view.deletedAt === null && isPersonal(view))
    .sort((a, b) => compareKeys(a.order, b.order));
  return (
    <Part
      part="filters"
      title="Filters"
      state={props.state}
      add={
        adding ? null : (
          <button
            type="button"
            className="quiet plus"
            aria-label="New Filter"
            title="New Filter"
            onClick={() => {
              setAdding(true);
            }}
          >
            +
          </button>
        )
      }
      form={
        adding ? (
          <NewFilter
            onSave={(commands) => {
              runIn(controller, "filters", commands, "Added filter");
            }}
            onClose={() => {
              setAdding(false);
            }}
          />
        ) : null
      }
    >
      <ul>
        {filters.map((view) => (
          <NavLink
            key={view.id}
            to={{ kind: "saved", id: view.id }}
            current={props.current}
            label={view.name}
          />
        ))}
      </ul>
    </Part>
  );
}

/** What is kept: finished tasks, what happened, templates, and the trash. */
function Library(props: SidebarProps): ReactElement {
  const places: readonly (readonly [ViewRef, string])[] = [
    [{ kind: "completed" }, "Completed"],
    [{ kind: "history", of: "all", id: "" }, "History"],
    ...(progressSettingOf(props.state)?.on === true
      ? ([[{ kind: "progress" }, "Progress"]] as const)
      : []),
    [{ kind: "templates" }, "Templates"],
    [{ kind: "trash" }, "Trash"],
  ];
  return (
    <Part part="library" title="Library" state={props.state}>
      <ul>
        {places.map(([to, label]) => (
          <NavLink key={label} to={to} current={props.current} label={label} />
        ))}
      </ul>
    </Part>
  );
}

/** The views everyone has. */
function MainPlaces(props: SidebarProps): ReactElement {
  const { state, now, current } = props;
  const inbox = resolveView(state, { kind: "builtin", id: "inbox" }, now);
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
          count={todayCount(state, now)}
        />
        <NavLink
          to={{ kind: "builtin", id: "upcoming" }}
          current={current}
          label="Upcoming"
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
      href={hashOf(props.to)}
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
  const unread = unreadNotifications(props.state).length;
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

/** Who is signed in, the version, Help, and Settings. */
function Footer(props: SidebarProps): ReactElement {
  const { current } = props;
  return (
    <div className="sidebar-footer">
      <a
        className="account"
        href={hashOf({ kind: "settings", section: "general" })}
        title="Account and settings"
      >
        {props.userName}
      </a>
      <span className="count">v{VERSION}</span>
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
  return [open, setOpen];
}

/** The sidebar; on a narrow screen a bar with a Menu button that unfolds it. */
export function Sidebar(props: SidebarProps): ReactElement {
  const [open, setOpen] = useUnfolded();
  const folding =
    (action: () => void): (() => void) =>
    () => {
      setOpen(false);
      action();
    };
  return (
    <aside className={open ? "sidebar" : "sidebar folded"}>
      <div className="brand">
        <a
          className="brand-home"
          href={homeView(props.state)}
          title="Go to your home view"
          onClick={() => {
            setOpen(false);
          }}
        >
          <Logo palette={paletteOf(lookOf(props.state).palette)} size={24} />
          <span>Waymark</span>
        </a>
        <SyncLine status={props.status} />
        <Bell {...props} />
        <button
          type="button"
          className="icon-button search"
          aria-label="Search"
          title="Search (Ctrl K)"
          aria-keyshortcuts="Control+K"
          onClick={folding(props.onSearch)}
        >
          <Icon name="search" />
        </button>
        <button
          type="button"
          className="icon-button add"
          aria-label="New Task"
          title="New Task (N)"
          aria-keyshortcuts="N"
          onClick={folding(props.onAdd)}
        >
          <Icon name="plus" />
        </button>
        <button
          type="button"
          className="quiet small menu-toggle"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
          }}
        >
          Menu
        </button>
      </div>
      <MainPlaces {...props} />
      <Favorites {...props} />
      <Projects {...props} />
      {teamsOf(props.state).map((team) => (
        <TeamSection key={team.id} {...props} team={team} />
      ))}
      <Labels {...props} />
      <Filters {...props} />
      <Library {...props} />
      <Footer {...props} />
    </aside>
  );
}
