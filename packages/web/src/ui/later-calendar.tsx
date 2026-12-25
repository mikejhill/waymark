/** @file Stands in for the calendar, whose file holds pickers that need the other later file themselves. */

import { later, LAYOUT } from "./later.js";

export const Calendar = later(
  async () => (await import("./calendar.js")).Calendar,
  LAYOUT,
);
