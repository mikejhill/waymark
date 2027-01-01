/** @file Stand-ins for the screens and fields used now and then, which are in a file of their own. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import type { ComponentType, ReactElement } from "react";

import { Later, type StandIn } from "./Later.tsx";
import type * as lesserPanes from "./lesser-panes.ts";

/** A text as it was typed. */
function Typed(props: { readonly text: string }): ReactElement {
  return <div className="markdown plain">{props.text}</div>;
}

/** Makes stand-ins for the parts of that file. */
class Lesser {
  /** One of the parts, as `Later.part` has them. */
  static part<P extends object>(
    pick: (panes: typeof lesserPanes) => ComponentType<P>,
    standIn: StandIn<P> = Later.page,
    isSoon = false,
  ): ComponentType<P> {
    return Later.part(
      async () => pick(await import("./lesser-panes.ts")),
      standIn,
      isSoon,
    );
  }
}

export const AttachedFiles = Lesser.part(
  (panes) => panes.AttachedFiles,
  Later.field,
);
export const AuthScreen = Lesser.part((panes) => panes.AuthScreen);
export const ChangesPane = Lesser.part((panes) => panes.ChangesPane);
export const CodeScreen = Lesser.part((panes) => panes.CodeScreen);
export const Comments = Lesser.part((panes) => panes.Comments, Later.field);
/** It takes the focus when its card opens, and so do the reminders. */
export const DatePicker = Lesser.part(
  (panes) => panes.DatePicker,
  Later.field,
  true,
);
export const DisplayItems = Lesser.part(
  (panes) => panes.DisplayItems,
  Later.layout,
  true,
);
export const FeedSettings = Lesser.part(
  (panes) => panes.FeedSettings,
  Later.field,
);
export const FocusOffer = Lesser.part((panes) => panes.FocusOffer, {
  waiting: () => <></>,
  missing: () => <></>,
});
export const ForgotScreen = Lesser.part((panes) => panes.ForgotScreen);
export const FromTemplate = Lesser.part(
  (panes) => panes.FromTemplate,
  Later.layout,
);
export const HelpPane = Lesser.part((panes) => panes.HelpPane);
export const HistoryPane = Lesser.part((panes) => panes.HistoryPane);
export const ManagePane = Lesser.part((panes) => panes.ManagePane);
export const JoinScreen = Lesser.part((panes) => panes.JoinScreen);
export const ListText = Lesser.part((panes) => panes.ListText, Later.layout);
export const Markdown = Lesser.part((panes) => panes.Markdown, {
  waiting: Typed,
  missing: Typed,
});
export const NotificationsPane = Lesser.part(
  (panes) => panes.NotificationsPane,
);
/** Its menu has the focus itself until the items are there. */
export const MoreItems = Lesser.part(
  (panes) => panes.MoreItems,
  Later.layout,
  true,
);
export const ProgressPane = Lesser.part((panes) => panes.ProgressPane);
export const ReminderPicker = Lesser.part(
  (panes) => panes.ReminderPicker,
  Later.field,
  true,
);
export const ResetScreen = Lesser.part((panes) => panes.ResetScreen);
export const SectionItems = Lesser.part(
  (panes) => panes.SectionItems,
  Later.layout,
  true,
);
export const SettingsPane = Lesser.part((panes) => panes.SettingsPane);
export const Sharing = Lesser.part((panes) => panes.Sharing, Later.layout);
export const TeamFolders = Lesser.part(
  (panes) => panes.TeamFolders,
  Later.layout,
);
export const TemplatesPane = Lesser.part((panes) => panes.TemplatesPane);
export const TaskTable = Lesser.part((panes) => panes.TaskTable, Later.layout);
export const TrashedThings = Lesser.part(
  (panes) => panes.TrashedThings,
  Later.layout,
);

/* eslint-enable no-restricted-syntax -- nothing but those constants is above */
