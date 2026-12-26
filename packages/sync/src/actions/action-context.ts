/** @file What the actions work with. */

import type { WorkspaceState } from "../state.ts";

/** What every command builder needs. */
export interface ActionContext {
  readonly state: WorkspaceState;
  readonly now: Date;
  readonly newId: () => string;
}
