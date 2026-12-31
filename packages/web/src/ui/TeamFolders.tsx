/** @file The folders of a team, on its page. */

import type { WorkspaceState } from "@waymark/sync";
import type { ReactElement } from "react";

import { EntityActions, People, Teams } from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DeleteItem } from "./DeleteItem.tsx";
import { InlineInput } from "./InlineInput.tsx";

/** A team's folders, to rename or delete. */
export function TeamFolders(props: {
  readonly teamId: string;
  readonly state: WorkspaceState;
}): ReactElement | null {
  const controller = useController();
  const { shelves } = new Teams(props.state).contentsOf(props.teamId);
  if (shelves.length === 0 || !new People(props.state).mayEdit(props.teamId)) {
    return null;
  }
  return (
    <ul className="team-folders" aria-label="Folders">
      {shelves.map(({ folder, projects }) => (
        <li key={folder.id}>
          <span>{folder.name}</span>
          <span className="count">{String(projects.length)}</span>
          <InlineInput
            label={`Rename ${folder.name}`}
            className="quiet small"
            placeholder="Folder name"
            initial={folder.name}
            onSubmit={(text) => {
              controller.run(
                new EntityActions(controller.context()).rename(
                  "folder",
                  folder.id,
                  text,
                ),
                "Renamed folder",
              );
            }}
          />
          <DeleteItem
            label={`Delete ${folder.name}`}
            name={folder.name}
            id={folder.id}
            className="quiet small"
            effect="Its projects stay in the team."
            commands={() => []}
            onDelete={() => {
              controller.run(
                new EntityActions(controller.context()).trash(
                  "folder",
                  folder.id,
                ),
                `Deleted ${folder.name}; its projects are still in the team`,
              );
            }}
          />
        </li>
      ))}
    </ul>
  );
}
