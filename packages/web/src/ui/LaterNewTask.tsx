/** @file Stand-ins for what is around the line of a new task: its fields, and the lines of its sub-tasks. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import { Later } from "./Later.tsx";

export const NewTaskFields = Later.part(
  async () => (await import("./NewTaskFields.tsx")).NewTaskFields,
  Later.layout,
  true,
);

export const NewSubTasks = Later.part(
  async () => (await import("./NewSubTasks.tsx")).NewSubTasks,
  Later.layout,
  true,
);

/* eslint-enable no-restricted-syntax -- nothing but those constants is above */
