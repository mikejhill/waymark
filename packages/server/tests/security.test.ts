/** @file Tests of what protects an account: passwords, waits after wrong ones, devices, and the record of it all. */

import { describe, expect, it, vi } from "vitest";

import {
  Attempts,
  Devices,
  Networks,
  PasswordHasher,
  PasswordRules,
  WorkQueue,
} from "../src/auth/index.ts";
import { Harness, FakeClock } from "./harness.ts";

/** What the Security page gets. */
interface Report {
  devices: {
    id: string;
    device: string;
    address: string;
    current: boolean;
    lastSeenAt: string;
  }[];
  events: { event: string; device: string; address: string }[];
}

describe("password hashes", () => {
  it("verify the right password only", async () => {
    const hasher = new PasswordHasher();
    const hash = await hasher.hash(OwnDevices.password);
    expect(hash).toMatch(/^argon2id\$65536\$3\$4\$/);
    expect(await hasher.verify(OwnDevices.password, hash)).toBe(true);
    expect(await hasher.verify("wrong", hash)).toBe(false);
    expect(await hasher.verify("anything", "md5$abc")).toBe(false);
    expect(await hasher.verify("anything", null)).toBe(false);
    expect(PasswordHasher.isOutdated(hash)).toBe(false);
    expect(PasswordHasher.isOutdated("scrypt$32768$8$1$a$b")).toBe(true);
  });

  it("do not depend on how a keyboard composes letters", async () => {
    const hasher = new PasswordHasher();
    const hash = await hasher.hash("caf\u00E9 au lait matin");
    expect(await hasher.verify("cafe\u0301 au lait matin", hash)).toBe(true);
  });

  it("are worked out a few at a time, and no more wait than can", async () => {
    const queue = new WorkQueue(1, 1);
    let release = (): void => undefined;
    const first = queue.run(
      async () =>
        new Promise<string>((resolve) => {
          release = () => {
            resolve("first");
          };
        }),
    );
    const second = queue.run(async () => Promise.reject(new Error("second")));
    await expect(
      queue.run(async () => Promise.resolve()),
    ).rejects.toMatchObject({
      status: 429,
      retryAfter: 5,
    });
    release();
    await expect(first).resolves.toBe("first");
    await expect(second).rejects.toThrow("second");
    await expect(queue.run(async () => Promise.resolve("third"))).resolves.toBe(
      "third",
    );
  });
});

describe("new passwords", () => {
  it.each([
    "too short",
    "x".repeat(257),
    "aaaaaaaaaaaaaaaa",
    "123456789012",
    "passwordpassword",
    "Password123456",
    "mika mika mika 1",
    "qwertyuiop123",
    // Six characters, though each takes two units to store.
    "\u{1F511}\u{1F30A}\u{1F3EE}\u{1F6F0}\u{1F9ED}\u{1F4DA}",
  ])("refuses %s", (password) => {
    expect(() => {
      PasswordRules.require(password, "Mika");
    }).toThrow();
  });

  it.each([
    OwnDevices.password,
    OwnDevices.next,
    "e2e-password-123x9k",
    "Tr0ub4dor&3xyz",
  ])("takes %s", (password) => {
    expect(() => {
      PasswordRules.require(password, "Mika");
    }).not.toThrow();
  });
});

describe("places", () => {
  it.each([
    [OwnDevices.phone["user-agent"], "Safari on iPhone"],
    [
      "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36 Edg/140.0.0.0",
      "Edge on Windows",
    ],
    [
      "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
      "Firefox on Linux",
    ],
    ["curl/8.0", ""],
    [undefined, ""],
  ])("names %s", (agent, name) => {
    expect(Devices.nameOf(agent)).toBe(name);
  });

  it("writes addresses plainly", () => {
    expect(Networks.plain("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(Networks.plain(" fe80::1%eth0 ")).toBe("fe80::1");
  });

  it("counts one IPv6 network together", () => {
    expect(Networks.networkOf("192.0.2.1")).toBe("192.0.2.1");
    expect(Networks.networkOf("2001:db8:0:1::5")).toBe("2001:db8:0:1");
    expect(Networks.networkOf("2001:0DB8:0:1:a:b:c:d")).toBe("2001:db8:0:1");
    expect(Networks.networkOf("::1")).toBe("0:0:0:0");
  });
});

describe("waits", () => {
  it("double up to a quarter of an hour, and end after an hour's peace", () => {
    const clock = new FakeClock();
    const attempts = new Attempts(clock, { free: 2, firstWaitMs: 30_000 });
    OwnDevices.wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(0);
    OwnDevices.wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(30_000);
    OwnDevices.wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(OwnDevices.minute);
    for (let i = 0; i < 20; i++) {
      OwnDevices.wrong(attempts, "a");
    }
    expect(attempts.wait("a")).toBe(15 * OwnDevices.minute);
    expect(attempts.wait("b")).toBe(0);
    clock.advance(60 * OwnDevices.minute);
    expect(attempts.wait("a")).toBe(0);
    attempts.cleanUp();
    OwnDevices.wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(0);
  });

  it("count guesses that are still being checked, and forget the right ones", () => {
    const clock = new FakeClock();
    const attempts = new Attempts(clock, { free: 2, firstWaitMs: 1000 });
    attempts.open("a");
    attempts.open("a");
    expect(attempts.wait("a")).toBe(1000);
    attempts.close("a", false);
    expect(attempts.wait("a")).toBe(0);
    attempts.close("a", true);
    OwnDevices.wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(1000);
    // Neither does a right one take the count from those that are still being checked.
    attempts.open("a");
    attempts.clear("a");
    attempts.close("a", true);
    OwnDevices.wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(1000);
    // A right one in between does not start the hour again.
    clock.advance(40 * OwnDevices.minute);
    attempts.open("a");
    attempts.close("a", false);
    clock.advance(20 * OwnDevices.minute);
    OwnDevices.wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(0);
  });

  it("forget the least recent key when too many are made up", () => {
    const attempts = new Attempts(new FakeClock(), {
      free: 1,
      firstWaitMs: 1000,
    });
    OwnDevices.wrong(attempts, "first");
    for (let i = 0; i < 10_000; i++) {
      OwnDevices.wrong(attempts, String(i));
    }
    expect(attempts.wait("first")).toBe(0);
    expect(attempts.wait("9999")).toBe(1000);
  });

  it("say how long", () => {
    const said = (ms: number) => (): void => {
      Attempts.requireNoWait(ms);
    };
    expect(said(0)).not.toThrow();
    expect(said(1)).toThrow("try again in 1 second");
    expect(said(59_001)).toThrow("try again in 1 minute");
    expect(said(61_000)).toThrow("try again in 2 minutes");
  });
});

/** Signs in on devices, and reads what the account says about them. */
class OwnDevices {
  static readonly password = "correct horse battery";
  static readonly next = "purple lantern seventeen";
  static readonly minute = 60 * 1000;
  static readonly phone = {
    "user-agent":
      "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1",
    "x-forwarded-for": "198.51.100.7",
  };
  static readonly device = {
    endpoint: "https://push.example.com/abc",
    p256dh: "key",
    auth: "secret",
  };
  /** Dozens of hashes that are slow on purpose take a while on a small machine. */
  static readonly slow = { timeout: 60_000 };

  /** Sign in as the owner; returns the response. */
  static async signIn(
    h: Harness,
    password = OwnDevices.password,
    more: Readonly<Record<string, string>> = OwnDevices.phone,
    name = "Mika",
  ): Promise<Response> {
    return h.send(
      "POST",
      "/api/sign-in",
      { name, password },
      { cookie: undefined, headers: more },
    );
  }

  /** Set the server up, and sign in on a phone too; returns the phone's answer. */
  static async signedInTwice(h: Harness): Promise<Response> {
    await h.signIn();
    return OwnDevices.signIn(h);
  }

  /** Read the Security page's data. */
  static async report(h: Harness, cookie: string): Promise<Report> {
    const response = await h.send(
      "GET",
      "/api/account/security",
      undefined,
      cookie,
    );
    return Harness.json<Report>(response);
  }

  /** Whether a cookie still signs in. */
  static async works(h: Harness, cookie: string): Promise<boolean> {
    const response = await h.send("GET", "/api/mail", undefined, cookie);
    return response.status === 200;
  }

  /** The code of a refused request. */
  static async codeOf(response: Response): Promise<string> {
    const body = await Harness.json<{ error: { code: string } }>(response);
    return body.error.code;
  }

  /** Guess wrong once. */
  static wrong(attempts: Attempts, key: string): void {
    attempts.open(key);
    attempts.close(key, true);
  }
}

describe("sign-in", () => {
  it(
    "counts one password tried on many names from one place",
    OwnDevices.slow,
    async () => {
      const h = Harness.open();
      await h.signIn();
      for (let i = 0; i < 30; i++) {
        await OwnDevices.signIn(
          h,
          "nope nope nope",
          OwnDevices.phone,
          `name ${String(i)}`,
        );
      }
      expect((await OwnDevices.signIn(h)).status).toBe(429);
      expect((await OwnDevices.signIn(h, OwnDevices.password, {})).status).toBe(
        200,
      );
    },
  );

  it(
    "counts tries on one name from many places, but not where it is in use",
    OwnDevices.slow,
    async () => {
      const h = Harness.open();
      await h.signIn();
      for (let i = 0; i < 50; i++) {
        await OwnDevices.signIn(h, "nope nope nope", {
          "x-forwarded-for": `203.0.113.${String(i)}`,
        });
      }
      expect((await OwnDevices.signIn(h)).status).toBe(429);
      // The owner's own network, where they set the server up.
      expect((await OwnDevices.signIn(h, OwnDevices.password, {})).status).toBe(
        200,
      );
    },
  );

  it("logs a refusal without what was typed", async () => {
    const h = Harness.open();
    await h.signIn();
    await OwnDevices.signIn(
      h,
      "nope nope nope",
      OwnDevices.phone,
      "my secret by mistake",
    );
    const line = h.logs.find((text) => text.includes("Sign-in refused"));
    expect(line).toContain("198.51.100.7");
    expect(line).not.toContain("mistake");
  });

  it(
    "tells the account's owner about a new place once, and about guessing once an hour",
    OwnDevices.slow,
    async () => {
      const h = Harness.open();
      await h.signIn();
      await OwnDevices.signIn(h, OwnDevices.password, {});
      expect(h.alerts).toStrictEqual([]);
      await OwnDevices.signIn(h);
      await OwnDevices.signIn(h);
      expect(h.alerts.map(({ title }) => title)).toStrictEqual([
        "New sign-in to Waymark",
      ]);
      expect(h.alerts[0]?.body).toContain(
        "Safari on iPhone, from 198.51.100.7. If this was not you",
      );
      for (let i = 0; i < 8; i++) {
        await OwnDevices.signIn(h, "nope nope nope");
        h.clock.advance(4 * OwnDevices.minute);
      }
      expect(h.alerts.map(({ title }) => title)).toStrictEqual([
        "New sign-in to Waymark",
        "Wrong passwords for your Waymark account",
      ]);
    },
  );
});

describe("the Security page", () => {
  it("needs a session", async () => {
    const response = await Harness.open().send("GET", "/api/account/security");
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("lists devices, this one first, and what happened, newest first", async () => {
    const h = Harness.open();
    const laptop = await h.signIn();
    h.clock.advance(OwnDevices.minute);
    await OwnDevices.signIn(h);
    const { devices, events } = await OwnDevices.report(h, laptop);
    expect(devices).toMatchObject([
      { device: "", address: "unknown", current: true },
      { device: "Safari on iPhone", address: "198.51.100.7", current: false },
    ]);
    expect(events.map(({ event }) => event)).toStrictEqual([
      "signedIn",
      "accountMade",
    ]);
    expect(JSON.stringify(devices)).not.toMatch(/hash|confirmed/i);
  });

  it.each([1, 10])("follows a device that moves after %d min", async (time) => {
    const h = Harness.open();
    const laptop = await h.signIn();
    const phone = Harness.cookieOf(await OwnDevices.signIn(h));
    h.clock.advance(time * OwnDevices.minute);
    await h.send("GET", "/api/mail", undefined, {
      cookie: phone,
      headers: {
        ...OwnDevices.phone,
        "x-forwarded-for": "192.0.2.44",
      },
    });
    const { devices } = await OwnDevices.report(h, laptop);
    expect(devices.find(({ current }) => !current)).toMatchObject({
      address: "192.0.2.44",
      // Where it signed in is still known.
      firstAddress: "198.51.100.7",
      lastSeenAt: h.clock.now().toISOString(),
    });
  });

  it("signs another device out, and stops its notifications", async () => {
    const h = Harness.open();
    const laptop = await h.signIn();
    const phone = Harness.cookieOf(await OwnDevices.signIn(h));
    await h.send("POST", "/api/push/subscribe", OwnDevices.device, phone);
    const id = (await OwnDevices.report(h, laptop)).devices.find(
      ({ current }) => !current,
    )?.id;
    const end = async (): Promise<Response> =>
      h.send("POST", "/api/account/sessions/end", { id }, laptop);
    expect((await end()).status).toBe(200);
    expect(await OwnDevices.works(h, phone)).toBe(false);
    expect(await OwnDevices.works(h, laptop)).toBe(true);
    await h.send("POST", "/api/push/test", {}, laptop);
    expect(h.pushSender.sent).toStrictEqual([]);
    expect((await end()).status).toBe(404);
    expect((await OwnDevices.report(h, laptop)).events[0]).toMatchObject({
      event: "deviceEnded",
      device: "Safari on iPhone",
    });
  });

  it("cannot sign out someone else's device", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const invite = await Harness.json<{ token: string }>(
      await h.send("POST", "/api/people/invite", {}, owner),
    );
    const guest = Harness.cookieOf(
      await h.send("POST", "/api/join", {
        token: invite.token,
        name: "Noor",
        password: OwnDevices.next,
      }),
    );
    const id = (await OwnDevices.report(h, owner)).devices[0]?.id;
    const response = await h.send(
      "POST",
      "/api/account/sessions/end",
      { id },
      guest,
    );
    expect(response.status).toBe(404);
    expect(await OwnDevices.works(h, owner)).toBe(true);
  });

  it("signs out everywhere else, and gives this device a new token", async () => {
    const h = Harness.open();
    const laptop = await h.signIn();
    const phone = Harness.cookieOf(await OwnDevices.signIn(h));
    await h.send("POST", "/api/push/subscribe", OwnDevices.device, phone);
    const response = await h.send(
      "POST",
      "/api/account/sessions/end-others",
      {},
      laptop,
    );
    expect(await response.json()).toStrictEqual({ ended: 1 });
    const renewed = Harness.cookieOf(response);
    expect(await OwnDevices.works(h, phone)).toBe(false);
    expect(await OwnDevices.works(h, laptop)).toBe(false);
    expect(await OwnDevices.works(h, renewed)).toBe(true);
    await h.send("POST", "/api/push/test", {}, renewed);
    expect(h.pushSender.sent).toStrictEqual([]);
  });

  it("signs out everywhere at once, here too", async () => {
    const h = Harness.open();
    const laptop = await h.signIn();
    const phone = Harness.cookieOf(await OwnDevices.signIn(h));
    await h.send("POST", "/api/sign-out", { from: "everywhere" }, laptop);
    // A session that is over cannot end the others, and has to say so.
    const late = { from: "everywhere" };
    const answer = await h.send("POST", "/api/sign-out", late, laptop);
    expect(answer.status).toBe(401);
    expect(await OwnDevices.works(h, laptop)).toBe(false);
    expect(await OwnDevices.works(h, phone)).toBe(false);
  });

  it("signs nobody out everywhere for a page that belongs to another account", async () => {
    const h = Harness.open();
    const laptop = await h.signIn();
    const answer = await h.app.request("/api/sign-out", {
      method: "POST",
      headers: {
        cookie: laptop,
        "content-type": "application/json",
        "x-waymark-client": "web",
        "x-waymark-user": "someone-else",
      },
      body: JSON.stringify({ from: "everywhere" }),
    });
    expect(answer.status).toBe(401);
    expect(await OwnDevices.works(h, laptop)).toBe(true);
  });
});

describe("changing the password", () => {
  /** Ask for the change. */
  const change = async (
    h: Harness,
    cookie: string,
    current: string,
    next: string,
  ): Promise<Response> =>
    h.send("POST", "/api/account/password", { current, next }, cookie);

  it("needs the current one, signs out everywhere else, and tells", async () => {
    const h = Harness.open();
    const laptop = await h.signIn();
    const phone = Harness.cookieOf(await OwnDevices.signIn(h));
    h.alerts.length = 0;
    const wrong = await change(h, laptop, "nope nope nope", OwnDevices.next);
    expect(wrong.status).toBe(403);
    expect(await OwnDevices.codeOf(wrong)).toBe("forbidden");
    const changed = await change(
      h,
      laptop,
      OwnDevices.password,
      OwnDevices.next,
    );
    expect(await changed.json()).toStrictEqual({ ended: 1 });
    expect(await OwnDevices.works(h, Harness.cookieOf(changed))).toBe(true);
    expect(await OwnDevices.works(h, laptop)).toBe(false);
    expect(await OwnDevices.works(h, phone)).toBe(false);
    expect((await OwnDevices.signIn(h)).status).toBe(401);
    expect((await OwnDevices.signIn(h, OwnDevices.next)).status).toBe(200);
    expect(h.alerts[0]?.title).toBe("Your Waymark password was changed");
  });

  it("refuses the same one and an easy one", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    expect(
      (await change(h, cookie, OwnDevices.password, OwnDevices.password))
        .status,
    ).toBe(400);
    expect(
      (await change(h, cookie, OwnDevices.password, "passwordpassword")).status,
    ).toBe(400);
    expect(await OwnDevices.works(h, cookie)).toBe(true);
  });

  it("refuses the same one typed another way", async () => {
    const h = Harness.open();
    const typed = "caf\u00E9 lantern seventeen";
    const response = await h.send("POST", "/api/setup", {
      name: "Mika",
      password: typed,
    });
    const cookie = Harness.cookieOf(response);
    expect(
      (await change(h, cookie, typed, typed.normalize("NFD"))).status,
    ).toBe(400);
  });

  it("lets only one of two at the same time through", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const answers = await Promise.all([
      change(h, cookie, OwnDevices.password, OwnDevices.next),
      change(h, cookie, OwnDevices.password, "marble kitchen satellite"),
    ]);
    const statuses = answers.map(({ status }) => status);
    expect(statuses.toSorted()).toStrictEqual([200, 409]);
    const next =
      statuses[0] === 200 ? OwnDevices.next : "marble kitchen satellite";
    expect((await OwnDevices.signIn(h, next)).status).toBe(200);
  });

  it("makes no account, token, or link that cannot be noted", async () => {
    const h = Harness.open();
    const failing = vi
      .spyOn(h.store.securityEvents, "insert")
      .mockImplementation(() => {
        throw new Error("disk full");
      });
    const setup = async (): Promise<Response> =>
      h.send("POST", "/api/setup", {
        name: "Mika",
        password: OwnDevices.password,
      });
    expect((await setup()).status).toBe(500);
    expect(h.store.users.count()).toBe(0);
    failing.mockRestore();
    const cookie = Harness.cookieOf(await setup());
    vi.spyOn(h.store.securityEvents, "insert").mockImplementation(() => {
      throw new Error("disk full");
    });
    const body = { name: "Kitchen", scopes: ["tasks:read", "projects:read"] };
    expect((await h.send("POST", "/api/tokens", body, cookie)).status).toBe(
      500,
    );
    expect((await h.send("POST", "/api/feed", {}, cookie)).status).toBe(500);
    const list = await h.send("GET", "/api/tokens", undefined, cookie);
    expect(await list.json()).toStrictEqual({ tokens: [] });
    const feed = await h.send("GET", "/api/feed", undefined, cookie);
    expect(await feed.json()).toStrictEqual({ active: false });
  });

  it("changes nothing when it cannot be noted", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    vi.spyOn(h.store.securityEvents, "insert").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    expect(
      (await change(h, cookie, OwnDevices.password, OwnDevices.next)).status,
    ).toBe(500);
    expect(await OwnDevices.works(h, cookie)).toBe(true);
    expect((await OwnDevices.signIn(h)).status).toBe(200);
  });

  it("makes guesses at the current one wait", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    for (let i = 0; i < 5; i++) {
      await change(h, cookie, "nope nope nope", OwnDevices.next);
    }
    expect(
      (await change(h, cookie, OwnDevices.password, OwnDevices.next)).status,
    ).toBe(429);
    h.clock.advance(OwnDevices.minute);
    expect(
      (await change(h, cookie, OwnDevices.password, OwnDevices.next)).status,
    ).toBe(200);
  });

  it("does nothing when the session ends meanwhile", async () => {
    const h = Harness.open();
    const laptop = await h.signIn();
    const phone = Harness.cookieOf(await OwnDevices.signIn(h));
    const id = (await OwnDevices.report(h, laptop)).devices.find(
      ({ current }) => !current,
    )?.id;
    const changing = change(h, phone, OwnDevices.password, OwnDevices.next);
    // The password is being checked by now.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await h.send("POST", "/api/account/sessions/end", { id }, laptop);
    expect((await changing).status).toBe(401);
    expect((await OwnDevices.signIn(h)).status).toBe(200);
  });
});

describe("steps that give lasting access", () => {
  it.each([
    [
      "/api/tokens",
      { name: "Script", scopes: ["tasks:read", "projects:read"] },
      "tokenMade",
    ],
    ["/api/feed", {}, "feedMade"],
    [
      "/api/webhooks",
      { url: "https://example.com/hook", topics: ["added"] },
      "webhookMade",
    ],
    // An invite is not noted, so what was before is last.
    ["/api/people/invite", {}, "accountMade"],
  ])(
    "ask for the password again after a while: %s",
    async (url, body, event) => {
      const h = Harness.open();
      const cookie = await h.signIn();
      h.clock.advance(16 * OwnDevices.minute);
      const act = async (): Promise<Response> =>
        h.send("POST", url, body, cookie);
      const refused = await act();
      expect(refused.status).toBe(403);
      expect(await OwnDevices.codeOf(refused)).toBe("confirmPassword");
      const confirm = async (password: string): Promise<Response> =>
        h.send("POST", "/api/account/confirm", { password }, cookie);
      expect((await confirm("nope nope nope")).status).toBe(403);
      expect((await confirm(OwnDevices.password)).status).toBe(200);
      const done = await act();
      expect(done.status).toBe(200);
      expect((await OwnDevices.report(h, cookie)).events[0]?.event).toBe(event);
      h.clock.advance(16 * OwnDevices.minute);
      expect((await act()).status).toBe(403);
    },
  );

  it("lets reading and revoking go on", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    h.clock.advance(16 * OwnDevices.minute);
    const read = await h.send("GET", "/api/tokens", undefined, cookie);
    const revoke = await h.send(
      "POST",
      "/api/tokens/revoke",
      { id: "x" },
      cookie,
    );
    expect([read.status, revoke.status]).toStrictEqual([200, 200]);
  });
});

describe("notifications after signing in again", () => {
  it("come back on for the same person, and stay off for another", async () => {
    const h = Harness.open();
    const laptop = await h.signIn();
    const phone = Harness.cookieOf(await OwnDevices.signIn(h));
    await h.send("POST", "/api/push/subscribe", OwnDevices.device, phone);
    await h.send("POST", "/api/sign-out", {}, phone);
    await h.send("POST", "/api/push/test", {}, laptop);
    expect(h.pushSender.sent).toStrictEqual([]);

    const again = Harness.cookieOf(await OwnDevices.signIn(h));
    // The server no longer knows for whom they were on; only the browser can say that.
    const unknown = await h.send(
      "POST",
      "/api/push/renew",
      OwnDevices.device,
      again,
    );
    expect(await unknown.json()).toStrictEqual({ subscribed: false });
    await h.send("POST", "/api/push/subscribe", OwnDevices.device, again);
    const renewed = await h.send(
      "POST",
      "/api/push/renew",
      OwnDevices.device,
      again,
    );
    expect(await renewed.json()).toStrictEqual({ subscribed: true });
    await h.send("POST", "/api/push/test", {}, laptop);
    expect(h.pushSender.sent).toHaveLength(1);

    const invite = await Harness.json<{ token: string }>(
      await h.send("POST", "/api/people/invite", {}, laptop),
    );
    const guest = Harness.cookieOf(
      await h.send("POST", "/api/join", {
        token: invite.token,
        name: "Noor",
        password: OwnDevices.next,
      }),
    );
    const refused = await h.send(
      "POST",
      "/api/push/renew",
      OwnDevices.device,
      guest,
    );
    expect(await refused.json()).toStrictEqual({ subscribed: false });
  });
});

describe("notifications of a session that is over", () => {
  it("say so once, without what the reminder was about", async () => {
    const h = Harness.open();
    const phone = Harness.cookieOf(await OwnDevices.signedInTwice(h));
    await h.send("POST", "/api/push/subscribe", OwnDevices.device, phone);
    h.clock.advance(31 * 24 * 60 * OwnDevices.minute);
    const cookie = Harness.cookieOf(await OwnDevices.signIn(h));
    const test = async (): Promise<Response> =>
      h.send("POST", "/api/push/test", {}, cookie);
    await test();
    await test();
    expect(h.pushSender.sent).toHaveLength(1);
    expect(h.pushSender.sent[0]?.message).toContain("Open Waymark");
    expect(h.pushSender.sent[0]?.message).not.toContain("Notifications Work");
    // Signing in on that device again is all it takes.
    const again = Harness.cookieOf(await OwnDevices.signIn(h));
    const renewed = await h.send(
      "POST",
      "/api/push/renew",
      OwnDevices.device,
      again,
    );
    expect(await renewed.json()).toStrictEqual({ subscribed: true });
    await test();
    expect(h.pushSender.sent).toHaveLength(2);
    expect(h.pushSender.sent[1]?.message).toContain("Notifications Work");
  });
});

describe("cleaning up", () => {
  it("forgets sessions that are over, and no events but the oldest of very many", async () => {
    const h = Harness.open();
    await h.signIn();
    h.clock.advance(91 * 24 * 60 * OwnDevices.minute);
    const userId = h.store.users.all()[0]?.id ?? "";
    for (let count = 0; count < 1005; count++) {
      h.store.securityEvents.insert(userId, {
        at: h.clock.now().toISOString(),
        event: "guessed",
        address: String(count),
        device: "",
      });
    }
    h.auth.cleanUp();
    const cookie = Harness.cookieOf(await OwnDevices.signIn(h));
    const { devices } = await OwnDevices.report(h, cookie);
    expect(devices).toHaveLength(1);
    const kept = h.store.securityEvents.of(userId, 5000);
    expect(kept.filter(({ event }) => event === "guessed")).toHaveLength(1000);
    expect(kept.at(-1)).toMatchObject({ event: "accountMade" });
    // Nor do many of one kind hide the others from the account.
    const { events } = await OwnDevices.report(h, cookie);
    expect(events.at(-1)).toMatchObject({ event: "accountMade" });
  });
});
