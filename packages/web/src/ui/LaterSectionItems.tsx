/** @file Stands in for what the menu of a section holds; by itself, as the headings are in the other later files too. */

/* eslint-disable no-restricted-syntax -- a component that is loaded later is a value React gives, which can only be a constant */

import { Later } from "./Later.tsx";

export const SectionItems = Later.part(
  async () => (await import("./SectionItems.tsx")).SectionItems,
  Later.layout,
);

/* eslint-enable no-restricted-syntax -- nothing but that constant is above */
