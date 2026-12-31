/** @file Stand-ins for the screens and fields used now and then, which are in a file of their own. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import type { ReactElement } from "react";

import { Later } from "./Later.tsx";

/** A text as it was typed. */
function Typed(props: { readonly text: string }): ReactElement {
  return <div className="markdown plain">{props.text}</div>;
}

export const AuthScreen = Later.lesser((panes) => panes.AuthScreen);
export const ChangesPane = Later.lesser((panes) => panes.ChangesPane);
export const CodeScreen = Later.lesser((panes) => panes.CodeScreen);
export const Comments = Later.lesser((panes) => panes.Comments, Later.field);
export const DisplayItems = Later.lesser(
  (panes) => panes.DisplayItems,
  Later.layout,
  true,
);
export const FeedSettings = Later.lesser(
  (panes) => panes.FeedSettings,
  Later.field,
);
export const ForgotScreen = Later.lesser((panes) => panes.ForgotScreen);
export const FromTemplate = Later.lesser(
  (panes) => panes.FromTemplate,
  Later.layout,
);
export const HelpPane = Later.lesser((panes) => panes.HelpPane);
export const HistoryPane = Later.lesser((panes) => panes.HistoryPane);
export const ManagePane = Later.lesser((panes) => panes.ManagePane);
export const JoinScreen = Later.lesser((panes) => panes.JoinScreen);
export const ListText = Later.lesser((panes) => panes.ListText, Later.layout);
export const Markdown = Later.lesser((panes) => panes.Markdown, {
  waiting: Typed,
  missing: Typed,
});
export const NotificationsPane = Later.lesser(
  (panes) => panes.NotificationsPane,
);
/** Its menu has the focus itself until the items are there. */
export const MoreItems = Later.lesser(
  (panes) => panes.MoreItems,
  Later.layout,
  true,
);
export const ProgressPane = Later.lesser((panes) => panes.ProgressPane);
export const RepeatField = Later.lesser(
  (panes) => panes.RepeatField,
  Later.field,
);
export const ResetScreen = Later.lesser((panes) => panes.ResetScreen);
export const SettingsPane = Later.lesser((panes) => panes.SettingsPane);
export const Sharing = Later.lesser((panes) => panes.Sharing, Later.layout);
export const TeamFolders = Later.lesser(
  (panes) => panes.TeamFolders,
  Later.layout,
);
export const TemplatesPane = Later.lesser((panes) => panes.TemplatesPane);
export const TaskTable = Later.lesser((panes) => panes.TaskTable, Later.layout);
export const TrashedThings = Later.lesser(
  (panes) => panes.TrashedThings,
  Later.layout,
);

/* eslint-enable no-restricted-syntax -- nothing but those constants is above */
