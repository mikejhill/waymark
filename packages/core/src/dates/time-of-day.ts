/** @file Times of day as minutes since midnight, and their `HH:MM` text form. */

import { ValidationError } from "../shared/errors.ts";

/** Times of day as minutes since midnight, and their text. */
export class TimeOfDay {
  static readonly #hhMm = /^([01]\d|2[0-3]):([0-5]\d)$/;

  /**
   * Parse `HH:MM` (24-hour) into minutes since midnight.
   * @throws ValidationError when the text is not a valid time.
   */
  static parse(text: string): number {
    const match = TimeOfDay.#hhMm.exec(text);
    if (match === null) {
      throw new ValidationError(`"${text}" is not an HH:MM time`);
    }
    return Number(match[1]) * 60 + Number(match[2]);
  }

  /** Format minutes since midnight as `HH:MM`. */
  static format(minutes: number): string {
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
  }

  /** Format minutes since midnight for people: `9am`, `9:30pm`, `noon`. */
  static formatShort(minutes: number): string {
    if (minutes === 12 * 60) {
      return "noon";
    }
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    const suffix = hours < 12 ? "am" : "pm";
    const hour12 = hours % 12 === 0 ? 12 : hours % 12;
    return rest === 0
      ? `${String(hour12)}${suffix}`
      : `${String(hour12)}:${String(rest).padStart(2, "0")}${suffix}`;
  }
}
