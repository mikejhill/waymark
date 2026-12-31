/** @file The buttons in a view's header: Share and Display, with everything used less often under More. */

import type { Project } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import {
  Routes,
  type DisplayOptions,
  type ViewRef,
} from "../workspace/index.ts";
import type { DisplayItemsProps } from "./DisplayItems.tsx";
import { DisplayItems, MoreItems } from "./LaterPanes.tsx";
import { Menu } from "./Menu.tsx";
import { MoreChoices } from "./more-choices.ts";
import { ShareMenu } from "./ShareMenu.tsx";

/** Header button settings. */
export interface ViewActionsProps {
  readonly viewRef: ViewRef;
  /** Where display options are saved, or null when the view cannot save them. */
  readonly viewKey: string | null;
  readonly display: DisplayOptions;
  readonly state: WorkspaceState;
  /** The project the view lists: a project of its own, or the Inbox. */
  readonly project: Project | null;
  readonly onEditText: () => void;
  readonly onTemplate: () => void;
}

/** The More button, absent when there is nothing under it. */
function MoreMenu(props: ViewActionsProps): ReactElement | null {
  return MoreChoices.hasAny(props) ? (
    <Menu label="More" title="More" name="more" sign="dots">
      {(close) => <MoreItems {...props} close={close} />}
    </Menu>
  ) : null;
}

/** Share a team, or a project outside teams. */
function Sharing(props: ViewActionsProps): ReactElement | null {
  const { viewRef, state, project } = props;
  if (viewRef.kind === "team") {
    const team = state.team.get(viewRef.id);
    return team === undefined ? null : (
      <ShareMenu
        space={{ kind: "team", id: team.id, name: team.name }}
        state={state}
      />
    );
  }
  return project === null ||
    project.isInbox ||
    (project.teamId ?? null) !== null ? null : (
    <ShareMenu
      space={{ kind: "project", id: project.id, name: project.name }}
      state={state}
    />
  );
}

/** The Display button. */
function DisplayMenu(props: DisplayItemsProps): ReactElement {
  return (
    <Menu label="Display" title="Display Options" name="display" sign="gear">
      {() => <DisplayItems {...props} />}
    </Menu>
  );
}

/** The buttons in a view's header. */
export function ViewActions(props: ViewActionsProps): ReactElement {
  return (
    <div className="view-actions">
      <Sharing {...props} />
      {props.viewKey === null ? null : (
        <DisplayMenu viewKey={props.viewKey} options={props.display} />
      )}
      {/* A menu left open does not follow the reader to another view. */}
      <MoreMenu key={Routes.hashOf(props.viewRef)} {...props} />
    </div>
  );
}
