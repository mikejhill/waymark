/** @file How fast things move on this page. */

import type { Pace } from "../workspace/index.ts";

/** The speed of animations on the page, for the stylesheet and for what moves by script. */
export class Motion {
  /** How long each speed takes, as a part of the usual time. Nothing moves when they are off. */
  static readonly #parts: Readonly<Record<Pace, number>> = {
    off: 0,
    slow: 1.5,
    on: 1,
    fast: 0.5,
    fastest: 0.25,
  };

  /** Let everything on the page move at a speed. */
  static show(pace: Pace): void {
    const { dataset, style } = document.documentElement;
    dataset["motion"] = pace;
    style.setProperty("--pace", String(Motion.#parts[pace]));
  }

  /** Whether the reader wants no movement, in Waymark or on the whole device. */
  static isStill(): boolean {
    return (
      document.documentElement.dataset["motion"] === "off" ||
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  /** How long something takes that usually takes this many milliseconds. */
  static time(usual: number): number {
    const pace = document.documentElement.style.getPropertyValue("--pace");
    return usual * (pace === "" ? 1 : Number(pace));
  }
}
