/** @file Going to a team that was just made. */

import type { Command } from "@waymark/sync";

import type { Controller } from "./Controller.tsx";

/** The team that was just added. */
export class AddedTeam {
  /** Go to the team that some commands just created. */
  static open(controller: Controller, commands: readonly Command[]): void {
    for (const command of commands) {
      if (command.type === "put" && command.target.kind === "team") {
        controller.navigate({ kind: "team", id: command.target.value.id });
      }
    }
  }
}
