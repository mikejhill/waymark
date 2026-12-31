/** @file Tests for addresses that open Waymark to add a task. */

import { describe, expect, it } from "vitest";

import { QuickAddAddress } from "../src/shared/quick-add-address.ts";

describe("QuickAddAddress", () => {
  it.each(["", "?task=1", "?waymark-full-page"])("is not %j", (search) => {
    expect(QuickAddAddress.read(search)).toBeNull();
  });

  it.each([
    ["?quick-add", false],
    ["?quick-add=alone", true],
  ])("reads %s with nothing shared", (search, alone) => {
    expect(QuickAddAddress.read(search)).toStrictEqual({
      alone,
      title: "",
      description: "",
    });
  });

  it("makes a title of the first line, and a description of the rest", () => {
    const shared = new URLSearchParams({
      "shared-title": "A page",
      "shared-text": "A page\r\n\n  Read this \nhttps://x.test/",
      "shared-url": "https://x.test/",
    });
    expect(QuickAddAddress.read(`?${shared.toString()}`)).toStrictEqual({
      alone: false,
      title: "A page",
      description: "Read this\nhttps://x.test/",
    });
  });
});
