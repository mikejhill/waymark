/** @file Stands in for the calendar, whose file holds pickers that need the other later file themselves. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import { Later } from "./Later.tsx";

export const Calendar = Later.part(
  async () => (await import("./Calendar.tsx")).Calendar,
  Later.layout,
);

/* eslint-enable no-restricted-syntax -- nothing but those constants is above */
