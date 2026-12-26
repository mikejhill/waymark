/** @file Tests of what protects an account: passwords, waits after wrong ones, devices, and the record of it all. */

import { describe, expect, it, vi } from "vitest";

import {
  Attempts,
  deviceName,
  networkOf,
  PasswordHasher,
  plainAddress,
  requireGoodPassword,
  requireNoWait,
  WorkQueue,
} from "../src/auth/index.ts";
import {
  FakeClock,
  harness,
  send,
  sessionCookie,
  signedIn,
  type Harness,
} from "./harness.ts";

const PASSWORD = "correct horse battery";
const NEXT = "purple lantern seventeen";
const MINUTE = 60 * 1000;
const PHONE = {
  "user-agent":
    "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/19.0 Mobile/15E148 Safari/604.1",
  "x-forwarded-for": "198.51.100.7",
};
const DEVICE = {
  endpoint: "https://push.example.com/abc",
  p256dh: "key",
  auth: "secret",
};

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

/** Sign in as the owner; returns the response. */
async function signIn(
  h: Harness,
  password = PASSWORD,
  more: Readonly<Record<string, string>> = PHONE,
  name = "Mika",
): Promise<Response> {
  return send(h, "POST", "/api/sign-in", { name, password }, undefined, more);
}

/** Set the server up, and sign in on a phone too; returns the phone's answer. */
async function signedInTwice(h: Harness): Promise<Response> {
  await signedIn(h);
  return signIn(h);
}

/** Read the Security page's data. */
async function report(h: Harness, cookie: string): Promise<Report> {
  const response = await send(
    h,
    "GET",
    "/api/account/security",
    undefined,
    cookie,
  );
  return (await response.json()) as Report;
}

/** Whether a cookie still signs in. */
async function works(h: Harness, cookie: string): Promise<boolean> {
  const response = await send(h, "GET", "/api/mail", undefined, cookie);
  return response.status === 200;
}

/** The code of a refused request. */
async function codeOf(response: Response): Promise<string> {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

describe("password hashes", () => {
  it("verify the right password only", async () => {
    const hasher = new PasswordHasher();
    const hash = await hasher.hash(PASSWORD);
    expect(hash).toMatch(/^argon2id\$65536\$3\$4\$/);
    expect(await hasher.verify(PASSWORD, hash)).toBe(true);
    expect(await hasher.verify("wrong", hash)).toBe(false);
    expect(await hasher.verify("anything", "md5$abc")).toBe(false);
    expect(await hasher.verify("anything", null)).toBe(false);
    expect(hasher.isOutdated(hash)).toBe(false);
    expect(hasher.isOutdated("scrypt$32768$8$1$a$b")).toBe(true);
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
      requireGoodPassword(password, "Mika");
    }).toThrow();
  });

  it.each([PASSWORD, NEXT, "e2e-password-123x9k", "Tr0ub4dor&3xyz"])(
    "takes %s",
    (password) => {
      expect(() => {
        requireGoodPassword(password, "Mika");
      }).not.toThrow();
    },
  );
});

describe("places", () => {
  it.each([
    [PHONE["user-agent"], "Safari on iPhone"],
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
    expect(deviceName(agent)).toBe(name);
  });

  it("writes addresses plainly", () => {
    expect(plainAddress("::ffff:192.0.2.1")).toBe("192.0.2.1");
    expect(plainAddress(" fe80::1%eth0 ")).toBe("fe80::1");
  });

  it("counts one IPv6 network together", () => {
    expect(networkOf("192.0.2.1")).toBe("192.0.2.1");
    expect(networkOf("2001:db8:0:1::5")).toBe("2001:db8:0:1");
    expect(networkOf("2001:0DB8:0:1:a:b:c:d")).toBe("2001:db8:0:1");
    expect(networkOf("::1")).toBe("0:0:0:0");
  });
});

/** Guess wrong once. */
function wrong(attempts: Attempts, key: string): void {
  attempts.open(key);
  attempts.close(key, true);
}

describe("waits", () => {
  it("double up to a quarter of an hour, and end after an hour's peace", () => {
    const clock = new FakeClock();
    const attempts = new Attempts(clock, { free: 2, firstWaitMs: 30_000 });
    wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(0);
    wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(30_000);
    wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(MINUTE);
    for (let i = 0; i < 20; i++) {
      wrong(attempts, "a");
    }
    expect(attempts.wait("a")).toBe(15 * MINUTE);
    expect(attempts.wait("b")).toBe(0);
    clock.advance(60 * MINUTE);
    expect(attempts.wait("a")).toBe(0);
    attempts.cleanUp();
    wrong(attempts, "a");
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
    wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(1000);
    // Neither does a right one take the count from those that are still being checked.
    attempts.open("a");
    attempts.clear("a");
    attempts.close("a", true);
    wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(1000);
    // A right one in between does not start the hour again.
    clock.advance(40 * MINUTE);
    attempts.open("a");
    attempts.close("a", false);
    clock.advance(20 * MINUTE);
    wrong(attempts, "a");
    expect(attempts.wait("a")).toBe(0);
  });

  it("forget the least recent key when too many are made up", () => {
    const attempts = new Attempts(new FakeClock(), {
      free: 1,
      firstWaitMs: 1000,
    });
    wrong(attempts, "first");
    for (let i = 0; i < 10_000; i++) {
      wrong(attempts, String(i));
    }
    expect(attempts.wait("first")).toBe(0);
    expect(attempts.wait("9999")).toBe(1000);
  });

  it("say how long", () => {
    const said = (ms: number) => (): void => {
      requireNoWait(ms);
    };
    expect(said(0)).not.toThrow();
    expect(said(1)).toThrow("try again in 1 second");
    expect(said(59_001)).toThrow("try again in 1 minute");
    expect(said(61_000)).toThrow("try again in 2 minutes");
  });
});

/** Dozens of hashes that are slow on purpose take a while on a small machine. */
const SLOW = { timeout: 60_000 };

describe("sign-in", () => {
  it(
    "counts one password tried on many names from one place",
    SLOW,
    async () => {
      const h = harness();
      await signedIn(h);
      for (let i = 0; i < 30; i++) {
        await signIn(h, "nope nope nope", PHONE, `name ${String(i)}`);
      }
      expect((await signIn(h)).status).toBe(429);
      expect((await signIn(h, PASSWORD, {})).status).toBe(200);
    },
  );

  it(
    "counts tries on one name from many places, but not where it is in use",
    SLOW,
    async () => {
      const h = harness();
      await signedIn(h);
      for (let i = 0; i < 50; i++) {
        await signIn(h, "nope nope nope", {
          "x-forwarded-for": `203.0.113.${String(i)}`,
        });
      }
      expect((await signIn(h)).status).toBe(429);
      // The owner's own network, where they set the server up.
      expect((await signIn(h, PASSWORD, {})).status).toBe(200);
    },
  );

  it("logs a refusal without what was typed", async () => {
    const h = harness();
    await signedIn(h);
    await signIn(h, "nope nope nope", PHONE, "my secret by mistake");
    const line = h.logs.find((text) => text.includes("Sign-in refused"));
    expect(line).toContain("198.51.100.7");
    expect(line).not.toContain("mistake");
  });

  it("tells the account's owner about a new place once, and about guessing once an hour", async () => {
    const h = harness();
    await signedIn(h);
    await signIn(h, PASSWORD, {});
    expect(h.alerts).toStrictEqual([]);
    await signIn(h);
    await signIn(h);
    expect(h.alerts.map(({ title }) => title)).toStrictEqual([
      "New sign-in to Waymark",
    ]);
    expect(h.alerts[0]?.body).toContain(
      "Safari on iPhone, from 198.51.100.7. If this was not you",
    );
    for (let i = 0; i < 8; i++) {
      await signIn(h, "nope nope nope");
      h.clock.advance(4 * MINUTE);
    }
    expect(h.alerts.map(({ title }) => title)).toStrictEqual([
      "New sign-in to Waymark",
      "Wrong passwords for your Waymark account",
    ]);
  });
});

describe("the Security page", () => {
  it("needs a session", async () => {
    const response = await send(harness(), "GET", "/api/account/security");
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("no-store");
  });

  it("lists devices, this one first, and what happened, newest first", async () => {
    const h = harness();
    const laptop = await signedIn(h);
    h.clock.advance(MINUTE);
    await signIn(h);
    const { devices, events } = await report(h, laptop);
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

  it("follows a device that moves, every few minutes", async () => {
    const h = harness();
    const laptop = await signedIn(h);
    const phone = sessionCookie(await signIn(h));
    h.clock.advance(10 * MINUTE);
    await send(h, "GET", "/api/mail", undefined, phone, {
      ...PHONE,
      "x-forwarded-for": "192.0.2.44",
    });
    const { devices } = await report(h, laptop);
    expect(devices.find(({ current }) => !current)).toMatchObject({
      address: "192.0.2.44",
      lastSeenAt: h.clock.now().toISOString(),
    });
  });

  it("signs another device out, and stops its notifications", async () => {
    const h = harness();
    const laptop = await signedIn(h);
    const phone = sessionCookie(await signIn(h));
    await send(h, "POST", "/api/push/subscribe", DEVICE, phone);
    const id = (await report(h, laptop)).devices.find(
      ({ current }) => !current,
    )?.id;
    const end = async (): Promise<Response> =>
      send(h, "POST", "/api/account/sessions/end", { id }, laptop);
    expect((await end()).status).toBe(200);
    expect(await works(h, phone)).toBe(false);
    expect(await works(h, laptop)).toBe(true);
    await send(h, "POST", "/api/push/test", {}, laptop);
    expect(h.pushSender.sent).toStrictEqual([]);
    expect((await end()).status).toBe(404);
    expect((await report(h, laptop)).events[0]).toMatchObject({
      event: "deviceEnded",
      device: "Safari on iPhone",
    });
  });

  it("cannot sign out someone else's device", async () => {
    const h = harness();
    const owner = await signedIn(h);
    const invite = (await (
      await send(h, "POST", "/api/people/invite", {}, owner)
    ).json()) as { token: string };
    const guest = sessionCookie(
      await send(h, "POST", "/api/join", {
        token: invite.token,
        name: "Noor",
        password: NEXT,
      }),
    );
    const id = (await report(h, owner)).devices[0]?.id;
    const response = await send(
      h,
      "POST",
      "/api/account/sessions/end",
      { id },
      guest,
    );
    expect(response.status).toBe(404);
    expect(await works(h, owner)).toBe(true);
  });

  it("signs out everywhere else, and gives this device a new token", async () => {
    const h = harness();
    const laptop = await signedIn(h);
    const phone = sessionCookie(await signIn(h));
    await send(h, "POST", "/api/push/subscribe", DEVICE, phone);
    const response = await send(
      h,
      "POST",
      "/api/account/sessions/end-others",
      {},
      laptop,
    );
    expect(await response.json()).toStrictEqual({ ended: 1 });
    const renewed = sessionCookie(response);
    expect(await works(h, phone)).toBe(false);
    expect(await works(h, laptop)).toBe(false);
    expect(await works(h, renewed)).toBe(true);
    await send(h, "POST", "/api/push/test", {}, renewed);
    expect(h.pushSender.sent).toStrictEqual([]);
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
    send(h, "POST", "/api/account/password", { current, next }, cookie);

  it("needs the current one, signs out everywhere else, and tells", async () => {
    const h = harness();
    const laptop = await signedIn(h);
    const phone = sessionCookie(await signIn(h));
    h.alerts.length = 0;
    const wrong = await change(h, laptop, "nope nope nope", NEXT);
    expect(wrong.status).toBe(403);
    expect(await codeOf(wrong)).toBe("forbidden");
    const changed = await change(h, laptop, PASSWORD, NEXT);
    expect(await changed.json()).toStrictEqual({ ended: 1 });
    expect(await works(h, sessionCookie(changed))).toBe(true);
    expect(await works(h, laptop)).toBe(false);
    expect(await works(h, phone)).toBe(false);
    expect((await signIn(h)).status).toBe(401);
    expect((await signIn(h, NEXT)).status).toBe(200);
    expect(h.alerts[0]?.title).toBe("Your Waymark password was changed");
  });

  it("refuses the same one and an easy one", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    expect((await change(h, cookie, PASSWORD, PASSWORD)).status).toBe(400);
    expect((await change(h, cookie, PASSWORD, "passwordpassword")).status).toBe(
      400,
    );
    expect(await works(h, cookie)).toBe(true);
  });

  it("refuses the same one typed another way", async () => {
    const h = harness();
    const typed = "caf\u00E9 lantern seventeen";
    const response = await send(h, "POST", "/api/setup", {
      name: "Mika",
      password: typed,
    });
    const cookie = sessionCookie(response);
    expect(
      (await change(h, cookie, typed, typed.normalize("NFD"))).status,
    ).toBe(400);
  });

  it("lets only one of two at the same time through", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const answers = await Promise.all([
      change(h, cookie, PASSWORD, NEXT),
      change(h, cookie, PASSWORD, "marble kitchen satellite"),
    ]);
    const statuses = answers.map(({ status }) => status);
    expect(statuses.toSorted()).toStrictEqual([200, 409]);
    const next = statuses[0] === 200 ? NEXT : "marble kitchen satellite";
    expect((await signIn(h, next)).status).toBe(200);
  });

  it("makes no account, token, or link that cannot be noted", async () => {
    const h = harness();
    const failing = vi
      .spyOn(h.store, "insertSecurityEvent")
      .mockImplementation(() => {
        throw new Error("disk full");
      });
    const setup = async (): Promise<Response> =>
      send(h, "POST", "/api/setup", { name: "Mika", password: PASSWORD });
    expect((await setup()).status).toBe(500);
    expect(h.store.countUsers()).toBe(0);
    failing.mockRestore();
    const cookie = sessionCookie(await setup());
    vi.spyOn(h.store, "insertSecurityEvent").mockImplementation(() => {
      throw new Error("disk full");
    });
    const body = { name: "Kitchen", access: "read" };
    expect((await send(h, "POST", "/api/tokens", body, cookie)).status).toBe(
      500,
    );
    expect((await send(h, "POST", "/api/feed", {}, cookie)).status).toBe(500);
    const list = await send(h, "GET", "/api/tokens", undefined, cookie);
    expect(await list.json()).toStrictEqual({ tokens: [] });
    const feed = await send(h, "GET", "/api/feed", undefined, cookie);
    expect(await feed.json()).toStrictEqual({ active: false });
  });

  it("changes nothing when it cannot be noted", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    vi.spyOn(h.store, "insertSecurityEvent").mockImplementationOnce(() => {
      throw new Error("disk full");
    });
    expect((await change(h, cookie, PASSWORD, NEXT)).status).toBe(500);
    expect(await works(h, cookie)).toBe(true);
    expect((await signIn(h)).status).toBe(200);
  });

  it("makes guesses at the current one wait", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    for (let i = 0; i < 5; i++) {
      await change(h, cookie, "nope nope nope", NEXT);
    }
    expect((await change(h, cookie, PASSWORD, NEXT)).status).toBe(429);
    h.clock.advance(MINUTE);
    expect((await change(h, cookie, PASSWORD, NEXT)).status).toBe(200);
  });

  it("does nothing when the session ends meanwhile", async () => {
    const h = harness();
    const laptop = await signedIn(h);
    const phone = sessionCookie(await signIn(h));
    const id = (await report(h, laptop)).devices.find(
      ({ current }) => !current,
    )?.id;
    const changing = change(h, phone, PASSWORD, NEXT);
    // The password is being checked by now.
    await new Promise((resolve) => setTimeout(resolve, 5));
    await send(h, "POST", "/api/account/sessions/end", { id }, laptop);
    expect((await changing).status).toBe(401);
    expect((await signIn(h)).status).toBe(200);
  });
});

describe("steps that give lasting access", () => {
  it.each([
    ["/api/tokens", { name: "Script", access: "read" }, "tokenMade"],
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
      const h = harness();
      const cookie = await signedIn(h);
      h.clock.advance(16 * MINUTE);
      const act = async (): Promise<Response> =>
        send(h, "POST", url, body, cookie);
      const refused = await act();
      expect(refused.status).toBe(403);
      expect(await codeOf(refused)).toBe("confirmPassword");
      const confirm = async (password: string): Promise<Response> =>
        send(h, "POST", "/api/account/confirm", { password }, cookie);
      expect((await confirm("nope nope nope")).status).toBe(403);
      expect((await confirm(PASSWORD)).status).toBe(200);
      const done = await act();
      expect(done.status).toBe(200);
      expect((await report(h, cookie)).events[0]?.event).toBe(event);
      h.clock.advance(16 * MINUTE);
      expect((await act()).status).toBe(403);
    },
  );

  it("lets reading and revoking go on", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    h.clock.advance(16 * MINUTE);
    const read = await send(h, "GET", "/api/tokens", undefined, cookie);
    const revoke = await send(
      h,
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
    const h = harness();
    const laptop = await signedIn(h);
    const phone = sessionCookie(await signIn(h));
    await send(h, "POST", "/api/push/subscribe", DEVICE, phone);
    await send(h, "POST", "/api/sign-out", {}, phone);
    await send(h, "POST", "/api/push/test", {}, laptop);
    expect(h.pushSender.sent).toStrictEqual([]);

    const again = sessionCookie(await signIn(h));
    // The server no longer knows for whom they were on; only the browser can say that.
    const unknown = await send(h, "POST", "/api/push/renew", DEVICE, again);
    expect(await unknown.json()).toStrictEqual({ subscribed: false });
    await send(h, "POST", "/api/push/subscribe", DEVICE, again);
    const renewed = await send(h, "POST", "/api/push/renew", DEVICE, again);
    expect(await renewed.json()).toStrictEqual({ subscribed: true });
    await send(h, "POST", "/api/push/test", {}, laptop);
    expect(h.pushSender.sent).toHaveLength(1);

    const invite = (await (
      await send(h, "POST", "/api/people/invite", {}, laptop)
    ).json()) as { token: string };
    const guest = sessionCookie(
      await send(h, "POST", "/api/join", {
        token: invite.token,
        name: "Noor",
        password: NEXT,
      }),
    );
    const refused = await send(h, "POST", "/api/push/renew", DEVICE, guest);
    expect(await refused.json()).toStrictEqual({ subscribed: false });
  });
});

describe("notifications of a session that is over", () => {
  it("say so once, without what the reminder was about", async () => {
    const h = harness();
    const phone = sessionCookie(await signedInTwice(h));
    await send(h, "POST", "/api/push/subscribe", DEVICE, phone);
    h.clock.advance(31 * 24 * 60 * MINUTE);
    const cookie = sessionCookie(await signIn(h));
    const test = async (): Promise<Response> =>
      send(h, "POST", "/api/push/test", {}, cookie);
    await test();
    await test();
    expect(h.pushSender.sent).toHaveLength(1);
    expect(h.pushSender.sent[0]?.message).toContain("Open Waymark");
    expect(h.pushSender.sent[0]?.message).not.toContain("Notifications Work");
    // Signing in on that device again is all it takes.
    const again = sessionCookie(await signIn(h));
    const renewed = await send(h, "POST", "/api/push/renew", DEVICE, again);
    expect(await renewed.json()).toStrictEqual({ subscribed: true });
    await test();
    expect(h.pushSender.sent).toHaveLength(2);
    expect(h.pushSender.sent[1]?.message).toContain("Notifications Work");
  });
});

describe("cleaning up", () => {
  it("forgets sessions that are over and events after 90 days", async () => {
    const h = harness();
    await signedIn(h);
    h.clock.advance(91 * 24 * 60 * MINUTE);
    h.auth.cleanUp();
    const cookie = sessionCookie(await signIn(h));
    const { devices, events } = await report(h, cookie);
    expect(devices).toHaveLength(1);
    expect(events.map(({ event }) => event)).toStrictEqual(["signedIn"]);
  });
});
