/** @file Tests for the speed of animations on a page. */

import { afterEach, describe, expect, it, vi } from "vitest";

import { Motion } from "../../src/ui/motion.ts";

describe("Motion", () => {
  afterEach(() => {
    const { dataset, style } = document.documentElement;
    delete dataset["motion"];
    style.removeProperty("--pace");
  });

  it("takes the usual time until a speed is shown", () => {
    expect(Motion.time(300)).toBe(300);
  });

  it.each([
    ["slow", 450],
    ["on", 300],
    ["fast", 150],
    ["fastest", 75],
    ["off", 0],
  ] as const)("takes its own time at the speed %s", (pace, time) => {
    Motion.show(pace);
    expect(Motion.time(300)).toBe(time);
  });

  it("keeps still when animations are off", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: false }));
    Motion.show("fastest");
    expect(Motion.isStill()).toBe(false);
    Motion.show("off");
    expect(Motion.isStill()).toBe(true);
  });

  it("keeps still at every speed on a device that wants no movement", () => {
    vi.stubGlobal("matchMedia", () => ({ matches: true }));
    Motion.show("slow");
    expect(Motion.isStill()).toBe(true);
  });
});
