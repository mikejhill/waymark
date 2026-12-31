/** @file Stands in for the bar for selected tasks, whose file holds pickers that need the other later file themselves. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import { Later } from "./Later.tsx";

export const BulkBar = Later.part(
  async () => (await import("./BulkBar.tsx")).BulkBar,
  Later.layout,
);

/* eslint-enable no-restricted-syntax -- nothing but that constant is above */
