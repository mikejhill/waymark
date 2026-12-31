/** @file Stand-ins for the bar for selected tasks, the review of late ones, and menus: their files hold pickers that need the other later file themselves. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import { Later, type StandIn } from "./Later.tsx";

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

export const ShortcutsList = Later.part(
  async () => (await import("./ShortcutsList.tsx")).ShortcutsList,
  Later.layout,
  true,
);

const nothing: StandIn<object> = { waiting: () => <></>, missing: () => <></> };

export const SpeakButton = Later.part(
  async () => (await import("./SpeakButton.tsx")).SpeakButton,
  nothing,
);

export const Speaking = Later.part(
  async () => (await import("./Speaking.tsx")).Speaking,
  Later.layout,
);

/* eslint-enable no-restricted-syntax -- nothing but those constants is above */
