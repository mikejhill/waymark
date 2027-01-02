/** @file Public surface of the workspace feature: views, actions, and display helpers. */

export {
  type AddLines,
  type AddPlace,
  type AddSpot,
  AddPlaces,
} from "./add-places.ts";
export { type ApiPlace, AgentSetup } from "./agent-setup.ts";
export {
  type DisplayOptions,
  DEFAULT_DISPLAY,
  Displays,
  Arranger,
} from "./arrange.ts";
export { type BulkResult, BulkActions } from "./bulk.ts";
export {
  type CalendarSpan,
  type CalendarBlock,
  type CalendarDay,
  type CalendarTray,
  CalendarPages,
  CalendarActions,
} from "./calendar.ts";
export { type Release, Changelog } from "./changes.ts";
export { Attachments, CommentLists, ReactionActions } from "./comments.ts";
export { CompletedTasks } from "./completed-tasks.ts";
export {
  type DateFormat,
  DayNames,
  DateText,
  DateFormats,
} from "./date-text.ts";
export { TaskLines } from "./display.ts";
export { DropActions } from "./drop-actions.ts";
export { type TaskField, FieldTips } from "./field-help.ts";
export { type DateChange, FieldActions, FieldChoices } from "./fields.ts";
export {
  type QueryProblem,
  type FilterResult,
  FilterActions,
} from "./filters.ts";
export { FindText } from "./find-text.ts";
export { type FoundGroup, type FindRequest, Finder } from "./find.ts";
export { FindKeys } from "./find-keys.ts";
export { type FindCommand, type Findable, Findables } from "./findables.ts";
export { FocusActions, FocusLists } from "./focus.ts";
export { Folds, FoldActions } from "./folding.ts";
export { HelpTopics } from "./help-topics.ts";
export { SyntaxGuide } from "./help.ts";
export { type HistoryLine, HistoryText } from "./history.ts";
export { type LineText, LineParts } from "./line-parts.ts";
export {
  type ReadLine,
  type PickedLine,
  type Wording,
  LinePicks,
} from "./line-picks.ts";
export { LineSettling } from "./line-settling.ts";
export { type ListChange, ListChanges } from "./list-changes.ts";
export { type ListEntry, ListEntries } from "./list-entries.ts";
export { type LineProblem, ListMarkup } from "./list-lines.ts";
export { type ListTarget, type ListEdit } from "./list-plan.ts";
export { type Theme, type Look, Looks } from "./look.ts";
export { type ManagedPlace, ManagedPlaces } from "./manage.ts";
export { MarkdownMarks } from "./markdown-edit.ts";
export { MarkdownLists } from "./markdown-lists.ts";
export { PlainMarkdown } from "./markdown-text.ts";
export { MoveActions } from "./moves.ts";
export { type Picks, NewTasks } from "./new-task.ts";
export { NotificationChanges } from "./notification-changes.ts";
export { NotificationLists } from "./notifications.ts";
export { OrderActions } from "./order-actions.ts";
export { type ArrangedKind, Ordering } from "./ordering.ts";
export { OverdueActions, OverdueLists } from "./overdue.ts";
export { type PaletteToken, type Palette, Palettes } from "./palettes.ts";
export { People } from "./people.ts";
export { Deletions } from "./deletions.ts";
export { ProjectColors } from "./project-colors.ts";
export { type PlaceChange, PlaceActions } from "./place-actions.ts";
export { Places } from "./places.ts";
export {
  ProgressActions,
  type ProjectProgress,
  ProgressCounts,
} from "./progress.ts";
export { RepeatText } from "./repeat-text.ts";
export { RepeatRules } from "./repeats.ts";
export { Routes } from "./routes.ts";
export { SectionActions } from "./sections.ts";
export {
  type Pace,
  type SwipeAction,
  Preferences,
  SettingActions,
} from "./settings.ts";
export { ShortcutList } from "./shortcut-list.ts";
export {
  type KeyedField,
  type ShortcutAction,
  RedoKey,
  Shortcuts,
} from "./shortcuts.ts";
export {
  type SidebarPart,
  SidebarParts,
  SidebarActions,
} from "./sidebar-parts.ts";
export { PastDays } from "./past-days.ts";
export { Starters } from "./starters.ts";
export { TableColumns } from "./table.ts";
export { Taking } from "./taking.ts";
export { Branches } from "./branches.ts";
export { Tallies } from "./tallies.ts";
export { ProjectPlaces, TeamActions } from "./team-changes.ts";
export { TeamFolds } from "./team-folds.ts";
export { Teams } from "./teams.ts";
export { TemplateActions } from "./template-actions.ts";
export { TemplateText } from "./template-text.ts";
export { TemplateLists } from "./templates.ts";
export { type Selection, type TextChange } from "./text-lines.ts";
export { type ThingKind, type TrashedThing, TrashContents } from "./trash.ts";
export { ViewContents } from "./view-contents.ts";
export { ViewResolver } from "./view-resolver.ts";
export {
  type RecordRef,
  type SettingsSection,
  type ViewRef,
  type TaskNode,
  type TaskGroup,
  type ResolvedView,
  Views,
} from "./views.ts";
export {
  type ActionContext,
  type AddDefaults,
  type CommentOwner,
  CommentActions,
  LabelNames,
  ProjectActions,
  TaskActions,
  TaskLineActions,
  EntityActions,
  LabelActions,
  ReadingContexts,
  Placing,
  Destinations,
} from "@waymark/sync";
