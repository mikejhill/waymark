/** @file What the menu of a section holds. */

import type { WorkspaceState } from "@waymark/sync";
import { type ReactElement } from "react";

import {
  EntityActions,
  ProjectActions,
  SectionActions,
  ViewContents,
} from "../workspace/index.ts";
import { useController } from "./Controller.tsx";
import { DeleteItem } from "./DeleteItem.tsx";
import { Headings } from "./headings.ts";
import { InlineInput } from "./InlineInput.tsx";

/** What can be done with a section. */
export function SectionItems(props: {
  readonly id: string;
  readonly state: WorkspaceState;
  readonly close: () => void;
}): ReactElement | null {
  const controller = useController();
  const { id, state, close } = props;
  const section = state.section.get(id);
  if (
    section === undefined ||
    !new ViewContents(state).areTakenBy(section.projectId)
  ) {
    return null;
  }
  const steps = ([-1, 1] as const)
    .map((step) => ({
      text: step === -1 ? "Move up" : "Move down",
      commands: new SectionActions(controller.context()).move(id, step),
    }))
    .filter(({ commands }) => commands.length > 0);
  return (
    <>
      <div className="menu-part">
        <InlineInput
          label="Rename"
          className="menu-item"
          placeholder="Section name"
          inUse
          initial={section.name}
          onSubmit={(name) => {
            controller.run(
              new EntityActions(controller.context()).rename(
                "section",
                id,
                name,
              ),
              "Renamed section",
            );
            close();
          }}
        />
        {steps.map(({ text, commands }) => (
          <button
            key={text}
            type="button"
            className="menu-item"
            onClick={() => {
              controller.run(commands, `Moved ${section.name}`, {
                silent: true,
              });
              close();
            }}
          >
            {text}
          </button>
        ))}
        <InlineInput
          label="Add section"
          className="menu-item"
          placeholder="Section name"
          onSubmit={(name) => {
            controller.run(
              new ProjectActions(controller.context()).addSection(
                section.projectId,
                name,
              ),
              "Added section",
            );
            close();
          }}
        />
      </div>
      <div className="menu-part">
        <DeleteItem
          label="Delete section"
          name={section.name}
          id={id}
          commands={() =>
            new EntityActions(controller.context()).trash("section", id)
          }
          onKeep={close}
          onDelete={(byKeys) => {
            if (byKeys) {
              Headings.landBeside(id);
            }
            controller.run(
              new EntityActions(controller.context()).trash("section", id),
              `Deleted ${section.name}`,
            );
            close();
          }}
        />
      </div>
    </>
  );
}
