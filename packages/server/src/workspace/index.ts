/** @file Public surface of the workspace feature. */

export { attach, detach } from "./fan-out.ts";
export type { ActivityDraft } from "./activity.ts";
export type { News } from "./news.ts";
export {
  WorkspaceService,
  type CommandResult,
  type Deliver,
} from "./workspace-service.ts";
