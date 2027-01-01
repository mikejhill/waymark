/** @file Folding teams and their folders, apart from the other changes to them, which the first page does not need. */

import { EntityActions, type ActionContext, type Command } from "@waymark/sync";

/** Folds teams and folders in the sidebar. */
export class TeamFolds {
  /** Commands folding or unfolding a team or folder, for the user alone. */
  static toggle(
    context: ActionContext,
    kind: "team" | "folder",
    id: string,
  ): Command[] {
    const collapsed = context.state[kind].get(id)?.collapsed !== true;
    return [
      new EntityActions(context).update({ kind, id, changes: { collapsed } }),
    ];
  }
}
