/** @file Keeps an account safe, over HTTP. */

import type { HttpClient } from "./http-client.ts";
import type { AccountApi, SecurityReport, TwoStepSetup } from "./ports.ts";

/** Keeps an account safe. */
export class AccountCalls implements AccountApi {
  readonly #client: HttpClient;

  constructor(client: HttpClient) {
    this.#client = client;
  }

  /** The devices that are signed in, and what happened lately. */
  security(): Promise<SecurityReport> {
    return this.#client.request("GET", "/api/account/security");
  }

  /** Give the password again, before a step that needs it. */
  async confirmPassword(password: string): Promise<void> {
    await this.#client.request("POST", "/api/account/confirm", { password });
  }

  /** Change the password; returns how many other devices that signed out. */
  async changePassword(current: string, next: string): Promise<number> {
    return (
      await this.#client.request<{ ended: number }>(
        "POST",
        "/api/account/password",
        {
          current,
          next,
        },
      )
    ).ended;
  }

  /** Make a secret for an authenticator app. */
  startTwoStep(): Promise<TwoStepSetup> {
    return this.#client.request("POST", "/api/account/two-step/start", {});
  }

  /** Ask for a code from now on; returns the recovery codes. */
  async turnOnTwoStep(code: string): Promise<readonly string[]> {
    return (
      await this.#client.request<{ codes: string[] }>(
        "POST",
        "/api/account/two-step/on",
        { code },
      )
    ).codes;
  }

  /** Replace the recovery codes; returns the new ones. */
  async renewRecoveryCodes(): Promise<readonly string[]> {
    return (
      await this.#client.request<{ codes: string[] }>(
        "POST",
        "/api/account/two-step/codes",
        {},
      )
    ).codes;
  }

  /** Stop asking for a code. */
  async turnOffTwoStep(): Promise<void> {
    await this.#client.request("POST", "/api/account/two-step/off", {});
  }

  /** Send a code to an address that is to get links that set a new password. */
  async proposeRecoveryEmail(address: string): Promise<void> {
    await this.#client.request("POST", "/api/account/recovery-email/propose", {
      address,
    });
  }

  /** Give that code back; returns the address. */
  async acceptRecoveryEmail(code: string): Promise<string> {
    return (
      await this.#client.request<{ address: string }>(
        "POST",
        "/api/account/recovery-email/accept",
        { code },
      )
    ).address;
  }

  /** Send no more links by email. */
  async removeRecoveryEmail(): Promise<void> {
    await this.#client.request(
      "POST",
      "/api/account/recovery-email/remove",
      {},
    );
  }

  /** Sign another device out. */
  async endSession(id: string): Promise<void> {
    await this.#client.request("POST", "/api/account/sessions/end", { id });
  }

  /** Sign out everywhere else; returns how many devices that were. */
  async endOtherSessions(): Promise<number> {
    return (
      await this.#client.request<{ ended: number }>(
        "POST",
        "/api/account/sessions/end-others",
        {},
      )
    ).ended;
  }
}
