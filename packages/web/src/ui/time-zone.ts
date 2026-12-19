/** @file The time zone of the device the app runs on. */

/** This device's time zone name. */
export function deviceTimeZone(): string {
  return new Intl.DateTimeFormat().resolvedOptions().timeZone;
}
