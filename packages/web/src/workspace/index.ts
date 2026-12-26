/** @file Public surface of the workspace feature: views, actions, and display helpers. */

export * from "./arrange.ts";
export * from "./bulk.ts";
export * from "./calendar.ts";
export * from "./changes.ts";
export * from "./comments.ts";
export * from "./date-text.ts";
export * from "./display.ts";
export * from "./filters.ts";
export * from "./find.ts";
export * from "./field-help.ts";
export * from "./fields.ts";
export * from "./folding.ts";
export * from "./help.ts";
export * from "./help-topics.ts";
export * from "./history.ts";
export * from "./look.ts";
export * from "./manage.ts";
export * from "./markdown-edit.ts";
export * from "./markdown-text.ts";
export * from "./moves.ts";
export * from "./new-task.ts";
export * from "./ordering.ts";
export * from "./palettes.ts";
export * from "./progress.ts";
export * from "./sections.ts";
export * from "./settings.ts";
export * from "./tallies.ts";
export * from "./notifications.ts";
export * from "./people.ts";
export * from "./places.ts";
export * from "./table.ts";
export * from "./taking.ts";
export * from "./team-changes.ts";
export * from "./teams.ts";
export * from "./templates.ts";
export * from "./trash.ts";
export * from "./views.ts";
export * from "./repeats.ts";
export * from "./routes.ts";
export * from "./shortcuts.ts";
export * from "./sidebar-parts.ts";
export * from "./list-changes.ts";
export * from "./list-lines.ts";
export {
  type ActionContext,
  type AddDefaults,
  type CommentOwner,
  addComment,
  addLabel,
  addProject,
  addSection,
  addTask,
  addView,
  deleteLabel,
  describeProject,
  duplicateTask,
  editComment,
  editTaskLine,
  lineContextFor,
  localDate,
  localMinutes,
  placeAt,
  projectIdFor,
  removeComment,
  rename,
  restore,
  setArchived,
  setPriority,
  toggleComplete,
  toggleFavorite,
  trash,
  updateTask,
} from "@waymark/sync";
