/** @file Tests for signing out, and for what the screens ask of the server. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import { PushDevice } from "../../src/push/index.ts";
import {
  HttpTransport,
  ServerError,
  SyncEngine,
  type EngineOptions,
  type Transport,
} from "../../src/sync/index.ts";
import { AccountServices } from "../../src/ui/account-services.ts";
import { Recents } from "../../src/ui/recents.ts";
import { SessionEnd } from "../../src/ui/session-end.ts";
import { FakeServer, ManualTimers, MemoryStorage, TestIds } from "../fakes.ts";

/** Someone who is signed in, on a device that keeps what they did. */
class SignedIn {
  readonly server = new FakeServer();
  readonly storage = new MemoryStorage();
  readonly transport: Transport;
  readonly engine: SyncEngine;
  readonly push: PushDevice;
  readonly end: SessionEnd;
  readonly clear = vi.spyOn(this.storage, "clear").mockResolvedValue(undefined);

  constructor() {
    this.transport = Object.assign(new HttpTransport(), {
      sync: this.server,
    });
    const options: EngineOptions = {
      userId: "ann",
      server: this.server,
      storage: this.storage,
      timers: new ManualTimers(),
      newId: TestIds.from(),
    };
    this.engine = new SyncEngine(options);
    this.push = new PushDevice(this.transport.push, "ann");
    this.end = new SessionEnd({
      userId: "ann",
      transport: this.transport,
      storage: this.storage,
      engine: this.engine,
      push: this.push,
      askAgainMs: 1,
      patienceMs: 20,
    });
    Recents.note("ann", "a");
    window.history.replaceState(null, "", "/#/search/secret");
  }
}

describe("SessionEnd", () => {
  let signedIn: SignedIn;

  beforeEach(async () => {
    signedIn = new SignedIn();
    await signedIn.engine.start();
  });

  it("signs out, and leaves nothing on the device", async () => {
    const { transport, end, clear } = signedIn;
    const signOut = vi
      .spyOn(transport.signIn, "signOut")
      .mockResolvedValue(undefined);
    expect(await end.signOut("here")).toBeNull();
    expect(signOut).toHaveBeenCalledOnce();
    expect(clear).toHaveBeenCalledWith("ann");
    expect(Recents.keysOf("ann")).toStrictEqual([]);
    expect(window.location.hash).toBe("");
  });

  it("does not while the server is out of reach", async () => {
    signedIn.server.offline = true;
    expect(await signedIn.end.signOut("here")).toMatch(/out of reach/u);
    expect(signedIn.clear).not.toHaveBeenCalled();
  });

  it.each([
    [new Error("Too busy"), "Couldn't sign out: Too busy"],
    ["odd", "Couldn't sign out: Something went wrong. Try again."],
  ])("goes on when the server refuses with %s", async (reason, text) => {
    const { transport, end, clear, engine } = signedIn;
    vi.spyOn(transport.signIn, "signOut").mockRejectedValue(reason);
    const states: string[] = [];
    engine.subscribe(() => states.push(engine.status.state));
    expect(await end.signOut("here")).toBe(text);
    // The screen is still there, and has to hear what comes next.
    states.length = 0;
    signedIn.server.offline = true;
    await engine.sync();
    await engine.sync();
    expect(states).toContain("offline");
    expect(clear).not.toHaveBeenCalled();
  });

  it.each([
    ["still knows the session", async () => Promise.resolve(true), false],
    ["ended the session", async () => Promise.resolve(false), true],
  ])("when the server %s", async (_what, isSignedIn, isOver) => {
    const { transport, end, clear } = signedIn;
    vi.spyOn(transport.signIn, "isSignedIn").mockImplementation(isSignedIn);
    expect(await end.isOver()).toBe(isOver);
    expect(clear).toHaveBeenCalledTimes(isOver ? 1 : 0);
  });
});

describe("SessionEnd in doubt", () => {
  let signedIn: SignedIn;

  beforeEach(async () => {
    signedIn = new SignedIn();
    await signedIn.engine.start();
  });

  it.each([true, false])(
    "asks until the server says whether it is the same person: %s",
    async (isSame) => {
      const ask = vi
        .spyOn(signedIn.transport.signIn, "isSignedIn")
        .mockRejectedValueOnce(new Error("x"))
        .mockRejectedValueOnce(new Error("x"))
        .mockResolvedValue(isSame);
      expect(await signedIn.end.isOver()).toBe(!isSame);
      expect(ask).toHaveBeenCalledTimes(3);
    },
  );

  it("asks again when the server says yes, and then refuses all the same", async () => {
    const { transport, server, end, clear } = signedIn;
    const ask = vi
      .spyOn(transport.signIn, "isSignedIn")
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false);
    vi.spyOn(server, "changes").mockRejectedValue(
      new ServerError(401, "unauthorized", "Sign in"),
    );
    expect(await end.isOver()).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
    expect(clear).toHaveBeenCalledOnce();
  });

  it("does not take a sync that hangs for a yes", async () => {
    const { transport, server, end } = signedIn;
    const ask = vi
      .spyOn(transport.signIn, "isSignedIn")
      .mockResolvedValueOnce(true)
      .mockResolvedValue(false);
    vi.spyOn(server, "changes").mockReturnValue(
      new Promise(() => {
        // Never answers.
      }),
    );
    expect(await end.isOver()).toBe(true);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("asks again when a sync went through while a no was on its way", async () => {
    const { transport, server, engine, end, clear } = signedIn;
    vi.spyOn(server, "changes").mockRejectedValueOnce(
      new ServerError(401, "unauthorized", "Sign in"),
    );
    await engine.sync();
    expect(engine.status.state).toBe("signedOut");
    vi.spyOn(transport.signIn, "isSignedIn")
      .mockImplementationOnce(async () => {
        await engine.sync();
        return false;
      })
      .mockResolvedValue(true);
    expect(await end.isOver()).toBe(false);
    expect(clear).not.toHaveBeenCalled();
  });

  it("stops asking once the screen is gone, and clears nothing", async () => {
    const { transport, engine, end, clear } = signedIn;
    vi.spyOn(transport.signIn, "isSignedIn").mockImplementation(async () => {
      engine.stop();
      return Promise.resolve(false);
    });
    expect(await end.isOver()).toBe(false);
    expect(clear).not.toHaveBeenCalled();
  });
});

describe("AccountServices", () => {
  let signedIn: SignedIn;
  let services: AccountServices;
  const asked: string[] = [];

  beforeEach(() => {
    asked.length = 0;
    vi.stubGlobal("fetch", async (path: string) => {
      asked.push(path);
      return Promise.resolve(Response.json({}));
    });
    signedIn = new SignedIn();
    services = new AccountServices(signedIn);
  });

  it("asks the server for each thing once", async () => {
    const { mail, feed, tokens, mailIn, webhooks, security, people } = services;
    const file = new File(["x"], "x");
    const filter = {
      projectId: null,
      taskId: null,
      actorId: null,
      event: null,
      before: null,
    };
    const calls: readonly (readonly [() => Promise<unknown>, string])[] = [
      [async () => services.upload(file), "/api/files"],
      [async () => services.history(filter), "/api/history?"],
      [async () => services.completions(), "/api/progress"],
      [async () => mail.configured(), "/api/mail"],
      [async () => mail.test(), "/api/mail/test"],
      [async () => feed.active(), "/api/feed"],
      [async () => feed.create(), "/api/feed"],
      [async () => feed.remove(), "/api/feed/remove"],
      [async () => tokens.list(), "/api/tokens"],
      [async () => tokens.create("n", ["tasks:read"], 1), "/api/tokens"],
      [async () => tokens.revoke("t"), "/api/tokens/revoke"],
      [async () => mailIn.list(), "/api/inbound"],
      [async () => mailIn.create("p"), "/api/inbound"],
      [async () => mailIn.remove("a"), "/api/inbound/remove"],
      [async () => webhooks.list(), "/api/webhooks"],
      [async () => webhooks.create("u", []), "/api/webhooks"],
      [async () => webhooks.act("w", "test"), "/api/webhooks/test"],
      [async () => security.report(), "/api/account/security"],
      [async () => security.confirm("p"), "/api/account/confirm"],
      [async () => security.changePassword("a", "b"), "/api/account/password"],
      [async () => security.startTwoStep(), "/api/account/two-step/start"],
      [async () => security.turnOnTwoStep("1"), "/api/account/two-step/on"],
      [
        async () => security.renewRecoveryCodes(),
        "/api/account/two-step/codes",
      ],
      [async () => security.turnOffTwoStep(), "/api/account/two-step/off"],
      [
        async () => security.proposeRecoveryEmail("a"),
        "/api/account/recovery-email/propose",
      ],
      [
        async () => security.acceptRecoveryEmail("1"),
        "/api/account/recovery-email/accept",
      ],
      [
        async () => security.removeRecoveryEmail(),
        "/api/account/recovery-email/remove",
      ],
      [async () => security.endSession("s"), "/api/account/sessions/end"],
      [async () => security.endOthers(), "/api/account/sessions/end-others"],
      [async () => people.list(), "/api/people"],
      [async () => people.invite(), "/api/people/invite"],
      [async () => people.turnOffTwoStep("b"), "/api/people/two-step-off"],
      [async () => people.makeReset("b"), "/api/people/reset"],
      [async () => people.remove("b"), "/api/people/remove"],
      [async () => services.data.backups(), "/api/backups"],
      [async () => services.data.makeBackup(), "/api/backups"],
    ];
    for (const [call] of calls) {
      await call();
    }
    expect(asked).toStrictEqual(calls.map(([, path]) => path));
  });

  it("reads what the server changed by itself", async () => {
    const sync = vi.spyOn(signedIn.engine, "sync");
    const { sharing, mailIn, data } = services;
    await mailIn.check();
    expect(sync).toHaveBeenCalledTimes(1);
    await sharing.add("p", "b", "editor");
    await sharing.setRole("p", "b", "viewer");
    await sharing.remove("p", "b");
    await data.import(new File(["x"], "x"));
    // Twice each, as a sync already running may have read before the change.
    expect(sync).toHaveBeenCalledTimes(9);
    expect(asked).toStrictEqual([
      "/api/inbound/check",
      "/api/members/add",
      "/api/members/role",
      "/api/members/remove",
      "/api/import",
    ]);
  });
});
