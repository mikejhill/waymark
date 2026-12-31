/** @file Stands in for writing a filter: the sidebar's lists show it, and the other later files are made from those. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import { Later } from "./Later.tsx";

export const NewFilter = Later.part(
  async () => (await import("./NewFilter.tsx")).NewFilter,
  Later.layout,
  true,
);

/* eslint-enable no-restricted-syntax -- nothing but those constants is above */
