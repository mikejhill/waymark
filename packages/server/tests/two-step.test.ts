/** @file Tests of two-step sign-in: codes, recovery codes, and turning it on and off. */

import { describe, expect, it } from "vitest";

import { base32, totp } from "../src/auth/index.ts";
import {
  harness,
  send,
  sessionCookie,
  signedIn,
  type Harness,
} from "./harness.ts";

const PASSWORD = "correct horse battery";
const SECOND = 1000;
const MINUTE = 60 * SECOND;
const FAR = { "x-forwarded-for": "198.51.100.7" };

/** Post something as the account of a cookie. */
async function post(
  h: Harness,
  path: string,
  body: object,
  cookie?: string,
): Promise<Response> {
  return send(h, "POST", path, body, cookie, FAR);
}

/** Give the right password; returns what to send the code with. */
async function passwordStep(h: Harness, name = "Mika"): Promise<string> {
  const response = await post(h, "/api/sign-in", { name, password: PASSWORD });
  expect(response.headers.get("set-cookie")).toBeNull();
  const { challenge } = (await response.json()) as { challenge: string };
  return challenge;
}

/** Send a code. */
async function codeStep(
  h: Harness,
  challenge: string,
  code: string,
): Promise<Response> {
  return post(h, "/api/sign-in/code", { challenge, code });
}

/** The code of a refused request. */
async function codeOf(response: Response): Promise<string> {
  const body = (await response.json()) as { error: { code: string } };
  return body.error.code;
}

/** Turn two-step sign-in on; returns the secret and the recovery codes. */
async function turnOn(
  h: Harness,
  cookie: string,
): Promise<{ secret: string; codes: string[] }> {
  const started = await post(h, "/api/account/two-step/start", {}, cookie);
  const { secret } = (await started.json()) as { secret: string };
  const code = totp(secret, h.clock.now());
  const on = await post(h, "/api/account/two-step/on", { code }, cookie);
  expect(on.status).toBe(200);
  const { codes } = (await on.json()) as { codes: string[] };
  h.clock.advance(MINUTE);
  return { secret, codes };
}

/** A code that is not right now. */
function wrongCode(h: Harness, secret: string): string {
  const near = [-1, 0, 1].map((step) =>
    totp(secret, new Date(h.clock.now().getTime() + step * 30 * SECOND)),
  );
  return (
    ["000000", "111111", "222222", "333333"].find(
      (code) => !near.includes(code),
    ) ?? ""
  );
}

/** What Security settings say about it. */
async function status(h: Harness, cookie: string): Promise<unknown> {
  const path = "/api/account/security";
  const response = await send(h, "GET", path, undefined, cookie);
  return ((await response.json()) as { twoStep: unknown }).twoStep;
}

describe("codes from an authenticator app", () => {
  it.each([
    [59, "287082"],
    [1111111109, "081804"],
    [1111111111, "050471"],
    [1234567890, "005924"],
    [2000000000, "279037"],
    [20000000000, "353130"],
  ])("are those of RFC 6238 at %i seconds", (seconds, code) => {
    const secret = base32(Buffer.from("12345678901234567890"));
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(totp(secret, new Date(seconds * SECOND))).toBe(code);
  });
});

describe("two-step sign-in", () => {
  it("needs a code that works before it is on", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const early = { code: "123456" };
    const path = "/api/account/two-step/on";
    expect((await post(h, path, early, cookie)).status).toBe(409);
    const started = await post(h, "/api/account/two-step/start", {}, cookie);
    const { secret, address } = (await started.json()) as {
      secret: string;
      address: string;
    };
    expect(address).toBe(
      `otpauth://totp/Waymark:Mika?secret=${secret}&issuer=Waymark`,
    );
    const wrong = { code: wrongCode(h, secret) };
    expect((await post(h, path, wrong, cookie)).status).toBe(400);
    const without = await post(h, "/api/sign-in", {
      name: "Mika",
      password: PASSWORD,
    });
    expect(sessionCookie(without)).not.toBe("");
    const { codes } = await turnOn(h, cookie);
    expect(new Set(codes).size).toBe(10);
    expect(await status(h, cookie)).toStrictEqual({ on: true, codesLeft: 10 });
    const again = await post(h, "/api/account/two-step/start", {}, cookie);
    expect(again.status).toBe(409);
  });

  it("asks for the password again before it changes anything", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    h.clock.advance(16 * MINUTE);
    for (const step of ["start", "on", "codes", "off"]) {
      const path = `/api/account/two-step/${step}`;
      const refused = await post(h, path, { code: "123456" }, cookie);
      expect(await codeOf(refused)).toBe("confirmPassword");
    }
  });

  it("signs in with a code, a little early or late, and once", async () => {
    const h = harness();
    const { secret } = await turnOn(h, await signedIn(h));
    const code = totp(secret, new Date(h.clock.now().getTime() - 30 * SECOND));
    const response = await codeStep(h, await passwordStep(h), code);
    const cookie = sessionCookie(response);
    expect(await status(h, cookie)).toStrictEqual({ on: true, codesLeft: 10 });

    const again = await codeStep(h, await passwordStep(h), code);
    expect(again.status).toBe(401);
    expect(await again.text()).toContain("used already");
    const old = totp(secret, new Date(h.clock.now().getTime() - 2 * MINUTE));
    expect((await codeStep(h, await passwordStep(h), old)).status).toBe(401);
  });

  it("takes a recovery code once, however it is typed", async () => {
    const h = harness();
    const { codes } = await turnOn(h, await signedIn(h));
    const typed = ` ${(codes[0] ?? "").toLowerCase().replace("-", " ")}`;
    const response = await codeStep(h, await passwordStep(h), typed);
    const cookie = sessionCookie(response);
    expect(await status(h, cookie)).toStrictEqual({ on: true, codesLeft: 9 });
    expect(h.alerts.at(-1)?.title).toBe("A recovery code signed in to Waymark");
    const again = await codeStep(h, await passwordStep(h), typed);
    expect(again.status).toBe(401);
  });

  it("begins again after five minutes, five tries, or a new password", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const { secret, codes } = await turnOn(h, cookie);
    const late = await passwordStep(h);
    h.clock.advance(5 * MINUTE);
    const refused = await codeStep(h, late, totp(secret, h.clock.now()));
    expect(await codeOf(refused)).toBe("signInAgain");

    const tried = await passwordStep(h);
    for (let i = 0; i < 5; i++) {
      const wrong = await codeStep(h, tried, "AAAAA-AAAAA");
      expect(await codeOf(wrong)).toBe("unauthorized");
    }
    const sixth = await codeStep(h, tried, codes[0] ?? "");
    expect(await codeOf(sixth)).toBe("signInAgain");

    const before = await passwordStep(h);
    const change = { current: PASSWORD, next: "purple lantern seventeen" };
    const changed = await post(h, "/api/account/password", change, cookie);
    expect(changed.status).toBe(200);
    const after = await codeStep(h, before, totp(secret, h.clock.now()));
    expect(await codeOf(after)).toBe("signInAgain");
    expect(await codeOf(await codeStep(h, "made up", "123456"))).toBe(
      "signInAgain",
    );
  });

  it("makes wrong codes wait for the whole account, but not recovery codes", async () => {
    const h = harness();
    const { secret, codes } = await turnOn(h, await signedIn(h));
    const first = await passwordStep(h);
    for (let i = 0; i < 5; i++) {
      await codeStep(h, first, wrongCode(h, secret));
    }
    const second = await passwordStep(h);
    const right = totp(secret, h.clock.now());
    expect((await codeStep(h, second, right)).status).toBe(429);
    expect(
      h.alerts.filter(({ title }) => title.includes("has your Waymark")),
    ).toHaveLength(1);
    expect((await codeStep(h, second, codes[1] ?? "")).status).toBe(200);
  });

  it("is turned off with everything that belongs to it", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const path = "/api/account/two-step";
    expect((await post(h, `${path}/off`, {}, cookie)).status).toBe(409);
    expect((await post(h, `${path}/codes`, {}, cookie)).status).toBe(409);
    const { codes } = await turnOn(h, cookie);
    const renewed = await post(h, `${path}/codes`, {}, cookie);
    const fresh = ((await renewed.json()) as { codes: string[] }).codes;
    expect(fresh).not.toContain(codes[0]);
    const pending = await passwordStep(h);
    expect((await codeStep(h, pending, codes[0] ?? "")).status).toBe(401);
    expect((await post(h, `${path}/off`, {}, cookie)).status).toBe(200);
    expect(await status(h, cookie)).toStrictEqual({ on: false, codesLeft: 0 });
    expect(await codeOf(await codeStep(h, pending, fresh[0] ?? ""))).toBe(
      "signInAgain",
    );
    expect(h.alerts.map(({ title }) => title)).toStrictEqual([
      "Two-step sign-in is on for your Waymark account",
      "Someone has your Waymark password",
      "Two-step sign-in is off for your Waymark account",
    ]);
  });

  it("is turned off by the owner for someone who lost their app, and by nobody else", async () => {
    const h = harness();
    const owner = await signedIn(h);
    const invite = await post(h, "/api/people/invite", {}, owner);
    const { token } = (await invite.json()) as { token: string };
    const joined = await post(h, "/api/join", {
      token,
      name: "Robin",
      password: PASSWORD,
    });
    const robin = sessionCookie(joined);
    await turnOn(h, robin);
    await turnOn(h, owner);
    const listed = async (cookie: string): Promise<unknown[]> => {
      const all = await send(h, "GET", "/api/people", undefined, cookie);
      const { people } = (await all.json()) as {
        people: { id: string; twoStep?: boolean }[];
      };
      return people.map((person) => person.twoStep);
    };
    expect(await listed(owner)).toStrictEqual([true, true]);
    expect(await listed(robin)).toStrictEqual([undefined, undefined]);
    const [mika, other] = h.store.users();
    const off = async (id = "", cookie = owner): Promise<Response> =>
      post(h, "/api/people/two-step-off", { id }, cookie);
    expect((await off(mika?.id, robin)).status).toBe(403);
    expect((await off(other?.id)).status).toBe(200);
    expect(h.alerts.at(-1)?.userId).toBe(other?.id);
    expect(await listed(owner)).toStrictEqual([true, false]);
  });

  it("ends a second step when it is turned off and on again", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    await turnOn(h, cookie);
    const before = await passwordStep(h);
    await post(h, "/api/account/two-step/off", {}, cookie);
    const { codes } = await turnOn(h, cookie);
    expect(await codeOf(await codeStep(h, before, codes[0] ?? ""))).toBe(
      "signInAgain",
    );
  });

  it("counts the time since the password from when it was given", async () => {
    const h = harness();
    const { codes } = await turnOn(h, await signedIn(h));
    const challenge = await passwordStep(h);
    h.clock.advance(4 * MINUTE);
    const cookie = sessionCookie(await codeStep(h, challenge, codes[0] ?? ""));
    h.clock.advance(12 * MINUTE);
    const refused = await post(h, "/api/account/two-step/codes", {}, cookie);
    expect(await codeOf(refused)).toBe("confirmPassword");
  });

  it("tells of a wrong code from elsewhere, also after one at home", async () => {
    const h = harness();
    const { secret } = await turnOn(h, await signedIn(h));
    const name = { name: "Mika", password: PASSWORD };
    const home = await send(h, "POST", "/api/sign-in", name);
    const { challenge } = (await home.json()) as { challenge: string };
    const code = wrongCode(h, secret);
    const typo = { challenge, code };
    await send(h, "POST", "/api/sign-in/code", typo);
    const titles = (): string[] => h.alerts.map(({ title }) => title);
    expect(titles()).not.toContain("Someone has your Waymark password");
    await codeStep(h, await passwordStep(h), code);
    expect(titles()).toContain("Someone has your Waymark password");
  });

  it("does nothing for a session that ended while its request was read", async () => {
    const h = harness();
    const cookie = await signedIn(h);
    const [, token] = cookie.split("=");
    const place = { address: "", device: "" };
    const here = h.auth.authenticate(token, place);
    expect(here).not.toBeNull();
    h.auth.signOut(token);
    expect(() => here && h.auth.startTwoStep(here)).toThrow(
      "Sign in to continue",
    );
    expect(() => here && h.auth.turnOnTwoStep(here, "123456", place)).toThrow(
      "Sign in to continue",
    );
    const [mika] = h.store.users();
    expect(h.store.findTwoStep(mika?.id ?? "")).toBeNull();
  });

  it("forgets the steps that nobody finished", async () => {
    const h = harness();
    await turnOn(h, await signedIn(h));
    const left = await passwordStep(h);
    h.clock.advance(6 * MINUTE);
    h.auth.cleanUp();
    expect(await codeOf(await codeStep(h, left, "123456"))).toBe("signInAgain");
  });
});
