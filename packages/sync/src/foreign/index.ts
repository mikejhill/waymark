/** @file Public surface of the foreign feature: lists from other task managers, as an archive to import. */

export { foreignArchive } from "./build.ts";
export type { ForeignFile, ForeignList, ForeignTask } from "./list.ts";
export { readForeign, type ForeignContext } from "./read.ts";
