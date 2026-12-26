/** @file Tests for reading the changelog. */

import { describe, expect, it } from "vitest";

import { Changelog } from "../src/workspace/index.ts";

/** A changelog as the releases write it. */
class Releases {
  static readonly text = `# Changelog

## [1.2.0](https://example.test/compare/v1.1.0...v1.2.0) (2026-12-22)


### Features

* open without a connection ([#67](https://example.test/67)) ([53ad3cb](https://example.test/c/53ad3cb))
* **web:** show more ([#68](https://example.test/68)), closes [#60](https://example.test/60)

### Bug Fixes

* look again (after a while) ([#71](https://example.test/71))

## 0.1.0 (2026-12-01)

### Features

* start
`;
}

describe("releasesOf", () => {
  it("reads each version, its day, and its changes without their links", () => {
    expect(Changelog.releasesOf(Releases.text)).toStrictEqual([
      {
        version: "1.2.0",
        date: "2026-12-22",
        groups: [
          {
            title: "Features",
            changes: ["Open without a connection.", "Web: show more."],
          },
          { title: "Bug Fixes", changes: ["Look again (after a while)."] },
        ],
      },
      {
        version: "0.1.0",
        date: "2026-12-01",
        groups: [{ title: "Features", changes: ["Start."] }],
      },
    ]);
  });

  it("finds nothing in a file without versions", () => {
    expect(Changelog.releasesOf("# Changelog")).toStrictEqual([]);
  });
});
