/** @file Public surface of the grammar feature. */

export {
  parseDate,
  parseDateTime,
  parseTime as parseTimePhrase,
  type DateContext,
  type DateTimeValue,
  type TimeValue,
} from "./date-phrase.js";
export {
  escapeTitle,
  formatDateText,
  formatDue,
  formatDuration,
  formatRecurrence,
  formatReminder,
  formatTaskLine,
  recurrencePhrase,
  type DateWording,
  type LineFields,
} from "./format.js";
export { parseRecurrence, type RecurrenceValue } from "./recurrence-phrase.js";
export {
  parseTaskLine,
  type LineContext,
  type LineToken,
  type NameContext,
  type TaskDraft,
  type TokenKind,
} from "./task-line.js";
export {
  offsetsAfterEdit,
  suggestionsAt,
  withSuggestion,
  type LineEdit,
  type SuggestedKind,
  type Suggestions,
} from "./suggest.js";
export { splitWords, type Match, type Word } from "./words.js";
