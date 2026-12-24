/** @file The Transport over fetch, against the same origin's /api. */

import type {
  Attachment,
  DayTally,
  HistoryFilter,
  HistoryPage,
  Role,
} from "@waymark/core";
import type { Command } from "@waymark/sync";

import {
  OfflineError,
  ServerError,
  type ChangeSet,
  type NewSession,
  type Person,
  type PushRegistration,
  type CodeNeeded,
  type SecurityReport,
  type TwoStepSetup,
  type Seen,
  type SendResult,
  type SessionInfo,
  type SessionUser,
  type Transport,
  type ApiToken,
  type BackupReport,
  type ImportSummary,
  type TokenAccess,
  type MailAddresses,
  type Webhook,
  type WebhookAction,
} from "./ports.js";

/** A string value, or the fallback for anything else. */
function text(value: unknown, fallback: string): string {
  return typeof value === "string" && value !== "" ? value : fallback;
}

/** Read an error body's code and message, falling back to the status text. */
async function failure(response: Response): Promise<ServerError> {
  try {
    const body: unknown = await response.json();
    const error: unknown =
      typeof body === "object" && body !== null && "error" in body
        ? body.error
        : null;
    if (typeof error === "object" && error !== null) {
      const code = "code" in error ? error.code : null;
      const message = "message" in error ? error.message : null;
      return new ServerError(
        response.status,
        text(code, "error"),
        text(message, response.statusText),
      );
    }
  } catch {
    // Not JSON; use the status text below.
  }
  return new ServerError(
    response.status,
    "error",
    response.statusText || `The server answered ${String(response.status)}`,
  );
}

/** The address part that says what this device has seen. */
function query(rev: number, epoch: string | undefined): string {
  return new URLSearchParams({
    since: String(rev),
    ...(epoch === undefined ? {} : { epoch }),
  }).toString();
}

/** Calls the Waymark API with fetch. Responses are trusted as the server's own JSON. */
export class HttpTransport implements Transport {
  readonly #base: string;
  /** Who this tab belongs to; the server refuses requests when someone else has signed in since. */
  #userId: string | null = null;

  constructor(base = "") {
    this.#base = base;
  }

  /** Send a JSON request and decode the JSON answer. */
  #request<T>(
    method: "GET" | "POST",
    path: string,
    body?: unknown,
  ): Promise<T> {
    return this.#fetch(path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  }

  /** Fetch with the session cookie and client header, and decode the JSON answer. */
  async #fetch<T>(
    path: string,
    init: {
      method: string;
      headers: Record<string, string>;
      body?: BodyInit;
      signal?: AbortSignal;
    },
  ): Promise<T> {
    let response: Response;
    try {
      response = await fetch(`${this.#base}${path}`, {
        ...init,
        credentials: "same-origin",
        headers: {
          ...init.headers,
          "x-waymark-client": "web",
          ...(this.#userId === null ? {} : { "x-waymark-user": this.#userId }),
        },
      });
    } catch {
      throw new OfflineError("Can't reach the server");
    }
    if (!response.ok) {
      throw await failure(response);
    }
    return (await response.json()) as T;
  }

  /** Who is signed in, unless the server takes too long to say. */
  async session(patience: number): Promise<SessionInfo> {
    const session = await this.#fetch<SessionInfo>("/api/session", {
      method: "GET",
      headers: {},
      signal: AbortSignal.timeout(patience),
    });
    this.#userId = session.user?.id ?? null;
    return session;
  }

  /** Whether the account of this tab is still the one that is signed in. */
  async isSignedIn(): Promise<boolean> {
    // Not `session`, after which this tab would speak for whoever that says.
    const { user } = await this.#request<SessionInfo>("GET", "/api/session");
    return user?.id === this.#userId;
  }

  /** Go on as someone; the server still checks the session cookie. */
  resume(user: SessionUser): void {
    this.#userId = user.id;
  }

  /** Remember who signed in. */
  #signedInAs(session: NewSession): NewSession {
    this.#userId = session.user.id;
    return session;
  }

  /** Create the owner account. */
  async setup(name: string, password: string): Promise<NewSession> {
    return this.#signedInAs(
      await this.#request("POST", "/api/setup", { name, password }),
    );
  }

  /** Create an account with an invite. */
  async join(
    token: string,
    name: string,
    password: string,
  ): Promise<NewSession> {
    return this.#signedInAs(
      await this.#request("POST", "/api/join", { token, name, password }),
    );
  }

  /** Sign in, or find out that a code is needed too. */
  async signIn(
    name: string,
    password: string,
  ): Promise<NewSession | CodeNeeded> {
    const next = await this.#request<NewSession | CodeNeeded>(
      "POST",
      "/api/sign-in",
      { name, password },
    );
    return "challenge" in next ? next : this.#signedInAs(next);
  }

  /** Finish signing in with a code. */
  async signInWithCode(challenge: string, code: string): Promise<NewSession> {
    return this.#signedInAs(
      await this.#request("POST", "/api/sign-in/code", { challenge, code }),
    );
  }

  /** Ask for a link that sets a new password. */
  async askForReset(name: string): Promise<void> {
    await this.#request("POST", "/api/reset/ask", { name });
  }

  /** The name of the account whose password a link sets. */
  async resetName(token: string): Promise<string> {
    return (
      await this.#request<{ name: string }>("POST", "/api/reset/check", {
        token,
      })
    ).name;
  }

  /** Set a new password with a link. */
  async resetPassword(token: string, password: string): Promise<void> {
    await this.#request("POST", "/api/reset", { token, password });
  }

  /** Sign out. */
  async signOut(): Promise<void> {
    await this.#request("POST", "/api/sign-out", {});
  }

  /** Fetch changes after `since`. */
  changes({ rev, epoch }: Seen): Promise<ChangeSet> {
    return this.#request("GET", `/api/sync/changes?${query(rev, epoch)}`);
  }

  /** Send commands and fetch changes after `since`. */
  send(
    commands: readonly Command[],
    { rev, epoch }: Seen,
  ): Promise<SendResult> {
    return this.#request("POST", `/api/sync/commands?${query(rev, epoch)}`, {
      commands,
    });
  }

  /** Store a file for a comment. */
  async upload(file: Blob, name: string): Promise<Attachment> {
    return (
      await this.#fetch<{ attachment: Attachment }>("/api/files", {
        method: "POST",
        headers: {
          "content-type":
            file.type === "" ? "application/octet-stream" : file.type,
          "x-file-name": encodeURIComponent(name),
        },
        body: file,
      })
    ).attachment;
  }

  /** The server's public key for push subscriptions. */
  async pushKey(): Promise<string> {
    return (await this.#request<{ publicKey: string }>("GET", "/api/push"))
      .publicKey;
  }

  /** Send this account's reminders to a device. */
  async pushSubscribe(registration: PushRegistration): Promise<void> {
    await this.#request("POST", "/api/push/subscribe", registration);
  }

  /** Go on sending to a device whose notifications are on. */
  async pushRenew(registration: PushRegistration): Promise<boolean> {
    return (
      await this.#request<{ subscribed: boolean }>(
        "POST",
        "/api/push/renew",
        registration,
      )
    ).subscribed;
  }

  /** Stop sending to a device. */
  async pushUnsubscribe(endpoint: string): Promise<void> {
    await this.#request("POST", "/api/push/unsubscribe", { endpoint });
  }

  /** Push a test message to the account's devices. */
  async pushTest(): Promise<void> {
    await this.#request("POST", "/api/push/test", {});
  }

  /** Whether the server can send email. */
  async mailConfigured(): Promise<boolean> {
    return (await this.#request<{ configured: boolean }>("GET", "/api/mail"))
      .configured;
  }

  /** Email a test message to the account's address. */
  async mailTest(): Promise<void> {
    await this.#request("POST", "/api/mail/test", {});
  }

  /** Whether the account has a calendar feed link. */
  async feedActive(): Promise<boolean> {
    return (await this.#request<{ active: boolean }>("GET", "/api/feed"))
      .active;
  }

  /** Make a feed link, replacing any earlier one; returns its path. */
  async feedCreate(): Promise<string> {
    return (await this.#request<{ path: string }>("POST", "/api/feed", {}))
      .path;
  }

  /** Stop the feed link from working. */
  async feedRemove(): Promise<void> {
    await this.#request("POST", "/api/feed/remove", {});
  }

  /** The devices that are signed in, and what happened lately. */
  security(): Promise<SecurityReport> {
    return this.#request("GET", "/api/account/security");
  }

  /** Give the password again, before a step that needs it. */
  async confirmPassword(password: string): Promise<void> {
    await this.#request("POST", "/api/account/confirm", { password });
  }

  /** Change the password; returns how many other devices that signed out. */
  async changePassword(current: string, next: string): Promise<number> {
    return (
      await this.#request<{ ended: number }>("POST", "/api/account/password", {
        current,
        next,
      })
    ).ended;
  }

  /** Make a secret for an authenticator app. */
  startTwoStep(): Promise<TwoStepSetup> {
    return this.#request("POST", "/api/account/two-step/start", {});
  }

  /** Ask for a code from now on; returns the recovery codes. */
  async turnOnTwoStep(code: string): Promise<readonly string[]> {
    return (
      await this.#request<{ codes: string[] }>(
        "POST",
        "/api/account/two-step/on",
        { code },
      )
    ).codes;
  }

  /** Replace the recovery codes; returns the new ones. */
  async renewRecoveryCodes(): Promise<readonly string[]> {
    return (
      await this.#request<{ codes: string[] }>(
        "POST",
        "/api/account/two-step/codes",
        {},
      )
    ).codes;
  }

  /** Stop asking for a code. */
  async turnOffTwoStep(): Promise<void> {
    await this.#request("POST", "/api/account/two-step/off", {});
  }

  /** Stop asking someone else for a code. */
  async turnOffTwoStepFor(id: string): Promise<void> {
    await this.#request("POST", "/api/people/two-step-off", { id });
  }

  /** Send a code to an address that is to get links that set a new password. */
  async proposeRecoveryEmail(address: string): Promise<void> {
    await this.#request("POST", "/api/account/recovery-email/propose", {
      address,
    });
  }

  /** Give that code back; returns the address. */
  async acceptRecoveryEmail(code: string): Promise<string> {
    return (
      await this.#request<{ address: string }>(
        "POST",
        "/api/account/recovery-email/accept",
        { code },
      )
    ).address;
  }

  /** Send no more links by email. */
  async removeRecoveryEmail(): Promise<void> {
    await this.#request("POST", "/api/account/recovery-email/remove", {});
  }

  /** Sign another device out. */
  async endSession(id: string): Promise<void> {
    await this.#request("POST", "/api/account/sessions/end", { id });
  }

  /** Sign out everywhere else; returns how many devices that were. */
  async endOtherSessions(): Promise<number> {
    return (
      await this.#request<{ ended: number }>(
        "POST",
        "/api/account/sessions/end-others",
        {},
      )
    ).ended;
  }

  /** The account's API tokens, oldest first. */
  async tokens(): Promise<readonly ApiToken[]> {
    return (await this.#request<{ tokens: ApiToken[] }>("GET", "/api/tokens"))
      .tokens;
  }

  /** Make an API token; returns its secret. */
  async createToken(
    name: string,
    access: TokenAccess,
    days: number | null,
  ): Promise<string> {
    return (
      await this.#request<{ secret: string }>("POST", "/api/tokens", {
        name,
        access,
        days,
      })
    ).secret;
  }

  /** Stop an API token from working. */
  async revokeToken(id: string): Promise<void> {
    await this.#request("POST", "/api/tokens/revoke", { id });
  }

  /** The addresses that turn email into tasks. */
  mailAddresses(): Promise<MailAddresses> {
    return this.#request<MailAddresses>("GET", "/api/inbound");
  }

  /** Make an address that adds tasks to a project. */
  async createMailAddress(projectId: string): Promise<void> {
    await this.#request("POST", "/api/inbound", { projectId });
  }

  /** Stop an address from adding tasks. */
  async removeMailAddress(address: string): Promise<void> {
    await this.#request("POST", "/api/inbound/remove", { address });
  }

  /** Look for new email now. */
  async checkMail(): Promise<void> {
    await this.#request("POST", "/api/inbound/check", {});
  }

  /** The account's webhooks, oldest first. */
  async webhooks(): Promise<readonly Webhook[]> {
    return (
      await this.#request<{ webhooks: Webhook[] }>("GET", "/api/webhooks")
    ).webhooks;
  }

  /** Make a webhook; returns the secret that signs its messages. */
  async createWebhook(url: string, topics: readonly string[]): Promise<string> {
    return (
      await this.#request<{ secret: string }>("POST", "/api/webhooks", {
        url,
        topics,
      })
    ).secret;
  }

  /** Remove a webhook, turn it back on, or post a test message to it. */
  async webhookAction(id: string, action: WebhookAction): Promise<void> {
    await this.#request("POST", `/api/webhooks/${action}`, { id });
  }

  /** One page of the history. */
  history(filter: HistoryFilter): Promise<HistoryPage> {
    const { projectId, taskId, actorId, event, before } = filter;
    const given = Object.entries({
      project: projectId,
      task: taskId,
      actor: actorId,
      event,
      before,
    }).flatMap(([name, value]) =>
      value === null ? [] : [[name, String(value)]],
    );
    const query = new URLSearchParams(given).toString();
    return this.#request("GET", `/api/history?${query}`);
  }

  /** How many tasks the user completed, by day and project. */
  async completions(): Promise<readonly DayTally[]> {
    return (await this.#request<{ days: DayTally[] }>("GET", "/api/progress"))
      .days;
  }

  /** Everyone with an account. */
  async people(): Promise<readonly Person[]> {
    return (await this.#request<{ people: Person[] }>("GET", "/api/people"))
      .people;
  }

  /** Make an invite; returns its secret. */
  async invite(): Promise<string> {
    return (
      await this.#request<{ token: string }>("POST", "/api/people/invite", {})
    ).token;
  }

  /** Make a link that sets someone's password; returns its secret. */
  async makeReset(id: string): Promise<string> {
    return (
      await this.#request<{ token: string }>("POST", "/api/people/reset", {
        id,
      })
    ).token;
  }

  /** Remove a person and everything in their account. */
  async removePerson(id: string): Promise<void> {
    await this.#request("POST", "/api/people/remove", { id });
  }

  /** Add everything in an export, or a file from another app, to the account. */
  importArchive(file: File): Promise<ImportSummary> {
    return this.#fetch("/api/import", {
      method: "POST",
      headers: {
        "content-type": "application/octet-stream",
        "x-file-name": encodeURIComponent(file.name),
      },
      body: file,
    });
  }

  /** The server's backups; only for the owner. */
  backups(): Promise<BackupReport> {
    return this.#request("GET", "/api/backups");
  }

  /** Make a backup now; only for the owner. */
  makeBackup(): Promise<BackupReport> {
    return this.#request("POST", "/api/backups", {});
  }

  /** Share a project with someone. */
  async addMember(
    projectId: string,
    userId: string,
    role: Role,
  ): Promise<void> {
    await this.#request("POST", "/api/members/add", {
      projectId,
      userId,
      role,
    });
  }

  /** Change someone's role in a project. */
  async setRole(projectId: string, userId: string, role: Role): Promise<void> {
    await this.#request("POST", "/api/members/role", {
      projectId,
      userId,
      role,
    });
  }

  /** Take a project away from someone, or leave it. */
  async removeMember(projectId: string, userId: string): Promise<void> {
    await this.#request("POST", "/api/members/remove", { projectId, userId });
  }
}
