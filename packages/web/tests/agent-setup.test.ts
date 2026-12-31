/** @file Tests for setting up a script or an agent with a token. */

import { describe, expect, it } from "vitest";

import { AgentSetup, type ApiPlace } from "../src/workspace/index.ts";

/** A place at an origin. */
class Places {
  /** Waymark on its own there, with a certificate that devices trust. */
  static at(origin: string, more: Partial<ApiPlace> = {}): ApiPlace {
    return { origin, inHomeAssistant: false, fingerprint: null, ...more };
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
    // A way in from outside does not lead to the port.
    ["https://abcdef.ui.nabu.casa", "homeassistant.local"],
    ["http://203.0.113.9:8123", "homeassistant.local"],
  ])(
    "is a port of its own at home, for Home Assistant at %s",
    (origin, host) => {
      expect(
        AgentSetup.address(Places.at(origin, { inHomeAssistant: true })),
      ).toBe(`https://${host}:29296/api/v1`);
    },
  );
});

describe("the commands for a new token", () => {
  it("allow the home server, trust its certificate, sign in, and install the skill", () => {
    const place = Places.at("https://tasks.lan:8443", { fingerprint: "AA:BB" });
    expect(AgentSetup.commands(place).split("\n")).toStrictEqual([
      "uvx codapact-waymark@latest trust allow-private https://tasks.lan:8443",
      "uvx codapact-waymark@latest trust add tasks.lan:8443 AA:BB",
      "uvx codapact-waymark@latest --base-url https://tasks.lan:8443/api/v1 auth login",
      "uvx codapact-waymark@latest skill install --dir ~/.agents/skills",
    ]);
  });

  it.each([
    Places.at("https://tasks.example.com"),
    Places.at("http://localhost:8080", { fingerprint: "AA:BB" }),
  ])("leave out a certificate there is no need to accept", (place) => {
    expect(AgentSetup.commands(place)).not.toContain("trust add");
  });

  it.each([
    "http://localhost:8080",
    "https://tasks.home.arpa:8443",
    "https://10.0.0.2",
    "https://172.31.0.2",
    "https://192.168.1.20:8443",
    "https://[::1]:8443",
    "https://[fd00::5]:8443",
    "https://[fe80::5]:8443",
  ])("allow the server at %s, which is at home", (origin) => {
    expect(AgentSetup.commands(Places.at(origin)).split("\n")[0]).toBe(
      `uvx codapact-waymark@latest trust allow-private ${origin}`,
    );
  });

  it.each([
    "https://tasks.example.com",
    "https://1.1.1.1",
    "https://172.32.0.2",
    "https://[2606:4700::1111]",
  ])("do not allow the server at %s, which is on the internet", (origin) => {
    expect(AgentSetup.commands(Places.at(origin))).not.toContain(
      "allow-private",
    );
  });
});
