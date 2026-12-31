/** @file The Share menu: its button, and the panel with who has a project. */

import { Access, type WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import { Sharing } from "./LaterPanes.tsx";
import { Menu } from "./Menu.tsx";
import type { Shareable } from "./Sharing.tsx";

/** The button that opens the panel, which says how many people have the project. */
export function ShareMenu(props: {
  readonly space: Shareable;
  readonly state: WorkspaceState;
}): ReactElement {
  const { space } = props;
  const members = new Access(props.state).membersOf(space.id);
  return (
    <Menu
      label={
        members.length === 0 ? "Share" : `Shared by ${String(members.length)}`
      }
      title={`Share ${space.name}`}
      sign="people"
      wide
    >
      {() => <Sharing space={space} members={members} />}
    </Menu>
  );
}
