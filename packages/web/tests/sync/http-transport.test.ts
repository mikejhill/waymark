/** @file Tests for what is asked of the server, and what its answers become. */

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  HttpTransport,
  OfflineError,
  ServerError,
} from "../../src/sync/index.ts";

/** A request as it left. */
interface Sent {
  readonly path: string;
  readonly method: string | undefined;
  readonly headers: unknown;
  readonly body: unknown;
}

/** A network that keeps what is asked and answers what it is told to. */
class Network {
  readonly sent: Sent[] = [];
  answer: () => Response;

  constructor() {
    this.answer = () => Response.json({});
  }

  /** Stand in for the browser's fetch. */
  readonly fetch = async (
    path: string,
    { method, headers, body }: RequestInit = {},
  ): Promise<Response> => {
    this.sent.push({
      path,
      method,
      headers,
      body: typeof body === "string" ? (JSON.parse(body) as unknown) : body,
    });
    return Promise.resolve(this.answer());
  };
}

/** A call, what it sends, what comes back, and what that becomes. */
interface Case {
  readonly name: string;
  readonly call: (transport: HttpTransport) => Promise<unknown>;
  readonly sends: string;
  readonly body?: unknown;
  readonly answer?: unknown;
  readonly gives?: unknown;
}

const ANN = { id: "ann", name: "Ann", owner: true };
const PUSH = { endpoint: "https://push.test/1", p256dh: "p", auth: "a" };

const CASES: readonly Case[] = [
  {
    name: "askForReset",
    call: async ({ signIn }) => signIn.askForReset("Ann"),
    sends: "POST /api/reset/ask",
    body: { name: "Ann" },
  },
  {
    name: "resetName",
    call: async ({ signIn }) => signIn.resetName("t"),
    sends: "POST /api/reset/check",
    body: { token: "t" },
    answer: { name: "Ann" },
    gives: "Ann",
  },
  {
    name: "resetPassword",
    call: async ({ signIn }) => signIn.resetPassword("t", "new words"),
    sends: "POST /api/reset",
    body: { token: "t", password: "new words" },
  },
  {
    name: "signOut",
    call: async ({ signIn }) => signIn.signOut("here"),
    sends: "POST /api/sign-out",
    body: { from: "here" },
  },
  {
    name: "changes at first",
    call: async ({ sync }) => sync.changes({ rev: 0, epoch: undefined }),
    sends: "GET /api/sync/changes?since=0",
    answer: { rev: 3 },
    gives: { rev: 3 },
  },
  {
    name: "send",
    call: async ({ sync }) => sync.send([], { rev: 7, epoch: "e 1" }),
    sends: "POST /api/sync/commands?since=7&epoch=e+1",
    body: { commands: [] },
    answer: { results: [] },
    gives: { results: [] },
  },
  {
    name: "security",
    call: async ({ account }) => account.security(),
    sends: "GET /api/account/security",
    answer: { sessions: [] },
    gives: { sessions: [] },
  },
  {
    name: "confirmPassword",
    call: async ({ account }) => account.confirmPassword("words"),
    sends: "POST /api/account/confirm",
    body: { password: "words" },
  },
  {
    name: "changePassword",
    call: async ({ account }) => account.changePassword("old", "new"),
    sends: "POST /api/account/password",
    body: { current: "old", next: "new" },
    answer: { ended: 2 },
    gives: 2,
  },
  {
    name: "startTwoStep",
    call: async ({ account }) => account.startTwoStep(),
    sends: "POST /api/account/two-step/start",
    body: {},
    answer: { secret: "S" },
    gives: { secret: "S" },
  },
  {
    name: "turnOnTwoStep",
    call: async ({ account }) => account.turnOnTwoStep("123456"),
    sends: "POST /api/account/two-step/on",
    body: { code: "123456" },
    answer: { codes: ["a"] },
    gives: ["a"],
  },
  {
    name: "renewRecoveryCodes",
    call: async ({ account }) => account.renewRecoveryCodes(),
    sends: "POST /api/account/two-step/codes",
    body: {},
    answer: { codes: ["b"] },
    gives: ["b"],
  },
  {
    name: "turnOffTwoStep",
    call: async ({ account }) => account.turnOffTwoStep(),
    sends: "POST /api/account/two-step/off",
    body: {},
  },
  {
    name: "proposeRecoveryEmail",
    call: async ({ account }) => account.proposeRecoveryEmail("a@b.test"),
    sends: "POST /api/account/recovery-email/propose",
    body: { address: "a@b.test" },
  },
  {
    name: "acceptRecoveryEmail",
    call: async ({ account }) => account.acceptRecoveryEmail("123456"),
    sends: "POST /api/account/recovery-email/accept",
    body: { code: "123456" },
    answer: { address: "a@b.test" },
    gives: "a@b.test",
  },
  {
    name: "removeRecoveryEmail",
    call: async ({ account }) => account.removeRecoveryEmail(),
    sends: "POST /api/account/recovery-email/remove",
    body: {},
  },
  {
    name: "endSession",
    call: async ({ account }) => account.endSession("s1"),
    sends: "POST /api/account/sessions/end",
    body: { id: "s1" },
  },
  {
    name: "endOtherSessions",
    call: async ({ account }) => account.endOtherSessions(),
    sends: "POST /api/account/sessions/end-others",
    body: {},
    answer: { ended: 1 },
    gives: 1,
  },
  {
    name: "people",
    call: async ({ people }) => people.people(),
    sends: "GET /api/people",
    answer: { people: [ANN] },
    gives: [ANN],
  },
  {
    name: "invite",
    call: async ({ people }) => people.invite(),
    sends: "POST /api/people/invite",
    body: {},
    answer: { token: "i" },
    gives: "i",
  },
  {
    name: "invite to an account",
    call: async ({ people }) => people.invite("ben"),
    sends: "POST /api/people/invite",
    body: { id: "ben" },
    answer: { token: "i" },
    gives: "i",
  },
  {
    name: "addPerson",
    call: async ({ people }) => people.addPerson("Ben"),
    sends: "POST /api/people/add",
    body: { name: "Ben" },
    answer: { person: { id: "ben" } },
    gives: "ben",
  },
  {
    name: "tiePerson",
    call: async ({ people }) => people.tiePerson("ben", "b2"),
    sends: "POST /api/people/home-assistant",
    body: { id: "ben", homeAssistantId: "b2" },
  },
  {
    name: "inviteName",
    call: async ({ signIn }) => signIn.inviteName("i"),
    sends: "POST /api/join/check",
    body: { token: "i" },
    answer: { name: "Ben" },
    gives: "Ben",
  },
  {
    name: "makeReset",
    call: async ({ people }) => people.makeReset("ben"),
    sends: "POST /api/people/reset",
    body: { id: "ben" },
    answer: { token: "r" },
    gives: "r",
  },
  {
    name: "removePerson",
    call: async ({ people }) => people.removePerson("ben"),
    sends: "POST /api/people/remove",
    body: { id: "ben" },
  },
  {
    name: "turnOffTwoStepFor",
    call: async ({ people }) => people.turnOffTwoStepFor("ben"),
    sends: "POST /api/people/two-step-off",
    body: { id: "ben" },
  },
  {
    name: "addMember",
    call: async ({ people }) => people.addMember("p", "ben", "editor"),
    sends: "POST /api/members/add",
    body: { projectId: "p", userId: "ben", role: "editor" },
  },
  {
    name: "setRole",
    call: async ({ people }) => people.setRole("p", "ben", "viewer"),
    sends: "POST /api/members/role",
    body: { projectId: "p", userId: "ben", role: "viewer" },
  },
  {
    name: "removeMember",
    call: async ({ people }) => people.removeMember("p", "ben"),
    sends: "POST /api/members/remove",
    body: { projectId: "p", userId: "ben" },
  },
  {
    name: "pushKey",
    call: async ({ push }) => push.pushKey(),
    sends: "GET /api/push",
    answer: { publicKey: "K" },
    gives: "K",
  },
  {
    name: "pushSubscribe",
    call: async ({ push }) => push.pushSubscribe(PUSH),
    sends: "POST /api/push/subscribe",
    body: PUSH,
  },
  {
    name: "pushRenew",
    call: async ({ push }) => push.pushRenew(PUSH),
    sends: "POST /api/push/renew",
    body: PUSH,
    answer: { subscribed: false },
    gives: false,
  },
  {
    name: "pushUnsubscribe",
    call: async ({ push }) => push.pushUnsubscribe(PUSH.endpoint),
    sends: "POST /api/push/unsubscribe",
    body: { endpoint: PUSH.endpoint },
  },
  {
    name: "pushTest",
    call: async ({ push }) => push.pushTest(),
    sends: "POST /api/push/test",
    body: {},
  },
  {
    name: "mailConfigured",
    call: async ({ push }) => push.mailConfigured(),
    sends: "GET /api/mail",
    answer: { configured: true },
    gives: true,
  },
  {
    name: "mailTest",
    call: async ({ push }) => push.mailTest(),
    sends: "POST /api/mail/test",
    body: {},
  },
  {
    name: "feedActive",
    call: async ({ integrations }) => integrations.feedActive(),
    sends: "GET /api/feed",
    answer: { active: true },
    gives: true,
  },
  {
    name: "feedCreate",
    call: async ({ integrations }) => integrations.feedCreate(),
    sends: "POST /api/feed",
    body: {},
    answer: { path: "/feeds/x.ics" },
    gives: "/feeds/x.ics",
  },
  {
    name: "feedRemove",
    call: async ({ integrations }) => integrations.feedRemove(),
    sends: "POST /api/feed/remove",
    body: {},
  },
  {
    name: "assist settings",
    call: async ({ assist }) => assist.settings(),
    sends: "GET /api/assist",
    answer: { keyEnd: null },
    gives: { keyEnd: null },
  },
  {
    name: "assist change",
    call: async ({ assist }) => assist.change({ voice: false }),
    sends: "POST /api/assist",
    body: { voice: false },
  },
  {
    name: "assist remove",
    call: async ({ assist }) => assist.remove(),
    sends: "POST /api/assist/remove",
    body: {},
  },
  {
    name: "assist test",
    call: async ({ assist }) => assist.test(),
    sends: "POST /api/assist/test",
    body: {},
  },
  {
    name: "assist find",
    call: async ({ assist }) => assist.find("food"),
    sends: "POST /api/assist/find",
    body: { text: "food" },
    answer: { ids: ["t1"] },
    gives: ["t1"],
  },
  {
    name: "tokens",
    call: async ({ integrations }) => integrations.tokens(),
    sends: "GET /api/tokens",
    answer: { tokens: [] },
    gives: [],
  },
  {
    name: "createToken",
    call: async ({ integrations }) =>
      integrations.createToken("Script", ["tasks:read"], null),
    sends: "POST /api/tokens",
    body: { name: "Script", scopes: ["tasks:read"], days: null },
    answer: { secret: "s", fingerprint: "AA:BB", names: [] },
    gives: { secret: "s", fingerprint: "AA:BB", names: [] },
  },
  {
    name: "createToken without a name",
    call: async ({ integrations }) =>
      integrations.createToken(" ", ["tasks:read"], 30),
    sends: "POST /api/tokens",
    body: { scopes: ["tasks:read"], days: 30 },
    answer: { secret: "s", fingerprint: null, names: [] },
    gives: { secret: "s", fingerprint: null, names: [] },
  },
  {
    name: "rotateToken",
    call: async ({ integrations }) => integrations.rotateToken("t1"),
    sends: "POST /api/tokens/rotate",
    body: { id: "t1" },
    answer: { secret: "s", fingerprint: null, names: [] },
    gives: { secret: "s", fingerprint: null, names: [] },
  },
  {
    name: "revokeToken",
    call: async ({ integrations }) => integrations.revokeToken("t1"),
    sends: "POST /api/tokens/revoke",
    body: { id: "t1" },
  },
  {
    name: "mailAddresses",
    call: async ({ integrations }) => integrations.mailAddresses(),
    sends: "GET /api/inbound",
    answer: { addresses: [] },
    gives: { addresses: [] },
  },
  {
    name: "createMailAddress",
    call: async ({ integrations }) => integrations.createMailAddress("p"),
    sends: "POST /api/inbound",
    body: { projectId: "p" },
  },
  {
    name: "removeMailAddress",
    call: async ({ integrations }) =>
      integrations.removeMailAddress("x@b.test"),
    sends: "POST /api/inbound/remove",
    body: { address: "x@b.test" },
  },
  {
    name: "checkMail",
    call: async ({ integrations }) => integrations.checkMail(),
    sends: "POST /api/inbound/check",
    body: {},
  },
  {
    name: "webhooks",
    call: async ({ integrations }) => integrations.webhooks(),
    sends: "GET /api/webhooks",
    answer: { webhooks: [] },
    gives: [],
  },
  {
    name: "createWebhook",
    call: async ({ integrations }) =>
      integrations.createWebhook("https://x.test", ["task"]),
    sends: "POST /api/webhooks",
    body: { url: "https://x.test", topics: ["task"] },
    answer: { secret: "w" },
    gives: "w",
  },
  {
    name: "webhookAction",
    call: async ({ integrations }) => integrations.webhookAction("w1", "test"),
    sends: "POST /api/webhooks/test",
    body: { id: "w1" },
  },
  {
    name: "backups",
    call: async ({ data }) => data.backups(),
    sends: "GET /api/backups",
    answer: { backups: [] },
    gives: { backups: [] },
  },
  {
    name: "makeBackup",
    call: async ({ data }) => data.makeBackup(),
    sends: "POST /api/backups",
    body: {},
    answer: { backups: [1] },
    gives: { backups: [1] },
  },
  {
    name: "history without what is not asked for",
    call: async ({ data }) =>
      data.history({
        projectId: "p",
        taskId: null,
        actorId: null,
        event: null,
        before: { seq: 12, at: "2026-12-01" },
      }),
    sends: "GET /api/history?project=p&before=12&at=2026-12-01",
    answer: { entries: [] },
    gives: { entries: [] },
  },
  {
    name: "completions",
    call: async ({ data }) => data.completions(),
    sends: "GET /api/progress",
    answer: { days: [] },
    gives: [],
  },
];

describe("HttpTransport", () => {
  let network: Network;
  let transport: HttpTransport;

  beforeEach(() => {
    network = new Network();
    vi.stubGlobal("fetch", network.fetch);
    transport = new HttpTransport();
  });

  it.each(CASES)("$name asks $sends", async (each) => {
    network.answer = () => Response.json(each.answer ?? {});
    const given = await each.call(transport);
    expect(given).toStrictEqual(each.gives);
    expect(
      network.sent.map(({ method, path }) => `${method ?? ""} ${path}`),
    ).toStrictEqual([each.sends]);
    expect(network.sent[0]?.body).toStrictEqual(each.body);
  });

  it("says who a tab belongs to once someone has signed in", async () => {
    network.answer = () => Response.json({ user: ANN });
    await transport.signIn.signIn("Ann", "words");
    await transport.data.backups();
    expect(network.sent.map(({ headers }) => headers)).toStrictEqual([
      { "content-type": "application/json", "x-waymark-client": "web" },
      {
        "content-type": "application/json",
        "x-waymark-client": "web",
        "x-waymark-user": "ann",
      },
    ]);
  });

  it.each([
    [
      "setup",
      async ({ signIn }: HttpTransport) => signIn.setup("Ann", "words"),
      { name: "Ann", password: "words" },
    ],
    [
      "join",
      async ({ signIn }: HttpTransport) => signIn.join("i", "Ann", "words"),
      { token: "i", name: "Ann", password: "words" },
    ],
    [
      "sign-in/code",
      async ({ signIn }: HttpTransport) => signIn.signInWithCode("c", "123456"),
      { challenge: "c", code: "123456" },
    ],
  ])("%s signs in too", async (path, call, body) => {
    network.answer = () => Response.json({ user: ANN });
    expect(await call(transport)).toStrictEqual({ user: ANN });
    expect(network.sent[0]).toMatchObject({ path: `/api/${path}`, body });
    expect(await transport.signIn.isSignedIn(1_000)).toBe(true);
  });

  it("belongs to nobody while a code is still needed", async () => {
    network.answer = () => Response.json({ challenge: "c" });
    expect(await transport.signIn.signIn("Ann", "words")).toStrictEqual({
      challenge: "c",
    });
    network.answer = () => Response.json({ user: ANN });
    expect(await transport.signIn.isSignedIn(1_000)).toBe(false);
  });

  it("tells when someone else signed in since, and stays with its own account", async () => {
    transport.signIn.resume(ANN);
    network.answer = () => Response.json({ user: { ...ANN, id: "ben" } });
    expect(await transport.signIn.isSignedIn(1_000)).toBe(false);
    expect(await transport.signIn.isSignedIn(1_000)).toBe(false);
    expect(network.sent[1]?.headers).toMatchObject({ "x-waymark-user": "ann" });
  });

  it("belongs to whoever has the session, or nobody", async () => {
    network.answer = () => Response.json({ user: ANN });
    await transport.signIn.session(1_000);
    network.answer = () => Response.json({ user: null });
    await transport.signIn.session(1_000);
    await transport.data.backups();
    expect(network.sent[1]?.headers).toMatchObject({ "x-waymark-user": "ann" });
    expect(network.sent[2]?.headers).not.toHaveProperty("x-waymark-user");
  });

  it("sends a file as it is, with a name of any letters", async () => {
    network.answer = () => Response.json({ attachment: { id: "f" } });
    const file = new File(["x"], "Plan é.png", { type: "image/png" });
    const plain = new File(["y"], "notes");
    expect(await transport.data.upload(file, file.name)).toStrictEqual({
      id: "f",
    });
    await transport.data.upload(plain, plain.name);
    await transport.data.importArchive(plain);
    expect(network.sent).toMatchObject([
      {
        path: "/api/files",
        body: file,
        headers: {
          "content-type": "image/png",
          "x-file-name": "Plan%20%C3%A9.png",
        },
      },
      { headers: { "content-type": "application/octet-stream" } },
      { path: "/api/import", body: plain, headers: { "x-file-name": "notes" } },
    ]);
  });

  it("is offline when nothing answers", async () => {
    vi.stubGlobal("fetch", async () => Promise.reject(new TypeError("failed")));
    await expect(transport.data.backups()).rejects.toThrow(OfflineError);
  });

  it("is offline when the connection ends in the middle of an answer", async () => {
    const cut = new ReadableStream({
      start: (controller) => {
        controller.error(new TypeError("network error"));
      },
    });
    vi.stubGlobal("fetch", async () => Promise.resolve(new Response(cut)));
    await expect(transport.data.backups()).rejects.toThrow(OfflineError);
  });

  it("gives up on an answer that never comes", async () => {
    const limit = vi
      .spyOn(AbortSignal, "timeout")
      .mockReturnValue(AbortSignal.abort());
    vi.stubGlobal("fetch", async (_path: string, init?: RequestInit) => {
      init?.signal?.throwIfAborted();
      return Promise.resolve(Response.json({}));
    });
    await expect(
      transport.sync.changes({ rev: 1, epoch: undefined }),
    ).rejects.toThrow(OfflineError);
    limit.mockRestore();
  });

  it.each([
    {
      what: "the server's own words",
      answer: Response.json(
        { error: { code: "taken", message: "That name is taken" } },
        { status: 409 },
      ),
      code: "taken",
      message: "That name is taken",
    },
    {
      what: "the status when an error says nothing",
      answer: Response.json(
        { error: { code: 5, message: "" } },
        { status: 409, statusText: "Conflict" },
      ),
      code: "error",
      message: "Conflict",
    },
    {
      what: "the status of a proxy's page",
      answer: new Response("<h1>Bad gateway</h1>", {
        status: 409,
        statusText: "Bad Gateway",
      }),
      code: "error",
      message: "Bad Gateway",
    },
    {
      what: "the number when there are no words at all",
      answer: Response.json("no", { status: 409 }),
      code: "error",
      message: "The server answered 409",
    },
  ])("a refusal says $what", async ({ answer, code, message }) => {
    network.answer = () => answer;
    const refusal = transport.data.backups();
    await expect(refusal).rejects.toThrow(ServerError);
    await expect(refusal).rejects.toMatchObject({ status: 409, code, message });
  });
});

describe("HttpTransport behind Home Assistant", () => {
  let network: Network;
  let isLetThrough: boolean;
  let renewed: number;
  let transport: HttpTransport;

  beforeEach(() => {
    network = new Network();
    vi.stubGlobal("fetch", network.fetch);
    isLetThrough = false;
    renewed = 0;
    network.answer = () =>
      isLetThrough
        ? Response.json({ days: [] })
        : new Response("401: Unauthorized", { status: 401 });
    transport = new HttpTransport("/ha", async () => {
      renewed++;
      isLetThrough = true;
      return Promise.resolve(true);
    });
  });

  it("has requests that were turned away let through, with one renewal for all", async () => {
    const [first, second] = await Promise.all([
      transport.data.completions(),
      transport.data.completions(),
    ]);
    expect([first, second]).toStrictEqual([[], []]);
    expect(renewed).toBe(1);
    expect(network.sent).toHaveLength(4);
    expect(network.sent[0]?.path).toBe("/ha/api/progress");
  });

  it("says so when they are turned away all the same", async () => {
    const refused = new HttpTransport("/ha", async () => Promise.resolve(true));
    await expect(refused.data.completions()).rejects.toBeInstanceOf(
      ServerError,
    );
    expect(network.sent).toHaveLength(2);
  });

  it("does not send again for one person what another asked for", async () => {
    const shared = new HttpTransport("/ha", async () => {
      shared.signIn.resume({ ...ANN, id: "ben" });
      return Promise.resolve(true);
    });
    shared.signIn.resume(ANN);
    await expect(shared.data.completions()).rejects.toThrow("401");
    expect(network.sent).toHaveLength(1);
  });

  it("renews nothing when Waymark itself refuses", async () => {
    network.answer = () =>
      Response.json({ error: { code: "x", message: "No" } }, { status: 401 });
    await expect(transport.data.completions()).rejects.toThrow("No");
    expect(renewed).toBe(0);
  });
});
