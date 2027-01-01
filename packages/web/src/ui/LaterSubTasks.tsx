/** @file Stands in for the lines of a new task's sub-tasks, which most new tasks do without. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import { Later } from "./Later.tsx";

export const NewSubTasks = Later.part(
  async () => (await import("./NewSubTasks.tsx")).NewSubTasks,
  Later.layout,
  true,
);

/* eslint-enable no-restricted-syntax -- nothing but those constants is above */
