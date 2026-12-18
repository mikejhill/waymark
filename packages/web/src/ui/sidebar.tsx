/** @file The sidebar: built-in views, projects, labels, saved views, trash, and sync status. */

import type { ReactElement } from "react";

import { compareKeys, type Project, type Team } from "@waymark/core";
import { progressSettingOf, type WorkspaceState } from "@waymark/sync";

import type { SyncStatus } from "../sync/index.js";
import {
  addLabel,
  addProject,
  archivedProjects,
  contentsOfTeam,
  favoritesOf,
  hashOf,
  mayEdit,
  resolveView,
  teamsOf,
  todayCount,
  toggleFold,
  unreadNotifications,
  type ViewRef,
} from "../workspace/index.js";
import { useController } from "./controller.js";
import { InlineInput } from "./inline-input.js";
import { useTheme, type Theme } from "./theme.js";

/** Sidebar settings. */
export interface SidebarProps {
  readonly state: WorkspaceState;
  readonly status: SyncStatus;
  readonly current: ViewRef;
  readonly now: Date;
  readonly userName: string;
  readonly onPeople: () => void;
  readonly onData: () => void;
  readonly onSearch: () => void;
  readonly onNotifications: () => void;
  readonly onSignOut: () => void;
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

/** The status line at the bottom of the sidebar (P3: honest about sync). */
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
      className={`sync sync-${status.state}`}
      title={status.message ?? text[status.state]}
      role="status"
    >
      <span className="dot" aria-hidden="true" />
      {text[status.state]}
    </p>
  );
}

/** Favorite projects, labels, and views, when there are any. */
function Favorites(props: SidebarProps): ReactElement | null {
  const places = favoritesOf(props.state);
  if (places.length === 0) {
    return null;
  }
  return (
    <nav aria-label="Favorites">
      <h2 className="nav-heading">Favorites</h2>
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
    </nav>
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

const THEME_NAMES: Readonly<Record<Theme, string>> = {
  system: "System",
  light: "Light",
  dark: "Dark",
};

/** A button that steps through the themes. */
function ThemeButton(): ReactElement {
  const { theme, next, setTheme } = useTheme();
  return (
    <button
      type="button"
      className="quiet small"
      title={`Switch to the ${THEME_NAMES[next].toLowerCase()} theme`}
      onClick={() => {
        setTheme(next);
      }}
    >
      Theme: {THEME_NAMES[theme]}
    </button>
  );
}

/** Projects with a button to add one. */
function Projects(props: SidebarProps): ReactElement {
  const controller = useController();
  return (
    <nav aria-label="Projects">
      <h2 className="nav-heading">
        Projects
        <InlineInput
          label="+"
          className="quiet small"
          placeholder="Project name"
          onSubmit={(name) => {
            controller.run(
              addProject(controller.context(), name, null),
              "Added project",
              { silent: true },
            );
          }}
        />
      </h2>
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
    </nav>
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
      <span aria-hidden="true">{collapsed ? "▸" : "▾"}</span>
      {kind === "folder" ? <span>{name}</span> : null}
    </button>
  );
}

/** Everything in a team: loose projects, folders, then its views and labels. */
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
            label="+"
            className="quiet small"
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

/** Labels and saved views outside teams. */
function LabelsAndViews(props: SidebarProps): ReactElement {
  const controller = useController();
  const labels = [...props.state.label.values()]
    .filter((label) => label.deletedAt === null && isPersonal(label))
    .sort((a, b) => compareKeys(a.order, b.order));
  const views = [...props.state.view.values()]
    .filter((view) => view.deletedAt === null && isPersonal(view))
    .sort((a, b) => compareKeys(a.order, b.order));
  return (
    <>
      <nav aria-label="Views">
        <h2 className="nav-heading">Views</h2>
        <ul>
          {views.map((view) => (
            <NavLink
              key={view.id}
              to={{ kind: "saved", id: view.id }}
              current={props.current}
              label={view.name}
            />
          ))}
        </ul>
      </nav>
      <nav aria-label="Labels">
        <h2 className="nav-heading">
          Labels
          <InlineInput
            label="+"
            className="quiet small"
            placeholder="Label name"
            onSubmit={(name) => {
              controller.run(
                addLabel(controller.context(), name.replace(/^@/, "")),
                "Added label",
                { silent: true },
              );
            }}
          />
        </h2>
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
      </nav>
    </>
  );
}

/** The sidebar. */
export function Sidebar(props: SidebarProps): ReactElement {
  const inbox = resolveView(
    props.state,
    { kind: "builtin", id: "inbox" },
    props.now,
  );
  const unread = unreadNotifications(props.state).length;
  return (
    <aside className="sidebar">
      <div className="brand">
        <img src="/icon.svg" alt="" width={24} height={24} />
        <span>Waymark</span>
      </div>
      <button type="button" className="search" onClick={props.onSearch}>
        Search or Run a Command <kbd>Ctrl K</kbd>
      </button>
      <nav aria-label="Main">
        <ul>
          <NavLink
            to={{ kind: "builtin", id: "inbox" }}
            current={props.current}
            label="Inbox"
            count={inbox.count}
          />
          <NavLink
            to={{ kind: "builtin", id: "today" }}
            current={props.current}
            label="Today"
            count={todayCount(props.state, props.now)}
          />
          <NavLink
            to={{ kind: "builtin", id: "upcoming" }}
            current={props.current}
            label="Upcoming"
          />
          <li>
            <button
              type="button"
              className="nav-link"
              onClick={props.onNotifications}
            >
              <span>Notifications</span>
              {unread === 0 ? null : (
                <span className="count unread-count">{String(unread)}</span>
              )}
            </button>
          </li>
        </ul>
      </nav>
      <Favorites {...props} />
      <Projects {...props} />
      {teamsOf(props.state).map((team) => (
        <TeamSection key={team.id} {...props} team={team} />
      ))}
      <LabelsAndViews {...props} />
      <div className="sidebar-footer">
        <ul>
          <NavLink
            to={{ kind: "completed" }}
            current={props.current}
            label="Completed"
          />
          <NavLink
            to={{ kind: "history", of: "all", id: "" }}
            current={props.current}
            label="History"
          />
          <NavLink
            to={{ kind: "templates" }}
            current={props.current}
            label="Templates"
          />
          <NavLink
            to={{ kind: "integrations" }}
            current={props.current}
            label="Integrations"
          />
          {progressSettingOf(props.state)?.on === true ? (
            <NavLink
              to={{ kind: "progress" }}
              current={props.current}
              label="Progress"
            />
          ) : null}
          <NavLink
            to={{ kind: "trash" }}
            current={props.current}
            label="Trash"
          />
        </ul>
        <SyncLine status={props.status} />
        <ThemeButton />
        <div className="user">
          <button
            type="button"
            className="quiet small"
            title="People on this server"
            onClick={props.onPeople}
          >
            {props.userName}
          </button>
          <button
            type="button"
            className="quiet small"
            title="Export, import, and backups"
            onClick={props.onData}
          >
            Your Data
          </button>
          <button
            type="button"
            className="quiet small"
            onClick={props.onSignOut}
          >
            Sign Out
          </button>
        </div>
      </div>
    </aside>
  );
}
