/** @file Public surface of the outline feature: lists as rows, for templates and CSV files. */

export {
  readCells,
  readCsv,
  writeCsv,
  type CsvTask,
  type CsvTable,
} from "./csv.js";
export {
  templateContext,
  templateLine,
  templateRows,
  type OutlineRow,
} from "./outline.js";
