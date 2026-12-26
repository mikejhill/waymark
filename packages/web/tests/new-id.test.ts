/** @file Tests for ids of new things. */

import { describe, expect, it } from "vitest";

import { Ids } from "../src/sync/index.ts";

/** What makes ids, with and without a secure connection. */
class Browsers {
  static readonly uuidV4 =
    /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  /** A browser on plain HTTP: random bytes, but no `randomUUID`. */
  static readonly plainHttp = {
    getRandomValues: crypto.getRandomValues.bind(crypto),
  };
}

describe("newId", () => {
  it("makes a UUID where the browser has no randomUUID", () => {
    const ids = Array.from({ length: 200 }, () => Ids.next(Browsers.plainHttp));
    expect(ids.filter((id) => !Browsers.uuidV4.test(id))).toStrictEqual([]);
    expect(new Set(ids).size).toBe(200);
  });

  it("uses the browser's own where there is one", () => {
    const own = "11111111-2222-4333-8444-555555555555";
    expect(Ids.next({ ...Browsers.plainHttp, randomUUID: () => own })).toBe(
      own,
    );
    expect(Ids.next()).toMatch(Browsers.uuidV4);
  });
});
