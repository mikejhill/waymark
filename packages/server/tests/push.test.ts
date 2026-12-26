/** @file Tests for push notifications: registering devices and sending to them. */

import { createServer } from "node:http";

import { describe, expect, it } from "vitest";

import { WebPushSender } from "../src/push/index.ts";
import { Harness } from "./harness.ts";

/** Acts as a browser that takes notifications. */
class Browsers {
  static readonly device = {
    endpoint: "https://push.example.com/device-1",
    p256dh: "key",
    auth: "secret",
  };

  /** A signed-in client for the push routes. */
  static async client(): Promise<{
    h: Harness;
    post: (path: string, body: unknown) => Promise<Response>;
    get: () => Promise<unknown>;
  }> {
    const h = Harness.open();
    const cookie = await h.signIn();
    return {
      h,
      post: async (path, body) =>
        h.send("POST", `/api/push/${path}`, body, cookie),
      get: async () =>
        (await h.send("GET", "/api/push", undefined, cookie)).json(),
    };
  }
}

describe("push registration", () => {
  it("needs a signed-in user", async () => {
    const h = Harness.open();
    expect((await h.send("GET", "/api/push")).status).toBe(401);
    expect(
      (await h.send("POST", "/api/push/subscribe", Browsers.device)).status,
    ).toBe(401);
  });

  it("keeps one key pair for the server", async () => {
    const { get } = await Browsers.client();
    expect(await get()).toStrictEqual({ publicKey: "public-1" });
    expect(await get()).toStrictEqual({ publicKey: "public-1" });
  });

  it.each([
    "http://push.example.com/x",
    "https://127.0.0.1/x",
    "https://[::1]/x",
    "https://localhost/x",
    "https://nas.local/x",
    "https://push.example.com:8443/x",
    "https://user@push.example.com/x",
    "not an address",
  ])("refuses %s as a push service", async (endpoint) => {
    const { post } = await Browsers.client();
    expect(
      (await post("subscribe", { ...Browsers.device, endpoint })).status,
    ).toBe(400);
  });

  it("refuses a device without its keys", async () => {
    const { post } = await Browsers.client();
    expect(
      (await post("subscribe", { endpoint: Browsers.device.endpoint })).status,
    ).toBe(400);
  });

  it("limits how many devices an account has", async () => {
    const { post } = await Browsers.client();
    for (let n = 0; n < 20; n++) {
      const endpoint = `https://push.example.com/${String(n)}`;
      expect(
        (await post("subscribe", { ...Browsers.device, endpoint })).status,
      ).toBe(200);
    }
    expect((await post("subscribe", Browsers.device)).status).toBe(409);
  });
});

describe("sending pushes", () => {
  it("reaches a device until it unsubscribes", async () => {
    const { h, post } = await Browsers.client();
    await post("subscribe", Browsers.device);
    await post("subscribe", Browsers.device);
    expect((await post("test", {})).status).toBe(200);
    expect(h.pushSender.sent).toHaveLength(1);
    expect(JSON.parse(h.pushSender.sent[0]?.message ?? "")).toMatchObject({
      title: "Notifications Work",
      taskId: null,
    });
    await post("unsubscribe", { endpoint: Browsers.device.endpoint });
    await post("test", {});
    expect(h.pushSender.sent).toHaveLength(1);
  });

  it("forgets a device that is gone", async () => {
    const { h, post } = await Browsers.client();
    await post("subscribe", Browsers.device);
    h.pushSender.outcome = "gone";
    await post("test", {});
    await post("test", {});
    expect(h.pushSender.sent).toHaveLength(1);
  });

  it("reports a push service that fails, and keeps the device", async () => {
    const { h, post } = await Browsers.client();
    await post("subscribe", Browsers.device);
    h.pushSender.outcome = new Error("The push service answered 500");
    const response = await post("test", {});
    expect(response.status).toBe(502);
    expect(await response.json()).toMatchObject({
      error: { message: "The push service answered 500" },
    });
    await post("test", {});
    expect(h.pushSender.sent).toHaveLength(2);
  });
});

describe("the web push sender", () => {
  it.each(["https://localhost/x", "https://10.0.0.8/x"])(
    "does not reach into the server's network at %s",
    async (endpoint) => {
      const sender = new WebPushSender("https://example.com");
      const device = {
        endpoint,
        p256dh: sender.generateKeys().publicKey,
        auth: Buffer.alloc(16, 1).toString("base64url"),
      };
      const refusal: unknown = await sender
        .send(device, "{}", sender.generateKeys())
        .catch((error: unknown) => error);
      expect(refusal).toMatchObject({
        cause: { message: expect.stringContaining("own network") as unknown },
      });
    },
  );

  it("makes usable keys and reports a service it cannot reach", async () => {
    // A port that was just closed refuses connections at once.
    const server = createServer();
    await new Promise<void>((resolve) => {
      server.listen(0, "127.0.0.1", resolve);
    });
    const address = server.address();
    const port =
      typeof address === "object" && address !== null ? address.port : 0;
    await new Promise((resolve) => server.close(resolve));

    const sender = new WebPushSender("https://example.com");
    const keys = sender.generateKeys();
    expect(Buffer.from(keys.publicKey, "base64url")).toHaveLength(65);
    const device = {
      endpoint: `https://127.0.0.1:${String(port)}/x`,
      p256dh: sender.generateKeys().publicKey,
      auth: Buffer.alloc(16, 1).toString("base64url"),
    };
    await expect(sender.send(device, "{}", keys)).rejects.toThrow(
      "The push service could not be reached",
    );
  });
});
