/** @file Stand-ins for the screens and fields used now and then, which are in a file of their own. */

import type { ComponentType, ReactElement } from "react";

import { FIELD, later, LAYOUT, PAGE, type StandIn } from "./later.tsx";
import type * as lesserPanes from "./lesser-panes.ts";

/** A text as it was typed. */
function Typed(props: { readonly text: string }): ReactElement {
  return <div className="markdown plain">{props.text}</div>;
}

/** One of the parts in that file. */
function lesser<P extends object>(
  pick: (panes: typeof lesserPanes) => ComponentType<P>,
  standIn: StandIn<P> = PAGE,
): ComponentType<P> {
  return later(async () => pick(await import("./lesser-panes.ts")), standIn);
}

export const ChangesPane = lesser((panes) => panes.ChangesPane);
export const Comments = lesser((panes) => panes.Comments, FIELD);
export const FeedSettings = lesser((panes) => panes.FeedSettings, FIELD);
export const ForgotScreen = lesser((panes) => panes.ForgotScreen);
export const FromTemplate = lesser((panes) => panes.FromTemplate, LAYOUT);
export const HelpPane = lesser((panes) => panes.HelpPane);
export const HistoryPane = lesser((panes) => panes.HistoryPane);
export const ManagePane = lesser((panes) => panes.ManagePane);
export const ListItems = lesser((panes) => panes.ListItems, LAYOUT);
export const ListText = lesser((panes) => panes.ListText, LAYOUT);
export const Markdown = lesser((panes) => panes.Markdown, {
  waiting: Typed,
  missing: Typed,
});
export const ProgressPane = lesser((panes) => panes.ProgressPane);
export const RepeatField = lesser((panes) => panes.RepeatField, FIELD);
export const ResetScreen = lesser((panes) => panes.ResetScreen);
export const SettingsPane = lesser((panes) => panes.SettingsPane);
export const TemplatesPane = lesser((panes) => panes.TemplatesPane);
export const TaskTable = lesser((panes) => panes.TaskTable, LAYOUT);
export const TrashedThings = lesser((panes) => panes.TrashedThings, LAYOUT);
