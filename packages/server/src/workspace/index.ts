/** @file Public surface of the workspace feature. */

export { attach, detach } from "./fan-out.js";
export type { ActivityDraft } from "./activity.js";
export type { News } from "./news.js";
export {
  WorkspaceService,
  type ChangeSet,
  type CommandResult,
  type Deliver,
  type Watch,
} from "./workspace-service.js";
