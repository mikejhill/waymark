/** @file Tests for accounts beyond the owner's: invites, joining, and removal. */

import { describe, expect, it } from "vitest";

import { Harness } from "./harness.ts";

/** Invites people, and lists them. */
class Invites {
  static readonly #password = "correct horse battery";
  static readonly dayMs = 24 * 60 * 60 * 1000;

  /** Make an invite as the owner and return its secret. */
  static async invite(h: Harness, cookie: string): Promise<string> {
    const response = await h.send("POST", "/api/people/invite", {}, cookie);
    return (await Harness.json<{ token: string }>(response)).token;
  }

  /** Join with an invite. */
  static async join(
    h: Harness,
    token: string,
    name: string,
  ): Promise<Response> {
    return h.send("POST", "/api/join", {
      token,
      name,
      password: Invites.#password,
    });
  }

  /** The people a signed-in user sees. */
  static async people(
    h: Harness,
    cookie: string,
  ): Promise<{ id: string; name: string; owner: boolean }[]> {
    const response = await h.send("GET", "/api/people", undefined, cookie);
    return (
      await Harness.json<{
        people: { id: string; name: string; owner: boolean }[];
      }>(response)
    ).people;
  }
}

describe("joining by invite", () => {
  it("creates a separate account with its own Inbox", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const joined = await Invites.join(
      h,
      await Invites.invite(h, owner),
      "Robin",
    );
    expect(joined.status).toBe(200);
    expect(await joined.json()).toMatchObject({
      user: { name: "Robin", owner: false },
    });
    expect(await Invites.people(h, Harness.cookieOf(joined))).toMatchObject([
      { name: "Mika", owner: true },
      { name: "Robin", owner: false },
    ]);
    const [first = "", second = ""] = h.store.users.all().map(({ id }) => id);
    expect(h.workspace.state(second).project.size).toBe(1);
    expect([...h.workspace.state(second).project.keys()]).not.toStrictEqual([
      ...h.workspace.state(first).project.keys(),
    ]);
  });

  it("works once, for a week, with a name nobody has", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const token = await Invites.invite(h, owner);
    expect((await Invites.join(h, token, "mika")).status).toBe(409);
    expect((await Invites.join(h, token, "Robin")).status).toBe(200);
    expect((await Invites.join(h, token, "Alex")).status).toBe(403);
    const late = await Invites.invite(h, owner);
    h.clock.advance(8 * Invites.dayMs);
    expect((await Invites.join(h, late, "Alex")).status).toBe(403);
    expect((await Invites.join(h, "made-up", "Alex")).status).toBe(403);
  });

  it("is offered only by the owner", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const robin = Harness.cookieOf(
      await Invites.join(h, await Invites.invite(h, owner), "Robin"),
    );
    const asRobin = await h.send("POST", "/api/people/invite", {}, robin);
    expect(asRobin.status).toBe(403);
    expect((await h.send("POST", "/api/people/invite", {})).status).toBe(401);
    expect((await h.send("GET", "/api/people")).status).toBe(401);
  });
});

describe("removing a person", () => {
  it("ends their session and deletes their account and files", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const robin = Harness.cookieOf(
      await Invites.join(h, await Invites.invite(h, owner), "Robin"),
    );
    const id = h.store.users.all()[1]?.id ?? "";
    const file = await h.files.save(
      id,
      "note.txt",
      "text/plain",
      new Uint8Array([1]),
    );
    const removed = await h.send("POST", "/api/people/remove", { id }, owner);
    expect(removed.status).toBe(200);
    expect((await h.send("GET", "/api/people", undefined, robin)).status).toBe(
      401,
    );
    expect(await Invites.people(h, owner)).toHaveLength(1);
    expect(h.workspace.state(id).project.size).toBe(0);
    await expect(h.files.open(id, file.id)).rejects.toThrow("No such file");
  });

  it("is refused for the owner, for strangers, and by anyone else", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const robin = Harness.cookieOf(
      await Invites.join(h, await Invites.invite(h, owner), "Robin"),
    );
    const id = h.store.users.all()[0]?.id ?? "";
    const remove = async (who: string, cookie: string): Promise<number> =>
      (await h.send("POST", "/api/people/remove", { id: who }, cookie)).status;
    expect(await remove(id, owner)).toBe(400);
    expect(await remove("nobody", owner)).toBe(404);
    expect(await remove(id, robin)).toBe(403);
  });
});
