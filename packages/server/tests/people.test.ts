/** @file Tests for accounts beyond the owner's: invites, joining, and removal. */

import { describe, expect, it } from "vitest";

import { Harness, Ids } from "./harness.ts";
import { Made } from "./sharing-fixtures.ts";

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

describe("adding a person before they come in", () => {
  /** Add someone as the owner; gives their id. */
  const add = async (
    h: Harness,
    cookie: string,
    name: string,
  ): Promise<string> => {
    const answer = await h.send("POST", "/api/people/add", { name }, cookie);
    return (await Harness.json<{ person: { id: string } }>(answer)).person.id;
  };
  /** Make the invite to someone's account. */
  const inviteTo = async (
    h: Harness,
    cookie: string,
    id: string,
  ): Promise<string> => {
    const answer = await h.send("POST", "/api/people/invite", { id }, cookie);
    return (await Harness.json<{ token: string }>(answer)).token;
  };
  /** The name behind an invite, as the page asks for it. */
  const check = async (h: Harness, token: string): Promise<unknown> =>
    (await h.send("POST", "/api/join/check", { token })).json();

  it("lets tasks be given to them, which their invite then opens", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const id = await add(h, owner, " Robin ");
    const ownerId = h.store.users.all()[0]?.id ?? "";
    h.workspace.apply(ownerId, [
      {
        id: Ids.next(),
        type: "put",
        target: { kind: "project", value: Made.project("home") },
      },
    ]);
    h.sharing.add(ownerId, "home", id, "editor");
    h.workspace.apply(ownerId, [
      {
        id: Ids.next(),
        type: "put",
        target: {
          kind: "task",
          value: Made.task("dust", "home", { assigneeId: id }),
        },
      },
    ]);
    expect(h.workspace.state(ownerId).task.get("dust")?.assigneeId).toBe(id);
    expect(await Invites.people(h, owner)).toMatchObject([
      { name: "Mika", waiting: false },
      { name: "Robin", waiting: true },
    ]);

    const token = await inviteTo(h, owner, id);
    expect(await check(h, token)).toStrictEqual({ name: "Robin" });
    const joined = await Invites.join(h, token, "Someone else");
    expect(await joined.json()).toMatchObject({ user: { id, name: "Robin" } });
    expect(h.workspace.state(id).task.get("dust")?.assigneeId).toBe(id);
    expect(await Invites.people(h, owner)).toMatchObject([
      { waiting: false },
      { name: "Robin", waiting: false },
    ]);
    const signedIn = await h.send("POST", "/api/sign-in", {
      name: "Robin",
      password: "correct horse battery",
    });
    expect(signedIn.status).toBe(200);
  });

  it("keeps the account closed until the newest invite is used, once", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const id = await add(h, owner, "Robin");
    for (const password of ["", "correct horse battery"]) {
      const guess = { name: "Robin", password };
      expect((await h.send("POST", "/api/sign-in", guess)).status).toBe(401);
    }
    const first = await inviteTo(h, owner, id);
    const second = await inviteTo(h, owner, id);
    expect((await Invites.join(h, first, "Robin")).status).toBe(403);
    const weak = { token: second, name: "Robin", password: "short" };
    expect((await h.send("POST", "/api/join", weak)).status).toBe(400);
    expect((await Invites.join(h, second, "Robin")).status).toBe(200);
    expect((await Invites.join(h, second, "Robin")).status).toBe(403);
    const late = await h.send("POST", "/api/people/invite", { id }, owner);
    expect(late.status).toBe(409);
  });

  it("ends the invite when they come in another way, or are removed", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const robin = await add(h, owner, "Robin");
    const toRobin = await inviteTo(h, owner, robin);
    h.store.users.replacePassword(robin, "", "set with a password link");
    expect((await Invites.join(h, toRobin, "Robin")).status).toBe(403);
    const alex = await add(h, owner, "Alex");
    const toAlex = await inviteTo(h, owner, alex);
    await h.send("POST", "/api/people/remove", { id: alex }, owner);
    expect((await Invites.join(h, toAlex, "Alex")).status).toBe(403);
  });

  it("ends password links made before the invite was used", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const id = await add(h, owner, "Robin");
    const made = await h.send("POST", "/api/people/reset", { id }, owner);
    const { token } = await Harness.json<{ token: string }>(made);
    await Invites.join(h, await inviteTo(h, owner, id), "Robin");
    const used = await h.send("POST", "/api/reset", {
      token,
      password: "another long enough one",
    });
    expect(used.status).toBe(403);
  });

  it("is for the owner, and takes a name nobody has", async () => {
    const h = Harness.open();
    const owner = await h.signIn();
    const token = await Invites.invite(h, owner);
    expect(await check(h, token)).toStrictEqual({ name: null });
    const robin = Harness.cookieOf(await Invites.join(h, token, "Robin"));
    const status = async (
      path: string,
      body: unknown,
      cookie: string,
    ): Promise<number> =>
      (await h.send("POST", `/api/people/${path}`, body, cookie)).status;
    expect(await status("add", { name: "Alex" }, robin)).toBe(403);
    expect(await status("add", { name: "robin" }, owner)).toBe(409);
    expect(await status("add", { name: "Élodie" }, owner)).toBe(200);
    expect(await status("add", { name: "élodie" }, owner)).toBe(409);
    expect(await status("add", { name: "\u1E96eather" }, owner)).toBe(200);
    expect(await status("add", { name: "H\u0331eather" }, owner)).toBe(409);
    expect(await status("add", { name: " " }, owner)).toBe(400);
    expect(await status("add", { name: "x".repeat(61) }, owner)).toBe(400);
    expect(await status("invite", { id: "nobody" }, owner)).toBe(404);
    expect((await h.send("POST", "/api/people/add", {})).status).toBe(401);
    expect(h.store.users.count()).toBe(4);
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
