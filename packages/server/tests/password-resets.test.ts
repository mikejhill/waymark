/** @file Tests of getting back in: links that set a new password, the recovery address, and the command for the host. */

import { describe, expect, it, vi } from "vitest";

import { resetFromHost, totp } from "../src/auth/index.ts";
import { PushService } from "../src/push/index.ts";
import {
  harness,
  send,
  sessionCookie,
  signedIn,
  type Harness,
} from "./harness.ts";

const PASSWORD = "correct horse battery";
const NEXT = "seven violet anchors";
const URL = "https://tasks.example.com";
const ADDRESS = "robin@example.com";
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
/** Longer than the server waits before it acts on a request for a link. */
const SETTLE_MS = 150;

/** A server that can email links, with an owner and another person. */
async function pair(
  publicUrl: string | null = URL,
): Promise<{ h: Harness; owner: string; robin: string; id: string }> {
  const h = harness(null, null, publicUrl);
  const owner = await signedIn(h);
  const invited = await send(h, "POST", "/api/people/invite", {}, owner);
  const { token } = (await invited.json()) as { token: string };
  const joined = await send(h, "POST", "/api/join", {
    token,
    name: "Robin",
    password: PASSWORD,
  });
  const id = h.store.findUser({ name: "Robin" })?.id ?? "";
  return { h, owner, robin: sessionCookie(joined), id };
}

/** Make a link for someone as the owner. */
async function linkFor(h: Harness, owner: string, id: string): Promise<string> {
  const response = await send(h, "POST", "/api/people/reset", { id }, owner);
  expect(response.status).toBe(200);
  return ((await response.json()) as { token: string }).token;
}

/** Set a new password with a link; returns the status. */
async function reset(
  h: Harness,
  token: string,
  password = NEXT,
): Promise<number> {
  return (await send(h, "POST", "/api/reset", { token, password })).status;
}

/** Sign in as Robin; returns the answer. */
async function signIn(h: Harness, password: string): Promise<Response> {
  return send(h, "POST", "/api/sign-in", { name: "Robin", password });
}

/** Give Robin a recovery address. */
async function setAddress(
  h: Harness,
  cookie: string,
  address = ADDRESS,
): Promise<void> {
  const path = "/api/account/recovery-email";
  expect(
    (await send(h, "POST", `${path}/propose`, { address }, cookie)).status,
  ).toBe(200);
  const code = /^\d{6}/.exec(h.mailSender.sent.at(-1)?.subject ?? "")?.[0];
  expect(h.mailSender.sent.at(-1)?.to).toBe(address);
  const accepted = await send(h, "POST", `${path}/accept`, { code }, cookie);
  expect(await accepted.json()).toStrictEqual({ address });
}

/** Ask for a link by email. */
async function ask(h: Harness, name = "Robin"): Promise<Response> {
  const response = await send(h, "POST", "/api/reset/ask", { name });
  await new Promise((resolve) => setTimeout(resolve, SETTLE_MS));
  return response;
}

/** The secrets of the links that were emailed. */
function emailed(h: Harness): string[] {
  return h.mailSender.sent.flatMap(
    ({ text }) => /#\/reset\/([\w-]+)/.exec(text)?.[1] ?? [],
  );
}

describe("a link from the owner", () => {
  it("sets a new password once and signs out everywhere", async () => {
    const { h, owner, robin, id } = await pair();
    const token = await linkFor(h, owner, id);
    expect(h.alerts.at(-1)).toMatchObject({ userId: id });
    const named = await send(h, "POST", "/api/reset/check", { token });
    expect(await named.json()).toStrictEqual({ name: "Robin" });
    expect(await reset(h, token, "short")).toBe(400);
    expect(await reset(h, token)).toBe(200);
    expect(await reset(h, token)).toBe(403);
    expect(h.alerts.at(-1)?.title).toBe("Your Waymark password was reset");
    const path = "/api/account/security";
    expect((await send(h, "GET", path, undefined, robin)).status).toBe(401);
    expect((await signIn(h, PASSWORD)).status).toBe(401);
    expect((await signIn(h, NEXT)).status).toBe(200);
  });

  it("is told to the devices that it signs out", async () => {
    const { h, owner, robin, id } = await pair();
    const device = {
      endpoint: "https://push.example.com/robin",
      p256dh: "key",
      auth: "auth",
    };
    const subscribed = await send(
      h,
      "POST",
      "/api/push/subscribe",
      device,
      robin,
    );
    expect(subscribed.ok).toBe(true);
    const had = h.store.pushSubscriptions(id, h.clock.now().toISOString());
    await reset(h, await linkFor(h, owner, id));
    expect(h.alerts.at(-1)).toMatchObject({
      title: "Your Waymark password was reset",
      devices: 1,
    });
    // They no longer get anything else, but this does reach them.
    const push = new PushService(h.store, h.pushSender, h.clock);
    const message = { title: "Reset", body: "", taskId: null, tag: "x" };
    await push.send(id, message);
    expect(h.pushSender.sent).toHaveLength(0);
    await push.send(id, message, had);
    expect(h.pushSender.sent).toHaveLength(1);
  });

  it("ends the links that were emailed", async () => {
    const { h, owner, robin, id } = await pair();
    await setAddress(h, robin);
    await ask(h);
    const [mine = ""] = emailed(h);
    const token = await linkFor(h, owner, id);
    expect(await reset(h, mine)).toBe(403);
    // Anyone can ask for an email, so that does not end the owner's link.
    h.clock.advance(HOUR);
    await ask(h);
    expect(emailed(h)).toHaveLength(2);
    expect(await reset(h, token)).toBe(200);
  });

  it("works for a day, and only the last one does", async () => {
    const { h, owner, id } = await pair();
    const first = await linkFor(h, owner, id);
    const second = await linkFor(h, owner, id);
    expect(await reset(h, first)).toBe(403);
    h.clock.advance(24 * HOUR - 1);
    const path = "/api/reset/check";
    const check = async (): Promise<number> =>
      (await send(h, "POST", path, { token: second })).status;
    expect(await check()).toBe(200);
    h.clock.advance(1);
    expect(await check()).toBe(403);
  });

  it("ends when the password is changed", async () => {
    const { h, owner, robin, id } = await pair();
    const token = await linkFor(h, owner, id);
    const change = { current: PASSWORD, next: NEXT };
    await send(h, "POST", "/api/account/password", change, robin);
    expect(await reset(h, token)).toBe(403);
  });

  it("is only for the owner to make, for someone else, with the password", async () => {
    const { h, owner, robin, id } = await pair();
    const mika = h.store.findUser({ name: "Mika" })?.id;
    const make = async (body: object, cookie: string): Promise<number> =>
      (await send(h, "POST", "/api/people/reset", body, cookie)).status;
    expect(await make({ id: mika }, robin)).toBe(403);
    expect(await make({ id: mika }, owner)).toBe(400);
    expect(await make({ id: "nobody" }, owner)).toBe(404);
    h.clock.advance(HOUR);
    expect(await make({ id }, owner)).toBe(403);
  });

  it("does not get around two-step sign-in", async () => {
    const { h, owner, robin, id } = await pair();
    const path = "/api/account/two-step";
    const started = await send(h, "POST", `${path}/start`, {}, robin);
    const { secret } = (await started.json()) as { secret: string };
    const code = totp(secret, h.clock.now());
    await send(h, "POST", `${path}/on`, { code }, robin);
    expect(await reset(h, await linkFor(h, owner, id))).toBe(200);
    const next = await signIn(h, NEXT);
    expect(next.headers.get("set-cookie")).toBeNull();
    expect(await next.json()).toHaveProperty("challenge");
  });

  it("ends the wait that wrong passwords brought", async () => {
    const { h, owner, id } = await pair();
    for (let index = 0; index < 5; index += 1) {
      await signIn(h, "not the password");
    }
    expect((await signIn(h, PASSWORD)).status).toBe(429);
    await reset(h, await linkFor(h, owner, id));
    expect((await signIn(h, NEXT)).status).toBe(200);
  }, 30_000);
});

describe("a link by email", () => {
  it("goes to an address that was proven, and works for an hour", async () => {
    const { h, robin } = await pair();
    await setAddress(h, robin);
    expect((await ask(h)).status).toBe(200);
    const [token = ""] = emailed(h);
    expect(h.mailSender.sent.at(-1)).toMatchObject({ to: ADDRESS });
    h.clock.advance(59 * MINUTE);
    expect(await reset(h, token)).toBe(200);
    expect((await signIn(h, NEXT)).status).toBe(200);
  });

  it("says the same whether or not there is such an account", async () => {
    const { h, robin } = await pair();
    await setAddress(h, robin);
    const answers = await Promise.all(
      ["Robin", "Mika", "Nobody"].map(async (name) =>
        (await ask(h, name)).text(),
      ),
    );
    expect(new Set(answers).size).toBe(1);
    expect(emailed(h)).toHaveLength(1);
  });

  it("is sent every 15 minutes and five times a day at most", async () => {
    const { h, robin } = await pair();
    await setAddress(h, robin);
    await ask(h);
    await ask(h);
    expect(emailed(h)).toHaveLength(1);
    for (let index = 0; index < 7; index += 1) {
      h.clock.advance(HOUR + MINUTE);
      await ask(h);
    }
    expect(emailed(h)).toHaveLength(5);
    // Tidying up does not start the count again.
    h.auth.cleanUp();
    h.clock.advance(HOUR);
    await ask(h);
    expect(emailed(h)).toHaveLength(5);
    h.clock.advance(24 * HOUR);
    await ask(h);
    expect(emailed(h)).toHaveLength(6);
  });

  it("is the only one by email that works", async () => {
    const { h, robin } = await pair();
    await setAddress(h, robin);
    await ask(h);
    h.clock.advance(20 * MINUTE);
    await ask(h);
    const [first = "", second = ""] = emailed(h);
    expect(await reset(h, first)).toBe(403);
    expect(await reset(h, second)).toBe(200);
  });

  it("can be asked for again at once when the mail server was down", async () => {
    const { h, robin, id } = await pair();
    await setAddress(h, robin);
    h.mailSender.failure = new Error("down");
    await ask(h);
    expect(h.store.passwordResets(id)).toStrictEqual([]);
    const events = h.store.securityEvents(id, 10).map(({ event }) => event);
    expect(events).not.toContain("resetSent");
    h.mailSender.failure = null;
    const before = emailed(h).length;
    await ask(h);
    expect(emailed(h)).toHaveLength(before + 1);
  });

  it("makes someone who asks over and over wait", async () => {
    const { h } = await pair();
    for (let index = 0; index < 10; index += 1) {
      expect(
        (await send(h, "POST", "/api/reset/ask", { name: "x" })).status,
      ).toBe(200);
    }
    const refused = await send(h, "POST", "/api/reset/ask", { name: "x" });
    expect(refused.status).toBe(429);
    expect(await refused.text()).toContain("Too many requests");
  });

  it("is not offered without an address of this server to link to", async () => {
    const { h, robin } = await pair(null);
    expect(await (await send(h, "GET", "/api/session")).json()).toMatchObject({
      resetsByEmail: false,
    });
    expect((await ask(h)).status).toBe(409);
    const body = { address: ADDRESS };
    const path = "/api/account/recovery-email/propose";
    expect((await send(h, "POST", path, body, robin)).status).toBe(409);
  });
});

describe("the recovery address", () => {
  const PATH = "/api/account/recovery-email";

  it("changes nothing until its code comes back", async () => {
    const { h, robin, id } = await pair();
    const post = async (path: string, body: object): Promise<number> =>
      (await send(h, "POST", `${PATH}/${path}`, body, robin)).status;
    expect(await post("propose", { address: "robin" })).toBe(400);
    expect(await post("accept", { code: "123456" })).toBe(409);
    expect(await post("propose", { address: ADDRESS })).toBe(200);
    const right = (h.mailSender.sent.at(-1)?.subject ?? "").slice(0, 6);
    const wrong = right === "000000" ? "000001" : "000000";
    for (let index = 0; index < 5; index += 1) {
      expect(await post("accept", { code: wrong })).toBe(400);
    }
    expect(await post("accept", { code: right })).toBe(409);
    expect(h.store.recoveryAddress(id)).toBeNull();
    expect(await post("propose", { address: ADDRESS })).toBe(200);
    h.clock.advance(11 * MINUTE);
    h.auth.cleanUp();
    const late = (h.mailSender.sent.at(-1)?.subject ?? "").slice(0, 6);
    expect(await post("accept", { code: late })).toBe(409);
    h.mailSender.failure = new Error("full");
    expect(await post("propose", { address: ADDRESS })).toBe(502);
  });

  it("cannot be set by a session whose token was replaced meanwhile", async () => {
    const { h, robin, id } = await pair();
    await send(h, "POST", `${PATH}/propose`, { address: ADDRESS }, robin);
    const code = (h.mailSender.sent.at(-1)?.subject ?? "").slice(0, 6);
    const old = h.auth.authenticate(robin.split("=")[1], {
      address: "192.0.2.1",
      device: "",
    });
    const change = { current: PASSWORD, next: NEXT };
    const path = "/api/account/password";
    const changed = await send(h, "POST", path, change, robin);
    const now = sessionCookie(changed);
    expect(old).not.toBeNull();
    expect(() => {
      if (old !== null) {
        h.auth.acceptRecoveryEmail(old, code, { address: "", device: "" });
      }
    }).toThrow("Sign in to continue");
    // A code from before does not work for the new one, either.
    const late = await send(h, "POST", `${PATH}/accept`, { code }, now);
    expect(late.status).toBe(409);
    expect(h.store.recoveryAddress(id)).toBeNull();
  });

  it("needs the password, and limits how many codes are sent", async () => {
    const { h, robin } = await pair();
    const propose = async (): Promise<number> =>
      (await send(h, "POST", `${PATH}/propose`, { address: ADDRESS }, robin))
        .status;
    for (let index = 0; index < 5; index += 1) {
      expect(await propose()).toBe(200);
    }
    expect(await propose()).toBe(429);
    h.clock.advance(HOUR);
    expect(await propose()).toBe(403);
  });

  it("tells the old address when it is replaced or removed, and ends its links", async () => {
    const { h, robin, id } = await pair();
    await setAddress(h, robin);
    await ask(h);
    const [token = ""] = emailed(h);
    await setAddress(h, robin, "new@example.com");
    await vi.waitFor(() => {
      expect(h.mailSender.sent.at(-1)).toMatchObject({ to: ADDRESS });
    });
    expect(await reset(h, token)).toBe(403);
    expect((await send(h, "POST", `${PATH}/remove`, {}, robin)).status).toBe(
      200,
    );
    await vi.waitFor(() => {
      expect(h.mailSender.sent.at(-1)).toMatchObject({ to: "new@example.com" });
    });
    expect(h.store.recoveryAddress(id)).toBeNull();
    const report = await send(
      h,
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
    const exit = resetFromHost(args, {
      store: h.store,
      clock: h.clock,
      address: URL,
      write: (more) => {
        text += more;
      },
    });
    return { exit, text };
  }

  it("lets the owner back in, also without their authenticator app", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const path = "/api/account/two-step";
    const started = await send(h, "POST", `${path}/start`, {}, cookie);
    const { secret } = (await started.json()) as { secret: string };
    const code = totp(secret, h.clock.now());
    await send(h, "POST", `${path}/on`, { code }, cookie);
    const { exit, text } = run(h, "mika", "--turn-off-two-step");
    expect(exit).toBe(0);
    // Nothing changes until the link is used.
    const early = await send(h, "POST", "/api/sign-in", {
      name: "Mika",
      password: "correct horse battery",
    });
    expect(await early.json()).toHaveProperty("challenge");
    const token = /https:\/\/tasks\.example\.com\/#\/reset\/([\w-]+)/.exec(
      text,
    )?.[1];
    expect(await reset(h, token ?? "")).toBe(200);
    expect(h.alerts.slice(-2).map(({ title }) => title)).toStrictEqual([
      "Your Waymark password was reset",
      "Two-step sign-in is off for your Waymark account",
    ]);
    const signed = await send(h, "POST", "/api/sign-in", {
      name: "Mika",
      password: NEXT,
    });
    expect(signed.headers.get("set-cookie")).not.toBeNull();
  });

  it("prints the end of the link when it does not know its address", async () => {
    const h = harness();
    await signedIn(h);
    let text = "";
    resetFromHost(["Mika"], {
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
    const h = harness();
    await signedIn(h);
    const { text } = run(h, "Mika");
    const token = /reset\/([\w-]+)/.exec(text)?.[1] ?? "";
    h.clock.advance(HOUR);
    expect(await reset(h, token)).toBe(403);
  });

  it.each([
    [[], 2, "Usage"],
    [["Mika", "Robin"], 2, "Usage"],
    [["Mika", "--force"], 2, "Usage"],
    [["Nobody"], 1, "Accounts: Mika"],
  ])("explains itself after %j", async (args, code, said) => {
    const h = harness();
    await signedIn(h);
    const { exit, text } = run(h, ...args);
    expect(exit).toBe(code);
    expect(text).toContain(said);
  });
});

describe("a token that ends", () => {
  it("ends after 90 days when nobody says", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const make = async (body: object): Promise<void> => {
      await send(h, "POST", "/api/tokens", body, cookie);
    };
    await make({ name: "Usual", access: "read" });
    await make({ name: "Lasting", access: "read", days: null });
    const response = await send(h, "GET", "/api/tokens", undefined, cookie);
    expect(await response.json()).toMatchObject({
      tokens: [
        {
          expiresAt: new Date(
            h.clock.now().getTime() + 90 * 24 * HOUR,
          ).toISOString(),
        },
        { expiresAt: null },
      ],
    });
  });

  it("stops working on its day", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const body = { name: "Gauge", access: "read", days: 30 };
    const made = await send(h, "POST", "/api/tokens", body, cookie);
    const { secret } = (await made.json()) as { secret: string };
    const use = async (): Promise<Response> =>
      send(h, "GET", "/api/v1/user", undefined, undefined, {
        authorization: `Bearer ${secret}`,
      });
    h.clock.advance(30 * 24 * HOUR - MINUTE);
    expect((await use()).status).toBe(200);
    h.clock.advance(MINUTE);
    const refused = await use();
    expect(refused.status).toBe(401);
    expect(await refused.text()).toContain("expired");
  });
});
