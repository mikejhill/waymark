/** @file Public API of the Waymark sync protocol. */

export {
  checkAccess,
  membersOf,
  membersOfSpace,
  projectOf,
  personalFields,
  roleOf,
  sameExcept,
  signCommand,
  spaceOf,
} from "./access.ts";
export * from "./actions/index.ts";
export * from "./foreign/index.ts";
export { applyCommand, holdsLive, type Applied } from "./apply.ts";
export { doneOf, undoCommands, type Done, type UndoContext } from "./undo.ts";
export {
  ARCHIVE_VERSION,
  archiveEntities,
  archiveSchema,
  planImport,
  type Archive,
  type ImportPlan,
} from "./archive.ts";
export {
  commandSchema,
  decodeCommand,
  occurrenceOf,
  type Command,
  type CommandType,
  type PutTarget,
  type UpdateTarget,
} from "./commands.ts";
export { isActiveTask, isMine, planFor, type DailyPlan } from "./plan.ts";
export { CommandError, type CommandErrorCode } from "./errors.ts";
export {
  dueSchema,
  folderSchema,
  labelSchema,
  memberSchema,
  projectSchema,
  recurrenceSchema,
  sectionSchema,
  taskSchema,
  teamSchema,
  templateSchema,
  viewSchema,
  attachmentSchema,
  commentSchema,
  notificationSchema,
  displaySchema,
  settingSchema,
} from "./schemas.ts";
export {
  ENTITY_KINDS,
  emptyState,
  inboxOf,
  withChange,
  type Change,
  type Entity,
  type EntityKind,
  type EntityMap,
  type WorkspaceState,
} from "./state.ts";
export {
  MAX_PROJECT_DEPTH,
  MAX_TASK_DEPTH,
  validateChanges,
} from "./validate.ts";
export {
  dateFormatOf,
  NAMED_DATE_FORMATS,
  type NamedDateFormat,
  autoReminderOf,
  dailyPlanOf,
  mutedNewsOf,
  emailOf,
  DEFAULT_AUTO_REMINDER,
  NO_AUTO_REMINDER,
  timeZoneNameOf,
  timeZoneOf,
  weekStartOf,
  progressSettingOf,
  type ProgressSetting,
} from "./settings.ts";
