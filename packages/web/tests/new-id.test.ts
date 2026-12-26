/** @file Tests for ids of new things. */

import { describe, expect, it } from "vitest";

import { newId } from "../src/sync/index.ts";

const UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

/** A browser on plain HTTP: random bytes, but no `randomUUID`. */
const plainHttp = {
  getRandomValues: crypto.getRandomValues.bind(crypto),
};

describe("newId", () => {
  it("makes a UUID where the browser has no randomUUID", () => {
    const ids = Array.from({ length: 200 }, () => newId(plainHttp));
    expect(ids.filter((id) => !UUID_V4.test(id))).toStrictEqual([]);
    expect(new Set(ids).size).toBe(200);
  });

  it("uses the browser's own where there is one", () => {
    const own = "11111111-2222-4333-8444-555555555555";
    expect(newId({ ...plainHttp, randomUUID: () => own })).toBe(own);
    expect(newId()).toMatch(UUID_V4);
  });
});
