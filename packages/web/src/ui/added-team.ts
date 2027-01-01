/** @file Making a team, and going to it. */

import type { Command } from "@waymark/sync";

import { TeamActions } from "../workspace/index.ts";
import type { Controller } from "./Controller.tsx";

/** The team that was just added. */
export class AddedTeam {
  /** Make a team that still needs a name, and go to it. */
  static make(controller: Controller): void {
    const added = new TeamActions(controller.context()).addTeam("New Team");
    if (controller.run(added, "Added a team. Press its name to rename it.")) {
      AddedTeam.open(controller, added);
    }
  }

  /** Go to the team that some commands just created. */
  static open(controller: Controller, commands: readonly Command[]): void {
    for (const command of commands) {
      if (command.type === "put" && command.target.kind === "team") {
        controller.navigate({ kind: "team", id: command.target.value.id });
      }
    }
  }
}
