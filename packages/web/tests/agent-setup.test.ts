/** @file Tests for setting up a script or an agent with a token. */

import { describe, expect, it } from "vitest";

import { AgentSetup, type ApiPlace } from "../src/workspace/index.ts";

/** A place at an origin. */
class Places {
  /** Waymark on its own there, with a certificate that devices trust. */
  static at(origin: string, more: Partial<ApiPlace> = {}): ApiPlace {
    return {
      origin,
      inHomeAssistant: false,
      fingerprint: null,
      names: [],
      ...more,
    };
  }
}

describe("where programs find the API", () => {
  it("is where the page is", () => {
    expect(AgentSetup.address(Places.at("https://tasks.example.com"))).toBe(
      "https://tasks.example.com/api/v1",
    );
  });

  it.each([
    ["http://homeassistant.local:8123", "homeassistant.local"],
    ["http://homeassistant:8123", "homeassistant"],
    ["http://192.168.1.20:8123", "192.168.1.20"],
    ["http://[fd00::5]:8123", "[fd00::5]"],
    ["https://home.example.com:8123", "home.example.com"],
    // Nabu Casa does not lead to the port.
    ["https://abcdef.ui.nabu.casa", "homeassistant.local"],
  ])(
    "is a port of its own at home, for Home Assistant at %s",
    (origin, host) => {
      expect(
        AgentSetup.address(Places.at(origin, { inHomeAssistant: true })),
      ).toBe(`https://${host}:29296/api/v1`);
    },
  );

  it.each([
    ["https://home.example.com", ["home.example.com"], "home.example.com"],
    ["https://ha.example.com", ["*.example.com"], "ha.example.com"],
    // The page was opened another way than programs are to use.
    [
      "http://192.168.1.20",
      ["*.example.org", "ha.example.org"],
      "ha.example.org",
    ],
    ["https://a.b.example.com", ["*.example.com"], "a.b.example.com"],
  ])("has a name of its own certificate, from %s", (origin, names, host) => {
    const place = Places.at(origin, { inHomeAssistant: true, names });
    expect(AgentSetup.address(place)).toBe(`https://${host}:29296/api/v1`);
  });
});

describe("the commands for a new token", () => {
  it("sign in, check, and install the skill, with nothing to fill in", () => {
    const place = Places.at("https://tasks.lan:8443", { fingerprint: "AA:BB" });
    expect(AgentSetup.commands(place)).toStrictEqual({
      signIn:
        "uvx codapact-waymark@latest --base-url https://tasks.lan:8443/api/v1 auth login",
      check: "uvx codapact-waymark@latest doctor",
      skill: "uvx codapact-waymark@latest skill install --dir ~/.agents/skills",
    });
  });
});
