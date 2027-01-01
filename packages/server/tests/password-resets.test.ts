/** @file Tests of getting back in: links that set a new password, the recovery address, and the command for the host. */

import assert from "node:assert/strict";

import { describe, expect, it, vi } from "vitest";

import { HostReset, Totp } from "../src/auth/index.ts";
import { PushService } from "../src/push/index.ts";
import { Harness } from "./harness.ts";

/** Goes through the steps of a password reset. */
class Resets {
  static readonly password = "correct horse battery";
  static readonly next = "seven violet anchors";
  static readonly url = "https://tasks.example.com";
  static readonly address = "robin@example.com";
  static readonly minute = 60 * 1000;
  static readonly hour = 60 * Resets.minute;
  /** Longer than the server waits before it acts on a request for a link. */
  static readonly #settleMs = 150;

  /** A server that can email links, with an owner and another person. */
  static async pair(
    publicUrl: string | null = Resets.url,
  ): Promise<{ h: Harness; owner: string; robin: string; id: string }> {
    const h = Harness.open(publicUrl === null ? {} : { publicUrl });
    const owner = await h.signIn();
    const invited = await h.send("POST", "/api/people/invite", {}, owner);
    const { token } = await Harness.json<{ token: string }>(invited);
    const joined = await h.send("POST", "/api/join", {
      token,
      name: "Robin",
      password: Resets.password,
    });
    const id = h.store.users.find({ name: "Robin" })?.id ?? "";
    return { h, owner, robin: Harness.cookieOf(joined), id };
  }

  /** Make a link for someone as the owner. */
  static async linkFor(h: Harness, owner: string, id: string): Promise<string> {
    const response = await h.send("POST", "/api/people/reset", { id }, owner);
    assert.equal(response.status, 200);
    return (await Harness.json<{ token: string }>(response)).token;
  }

  /** Set a new password with a link; returns the status. */
  static async reset(
    h: Harness,
    token: string,
    password = Resets.next,
  ): Promise<number> {
    return (await h.send("POST", "/api/reset", { token, password })).status;
  }

  /** Sign in as Robin; returns the answer. */
  static async signIn(h: Harness, password: string): Promise<Response> {
    return h.send("POST", "/api/sign-in", { name: "Robin", password });
  }

  /** Give Robin a recovery address. */
  static async setAddress(
    h: Harness,
    cookie: string,
    address = Resets.address,
  ): Promise<void> {
    const path = "/api/account/recovery-email";
    assert.equal(
      (await h.send("POST", `${path}/propose`, { address }, cookie)).status,
      200,
    );
    const code = /^\d{6}/.exec(h.mailSender.sent.at(-1)?.subject ?? "")?.[0];
    assert.equal(h.mailSender.sent.at(-1)?.to, address);
    const accepted = await h.send("POST", `${path}/accept`, { code }, cookie);
    assert.deepEqual(await accepted.json(), { address });
  }

  /** Ask for a link by email. */
  static async ask(h: Harness, name = "Robin"): Promise<Response> {
    const response = await h.send("POST", "/api/reset/ask", { name });
    await new Promise((resolve) => setTimeout(resolve, Resets.#settleMs));
    return response;
  }

  /** The secrets of the links that were emailed. */
  static emailed(h: Harness): string[] {
    return h.mailSender.sent.flatMap(
      ({ text }) => /#\/reset\/([\w-]+)/.exec(text)?.[1] ?? [],
    );
  }
}

describe("a link from the owner", () => {
  it("sets a new password once and signs out everywhere", async () => {
    const { h, owner, robin, id } = await Resets.pair();
    const token = await Resets.linkFor(h, owner, id);
    expect(h.alerts.at(-1)).toMatchObject({ userId: id });
    const named = await h.send("POST", "/api/reset/check", { token });
    expect(await named.json()).toStrictEqual({ name: "Robin" });
    expect(await Resets.reset(h, token, "short")).toBe(400);
    expect(await Resets.reset(h, token)).toBe(200);
    expect(await Resets.reset(h, token)).toBe(403);
    expect(h.alerts.at(-1)?.title).toBe("Your Waymark password was reset");
    const path = "/api/account/security";
    expect((await h.send("GET", path, undefined, robin)).status).toBe(401);
    expect((await Resets.signIn(h, Resets.password)).status).toBe(401);
    expect((await Resets.signIn(h, Resets.next)).status).toBe(200);
  });

  it("is told to the devices that it signs out", async () => {
    const { h, owner, robin, id } = await Resets.pair();
    const device = {
      endpoint: "https://push.example.com/robin",
      p256dh: "key",
      auth: "auth",
    };
    const subscribed = await h.send(
      "POST",
      "/api/push/subscribe",
      device,
      robin,
    );
    expect(subscribed.ok).toBe(true);
    const had = h.store.push.of(id, h.clock.now().toISOString());
    await Resets.reset(h, await Resets.linkFor(h, owner, id));
    expect(h.alerts.at(-1)).toMatchObject({
      title: "Your Waymark password was reset",
      devices: 1,
    });
    // They no longer get anything else, but this does reach them.
    const push = new PushService({
      store: h.store,
      sender: h.pushSender,
      clock: h.clock,
    });
    const message = { title: "Reset", body: "", taskId: null, tag: "x" };
    await push.send(id, message);
    expect(h.pushSender.sent).toHaveLength(0);
    await push.send(id, message, had);
    expect(h.pushSender.sent).toHaveLength(1);
  });

  it("ends the links that were emailed", async () => {
    const { h, owner, robin, id } = await Resets.pair();
    await Resets.setAddress(h, robin);
    await Resets.ask(h);
    const [mine = ""] = Resets.emailed(h);
    const token = await Resets.linkFor(h, owner, id);
    expect(await Resets.reset(h, mine)).toBe(403);
    // Anyone can ask for an email, so that does not end the owner's link.
    h.clock.advance(Resets.hour);
    await Resets.ask(h);
    expect(Resets.emailed(h)).toHaveLength(2);
    expect(await Resets.reset(h, token)).toBe(200);
  });

  it("works for a day, and only the last one does", async () => {
    const { h, owner, id } = await Resets.pair();
    const first = await Resets.linkFor(h, owner, id);
    const second = await Resets.linkFor(h, owner, id);
    expect(await Resets.reset(h, first)).toBe(403);
    h.clock.advance(24 * Resets.hour - 1);
    const path = "/api/reset/check";
    const check = async (): Promise<number> =>
      (await h.send("POST", path, { token: second })).status;
    expect(await check()).toBe(200);
    h.clock.advance(1);
    expect(await check()).toBe(403);
  });

  it("ends when the password is changed", async () => {
    const { h, owner, robin, id } = await Resets.pair();
    const token = await Resets.linkFor(h, owner, id);
    const change = { current: Resets.password, next: Resets.next };
    await h.send("POST", "/api/account/password", change, robin);
    expect(await Resets.reset(h, token)).toBe(403);
  });

  it("is only for the owner to make, for someone else, with the password", async () => {
    const { h, owner, robin, id } = await Resets.pair();
    const mika = h.store.users.find({ name: "Mika" })?.id;
    const make = async (body: object, cookie: string): Promise<number> =>
      (await h.send("POST", "/api/people/reset", body, cookie)).status;
    expect(await make({ id: mika }, robin)).toBe(403);
    expect(await make({ id: mika }, owner)).toBe(400);
    expect(await make({ id: "nobody" }, owner)).toBe(404);
    h.clock.advance(Resets.hour);
    expect(await make({ id }, owner)).toBe(403);
  });

  it("does not get around two-step sign-in", async () => {
    const { h, owner, robin, id } = await Resets.pair();
    const path = "/api/account/two-step";
    const started = await h.send("POST", `${path}/start`, {}, robin);
    const { secret } = await Harness.json<{ secret: string }>(started);
    const code = Totp.codeAt(secret, h.clock.now());
    await h.send("POST", `${path}/on`, { code }, robin);
    expect(await Resets.reset(h, await Resets.linkFor(h, owner, id))).toBe(200);
    const next = await Resets.signIn(h, Resets.next);
    expect(next.headers.get("set-cookie")).toBeNull();
    expect(await next.json()).toHaveProperty("challenge");
  });

  it("ends the wait that wrong passwords brought", async () => {
    const { h, owner, id } = await Resets.pair();
    for (let index = 0; index < 5; index += 1) {
      await Resets.signIn(h, "not the password");
    }
    expect((await Resets.signIn(h, Resets.password)).status).toBe(429);
    await Resets.reset(h, await Resets.linkFor(h, owner, id));
    expect((await Resets.signIn(h, Resets.next)).status).toBe(200);
  }, 30_000);
});

describe("a link by email", () => {
  it("goes to an address that was proven, and works for an hour", async () => {
    const { h, robin } = await Resets.pair();
    await Resets.setAddress(h, robin);
    expect((await Resets.ask(h)).status).toBe(200);
    const [token = ""] = Resets.emailed(h);
    expect(h.mailSender.sent.at(-1)).toMatchObject({ to: Resets.address });
    h.clock.advance(59 * Resets.minute);
    expect(await Resets.reset(h, token)).toBe(200);
    expect((await Resets.signIn(h, Resets.next)).status).toBe(200);
  });

  it("says the same whether or not there is such an account", async () => {
    const { h, robin } = await Resets.pair();
    await Resets.setAddress(h, robin);
    const answers = await Promise.all(
      ["Robin", "Mika", "Nobody"].map(async (name) =>
        (await Resets.ask(h, name)).text(),
      ),
    );
    expect(new Set(answers).size).toBe(1);
    expect(Resets.emailed(h)).toHaveLength(1);
  });

  it("is sent every 15 minutes and five times a day at most", async () => {
    const { h, robin } = await Resets.pair();
    await Resets.setAddress(h, robin);
    await Resets.ask(h);
    await Resets.ask(h);
    expect(Resets.emailed(h)).toHaveLength(1);
    for (let index = 0; index < 7; index += 1) {
      h.clock.advance(Resets.hour + Resets.minute);
      await Resets.ask(h);
    }
    expect(Resets.emailed(h)).toHaveLength(5);
    // Tidying up does not start the count again.
    h.auth.cleanUp();
    h.clock.advance(Resets.hour);
    await Resets.ask(h);
    expect(Resets.emailed(h)).toHaveLength(5);
    h.clock.advance(24 * Resets.hour);
    await Resets.ask(h);
    expect(Resets.emailed(h)).toHaveLength(6);
  });

  it("is the only one by email that works", async () => {
    const { h, robin } = await Resets.pair();
    await Resets.setAddress(h, robin);
    await Resets.ask(h);
    h.clock.advance(20 * Resets.minute);
    await Resets.ask(h);
    const [first = "", second = ""] = Resets.emailed(h);
    expect(await Resets.reset(h, first)).toBe(403);
    expect(await Resets.reset(h, second)).toBe(200);
  });

  it("can be asked for again at once when the mail server was down", async () => {
    const { h, robin, id } = await Resets.pair();
    await Resets.setAddress(h, robin);
    h.mailSender.failure = new Error("down");
    await Resets.ask(h);
    expect(h.store.resets.of(id)).toStrictEqual([]);
    const events = h.store.securityEvents.of(id, 10).map(({ event }) => event);
    expect(events).not.toContain("resetSent");
    h.mailSender.failure = null;
    const before = Resets.emailed(h).length;
    await Resets.ask(h);
    expect(Resets.emailed(h)).toHaveLength(before + 1);
  });

  it("makes someone who asks over and over wait", async () => {
    const { h } = await Resets.pair();
    for (let index = 0; index < 10; index += 1) {
      expect(
        (await h.send("POST", "/api/reset/ask", { name: "x" })).status,
      ).toBe(200);
    }
    const refused = await h.send("POST", "/api/reset/ask", { name: "x" });
    expect(refused.status).toBe(429);
    expect(await refused.text()).toContain("Too many requests");
  });

  it("is not offered without an address of this server to link to", async () => {
    const { h, robin } = await Resets.pair(null);
    expect(await (await h.send("GET", "/api/session")).json()).toMatchObject({
      resetsByEmail: false,
    });
    expect((await Resets.ask(h)).status).toBe(409);
    const body = { address: Resets.address };
    const path = "/api/account/recovery-email/propose";
    expect((await h.send("POST", path, body, robin)).status).toBe(409);
  });
});

describe("the recovery address", () => {
  const PATH = "/api/account/recovery-email";

  it("changes nothing until its code comes back", async () => {
    const { h, robin, id } = await Resets.pair();
    const post = async (path: string, body: object): Promise<number> =>
      (await h.send("POST", `${PATH}/${path}`, body, robin)).status;
    expect(await post("propose", { address: "robin" })).toBe(400);
    const other = { address: "robin(work)@example.com" };
    expect(await post("propose", other)).toBe(400);
    expect(await post("accept", { code: "123456" })).toBe(409);
    expect(await post("propose", { address: Resets.address })).toBe(200);
    const right = (h.mailSender.sent.at(-1)?.subject ?? "").slice(0, 6);
    const wrong = right === "000000" ? "000001" : "000000";
    for (let index = 0; index < 5; index += 1) {
      expect(await post("accept", { code: wrong })).toBe(400);
    }
    expect(await post("accept", { code: right })).toBe(409);
    expect(h.store.resets.address(id)).toBeNull();
    expect(await post("propose", { address: Resets.address })).toBe(200);
    h.clock.advance(11 * Resets.minute);
    h.auth.cleanUp();
    const late = (h.mailSender.sent.at(-1)?.subject ?? "").slice(0, 6);
    expect(await post("accept", { code: late })).toBe(409);
    h.mailSender.failure = new Error("full");
    expect(await post("propose", { address: Resets.address })).toBe(502);
  });

  it("cannot be set by a session whose token was replaced meanwhile", async () => {
    const { h, robin, id } = await Resets.pair();
    await h.send("POST", `${PATH}/propose`, { address: Resets.address }, robin);
    const code = (h.mailSender.sent.at(-1)?.subject ?? "").slice(0, 6);
    const old = h.auth.authenticate(robin.split("=")[1], {
      address: "192.0.2.1",
      device: "",
    });
    const change = { current: Resets.password, next: Resets.next };
    const path = "/api/account/password";
    const changed = await h.send("POST", path, change, robin);
    const now = Harness.cookieOf(changed);
    expect(old).not.toBeNull();
    expect(() => {
      if (old !== null) {
        h.auth.recovery.acceptEmail(old, code, { address: "", device: "" });
      }
    }).toThrow("Sign in to continue");
    // A code from before does not work for the new one, either.
    const late = await h.send("POST", `${PATH}/accept`, { code }, now);
    expect(late.status).toBe(409);
    expect(h.store.resets.address(id)).toBeNull();
  });

  it("needs the password, and limits how many codes are sent", async () => {
    const { h, robin } = await Resets.pair();
    const propose = async (): Promise<number> =>
      (
        await h.send(
          "POST",
          `${PATH}/propose`,
          { address: Resets.address },
          robin,
        )
      ).status;
    for (let index = 0; index < 5; index += 1) {
      expect(await propose()).toBe(200);
    }
    expect(await propose()).toBe(429);
    h.clock.advance(Resets.hour);
    expect(await propose()).toBe(403);
  });

  it("tells the old address when it is replaced or removed, and ends its links", async () => {
    const { h, robin, id } = await Resets.pair();
    await Resets.setAddress(h, robin);
    await Resets.ask(h);
    const [token = ""] = Resets.emailed(h);
    await Resets.setAddress(h, robin, "new@example.com");
    await vi.waitFor(() => {
      expect(h.mailSender.sent.at(-1)).toMatchObject({ to: Resets.address });
    });
    expect(await Resets.reset(h, token)).toBe(403);
    expect((await h.send("POST", `${PATH}/remove`, {}, robin)).status).toBe(
      200,
    );
    await vi.waitFor(() => {
      expect(h.mailSender.sent.at(-1)).toMatchObject({ to: "new@example.com" });
    });
    expect(h.store.resets.address(id)).toBeNull();
    const report = await h.send(
      "GET",
      "/api/account/security",
      undefined,
      robin,
    );
    expect(await report.json()).toMatchObject({
      recoveryEmail: { available: true, address: null },
    });
  });
});

describe("the command on the server", () => {
  /** Run it; returns the exit code and what it wrote. */
  function run(h: Harness, ...args: string[]): { exit: number; text: string } {
    let text = "";
    const exit = HostReset.run(args, {
      store: h.store,
      clock: h.clock,
      address: Resets.url,
      write: (more) => {
        text += more;
      },
    });
    return { exit, text };
  }

  it("lets the owner back in, also without their authenticator app", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const path = "/api/account/two-step";
    const started = await h.send("POST", `${path}/start`, {}, cookie);
    const { secret } = await Harness.json<{ secret: string }>(started);
    const code = Totp.codeAt(secret, h.clock.now());
    await h.send("POST", `${path}/on`, { code }, cookie);
    const { exit, text } = run(h, "mika", "--turn-off-two-step");
    expect(exit).toBe(0);
    // Nothing changes until the link is used.
    const early = await h.send("POST", "/api/sign-in", {
      name: "Mika",
      password: "correct horse battery",
    });
    expect(await early.json()).toHaveProperty("challenge");
    const token = /https:\/\/tasks\.example\.com\/#\/reset\/([\w-]+)/.exec(
      text,
    )?.[1];
    expect(await Resets.reset(h, token ?? "")).toBe(200);
    expect(h.alerts.slice(-2).map(({ title }) => title)).toStrictEqual([
      "Your Waymark password was reset",
      "Two-step sign-in is off for your Waymark account",
    ]);
    const signed = await h.send("POST", "/api/sign-in", {
      name: "Mika",
      password: Resets.next,
    });
    expect(signed.headers.get("set-cookie")).not.toBeNull();
  });

  it("prints the end of the link when it does not know its address", async () => {
    const h = Harness.open();
    await h.signIn();
    let text = "";
    HostReset.run(["Mika"], {
      store: h.store,
      clock: h.clock,
      address: null,
      write: (more) => {
        text += more;
      },
    });
    expect(text).toMatch(/after its last \/, within 1 hour:\n\n#\/reset\//);
  });

  it("makes a link that ends after an hour", async () => {
    const h = Harness.open();
    await h.signIn();
    const { text } = run(h, "Mika");
    const token = /reset\/([\w-]+)/.exec(text)?.[1] ?? "";
    h.clock.advance(Resets.hour);
    expect(await Resets.reset(h, token)).toBe(403);
  });

  it.each([
    [[], 2, "Usage"],
    [["Mika", "Robin"], 2, "Usage"],
    [["Mika", "--force"], 2, "Usage"],
    [["Nobody"], 1, "Accounts: Mika"],
  ])("explains itself after %j", async (args, code, said) => {
    const h = Harness.open();
    await h.signIn();
    const { exit, text } = run(h, ...args);
    expect(exit).toBe(code);
    expect(text).toContain(said);
  });
});

describe("a token that ends", () => {
  it("ends after 90 days when nobody says", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const make = async (body: object): Promise<void> => {
      await h.send("POST", "/api/tokens", body, cookie);
    };
    await make({ name: "Usual", scopes: ["tasks:read", "projects:read"] });
    await make({
      name: "Lasting",
      scopes: ["tasks:read", "projects:read"],
      days: null,
    });
    const response = await h.send("GET", "/api/tokens", undefined, cookie);
    expect(await response.json()).toMatchObject({
      tokens: [
        {
          expiresAt: new Date(
            h.clock.now().getTime() + 90 * 24 * Resets.hour,
          ).toISOString(),
        },
        { expiresAt: null },
      ],
    });
  });

  it("stops working on its day", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const body = {
      name: "Gauge",
      scopes: ["tasks:read", "projects:read"],
      days: 30,
    };
    const made = await h.send("POST", "/api/tokens", body, cookie);
    const { secret } = await Harness.json<{ secret: string }>(made);
    const use = async (): Promise<Response> =>
      h.send("GET", "/api/v1/user", undefined, {
        cookie: undefined,
        headers: {
          authorization: `Bearer ${secret}`,
        },
      });
    h.clock.advance(30 * 24 * Resets.hour - Resets.minute);
    expect((await use()).status).toBe(200);
    h.clock.advance(Resets.minute);
    const refused = await use();
    expect(refused.status).toBe(401);
    expect(await refused.text()).toContain("expired");
  });
});
