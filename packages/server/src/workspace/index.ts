/** @file Public surface of the workspace feature. */

export { attach, detach } from "./fan-out.js";
export {
  WorkspaceService,
  type ChangeSet,
  type CommandResult,
  type Deliver,
} from "./workspace-service.js";
