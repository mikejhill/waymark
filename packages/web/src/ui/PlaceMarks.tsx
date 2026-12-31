/** @file The signs in front of a project and a priority, painted so that the eye finds them. */

import type { Priority } from "@waymark/core";
import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import { ProjectColors, type TaskGroup } from "../workspace/index.ts";
import { Icon } from "./Icons.tsx";

/** A project's folder in its color, or the Inbox's tray. */
export function ProjectMark(props: {
  readonly id: string;
  readonly state: WorkspaceState;
}): ReactElement {
  const { id, state } = props;
  const hue = new ProjectColors(state).hueOf(id);
  return (
    <span
      className={hue === undefined ? "mark" : "mark hue"}
      style={{ "--hue": hue }}
    >
      <Icon
        name={state.project.get(id)?.isInbox === true ? "inbox" : "folder"}
      />
    </span>
  );
}

/** What stands in front of a heading: a project's folder, or the flag of a priority; nothing for other groups. */
export function GroupMark(props: {
  readonly group: TaskGroup;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const { projectId, drop } = props.group;
  if (projectId !== undefined) {
    return <ProjectMark id={projectId} state={props.state} />;
  }
  return drop?.kind === "priority" ? (
    <PriorityMark priority={drop.priority} />
  ) : null;
}

/** The flag of a priority, in its paint. */
function PriorityMark(props: { readonly priority: Priority }): ReactElement {
  return (
    <span className={`mark paint-${String(props.priority)}`}>
      <Icon name="flag" />
    </span>
  );
}
