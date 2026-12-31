/** @file Tests for running inside Home Assistant, which signs people in. */

import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import { describe, expect, it } from "vitest";

import { ConfigError, ConfigReader } from "../src/shared/config.ts";
import { Harness } from "./harness.ts";

const PROXY = "172.30.32.2";
const INGRESS = "/api/hassio_ingress/some-token";

/** What a session answer says. */
interface Session {
  readonly user: {
    readonly id: string;
    readonly name: string;
    readonly owner: boolean;
  };
}

/** Home Assistant in front of a server. */
class Home {
  readonly server: Harness;

  constructor(webDir?: string, secureCookies = false) {
    this.server = Harness.open({
      homeAssistantProxy: PROXY,
      secureCookies,
      ...(webDir === undefined ? {} : { webDir }),
    });
  }

  /** Headers that say who is asking. */
  static person(id: string, name = id): Record<string, string> {
    return { "x-remote-user-id": id, "x-remote-user-display-name": name };
  }

  /** Ask from an address; the proxy's, if left out. */
  async ask(
    method: string,
    url: string,
    headers: Record<string, string> = {},
    { from = PROXY, body = {} }: { from?: string; body?: unknown } = {},
  ): Promise<Response> {
    return this.server.app.request(
      url,
      {
        method,
        headers: {
          "content-type": "application/json",
          "x-waymark-client": "test",
          "x-ingress-path": INGRESS,
          ...headers,
        },
        ...(method === "GET" ? {} : { body: JSON.stringify(body) }),
      },
      { incoming: { socket: { remoteAddress: from } } },
    );
  }

  /** Open Waymark as someone, and give who that is and their cookie. */
  async open(
    id: string,
    name = id,
  ): Promise<{ user: Session["user"]; cookie: string }> {
    const answer = await this.ask("GET", "/api/session", Home.person(id, name));
    const { user } = await Harness.json<Session>(answer);
    return { user, cookie: Harness.cookieOf(answer) };
  }
}

describe("people whom Home Assistant signs in", () => {
  it("get an account the first time and keep it, and the first one owns the server", async () => {
    const home = new Home();
    const first = await home.open("a1", "Mika");
    const second = await home.open("b2", "Noor");
    const again = await home.open("a1", "Mika");
    expect(first.user).toMatchObject({ name: "Mika", owner: true });
    expect(second.user).toMatchObject({ name: "Noor", owner: false });
    expect(again.user.id).toBe(first.user.id);
  });

  it("get a name of their own when someone has theirs, or they have none", async () => {
    const home = new Home();
    const long = "x".repeat(80);
    const names = [
      await home.open("a", "Mika"),
      await home.open("b", " mika "),
      await home.open("c", ""),
      await home.open("d", long),
      await home.open("e", long),
      // Headers carry the bytes of a name.
      await home.open("f", Buffer.from("Zoë").toString("latin1")),
    ].map(({ user }) => user.name);
    expect(names).toStrictEqual([
      "Mika",
      "mika 2",
      "Home Assistant user",
      "x".repeat(60),
      `${"x".repeat(58)} 2`,
      "Zoë",
    ]);
  });

  it("go on with the session they have, under the path Waymark is at", async () => {
    const home = new Home();
    const answer = await home.ask("GET", "/api/session", Home.person("a1"));
    expect(answer.headers.get("set-cookie")).toContain(`Path=${INGRESS}/;`);
    const cookie = Harness.cookieOf(answer);
    const again = await home.ask("GET", "/api/session", {
      ...Home.person("a1"),
      cookie,
    });
    expect(again.headers.has("set-cookie")).toBe(false);
  });

  it("get a cookie browsers accept, also when it is for HTTPS only", async () => {
    const home = new Home(undefined, true);
    const answer = await home.ask("GET", "/api/session", Home.person("a1"));
    expect(answer.status).toBe(200);
    expect(answer.headers.get("set-cookie")).toMatch(
      /^__Secure-waymark_session=.*; Secure/,
    );
  });

  it("cannot use the session of whoever was signed in on the browser before", async () => {
    const home = new Home();
    const { cookie } = await home.open("a1");
    await home.open("b2");
    const url = "/api/sync/changes?rev=0";
    const own = await home.ask("GET", url, { ...Home.person("a1"), cookie });
    const other = await home.ask("GET", url, { ...Home.person("b2"), cookie });
    const nobody = await home.ask("GET", url, { cookie });
    // Nor is it noted as used by them.
    home.server.clock.advance(60 * 60 * 1000);
    await home.ask("GET", url, {
      ...Home.person("b2"),
      cookie,
      "x-forwarded-for": "192.168.1.66",
    });
    const report = await home.ask("GET", "/api/account/security", {
      ...Home.person("a1"),
      cookie,
      "x-forwarded-for": "192.168.1.20",
    });
    expect(await report.text()).not.toContain("192.168.1.66");
    expect([own.status, other.status, nobody.status]).toStrictEqual([
      200, 401, 401,
    ]);
  });

  it("are not asked for a password, which they do not have", async () => {
    const home = new Home();
    const { cookie } = await home.open("a1");
    home.server.clock.advance(60 * 60 * 1000);
    const made = await home.ask("POST", "/api/feed", {
      ...Home.person("a1"),
      cookie,
    });
    expect(made.status).toBe(200);
  });

  it("are known by their own address, not those of Home Assistant's proxies", async () => {
    const home = new Home();
    await home.ask("GET", "/api/session", {
      ...Home.person("a1"),
      "x-forwarded-for": "203.0.113.9, 192.168.1.20, 172.30.32.1",
    });
    const { user, cookie } = await home.open("a1");
    const report = await Harness.json<{ devices: { address: string }[] }>(
      await home.ask("GET", "/api/account/security", {
        ...Home.person("a1"),
        cookie,
      }),
    );
    expect(user.owner).toBe(true);
    expect(report.devices.map(({ address }) => address).sort()).toStrictEqual([
      "192.168.1.20",
      "unknown",
    ]);
  });
});

describe("people added before they open Waymark in Home Assistant", () => {
  /** A home whose owner can ask for things about people. */
  class Household extends Home {
    #cookie = "";

    /** Ask as the owner, who comes in first. */
    async asOwner(route: string, body: unknown): Promise<Response> {
      if (this.#cookie === "") {
        this.#cookie = (await this.open("a1", "Mika")).cookie;
      }
      return this.ask(
        "POST",
        `/api/people/${route}`,
        { ...Home.person("a1", "Mika"), cookie: this.#cookie },
        { body },
      );
    }

    /** Add someone; gives their id. */
    async add(name: string): Promise<string> {
      const answer = await this.asOwner("add", { name });
      return (await Harness.json<{ person: { id: string } }>(answer)).person.id;
    }
  }

  it("get the account that waits for their name, once", async () => {
    const home = new Household();
    const noor = await home.add("Noor");
    expect((await home.open("b2", " noor ")).user.id).toBe(noor);
    expect((await home.open("b2", "Renamed")).user).toMatchObject({
      id: noor,
      name: "Noor",
      owner: false,
    });
    // Someone else with that name is someone else.
    expect((await home.open("c3", "Noor")).user.name).toBe("Noor 2");
    expect(home.server.store.users.all().map((u) => u.waiting)).toStrictEqual([
      false,
      false,
      false,
    ]);
  });

  it("match by the name people see, in any alphabet, and not by a login", async () => {
    const home = new Household();
    const id = await home.add("Élodie");
    const login = await home.ask("GET", "/api/session", {
      "x-remote-user-id": "c3",
      "x-remote-user-name": Buffer.from("Élodie").toString("latin1"),
    });
    expect((await Harness.json<Session>(login)).user.id).not.toBe(id);
    const shown = Buffer.from("élodie").toString("latin1");
    expect((await home.open("b2", shown)).user.id).toBe(id);
  });

  it("are gone by their user ID when the owner gives it, whatever their name", async () => {
    const home = new Household();
    const id = await home.add("Noor");
    const tied = await home.asOwner("home-assistant", {
      id,
      homeAssistantId: " b2 ",
    });
    expect(tied.status).toBe(200);
    expect((await home.open("c3", "Noor")).user.id).not.toBe(id);
    expect((await home.open("b2", "Eleonora")).user.id).toBe(id);
  });

  it("can have that ID corrected, but not to one that has an account", async () => {
    const home = new Household();
    const id = await home.add("Noor");
    const tie = async (homeAssistantId: string, who = id): Promise<Response> =>
      home.asOwner("home-assistant", { id: who, homeAssistantId });
    expect((await tie("wrong")).status).toBe(200);
    expect((await tie("b2")).status).toBe(200);
    expect((await tie("b2")).status).toBe(200);
    expect((await tie("no spaces")).status).toBe(400);
    expect((await tie("b2", "nobody")).status).toBe(404);
    const taken = await tie("a1");
    expect(taken.status).toBe(409);
    expect(await taken.text()).toContain("is Mika here");
    expect((await home.open("wrong", "Guest")).user.id).not.toBe(id);
    expect((await home.open("b2", "Eleonora")).user.id).toBe(id);
    expect((await tie("d4")).status).toBe(409);
  });
});

describe("the way in through Home Assistant", () => {
  it("is the only one, but for the health check", async () => {
    const home = new Home();
    const from = async (url: string, address: string): Promise<number> =>
      (await home.ask("GET", url, Home.person("a1"), { from: address })).status;
    expect(await from("/api/session", "172.30.33.5")).toBe(403);
    expect(await from("/api/v1/openapi.json", "172.30.33.5")).toBe(403);
    expect(await from("/api/session", "127.0.0.1")).toBe(403);
    expect(await from("/api/health", "172.30.33.5")).toBe(403);
    expect(await from("/api/health", "127.0.0.1")).toBe(200);
    expect(await from("/api/session", `::ffff:${PROXY}`)).toBe(200);
    expect(home.server.store.users.count()).toBe(1);
  });

  it("needs Home Assistant to say who is asking", async () => {
    const home = new Home();
    for (const id of ["", "no spaces", "x".repeat(65)]) {
      const answer = await home.ask("GET", "/api/session", {
        "x-remote-user-id": id,
      });
      expect(answer.status).toBe(403);
    }
    expect(home.server.store.users.count()).toBe(0);
  });

  it.each([
    "/api/setup",
    "/api/join",
    "/api/join/check",
    "/api/sign-in",
    "/api/sign-in/code",
    "/api/sign-out",
    "/api/reset",
    "/api/reset/ask",
    "/api/account/confirm",
    "/api/account/password",
    "/api/account/two-step/start",
    "/api/account/recovery-email/propose",
    "/api/people/invite",
    "/api/people/reset",
    "/api/people/two-step-off",
  ])("has no use for passwords at %s", async (url) => {
    const home = new Home();
    const { cookie } = await home.open("a1");
    const answer = await home.ask("POST", url, {
      ...Home.person("a1"),
      cookie,
    });
    expect(answer.status).toBe(404);
    expect(await answer.text()).toContain("Home Assistant signs people in");
  });
});

describe("the page inside Home Assistant", () => {
  const webDir = mkdtempSync(path.join(tmpdir(), "waymark-web-"));
  writeFileSync(
    path.join(webDir, "index.html"),
    '<link rel="icon" href="/icon.svg"><script src="/assets/a.js"></script>',
  );

  it.each(["/", "/index.html", "/some/other"])(
    "finds its files under the path Waymark is at, from %s",
    async (url) => {
      const answer = await new Home(webDir).ask("GET", url);
      expect(await answer.text()).toBe(
        `<link rel="icon" href="${INGRESS}/icon.svg"><script src="${INGRESS}/assets/a.js"></script>`,
      );
      expect(answer.headers.get("content-security-policy")).toContain(
        "frame-ancestors 'self'",
      );
    },
  );

  it("takes no path that could write into the page", async () => {
    const answer = await new Home(webDir).ask("GET", "/", {
      "x-ingress-path": '/"><script>',
    });
    expect(await answer.text()).toContain('href="/icon.svg"');
  });

  it("cannot be framed anywhere else", async () => {
    const alone = await Harness.open({ webDir }).send("GET", "/");
    expect(await alone.text()).toContain('src="/assets/a.js"');
    expect(alone.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'none'",
    );
  });
});

describe("the setting for Home Assistant", () => {
  it("is the address of its proxy, over plain HTTP", () => {
    const read = (env: Record<string, string>): string | null =>
      ConfigReader.read(env, "/srv").homeAssistantProxy;
    const plain = { WAYMARK_PLAIN_HTTP: "true" };
    expect(read(plain)).toBeNull();
    expect(read({ ...plain, WAYMARK_HOME_ASSISTANT: "" })).toBeNull();
    expect(read({ ...plain, WAYMARK_HOME_ASSISTANT: PROXY })).toBe(PROXY);
    expect(() => read({ ...plain, WAYMARK_HOME_ASSISTANT: "true" })).toThrow(
      ConfigError,
    );
    expect(() => read({ WAYMARK_HOME_ASSISTANT: PROXY })).toThrow(
      "WAYMARK_PLAIN_HTTP",
    );
  });
});
