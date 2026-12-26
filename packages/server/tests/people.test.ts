/** @file Tests for accounts beyond the owner's: invites, joining, and removal. */

import { describe, expect, it } from "vitest";

import {
  harness,
  send,
  sessionCookie,
  signedIn,
  type Harness,
} from "./harness.ts";

const PASSWORD = "correct horse battery";
const DAY_MS = 24 * 60 * 60 * 1000;

/** Make an invite as the owner and return its secret. */
async function invite(h: Harness, cookie: string): Promise<string> {
  const response = await send(h, "POST", "/api/people/invite", {}, cookie);
  return ((await response.json()) as { token: string }).token;
}

/** Join with an invite. */
async function join(
  h: Harness,
  token: string,
  name: string,
): Promise<Response> {
  return send(h, "POST", "/api/join", { token, name, password: PASSWORD });
}

/** The people a signed-in user sees. */
async function people(
  h: Harness,
  cookie: string,
): Promise<{ id: string; name: string; owner: boolean }[]> {
  const response = await send(h, "GET", "/api/people", undefined, cookie);
  return (
    (await response.json()) as {
      people: { id: string; name: string; owner: boolean }[];
    }
  ).people;
}

describe("joining by invite", () => {
  it("creates a separate account with its own Inbox", async () => {
    const h = harness();
    const owner = await signedIn(h);
    const joined = await join(h, await invite(h, owner), "Robin");
    expect(joined.status).toBe(200);
    expect(await joined.json()).toMatchObject({
      user: { name: "Robin", owner: false },
    });
    expect(await people(h, sessionCookie(joined))).toMatchObject([
      { name: "Mika", owner: true },
      { name: "Robin", owner: false },
    ]);
    const [first = "", second = ""] = h.store.users().map(({ id }) => id);
    expect(h.workspace.state(second).project.size).toBe(1);
    expect([...h.workspace.state(second).project.keys()]).not.toStrictEqual([
      ...h.workspace.state(first).project.keys(),
    ]);
  });

  it("works once, for a week, with a name nobody has", async () => {
    const h = harness();
    const owner = await signedIn(h);
    const token = await invite(h, owner);
    expect((await join(h, token, "mika")).status).toBe(409);
    expect((await join(h, token, "Robin")).status).toBe(200);
    expect((await join(h, token, "Alex")).status).toBe(403);
    const late = await invite(h, owner);
    h.clock.advance(8 * DAY_MS);
    expect((await join(h, late, "Alex")).status).toBe(403);
    expect((await join(h, "made-up", "Alex")).status).toBe(403);
  });

  it("is offered only by the owner", async () => {
    const h = harness();
    const owner = await signedIn(h);
    const robin = sessionCookie(await join(h, await invite(h, owner), "Robin"));
    const asRobin = await send(h, "POST", "/api/people/invite", {}, robin);
    expect(asRobin.status).toBe(403);
    expect((await send(h, "POST", "/api/people/invite", {})).status).toBe(401);
    expect((await send(h, "GET", "/api/people")).status).toBe(401);
  });
});

describe("removing a person", () => {
  it("ends their session and deletes their account and files", async () => {
    const h = harness();
    const owner = await signedIn(h);
    const robin = sessionCookie(await join(h, await invite(h, owner), "Robin"));
    const id = h.store.users()[1]?.id ?? "";
    const file = await h.files.save(
      id,
      "note.txt",
      "text/plain",
      new Uint8Array([1]),
    );
    const removed = await send(h, "POST", "/api/people/remove", { id }, owner);
    expect(removed.status).toBe(200);
    expect((await send(h, "GET", "/api/people", undefined, robin)).status).toBe(
      401,
    );
    expect(await people(h, owner)).toHaveLength(1);
    expect(h.workspace.state(id).project.size).toBe(0);
    await expect(h.files.open(id, file.id)).rejects.toThrow("No such file");
  });

  it("is refused for the owner, for strangers, and by anyone else", async () => {
    const h = harness();
    const owner = await signedIn(h);
    const robin = sessionCookie(await join(h, await invite(h, owner), "Robin"));
    const id = h.store.users()[0]?.id ?? "";
    const remove = async (who: string, cookie: string): Promise<number> =>
      (await send(h, "POST", "/api/people/remove", { id: who }, cookie)).status;
    expect(await remove(id, owner)).toBe(400);
    expect(await remove("nobody", owner)).toBe(404);
    expect(await remove(id, robin)).toBe(403);
  });
});
