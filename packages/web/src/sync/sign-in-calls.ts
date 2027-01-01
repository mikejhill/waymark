/** @file Starts and ends sessions, and gets people back in, over HTTP. */

import type { HttpClient } from "./http-client.ts";
import type {
  CodeNeeded,
  NewSession,
  SessionInfo,
  SessionUser,
  SignInApi,
  SignOutFrom,
} from "./ports.ts";

/** Starts and ends sessions, and gets people back in. */
export class SignInCalls implements SignInApi {
  readonly #client: HttpClient;

  constructor(client: HttpClient) {
    this.#client = client;
  }

  /** Who is signed in, unless the server takes too long to say. */
  async session(patience: number): Promise<SessionInfo> {
    const session = await this.#client.fetch<SessionInfo>("/api/session", {
      method: "GET",
      headers: {},
      signal: AbortSignal.timeout(patience),
    });
    this.#client.userId = session.user?.id ?? null;
    return session;
  }

  /** Whether this tab's account is still signed in, unless the server takes too long to say. */
  async isSignedIn(patience: number): Promise<boolean> {
    // Not `session`, after which this tab would speak for whoever that says.
    const { user } = await this.#client.fetch<SessionInfo>("/api/session", {
      method: "GET",
      headers: {},
      signal: AbortSignal.timeout(patience),
    });
    return user?.id === this.#client.userId;
  }

  /** Go on as someone; the server still checks the session cookie. */
  resume(user: SessionUser): void {
    this.#client.userId = user.id;
  }

  /** Create the owner account. */
  async setup(name: string, password: string): Promise<NewSession> {
    return this.#signedInAs(
      await this.#client.request("POST", "/api/setup", { name, password }),
    );
  }

  /** The name of the account an invite opens, or null when it makes a new one. */
  async inviteName(token: string): Promise<string | null> {
    return (
      await this.#client.request<{ name: string | null }>(
        "POST",
        "/api/join/check",
        { token },
      )
    ).name;
  }

  /** Create an account with an invite, or open the one it is for. */
  async join(
    token: string,
    name: string,
    password: string,
  ): Promise<NewSession> {
    return this.#signedInAs(
      await this.#client.request("POST", "/api/join", {
        token,
        name,
        password,
      }),
    );
  }

  /** Sign in, or find out that a code is needed too. */
  async signIn(
    name: string,
    password: string,
  ): Promise<NewSession | CodeNeeded> {
    const next = await this.#client.request<NewSession | CodeNeeded>(
      "POST",
      "/api/sign-in",
      { name, password },
    );
    return "challenge" in next ? next : this.#signedInAs(next);
  }

  /** Finish signing in with a code. */
  async signInWithCode(challenge: string, code: string): Promise<NewSession> {
    return this.#signedInAs(
      await this.#client.request("POST", "/api/sign-in/code", {
        challenge,
        code,
      }),
    );
  }

  /** Ask for a link that sets a new password. */
  async askForReset(name: string): Promise<void> {
    await this.#client.request("POST", "/api/reset/ask", { name });
  }

  /** The name of the account whose password a link sets. */
  async resetName(token: string): Promise<string> {
    return (
      await this.#client.request<{ name: string }>("POST", "/api/reset/check", {
        token,
      })
    ).name;
  }

  /** Set a new password with a link. */
  async resetPassword(token: string, password: string): Promise<void> {
    await this.#client.request("POST", "/api/reset", { token, password });
  }

  /** End the session on this device, or every one of the account at once. */
  async signOut(from: SignOutFrom): Promise<void> {
    await this.#client.request("POST", "/api/sign-out", { from });
  }

  /** Remember who signed in. */
  #signedInAs(session: NewSession): NewSession {
    this.#client.userId = session.user.id;
    return session;
  }
}
