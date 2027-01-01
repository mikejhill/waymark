/** @file Connects other programs to an account, over HTTP. */

import type { HttpClient } from "./http-client.ts";
import type {
  ApiToken,
  IntegrationApi,
  MailAddresses,
  NewToken,
  TokenScope,
  Webhook,
  WebhookAction,
} from "./ports.ts";

/** Connects other programs to an account. */
export class IntegrationCalls implements IntegrationApi {
  readonly #client: HttpClient;

  constructor(client: HttpClient) {
    this.#client = client;
  }

  /** Whether the account has a calendar feed link. */
  async feedActive(): Promise<boolean> {
    return (await this.#client.request<{ active: boolean }>("GET", "/api/feed"))
      .active;
  }

  /** Make a feed link, replacing any earlier one; returns its path. */
  async feedCreate(): Promise<string> {
    return (
      await this.#client.request<{ path: string }>("POST", "/api/feed", {})
    ).path;
  }

  /** Stop the feed link from working. */
  async feedRemove(): Promise<void> {
    await this.#client.request("POST", "/api/feed/remove", {});
  }

  /** The account's API tokens, oldest first. */
  async tokens(): Promise<readonly ApiToken[]> {
    return (
      await this.#client.request<{ tokens: ApiToken[] }>("GET", "/api/tokens")
    ).tokens;
  }

  /** Make an API token; without a name the server makes one up. */
  async createToken(
    name: string,
    scopes: readonly TokenScope[],
    days: number | null,
  ): Promise<NewToken> {
    return this.#client.request<NewToken>("POST", "/api/tokens", {
      ...(name.trim() === "" ? {} : { name }),
      scopes,
      days,
    });
  }

  /** Give an API token another secret. */
  async rotateToken(id: string): Promise<NewToken> {
    return this.#client.request<NewToken>("POST", "/api/tokens/rotate", { id });
  }

  /** Stop an API token from working. */
  async revokeToken(id: string): Promise<void> {
    await this.#client.request("POST", "/api/tokens/revoke", { id });
  }

  /** The addresses that turn email into tasks. */
  mailAddresses(): Promise<MailAddresses> {
    return this.#client.request<MailAddresses>("GET", "/api/inbound");
  }

  /** Make an address that adds tasks to a project. */
  async createMailAddress(projectId: string): Promise<void> {
    await this.#client.request("POST", "/api/inbound", { projectId });
  }

  /** Stop an address from adding tasks. */
  async removeMailAddress(address: string): Promise<void> {
    await this.#client.request("POST", "/api/inbound/remove", { address });
  }

  /** Look for new email now. */
  async checkMail(): Promise<void> {
    await this.#client.request("POST", "/api/inbound/check", {});
  }

  /** The account's webhooks, oldest first. */
  async webhooks(): Promise<readonly Webhook[]> {
    return (
      await this.#client.request<{ webhooks: Webhook[] }>(
        "GET",
        "/api/webhooks",
      )
    ).webhooks;
  }

  /** Make a webhook; returns the secret that signs its messages. */
  async createWebhook(url: string, topics: readonly string[]): Promise<string> {
    return (
      await this.#client.request<{ secret: string }>("POST", "/api/webhooks", {
        url,
        topics,
      })
    ).secret;
  }

  /** Remove a webhook, turn it back on, or post a test message to it. */
  async webhookAction(id: string, action: WebhookAction): Promise<void> {
    await this.#client.request("POST", `/api/webhooks/${action}`, { id });
  }
}
