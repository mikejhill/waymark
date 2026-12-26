/** @file Sends reminders to devices and by email, over HTTP. */

import type { HttpClient } from "./http-client.ts";
import type { PushApi, PushRegistration } from "./ports.ts";

/** Sends reminders to devices and by email. */
export class PushCalls implements PushApi {
  readonly #client: HttpClient;

  constructor(client: HttpClient) {
    this.#client = client;
  }

  /** The server's public key for push subscriptions. */
  async pushKey(): Promise<string> {
    return (
      await this.#client.request<{ publicKey: string }>("GET", "/api/push")
    ).publicKey;
  }

  /** Send this account's reminders to a device. */
  async pushSubscribe(registration: PushRegistration): Promise<void> {
    await this.#client.request("POST", "/api/push/subscribe", registration);
  }

  /** Go on sending to a device whose notifications are on. */
  async pushRenew(registration: PushRegistration): Promise<boolean> {
    return (
      await this.#client.request<{ subscribed: boolean }>(
        "POST",
        "/api/push/renew",
        registration,
      )
    ).subscribed;
  }

  /** Stop sending to a device. */
  async pushUnsubscribe(endpoint: string): Promise<void> {
    await this.#client.request("POST", "/api/push/unsubscribe", { endpoint });
  }

  /** Push a test message to the account's devices. */
  async pushTest(): Promise<void> {
    await this.#client.request("POST", "/api/push/test", {});
  }

  /** Whether the server can send email. */
  async mailConfigured(): Promise<boolean> {
    return (
      await this.#client.request<{ configured: boolean }>("GET", "/api/mail")
    ).configured;
  }

  /** Email a test message to the account's address. */
  async mailTest(): Promise<void> {
    await this.#client.request("POST", "/api/mail/test", {});
  }
}
