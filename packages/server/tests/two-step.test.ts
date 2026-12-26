/** @file Tests of two-step sign-in: codes, recovery codes, and turning it on and off. */

import assert from "node:assert/strict";

import { describe, expect, it } from "vitest";

import { Base32, Totp } from "../src/auth/index.ts";
import { Harness } from "./harness.ts";

/** Goes through the steps of signing in with a code. */
class SignIn {
  static readonly password = "correct horse battery";
  static readonly second = 1000;
  static readonly minute = 60 * SignIn.second;
  static readonly #far = { "x-forwarded-for": "198.51.100.7" };

  /** Post something as the account of a cookie. */
  static async post(
    h: Harness,
    path: string,
    body: object,
    cookie?: string,
  ): Promise<Response> {
    return h.send("POST", path, body, { cookie: cookie, headers: SignIn.#far });
  }

  /** Give the right password; returns what to send the code with. */
  static async passwordStep(h: Harness, name = "Mika"): Promise<string> {
    const response = await SignIn.post(h, "/api/sign-in", {
      name,
      password: SignIn.password,
    });
    assert.equal(response.headers.get("set-cookie"), null);
    const { challenge } = await Harness.json<{ challenge: string }>(response);
    return challenge;
  }

  /** Send a code. */
  static async codeStep(
    h: Harness,
    challenge: string,
    code: string,
  ): Promise<Response> {
    return SignIn.post(h, "/api/sign-in/code", { challenge, code });
  }

  /** The code of a refused request. */
  static async codeOf(response: Response): Promise<string> {
    const body = await Harness.json<{ error: { code: string } }>(response);
    return body.error.code;
  }

  /** Turn two-step sign-in on; returns the secret and the recovery codes. */
  static async turnOn(
    h: Harness,
    cookie: string,
  ): Promise<{ secret: string; codes: string[] }> {
    const started = await SignIn.post(
      h,
      "/api/account/two-step/start",
      {},
      cookie,
    );
    const { secret } = await Harness.json<{ secret: string }>(started);
    const code = Totp.codeAt(secret, h.clock.now());
    const on = await SignIn.post(
      h,
      "/api/account/two-step/on",
      { code },
      cookie,
    );
    assert.equal(on.status, 200);
    const { codes } = await Harness.json<{ codes: string[] }>(on);
    h.clock.advance(SignIn.minute);
    return { secret, codes };
  }

  /** A code that is not right now. */
  static wrongCode(h: Harness, secret: string): string {
    const near = [-1, 0, 1].map((step) =>
      Totp.codeAt(
        secret,
        new Date(h.clock.now().getTime() + step * 30 * SignIn.second),
      ),
    );
    return (
      ["000000", "111111", "222222", "333333"].find(
        (code) => !near.includes(code),
      ) ?? ""
    );
  }

  /** What Security settings say about it. */
  static async status(h: Harness, cookie: string): Promise<unknown> {
    const path = "/api/account/security";
    const response = await h.send("GET", path, undefined, cookie);
    return (await Harness.json<{ twoStep: unknown }>(response)).twoStep;
  }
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
    const secret = Base32.encode(Buffer.from("12345678901234567890"));
    expect(secret).toBe("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ");
    expect(Totp.codeAt(secret, new Date(seconds * SignIn.second))).toBe(code);
  });
});

describe("two-step sign-in", () => {
  it("needs a code that works before it is on", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const early = { code: "123456" };
    const path = "/api/account/two-step/on";
    expect((await SignIn.post(h, path, early, cookie)).status).toBe(409);
    const started = await SignIn.post(
      h,
      "/api/account/two-step/start",
      {},
      cookie,
    );
    const { secret, address } = await Harness.json<{
      secret: string;
      address: string;
    }>(started);
    expect(address).toBe(
      `otpauth://totp/Waymark:Mika?secret=${secret}&issuer=Waymark`,
    );
    const wrong = { code: SignIn.wrongCode(h, secret) };
    expect((await SignIn.post(h, path, wrong, cookie)).status).toBe(400);
    const without = await SignIn.post(h, "/api/sign-in", {
      name: "Mika",
      password: SignIn.password,
    });
    expect(Harness.cookieOf(without)).not.toBe("");
    const { codes } = await SignIn.turnOn(h, cookie);
    expect(new Set(codes).size).toBe(10);
    expect(await SignIn.status(h, cookie)).toStrictEqual({
      on: true,
      codesLeft: 10,
    });
    const again = await SignIn.post(
      h,
      "/api/account/two-step/start",
      {},
      cookie,
    );
    expect(again.status).toBe(409);
  });

  it("asks for the password again before it changes anything", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    h.clock.advance(16 * SignIn.minute);
    for (const step of ["start", "on", "codes", "off"]) {
      const path = `/api/account/two-step/${step}`;
      const refused = await SignIn.post(h, path, { code: "123456" }, cookie);
      expect(await SignIn.codeOf(refused)).toBe("confirmPassword");
    }
  });

  it("signs in with a code, a little early or late, and once", async () => {
    const h = Harness.open();
    const { secret } = await SignIn.turnOn(h, await h.signIn());
    const code = Totp.codeAt(
      secret,
      new Date(h.clock.now().getTime() - 30 * SignIn.second),
    );
    const response = await SignIn.codeStep(
      h,
      await SignIn.passwordStep(h),
      code,
    );
    const cookie = Harness.cookieOf(response);
    expect(await SignIn.status(h, cookie)).toStrictEqual({
      on: true,
      codesLeft: 10,
    });

    const again = await SignIn.codeStep(h, await SignIn.passwordStep(h), code);
    expect(again.status).toBe(401);
    expect(await again.text()).toContain("used already");
    const old = Totp.codeAt(
      secret,
      new Date(h.clock.now().getTime() - 2 * SignIn.minute),
    );
    expect(
      (await SignIn.codeStep(h, await SignIn.passwordStep(h), old)).status,
    ).toBe(401);
  });

  it("takes a recovery code once, however it is typed", async () => {
    const h = Harness.open();
    const { codes } = await SignIn.turnOn(h, await h.signIn());
    const typed = ` ${(codes[0] ?? "").toLowerCase().replace("-", " ")}`;
    const response = await SignIn.codeStep(
      h,
      await SignIn.passwordStep(h),
      typed,
    );
    const cookie = Harness.cookieOf(response);
    expect(await SignIn.status(h, cookie)).toStrictEqual({
      on: true,
      codesLeft: 9,
    });
    expect(h.alerts.at(-1)?.title).toBe("A recovery code signed in to Waymark");
    const again = await SignIn.codeStep(h, await SignIn.passwordStep(h), typed);
    expect(again.status).toBe(401);
  });

  it("begins again after five minutes, five tries, or a new password", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const { secret, codes } = await SignIn.turnOn(h, cookie);
    const late = await SignIn.passwordStep(h);
    h.clock.advance(5 * SignIn.minute);
    const refused = await SignIn.codeStep(
      h,
      late,
      Totp.codeAt(secret, h.clock.now()),
    );
    expect(await SignIn.codeOf(refused)).toBe("signInAgain");

    const tried = await SignIn.passwordStep(h);
    for (let i = 0; i < 5; i++) {
      const wrong = await SignIn.codeStep(h, tried, "AAAAA-AAAAA");
      expect(await SignIn.codeOf(wrong)).toBe("unauthorized");
    }
    const sixth = await SignIn.codeStep(h, tried, codes[0] ?? "");
    expect(await SignIn.codeOf(sixth)).toBe("signInAgain");

    const before = await SignIn.passwordStep(h);
    const change = {
      current: SignIn.password,
      next: "purple lantern seventeen",
    };
    const changed = await SignIn.post(
      h,
      "/api/account/password",
      change,
      cookie,
    );
    expect(changed.status).toBe(200);
    const after = await SignIn.codeStep(
      h,
      before,
      Totp.codeAt(secret, h.clock.now()),
    );
    expect(await SignIn.codeOf(after)).toBe("signInAgain");
    expect(
      await SignIn.codeOf(await SignIn.codeStep(h, "made up", "123456")),
    ).toBe("signInAgain");
  });

  it("makes wrong codes wait for the whole account, but not recovery codes", async () => {
    const h = Harness.open();
    const { secret, codes } = await SignIn.turnOn(h, await h.signIn());
    const first = await SignIn.passwordStep(h);
    for (let i = 0; i < 5; i++) {
      await SignIn.codeStep(h, first, SignIn.wrongCode(h, secret));
    }
    const second = await SignIn.passwordStep(h);
    const right = Totp.codeAt(secret, h.clock.now());
    expect((await SignIn.codeStep(h, second, right)).status).toBe(429);
    expect(
      h.alerts.filter(({ title }) => title.includes("has your Waymark")),
    ).toHaveLength(1);
    expect((await SignIn.codeStep(h, second, codes[1] ?? "")).status).toBe(200);
  });

  it("is turned off with everything that belongs to it", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const path = "/api/account/two-step";
    expect((await SignIn.post(h, `${path}/off`, {}, cookie)).status).toBe(409);
    expect((await SignIn.post(h, `${path}/codes`, {}, cookie)).status).toBe(
      409,
    );
    const { codes } = await SignIn.turnOn(h, cookie);
    const renewed = await SignIn.post(h, `${path}/codes`, {}, cookie);
    const fresh = (await Harness.json<{ codes: string[] }>(renewed)).codes;
    expect(fresh).not.toContain(codes[0]);
    const pending = await SignIn.passwordStep(h);
    expect((await SignIn.codeStep(h, pending, codes[0] ?? "")).status).toBe(
      401,
    );
    expect((await SignIn.post(h, `${path}/off`, {}, cookie)).status).toBe(200);
    expect(await SignIn.status(h, cookie)).toStrictEqual({
      on: false,
      codesLeft: 0,
    });
    expect(
      await SignIn.codeOf(await SignIn.codeStep(h, pending, fresh[0] ?? "")),
    ).toBe("signInAgain");
    expect(h.alerts.map(({ title }) => title)).toStrictEqual([
      "Two-step sign-in is on for your Waymark account",
      "Someone has your Waymark password",
      "Two-step sign-in is off for your Waymark account",
    ]);
  });

  it("is turned off by the owner for someone who lost their app, and by nobody else", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const invite = await SignIn.post(h, "/api/people/invite", {}, owner);
    const { token } = await Harness.json<{ token: string }>(invite);
    const joined = await SignIn.post(h, "/api/join", {
      token,
      name: "Robin",
      password: SignIn.password,
    });
    const robin = Harness.cookieOf(joined);
    await SignIn.turnOn(h, robin);
    await SignIn.turnOn(h, owner);
    const listed = async (cookie: string): Promise<unknown[]> => {
      const all = await h.send("GET", "/api/people", undefined, cookie);
      const { people } = await Harness.json<{
        people: { id: string; twoStep?: boolean }[];
      }>(all);
      return people.map((person) => person.twoStep);
    };
    expect(await listed(owner)).toStrictEqual([true, true]);
    expect(await listed(robin)).toStrictEqual([undefined, undefined]);
    const [mika, other] = h.store.users.all();
    const off = async (id = "", cookie = owner): Promise<Response> =>
      SignIn.post(h, "/api/people/two-step-off", { id }, cookie);
    expect((await off(mika?.id, robin)).status).toBe(403);
    expect((await off(other?.id)).status).toBe(200);
    expect(h.alerts.at(-1)?.userId).toBe(other?.id);
    expect(await listed(owner)).toStrictEqual([true, false]);
  });

  it("ends a second step when it is turned off and on again", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    await SignIn.turnOn(h, cookie);
    const before = await SignIn.passwordStep(h);
    await SignIn.post(h, "/api/account/two-step/off", {}, cookie);
    const { codes } = await SignIn.turnOn(h, cookie);
    expect(
      await SignIn.codeOf(await SignIn.codeStep(h, before, codes[0] ?? "")),
    ).toBe("signInAgain");
  });

  it("counts the time since the password from when it was given", async () => {
    const h = Harness.open();
    const { codes } = await SignIn.turnOn(h, await h.signIn());
    const challenge = await SignIn.passwordStep(h);
    h.clock.advance(4 * SignIn.minute);
    const cookie = Harness.cookieOf(
      await SignIn.codeStep(h, challenge, codes[0] ?? ""),
    );
    h.clock.advance(12 * SignIn.minute);
    const refused = await SignIn.post(
      h,
      "/api/account/two-step/codes",
      {},
      cookie,
    );
    expect(await SignIn.codeOf(refused)).toBe("confirmPassword");
  });

  it("tells of a wrong code from elsewhere, also after one at home", async () => {
    const h = Harness.open();
    const { secret } = await SignIn.turnOn(h, await h.signIn());
    const name = { name: "Mika", password: SignIn.password };
    const home = await h.send("POST", "/api/sign-in", name);
    const { challenge } = await Harness.json<{ challenge: string }>(home);
    const code = SignIn.wrongCode(h, secret);
    const typo = { challenge, code };
    await h.send("POST", "/api/sign-in/code", typo);
    const titles = (): string[] => h.alerts.map(({ title }) => title);
    expect(titles()).not.toContain("Someone has your Waymark password");
    await SignIn.codeStep(h, await SignIn.passwordStep(h), code);
    expect(titles()).toContain("Someone has your Waymark password");
  });

  it("does nothing for a session that ended while its request was read", async () => {
    const h = Harness.open();
    const cookie = await h.signIn();
    const [, token] = cookie.split("=");
    const place = { address: "", device: "" };
    const here = h.auth.authenticate(token, place);
    assert.ok(here !== null);
    h.auth.signOut(token);
    expect(() => h.auth.twoStepSettings.start(here)).toThrow(
      "Sign in to continue",
    );
    expect(() => h.auth.twoStepSettings.turnOn(here, "123456", place)).toThrow(
      "Sign in to continue",
    );
    const [mika] = h.store.users.all();
    expect(h.store.twoStep.find(mika?.id ?? "")).toBeNull();
  });

  it("forgets the steps that nobody finished", async () => {
    const h = Harness.open();
    await SignIn.turnOn(h, await h.signIn());
    const left = await SignIn.passwordStep(h);
    h.clock.advance(6 * SignIn.minute);
    h.auth.cleanUp();
    expect(await SignIn.codeOf(await SignIn.codeStep(h, left, "123456"))).toBe(
      "signInAgain",
    );
  });
});
