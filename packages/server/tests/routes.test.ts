/** @file Tests that no route is open by accident. */

import { describe, expect, it } from "vitest";

import { Harness } from "./harness.ts";

/** The routes of a server, as someone who is not signed in meets them. */
class Strangers {
  /** What is meant to be open: each of these checks what it is sent by itself. */
  static readonly open: readonly string[] = [
    "GET /api/health",
    "GET /api/session",
    "POST /api/setup",
    "POST /api/sign-in",
    "POST /api/sign-in/code",
    "POST /api/sign-out",
    "POST /api/join",
    "POST /api/join/check",
    "POST /api/reset",
    "POST /api/reset/ask",
    "POST /api/reset/check",
    "GET /feeds/:file",
    "GET /api/v1/openapi.json",
  ];

  /** Every route that does something, as "GET /path". */
  static routes(h: Harness): string[] {
    const routes = h.app.routes
      .filter(({ method }) => method !== "ALL")
      .map(({ method, path }) => `${method} ${path}`);
    return [...new Set(routes)].sort();
  }

  /** Ask for a route with ids made up; returns the status. */
  static async status(h: Harness, route: string): Promise<number> {
    const [method = "", path = ""] = route.split(" ");
    const url = path.replaceAll(/:\w+/g, "nope");
    const response = await h.send(
      method,
      url,
      method === "GET" ? undefined : {},
    );
    return response.status;
  }
}

describe("the routes", () => {
  it("answer nobody who is not signed in, apart from those meant to", async () => {
    const h = Harness.open();
    await h.signIn();
    const answers = new Map<string, number>();
    for (const route of Strangers.routes(h)) {
      answers.set(route, await Strangers.status(h, route));
    }
    const open = [...answers].filter(([, status]) => status !== 401);
    expect(open.map(([route]) => route)).toStrictEqual(
      [...Strangers.open].sort(),
    );
    expect(answers.size).toBeGreaterThan(60);
  });

  it("do not say which addresses below a closed one exist", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const url = "/api/history/nope";
    expect((await h.send("GET", url)).status).toBe(401);
    expect((await h.send("GET", url, undefined, cookie)).status).toBe(404);
  });
});
