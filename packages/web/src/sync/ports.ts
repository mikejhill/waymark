/** @file What the sync engine needs from the network and from local storage. */

import {
  AppError,
  type Attachment,
  type DayTally,
  type HistoryFilter,
  type HistoryPage,
  type Role,
} from "@waymark/core";
import type { Change, Command } from "@waymark/sync";

import type { LostChange } from "./lost-change.ts";

/** The signed-in user. */
export interface SessionUser {
  readonly id: string;
  readonly name: string;
  /** True for the account that set the server up. */
  readonly owner: boolean;
}

/** Someone with an account on the server. */
export interface Person extends SessionUser {
  /** Whether they were added ahead of time and have not come in yet. */
  readonly waiting?: boolean;
  /** Whether they sign in with a code too, which only the owner is told. */
  readonly twoStep?: boolean;
}

/** A device that is signed in. */
export interface Device {
  readonly id: string;
  /** The browser and system, such as "Firefox on Windows"; empty when they are not known. */
  readonly device: string;
  /** Where it was last used from; empty when that is not known. */
  readonly address: string;
  /** Where it signed in; empty when that was before this was kept. */
  readonly firstAddress: string;
  readonly createdAt: string;
  readonly lastSeenAt: string;
  /** When it is signed out by itself. */
  readonly expiresAt: string;
  /** True for this one. */
  readonly current: boolean;
}

/** Something that happened to the account's security. */
export interface SecurityEvent {
  readonly at: string;
  readonly event: string;
  readonly device: string;
  readonly address: string;
}

/** Whether signing in also asks for a code. */
export interface TwoStepStatus {
  readonly on: boolean;
  readonly codesLeft: number;
}

/** What an authenticator app needs to make codes. */
export interface TwoStepSetup {
  readonly secret: string;
  /** Opens an authenticator app, also from a QR code. */
  readonly address: string;
}

/** Where a link that sets a new password can be emailed. */
export interface RecoveryEmailStatus {
  /** Whether the server can send such links at all. */
  readonly available: boolean;
  readonly address: string | null;
}

/** What the Security screen shows. */
export interface SecurityReport {
  readonly twoStep: TwoStepStatus;
  readonly recoveryEmail: RecoveryEmailStatus;
  /** This one first, then the last used. */
  readonly devices: readonly Device[];
  /** Newest first. */
  readonly events: readonly SecurityEvent[];
}

/** One thing a token can be allowed to do. */
export type TokenScope =
  "tasks:read" | "tasks:write" | "projects:read" | "projects:write" | "delete";

/** A token just made: the only time its secret is known. */
export interface NewToken {
  readonly id: string;
  readonly secret: string;
  /** The fingerprint of the certificate Waymark made for itself, or null when it made none. */
  readonly fingerprint: string | null;
  /** The names that the owner's own certificate for the API is for; none for one Waymark made. */
  readonly names: readonly string[];
}

/** A token another program uses, without its secret. */
export interface ApiToken {
  readonly id: string;
  readonly name: string;
  /** What it may do; a newer server may have more than are known here. */
  readonly scopes: readonly string[];
  readonly createdAt: string;
  readonly lastUsedAt: string | null;
  /** When it stops working, or null when it goes on. */
  readonly expiresAt: string | null;
}

/** The addresses that turn email into tasks. */
export interface MailAddresses {
  /** False while the server's owner has set up no mailbox. */
  readonly configured: boolean;
  readonly addresses: readonly {
    readonly address: string;
    /** Where tasks go, or null for the Inbox. */
    readonly projectId: string | null;
  }[];
}

/** What can be done with a webhook. */
export type WebhookAction = "remove" | "resume" | "test";

/** An address that is told what happens, without the secret that signs its messages. */
export interface Webhook {
  readonly id: string;
  readonly url: string;
  readonly topics: readonly string[];
  readonly createdAt: string;
  /** False once it did not answer for days. */
  readonly active: boolean;
  readonly lastSentAt: string | null;
  readonly lastError: string | null;
}

/** How much an import added. */
export interface ImportSummary {
  readonly projects: number;
  readonly tasks: number;
  readonly comments: number;
  readonly files: number;
  /** Lines and items that could not be read, or that belong to nothing in the file. */
  readonly skipped: number;
  /** Files in a ZIP that could not be read, with the reason. */
  readonly unread: readonly {
    readonly name: string;
    readonly reason: string;
  }[];
}

/** The server's daily backups. */
export interface BackupReport {
  /** The folder on the server. */
  readonly dir: string;
  /** How many are kept; 0 when backups are off. */
  readonly keep: number;
  /** Newest first; the size is the database's, in bytes. */
  readonly backups: readonly {
    readonly name: string;
    readonly at: string;
    readonly size: number;
  }[];
  /** How many attached files the newest one lacks. */
  readonly missing: number;
  /** Why the last attempt failed, or the folder cannot be read; null when all is well. */
  readonly problem: string | null;
}

/** The server's view of the current session. */
export interface SessionInfo {
  readonly setupRequired: boolean;
  /** Whether a link that sets a new password can be asked for by email. */
  readonly resetsByEmail: boolean;
  readonly user: SessionUser | null;
  /** When the session ends; null when nobody is signed in. */
  readonly expiresAt: string | null;
}

/** A session that began: whose it is, and when it ends. */
export interface NewSession {
  readonly user: SessionUser;
  readonly expiresAt: string;
}

/** What a device has seen of the server's revisions. */
export interface Seen {
  readonly rev: number;
  /** The run of revisions `rev` belongs to; undefined until the server named one. */
  readonly epoch: string | undefined;
}

/** Changes after a revision, as the server returns them. */
export interface ChangeSet {
  readonly rev: number;
  readonly epoch: string;
  readonly reset: boolean;
  readonly changes: readonly Change[];
}

/** The outcome of one sent command. */
interface CommandResult {
  readonly id: string;
  readonly status: "applied" | "rejected";
  readonly error: string | null;
}

/** The server's answer to a command batch. */
export interface SendResult extends ChangeSet {
  readonly results: readonly CommandResult[];
}

/** The network could not be reached; the engine retries later. */
export class OfflineError extends AppError {}

/** The server answered with an error status. */
export class ServerError extends AppError {
  readonly status: number;
  readonly code: string;

  /**
   * Create a server error.
   * @param status - HTTP status.
   * @param code - The API's error code.
   * @param message - The API's message, shown to the user.
   */
  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** A device's push address and keys, as the server stores them. */
export interface PushRegistration {
  readonly endpoint: string;
  readonly p256dh: string;
  readonly auth: string;
}

/** Starts and ends sessions, and gets people back in. */
export interface SignInApi {
  /** Who is signed in, and whether the server needs setup. Gives up after `patience` milliseconds. */
  session(patience: number): Promise<SessionInfo>;
  /** Whether the account of this tab is still the one that is signed in. */
  isSignedIn(patience: number): Promise<boolean>;
  /** Go on as someone who was signed in, without asking the server. */
  resume(user: SessionUser): void;
  /** Create the owner account. */
  setup(name: string, password: string): Promise<NewSession>;
  /** The name of the account an invite opens, or null when it makes a new one. */
  inviteName(token: string): Promise<string | null>;
  /** Create an account with an invite, or open the one it is for. */
  join(token: string, name: string, password: string): Promise<NewSession>;
  /** Sign in, or find out that a code is needed too. */
  signIn(name: string, password: string): Promise<NewSession | CodeNeeded>;
  /** Finish signing in with a code. */
  signInWithCode(challenge: string, code: string): Promise<NewSession>;
  /** Ask for a link that sets a new password; whether one is sent is not told. */
  askForReset(name: string): Promise<void>;
  /** The name of the account whose password a link sets. */
  resetName(token: string): Promise<string>;
  /** Set a new password with a link. */
  resetPassword(token: string, password: string): Promise<void>;
  /** End the session on this device, or every one of the account at once. */
  signOut(from: SignOutFrom): Promise<void>;
}

/** Which sessions signing out ends. */
export type SignOutFrom = "here" | "everywhere";

/** Exchanges changes with the server. */
export interface SyncApi {
  /** Fetch changes this device has not seen. */
  changes(seen: Seen): Promise<ChangeSet>;
  /** Send commands and fetch changes this device has not seen. */
  send(commands: readonly Command[], seen: Seen): Promise<SendResult>;
}

/** Keeps an account safe. */
export interface AccountApi {
  /** The devices that are signed in, and what happened lately. */
  security(): Promise<SecurityReport>;
  /** Give the password again, before a step that needs it. */
  confirmPassword(password: string): Promise<void>;
  /** Change the password; returns how many other devices that signed out. */
  changePassword(current: string, next: string): Promise<number>;
  /** Make a secret for an authenticator app, which a code then has to prove. */
  startTwoStep(): Promise<TwoStepSetup>;
  /** Ask for a code from now on; returns the recovery codes. */
  turnOnTwoStep(code: string): Promise<readonly string[]>;
  /** Replace the recovery codes; returns the new ones. */
  renewRecoveryCodes(): Promise<readonly string[]>;
  /** Stop asking for a code. */
  turnOffTwoStep(): Promise<void>;
  /** Send a code to an address that is to get links that set a new password. */
  proposeRecoveryEmail(address: string): Promise<void>;
  /** Give that code back; returns the address, which is in use from then on. */
  acceptRecoveryEmail(code: string): Promise<string>;
  /** Send no more links by email. */
  removeRecoveryEmail(): Promise<void>;
  /** Sign another device out. */
  endSession(id: string): Promise<void>;
  /** Sign out everywhere else; returns how many devices that were. */
  endOtherSessions(): Promise<number>;
}

/** Works with the others who have an account. */
export interface PeopleApi {
  /** Everyone with an account. */
  people(): Promise<readonly Person[]>;
  /** Add someone before they come in; returns their id. */
  addPerson(name: string): Promise<string>;
  /** Say which Home Assistant user someone who has not come in yet is. */
  tiePerson(id: string, homeAssistantId: string): Promise<void>;
  /** Make an invite, to the account of someone who was added or to a new one; returns its secret. */
  invite(id?: string): Promise<string>;
  /** Make a link that sets someone's password; returns its secret. */
  makeReset(id: string): Promise<string>;
  /** Remove a person and everything in their account. */
  removePerson(id: string): Promise<void>;
  /** Stop asking someone else for a code; only for the owner. */
  turnOffTwoStepFor(id: string): Promise<void>;
  /** Share a project with someone. */
  addMember(projectId: string, userId: string, role: Role): Promise<void>;
  /** Change someone's role in a project. */
  setRole(projectId: string, userId: string, role: Role): Promise<void>;
  /** Take a project away from someone, or leave it. */
  removeMember(projectId: string, userId: string): Promise<void>;
}

/** Sends reminders to devices and by email. */
export interface PushApi {
  /** The server's public key for push subscriptions. */
  pushKey(): Promise<string>;
  /** Send this account's reminders to a device. */
  pushSubscribe(registration: PushRegistration): Promise<void>;
  /** Go on sending to a device whose notifications are on; returns false when they are someone else's. */
  pushRenew(registration: PushRegistration): Promise<boolean>;
  /** Stop sending to a device. */
  pushUnsubscribe(endpoint: string): Promise<void>;
  /** Push a test message to the account's devices. */
  pushTest(): Promise<void>;
  /** Whether the server can send email. */
  mailConfigured(): Promise<boolean>;
  /** Email a test message to the account's address. */
  mailTest(): Promise<void>;
}

/** Connects other programs to an account. */
export interface IntegrationApi {
  /** Whether the account has a calendar feed link. */
  feedActive(): Promise<boolean>;
  /** Make a feed link, replacing any earlier one; returns its path. */
  feedCreate(): Promise<string>;
  /** Stop the feed link from working. */
  feedRemove(): Promise<void>;
  /** The account's API tokens, oldest first. */
  tokens(): Promise<readonly ApiToken[]>;
  /** Make an API token that works for some days, or goes on. */
  createToken(
    name: string,
    scopes: readonly TokenScope[],
    days: number | null,
  ): Promise<NewToken>;
  /** Give an API token another secret, which stops the earlier one. */
  rotateToken(id: string): Promise<NewToken>;
  /** Stop an API token from working. */
  revokeToken(id: string): Promise<void>;
  /** The addresses that turn email into tasks. */
  mailAddresses(): Promise<MailAddresses>;
  /** Make an address that adds tasks to a project. */
  createMailAddress(projectId: string): Promise<void>;
  /** Stop an address from adding tasks. */
  removeMailAddress(address: string): Promise<void>;
  /** Look for new email now. */
  checkMail(): Promise<void>;
  /** The account's webhooks, oldest first. */
  webhooks(): Promise<readonly Webhook[]>;
  /** Make a webhook; returns the secret that signs its messages. */
  createWebhook(url: string, topics: readonly string[]): Promise<string>;
  /** Remove a webhook, turn it back on, or post a test message to it. */
  webhookAction(id: string, action: WebhookAction): Promise<void>;
}

/** What an account has set for speaking tasks and finding them by meaning. */
export interface AssistSettings {
  /** Where the provider's API is. */
  readonly address: string;
  /** Whether tasks can be spoken. */
  readonly voice: boolean;
  /** Whether the search goes by meaning too. */
  readonly meaning: boolean;
  readonly speechModel: string;
  /** Tidies up what was said; empty for none. */
  readonly writingModel: string;
  readonly meaningModel: string;
  /** The end of the API key, which may be empty; null while there is no key. */
  readonly keyEnd: string | null;
}

/** What to change of it, and a new key. */
export type AssistChange = Partial<Omit<AssistSettings, "keyEnd">> & {
  readonly key?: string;
};

/** A task as it was said. What it does not say is null or empty. */
export interface SpokenTask {
  readonly title: string;
  readonly when: string | null;
  readonly deadline: string | null;
  readonly project: string | null;
  readonly labels: readonly string[];
  readonly priority: number | null;
  readonly description: string | null;
  readonly subTasks: readonly string[];
}

/** What was heard in a recording. */
export interface Spoken {
  readonly tasks: readonly SpokenTask[];
  /** Whether the words were tidied up; if not, there is one task with all of them as its title. */
  readonly tidied: boolean;
}

/** Speaks tasks and finds them by meaning, with the account's own API key. */
export interface AssistApi {
  /** What the account has set; `fresh` asks the server again, as another device may have changed it. */
  settings(fresh?: "fresh"): Promise<AssistSettings>;
  /** Change it. */
  change(change: AssistChange): Promise<void>;
  /** Forget the key. */
  remove(): Promise<void>;
  /** Try the provider that is saved, without sending it a task. */
  test(): Promise<void>;
  /** Turn a recording into tasks. */
  hear(recording: Blob): Promise<Spoken>;
  /** The ids of the open tasks that mean something like a text, the closest first. */
  find(text: string): Promise<readonly string[]>;
}

/** Moves files and records, and reads what was done. */
export interface DataApi {
  /** Store a file for a comment. */
  upload(file: Blob, name: string): Promise<Attachment>;
  /** Add everything in an export to the account. */
  importArchive(file: File): Promise<ImportSummary>;
  /** The server's backups; only for the owner. */
  backups(): Promise<BackupReport>;
  /** Make a backup now; only for the owner. */
  makeBackup(): Promise<BackupReport>;
  /** One page of the history. */
  history(filter: HistoryFilter): Promise<HistoryPage>;
  /** How many tasks the user completed, by day and project. */
  completions(): Promise<readonly DayTally[]>;
}

/** Talks to the Waymark API. */
export interface Transport {
  readonly signIn: SignInApi;
  readonly sync: SyncApi;
  readonly account: AccountApi;
  readonly people: PeopleApi;
  readonly push: PushApi;
  readonly integrations: IntegrationApi;
  readonly assist: AssistApi;
  readonly data: DataApi;
}

/** The password was right, and the account also asks for a code: what to send that with. */
export interface CodeNeeded {
  readonly challenge: string;
}

/** What is kept on the device between visits. */
export interface Snapshot {
  readonly userId: string;
  readonly rev: number;
  /** Missing in snapshots from before the server named its epoch. */
  readonly epoch?: string | undefined;
  readonly changes: readonly Change[];
}

/** A snapshot with the commands that wait for the server. */
export interface Saved extends Snapshot {
  readonly pending: readonly Command[];
  /** Changes that could not be kept and that the user has not dismissed. */
  readonly lost: readonly LostChange[];
}

/** Keeps accounts' snapshots and queued commands on the device. Writes fail when they are not kept. */
export interface SnapshotStorage {
  /** Read what an account has here. */
  load(userId: string): Promise<Saved | null>;
  /** Keep commands until they are settled. */
  enqueue(userId: string, commands: readonly Command[]): Promise<void>;
  /**
   * Replace the account's snapshot unless a newer one is here, drop the commands with these
   * ids, and keep the ones among them that were lost until they are forgotten: all or nothing.
   */
  save(
    snapshot: Snapshot,
    settled: readonly string[],
    lost: readonly LostChange[],
  ): Promise<void>;
  /** Forget lost changes that the user has seen. */
  forget(userId: string, ids: readonly string[]): Promise<void>;
  /**
   * Remove an account's copy of the server's data, or everyone's when given null. Changes that
   * still wait, such as ones made in another tab, stay until the account signs in again.
   */
  clear(userId: string | null): Promise<void>;
}

/** Remembers on the device who is signed in, for opening without a connection. */
export interface UserMemory {
  /** Who was signed in here last, until their session ends; or null. */
  read(): SessionUser | null;
  /** Remember who is signed in, and until when. */
  keep(session: Pick<SessionInfo, "user" | "expiresAt">): void;
  /** Forget someone who signed out, but not someone else who signed in since. */
  forget(user: SessionUser): void;
}

/** Timer functions, injected so tests control time. */
export interface Timers {
  /** Schedule a call. */
  setTimeout(callback: () => void, ms: number): unknown;
  /** Cancel a scheduled call. */
  clearTimeout(handle: unknown): void;
}
