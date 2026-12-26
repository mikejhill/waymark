/** @file The time zone of the device the app runs on. */

/** The time zone of this device. */
export class DeviceTime {
  /** This device's time zone name. */
  static zone(): string {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone;
  }
}
