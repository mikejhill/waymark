/** @file Public surface of the foreign feature: lists from other task managers, as an archive to import. */

export { foreignArchive } from "./build.js";
export type { ForeignFile, ForeignList, ForeignTask } from "./list.js";
export { readForeign, type ForeignContext } from "./read.js";
