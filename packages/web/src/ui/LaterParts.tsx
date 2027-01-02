/** @file Stand-ins for the bar for selected tasks, the review of late ones, reminders, and menus, whose files hold pickers that need the other later file themselves, and for the phone app's small window. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import type { Notification } from "@waymark/core";
import type { ReactElement } from "react";

import { Later } from "./Later.tsx";

export const BulkBar = Later.part(
  async () => (await import("./BulkBar.tsx")).BulkBar,
  Later.layout,
);

export const CommandPalette = Later.part(
  async () => (await import("./CommandPalette.tsx")).CommandPalette,
  Later.layout,
  true,
);

export const OverdueReview = Later.part(
  async () => (await import("./OverdueReview.tsx")).OverdueReview,
  Later.layout,
);

export const OpenMenu = Later.part(
  async () => (await import("./OpenMenu.tsx")).OpenMenu,
  Later.layout,
  true,
);

export const PanelItems = Later.part(
  async () => (await import("./PanelItems.tsx")).PanelItems,
  Later.layout,
  true,
);

export const QuickAddScreen = Later.part(
  async () => (await import("./QuickAddScreen.tsx")).QuickAddScreen,
  Later.layout,
);

/** Nothing, for what is only a help. */
function Nothing(): null {
  return null;
}

export const UnfinishedCard = Later.part(
  async () => (await import("./UnfinishedCard.tsx")).UnfinishedCard,
  { waiting: Nothing, missing: Nothing },
  true,
);

/** A reminder without its buttons, so that it is told even if their file cannot be had. */
function PlainReminder(props: { readonly latest: Notification }): ReactElement {
  return (
    <div className="reminder-alert" role="alert">
      <a href="#/notifications">{props.latest.title}</a>
    </div>
  );
}

export const ReminderCard = Later.part(
  async () => (await import("./ReminderCard.tsx")).ReminderCard,
  { waiting: PlainReminder, missing: PlainReminder },
  true,
);

export const ShortcutsList = Later.part(
  async () => (await import("./ShortcutsList.tsx")).ShortcutsList,
  Later.layout,
  true,
);

/* eslint-enable no-restricted-syntax -- nothing but those constants is above */
